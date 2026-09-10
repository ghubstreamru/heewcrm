import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { buildSmartCondition } from "../search.js";

const SOURCES = new Set(["phone_manual", "walk_in", "mango", "online", "internal"]);
const STATUSES = new Set(["new", "in_progress", "needs_clarification", "unassigned", "waiting_room", "callback", "scheduled", "closed", "cancelled"]);
const TERMINAL_STATUSES = new Set(["closed", "cancelled"]);
const TRANSITIONS = new Map([
  ["new", new Set(["in_progress", "needs_clarification", "unassigned", "waiting_room", "callback", "scheduled", "closed", "cancelled"])],
  ["in_progress", new Set(["needs_clarification", "unassigned", "waiting_room", "callback", "scheduled", "closed", "cancelled"])],
  ["needs_clarification", new Set(["in_progress", "unassigned", "waiting_room", "callback", "scheduled", "closed", "cancelled"])],
  ["unassigned", new Set(["in_progress", "waiting_room", "callback", "scheduled", "closed", "cancelled"])],
  ["waiting_room", new Set(["in_progress", "unassigned", "scheduled", "closed", "cancelled"])],
  ["callback", new Set(["in_progress", "needs_clarification", "unassigned", "scheduled", "closed", "cancelled"])],
  ["scheduled", new Set(["in_progress", "waiting_room", "closed", "cancelled"])],
  ["closed", new Set(["in_progress"])],
  ["cancelled", new Set(["in_progress"])],
]);

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function text(value, label, limit, required = false) {
  const normalized = String(value ?? "").trim();
  if (required && !normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  if (normalized.length > limit) throw problem(400, "invalid_input", `${label}: максимум ${limit} символов`);
  return normalized;
}

function optionalId(value, label) {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw problem(400, "invalid_input", `${label}: некорректный ID`);
  return parsed;
}

function optionalDate(value, label) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw problem(400, "invalid_input", `${label}: некорректная дата`);
  return date.toISOString();
}

function normalizePhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 11 && digits.startsWith("8")) return `7${digits.slice(1)}`;
  return digits;
}

function timestamp(value) {
  if (!value) return NaN;
  const normalized = String(value);
  return new Date(/[zZ]|[+-]\d\d:\d\d$/.test(normalized) ? normalized : `${normalized.replace(" ", "T")}Z`).getTime();
}

function actor(req) {
  return {
    clinicId: req.currentUser.clinic_id,
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    subdomain: req.currentUser.subdomain,
  };
}

function route(handler) {
  return async (req, res, next) => {
    try { await handler(req, res); } catch (error) { next(error); }
  };
}

async function audit(db, req, action, entityId, payload = {}) {
  const current = actor(req);
  await db.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [current.clinicId, current.accountId, current.membershipId, action, "reception_case", String(entityId), JSON.stringify(payload)],
  );
}

async function appendEvent(db, tx, current, caseId, eventType, fromStatus, toStatus, payload = {}) {
  await tx.run(
    `INSERT INTO reception_case_events
      (clinic_id,case_id,event_type,from_status,to_status,payload_json,actor_account_id,actor_membership_id)
     VALUES (?,?,?,?,?,?,?,?)`,
    [current.clinicId, caseId, eventType, fromStatus || "", toStatus || "", JSON.stringify(payload), current.accountId, current.membershipId],
  );
}

