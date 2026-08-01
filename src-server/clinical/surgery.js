import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

const RISK_CLASSES = new Set(["asa_1", "asa_2", "asa_3", "asa_4", "asa_5", "emergency"]);
const TEAM_ROLES = new Set(["surgeon", "anesthetist", "assistant", "observer"]);
const EVENT_TYPES = new Set(["anesthesia_start", "incision", "procedure", "complication", "anesthesia_end", "other"]);
const EVENT_SEVERITIES = new Set(["info", "warning", "critical"]);
const EPSILON = 0.0000001;

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function route(handler) {
  return async (req, res, next) => {
    try { await handler(req, res); } catch (error) { next(error); }
  };
}

function actor(req) {
  return {
    clinicId: req.currentUser.clinic_id,
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    subdomain: req.currentUser.subdomain,
  };
}

function requiredText(value, label, limit = 1000) {
  const normalized = String(value || "").trim();
  if (!normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  return normalized.slice(0, limit);
}

function optionalText(value, limit = 1000) {
  return String(value || "").trim().slice(0, limit);
}

function positiveNumber(value, label, { allowZero = false } = {}) {
  const normalized = Number(value);
  if (!Number.isFinite(normalized) || (allowZero ? normalized < 0 : normalized <= 0)) {
    throw problem(400, "invalid_number", `${label}: укажите ${allowZero ? "неотрицательное" : "положительное"} число`);
  }
  return Math.round(normalized * 1e6) / 1e6;
}

function optionalNumber(value, label, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === "" || value === null || value === undefined) return null;
  const normalized = Number(value);
  if (!Number.isFinite(normalized) || normalized < min || normalized > max) {
    throw problem(400, "invalid_number", `${label}: некорректное значение`);
  }
  return normalized;
}

function iso(value, label, fallback = null) {
  if ((value === "" || value === null || value === undefined) && fallback) return fallback;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw problem(400, "invalid_date", `${label}: некорректная дата`);
  return parsed.toISOString();
}

async function audit(tx, req, action, protocolId, payload = {}) {
  const current = actor(req);
  await tx.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [current.clinicId, current.accountId, current.membershipId, action, "surgical_protocol", protocolId, JSON.stringify(payload)],
  );
}

async function protocolRow(db, current, id) {
  const row = await db.get(
    `SELECT p.*,a.status appointment_status,a.subdomain,m.status medical_record_status
     FROM surgical_protocols p
     JOIN clinic_appointments a ON a.id=p.appointment_id
     JOIN medical_records m ON m.id=p.medical_record_id AND m.clinic_id=p.clinic_id
     WHERE p.id=? AND p.clinic_id=? AND a.subdomain=?`,
    [id, current.clinicId, current.subdomain],
  );
  if (!row) throw problem(404, "surgical_protocol_not_found", "Хирургический протокол не найден");
  return row;
}

async function activeEpisode(db, current, episodeId) {
  const row = await db.get(
    `SELECT e.*,a.status appointment_status,a.subdomain,m.id medical_record_id,m.status medical_record_status
     FROM clinical_episodes e
     JOIN clinic_appointments a ON a.id=e.appointment_id
     JOIN medical_records m ON m.clinic_id=e.clinic_id AND m.episode_id=e.id
     WHERE e.id=? AND e.clinic_id=? AND a.subdomain=?
     ORDER BY m.id DESC LIMIT 1`,
    [episodeId, current.clinicId, current.subdomain],
  );
  if (!row) throw problem(404, "episode_not_found", "Активный клинический эпизод и медкарта не найдены");
  if (row.status !== "active" || row.appointment_status !== "in_progress" || row.medical_record_status !== "draft") {
    throw problem(409, "episode_not_active", "Хирургический протокол создаётся только во время активного приёма с черновиком медкарты");
  }
  return row;
}

async function staffMember(db, current, membershipId) {
  const row = await db.get(
    `SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id
     WHERE m.id=? AND m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0`,
    [Number(membershipId), current.clinicId],
  );
  if (!row) throw problem(404, "membership_not_found", "Сотрудник недоступен в текущей клинике");
  return row;
}

