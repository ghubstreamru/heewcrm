import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { treatmentPlansForEpisode } from "./treatment-plans.js";
import { laboratoryOrdersForEpisode } from "./laboratory.js";

const UUID_SQL = `lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-' || substr('89ab',abs(random()) % 4 + 1,1) || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6)))`;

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

function requiredText(value, label, limit = 500) {
  const normalized = String(value || "").trim();
  if (!normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  return normalized.slice(0, limit);
}

function positiveId(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw problem(400, "invalid_input", `${label}: некорректный ID`);
  return parsed;
}

function iso(value, label) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw problem(400, "invalid_input", `${label}: некорректная дата`);
  return date.toISOString();
}

async function ensureColumn(db, table, column, definition) {
  const columns = await db.all(`PRAGMA table_info(${table})`);
  if (!columns.some((item) => item.name === column)) await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

export async function initializeClinicalEpisodes(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinical_episodes (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      branch_id INTEGER REFERENCES clinic_branches(id) ON DELETE SET NULL,
      appointment_id INTEGER NOT NULL REFERENCES clinic_appointments(id) ON DELETE RESTRICT,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      pet_id INTEGER REFERENCES pets(id) ON DELETE SET NULL,
      doctor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','cancelled')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, appointment_id)
    );
    CREATE INDEX IF NOT EXISTS idx_clinical_episodes_patient ON clinical_episodes(clinic_id,pet_id,created_at DESC);

    CREATE TABLE IF NOT EXISTS clinical_episode_services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      episode_id TEXT NOT NULL REFERENCES clinical_episodes(id) ON DELETE RESTRICT,
      medical_record_id INTEGER REFERENCES medical_records(id) ON DELETE SET NULL,
      service_id INTEGER NOT NULL REFERENCES clinic_services(id) ON DELETE RESTRICT,
      invoice_id INTEGER NOT NULL REFERENCES clinic_invoices(id) ON DELETE RESTRICT,
      invoice_item_id INTEGER NOT NULL REFERENCES clinic_invoice_items(id) ON DELETE RESTRICT,
      quantity REAL NOT NULL CHECK(quantity > 0),
      unit_price REAL NOT NULL CHECK(unit_price >= 0),
      total REAL NOT NULL CHECK(total >= 0),
      service_name_snapshot TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'performed' CHECK(status IN ('performed','cancelled')),
      idempotency_key TEXT NOT NULL,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_episode_services_episode ON clinical_episode_services(clinic_id,episode_id,created_at);

    CREATE TABLE IF NOT EXISTS clinical_episode_actions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      episode_id TEXT NOT NULL REFERENCES clinical_episodes(id) ON DELETE RESTRICT,
      action_type TEXT NOT NULL CHECK(action_type IN ('follow_up','task')),
      idempotency_key TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER NOT NULL,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_episode_actions_episode ON clinical_episode_actions(clinic_id,episode_id,created_at);
  `);

  for (const [table, definition] of [
    ["clinic_appointments", "TEXT"],
    ["medical_records", "TEXT"],
    ["medical_record_items", "TEXT"],
    ["clinic_invoices", "TEXT"],
    ["clinic_tasks", "TEXT"],
    ["follow_up_plans", "TEXT"],
  ]) await ensureColumn(db, table, "episode_id", definition);

  await db.exec(`
    INSERT OR IGNORE INTO clinical_episodes
      (id,clinic_id,branch_id,appointment_id,client_id,pet_id,doctor_membership_id,status)
    SELECT ${UUID_SQL},c.id,a.clinic_id,a.id,a.canonical_client_id,a.pet_id,a.doctor_membership_id,
      CASE WHEN a.status='completed' THEN 'completed' WHEN a.status IN ('cancelled','no_show') THEN 'cancelled' ELSE 'active' END
    FROM clinic_appointments a JOIN clinics c ON c.subdomain=a.subdomain
    WHERE NOT EXISTS (SELECT 1 FROM clinical_episodes e WHERE e.clinic_id=c.id AND e.appointment_id=a.id);

    UPDATE clinic_appointments SET episode_id=(SELECT e.id FROM clinical_episodes e WHERE e.appointment_id=clinic_appointments.id)
      WHERE episode_id IS NULL OR episode_id='';
    UPDATE medical_records SET episode_id=(SELECT a.episode_id FROM clinic_appointments a WHERE a.id=medical_records.admission_id)
      WHERE admission_id IS NOT NULL AND (episode_id IS NULL OR episode_id='');
    UPDATE medical_record_items SET episode_id=(SELECT m.episode_id FROM medical_records m WHERE m.id=medical_record_items.medical_record_id)
      WHERE episode_id IS NULL OR episode_id='';
    UPDATE clinic_invoices SET episode_id=(SELECT a.episode_id FROM clinic_appointments a WHERE a.id=clinic_invoices.appointment_id)
      WHERE appointment_id IS NOT NULL AND (episode_id IS NULL OR episode_id='');
    UPDATE clinic_tasks SET episode_id=COALESCE(
      (SELECT a.episode_id FROM clinic_appointments a WHERE a.id=clinic_tasks.appointment_id),
      (SELECT m.episode_id FROM medical_records m WHERE m.id=clinic_tasks.medical_record_id))
      WHERE episode_id IS NULL OR episode_id='';
    UPDATE follow_up_plans SET episode_id=(SELECT a.episode_id FROM clinic_appointments a WHERE a.id=follow_up_plans.source_appointment_id)
      WHERE source_appointment_id IS NOT NULL AND (episode_id IS NULL OR episode_id='');

    CREATE INDEX IF NOT EXISTS idx_appointments_episode ON clinic_appointments(episode_id);
    CREATE INDEX IF NOT EXISTS idx_medical_records_episode ON medical_records(clinic_id,episode_id);
    CREATE INDEX IF NOT EXISTS idx_medical_items_episode ON medical_record_items(clinic_id,episode_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_episode ON clinic_invoices(subdomain,episode_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_episode ON clinic_tasks(clinic_id,episode_id);
    CREATE INDEX IF NOT EXISTS idx_followups_episode ON follow_up_plans(clinic_id,episode_id);

    CREATE TRIGGER IF NOT EXISTS trg_episode_appointment_insert AFTER INSERT ON clinic_appointments
    BEGIN
      INSERT OR IGNORE INTO clinical_episodes
        (id,clinic_id,branch_id,appointment_id,client_id,pet_id,doctor_membership_id,status)
      SELECT ${UUID_SQL},c.id,NEW.clinic_id,NEW.id,NEW.canonical_client_id,NEW.pet_id,NEW.doctor_membership_id,
        CASE WHEN NEW.status='completed' THEN 'completed' WHEN NEW.status IN ('cancelled','no_show') THEN 'cancelled' ELSE 'active' END
      FROM clinics c WHERE c.subdomain=NEW.subdomain LIMIT 1;
      UPDATE clinic_appointments SET episode_id=(SELECT id FROM clinical_episodes WHERE appointment_id=NEW.id) WHERE id=NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_appointment_update AFTER UPDATE OF clinic_id,canonical_client_id,pet_id,doctor_membership_id,status ON clinic_appointments
    BEGIN
      UPDATE clinical_episodes SET branch_id=NEW.clinic_id,client_id=NEW.canonical_client_id,pet_id=NEW.pet_id,
        doctor_membership_id=NEW.doctor_membership_id,
        status=CASE WHEN NEW.status='completed' THEN 'completed' WHEN NEW.status IN ('cancelled','no_show') THEN 'cancelled' ELSE 'active' END,
        updated_at=CURRENT_TIMESTAMP WHERE appointment_id=NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_medical_insert AFTER INSERT ON medical_records WHEN NEW.admission_id IS NOT NULL
    BEGIN UPDATE medical_records SET episode_id=(SELECT episode_id FROM clinic_appointments WHERE id=NEW.admission_id) WHERE id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_medical_update AFTER UPDATE OF admission_id ON medical_records WHEN NEW.admission_id IS NOT NULL
    BEGIN UPDATE medical_records SET episode_id=(SELECT episode_id FROM clinic_appointments WHERE id=NEW.admission_id) WHERE id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_item_insert AFTER INSERT ON medical_record_items
    BEGIN UPDATE medical_record_items SET episode_id=(SELECT episode_id FROM medical_records WHERE id=NEW.medical_record_id) WHERE id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_invoice_insert AFTER INSERT ON clinic_invoices WHEN NEW.appointment_id IS NOT NULL
    BEGIN UPDATE clinic_invoices SET episode_id=(SELECT episode_id FROM clinic_appointments WHERE id=NEW.appointment_id) WHERE id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_task_insert AFTER INSERT ON clinic_tasks
    BEGIN UPDATE clinic_tasks SET episode_id=COALESCE((SELECT episode_id FROM clinic_appointments WHERE id=NEW.appointment_id),(SELECT episode_id FROM medical_records WHERE id=NEW.medical_record_id)) WHERE id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_task_update AFTER UPDATE OF appointment_id,medical_record_id ON clinic_tasks
    BEGIN UPDATE clinic_tasks SET episode_id=COALESCE((SELECT episode_id FROM clinic_appointments WHERE id=NEW.appointment_id),(SELECT episode_id FROM medical_records WHERE id=NEW.medical_record_id)) WHERE id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_invoice_update AFTER UPDATE OF appointment_id ON clinic_invoices WHEN NEW.appointment_id IS NOT NULL
    BEGIN UPDATE clinic_invoices SET episode_id=(SELECT episode_id FROM clinic_appointments WHERE id=NEW.appointment_id) WHERE id=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS trg_episode_followup_insert AFTER INSERT ON follow_up_plans WHEN NEW.source_appointment_id IS NOT NULL
    BEGIN UPDATE follow_up_plans SET episode_id=(SELECT episode_id FROM clinic_appointments WHERE id=NEW.source_appointment_id) WHERE id=NEW.id; END;
  `);
}

async function episodeForAppointment(db, current, appointmentId) {
  return db.get(`SELECT e.*,a.status appointment_status,a.appointment_at,a.reason,a.subdomain,
      c.full_name client_name,p.alias pet_name,p.type pet_type,acc.name doctor_name
    FROM clinical_episodes e JOIN clinic_appointments a ON a.id=e.appointment_id
    LEFT JOIN clients c ON c.id=e.client_id AND c.clinic_id=e.clinic_id
    LEFT JOIN pets p ON p.id=e.pet_id AND p.clinic_id=e.clinic_id
    LEFT JOIN memberships m ON m.id=e.doctor_membership_id AND m.clinic_id=e.clinic_id
    LEFT JOIN accounts acc ON acc.id=m.account_id
    WHERE e.clinic_id=? AND e.appointment_id=? AND a.subdomain=?`, [current.clinicId, appointmentId, current.subdomain]);
}

function hasText(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").trim().length > 0;
}

function jsonArray(value) {
  try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}

async function episodePayload(db, req, episode) {
  const current = actor(req);
  const canViewDiagnoses = req.currentUser.permissions.includes("diagnoses.view");
  const canViewTreatmentPlans = req.currentUser.permissions.includes("treatment_plans.view");
  const [record, items, structuredDiagnoses, diagnosisCatalogRows, performedServices, invoices, controls, services, assignees, treatmentPlans, laboratoryOrders] = await Promise.all([
    db.get("SELECT id,status,complaint,description,diagnosis,recommendation,record_type recordType,invoice_id invoiceId FROM medical_records WHERE clinic_id=? AND episode_id=? ORDER BY id DESC LIMIT 1", [current.clinicId, episode.id]),
    db.all("SELECT id,item_type itemType,name,status FROM medical_record_items WHERE clinic_id=? AND episode_id=? ORDER BY id", [current.clinicId, episode.id]),
    canViewDiagnoses ? db.all(`SELECT d.id,d.diagnosis_id diagnosisId,d.diagnosis_code_snapshot code,
      d.diagnosis_label_snapshot label,d.diagnosis_status status,d.clinical_note clinicalNote,
      d.created_at createdAt,d.confirmed_at confirmedAt,c.status catalogStatus
      FROM medical_record_diagnoses d LEFT JOIN diagnosis_catalog c ON c.id=d.diagnosis_id AND c.clinic_id=d.clinic_id
      WHERE d.clinic_id=? AND d.episode_id=? ORDER BY datetime(d.created_at),d.id`, [current.clinicId, episode.id]) : [],
    canViewDiagnoses ? db.all(`SELECT d.*,CASE WHEN f.diagnosis_id IS NULL THEN 0 ELSE 1 END favorite
      FROM diagnosis_catalog d LEFT JOIN diagnosis_favorites f
        ON f.clinic_id=d.clinic_id AND f.diagnosis_id=d.id AND f.account_id=?
      WHERE d.clinic_id=? AND d.status='active'
      ORDER BY favorite DESC,d.label COLLATE NOCASE,d.code LIMIT 500`, [current.accountId,current.clinicId]) : [],
    db.all("SELECT es.id,es.service_id serviceId,es.service_name_snapshot name,es.quantity,es.unit_price unitPrice,es.total,es.invoice_id invoiceId,es.created_at createdAt FROM clinical_episode_services es WHERE es.clinic_id=? AND es.episode_id=? AND es.status='performed' ORDER BY es.id", [current.clinicId, episode.id]),
    db.all("SELECT id,status,amount,paid_amount paidAmount,invoice_date invoiceDate FROM clinic_invoices WHERE subdomain=? AND episode_id=? ORDER BY id", [current.subdomain, episode.id]),
    db.all(`SELECT action_type actionType,entity_type entityType,entity_id entityId,created_at createdAt FROM clinical_episode_actions WHERE clinic_id=? AND episode_id=? ORDER BY created_at,id`, [current.clinicId, episode.id]),
    req.currentUser.permissions.includes("clinical_episodes.bill_services") ? db.all(`SELECT s.id,s.name,s.service_group serviceGroup,s.base_price basePrice,COALESCE(bp.price,s.base_price) price FROM clinic_services s LEFT JOIN clinic_service_branch_prices bp ON bp.service_id=s.id AND bp.branch_id=? WHERE s.clinic_id=? AND s.status='active' ORDER BY s.service_group,s.name`, [episode.branch_id, current.clinicId]) : [],
    (req.currentUser.permissions.includes("clinical_episodes.control") || req.currentUser.permissions.includes("treatment_plans.manage")) ? db.all("SELECT m.id,a.name,m.role FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role!='client' AND m.is_banned=0 AND a.is_banned=0 ORDER BY a.name", [current.clinicId]) : [],
    canViewTreatmentPlans ? treatmentPlansForEpisode(db,current.clinicId,episode.id) : [],
    laboratoryOrdersForEpisode(db,req,episode.id),
  ]);
  const diagnosisCatalog = diagnosisCatalogRows.map((item) => ({
    id: item.id, code: item.code, label: item.label, synonyms: jsonArray(item.synonyms_json),
    speciesScope: jsonArray(item.species_scope_json), status: item.status, favorite: Boolean(item.favorite),
  })).filter((item) => item.speciesScope.includes("all") || item.speciesScope.includes(episode.pet_type || "other"));
  const activeItems = items.filter((item) => item.status === "active");
  const billableServices = performedServices.filter((service) => invoices.some((invoice) => invoice.id === service.invoiceId && invoice.status !== "cancelled"));
  const hasDiagnosis = laboratoryOrders.length > 0 || structuredDiagnoses.length > 0 || hasText(record?.diagnosis) || activeItems.some((item) => item.itemType === "diagnosis");
  const hasPlan = treatmentPlans.length > 0 || activeItems.some((item) => ["prescription", "procedure", "medication"].includes(item.itemType));
  const hasControl = controls.length > 0 || Boolean(await db.get("SELECT id FROM follow_up_plans WHERE clinic_id=? AND episode_id=? LIMIT 1", [current.clinicId, episode.id])) || Boolean(await db.get("SELECT id FROM clinic_tasks WHERE clinic_id=? AND episode_id=? LIMIT 1", [current.clinicId, episode.id]));
  const steps = [
    { code: "medical_record", label: "Медицинская запись", complete: Boolean(record) },
    { code: "intake", label: "Жалобы и осмотр", complete: Boolean(record && (hasText(record.complaint) || hasText(record.description))) },
    { code: "diagnosis", label: "Исследование или диагноз", complete: hasDiagnosis || ["diagnostic", "laboratory"].includes(record?.recordType) },
    { code: "treatment", label: "Назначение или план лечения", complete: hasPlan },
    { code: "billing", label: "Оказанные услуги в счёте", complete: billableServices.length > 0 },
    { code: "control", label: "Контрольный визит или задача", complete: hasControl },
  ];
  return {
    episode: {
      id: episode.id, appointmentId: episode.appointment_id, appointmentStatus: episode.appointment_status,
      status: episode.status, branchId: episode.branch_id, clientId: episode.client_id, petId: episode.pet_id,
      doctorId: episode.doctor_membership_id, doctorName: episode.doctor_name || "", clientName: episode.client_name || "",
      petName: episode.pet_name || "", appointmentAt: episode.appointment_at, reason: episode.reason || "",
    },
    readiness: { completed: steps.filter((item) => item.complete).length, total: steps.length, steps },
    medicalRecord: record || null, clinicalItems: items, structuredDiagnoses, diagnosisCatalog,
    performedServices, invoices, controls, services, assignees, treatmentPlans, laboratoryOrders,
    capabilities: {
      canBillServices: req.currentUser.permissions.includes("clinical_episodes.bill_services"),
      canViewEncounterOrders: req.currentUser.permissions.includes("encounter_orders.view"),
      canCreateControl: req.currentUser.permissions.includes("clinical_episodes.control"),
      canWriteMedical: req.currentUser.permissions.includes("medical_records.write"),
      canViewDiagnoses,
      canUseDiagnoses: req.currentUser.permissions.includes("diagnoses.use"),
      canManageDiagnosisCatalog: req.currentUser.permissions.includes("diagnoses.manage"),
      canViewTreatmentPlans,
      canManageTreatmentPlans: req.currentUser.permissions.includes("treatment_plans.manage"),
      canViewLaboratory: req.currentUser.permissions.includes("laboratory.view"),
      canOrderLaboratory: req.currentUser.permissions.includes("laboratory.order"),
      canViewSurgery: req.currentUser.permissions.includes("surgery.view"),
      canManageSurgery: req.currentUser.permissions.includes("surgery.manage"),
      canManageSurgeryMaterials: req.currentUser.permissions.includes("surgery.materials") && req.currentUser.permissions.includes("inventory.manage"),
      canCompleteSurgery: req.currentUser.permissions.includes("surgery.complete"),
      canViewClinicalProtocols: req.currentUser.permissions.includes("clinical_protocols.view"),
      canViewClinicalSafety: req.currentUser.permissions.includes("clinical_safety.view"),
    },
  };
}

async function audit(db, req, action, episodeId, payload) {
  const current = actor(req);
  await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [current.clinicId,current.accountId,current.membershipId,action,"clinical_episode",episodeId,JSON.stringify({ episodeId, ...payload })]);
}

export async function syncClinicalEpisodeStatus(db, appointmentId, status) {
  await db.run(`UPDATE clinical_episodes SET status=CASE WHEN ?='completed' THEN 'completed' WHEN ? IN ('cancelled','no_show') THEN 'cancelled' ELSE 'active' END,updated_at=CURRENT_TIMESTAMP WHERE appointment_id=?`, [status,status,appointmentId]);
}

export function registerClinicalEpisodeRoutes({ app, db, requirePermission }) {
  app.get("/api/clinical-episodes/appointments/:appointmentId", ...requirePermission("clinical_episodes.view"), route(async (req, res) => {
    const current = actor(req);
    const episode = await episodeForAppointment(db, current, positiveId(req.params.appointmentId, "Приём"));
    if (!episode) throw problem(404, "episode_not_found", "Клинический эпизод не найден");
    res.json(await episodePayload(db, req, episode));
  }));

  app.post("/api/clinical-episodes/:id/services", ...requirePermission("clinical_episodes.bill_services"), route(async (req, res) => {
    const current = actor(req);
    const episode = await db.get(`SELECT e.*,a.status appointment_status,a.subdomain FROM clinical_episodes e JOIN clinic_appointments a ON a.id=e.appointment_id WHERE e.id=? AND e.clinic_id=? AND a.subdomain=?`, [req.params.id,current.clinicId,current.subdomain]);
    if (!episode) throw problem(404, "episode_not_found", "Клинический эпизод не найден");
    if (episode.appointment_status !== "in_progress") throw problem(409, "appointment_not_in_progress", "Услуги фиксируются во время активного приёма");
    if (!episode.branch_id || !episode.client_id || !episode.pet_id) throw problem(409, "episode_identity_incomplete", "Для счёта эпизоду нужны филиал, клиент и питомец");
    const serviceId = positiveId(req.body.serviceId, "Услуга");
    const quantity = Number(req.body.quantity || 1);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100) throw problem(400, "invalid_quantity", "Количество должно быть больше 0 и не больше 100");
    const service = await db.get(`SELECT s.id,s.name,s.base_price,s.allowed_doctor_ids,COALESCE(bp.price,s.base_price) price FROM clinic_services s LEFT JOIN clinic_service_branch_prices bp ON bp.service_id=s.id AND bp.branch_id=? WHERE s.id=? AND s.clinic_id=? AND s.status='active'`, [episode.branch_id,serviceId,current.clinicId]);
    if (!service) throw problem(404, "service_not_found", "Услуга недоступна");
    const allowedDoctors = jsonArray(service.allowed_doctor_ids).map(Number);
    if (allowedDoctors.length && !allowedDoctors.includes(Number(episode.doctor_membership_id))) throw problem(409, "service_doctor_mismatch", "Услуга недоступна назначенному врачу");
    const idempotencyKey = String(req.get("Idempotency-Key") || req.body.idempotencyKey || crypto.randomUUID()).trim().slice(0, 200);
    const replay = await db.get("SELECT id,episode_id episodeId,invoice_id invoiceId FROM clinical_episode_services WHERE clinic_id=? AND idempotency_key=?", [current.clinicId,idempotencyKey]);
    if (replay && replay.episodeId !== episode.id) throw problem(409, "idempotency_conflict", "Idempotency-Key уже использован для другого эпизода");
    if (replay) return res.json({ serviceId: replay.id, invoiceId: replay.invoiceId, replayed: true });
    const unitPrice = Number(service.price || 0), total = Math.round(quantity * unitPrice * 100) / 100;
    const result = await withTransaction(db, async (tx) => {
      let invoice = await tx.get("SELECT * FROM clinic_invoices WHERE subdomain=? AND episode_id=? AND status='draft' AND paid_amount=0 ORDER BY id DESC LIMIT 1", [current.subdomain,episode.id]);
      if (!invoice) {
        const created = await tx.run(`INSERT INTO clinic_invoices (subdomain,clinic_id,canonical_client_id,pet_id,appointment_id,doctor_membership_id,invoice_date,status,amount,paid_amount,notes,episode_id,updated_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP,'draft',0,0,?,?,CURRENT_TIMESTAMP)`, [current.subdomain,episode.branch_id,episode.client_id,episode.pet_id,episode.appointment_id,episode.doctor_membership_id,"Создан из клинического эпизода",episode.id]);
        invoice = { id: created.lastID };
      }
      const invoiceItem = await tx.run("INSERT INTO clinic_invoice_items (invoice_id,item_type,reference_id,name,quantity,unit_price,total) VALUES (?,'service',?,?,?,?,?)", [invoice.id,service.id,service.name,quantity,unitPrice,total]);
      const record = await tx.get("SELECT id FROM medical_records WHERE clinic_id=? AND episode_id=? ORDER BY id DESC LIMIT 1", [current.clinicId,episode.id]);
      const performed = await tx.run(`INSERT INTO clinical_episode_services (clinic_id,episode_id,medical_record_id,service_id,invoice_id,invoice_item_id,quantity,unit_price,total,service_name_snapshot,idempotency_key,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [current.clinicId,episode.id,record?.id || null,service.id,invoice.id,invoiceItem.lastID,quantity,unitPrice,total,service.name,idempotencyKey,current.accountId]);
      await tx.run("UPDATE clinic_invoices SET amount=(SELECT COALESCE(SUM(total),0) FROM clinic_invoice_items WHERE invoice_id=?),updated_at=CURRENT_TIMESTAMP WHERE id=?", [invoice.id,invoice.id]);
      if (record) await tx.run("UPDATE medical_records SET invoice_id=COALESCE(invoice_id,?),episode_id=? WHERE id=?", [invoice.id,episode.id,record.id]);
      return { serviceId: performed.lastID, invoiceId: invoice.id };
    });
    await audit(db, req, "service_performed", episode.id, { ...result, catalogServiceId: service.id, quantity, unitPrice, total, invoiceStatus: "draft" });
    res.status(201).json({ ...result, invoiceStatus: "draft", amountAdded: total });
  }));

  app.post("/api/clinical-episodes/:id/control", ...requirePermission("clinical_episodes.control"), route(async (req, res) => {
    const current = actor(req), kind = String(req.body.kind || "");
    if (!['follow_up','task'].includes(kind)) throw problem(400, "invalid_control_kind", "Выберите контрольный визит или задачу");
    const episode = await db.get(`SELECT e.*,a.subdomain FROM clinical_episodes e JOIN clinic_appointments a ON a.id=e.appointment_id WHERE e.id=? AND e.clinic_id=? AND a.subdomain=?`, [req.params.id,current.clinicId,current.subdomain]);
    if (!episode) throw problem(404, "episode_not_found", "Клинический эпизод не найден");
    if (!episode.client_id || !episode.pet_id) throw problem(409, "episode_identity_incomplete", "Для контроля эпизоду нужны клиент и питомец");
    const reason = requiredText(req.body.reason, "Причина контроля", 500);
    const idempotencyKey = String(req.get("Idempotency-Key") || req.body.idempotencyKey || crypto.randomUUID()).trim().slice(0, 200);
    const replay = await db.get("SELECT episode_id episodeId,entity_type entityType,entity_id entityId FROM clinical_episode_actions WHERE clinic_id=? AND idempotency_key=?", [current.clinicId,idempotencyKey]);
    if (replay && replay.episodeId !== episode.id) throw problem(409, "idempotency_conflict", "Idempotency-Key уже использован для другого эпизода");
    if (replay) return res.json({ entityType: replay.entityType, entityId: replay.entityId, replayed: true });
    const result = await withTransaction(db, async (tx) => {
      let entityId;
      if (kind === "follow_up") {
        const dueFrom = iso(req.body.dueFrom, "Начало окна"), dueTo = iso(req.body.dueTo, "Конец окна");
        if (new Date(dueTo) <= new Date(dueFrom)) throw problem(400, "invalid_window", "Конец окна должен быть позже начала");
        const created = await tx.run(`INSERT INTO follow_up_plans (clinic_id,source_appointment_id,client_id,pet_id,reason,due_from,due_to,preferred_branch_id,preferred_doctor_membership_id,created_by_account_id,episode_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [current.clinicId,episode.appointment_id,episode.client_id,episode.pet_id,reason,dueFrom,dueTo,episode.branch_id,episode.doctor_membership_id,current.accountId,episode.id]);
        entityId = created.lastID;
        await tx.run("INSERT INTO follow_up_plan_history (clinic_id,follow_up_plan_id,from_status,to_status,reason,actor_account_id) VALUES (?,?,'','pending',?,?)", [current.clinicId,entityId,"Создано из клинического эпизода",current.accountId]);
      } else {
        const assigneeId = positiveId(req.body.assigneeId || current.membershipId, "Ответственный");
        const assignee = await tx.get("SELECT m.id FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.id=? AND m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0", [assigneeId,current.clinicId]);
        if (!assignee) throw problem(404, "assignee_not_found", "Ответственный недоступен");
        const dueAt = iso(req.body.dueAt, "Срок");
        const created = await tx.run(`INSERT INTO clinic_tasks (clinic_id,task_type,title,description,priority,status,assignee_membership_id,due_at,client_id,pet_id,appointment_id,medical_record_id,created_by_account_id,episode_id) VALUES (?,'task',?,?,'normal','new',?,?,?,?,?,?,?,?)`, [current.clinicId,"Контроль после приёма",reason,assigneeId,dueAt,episode.client_id,episode.pet_id,episode.appointment_id,null,current.accountId,episode.id]);
        entityId = created.lastID;
        await tx.run("INSERT INTO clinic_task_history (clinic_id,task_id,action,from_status,to_status,note,actor_account_id) VALUES (?,?,'create','','new',?,?)", [current.clinicId,entityId,"Создано из клинического эпизода",current.accountId]);
      }
      await tx.run("INSERT INTO clinical_episode_actions (id,clinic_id,episode_id,action_type,idempotency_key,entity_type,entity_id,created_by_account_id) VALUES (?,?,?,?,?,?,?,?)", [crypto.randomUUID(),current.clinicId,episode.id,kind,idempotencyKey,kind === "follow_up" ? "follow_up_plan" : "task",entityId,current.accountId]);
      return { entityType: kind === "follow_up" ? "follow_up_plan" : "task", entityId };
    });
    await audit(db, req, "control_created", episode.id, { kind, ...result });
    res.status(201).json(result);
  }));
}