export async function initializeReception(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS reception_cases (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      branch_id INTEGER REFERENCES clinic_branches(id) ON DELETE SET NULL,
      source TEXT NOT NULL CHECK(source IN ('phone_manual','walk_in','mango','online','internal')),
      status TEXT NOT NULL CHECK(status IN ('new','in_progress','needs_clarification','unassigned','waiting_room','callback','scheduled','closed','cancelled')),
      priority INTEGER NOT NULL DEFAULT 50 CHECK(priority BETWEEN 0 AND 100),
      contact_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      phone_normalized TEXT NOT NULL DEFAULT '',
      pet_name TEXT NOT NULL DEFAULT '',
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      pet_id INTEGER REFERENCES pets(id) ON DELETE SET NULL,
      reason TEXT NOT NULL,
      complaint TEXT NOT NULL DEFAULT '',
      outcome TEXT NOT NULL DEFAULT '',
      closure_reason TEXT NOT NULL DEFAULT '',
      assigned_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      assigned_doctor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,
      next_action_at DATETIME,
      arrived_at DATETIME,
      claimed_at DATETIME,
      resolved_at DATETIME,
      external_provider TEXT NOT NULL DEFAULT '',
      external_id TEXT,
      idempotency_key TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,id),
      UNIQUE(clinic_id,idempotency_key),
      UNIQUE(clinic_id,external_provider,external_id)
    );
    CREATE INDEX IF NOT EXISTS idx_reception_cases_queue ON reception_cases(clinic_id,status,priority DESC,created_at);
    CREATE INDEX IF NOT EXISTS idx_reception_cases_created ON reception_cases(clinic_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reception_cases_phone ON reception_cases(clinic_id,phone_normalized,created_at DESC);
    CREATE TABLE IF NOT EXISTS reception_case_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      case_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      from_status TEXT NOT NULL DEFAULT '',
      to_status TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload_json)),
      actor_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(clinic_id,case_id) REFERENCES reception_cases(clinic_id,id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_reception_events_case ON reception_case_events(clinic_id,case_id,created_at,id);
    CREATE INDEX IF NOT EXISTS idx_reception_events_metric ON reception_case_events(clinic_id,event_type,created_at);
  `);
}

async function validateLinks(db, current, value) {
  const branchId = optionalId(value.branchId, "Филиал");
  const clientId = optionalId(value.clientId, "Клиент");
  const petId = optionalId(value.petId, "Питомец");
  const assignedMembershipId = optionalId(value.assignedMembershipId, "Ответственный");
  const assignedDoctorId = optionalId(value.assignedDoctorId, "Врач");
  const appointmentId = optionalId(value.appointmentId, "Приём");
  const [branch, client, pet, assigned, doctor, appointment] = await Promise.all([
    branchId ? db.get("SELECT id,name FROM clinic_branches WHERE id=? AND subdomain=? AND status='active'", [branchId, current.subdomain]) : null,
    clientId ? db.get("SELECT id,full_name,phone FROM clients WHERE id=? AND clinic_id=? AND status='active'", [clientId, current.clinicId]) : null,
    petId ? db.get("SELECT id,alias,client_id FROM pets WHERE id=? AND clinic_id=? AND status='active'", [petId, current.clinicId]) : null,
    assignedMembershipId ? db.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.id=? AND m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0", [assignedMembershipId, current.clinicId]) : null,
    assignedDoctorId ? db.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id LEFT JOIN membership_role_assignments mra ON mra.membership_id=m.id LEFT JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.clinic_id=m.clinic_id AND cr.status='active' WHERE m.id=? AND m.clinic_id=? AND COALESCE(cr.code,m.role) IN ('doctor','chief_doctor') AND m.is_banned=0 AND a.is_banned=0", [assignedDoctorId, current.clinicId]) : null,
    appointmentId ? db.get("SELECT id,canonical_client_id,pet_id,doctor_membership_id FROM clinic_appointments WHERE id=? AND subdomain=?", [appointmentId, current.subdomain]) : null,
  ]);
  if (branchId && !branch) throw problem(404, "branch_not_found", "Филиал недоступен");
  if (clientId && !client) throw problem(404, "client_not_found", "Клиент недоступен");
  if (petId && (!pet || !clientId || pet.client_id !== clientId)) throw problem(409, "pet_client_mismatch", "Питомец не относится к выбранному клиенту");
  if (assignedMembershipId && !assigned) throw problem(404, "membership_not_found", "Ответственный недоступен");
  if (assignedDoctorId && !doctor) throw problem(404, "doctor_not_found", "Врач недоступен");
  if (appointmentId && (!appointment || !clientId || !petId || appointment.canonical_client_id !== clientId || appointment.pet_id !== petId))
    throw problem(409, "appointment_mismatch", "Приём не относится к выбранным клиенту и питомцу");
  return { branchId, clientId, petId, assignedMembershipId, assignedDoctorId, appointmentId, branch, client, pet, assigned, doctor, appointment };
}

function caseDto(row) {
  const ageMinutes = Math.max(0, Math.round((Date.now() - timestamp(row.created_at)) / 60000));
  const threshold = row.status === "waiting_room" ? 15 : row.status === "new" ? 10 : row.status === "unassigned" ? 30 : null;
  const callbackOverdue = row.status === "callback" && row.next_action_at && timestamp(row.next_action_at) < Date.now();
  return {
    id: row.id, source: row.source, status: row.status, priority: row.priority,
    branchId: row.branch_id, branchName: row.branch_name || "",
    contactName: row.client_name || row.contact_name, phone: row.client_phone || row.phone, petName: row.resolved_pet_name || row.pet_name,
    clientId: row.client_id, petId: row.pet_id, reason: row.reason, complaint: row.complaint,
    outcome: row.outcome, closureReason: row.closure_reason,
    assignedMembershipId: row.assigned_membership_id, assignedName: row.assigned_name || "",
    assignedDoctorId: row.assigned_doctor_membership_id, doctorName: row.doctor_name || "",
    appointmentId: row.appointment_id, nextActionAt: row.next_action_at, arrivedAt: row.arrived_at,
    claimedAt: row.claimed_at, resolvedAt: row.resolved_at, createdAt: row.created_at, updatedAt: row.updated_at,
    version: row.version, ageMinutes, slaBreached: Boolean(callbackOverdue || (threshold != null && ageMinutes > threshold)),
    metricCoverage: row.source === "mango" ? "automatic" : "heew_event",
  };
}

const CASE_SELECT = `SELECT r.*,b.name branch_name,c.full_name client_name,c.phone client_phone,p.alias resolved_pet_name,
  aa.name assigned_name,da.name doctor_name
  FROM reception_cases r
  LEFT JOIN clinic_branches b ON b.id=r.branch_id
  LEFT JOIN clients c ON c.id=r.client_id AND c.clinic_id=r.clinic_id
  LEFT JOIN pets p ON p.id=r.pet_id AND p.clinic_id=r.clinic_id
  LEFT JOIN memberships am ON am.id=r.assigned_membership_id AND am.clinic_id=r.clinic_id LEFT JOIN accounts aa ON aa.id=am.account_id
  LEFT JOIN memberships dm ON dm.id=r.assigned_doctor_membership_id AND dm.clinic_id=r.clinic_id LEFT JOIN accounts da ON da.id=dm.account_id`;

async function getCase(db, clinicId, id) {
  return db.get(`${CASE_SELECT} WHERE r.clinic_id=? AND r.id=?`, [clinicId, id]);
}

function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * fraction) - 1)] * 10) / 10;
}

function durationMinutes(from, to) {
  if (!from || !to) return null;
  const value = (timestamp(to) - timestamp(from)) / 60000;
  return Number.isFinite(value) && value >= -1 ? Math.max(0, value) : null;
}

export function registerReceptionRoutes({ app, db, requirePermission }) {
  app.get("/api/reception/options", ...requirePermission("reception.view"), route(async (req, res) => {
    const current = actor(req);
    const [branches, staff, doctors] = await Promise.all([
      db.all("SELECT id,name FROM clinic_branches WHERE subdomain=? AND status='active' ORDER BY name", [current.subdomain]),
      db.all("SELECT m.id,a.name,m.role FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role!='client' AND m.is_banned=0 AND a.is_banned=0 ORDER BY a.name", [current.clinicId]),
      db.all("SELECT DISTINCT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id LEFT JOIN membership_role_assignments mra ON mra.membership_id=m.id LEFT JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.clinic_id=m.clinic_id AND cr.status='active' WHERE m.clinic_id=? AND COALESCE(cr.code,m.role) IN ('doctor','chief_doctor') AND m.is_banned=0 AND a.is_banned=0 ORDER BY a.name", [current.clinicId]),
    ]);
    res.json({ branches, staff, doctors, sources: [...SOURCES], statuses: [...STATUSES] });
  }));

  app.get("/api/reception/cases", ...requirePermission("reception.view"), route(async (req, res) => {
    const current = actor(req);
    const where = ["r.clinic_id=?"], params = [current.clinicId];
    const status = String(req.query.status || "active");
    if (status === "active") where.push("r.status NOT IN ('closed','cancelled')");
    else if (STATUSES.has(status)) { where.push("r.status=?"); params.push(status); }
    const source = String(req.query.source || "");
    if (SOURCES.has(source)) { where.push("r.source=?"); params.push(source); }
    const branchId = optionalId(req.query.branchId, "Филиал");
    if (branchId) { where.push("r.branch_id=?"); params.push(branchId); }
    const assignedMembershipId = optionalId(req.query.assignedMembershipId, "Ответственный");
    if (assignedMembershipId) { where.push("r.assigned_membership_id=?"); params.push(assignedMembershipId); }
    const query = String(req.query.query || "").trim();
    if (query) {
      const smart = buildSmartCondition(
        ["r.contact_name", "r.phone", "r.pet_name", "r.reason", "COALESCE(c.full_name, '')", "COALESCE(p.alias, '')", "CAST(r.id AS TEXT)"],
        query,
      );
      where.push(`(${smart.sql})`);
      params.push(...smart.params);
    }
    const limit = Math.max(1, Math.min(200, Number(req.query.limit) || 100));
    const items = await db.all(`${CASE_SELECT} WHERE ${where.join(" AND ")} ORDER BY CASE r.status WHEN 'waiting_room' THEN 0 WHEN 'new' THEN 1 WHEN 'unassigned' THEN 2 WHEN 'callback' THEN 3 ELSE 4 END,r.priority DESC,datetime(r.created_at),r.id LIMIT ?`, [...params, limit]);
    res.json({ items: items.map(caseDto) });
  }));

  app.get("/api/reception/cases/:id", ...requirePermission("reception.view"), route(async (req, res) => {
    const current = actor(req), item = await getCase(db, current.clinicId, req.params.id);
    if (!item) throw problem(404, "case_not_found", "Обращение не найдено");
    const events = await db.all(`SELECT e.id,e.event_type eventType,e.from_status fromStatus,e.to_status toStatus,e.payload_json payloadJson,e.created_at createdAt,a.name actorName
      FROM reception_case_events e LEFT JOIN accounts a ON a.id=e.actor_account_id WHERE e.clinic_id=? AND e.case_id=? ORDER BY e.id`, [current.clinicId, item.id]);
    res.json({ case: caseDto(item), events: events.map((event) => ({ ...event, payload: JSON.parse(event.payloadJson || "{}"), payloadJson: undefined })) });
  }));

  app.post("/api/reception/cases", ...requirePermission("reception.manage"), route(async (req, res) => {
    const current = actor(req), source = String(req.body.source || "");
    if (!SOURCES.has(source)) throw problem(400, "invalid_source", "Выберите источник обращения");
    const links = await validateLinks(db, current, req.body);
    if (source === "walk_in" && !links.branchId) throw problem(400, "branch_required", "Для визита за стойку выберите филиал");
    const contactName = text(req.body.contactName, "Имя клиента", 200);
    const phone = text(req.body.phone, "Телефон", 80);
    if (!links.clientId && !contactName && !phone) throw problem(400, "contact_required", "Укажите клиента, имя или телефон");
    const reason = text(req.body.reason, "Причина обращения", 500, true);
    const complaint = text(req.body.complaint, "Жалоба", 4000);
    const petName = text(req.body.petName, "Питомец", 160);
    const status = source === "walk_in" ? "waiting_room" : STATUSES.has(String(req.body.status)) && !TERMINAL_STATUSES.has(String(req.body.status)) ? String(req.body.status) : "new";
    const priority = Math.max(0, Math.min(100, Number(req.body.priority) || 50));
    const nextActionAt = optionalDate(req.body.nextActionAt, "Следующее действие");
    const externalProvider = text(req.body.externalProvider, "Провайдер", 80);
    const externalId = text(req.body.externalId, "Внешний ID", 200) || null;
    const idempotencyKey = text(req.get("Idempotency-Key") || req.body.idempotencyKey || crypto.randomUUID(), "Idempotency key", 200, true);
    const existing = await db.get("SELECT id FROM reception_cases WHERE clinic_id=? AND idempotency_key=?", [current.clinicId, idempotencyKey]);
    if (existing) return res.json({ case: caseDto(await getCase(db, current.clinicId, existing.id)), replayed: true });
    const id = crypto.randomUUID(), arrivedAt = status === "waiting_room" ? new Date().toISOString() : null;
    await withTransaction(db, async (tx) => {
      await tx.run(`INSERT INTO reception_cases
        (id,clinic_id,branch_id,source,status,priority,contact_name,phone,phone_normalized,pet_name,client_id,pet_id,reason,complaint,
         assigned_membership_id,assigned_doctor_membership_id,appointment_id,next_action_at,arrived_at,external_provider,external_id,idempotency_key,created_by_account_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id,current.clinicId,links.branchId,source,status,priority,contactName,phone,normalizePhone(phone),petName,links.clientId,links.petId,reason,complaint,
        links.assignedMembershipId,links.assignedDoctorId,links.appointmentId,nextActionAt,arrivedAt,externalProvider,externalId,idempotencyKey,current.accountId]);
      await appendEvent(db, tx, current, id, "case.created", "", status, { source, branchId: links.branchId, metricCoverage: source === "mango" ? "automatic" : "heew_event" });
      if (links.clientId || links.petId) await appendEvent(db, tx, current, id, "identity.linked", status, status, { clientId: links.clientId, petId: links.petId });
      if (arrivedAt) await appendEvent(db, tx, current, id, "client.arrived", status, status, {});
    });
    await audit(db, req, "create", id, { source, status, branchId: links.branchId });
    const duplicates = normalizePhone(phone) ? await db.all("SELECT id,full_name fullName,phone FROM clients WHERE clinic_id=? AND status='active' AND phone_normalized=? LIMIT 5", [current.clinicId, normalizePhone(phone)]) : [];
    res.status(201).json({ case: caseDto(await getCase(db, current.clinicId, id)), duplicates });
  }));

  app.patch("/api/reception/cases/:id", ...requirePermission("reception.manage"), route(async (req, res) => {
    const current = actor(req), existing = await db.get("SELECT * FROM reception_cases WHERE clinic_id=? AND id=?", [current.clinicId, req.params.id]);
    if (!existing) throw problem(404, "case_not_found", "Обращение не найдено");
    const expectedVersion = Number(req.body.version);
    if (!Number.isInteger(expectedVersion) || expectedVersion !== existing.version) throw problem(409, "stale_case", "Обращение уже изменено другим сотрудником. Обновите данные.");
    const status = req.body.status == null ? existing.status : String(req.body.status);
    if (!STATUSES.has(status)) throw problem(400, "invalid_status", "Некорректный статус обращения");
    if (status !== existing.status && !TRANSITIONS.get(existing.status)?.has(status)) throw problem(409, "invalid_transition", `Переход ${existing.status} → ${status} недоступен`);
    const linkInput = {
      branchId: req.body.branchId === undefined ? existing.branch_id : req.body.branchId,
      clientId: req.body.clientId === undefined ? existing.client_id : req.body.clientId,
      petId: req.body.petId === undefined ? existing.pet_id : req.body.petId,
      assignedMembershipId: req.body.assignedMembershipId === undefined ? existing.assigned_membership_id : req.body.assignedMembershipId,
      assignedDoctorId: req.body.assignedDoctorId === undefined ? existing.assigned_doctor_membership_id : req.body.assignedDoctorId,
      appointmentId: req.body.appointmentId === undefined ? existing.appointment_id : req.body.appointmentId,
    };
    if (status === "in_progress" && !linkInput.assignedMembershipId) linkInput.assignedMembershipId = current.membershipId;
    const links = await validateLinks(db, current, linkInput);
    if (status === "scheduled" && !links.appointmentId) throw problem(409, "appointment_required", "Статус «Записан» требует реального приёма");
    const values = {
      contactName: req.body.contactName === undefined ? existing.contact_name : text(req.body.contactName, "Имя клиента", 200),
      phone: req.body.phone === undefined ? existing.phone : text(req.body.phone, "Телефон", 80),
      petName: req.body.petName === undefined ? existing.pet_name : text(req.body.petName, "Питомец", 160),
      reason: req.body.reason === undefined ? existing.reason : text(req.body.reason, "Причина", 500, true),
      complaint: req.body.complaint === undefined ? existing.complaint : text(req.body.complaint, "Жалоба", 4000),
      outcome: req.body.outcome === undefined ? existing.outcome : text(req.body.outcome, "Результат", 120),
      closureReason: req.body.closureReason === undefined ? existing.closure_reason : text(req.body.closureReason, "Причина закрытия", 500),
      priority: req.body.priority === undefined ? existing.priority : Math.max(0, Math.min(100, Number(req.body.priority) || 0)),
      nextActionAt: req.body.nextActionAt === undefined ? existing.next_action_at : optionalDate(req.body.nextActionAt, "Следующее действие"),
    };
    if (TERMINAL_STATUSES.has(status) && !values.outcome && !values.closureReason) throw problem(400, "closure_reason_required", "Укажите результат или причину закрытия");
    const claimedAt = !existing.claimed_at && (links.assignedMembershipId || status === "in_progress") ? new Date().toISOString() : existing.claimed_at;
    const arrivedAt = !existing.arrived_at && status === "waiting_room" ? new Date().toISOString() : existing.arrived_at;
    const resolvedAt = TERMINAL_STATUSES.has(status) ? existing.resolved_at || new Date().toISOString() : status !== existing.status && TERMINAL_STATUSES.has(existing.status) ? null : existing.resolved_at;
    const result = await withTransaction(db, async (tx) => {
      const updated = await tx.run(`UPDATE reception_cases SET branch_id=?,status=?,priority=?,contact_name=?,phone=?,phone_normalized=?,pet_name=?,client_id=?,pet_id=?,reason=?,complaint=?,outcome=?,closure_reason=?,assigned_membership_id=?,assigned_doctor_membership_id=?,appointment_id=?,next_action_at=?,arrived_at=?,claimed_at=?,resolved_at=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=? AND version=?`,
        [links.branchId,status,values.priority,values.contactName,values.phone,normalizePhone(values.phone),values.petName,links.clientId,links.petId,values.reason,values.complaint,values.outcome,values.closureReason,links.assignedMembershipId,links.assignedDoctorId,links.appointmentId,values.nextActionAt,arrivedAt,claimedAt,resolvedAt,current.clinicId,existing.id,expectedVersion]);
      if (updated.changes !== 1) throw problem(409, "stale_case", "Обращение уже изменено другим сотрудником");
      if (status !== existing.status) await appendEvent(db, tx, current, existing.id, "case.status_changed", existing.status, status, { outcome: values.outcome, reason: values.closureReason });
      if (!existing.claimed_at && claimedAt) await appendEvent(db, tx, current, existing.id, "case.claimed", existing.status, status, { membershipId: links.assignedMembershipId || current.membershipId });
      if (!existing.arrived_at && arrivedAt) await appendEvent(db, tx, current, existing.id, "client.arrived", existing.status, status, {});
      if (existing.client_id !== links.clientId || existing.pet_id !== links.petId) await appendEvent(db, tx, current, existing.id, "identity.linked", existing.status, status, { clientId: links.clientId, petId: links.petId });
      if (existing.assigned_doctor_membership_id !== links.assignedDoctorId) await appendEvent(db, tx, current, existing.id, "doctor.assigned", existing.status, status, { doctorId: links.assignedDoctorId });
      if (existing.assigned_membership_id !== links.assignedMembershipId && existing.assigned_membership_id) await appendEvent(db, tx, current, existing.id, "case.transferred", existing.status, status, { fromMembershipId: existing.assigned_membership_id, toMembershipId: links.assignedMembershipId });
      if (!existing.appointment_id && links.appointmentId) await appendEvent(db, tx, current, existing.id, "appointment.linked", existing.status, status, { appointmentId: links.appointmentId });
      if (status === existing.status && existing.client_id === links.clientId && existing.pet_id === links.petId && existing.assigned_doctor_membership_id === links.assignedDoctorId) await appendEvent(db, tx, current, existing.id, "case.updated", status, status, {});
      return updated;
    });
    await audit(db, req, "update", existing.id, { from: existing.status, to: status, version: expectedVersion + 1 });
    res.json({ case: caseDto(await getCase(db, current.clinicId, existing.id)), updated: result.changes === 1 });
  }));

  app.get("/api/reception/metrics", ...requirePermission("reception.metrics"), route(async (req, res) => {
    const current = actor(req);
    const days = [1, 7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const branchId = optionalId(req.query.branchId, "Филиал");
    const timeModifier = days === 1 ? "-24 hours" : `-${days - 1} days`;

    const whereClauses = ["r.clinic_id=?", "datetime(r.created_at)>=datetime('now',?)"];
    const whereParams = [current.clinicId, timeModifier];
    if (branchId) {
      whereClauses.push("r.branch_id=?");
      whereParams.push(branchId);
    }
    const rows = await db.all(`${CASE_SELECT} WHERE ${whereClauses.join(" AND ")} ORDER BY datetime(r.created_at)`, whereParams);

    const activeClauses = ["r.clinic_id=?", "r.status NOT IN ('closed','cancelled')"];
    const activeParams = [current.clinicId];
    if (branchId) {
      activeClauses.push("r.branch_id=?");
      activeParams.push(branchId);
    }
    const activeRows = await db.all(`${CASE_SELECT} WHERE ${activeClauses.join(" AND ")} ORDER BY datetime(r.created_at)`, activeParams);

    const eventsClauses = ["clinic_id=?", "datetime(created_at)>=datetime('now',?)"];
    const eventsParams = [current.clinicId, timeModifier];
    const events = await db.all(`SELECT case_id,event_type,from_status,to_status,payload_json,created_at FROM reception_case_events WHERE ${eventsClauses.join(" AND ")} ORDER BY id`, eventsParams);
    const caseIdSet = new Set(rows.map((r) => r.id));
    const relevantEvents = branchId ? events.filter((e) => caseIdSet.has(e.case_id)) : events;

    const eventsByCase = new Map();
    for (const event of relevantEvents) {
      if (!eventsByCase.has(event.case_id)) eventsByCase.set(event.case_id, []);
      eventsByCase.get(event.case_id).push(event);
    }

    const claimDurations = rows.map((row) => durationMinutes(row.created_at, row.claimed_at)).filter((value) => value != null);
    const resolutionDurations = rows.map((row) => durationMinutes(row.created_at, row.resolved_at)).filter((value) => value != null);
    const waitingDurations = rows.map((row) => durationMinutes(row.arrived_at, row.resolved_at || row.updated_at)).filter((value) => value != null);
    const assignmentDurations = rows.map((row) => {
      const assigned = (eventsByCase.get(row.id) || []).find((event) => event.event_type === "doctor.assigned");
      return durationMinutes(row.arrived_at, assigned?.created_at);
    }).filter((value) => value != null);

    const live = activeRows.map(caseDto);
    const sourceMap = new Map(), outcomeMap = new Map(), dailyMap = new Map(), heatmapMap = new Map(), branchMap = new Map(), staffMap = new Map();
    const sourceStats = new Map();
    const timezone = (await db.get("SELECT timezone FROM clinics WHERE id=?", [current.clinicId]))?.timezone || "Europe/Moscow";
    const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, weekday: "short", hour: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" });

    for (const row of rows) {
      sourceMap.set(row.source, (sourceMap.get(row.source) || 0) + 1);
      const srcStat = sourceStats.get(row.source) || { count: 0, scheduled: 0, completed: 0 };
      srcStat.count += 1;
      if (row.appointment_id || row.status === "scheduled") srcStat.scheduled += 1;
      if (row.status === "closed" && (row.outcome === "scheduled" || row.outcome === "handled")) srcStat.completed += 1;
      sourceStats.set(row.source, srcStat);

      const branchKey = row.branch_name || "Без филиала";
      branchMap.set(branchKey, (branchMap.get(branchKey) || 0) + 1);

      const staffKey = row.assigned_name || "Без ответственного";
      const staff = staffMap.get(staffKey) || {
        name: staffKey,
        membershipId: row.assigned_membership_id || null,
        total: 0,
        active: 0,
        closed: 0,
        overdue: 0,
        scheduled: 0,
        claimDurations: [],
      };
      staff.total += 1;
      staff.active += TERMINAL_STATUSES.has(row.status) ? 0 : 1;
      staff.closed += row.status === "closed" ? 1 : 0;
      if (row.appointment_id || row.status === "scheduled") staff.scheduled += 1;
      const cDur = durationMinutes(row.created_at, row.claimed_at);
      if (cDur != null) staff.claimDurations.push(cDur);
      staffMap.set(staffKey, staff);

      const outcome = row.outcome || (TERMINAL_STATUSES.has(row.status) ? row.status : "open");
      outcomeMap.set(outcome, (outcomeMap.get(outcome) || 0) + 1);

      const parts = Object.fromEntries(formatter.formatToParts(new Date(timestamp(row.created_at))).map((part) => [part.type, part.value]));
      const day = `${parts.year}-${parts.month}-${parts.day}`;
      dailyMap.set(day, (dailyMap.get(day) || 0) + 1);
      const heatKey = `${parts.weekday}|${parts.hour}`;
      heatmapMap.set(heatKey, (heatmapMap.get(heatKey) || 0) + 1);
    }

    const total = rows.length;
    const identified = rows.filter((row) => row.client_id && row.pet_id).length;
    const scheduled = rows.filter((row) => row.appointment_id || row.status === "scheduled").length;
    const arrived = rows.filter((row) => row.arrived_at).length;

    const appointmentStatusMap = new Map();
    if (rows.some((row) => row.appointment_id)) {
      const ids = [...new Set(rows.map((row) => row.appointment_id).filter(Boolean))];
      const appointments = ids.length ? await db.all(`SELECT id,status FROM clinic_appointments WHERE subdomain=? AND id IN (${ids.map(() => "?").join(",")})`, [current.subdomain, ...ids]) : [];
      for (const item of appointments) {
        appointmentStatusMap.set(item.id, item.status);
      }
    }
    const started = rows.filter((row) => row.appointment_id && ["in_progress", "completed"].includes(appointmentStatusMap.get(row.appointment_id))).length;
    const completed = rows.filter((row) => row.appointment_id && appointmentStatusMap.get(row.appointment_id) === "completed").length;

    // Separate Remote vs Walk-in flows
    const remoteRows = rows.filter((r) => r.source !== "walk_in");
    const walkInRows = rows.filter((r) => r.source === "walk_in");
    const remoteScheduled = remoteRows.filter((r) => r.appointment_id || r.status === "scheduled").length;
    const remoteFunnel = {
      created: remoteRows.length,
      identified: remoteRows.filter((r) => r.client_id && r.pet_id).length,
      scheduled: remoteScheduled,
      completed: remoteRows.filter((r) => (r.appointment_id && appointmentStatusMap.get(r.appointment_id) === "completed") || (r.status === "closed" && r.outcome === "scheduled")).length,
      conversionPercent: remoteRows.length ? Math.round((remoteScheduled / remoteRows.length) * 100) : 0,
    };
    const walkInDoctor = walkInRows.filter((r) => r.assigned_doctor_id || (eventsByCase.get(r.id) || []).some((e) => e.event_type === "doctor.assigned")).length;
    const walkInStarted = walkInRows.filter((r) => (r.appointment_id && ["in_progress", "completed"].includes(appointmentStatusMap.get(r.appointment_id))) || ["in_progress", "closed"].includes(r.status)).length;
    const walkInCompleted = walkInRows.filter((r) => (r.appointment_id && appointmentStatusMap.get(r.appointment_id) === "completed") || (r.status === "closed" && ["handled", "scheduled"].includes(r.outcome))).length;
    const walkInFunnel = {
      created: walkInRows.length,
      identified: walkInRows.filter((r) => r.client_id && r.pet_id).length,
      assignedDoctor: walkInDoctor,
      started: walkInStarted,
      completed: walkInCompleted,
      completionPercent: walkInRows.length ? Math.round((walkInCompleted / walkInRows.length) * 100) : 0,
    };

    const missingPhone = rows.filter((row) => !row.phone && !row.client_phone).length;
    const unlinked = rows.filter((row) => !row.client_id || !row.pet_id).length;
    const duplicateRisks = Number((await db.get(`SELECT COUNT(*) count FROM reception_cases r WHERE r.clinic_id=? AND datetime(r.created_at)>=datetime('now',?) AND r.client_id IS NULL AND r.phone_normalized!='' AND EXISTS (SELECT 1 FROM clients c WHERE c.clinic_id=r.clinic_id AND c.status='active' AND c.phone_normalized=r.phone_normalized)`, [current.clinicId, timeModifier]))?.count || 0);

    const segmentTiming = (labelFor) => {
      const grouped = new Map();
      for (const row of rows) {
        const label = labelFor(row);
        if (!grouped.has(label)) grouped.set(label, []);
        grouped.get(label).push(row);
      }
      return [...grouped].map(([label, segmentRows]) => {
        const claim = segmentRows.map((row) => durationMinutes(row.created_at, row.claimed_at)).filter((value) => value != null);
        const resolution = segmentRows.map((row) => durationMinutes(row.created_at, row.resolved_at)).filter((value) => value != null);
        return { label, count: segmentRows.length, claimMedian: percentile(claim, .5), claimP90: percentile(claim, .9), resolutionMedian: percentile(resolution, .5), resolutionP90: percentile(resolution, .9) };
      });
    };

    for (const row of rows.filter((candidate) => caseDto(candidate).slaBreached)) {
      const key = row.assigned_name || "Без ответственного";
      const staff = staffMap.get(key);
      if (staff) staff.overdue += 1;
    }

    const reopened = relevantEvents.filter((event) => event.event_type === "case.status_changed" && ["closed", "cancelled"].includes(event.from_status) && event.to_status === "in_progress").length;
    const transfers = relevantEvents.filter((event) => event.event_type === "case.transferred").length;

    // Peak interval
    let peak = null;
    for (const [key, count] of heatmapMap) {
      if (!peak || count > peak.count) {
        const [weekday, hour] = key.split("|");
        peak = { weekday, hour: Number(hour), count };
      }
    }

    // Unmet demand details
    const unmetDetails = {
      noSlot: rows.filter((row) => row.outcome === "no_slot").length,
      noDoctor: rows.filter((row) => row.outcome === "no_doctor").length,
      cancelled: rows.filter((row) => row.status === "cancelled" || row.outcome === "rejected").length,
      unassigned: rows.filter((row) => row.status === "unassigned").length,
      overdueCallbacks: live.filter((item) => item.status === "callback" && item.slaBreached).length,
    };
    const unmetDemand = unmetDetails.noSlot + unmetDetails.noDoctor + unmetDetails.cancelled + unmetDetails.unassigned + unmetDetails.overdueCallbacks;

    res.json({
      periodDays: days,
      selectedBranchId: branchId,
      conversionPercent: total ? Math.round((scheduled / total) * 100) : 0,
      live: {
        total: live.length,
        new: live.filter((item) => item.status === "new").length,
        waitingRoom: live.filter((item) => item.status === "waiting_room").length,
        unassigned: live.filter((item) => item.status === "unassigned").length,
        callbacks: live.filter((item) => item.status === "callback").length,
        overdue: live.filter((item) => item.slaBreached).length,
        oldestMinutes: live.length ? Math.max(...live.map((item) => item.ageMinutes)) : 0,
      },
      funnel: { created: total, identified, scheduled, arrived, started, completed },
      remoteFunnel,
      walkInFunnel,
      timing: {
        claim: { median: percentile(claimDurations, .5), p90: percentile(claimDurations, .9), coverage: claimDurations.length },
        resolution: { median: percentile(resolutionDurations, .5), p90: percentile(resolutionDurations, .9), coverage: resolutionDurations.length },
        waitingRoom: { median: percentile(waitingDurations, .5), p90: percentile(waitingDurations, .9), coverage: waitingDurations.length },
        assignment: { median: percentile(assignmentDurations, .5), p90: percentile(assignmentDurations, .9), coverage: assignmentDurations.length },
      },
      sources: [...sourceStats].map(([source, data]) => ({
        source,
        count: data.count,
        scheduled: data.scheduled,
        conversionPercent: data.count ? Math.round((data.scheduled / data.count) * 100) : 0,
        coverage: source === "mango" ? "automatic" : "heew_event",
      })),
      outcomes: [...outcomeMap].map(([outcome, count]) => ({ outcome, count })),
      branches: [...branchMap].map(([branch, count]) => ({ branch, count })),
      staff: [...staffMap.values()].map((s) => ({
        name: s.name,
        membershipId: s.membershipId,
        total: s.total,
        active: s.active,
        closed: s.closed,
        overdue: s.overdue,
        scheduled: s.scheduled,
        conversionPercent: s.total ? Math.round((s.scheduled / s.total) * 100) : 0,
        claimMedian: percentile(s.claimDurations, .5),
      })),
      segments: {
        sources: segmentTiming((row) => row.source),
        branches: segmentTiming((row) => row.branch_name || "Без филиала"),
        outcomes: segmentTiming((row) => row.outcome || (TERMINAL_STATUSES.has(row.status) ? row.status : "open")),
      },
      daily: [...dailyMap].map(([date, count]) => ({ date, count })),
      heatmap: [...heatmapMap].map(([key, count]) => { const [weekday, hour] = key.split("|"); return { weekday, hour: Number(hour), count }; }),
      peak,
      quality: { missingPhone, unlinked, duplicateRisks, reopened, transfers, completenessPercent: total ? Math.round(((total - unlinked) / total) * 100) : 100 },
      unmetDemand,
      unmetDetails,
    });
  }));
}