async function protocolPayload(db, current, protocol) {
  const [checklist, team, medications, monitoring, events, materials, recovery, history] = await Promise.all([
    db.all(`SELECT id,code,label,is_required required,status,deviation_reason deviationReason,resolved_at resolvedAt
      FROM surgical_checklist_items WHERE clinic_id=? AND protocol_id=? ORDER BY position,id`, [current.clinicId, protocol.id]),
    db.all(`SELECT t.id,t.role,t.membership_id membershipId,t.name_snapshot name,t.created_at createdAt
      FROM surgical_team_members t WHERE t.clinic_id=? AND t.protocol_id=? ORDER BY t.created_at`, [current.clinicId, protocol.id]),
    db.all(`SELECT id,drug_name_snapshot drugName,dose,dose_unit doseUnit,route,administered_at administeredAt,note,created_at createdAt
      FROM surgical_medications WHERE clinic_id=? AND protocol_id=? ORDER BY administered_at,id`, [current.clinicId, protocol.id]),
    db.all(`SELECT id,observed_at observedAt,heart_rate heartRate,respiratory_rate respiratoryRate,temperature,spo2,
      systolic_pressure systolicPressure,diastolic_pressure diastolicPressure,etco2,note,created_at createdAt
      FROM surgical_monitoring_observations WHERE clinic_id=? AND protocol_id=? ORDER BY observed_at,id`, [current.clinicId, protocol.id]),
    db.all(`SELECT id,event_type eventType,severity,description,occurred_at occurredAt,created_at createdAt
      FROM surgical_events WHERE clinic_id=? AND protocol_id=? ORDER BY occurred_at,id`, [current.clinicId, protocol.id]),
    db.all(`SELECT u.id,u.item_id itemId,u.warehouse_id warehouseId,u.batch_id batchId,u.item_name_snapshot itemName,
      u.unit_snapshot unit,u.batch_number_snapshot batchNumber,u.serial_number_snapshot serialNumber,
      u.expires_at_snapshot expiresAt,u.quantity,u.implant_identifier implantIdentifier,u.movement_id movementId,u.created_at createdAt
      FROM surgical_material_usages u WHERE u.clinic_id=? AND u.protocol_id=? ORDER BY u.created_at`, [current.clinicId, protocol.id]),
    db.all(`SELECT id,observed_at observedAt,consciousness,pain_score painScore,temperature,note,created_at createdAt
      FROM surgical_recovery_observations WHERE clinic_id=? AND protocol_id=? ORDER BY observed_at,id`, [current.clinicId, protocol.id]),
    db.all(`SELECT id,from_status fromStatus,to_status toStatus,reason,created_at createdAt
      FROM surgical_protocol_history WHERE clinic_id=? AND protocol_id=? ORDER BY created_at,id`, [current.clinicId, protocol.id]),
  ]);
  return {
    id: protocol.id,
    episodeId: protocol.episode_id,
    appointmentId: protocol.appointment_id,
    medicalRecordId: protocol.medical_record_id,
    procedureName: protocol.procedure_name,
    preopAssessment: protocol.preop_assessment,
    riskClass: protocol.risk_class,
    consentStatus: protocol.consent_status,
    consentReference: protocol.consent_reference,
    consentPurpose: protocol.consent_purpose,
    consentConfirmedAt: protocol.consent_confirmed_at,
    status: protocol.status,
    complicationsSummary: protocol.complications_summary,
    dischargePlan: protocol.discharge_plan,
    cancellationReason: protocol.cancellation_reason,
    startedAt: protocol.started_at,
    recoveryStartedAt: protocol.recovery_started_at,
    completedAt: protocol.completed_at,
    createdAt: protocol.created_at,
    checklist: checklist.map((item) => ({ ...item, required: Boolean(item.required) })),
    team,
    medications: medications.map((item) => ({ ...item, dose: Number(item.dose) })),
    monitoring: monitoring.map((item) => ({
      ...item,
      heartRate: item.heartRate === null ? null : Number(item.heartRate),
      respiratoryRate: item.respiratoryRate === null ? null : Number(item.respiratoryRate),
      temperature: item.temperature === null ? null : Number(item.temperature),
      spo2: item.spo2 === null ? null : Number(item.spo2),
      systolicPressure: item.systolicPressure === null ? null : Number(item.systolicPressure),
      diastolicPressure: item.diastolicPressure === null ? null : Number(item.diastolicPressure),
      etco2: item.etco2 === null ? null : Number(item.etco2),
    })),
    events,
    materials: materials.map((item) => ({ ...item, quantity: Number(item.quantity) })),
    recovery: recovery.map((item) => ({
      ...item,
      painScore: item.painScore === null ? null : Number(item.painScore),
      temperature: item.temperature === null ? null : Number(item.temperature),
    })),
    history,
  };
}

async function materialPlan(db, current, itemId, warehouseId, quantity) {
  const item = await db.get(
    `SELECT i.id,i.name,i.status,i.track_serials,u.symbol unit,c.depletion_strategy,w.id warehouse_id,w.name warehouse_name,w.branch_id
     FROM inventory_items i
     JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
     JOIN inventory_categories c ON c.id=i.category_id AND c.clinic_id=i.clinic_id
     JOIN inventory_warehouses w ON w.id=? AND w.clinic_id=i.clinic_id AND w.status='active'
     WHERE i.clinic_id=? AND i.id=?`,
    [warehouseId, current.clinicId, itemId],
  );
  if (!item) throw problem(404, "inventory_reference_not_found", "Активная позиция или склад не найдены");
  if (item.status !== "active") throw problem(409, "inventory_reference_inactive", "Складская позиция деактивирована");
  const orderBy = item.depletion_strategy === "fifo"
    ? "b.created_at,b.id"
    : "CASE WHEN b.expires_at IS NULL THEN 1 ELSE 0 END,b.expires_at,b.created_at,b.id";
  const batches = await db.all(
    `WITH ledger AS (
       SELECT batch_id,SUM(quantity_delta) on_hand FROM inventory_stock_movements
       WHERE clinic_id=? AND item_id=? AND warehouse_id=? GROUP BY batch_id
     ), reserved AS (
       SELECT a.batch_id,SUM(a.quantity) quantity FROM inventory_reservation_allocations a
       JOIN inventory_reservations r ON r.id=a.reservation_id AND r.clinic_id=a.clinic_id
       WHERE a.clinic_id=? AND r.warehouse_id=? AND r.status='active' GROUP BY a.batch_id
     )
     SELECT b.*,l.on_hand-COALESCE(r.quantity,0) available
     FROM inventory_batches b JOIN ledger l ON l.batch_id=b.id LEFT JOIN reserved r ON r.batch_id=b.id
     WHERE b.clinic_id=? AND b.item_id=? AND (b.expires_at IS NULL OR b.expires_at>=date('now'))
       AND l.on_hand-COALESCE(r.quantity,0)>? ORDER BY ${orderBy}`,
    [current.clinicId, item.id, item.warehouse_id, current.clinicId, item.warehouse_id, current.clinicId, item.id, EPSILON],
  );
  let remaining = quantity;
  const allocations = [];
  for (const batch of batches) {
    if (remaining <= EPSILON) break;
    const allocated = Math.round(Math.min(Number(batch.available), remaining) * 1e6) / 1e6;
    allocations.push({ ...batch, quantity: allocated });
    remaining = Math.round((remaining - allocated) * 1e6) / 1e6;
  }
  if (remaining > EPSILON) throw problem(409, "insufficient_inventory", `Недостаточно «${item.name}»: дефицит ${remaining} ${item.unit}`);
  return { item, allocations };
}

export async function initializeSurgery(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS surgical_protocols (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      episode_id TEXT NOT NULL REFERENCES clinical_episodes(id) ON DELETE RESTRICT,
      appointment_id INTEGER NOT NULL REFERENCES clinic_appointments(id) ON DELETE RESTRICT,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE RESTRICT,
      branch_id INTEGER REFERENCES clinic_branches(id) ON DELETE RESTRICT,
      procedure_name TEXT NOT NULL,
      preop_assessment TEXT NOT NULL DEFAULT '',
      risk_class TEXT NOT NULL CHECK(risk_class IN ('asa_1','asa_2','asa_3','asa_4','asa_5','emergency')),
      consent_status TEXT NOT NULL DEFAULT 'pending' CHECK(consent_status IN ('pending','confirmed')),
      consent_reference TEXT NOT NULL DEFAULT '',
      consent_purpose TEXT NOT NULL DEFAULT '',
      consent_confirmed_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      consent_confirmed_at DATETIME,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','in_progress','recovery','completed','cancelled')),
      complications_summary TEXT NOT NULL DEFAULT '',
      discharge_plan TEXT NOT NULL DEFAULT '',
      cancellation_reason TEXT NOT NULL DEFAULT '',
      started_at DATETIME,
      recovery_started_at DATETIME,
      completed_at DATETIME,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      completed_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,episode_id)
    );
    CREATE INDEX IF NOT EXISTS idx_surgical_protocols_episode ON surgical_protocols(clinic_id,episode_id,status);

    CREATE TABLE IF NOT EXISTS surgical_checklist_items (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES surgical_protocols(id) ON DELETE RESTRICT,
      code TEXT NOT NULL, label TEXT NOT NULL, is_required INTEGER NOT NULL CHECK(is_required IN (0,1)),
      position INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','deviated')),
      deviation_reason TEXT NOT NULL DEFAULT '', resolved_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      resolved_at DATETIME, UNIQUE(protocol_id,code)
    );
    CREATE TABLE IF NOT EXISTS surgical_team_members (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES surgical_protocols(id) ON DELETE RESTRICT,
      role TEXT NOT NULL CHECK(role IN ('surgeon','anesthetist','assistant','observer')),
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT, name_snapshot TEXT NOT NULL,
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(protocol_id,role,membership_id)
    );
    CREATE TABLE IF NOT EXISTS surgical_medications (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES surgical_protocols(id) ON DELETE RESTRICT,
      drug_name_snapshot TEXT NOT NULL, dose REAL NOT NULL CHECK(dose>0), dose_unit TEXT NOT NULL, route TEXT NOT NULL,
      administered_at DATETIME NOT NULL, note TEXT NOT NULL DEFAULT '', actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS surgical_monitoring_observations (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES surgical_protocols(id) ON DELETE RESTRICT, observed_at DATETIME NOT NULL,
      heart_rate REAL, respiratory_rate REAL, temperature REAL, spo2 REAL, systolic_pressure REAL, diastolic_pressure REAL, etco2 REAL,
      note TEXT NOT NULL DEFAULT '', actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS surgical_events (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES surgical_protocols(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL CHECK(event_type IN ('anesthesia_start','incision','procedure','complication','anesthesia_end','other')),
      severity TEXT NOT NULL CHECK(severity IN ('info','warning','critical')), description TEXT NOT NULL, occurred_at DATETIME NOT NULL,
      actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS surgical_material_usages (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES surgical_protocols(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      batch_id TEXT NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT,
      item_name_snapshot TEXT NOT NULL, unit_snapshot TEXT NOT NULL, batch_number_snapshot TEXT NOT NULL DEFAULT '',
      serial_number_snapshot TEXT NOT NULL DEFAULT '', expires_at_snapshot DATE, quantity REAL NOT NULL CHECK(quantity>0),
      implant_identifier TEXT NOT NULL DEFAULT '', movement_id TEXT NOT NULL UNIQUE REFERENCES inventory_stock_movements(id) ON DELETE RESTRICT,
      actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS surgical_recovery_observations (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES surgical_protocols(id) ON DELETE RESTRICT, observed_at DATETIME NOT NULL,
      consciousness TEXT NOT NULL, pain_score REAL CHECK(pain_score>=0 AND pain_score<=10), temperature REAL,
      note TEXT NOT NULL DEFAULT '', actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS surgical_protocol_history (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES surgical_protocols(id) ON DELETE RESTRICT,
      from_status TEXT NOT NULL, to_status TEXT NOT NULL, reason TEXT NOT NULL,
      actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TRIGGER IF NOT EXISTS trg_surgical_protocols_no_delete BEFORE DELETE ON surgical_protocols
      BEGIN SELECT RAISE(ABORT,'surgical protocol cannot be deleted'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_checklist_no_delete BEFORE DELETE ON surgical_checklist_items
      BEGIN SELECT RAISE(ABORT,'surgical checklist cannot be deleted'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_team_no_update BEFORE UPDATE ON surgical_team_members
      BEGIN SELECT RAISE(ABORT,'surgical team snapshot is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_team_no_delete BEFORE DELETE ON surgical_team_members
      BEGIN SELECT RAISE(ABORT,'surgical team snapshot is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_medications_no_update BEFORE UPDATE ON surgical_medications
      BEGIN SELECT RAISE(ABORT,'surgical medication is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_medications_no_delete BEFORE DELETE ON surgical_medications
      BEGIN SELECT RAISE(ABORT,'surgical medication is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_monitoring_no_update BEFORE UPDATE ON surgical_monitoring_observations
      BEGIN SELECT RAISE(ABORT,'surgical monitoring is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_monitoring_no_delete BEFORE DELETE ON surgical_monitoring_observations
      BEGIN SELECT RAISE(ABORT,'surgical monitoring is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_events_no_update BEFORE UPDATE ON surgical_events
      BEGIN SELECT RAISE(ABORT,'surgical event is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_events_no_delete BEFORE DELETE ON surgical_events
      BEGIN SELECT RAISE(ABORT,'surgical event is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_materials_no_update BEFORE UPDATE ON surgical_material_usages
      BEGIN SELECT RAISE(ABORT,'surgical material traceability is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_materials_no_delete BEFORE DELETE ON surgical_material_usages
      BEGIN SELECT RAISE(ABORT,'surgical material traceability is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_recovery_no_update BEFORE UPDATE ON surgical_recovery_observations
      BEGIN SELECT RAISE(ABORT,'surgical recovery observation is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_recovery_no_delete BEFORE DELETE ON surgical_recovery_observations
      BEGIN SELECT RAISE(ABORT,'surgical recovery observation is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_history_no_update BEFORE UPDATE ON surgical_protocol_history
      BEGIN SELECT RAISE(ABORT,'surgical history is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_surgical_history_no_delete BEFORE DELETE ON surgical_protocol_history
      BEGIN SELECT RAISE(ABORT,'surgical history is immutable'); END;
  `);
}

export function registerSurgeryRoutes({ app, db, requirePermission }) {
  app.get("/api/clinical-episodes/:episodeId/surgery-protocol", ...requirePermission("surgery.view"), route(async (req, res) => {
    const current = actor(req);
    const episode = await db.get("SELECT id FROM clinical_episodes WHERE clinic_id=? AND id=?", [current.clinicId, req.params.episodeId]);
    if (!episode) throw problem(404, "episode_not_found", "Клинический эпизод не найден");
    const protocol = await db.get("SELECT * FROM surgical_protocols WHERE clinic_id=? AND episode_id=?", [current.clinicId, episode.id]);
    const staff = await db.all(`SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id
      WHERE m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0 ORDER BY a.name`, [current.clinicId]);
    res.json({ protocol: protocol ? await protocolPayload(db, current, protocol) : null, staff });
  }));

  app.post("/api/clinical-episodes/:episodeId/surgery-protocol", ...requirePermission("surgery.manage"), route(async (req, res) => {
    const current = actor(req);
    const episode = await activeEpisode(db, current, req.params.episodeId);
    const riskClass = String(req.body.riskClass || "");
    if (!RISK_CLASSES.has(riskClass)) throw problem(400, "invalid_risk_class", "Выберите классификацию анестезиологического риска");
    const existing = await db.get("SELECT id FROM surgical_protocols WHERE clinic_id=? AND episode_id=?", [current.clinicId, episode.id]);
    if (existing) return res.json({ id: existing.id, replayed: true });
    const id = crypto.randomUUID();
    await withTransaction(db, async (tx) => {
      await tx.run(`INSERT INTO surgical_protocols
        (id,clinic_id,episode_id,appointment_id,medical_record_id,branch_id,procedure_name,preop_assessment,risk_class,created_by_account_id)
        VALUES (?,?,?,?,?,?,?,?,?,?)`, [id,current.clinicId,episode.id,episode.appointment_id,episode.medical_record_id,episode.branch_id,
        requiredText(req.body.procedureName,"Название операции",300),optionalText(req.body.preopAssessment,3000),riskClass,current.accountId]);
      const defaults = [
        ["patient_identity","Идентификация пациента и стороны операции",1],
        ["fasting","Проверен режим голодной диеты",1],
        ["allergies","Проверены аллергии, хронические состояния и активные препараты",1],
        ["consent","Проверено информированное согласие",1],
        ["diagnostics","Оценены необходимые исследования и анализы",1],
        ["equipment","Проверены оборудование, кислород и аварийный набор",1],
        ["implant_plan","Проверена потребность в имплантах и материалах",0],
      ];
      for (let position=0;position<defaults.length;position+=1) {
        const [code,label,required] = defaults[position];
        await tx.run("INSERT INTO surgical_checklist_items (id,clinic_id,protocol_id,code,label,is_required,position) VALUES (?,?,?,?,?,?,?)",
          [crypto.randomUUID(),current.clinicId,id,code,label,required,position]);
      }
      await tx.run("INSERT INTO surgical_protocol_history (id,clinic_id,protocol_id,from_status,to_status,reason,actor_membership_id) VALUES (?,?,?,'','draft','Протокол создан',?)",
        [crypto.randomUUID(),current.clinicId,id,current.membershipId]);
      await audit(tx,req,"create",id,{episodeId:episode.id,riskClass,procedureName:req.body.procedureName});
    });
    res.status(201).json({ id, status: "draft" });
  }));

  app.post("/api/surgery-protocols/:id/checklist/:itemId/resolve", ...requirePermission("surgery.manage"), route(async (req, res) => {
    const current = actor(req), protocol = await protocolRow(db,current,req.params.id);
    if (protocol.status !== "draft") throw problem(409,"protocol_locked","Pre-op checklist фиксируется до начала операции");
    const status = String(req.body.status || "");
    if (!["completed","deviated"].includes(status)) throw problem(400,"invalid_checklist_status","Выберите выполнено или отклонение");
    const reason = status === "deviated" ? requiredText(req.body.reason,"Клиническая причина",1000) : "";
    const item = await db.get("SELECT * FROM surgical_checklist_items WHERE clinic_id=? AND protocol_id=? AND id=?",[current.clinicId,protocol.id,req.params.itemId]);
    if (!item) throw problem(404,"checklist_item_not_found","Пункт checklist не найден");
    if (item.status !== "pending") return res.json({ id:item.id,status:item.status,replayed:true });
    await withTransaction(db, async (tx) => {
      await tx.run("UPDATE surgical_checklist_items SET status=?,deviation_reason=?,resolved_by_membership_id=?,resolved_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending'",
        [status,reason,current.membershipId,item.id]);
      await audit(tx,req,"checklist_resolve",protocol.id,{itemId:item.id,code:item.code,status,reason});
    });
    res.json({ id:item.id,status });
  }));

  app.post("/api/surgery-protocols/:id/consent", ...requirePermission("surgery.manage"), route(async (req,res) => {
    const current=actor(req), protocol=await protocolRow(db,current,req.params.id);
    if(protocol.status!=="draft")throw problem(409,"protocol_locked","Согласие подтверждается до начала операции");
    const reference=requiredText(req.body.reference,"Ссылка или номер согласия",300), purpose=requiredText(req.body.purpose,"Цель согласия",500);
    await withTransaction(db,async(tx)=>{
      await tx.run("UPDATE surgical_protocols SET consent_status='confirmed',consent_reference=?,consent_purpose=?,consent_confirmed_by_membership_id=?,consent_confirmed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [reference,purpose,current.membershipId,protocol.id]);
      await audit(tx,req,"consent_confirm",protocol.id,{reference,purpose});
    });
    res.json({id:protocol.id,consentStatus:"confirmed"});
  }));

  app.post("/api/surgery-protocols/:id/team", ...requirePermission("surgery.manage"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(protocol.status!=="draft")throw problem(409,"protocol_locked","Команда фиксируется до начала операции");
    const role=String(req.body.role||""); if(!TEAM_ROLES.has(role))throw problem(400,"invalid_team_role","Выберите роль в операционной команде");
    const member=await staffMember(db,current,req.body.membershipId),id=crypto.randomUUID();
    try { await withTransaction(db,async(tx)=>{
      await tx.run("INSERT INTO surgical_team_members (id,clinic_id,protocol_id,role,membership_id,name_snapshot,created_by_membership_id) VALUES (?,?,?,?,?,?,?)",
        [id,current.clinicId,protocol.id,role,member.id,member.name,current.membershipId]);
      await audit(tx,req,"team_add",protocol.id,{teamMemberId:id,role,membershipId:member.id});
    }); } catch(error) { if(String(error?.message||"").includes("UNIQUE"))return res.json({replayed:true}); throw error; }
    res.status(201).json({id,role,membershipId:member.id,name:member.name});
  }));

  app.post("/api/surgery-protocols/:id/start", ...requirePermission("surgery.manage"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(protocol.status==="in_progress")return res.json({id:protocol.id,status:protocol.status,replayed:true});
    if(protocol.status!=="draft")throw problem(409,"invalid_transition","Операцию нельзя начать из текущего статуса");
    if(protocol.consent_status!=="confirmed")throw problem(409,"consent_required","Перед началом подтвердите информированное согласие");
    const pending=await db.get("SELECT COUNT(*) count FROM surgical_checklist_items WHERE clinic_id=? AND protocol_id=? AND is_required=1 AND status='pending'",[current.clinicId,protocol.id]);
    if(Number(pending.count)>0)throw problem(409,"checklist_incomplete","Разрешите все обязательные пункты pre-op checklist");
    const roles=await db.all("SELECT DISTINCT role FROM surgical_team_members WHERE clinic_id=? AND protocol_id=?",[current.clinicId,protocol.id]);
    const roleSet=new Set(roles.map(item=>item.role));
    if(!roleSet.has("surgeon")||!roleSet.has("anesthetist"))throw problem(409,"team_incomplete","Укажите хирурга и анестезиолога");
    await withTransaction(db,async(tx)=>{
      await tx.run("UPDATE surgical_protocols SET status='in_progress',started_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='draft'",[protocol.id]);
      await tx.run("INSERT INTO surgical_protocol_history (id,clinic_id,protocol_id,from_status,to_status,reason,actor_membership_id) VALUES (?,?,?,'draft','in_progress','Операция начата',?)",[crypto.randomUUID(),current.clinicId,protocol.id,current.membershipId]);
      await audit(tx,req,"start",protocol.id,{});
    });
    res.json({id:protocol.id,status:"in_progress"});
  }));

  app.post("/api/surgery-protocols/:id/medications", ...requirePermission("surgery.manage"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(protocol.status!=="in_progress")throw problem(409,"protocol_not_in_progress","Препарат фиксируется во время операции");
    const id=crypto.randomUUID(), administeredAt=iso(req.body.administeredAt,"Время введения",new Date().toISOString());
    await withTransaction(db,async(tx)=>{
      await tx.run(`INSERT INTO surgical_medications
        (id,clinic_id,protocol_id,drug_name_snapshot,dose,dose_unit,route,administered_at,note,actor_membership_id)
        VALUES (?,?,?,?,?,?,?,?,?,?)`,[id,current.clinicId,protocol.id,requiredText(req.body.drugName,"Препарат",300),positiveNumber(req.body.dose,"Доза"),requiredText(req.body.doseUnit,"Единица дозы",50),requiredText(req.body.route,"Путь введения",100),administeredAt,optionalText(req.body.note,1000),current.membershipId]);
      await audit(tx,req,"medication_add",protocol.id,{medicationId:id,drugName:req.body.drugName,dose:req.body.dose,doseUnit:req.body.doseUnit,route:req.body.route,administeredAt});
    });
    res.status(201).json({id});
  }));

  app.post("/api/surgery-protocols/:id/monitoring", ...requirePermission("surgery.manage"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(!["in_progress","recovery"].includes(protocol.status))throw problem(409,"protocol_not_active","Мониторинг доступен во время операции и восстановления");
    const values={
      heartRate:optionalNumber(req.body.heartRate,"ЧСС",{min:0,max:500}), respiratoryRate:optionalNumber(req.body.respiratoryRate,"ЧДД",{min:0,max:300}),
      temperature:optionalNumber(req.body.temperature,"Температура",{min:20,max:50}), spo2:optionalNumber(req.body.spo2,"SpO2",{min:0,max:100}),
      systolicPressure:optionalNumber(req.body.systolicPressure,"Систолическое давление",{min:0,max:400}), diastolicPressure:optionalNumber(req.body.diastolicPressure,"Диастолическое давление",{min:0,max:300}),
      etco2:optionalNumber(req.body.etco2,"EtCO2",{min:0,max:200}),
    };
    if(Object.values(values).every(value=>value===null)&&!String(req.body.note||"").trim())throw problem(400,"monitoring_empty","Укажите показатель или наблюдение");
    const id=crypto.randomUUID(),observedAt=iso(req.body.observedAt,"Время наблюдения",new Date().toISOString());
    await withTransaction(db,async(tx)=>{
      await tx.run(`INSERT INTO surgical_monitoring_observations
        (id,clinic_id,protocol_id,observed_at,heart_rate,respiratory_rate,temperature,spo2,systolic_pressure,diastolic_pressure,etco2,note,actor_membership_id)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,[id,current.clinicId,protocol.id,observedAt,values.heartRate,values.respiratoryRate,values.temperature,values.spo2,values.systolicPressure,values.diastolicPressure,values.etco2,optionalText(req.body.note,1000),current.membershipId]);
      await audit(tx,req,"monitoring_add",protocol.id,{observationId:id,observedAt,values});
    });
    res.status(201).json({id});
  }));

  app.post("/api/surgery-protocols/:id/events", ...requirePermission("surgery.manage"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(!["in_progress","recovery"].includes(protocol.status))throw problem(409,"protocol_not_active","События фиксируются во время операции и восстановления");
    const eventType=String(req.body.eventType||""),severity=String(req.body.severity||"info");
    if(!EVENT_TYPES.has(eventType)||!EVENT_SEVERITIES.has(severity))throw problem(400,"invalid_event","Некорректный тип или важность события");
    const id=crypto.randomUUID(),occurredAt=iso(req.body.occurredAt,"Время события",new Date().toISOString()),description=requiredText(req.body.description,"Описание события",2000);
    await withTransaction(db,async(tx)=>{
      await tx.run("INSERT INTO surgical_events (id,clinic_id,protocol_id,event_type,severity,description,occurred_at,actor_membership_id) VALUES (?,?,?,?,?,?,?,?)",[id,current.clinicId,protocol.id,eventType,severity,description,occurredAt,current.membershipId]);
      await audit(tx,req,"event_add",protocol.id,{eventId:id,eventType,severity,occurredAt});
    });
    res.status(201).json({id});
  }));

  app.get("/api/surgery-protocols/:id/material-options", ...requirePermission("surgery.materials"), route(async(req,res)=>{
    const current=actor(req); await protocolRow(db,current,req.params.id);
    if(!req.currentUser.permissions.includes("inventory.view"))throw problem(403,"forbidden","Нет права просмотра склада");
    const [items,warehouses]=await Promise.all([
      db.all(`SELECT i.id,i.name,u.symbol unit FROM inventory_items i JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id WHERE i.clinic_id=? AND i.status='active' ORDER BY i.name LIMIT 100`,[current.clinicId]),
      db.all("SELECT id,name,branch_id branchId FROM inventory_warehouses WHERE clinic_id=? AND status='active' ORDER BY name",[current.clinicId]),
    ]);
    res.json({items,warehouses});
  }));

  app.post("/api/surgery-protocols/:id/materials", ...requirePermission("surgery.materials"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(!req.currentUser.permissions.includes("inventory.manage"))throw problem(403,"forbidden","Списание требует права управления складом");
    if(protocol.status!=="in_progress")throw problem(409,"protocol_not_in_progress","Материалы списываются во время операции");
    const quantity=positiveNumber(req.body.quantity,"Количество"),plan=await materialPlan(db,current,String(req.body.itemId||""),String(req.body.warehouseId||""),quantity);
    if(plan.item.branch_id&&protocol.branch_id&&Number(plan.item.branch_id)!==Number(protocol.branch_id))throw problem(409,"warehouse_branch_mismatch","Склад относится к другому филиалу");
    const implantIdentifier=optionalText(req.body.implantIdentifier,300);
    if(implantIdentifier&&(!plan.item.track_serials||plan.allocations.length!==1||quantity!==1))throw problem(409,"implant_traceability_required","Имплант должен списываться одной единицей из серийной партии");
    const usages=[];
    await withTransaction(db,async(tx)=>{
      for(const allocation of plan.allocations){
        const usageId=crypto.randomUUID(),movementId=crypto.randomUUID();
        await tx.run(`INSERT INTO inventory_stock_movements
          (id,clinic_id,item_id,warehouse_id,batch_id,movement_type,quantity_delta,unit_cost,source_type,source_id,source_line_id,note,actor_membership_id,actor_account_id)
          VALUES (?,?,?,?,?,'receipt',?,?,?,?,?,?,?,?)`,[movementId,current.clinicId,plan.item.id,plan.item.warehouse_id,allocation.id,-allocation.quantity,Number(allocation.purchase_price),"surgery_protocol",protocol.id,usageId,`Операция: ${protocol.procedure_name}`,current.membershipId,current.accountId]);
        await tx.run(`INSERT INTO surgical_material_usages
          (id,clinic_id,protocol_id,item_id,warehouse_id,batch_id,item_name_snapshot,unit_snapshot,batch_number_snapshot,serial_number_snapshot,expires_at_snapshot,quantity,implant_identifier,movement_id,actor_membership_id)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[usageId,current.clinicId,protocol.id,plan.item.id,plan.item.warehouse_id,allocation.id,plan.item.name,plan.item.unit,allocation.batch_number,allocation.serial_number,allocation.expires_at,allocation.quantity,implantIdentifier,movementId,current.membershipId]);
        usages.push({id:usageId,batchId:allocation.id,batchNumber:allocation.batch_number,serialNumber:allocation.serial_number,quantity:allocation.quantity,movementId});
      }
      await audit(tx,req,"material_consume",protocol.id,{itemId:plan.item.id,warehouseId:plan.item.warehouse_id,quantity,implantIdentifier,usages});
    });
    res.status(201).json({itemId:plan.item.id,quantity,usages});
  }));

  app.post("/api/surgery-protocols/:id/recovery/start", ...requirePermission("surgery.manage"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(protocol.status==="recovery")return res.json({id:protocol.id,status:"recovery",replayed:true});
    if(protocol.status!=="in_progress")throw problem(409,"invalid_transition","Восстановление начинается после активной операции");
    const count=await db.get("SELECT COUNT(*) count FROM surgical_monitoring_observations WHERE clinic_id=? AND protocol_id=?",[current.clinicId,protocol.id]);
    if(Number(count.count)===0)throw problem(409,"monitoring_required","Перед recovery зафиксируйте хотя бы одно наблюдение мониторинга");
    await withTransaction(db,async(tx)=>{
      await tx.run("UPDATE surgical_protocols SET status='recovery',recovery_started_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='in_progress'",[protocol.id]);
      await tx.run("INSERT INTO surgical_protocol_history (id,clinic_id,protocol_id,from_status,to_status,reason,actor_membership_id) VALUES (?,?,?,'in_progress','recovery','Операция завершена, начато восстановление',?)",[crypto.randomUUID(),current.clinicId,protocol.id,current.membershipId]);
      await audit(tx,req,"recovery_start",protocol.id,{});
    });
    res.json({id:protocol.id,status:"recovery"});
  }));

  app.post("/api/surgery-protocols/:id/recovery", ...requirePermission("surgery.manage"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(protocol.status!=="recovery")throw problem(409,"protocol_not_in_recovery","Наблюдение добавляется на этапе восстановления");
    const id=crypto.randomUUID(),observedAt=iso(req.body.observedAt,"Время наблюдения",new Date().toISOString());
    await withTransaction(db,async(tx)=>{
      await tx.run(`INSERT INTO surgical_recovery_observations
        (id,clinic_id,protocol_id,observed_at,consciousness,pain_score,temperature,note,actor_membership_id)
        VALUES (?,?,?,?,?,?,?,?,?)`,[id,current.clinicId,protocol.id,observedAt,requiredText(req.body.consciousness,"Сознание",300),optionalNumber(req.body.painScore,"Боль",{min:0,max:10}),optionalNumber(req.body.temperature,"Температура",{min:20,max:50}),optionalText(req.body.note,1000),current.membershipId]);
      await audit(tx,req,"recovery_observation",protocol.id,{observationId:id,observedAt});
    });
    res.status(201).json({id});
  }));

  app.post("/api/surgery-protocols/:id/complete", ...requirePermission("surgery.complete"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(protocol.status==="completed")return res.json({id:protocol.id,status:"completed",replayed:true});
    if(protocol.status!=="recovery")throw problem(409,"invalid_transition","Протокол завершается после этапа восстановления");
    const recovery=await db.get("SELECT COUNT(*) count FROM surgical_recovery_observations WHERE clinic_id=? AND protocol_id=?",[current.clinicId,protocol.id]);
    if(Number(recovery.count)===0)throw problem(409,"recovery_observation_required","Зафиксируйте состояние пациента после операции");
    const complicationsSummary=requiredText(req.body.complicationsSummary,"Осложнения или их отсутствие",3000),dischargePlan=requiredText(req.body.dischargePlan,"План выписки",5000);
    await withTransaction(db,async(tx)=>{
      await tx.run("UPDATE surgical_protocols SET status='completed',complications_summary=?,discharge_plan=?,completed_by_membership_id=?,completed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='recovery'",[complicationsSummary,dischargePlan,current.membershipId,protocol.id]);
      await tx.run("INSERT INTO surgical_protocol_history (id,clinic_id,protocol_id,from_status,to_status,reason,actor_membership_id) VALUES (?,?,?,'recovery','completed','Протокол завершён и план выписки зафиксирован',?)",[crypto.randomUUID(),current.clinicId,protocol.id,current.membershipId]);
      await audit(tx,req,"complete",protocol.id,{complicationsSummary,dischargePlan});
    });
    res.json({id:protocol.id,status:"completed"});
  }));

  app.post("/api/surgery-protocols/:id/cancel", ...requirePermission("surgery.complete"), route(async(req,res)=>{
    const current=actor(req),protocol=await protocolRow(db,current,req.params.id);
    if(protocol.status==="cancelled")return res.json({id:protocol.id,status:"cancelled",replayed:true});
    if(protocol.status!=="draft")throw problem(409,"invalid_transition","После начала операцию нельзя отменить переписыванием протокола");
    const reason=requiredText(req.body.reason,"Причина отмены",2000);
    await withTransaction(db,async(tx)=>{
      await tx.run("UPDATE surgical_protocols SET status='cancelled',cancellation_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='draft'",[reason,protocol.id]);
      await tx.run("INSERT INTO surgical_protocol_history (id,clinic_id,protocol_id,from_status,to_status,reason,actor_membership_id) VALUES (?,?,?,'draft','cancelled',?,?)",[crypto.randomUUID(),current.clinicId,protocol.id,reason,current.membershipId]);
      await audit(tx,req,"cancel",protocol.id,{reason});
    });
    res.json({id:protocol.id,status:"cancelled"});
  }));
}
