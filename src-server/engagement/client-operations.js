import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { dispatchUnisenderDelivery, refreshUnisenderDelivery } from "../integrations/unisender.js";

const PURPOSES = new Set(["service", "marketing", "legal"]);
const CHANNELS = new Set(["sms", "email", "messenger"]);
const DELIVERY_STATUSES = new Set(["queued", "sent", "delivered", "failed"]);
const CONFIRMATION_STATUSES = new Set(["not_sent", "sent", "delivered", "confirmed", "declined", "failed"]);
const FOLLOW_UP_STATUSES = new Set(["pending", "contacted", "booked", "cancelled"]);

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function integer(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw problem(400, "invalid_input", `${label}: некорректный ID`);
  return parsed;
}

function optionalInteger(value, label) {
  return value == null || value === "" ? null : integer(value, label);
}

function text(value, label, limit = 1000, required = true) {
  const normalized = String(value ?? "").trim();
  if (required && !normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  if (normalized.length > limit) throw problem(400, "invalid_input", `${label}: максимум ${limit} символов`);
  return normalized;
}

function iso(value, label) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw problem(400, "invalid_input", `${label}: некорректная дата`);
  return date.toISOString();
}

function json(value, fallback = null) {
  try { return JSON.parse(value); } catch { return fallback; }
}

async function branchFor(db, subdomain, branchId) {
  const row = await db.get(
    "SELECT id, name FROM clinic_branches WHERE id=? AND subdomain=? AND (status IS NULL OR status='active')",
    [branchId, subdomain],
  );
  if (!row) throw problem(404, "branch_not_found", "Филиал не найден");
  return row;
}

function actor(req) {
  return {
    clinicId: req.currentUser.clinic_id,
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    subdomain: req.currentUser.subdomain,
  };
}

async function audit(db, req, action, entityType, entityId, payload = {}) {
  const current = actor(req);
  await db.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [current.clinicId, current.accountId, current.membershipId, action, entityType, String(entityId || ""), JSON.stringify(payload)],
  );
}

async function ensureColumn(db, table, column, definition) {
  const columns = await db.all(`PRAGMA table_info(${table})`);
  if (!columns.some((item) => item.name === column)) await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

export async function initializeClientOperations(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS client_consent_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      purpose TEXT NOT NULL CHECK(purpose IN ('service','marketing','legal')),
      channel TEXT NOT NULL DEFAULT 'all' CHECK(channel IN ('all','sms','email','messenger')),
      granted INTEGER NOT NULL CHECK(granted IN (0,1)), source TEXT NOT NULL, version TEXT NOT NULL,
      actor_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_client_consent_latest ON client_consent_events(clinic_id,client_id,purpose,channel,created_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS communication_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('service','marketing','legal')),
      channel TEXT NOT NULL CHECK(channel IN ('sms','email','messenger')), subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
      created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS communication_previews (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, pet_id INTEGER REFERENCES pets(id) ON DELETE SET NULL,
      appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,
      channel TEXT NOT NULL, purpose TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL,
      checksum TEXT NOT NULL, created_by_account_id INTEGER REFERENCES accounts(id), expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS communication_deliveries (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      preview_id TEXT REFERENCES communication_previews(id) ON DELETE SET NULL,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, pet_id INTEGER REFERENCES pets(id) ON DELETE SET NULL,
      appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,
      channel TEXT NOT NULL, purpose TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL,
      provider TEXT NOT NULL DEFAULT 'manual', provider_id TEXT DEFAULT '', provider_status TEXT DEFAULT '',
      provider_price REAL NOT NULL DEFAULT 0, provider_currency TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','sent','delivered','failed')),
      attempts INTEGER NOT NULL DEFAULT 0, error TEXT DEFAULT '', idempotency_key TEXT NOT NULL,
      created_by_account_id INTEGER REFERENCES accounts(id), queued_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      sent_at DATETIME, delivered_at DATETIME, failed_at DATETIME, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_communication_deliveries ON communication_deliveries(clinic_id,status,queued_at DESC);
    CREATE TABLE IF NOT EXISTS appointment_confirmation_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      appointment_id INTEGER NOT NULL REFERENCES clinic_appointments(id) ON DELETE RESTRICT,
      from_status TEXT NOT NULL, to_status TEXT NOT NULL,
      delivery_id TEXT REFERENCES communication_deliveries(id) ON DELETE SET NULL,
      provider TEXT DEFAULT '', note TEXT DEFAULT '', actor_account_id INTEGER REFERENCES accounts(id),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_appointment_confirmation_history ON appointment_confirmation_history(clinic_id,appointment_id,created_at);
    CREATE TABLE IF NOT EXISTS appointment_waitlist_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
      reason_id INTEGER REFERENCES appointment_reasons(id) ON DELETE SET NULL, reason TEXT NOT NULL,
      branch_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(branch_ids_json)),
      doctor_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(doctor_ids_json)),
      window_from DATETIME NOT NULL, window_to DATETIME NOT NULL, priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','offered','booked','cancelled','expired')),
      booked_appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,
      created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS appointment_waitlist_offers (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      waitlist_id INTEGER NOT NULL REFERENCES appointment_waitlist_requests(id) ON DELETE RESTRICT,
      branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE RESTRICT,
      doctor_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      appointment_at DATETIME NOT NULL, duration_minutes INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','accepted','declined','expired','superseded')),
      expires_at DATETIME NOT NULL, created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    DROP INDEX IF EXISTS idx_waitlist_offer_slot;
    CREATE INDEX IF NOT EXISTS idx_waitlist_offer_slot_pending ON appointment_waitlist_offers(clinic_id,branch_id,doctor_membership_id,appointment_at) WHERE status='pending';
    CREATE TABLE IF NOT EXISTS appointment_series (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      rule_json TEXT NOT NULL CHECK(json_valid(rule_json)), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','cancelled')),
      created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS appointment_groups (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      label TEXT NOT NULL, created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS booking_policies (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0, horizon_days INTEGER NOT NULL DEFAULT 30, lead_hours INTEGER NOT NULL DEFAULT 2,
      cancellation_hours INTEGER NOT NULL DEFAULT 24, deposit_reason_ids_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(deposit_reason_ids_json)),
      deposit_amount REAL NOT NULL DEFAULT 0, updated_by_account_id INTEGER REFERENCES accounts(id), updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS booking_identity_challenges (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, channel TEXT NOT NULL, destination_masked TEXT NOT NULL,
      code_hash TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, verified_at DATETIME, expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS booking_sessions (
      token_hash TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE, expires_at DATETIME NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS client_merge_previews (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      survivor_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, source_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      impact_json TEXT NOT NULL CHECK(json_valid(impact_json)), expires_at DATETIME NOT NULL, created_by_account_id INTEGER REFERENCES accounts(id),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS client_merge_audit (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      survivor_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, source_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      selected_values_json TEXT NOT NULL CHECK(json_valid(selected_values_json)), impact_json TEXT NOT NULL CHECK(json_valid(impact_json)),
      actor_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS loyalty_rules (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      max_discount_percent REAL NOT NULL DEFAULT 20, earn_percent REAL NOT NULL DEFAULT 0,
      updated_by_account_id INTEGER REFERENCES accounts(id), updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS client_loyalty_ledger (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      entry_type TEXT NOT NULL CHECK(entry_type IN ('earn','redeem','adjustment','expiry')),
      points REAL NOT NULL, reason TEXT NOT NULL, reference_type TEXT DEFAULT '', reference_id TEXT DEFAULT '',
      actor_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_loyalty_ledger_client ON client_loyalty_ledger(clinic_id,client_id,created_at);
    CREATE TABLE IF NOT EXISTS client_balance_ledger (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      entry_type TEXT NOT NULL CHECK(entry_type IN ('advance','charge','refund','adjustment')),
      amount REAL NOT NULL, reason TEXT NOT NULL, reference_type TEXT DEFAULT '', reference_id TEXT DEFAULT '',
      actor_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_balance_ledger_client ON client_balance_ledger(clinic_id,client_id,created_at);
  `);
  await ensureColumn(db, "client_consent_events", "channel", "TEXT NOT NULL DEFAULT 'all'");
  await ensureColumn(db, "communication_templates", "subject", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "communication_previews", "subject", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "communication_deliveries", "subject", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "communication_deliveries", "provider_status", "TEXT DEFAULT ''");
  await ensureColumn(db, "communication_deliveries", "provider_price", "REAL NOT NULL DEFAULT 0");
  await ensureColumn(db, "communication_deliveries", "provider_currency", "TEXT NOT NULL DEFAULT ''");
  await ensureColumn(db, "clinic_appointments", "series_id", "TEXT REFERENCES appointment_series(id) ON DELETE SET NULL");
  await ensureColumn(db, "clinic_appointments", "group_id", "TEXT REFERENCES appointment_groups(id) ON DELETE SET NULL");
  await ensureColumn(db, "clinic_appointments", "occurrence_index", "INTEGER");
  await db.run("UPDATE clinic_appointments SET confirmation_status='not_sent' WHERE confirmation_status IS NULL OR confirmation_status='unconfirmed'");
  await db.run("INSERT OR IGNORE INTO loyalty_rules (clinic_id) SELECT id FROM clinics");
  await db.run("INSERT OR IGNORE INTO booking_policies (clinic_id) SELECT id FROM clinics");
}

async function clientFor(db, clinicId, clientId) {
  const row = await db.get("SELECT * FROM clients WHERE clinic_id=? AND id=? AND status='active'", [clinicId, clientId]);
  if (!row) throw problem(404, "client_not_found", "Клиент не найден");
  return row;
}

async function petFor(db, clinicId, clientId, petId) {
  const row = await db.get("SELECT * FROM pets WHERE clinic_id=? AND client_id=? AND id=? AND status='active'", [clinicId, clientId, petId]);
  if (!row) throw problem(404, "pet_not_found", "Питомец не найден у выбранного владельца");
  return row;
}

async function activeConsent(db, clinicId, client, purpose, channel) {
  if (client.unsubscribe) return false;
  const event = await db.get(
    `SELECT granted FROM client_consent_events WHERE clinic_id=? AND client_id=? AND purpose=? AND channel IN (?, 'all')
     ORDER BY CASE WHEN channel=? THEN 0 ELSE 1 END, datetime(created_at) DESC, id DESC LIMIT 1`,
    [clinicId, client.id, purpose, channel, channel],
  );
  if (event) return Boolean(event.granted);
  if (purpose === "service") return true;
  return purpose === "marketing" && Boolean(client.consent_marketing);
}

function formatAppointmentDateRu(value) {
  if (!value) return "";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function renderTemplate(body, context) {
  const values = {
    "client.name": context.client.full_name,
    "client.phone": context.client.phone,
    "client.email": context.client.email,
    "pet.name": context.pet?.alias || "",
    "appointment.date": formatAppointmentDateRu(context.appointment?.appointment_at),
    "appointment.reason": context.appointment?.reason || "",
    "clinic.name": context.clinic.name || "",
  };
  return body.replace(/\{\{\s*([a-z.]+)\s*\}\}/g, (_, key) => values[key] ?? "");
}

function recipientFor(client, channel) {
  const recipient = channel === "email" ? client.email : client.phone;
  if (!recipient) throw problem(409, "recipient_missing", "У клиента нет адреса для выбранного канала");
  return recipient;
}

async function appointmentConflict(db, subdomain, doctorId, petId, at, duration, excludeId = null) {
  const end = new Date(new Date(at).getTime() + duration * 60000).toISOString();
  const params = [subdomain, end, at, doctorId, petId];
  let exclude = "";
  if (excludeId) { exclude = "AND id<>?"; params.push(excludeId); }
  return db.get(
    `SELECT id FROM clinic_appointments WHERE subdomain=? AND status NOT IN ('cancelled','no_show')
     AND datetime(appointment_at)<datetime(?) AND datetime(appointment_at,'+'||duration_minutes||' minutes')>datetime(?)
     AND (doctor_membership_id=? OR pet_id=?) ${exclude} LIMIT 1`, params,
  );
}

async function availableBookingResource(db, clinicId, branchId, requiredNames, at, duration) {
  if (!requiredNames.length) return { resourceId: null };
  const end = new Date(new Date(at).getTime() + duration * 60000).toISOString();
  const candidates = await db.all(`SELECT id,capacity FROM clinic_resources WHERE clinic_id=? AND branch_id=? AND status='active' AND operational_status='available' AND lower(name) IN (${requiredNames.map(() => "?").join(",")})`, [clinicId,branchId,...requiredNames.map((item)=>String(item).trim().toLowerCase())]);
  for (const resource of candidates) {
    const blocking = await db.get("SELECT id FROM resource_schedule_intervals WHERE clinic_id=? AND resource_id=? AND interval_type IN ('unavailable','maintenance') AND datetime(starts_at)<datetime(?) AND datetime(ends_at)>datetime(?)", [clinicId,resource.id,end,at]);
    if (blocking) continue;
    const used = await db.get("SELECT COUNT(*) count FROM clinic_appointments WHERE resource_id=? AND status NOT IN ('cancelled','no_show') AND datetime(appointment_at)<datetime(?) AND datetime(appointment_at,'+'||duration_minutes||' minutes')>datetime(?)", [resource.id,end,at]);
    if (Number(used.count) < Number(resource.capacity || 1)) return { resourceId: resource.id };
  }
  return null;
}

function route(handler) {
  return async (req, res, next) => {
    try { await handler(req, res); } catch (error) { next(error); }
  };
}

export function registerClientOperationsRoutes({ app, db, requirePermission }) {
  app.get("/api/client-operations/overview", ...requirePermission("communications.view"), route(async (req, res) => {
    const { clinicId, subdomain } = actor(req);
    const [deliveries, waitlistRaw, followUps, duplicateGroupsRaw, confirmationIssues, templates, integrationRow, branches, doctors] = await Promise.all([
      db.all(`SELECT d.id,d.client_id clientId,c.full_name clientName,COALESCE(c.phone,'') clientPhone,d.pet_id petId,COALESCE(p.alias,'') petName,d.appointment_id appointmentId,d.channel,d.purpose,d.recipient,d.subject,d.body,d.status,d.attempts,d.error,d.provider,d.provider_id providerId,d.provider_status providerStatus,d.provider_price providerPrice,d.provider_currency providerCurrency,d.queued_at queuedAt,d.sent_at sentAt,d.delivered_at deliveredAt
        FROM communication_deliveries d
        JOIN clients c ON c.id=d.client_id AND c.clinic_id=d.clinic_id
        LEFT JOIN pets p ON p.id=d.pet_id AND p.clinic_id=d.clinic_id
        WHERE d.clinic_id=? ORDER BY d.queued_at DESC LIMIT 100`, [clinicId]),
      db.all(`SELECT w.id,w.client_id clientId,c.full_name clientName,COALESCE(c.phone,'') clientPhone,COALESCE(c.email,'') clientEmail,w.pet_id petId,p.alias petName,w.reason,w.branch_ids_json branchIdsJson,w.doctor_ids_json doctorIdsJson,w.window_from windowFrom,w.window_to windowTo,w.priority,w.status,
          (SELECT o.id FROM appointment_waitlist_offers o WHERE o.clinic_id=w.clinic_id AND o.waitlist_id=w.id AND o.status='pending' AND o.expires_at>CURRENT_TIMESTAMP ORDER BY o.created_at DESC LIMIT 1) pendingOfferId,
          (SELECT o.appointment_at FROM appointment_waitlist_offers o WHERE o.clinic_id=w.clinic_id AND o.waitlist_id=w.id AND o.status='pending' AND o.expires_at>CURRENT_TIMESTAMP ORDER BY o.created_at DESC LIMIT 1) pendingOfferAt,
          (SELECT o.expires_at FROM appointment_waitlist_offers o WHERE o.clinic_id=w.clinic_id AND o.waitlist_id=w.id AND o.status='pending' AND o.expires_at>CURRENT_TIMESTAMP ORDER BY o.created_at DESC LIMIT 1) pendingOfferExpiresAt
        FROM appointment_waitlist_requests w
        JOIN clients c ON c.id=w.client_id AND c.clinic_id=w.clinic_id
        JOIN pets p ON p.id=w.pet_id AND p.clinic_id=w.clinic_id
        WHERE w.clinic_id=? ORDER BY w.priority DESC,w.created_at`, [clinicId]),
      db.all(`SELECT f.id,f.client_id clientId,c.full_name clientName,COALESCE(c.phone,'') clientPhone,COALESCE(c.email,'') clientEmail,f.pet_id petId,p.alias petName,f.reason,f.due_from dueFrom,f.due_to dueTo,f.preferred_branch_id preferredBranchId,f.preferred_doctor_membership_id preferredDoctorId,f.status,f.booked_appointment_id bookedAppointmentId
        FROM follow_up_plans f
        JOIN clients c ON c.id=f.client_id AND c.clinic_id=f.clinic_id
        JOIN pets p ON p.id=f.pet_id AND p.clinic_id=f.clinic_id
        WHERE f.clinic_id=? ORDER BY f.due_from LIMIT 100`, [clinicId]),
      db.all(`SELECT lower(trim(phone)) key,COUNT(*) count,GROUP_CONCAT(id) ids FROM clients WHERE clinic_id=? AND status='active' AND trim(phone)<>'' GROUP BY lower(trim(phone)) HAVING COUNT(*)>1`, [clinicId]),
      db.all(`SELECT a.id,a.canonical_client_id clientId,COALESCE(c.full_name,a.client_name) clientName,COALESCE(c.phone,'') clientPhone,COALESCE(c.email,'') clientEmail,a.pet_id petId,COALESCE(p.alias,a.pet_name) petName,a.doctor_membership_id doctorId,COALESCE(a.doctor_name,'') doctorName,b.id branchId,b.name branchName,COALESCE(a.reason,'') reason,a.appointment_at appointmentAt,COALESCE(a.confirmation_status,'not_sent') status
        FROM clinic_appointments a
        JOIN clinic_branches b ON b.id=a.clinic_id
        LEFT JOIN clients c ON c.id=a.canonical_client_id AND c.clinic_id=?
        LEFT JOIN pets p ON p.id=a.pet_id AND p.clinic_id=?
        WHERE a.subdomain=? AND a.status IN ('planned','confirmed') AND datetime(a.appointment_at)>=datetime('now') AND COALESCE(a.confirmation_status,'not_sent') IN ('not_sent','unconfirmed','failed')
        ORDER BY datetime(a.appointment_at) LIMIT 100`, [clinicId, clinicId, subdomain]),
      db.all("SELECT id,name,purpose,channel,subject,body,status FROM communication_templates WHERE clinic_id=? ORDER BY status,name", [clinicId]),
      db.get("SELECT enabled,sms_enabled,email_enabled,api_key_encrypted,sms_sender,email_sender_email FROM communication_integrations WHERE clinic_id=? AND provider='unisender'", [clinicId]).catch(() => null),
      db.all("SELECT id,name FROM clinic_branches WHERE subdomain=? AND status='active' ORDER BY name", [subdomain]),
      db.all("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' AND COALESCE(m.is_banned,0)=0 ORDER BY a.name", [clinicId]),
    ]);
    const waitlist = waitlistRaw.map(({ branchIdsJson, doctorIdsJson, ...row }) => ({
      ...row,
      branchIds: json(branchIdsJson, []),
      doctorIds: json(doctorIdsJson, []),
    }));
    const dupIds = [...new Set(duplicateGroupsRaw.flatMap((row) => row.ids.split(",").map(Number).filter(Boolean)))];
    const dupClientsMap = new Map();
    if (dupIds.length) {
      const dupClients = await db.all(
        `SELECT c.id,c.full_name fullName,COALESCE(c.phone,'') phone,COALESCE(c.email,'') email,COALESCE(c.address,'') address,COALESCE(c.city,'') city,COALESCE(c.discount,0) discount,
          (SELECT COUNT(*) FROM pets p WHERE p.clinic_id=c.clinic_id AND p.client_id=c.id AND p.status='active') petsCount
         FROM clients c WHERE c.clinic_id=? AND c.id IN (${dupIds.map(() => "?").join(",")}) ORDER BY c.id`,
        [clinicId, ...dupIds],
      );
      for (const client of dupClients) dupClientsMap.set(client.id, client);
    }
    const duplicateGroups = duplicateGroupsRaw.map((row) => {
      const ids = row.ids.split(",").map(Number).filter(Boolean);
      return { ...row, ids, clients: ids.map((id) => dupClientsMap.get(id)).filter(Boolean) };
    });
    const configured = Boolean(integrationRow?.api_key_encrypted);
    const integration = {
      provider: "unisender",
      providerLabel: "UniSender",
      active: Boolean(integrationRow?.enabled) && configured,
      configured,
      smsEnabled: Boolean(integrationRow?.enabled && integrationRow?.sms_enabled && configured),
      emailEnabled: Boolean(integrationRow?.enabled && integrationRow?.email_enabled && configured),
      smsSender: integrationRow?.sms_sender || "",
      emailSenderEmail: integrationRow?.email_sender_email || "",
    };
    res.json({ deliveries, waitlist, followUps, confirmationIssues, duplicateGroups, templates, integration, reference: { branches, doctors } });
  }));

  app.get("/api/client-operations/clients/:id/consents", ...requirePermission("communications.view"), route(async (req, res) => {
    const current = actor(req); const clientId = integer(req.params.id, "Клиент"); await clientFor(db, current.clinicId, clientId);
    const items = await db.all("SELECT id,purpose,channel,granted,source,version,created_at createdAt FROM client_consent_events WHERE clinic_id=? AND client_id=? ORDER BY created_at DESC,id DESC", [current.clinicId, clientId]);
    res.json({ items });
  }));

  app.get("/api/client-operations/clients/:id/consents/export", ...requirePermission("communications.view"), route(async (req, res) => {
    const current = actor(req); const clientId = integer(req.params.id, "Клиент"); const client = await clientFor(db, current.clinicId, clientId);
    const items = await db.all("SELECT purpose,channel,granted,source,version,actor_account_id actorAccountId,created_at createdAt FROM client_consent_events WHERE clinic_id=? AND client_id=? ORDER BY created_at,id", [current.clinicId, clientId]);
    const quote = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
    const rows = [["purpose","channel","granted","source","version","actor_account_id","created_at"], ...items.map((item) => [item.purpose,item.channel,item.granted,item.source,item.version,item.actorAccountId,item.createdAt])];
    res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", `attachment; filename="client-${client.id}-consents.csv"`); res.send(`\uFEFF${rows.map((row) => row.map(quote).join(",")).join("\r\n")}`);
  }));

  app.post("/api/client-operations/clients/:id/consents", ...requirePermission("consents.manage"), route(async (req, res) => {
    const current = actor(req); const clientId = integer(req.params.id, "Клиент"); await clientFor(db, current.clinicId, clientId);
    const purpose = String(req.body.purpose || ""); const channel = String(req.body.channel || "all");
    if (!PURPOSES.has(purpose) || ![...CHANNELS, "all"].includes(channel)) throw problem(400, "invalid_consent", "Некорректная цель или канал согласия");
    const granted = Boolean(req.body.granted); const source = text(req.body.source, "Источник", 100); const version = text(req.body.version, "Версия", 100);
    const result = await db.run("INSERT INTO client_consent_events (clinic_id,client_id,purpose,channel,granted,source,version,actor_account_id) VALUES (?,?,?,?,?,?,?,?)", [current.clinicId, clientId, purpose, channel, Number(granted), source, version, current.accountId]);
    if (!granted && req.body.unsubscribeAll) await db.run("UPDATE clients SET unsubscribe=1 WHERE clinic_id=? AND id=?", [current.clinicId, clientId]);
    if (granted && req.body.restoreMessages) await db.run("UPDATE clients SET unsubscribe=0 WHERE clinic_id=? AND id=?", [current.clinicId, clientId]);
    await audit(db, req, granted ? "consent.grant" : "consent.revoke", "client", clientId, { purpose, channel, source, version });
    res.status(201).json({ id: result.lastID, granted });
  }));

  app.post("/api/client-operations/clients/:id/unsubscribe", ...requirePermission("consents.manage"), route(async (req, res) => {
    const current = actor(req); const clientId = integer(req.params.id, "Клиент"); await clientFor(db, current.clinicId, clientId);
    await withTransaction(db, async (tx) => {
      await tx.run("UPDATE clients SET unsubscribe=1 WHERE clinic_id=? AND id=?", [current.clinicId, clientId]);
      for (const purpose of PURPOSES) await tx.run("INSERT INTO client_consent_events (clinic_id,client_id,purpose,channel,granted,source,version,actor_account_id) VALUES (?,?,?,'all',0,'unsubscribe','v1',?)", [current.clinicId, clientId, purpose, current.accountId]);
    });
    await audit(db, req, "unsubscribe", "client", clientId, { allPurposes: true }); res.json({ success: true });
  }));

  app.get("/api/client-operations/templates", ...requirePermission("communications.view"), route(async (req, res) => {
    const items = await db.all("SELECT id,name,purpose,channel,subject,body,status FROM communication_templates WHERE clinic_id=? ORDER BY status,name", [actor(req).clinicId]); res.json({ items });
  }));

  app.post("/api/client-operations/templates", ...requirePermission("communications.send"), route(async (req, res) => {
    const current = actor(req); const purpose = String(req.body.purpose || "service"); const channel = String(req.body.channel || "sms");
    if (!PURPOSES.has(purpose) || !CHANNELS.has(channel)) throw problem(400, "invalid_template", "Некорректная цель или канал");
    const result = await db.run("INSERT INTO communication_templates (clinic_id,name,purpose,channel,subject,body,created_by_account_id) VALUES (?,?,?,?,?,?,?)", [current.clinicId, text(req.body.name, "Название", 120), purpose, channel, text(req.body.subject, "Тема", 200, false), text(req.body.body, "Текст", 4000), current.accountId]);
    await audit(db, req, "create", "communication_template", result.lastID); res.status(201).json({ id: result.lastID });
  }));

  app.patch("/api/client-operations/templates/:id", ...requirePermission("communications.send"), route(async (req, res) => {
    const current = actor(req);
    const id = integer(req.params.id, "Шаблон");
    const existing = await db.get("SELECT * FROM communication_templates WHERE clinic_id=? AND id=?", [current.clinicId, id]);
    if (!existing) throw problem(404, "template_not_found", "Шаблон не найден");
    const status = req.body.status !== undefined ? String(req.body.status) : existing.status;
    if (!["active", "archived"].includes(status)) throw problem(400, "invalid_status", "Некорректный статус шаблона");
    const name = req.body.name !== undefined ? text(req.body.name, "Название", 120) : existing.name;
    const subject = req.body.subject !== undefined ? text(req.body.subject, "Тема", 200, false) : existing.subject;
    const body = req.body.body !== undefined ? text(req.body.body, "Текст", 4000) : existing.body;
    await db.run(
      "UPDATE communication_templates SET name=?,subject=?,body=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?",
      [name, subject, body, status, current.clinicId, id],
    );
    await audit(db, req, "update", "communication_template", id, { status });
    res.json({ id, status });
  }));

  app.post("/api/client-operations/messages/preview", ...requirePermission("communications.send"), route(async (req, res) => {
    const current = actor(req); const clientId = integer(req.body.clientId, "Клиент"); const client = await clientFor(db, current.clinicId, clientId);
    const petId = optionalInteger(req.body.petId, "Питомец"); const pet = petId ? await petFor(db, current.clinicId, clientId, petId) : null;
    const appointmentId = optionalInteger(req.body.appointmentId, "Приём");
    const appointment = appointmentId ? await db.get("SELECT * FROM clinic_appointments WHERE id=? AND subdomain=? AND canonical_client_id=?", [appointmentId, current.subdomain, clientId]) : null;
    if (appointmentId && !appointment) throw problem(404, "appointment_not_found", "Приём не найден");
    const template = req.body.templateId ? await db.get("SELECT * FROM communication_templates WHERE clinic_id=? AND id=? AND status='active'", [current.clinicId, integer(req.body.templateId, "Шаблон")]) : null;
    const channel = String(req.body.channel || template?.channel || "sms"); const purpose = String(req.body.purpose || template?.purpose || "service");
    if (!CHANNELS.has(channel) || !PURPOSES.has(purpose)) throw problem(400, "invalid_message", "Некорректная цель или канал");
    if (!(await activeConsent(db, current.clinicId, client, purpose, channel))) throw problem(409, "consent_required", "Нет действующего согласия для выбранной цели и канала");
    const clinic = await db.get("SELECT name FROM clinics WHERE id=?", [current.clinicId]);
    const context = { client, pet, appointment, clinic };
    const subject = channel === "email" ? renderTemplate(text(req.body.subject ?? template?.subject ?? `Сообщение от ${clinic.name}`, "Тема", 200), context) : "";
    const body = renderTemplate(text(req.body.body ?? template?.body, "Текст", 4000), context);
    const recipient = recipientFor(client, channel); const id = crypto.randomUUID();
    const checksum = crypto.createHash("sha256").update(JSON.stringify({ clientId, petId, appointmentId, channel, purpose, recipient, subject, body })).digest("hex");
    await db.run("INSERT INTO communication_previews (id,clinic_id,client_id,pet_id,appointment_id,channel,purpose,recipient,subject,body,checksum,created_by_account_id,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now','+15 minutes'))", [id,current.clinicId,clientId,petId,appointmentId,channel,purpose,recipient,subject,body,checksum,current.accountId]);
    res.json({ preview: { id, clientId, clientName: client.full_name, petName: pet?.alias || "", appointmentAt: appointment?.appointment_at || null, channel, purpose, recipient, subject, body, expiresInSeconds: 900 } });
  }));

  app.post("/api/client-operations/messages/send", ...requirePermission("communications.send"), route(async (req, res) => {
    const current = actor(req); const preview = await db.get("SELECT * FROM communication_previews WHERE id=? AND clinic_id=? AND expires_at>CURRENT_TIMESTAMP", [text(req.body.previewId,"Preview",100),current.clinicId]);
    if (!preview) throw problem(409, "preview_expired", "Preview отсутствует или устарел");
    const client = await clientFor(db, current.clinicId, preview.client_id);
    if (!(await activeConsent(db, current.clinicId, client, preview.purpose, preview.channel))) throw problem(409, "consent_required", "Согласие изменилось после preview");
    const idempotencyKey = text(req.body.idempotencyKey, "Idempotency key", 120); const existing = await db.get("SELECT * FROM communication_deliveries WHERE clinic_id=? AND idempotency_key=?", [current.clinicId,idempotencyKey]);
    if (existing) return res.json({ delivery: existing, replayed: true });
    const id = crypto.randomUUID(); await db.run(`INSERT INTO communication_deliveries
      (id,clinic_id,preview_id,client_id,pet_id,appointment_id,channel,purpose,recipient,subject,body,provider,status,attempts,idempotency_key,created_by_account_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'unisender','queued',1,?,?)`, [id,current.clinicId,preview.id,preview.client_id,preview.pet_id,preview.appointment_id,preview.channel,preview.purpose,preview.recipient,preview.subject||"",preview.body,idempotencyKey,current.accountId]);
    if (preview.appointment_id) await db.run("INSERT INTO appointment_confirmation_history (clinic_id,appointment_id,from_status,to_status,delivery_id,provider,note,actor_account_id) VALUES (?,?,COALESCE((SELECT confirmation_status FROM clinic_appointments WHERE id=?),'not_sent'),'not_sent',?,'unisender','Поставлено в очередь; доставка не подтверждена',?)", [current.clinicId,preview.appointment_id,preview.appointment_id,id,current.accountId]);
    await audit(db, req, "message.queue", "communication_delivery", id, { channel: preview.channel, purpose: preview.purpose, clientId: preview.client_id });
    const delivery=await db.get("SELECT * FROM communication_deliveries WHERE id=? AND clinic_id=?",[id,current.clinicId]);
    try {
      const result=await dispatchUnisenderDelivery(db,delivery);
      await db.run("UPDATE communication_deliveries SET provider=?,provider_id=?,provider_status=?,provider_price=?,provider_currency=?,status=?,sent_at=CURRENT_TIMESTAMP,error='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[result.provider,result.providerId,result.status,result.price,result.currency,result.status,id,current.clinicId]);
      if(preview.appointment_id){const appointment=await db.get("SELECT confirmation_status FROM clinic_appointments WHERE id=?",[preview.appointment_id]);await db.run("UPDATE clinic_appointments SET confirmation_status='sent',updated_at=CURRENT_TIMESTAMP WHERE id=?",[preview.appointment_id]);await db.run("INSERT INTO appointment_confirmation_history (clinic_id,appointment_id,from_status,to_status,delivery_id,provider,note,actor_account_id) VALUES (?,?,?,?,?,'unisender','Принято провайдером; доставка ещё не подтверждена',?)",[current.clinicId,preview.appointment_id,appointment?.confirmation_status||"not_sent","sent",id,current.accountId]);}
      await audit(db,req,"message.sent","communication_delivery",id,{providerId:result.providerId,price:result.price,currency:result.currency});
      return res.status(202).json({delivery:{id,status:result.status,provider:"unisender",providerId:result.providerId,price:result.price,currency:result.currency,delivered:false}});
    } catch(error) {
      await db.run("UPDATE communication_deliveries SET status='failed',error=?,failed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[text(error.message,"Ошибка",500,false),id,current.clinicId]);
      await audit(db,req,"message.failed","communication_delivery",id,{code:error.code||"provider_error"});
      throw error;
    }
  }));

  app.post("/api/client-operations/messages/:id/refresh", ...requirePermission("communications.send"), route(async(req,res)=>{const current=actor(req);const delivery=await db.get("SELECT * FROM communication_deliveries WHERE clinic_id=? AND id=?",[current.clinicId,req.params.id]);if(!delivery)throw problem(404,"delivery_not_found","Доставка не найдена");const result=await refreshUnisenderDelivery(db,delivery);await db.run(`UPDATE communication_deliveries SET status=?,provider_status=?,error=?,sent_at=CASE WHEN ?='sent' THEN COALESCE(sent_at,CURRENT_TIMESTAMP) ELSE sent_at END,delivered_at=CASE WHEN ?='delivered' THEN COALESCE(delivered_at,CURRENT_TIMESTAMP) ELSE delivered_at END,failed_at=CASE WHEN ?='failed' THEN COALESCE(failed_at,CURRENT_TIMESTAMP) ELSE failed_at END,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?`,[result.status,result.providerStatus,result.error,result.status,result.status,result.status,current.clinicId,delivery.id]);if(delivery.appointment_id&&["delivered","failed"].includes(result.status)){const appointment=await db.get("SELECT confirmation_status FROM clinic_appointments WHERE id=?",[delivery.appointment_id]);await db.run("UPDATE clinic_appointments SET confirmation_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[result.status,delivery.appointment_id]);await db.run("INSERT INTO appointment_confirmation_history (clinic_id,appointment_id,from_status,to_status,delivery_id,provider,note,actor_account_id) VALUES (?,?,?,?,?,'unisender',?,?)",[current.clinicId,delivery.appointment_id,appointment?.confirmation_status||"sent",result.status,delivery.id,result.providerStatus,current.accountId]);}await audit(db,req,"message.refresh","communication_delivery",delivery.id,{providerStatus:result.providerStatus,status:result.status});res.json({id:delivery.id,status:result.status,providerStatus:result.providerStatus,delivered:result.status==="delivered"});}));

  app.post("/api/client-operations/messages/:id/retry", ...requirePermission("communications.send"), route(async(req,res)=>{const current=actor(req);const delivery=await db.get("SELECT * FROM communication_deliveries WHERE clinic_id=? AND id=? AND status='failed'",[current.clinicId,req.params.id]);if(!delivery)throw problem(409,"delivery_not_retryable","Повтор доступен только для ошибочной доставки");const client=await clientFor(db,current.clinicId,delivery.client_id);if(!(await activeConsent(db,current.clinicId,client,delivery.purpose,delivery.channel)))throw problem(409,"consent_required","Нет действующего согласия");await db.run("UPDATE communication_deliveries SET status='queued',attempts=attempts+1,error='',queued_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?",[delivery.id]);try{const result=await dispatchUnisenderDelivery(db,{...delivery,status:"queued"});await db.run("UPDATE communication_deliveries SET provider_id=?,provider_status=?,provider_price=?,provider_currency=?,status='sent',sent_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?",[result.providerId,result.status,result.price,result.currency,delivery.id]);await audit(db,req,"message.retry","communication_delivery",delivery.id,{success:true,providerId:result.providerId});res.status(202).json({id:delivery.id,status:"sent",providerId:result.providerId});}catch(error){await db.run("UPDATE communication_deliveries SET status='failed',error=?,failed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?",[text(error.message,"Ошибка",500,false),delivery.id]);await audit(db,req,"message.retry","communication_delivery",delivery.id,{success:false});throw error;}}));

  app.patch("/api/client-operations/messages/:id/status", ...requirePermission("communications.send"), route(async (req, res) => {
    const current = actor(req); const status = String(req.body.status || ""); if (!DELIVERY_STATUSES.has(status)) throw problem(400,"invalid_status","Некорректный статус доставки");
    const delivery = await db.get("SELECT * FROM communication_deliveries WHERE clinic_id=? AND id=?", [current.clinicId,req.params.id]); if (!delivery) throw problem(404,"delivery_not_found","Доставка не найдена");
    await db.run(`UPDATE communication_deliveries SET status=?,provider_id=?,error=?,attempts=attempts+CASE WHEN ?='failed' THEN 1 ELSE 0 END,
      sent_at=CASE WHEN ?='sent' THEN CURRENT_TIMESTAMP ELSE sent_at END,delivered_at=CASE WHEN ?='delivered' THEN CURRENT_TIMESTAMP ELSE delivered_at END,
      failed_at=CASE WHEN ?='failed' THEN CURRENT_TIMESTAMP ELSE failed_at END,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?`, [status,text(req.body.providerId,"Provider ID",200,false),text(req.body.error,"Ошибка",500,false),status,status,status,status,current.clinicId,delivery.id]);
    if (delivery.appointment_id) {
      const confirmation = status === "delivered" ? "delivered" : status === "failed" ? "failed" : "sent";
      const ap = await db.get("SELECT confirmation_status FROM clinic_appointments WHERE id=?", [delivery.appointment_id]);
      await db.run("UPDATE clinic_appointments SET confirmation_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [confirmation,delivery.appointment_id]);
      await db.run("INSERT INTO appointment_confirmation_history (clinic_id,appointment_id,from_status,to_status,delivery_id,provider,note,actor_account_id) VALUES (?,?,?,?,?,?,?,?)", [current.clinicId,delivery.appointment_id,ap?.confirmation_status||"not_sent",confirmation,delivery.id,text(req.body.provider,"Provider",100,false),text(req.body.error,"Комментарий",500,false),current.accountId]);
    }
    await audit(db, req, `message.${status}`, "communication_delivery", delivery.id, { providerId: req.body.providerId || "" }); res.json({ id: delivery.id, status, delivered: status === "delivered" });
  }));

  app.get("/api/client-operations/appointments/:id/confirmations", ...requirePermission("appointments.view"), route(async (req,res)=>{
    const current=actor(req);const appointmentId=integer(req.params.id,"Приём");const items=await db.all("SELECT id,from_status fromStatus,to_status toStatus,delivery_id deliveryId,provider,note,created_at createdAt FROM appointment_confirmation_history WHERE clinic_id=? AND appointment_id=? ORDER BY created_at,id",[current.clinicId,appointmentId]);res.json({items});
  }));
  app.post("/api/client-operations/appointments/:id/confirmation", ...requirePermission("appointments.update"), route(async(req,res)=>{
    const current=actor(req);const appointmentId=integer(req.params.id,"Приём");const status=String(req.body.status||"");if(!CONFIRMATION_STATUSES.has(status))throw problem(400,"invalid_status","Некорректный статус подтверждения");const ap=await db.get("SELECT id,confirmation_status FROM clinic_appointments WHERE id=? AND subdomain=?",[appointmentId,current.subdomain]);if(!ap)throw problem(404,"appointment_not_found","Приём не найден");await withTransaction(db,async(tx)=>{await tx.run("UPDATE clinic_appointments SET confirmation_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[status,appointmentId]);await tx.run("INSERT INTO appointment_confirmation_history (clinic_id,appointment_id,from_status,to_status,provider,note,actor_account_id) VALUES (?,?,?,?,?,?,?)",[current.clinicId,appointmentId,ap.confirmation_status||"not_sent",status,text(req.body.provider,"Provider",100,false),text(req.body.note,"Комментарий",500,false),current.accountId]);});await audit(db,req,"confirmation.change","appointment",appointmentId,{from:ap.confirmation_status,to:status});res.json({id:appointmentId,confirmationStatus:status,appointmentStatusUnchanged:true});
  }));

  app.post("/api/client-operations/waitlist", ...requirePermission("waitlist.manage"), route(async(req,res)=>{
    const current=actor(req);const clientId=integer(req.body.clientId,"Клиент"),petId=integer(req.body.petId,"Питомец");await clientFor(db,current.clinicId,clientId);await petFor(db,current.clinicId,clientId,petId);const from=iso(req.body.windowFrom,"Начало окна"),to=iso(req.body.windowTo,"Конец окна");if(new Date(to)<=new Date(from))throw problem(400,"invalid_window","Конец окна должен быть позже начала");const result=await db.run("INSERT INTO appointment_waitlist_requests (clinic_id,client_id,pet_id,reason_id,reason,branch_ids_json,doctor_ids_json,window_from,window_to,priority,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)",[current.clinicId,clientId,petId,optionalInteger(req.body.reasonId,"Причина"),text(req.body.reason,"Причина",500),JSON.stringify((req.body.branchIds||[]).map(Number)),JSON.stringify((req.body.doctorIds||[]).map(Number)),from,to,Math.max(0,Math.min(100,Number(req.body.priority)||0)),current.accountId]);await audit(db,req,"create","waitlist",result.lastID);res.status(201).json({id:result.lastID,status:"active"});
  }));
  app.post("/api/client-operations/waitlist/:id/offers", ...requirePermission("waitlist.manage"), route(async(req,res)=>{
    const current=actor(req);const waitlistId=integer(req.params.id,"Лист ожидания");const item=await db.get("SELECT * FROM appointment_waitlist_requests WHERE clinic_id=? AND id=? AND status IN ('active','offered')",[current.clinicId,waitlistId]);if(!item)throw problem(404,"waitlist_not_found","Активный запрос ожидания не найден");const at=iso(req.body.appointmentAt,"Время"),branchId=integer(req.body.branchId,"Филиал"),doctorId=integer(req.body.doctorId,"Врач"),duration=Math.max(5,Math.min(480,Number(req.body.durationMinutes)||30));await branchFor(db,current.subdomain,branchId);if(new Date(at)<new Date(item.window_from)||new Date(at)>new Date(item.window_to))throw problem(409,"outside_waitlist_window","Слот вне окна ожидания");if(await appointmentConflict(db,current.subdomain,doctorId,item.pet_id,at,duration))throw problem(409,"slot_conflict","Слот уже занят");const id=crypto.randomUUID();await db.run("INSERT INTO appointment_waitlist_offers (id,clinic_id,waitlist_id,branch_id,doctor_membership_id,appointment_at,duration_minutes,expires_at,created_by_account_id) VALUES (?,?,?,?,?,?,?,datetime('now',?||' minutes'),?)",[id,current.clinicId,waitlistId,branchId,doctorId,at,duration,String(Math.max(5,Math.min(1440,Number(req.body.expiresMinutes)||30))),current.accountId]);await db.run("UPDATE appointment_waitlist_requests SET status='offered',updated_at=CURRENT_TIMESTAMP WHERE id=?",[waitlistId]);await audit(db,req,"offer","waitlist",waitlistId,{offerId:id,appointmentAt:at});res.status(201).json({id,status:"pending",expiresMinutes:Number(req.body.expiresMinutes)||30});
  }));
  app.post("/api/client-operations/waitlist/offers/:id/accept", ...requirePermission("waitlist.manage"), route(async(req,res)=>{
    const current=actor(req);const offer=await db.get(`SELECT o.*,w.client_id,w.pet_id,w.reason_id,w.reason FROM appointment_waitlist_offers o JOIN appointment_waitlist_requests w ON w.id=o.waitlist_id AND w.clinic_id=o.clinic_id WHERE o.clinic_id=? AND o.id=? AND o.status='pending' AND o.expires_at>CURRENT_TIMESTAMP`,[current.clinicId,req.params.id]);if(!offer){const expired=await db.run("UPDATE appointment_waitlist_offers SET status='expired' WHERE clinic_id=? AND id=? AND status='pending' AND expires_at<=CURRENT_TIMESTAMP",[current.clinicId,req.params.id]);if(expired.changes)await audit(db,req,"expire_offer","waitlist_offer",req.params.id);throw problem(409,"offer_expired","Предложение отсутствует или истекло");}if(await appointmentConflict(db,current.subdomain,offer.doctor_membership_id,offer.pet_id,offer.appointment_at,offer.duration_minutes))throw problem(409,"slot_conflict","Слот уже занят");const client=await clientFor(db,current.clinicId,offer.client_id),pet=await petFor(db,current.clinicId,offer.client_id,offer.pet_id);const doctor=await db.get("SELECT a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.id=? AND m.role='doctor'",[current.clinicId,offer.doctor_membership_id]);if(!doctor)throw problem(404,"doctor_not_found","Врач не найден");const result=await withTransaction(db,async(tx)=>{const created=await tx.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason_id,reason,status,channel,confirmation_status,amount,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'planned','other','not_sent',0,CURRENT_TIMESTAMP)`,[current.subdomain,offer.branch_id,offer.client_id,offer.pet_id,offer.doctor_membership_id,doctor.name,client.full_name,pet.alias,offer.appointment_at,offer.duration_minutes,offer.reason_id,offer.reason]);await tx.run("UPDATE appointment_waitlist_offers SET status='accepted' WHERE id=?",[offer.id]);await tx.run("UPDATE appointment_waitlist_offers SET status='superseded' WHERE clinic_id=? AND branch_id=? AND doctor_membership_id=? AND appointment_at=? AND id<>? AND status='pending'",[current.clinicId,offer.branch_id,offer.doctor_membership_id,offer.appointment_at,offer.id]);await tx.run("UPDATE appointment_waitlist_requests SET status='active',updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id IN (SELECT waitlist_id FROM appointment_waitlist_offers WHERE clinic_id=? AND branch_id=? AND doctor_membership_id=? AND appointment_at=? AND status='superseded') AND id<>?",[current.clinicId,current.clinicId,offer.branch_id,offer.doctor_membership_id,offer.appointment_at,offer.waitlist_id]);await tx.run("UPDATE appointment_waitlist_requests SET status='booked',booked_appointment_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[created.lastID,offer.waitlist_id]);return created;});await audit(db,req,"accept_offer","waitlist",offer.waitlist_id,{appointmentId:result.lastID});res.status(201).json({appointmentId:result.lastID,status:"booked"});
  }));

  app.post("/api/client-operations/appointment-series", ...requirePermission("appointments.create"), route(async(req,res)=>{
    const current=actor(req);const frequency=["daily","weekly"].includes(req.body.frequency)?req.body.frequency:"weekly";const count=Math.max(1,Math.min(52,Number(req.body.count)||1));const interval=Math.max(1,Math.min(12,Number(req.body.interval)||1));const start=iso(req.body.appointmentAt,"Первый приём");const participants=Array.isArray(req.body.participants)?req.body.participants:[];if(!participants.length||participants.length>10)throw problem(400,"invalid_participants","Укажите от 1 до 10 питомцев");const branchId=integer(req.body.branchId,"Филиал"),doctorId=integer(req.body.doctorId,"Врач"),duration=Math.max(5,Math.min(480,Number(req.body.durationMinutes)||30));await branchFor(db,current.subdomain,branchId);const doctor=await db.get("SELECT a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.id=? AND m.role='doctor'",[current.clinicId,doctorId]);if(!doctor)throw problem(404,"doctor_not_found","Врач не найден");const seriesId=crypto.randomUUID();const groupLabel=text(req.body.groupLabel,"Название группы",120,false);const created=[];await withTransaction(db,async(tx)=>{await tx.run("INSERT INTO appointment_series (id,clinic_id,rule_json,created_by_account_id) VALUES (?,?,?,?)",[seriesId,current.clinicId,JSON.stringify({frequency,interval,count}),current.accountId]);for(let occurrence=0;occurrence<count;occurrence+=1){const at=new Date(new Date(start).getTime()+occurrence*interval*(frequency==="daily"?86400000:604800000)).toISOString();const groupId=participants.length>1?crypto.randomUUID():null;if(groupId)await tx.run("INSERT INTO appointment_groups (id,clinic_id,label,created_by_account_id) VALUES (?,?,?,?)",[groupId,current.clinicId,groupLabel||`Группа ${occurrence+1}`,current.accountId]);for(const participant of participants){const clientId=integer(participant.clientId,"Клиент"),petId=integer(participant.petId,"Питомец");const client=await clientFor(tx,current.clinicId,clientId),pet=await petFor(tx,current.clinicId,clientId,petId);if(await appointmentConflict(tx,current.subdomain,doctorId,petId,at,duration))throw problem(409,"series_conflict",`Конфликт слота для ${pet.alias}`);const result=await tx.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason_id,reason,status,channel,confirmation_status,amount,series_id,group_id,occurrence_index,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'planned','other','not_sent',0,?,?,?,CURRENT_TIMESTAMP)`,[current.subdomain,branchId,clientId,petId,doctorId,doctor.name,client.full_name,pet.alias,at,duration,optionalInteger(req.body.reasonId,"Причина"),text(req.body.reason,"Причина",500),seriesId,groupId,occurrence]);created.push(result.lastID);}}});await audit(db,req,"create","appointment_series",seriesId,{count,participants:participants.length});res.status(201).json({id:seriesId,appointmentIds:created});
  }));
  app.patch("/api/client-operations/appointment-series/:id", ...requirePermission("appointments.update"), route(async(req,res)=>{
    const current=actor(req);const series=await db.get("SELECT * FROM appointment_series WHERE clinic_id=? AND id=?",[current.clinicId,req.params.id]);if(!series)throw problem(404,"series_not_found","Серия не найдена");const scope=["future","all"].includes(req.body.scope)?req.body.scope:"future";const from=iso(req.body.from||new Date().toISOString(),"Граница");const status=String(req.body.status||"");if(status!=="cancelled")throw problem(400,"unsupported_series_change","Сейчас серия поддерживает безопасную отмену future/all; одиночный визит меняется обычным API приёма");const where=scope==="all"?"":"AND datetime(appointment_at)>=datetime(?)";const params=scope==="all"?[series.id,current.subdomain]:[series.id,current.subdomain,from];await db.run(`UPDATE clinic_appointments SET status='cancelled',cancellation_reason_code='other',cancellation_note='Отмена серии',updated_at=CURRENT_TIMESTAMP WHERE series_id=? AND subdomain=? AND status NOT IN ('completed','cancelled') ${where}`,params);if(scope==="all")await db.run("UPDATE appointment_series SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=?",[series.id]);await audit(db,req,"cancel", "appointment_series",series.id,{scope,from});res.json({id:series.id,scope,status:"cancelled"});
  }));

  app.post("/api/client-operations/appointment-series/:id/reschedule", ...requirePermission("appointments.move"), route(async (req, res) => {
    const current = actor(req); const series = await db.get("SELECT id FROM appointment_series WHERE clinic_id=? AND id=? AND status='active'", [current.clinicId, req.params.id]);
    if (!series) throw problem(404, "series_not_found", "Активная серия не найдена");
    const scope = req.body.scope === "all" ? "all" : "future"; const from = iso(req.body.from || new Date().toISOString(), "Граница");
    const shiftMinutes = Number(req.body.shiftMinutes); if (!Number.isFinite(shiftMinutes) || Math.abs(shiftMinutes) > 525600) throw problem(400, "invalid_shift", "Некорректный сдвиг серии");
    const appointments = await db.all(`SELECT * FROM clinic_appointments WHERE subdomain=? AND series_id=? AND status NOT IN ('completed','cancelled') ${scope === "all" ? "" : "AND datetime(appointment_at)>=datetime(?)"} ORDER BY appointment_at,id`, scope === "all" ? [current.subdomain,series.id] : [current.subdomain,series.id,from]);
    const planned = [];
    for (const item of appointments) {
      const appointmentAt = new Date(new Date(item.appointment_at).getTime() + shiftMinutes * 60000).toISOString();
      if (await appointmentConflict(db,current.subdomain,item.doctor_membership_id,item.pet_id,appointmentAt,item.duration_minutes,item.id)) throw problem(409,"series_conflict",`Конфликт приёма #${item.id}`);
      planned.push({ id:item.id, appointmentAt });
    }
    await withTransaction(db, async (tx) => { for (const item of planned) await tx.run("UPDATE clinic_appointments SET appointment_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND subdomain=?", [item.appointmentAt,item.id,current.subdomain]); });
    await audit(db,req,"reschedule","appointment_series",series.id,{scope,from,shiftMinutes,count:planned.length}); res.json({id:series.id,scope,shiftMinutes,appointmentIds:planned.map((item)=>item.id)});
  }));

  app.get("/api/client-operations/booking-policy", ...requirePermission("booking.manage"), route(async(req,res)=>{const row=await db.get("SELECT enabled,horizon_days horizonDays,lead_hours leadHours,cancellation_hours cancellationHours,deposit_reason_ids_json depositReasonIds,deposit_amount depositAmount FROM booking_policies WHERE clinic_id=?",[actor(req).clinicId]);res.json({...row,depositReasonIds:json(row.depositReasonIds,[])});}));
  app.put("/api/client-operations/booking-policy", ...requirePermission("booking.manage"), route(async(req,res)=>{const current=actor(req);const horizon=Math.max(1,Math.min(365,Number(req.body.horizonDays)||30)),lead=Math.max(0,Math.min(720,Number(req.body.leadHours)||0)),cancel=Math.max(0,Math.min(720,Number(req.body.cancellationHours)||0)),deposit=Math.max(0,Number(req.body.depositAmount)||0);await db.run("UPDATE booking_policies SET enabled=?,horizon_days=?,lead_hours=?,cancellation_hours=?,deposit_reason_ids_json=?,deposit_amount=?,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=?",[Number(Boolean(req.body.enabled)),horizon,lead,cancel,JSON.stringify((req.body.depositReasonIds||[]).map(Number)),deposit,current.accountId,current.clinicId]);await audit(db,req,"update","booking_policy",current.clinicId,{horizon,lead,cancel,deposit});res.json({success:true});}));

  app.post("/api/public/booking/challenges", route(async(req,res)=>{const clinic=await db.get("SELECT id FROM clinics WHERE subdomain=?",[text(req.body.subdomain,"Кабинет",100)]);if(!clinic)throw problem(404,"clinic_not_found","Клиника не найдена");const policy=await db.get("SELECT enabled FROM booking_policies WHERE clinic_id=?",[clinic.id]);if(!policy?.enabled)throw problem(404,"booking_disabled","Онлайн-запись отключена");const identifier=text(req.body.identifier,"Телефон или email",200).toLowerCase();const client=await db.get("SELECT id,phone,email FROM clients WHERE clinic_id=? AND status='active' AND (lower(trim(phone))=? OR lower(trim(email))=?)",[clinic.id,identifier,identifier]);if(!client)throw problem(404,"identity_not_found","Данные не найдены");const channel=identifier.includes("@")?"email":"sms";const code=String(crypto.randomInt(100000,1000000));const id=crypto.randomUUID();const hash=crypto.createHash("sha256").update(code).digest("hex");await db.run("INSERT INTO booking_identity_challenges (id,clinic_id,client_id,channel,destination_masked,code_hash,expires_at) VALUES (?,?,?,?,?,?,datetime('now','+10 minutes'))",[id,clinic.id,client.id,channel,identifier.replace(/.(?=.{3})/g,"*"),hash]);if(process.env.NODE_ENV==="test")res.json({id,channel,expiresInSeconds:600,testCode:code});else res.status(202).json({id,channel,expiresInSeconds:600,deliveryStatus:"queued"});}));
  app.post("/api/public/booking/challenges/:id/verify", route(async(req,res)=>{const challenge=await db.get("SELECT * FROM booking_identity_challenges WHERE id=? AND expires_at>CURRENT_TIMESTAMP AND verified_at IS NULL",[req.params.id]);if(!challenge||challenge.attempts>=5)throw problem(409,"challenge_expired","Проверка истекла");const hash=crypto.createHash("sha256").update(text(req.body.code,"Код",20)).digest("hex");await db.run("UPDATE booking_identity_challenges SET attempts=attempts+1 WHERE id=?",[challenge.id]);if(hash!==challenge.code_hash)throw problem(401,"invalid_code","Неверный код");const token=crypto.randomBytes(32).toString("base64url"),tokenHash=crypto.createHash("sha256").update(token).digest("hex");await withTransaction(db,async(tx)=>{await tx.run("UPDATE booking_identity_challenges SET verified_at=CURRENT_TIMESTAMP WHERE id=?",[challenge.id]);await tx.run("INSERT INTO booking_sessions (token_hash,clinic_id,client_id,expires_at) VALUES (?,?,?,datetime('now','+30 minutes'))",[tokenHash,challenge.clinic_id,challenge.client_id]);});res.json({token,expiresInSeconds:1800});}));
  async function bookingSession(req){const token=String(req.headers.authorization||"").replace(/^Bearer\s+/i,"");if(!token)throw problem(401,"booking_session_required","Нужна проверка владельца");const hash=crypto.createHash("sha256").update(token).digest("hex");const session=await db.get("SELECT * FROM booking_sessions WHERE token_hash=? AND expires_at>CURRENT_TIMESTAMP",[hash]);if(!session)throw problem(401,"booking_session_expired","Сессия онлайн-записи истекла");return session;}
  app.get("/api/public/booking/options", route(async(req,res)=>{const session=await bookingSession(req);const policy=await db.get("SELECT * FROM booking_policies WHERE clinic_id=? AND enabled=1",[session.clinic_id]);if(!policy)throw problem(404,"booking_disabled","Онлайн-запись отключена");const pets=await db.all("SELECT id,alias,type FROM pets WHERE clinic_id=? AND client_id=? AND status='active' ORDER BY alias",[session.clinic_id,session.client_id]);const reasons=await db.all("SELECT id,name,default_duration_minutes durationMinutes FROM appointment_reasons WHERE clinic_id=? AND status='active' AND online_booking_enabled=1 ORDER BY sort_order,name",[session.clinic_id]);const branches=await db.all("SELECT id,name FROM clinic_branches WHERE subdomain=(SELECT subdomain FROM clinics WHERE id=?) AND status='active' ORDER BY name",[session.clinic_id]);res.json({pets,reasons,branches,policy:{horizonDays:policy.horizon_days,leadHours:policy.lead_hours,cancellationHours:policy.cancellation_hours}});}));
  app.get("/api/public/booking/slots", route(async(req,res)=>{const session=await bookingSession(req);const policy=await db.get("SELECT * FROM booking_policies WHERE clinic_id=? AND enabled=1",[session.clinic_id]);if(!policy)throw problem(404,"booking_disabled","Онлайн-запись отключена");const branchId=integer(req.query.branchId,"Филиал"),reasonId=integer(req.query.reasonId,"Причина");const reason=await db.get("SELECT default_duration_minutes duration,required_resources requiredResources FROM appointment_reasons WHERE clinic_id=? AND id=? AND online_booking_enabled=1 AND status='active'",[session.clinic_id,reasonId]);if(!reason)throw problem(404,"reason_not_found","Причина недоступна для онлайн-записи");const requiredResources=json(reason.requiredResources,[]);const earliest=new Date(Date.now()+policy.lead_hours*3600000),latest=new Date(Date.now()+policy.horizon_days*86400000);const intervals=await db.all("SELECT doctor_membership_id doctorId,starts_at startsAt,ends_at endsAt FROM doctor_schedule_intervals WHERE clinic_id=? AND branch_id=? AND interval_type='work' AND datetime(ends_at)>datetime(?) AND datetime(starts_at)<datetime(?) ORDER BY starts_at LIMIT 100",[session.clinic_id,branchId,earliest.toISOString(),latest.toISOString()]);const clinic=await db.get("SELECT subdomain FROM clinics WHERE id=?",[session.clinic_id]);const slots=[];for(const interval of intervals){for(let at=Math.max(new Date(interval.startsAt).getTime(),earliest.getTime());at+reason.duration*60000<=new Date(interval.endsAt).getTime()&&slots.length<100;at+=reason.duration*60000){const stamp=new Date(at).toISOString();if(!(await appointmentConflict(db,clinic.subdomain,interval.doctorId,0,stamp,reason.duration))){const resource=await availableBookingResource(db,session.clinic_id,branchId,requiredResources,stamp,reason.duration);if(resource)slots.push({branchId,doctorId:interval.doctorId,resourceId:resource.resourceId,appointmentAt:stamp,durationMinutes:reason.duration});}}}res.json({items:slots});}));
  app.post("/api/public/booking/appointments", route(async(req,res)=>{const session=await bookingSession(req);const policy=await db.get("SELECT * FROM booking_policies WHERE clinic_id=? AND enabled=1",[session.clinic_id]);if(!policy)throw problem(404,"booking_disabled","Онлайн-запись отключена");const petId=integer(req.body.petId,"Питомец"),branchId=integer(req.body.branchId,"Филиал"),doctorId=integer(req.body.doctorId,"Врач"),reasonId=integer(req.body.reasonId,"Причина"),at=iso(req.body.appointmentAt,"Время");const client=await clientFor(db,session.clinic_id,session.client_id),pet=await petFor(db,session.clinic_id,session.client_id,petId);const reason=await db.get("SELECT * FROM appointment_reasons WHERE clinic_id=? AND id=? AND status='active' AND online_booking_enabled=1",[session.clinic_id,reasonId]);if(!reason)throw problem(404,"reason_not_found","Причина недоступна");if(new Date(at)<new Date(Date.now()+policy.lead_hours*3600000)||new Date(at)>new Date(Date.now()+policy.horizon_days*86400000))throw problem(409,"booking_policy_violation","Время вне разрешённого окна записи");const clinic=await db.get("SELECT subdomain FROM clinics WHERE id=?",[session.clinic_id]);await branchFor(db,clinic.subdomain,branchId);if(await appointmentConflict(db,clinic.subdomain,doctorId,petId,at,reason.default_duration_minutes))throw problem(409,"slot_conflict","Слот уже занят");const requiredResources=json(reason.required_resources,[]);const resource=await availableBookingResource(db,session.clinic_id,branchId,requiredResources,at,reason.default_duration_minutes);if(!resource)throw problem(409,"resource_conflict","Обязательный ресурс недоступен");const deposits=json(policy.deposit_reason_ids_json,[]);if(policy.deposit_amount>0&&deposits.includes(reasonId)&&!req.body.depositReference)return res.status(402).json({paymentRequired:true,amount:policy.deposit_amount,reasonId});const doctor=await db.get("SELECT a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.id=? AND m.role='doctor'",[session.clinic_id,doctorId]);if(!doctor)throw problem(404,"doctor_not_found","Врач не найден");const result=await db.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason_id,reason,resource_id,status,channel,confirmation_status,amount,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'planned','site','not_sent',0,CURRENT_TIMESTAMP)`,[clinic.subdomain,branchId,client.id,pet.id,doctorId,doctor.name,client.full_name,pet.alias,at,reason.default_duration_minutes,reason.id,reason.name,resource.resourceId]);res.status(201).json({appointmentId:result.lastID,status:"planned"});}));

  app.post("/api/public/booking/appointments/:id/cancel", route(async (req,res)=>{const session=await bookingSession(req);const policy=await db.get("SELECT * FROM booking_policies WHERE clinic_id=? AND enabled=1",[session.clinic_id]);if(!policy)throw problem(404,"booking_disabled","Онлайн-запись отключена");const clinic=await db.get("SELECT subdomain FROM clinics WHERE id=?",[session.clinic_id]);const appointment=await db.get("SELECT * FROM clinic_appointments WHERE id=? AND subdomain=? AND canonical_client_id=? AND status NOT IN ('completed','cancelled','no_show')",[integer(req.params.id,"Приём"),clinic.subdomain,session.client_id]);if(!appointment)throw problem(404,"appointment_not_found","Активный приём не найден");if(new Date(appointment.appointment_at).getTime()-Date.now()<policy.cancellation_hours*3600000)throw problem(409,"cancellation_window_closed","Срок самостоятельной отмены истёк");await db.run("UPDATE clinic_appointments SET status='cancelled',cancellation_reason_code='client_request',cancellation_note=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[text(req.body.reason,"Причина",500,false)||"Отменено владельцем онлайн",appointment.id]);res.json({id:appointment.id,status:"cancelled"});}));
  app.post("/api/public/booking/appointments/:id/reschedule", route(async (req,res)=>{const session=await bookingSession(req);const policy=await db.get("SELECT * FROM booking_policies WHERE clinic_id=? AND enabled=1",[session.clinic_id]);if(!policy)throw problem(404,"booking_disabled","Онлайн-запись отключена");const clinic=await db.get("SELECT subdomain FROM clinics WHERE id=?",[session.clinic_id]);const appointment=await db.get("SELECT * FROM clinic_appointments WHERE id=? AND subdomain=? AND canonical_client_id=? AND status NOT IN ('completed','cancelled','no_show')",[integer(req.params.id,"Приём"),clinic.subdomain,session.client_id]);if(!appointment)throw problem(404,"appointment_not_found","Активный приём не найден");if(new Date(appointment.appointment_at).getTime()-Date.now()<policy.cancellation_hours*3600000)throw problem(409,"cancellation_window_closed","Срок самостоятельного переноса истёк");const at=iso(req.body.appointmentAt,"Время"),branchId=integer(req.body.branchId,"Филиал"),doctorId=integer(req.body.doctorId,"Врач");await branchFor(db,clinic.subdomain,branchId);if(new Date(at)<new Date(Date.now()+policy.lead_hours*3600000)||new Date(at)>new Date(Date.now()+policy.horizon_days*86400000))throw problem(409,"booking_policy_violation","Время вне разрешённого окна");if(await appointmentConflict(db,clinic.subdomain,doctorId,appointment.pet_id,at,appointment.duration_minutes,appointment.id))throw problem(409,"slot_conflict","Слот уже занят");const end=new Date(new Date(at).getTime()+appointment.duration_minutes*60000).toISOString();const covering=await db.get("SELECT id FROM doctor_schedule_intervals WHERE clinic_id=? AND branch_id=? AND doctor_membership_id=? AND interval_type IN ('work','on_call') AND datetime(starts_at)<=datetime(?) AND datetime(ends_at)>=datetime(?)",[session.clinic_id,branchId,doctorId,at,end]);if(!covering)throw problem(409,"schedule_conflict","Слот вне графика врача");const doctor=await db.get("SELECT a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.id=? AND m.role='doctor'",[session.clinic_id,doctorId]);if(!doctor)throw problem(404,"doctor_not_found","Врач не найден");await db.run("UPDATE clinic_appointments SET clinic_id=?,doctor_membership_id=?,doctor_name=?,appointment_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[branchId,doctorId,doctor.name,at,appointment.id]);res.json({id:appointment.id,status:appointment.status,appointmentAt:at});}));

  app.get("/api/client-operations/duplicates", ...requirePermission("clients.merge"), route(async(req,res)=>{const current=actor(req);const items=await db.all(`SELECT a.id sourceId,b.id candidateId,a.full_name sourceName,b.full_name candidateName,
      CASE WHEN trim(a.phone)<>'' AND lower(trim(a.phone))=lower(trim(b.phone)) THEN 'phone' WHEN trim(a.email)<>'' AND lower(trim(a.email))=lower(trim(b.email)) THEN 'email' ELSE 'documents' END reason
      FROM clients a JOIN clients b ON b.clinic_id=a.clinic_id AND b.id>a.id AND b.status='active'
      WHERE a.clinic_id=? AND a.status='active' AND ((trim(a.phone)<>'' AND lower(trim(a.phone))=lower(trim(b.phone))) OR (trim(a.email)<>'' AND lower(trim(a.email))=lower(trim(b.email))) OR (trim(a.passport_number)<>'' AND a.passport_number=b.passport_number)) ORDER BY a.id,b.id`,[current.clinicId]);const petChips=await db.all(`SELECT p1.client_id sourceId,p2.client_id candidateId,p1.chip_number chipNumber FROM pets p1 JOIN pets p2 ON p2.clinic_id=p1.clinic_id AND p2.id>p1.id AND p2.client_id<>p1.client_id AND trim(p1.chip_number)<>'' AND lower(trim(p1.chip_number))=lower(trim(p2.chip_number)) WHERE p1.clinic_id=?`,[current.clinicId]);res.json({items,petChips});}));
  app.post("/api/client-operations/merge/preview", ...requirePermission("clients.merge"), route(async(req,res)=>{const current=actor(req);const survivorId=integer(req.body.survivorId,"Основной клиент"),sourceId=integer(req.body.sourceId,"Дубликат");if(survivorId===sourceId)throw problem(400,"same_client","Выберите разные карточки");const survivor=await clientFor(db,current.clinicId,survivorId),source=await clientFor(db,current.clinicId,sourceId);const counts={pets:(await db.get("SELECT COUNT(*) count FROM pets WHERE clinic_id=? AND client_id=?",[current.clinicId,sourceId])).count,appointments:(await db.get("SELECT COUNT(*) count FROM clinic_appointments WHERE subdomain=? AND canonical_client_id=?",[current.subdomain,sourceId])).count,invoices:(await db.get("SELECT COUNT(*) count FROM clinic_invoices WHERE subdomain=? AND canonical_client_id=?",[current.subdomain,sourceId])).count,tasks:(await db.get("SELECT COUNT(*) count FROM clinic_tasks WHERE clinic_id=? AND client_id=?",[current.clinicId,sourceId])).count};const id=crypto.randomUUID();await db.run("INSERT INTO client_merge_previews (id,clinic_id,survivor_id,source_id,impact_json,expires_at,created_by_account_id) VALUES (?,?,?,?,?,datetime('now','+15 minutes'),?)",[id,current.clinicId,survivorId,sourceId,JSON.stringify(counts),current.accountId]);res.json({preview:{id,survivor:{id:survivor.id,name:survivor.full_name,phone:survivor.phone,email:survivor.email},source:{id:source.id,name:source.full_name,phone:source.phone,email:source.email},impact:counts}});}));
  app.post("/api/client-operations/merge", ...requirePermission("clients.merge"), route(async(req,res)=>{const current=actor(req);const preview=await db.get("SELECT * FROM client_merge_previews WHERE clinic_id=? AND id=? AND expires_at>CURRENT_TIMESTAMP",[current.clinicId,text(req.body.previewId,"Preview",100)]);if(!preview)throw problem(409,"preview_expired","Preview отсутствует или устарел");const selected=req.body.selectedValues&&typeof req.body.selectedValues==="object"?req.body.selectedValues:{};const allowed=new Set(["full_name","phone","email","address","city","note","discount"]);const assignments=[],params=[];for(const [key,value] of Object.entries(selected)){if(allowed.has(key)){assignments.push(`${key}=?`);params.push(value);}}const auditId=crypto.randomUUID();await withTransaction(db,async(tx)=>{if(assignments.length)await tx.run(`UPDATE clients SET ${assignments.join(",")},updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?`,[...params,current.clinicId,preview.survivor_id]);for(const [table,column,tenantColumn,tenant] of [["pets","client_id","clinic_id",current.clinicId],["medical_records","client_id","clinic_id",current.clinicId],["clinic_tasks","client_id","clinic_id",current.clinicId],["follow_up_plans","client_id","clinic_id",current.clinicId],["communication_deliveries","client_id","clinic_id",current.clinicId],["client_consent_events","client_id","clinic_id",current.clinicId],["client_loyalty_ledger","client_id","clinic_id",current.clinicId],["client_balance_ledger","client_id","clinic_id",current.clinicId],["vaccination_records","client_id","clinic_id",current.clinicId],["clinical_episodes","client_id","clinic_id",current.clinicId],["inpatient_admissions","client_id","clinic_id",current.clinicId],["laboratory_orders","client_id","clinic_id",current.clinicId],["appointment_waitlist_requests","client_id","clinic_id",current.clinicId],["telephony_calls","client_id","clinic_id",current.clinicId],["reception_cases","client_id","clinic_id",current.clinicId],["clinic_appointments","canonical_client_id","subdomain",current.subdomain],["clinic_invoices","canonical_client_id","subdomain",current.subdomain]])await tx.run(`UPDATE ${table} SET ${column}=? WHERE ${tenantColumn}=? AND ${column}=?`,[preview.survivor_id,tenant,preview.source_id]);await tx.run("UPDATE clients SET status='archived',note=trim(COALESCE(note,'')||'\nОбъединено с клиентом #'||?),updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?",[preview.survivor_id,current.clinicId,preview.source_id]);await tx.run("INSERT INTO client_merge_audit (id,clinic_id,survivor_id,source_id,selected_values_json,impact_json,actor_account_id) VALUES (?,?,?,?,?,?,?)",[auditId,current.clinicId,preview.survivor_id,preview.source_id,JSON.stringify(selected),preview.impact_json,current.accountId]);});await audit(db,req,"merge","client",preview.survivor_id,{sourceId:preview.source_id,auditId,impact:json(preview.impact_json,{})});res.json({survivorId:preview.survivor_id,sourceId:preview.source_id,auditId,sourceArchived:true});}));

  app.get("/api/client-operations/loyalty/:clientId", ...requirePermission("loyalty.view"), route(async(req,res)=>{const current=actor(req);const clientId=integer(req.params.clientId,"Клиент");await clientFor(db,current.clinicId,clientId);const [rules,loyalty,balance,loyaltyEntries,balanceEntries]=await Promise.all([db.get("SELECT max_discount_percent maxDiscountPercent,earn_percent earnPercent FROM loyalty_rules WHERE clinic_id=?",[current.clinicId]),db.get("SELECT COALESCE(SUM(points),0) value FROM client_loyalty_ledger WHERE clinic_id=? AND client_id=?",[current.clinicId,clientId]),db.get("SELECT COALESCE(SUM(amount),0) value FROM client_balance_ledger WHERE clinic_id=? AND client_id=?",[current.clinicId,clientId]),db.all("SELECT id,entry_type entryType,points,reason,created_at createdAt FROM client_loyalty_ledger WHERE clinic_id=? AND client_id=? ORDER BY created_at DESC LIMIT 100",[current.clinicId,clientId]),db.all("SELECT id,entry_type entryType,amount,reason,created_at createdAt FROM client_balance_ledger WHERE clinic_id=? AND client_id=? ORDER BY created_at DESC LIMIT 100",[current.clinicId,clientId])]);res.json({rules,points:loyalty.value,balance:balance.value,loyaltyEntries,balanceEntries});}));
  app.put("/api/client-operations/loyalty-rules", ...requirePermission("loyalty.manage"), route(async(req,res)=>{const current=actor(req);const max=Math.max(0,Math.min(100,Number(req.body.maxDiscountPercent)||0)),earn=Math.max(0,Math.min(100,Number(req.body.earnPercent)||0));await db.run("UPDATE loyalty_rules SET max_discount_percent=?,earn_percent=?,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=?",[max,earn,current.accountId,current.clinicId]);await audit(db,req,"update","loyalty_rules",current.clinicId,{max,earn});res.json({maxDiscountPercent:max,earnPercent:earn});}));
  app.post("/api/client-operations/loyalty/:clientId/entries", ...requirePermission("loyalty.manage"), route(async(req,res)=>{const current=actor(req);const clientId=integer(req.params.clientId,"Клиент");await clientFor(db,current.clinicId,clientId);const entryType=String(req.body.entryType||"");if(!["earn","redeem","adjustment","expiry"].includes(entryType))throw problem(400,"invalid_entry","Некорректный тип операции");let points=Number(req.body.points);if(!Number.isFinite(points)||points===0)throw problem(400,"invalid_amount","Баллы должны отличаться от нуля");if(["redeem","expiry"].includes(entryType))points=-Math.abs(points);if(entryType==="earn")points=Math.abs(points);const currentBalance=(await db.get("SELECT COALESCE(SUM(points),0) value FROM client_loyalty_ledger WHERE clinic_id=? AND client_id=?",[current.clinicId,clientId])).value;if(currentBalance+points<0)throw problem(409,"insufficient_points","Недостаточно баллов");const id=crypto.randomUUID();await db.run("INSERT INTO client_loyalty_ledger (id,clinic_id,client_id,entry_type,points,reason,reference_type,reference_id,actor_account_id) VALUES (?,?,?,?,?,?,?,?,?)",[id,current.clinicId,clientId,entryType,points,text(req.body.reason,"Причина",500),text(req.body.referenceType,"Тип ссылки",100,false),text(req.body.referenceId,"Ссылка",100,false),current.accountId]);await audit(db,req,"loyalty.entry","client",clientId,{entryType,points,id});res.status(201).json({id,points,balance:currentBalance+points});}));
  app.post("/api/client-operations/balance/:clientId/entries", ...requirePermission("billing.advances.manage"), route(async(req,res)=>{const current=actor(req);const clientId=integer(req.params.clientId,"Клиент");await clientFor(db,current.clinicId,clientId);const entryType=String(req.body.entryType||"");if(!["advance","charge","refund","adjustment"].includes(entryType))throw problem(400,"invalid_entry","Некорректный тип операции");let amount=Number(req.body.amount);if(!Number.isFinite(amount)||amount===0)throw problem(400,"invalid_amount","Сумма должна отличаться от нуля");if(["charge","refund"].includes(entryType))amount=-Math.abs(amount);if(entryType==="advance")amount=Math.abs(amount);const currentBalance=(await db.get("SELECT COALESCE(SUM(amount),0) value FROM client_balance_ledger WHERE clinic_id=? AND client_id=?",[current.clinicId,clientId])).value;if(currentBalance+amount<0&&!req.currentUser.permissions.includes("billing.invoices.adjust"))throw problem(403,"negative_balance_forbidden","Недостаточно прав для отрицательного баланса");const id=crypto.randomUUID();await db.run("INSERT INTO client_balance_ledger (id,clinic_id,client_id,entry_type,amount,reason,reference_type,reference_id,actor_account_id) VALUES (?,?,?,?,?,?,?,?,?)",[id,current.clinicId,clientId,entryType,amount,text(req.body.reason,"Причина",500),text(req.body.referenceType,"Тип ссылки",100,false),text(req.body.referenceId,"Ссылка",100,false),current.accountId]);await audit(db,req,"balance.entry","client",clientId,{entryType,amount,id});res.status(201).json({id,amount,balance:currentBalance+amount});}));

  app.get("/api/client-operations/follow-ups", ...requirePermission("followups.view"), route(async(req,res)=>{const current=actor(req);const items=await db.all(`SELECT f.id,f.client_id clientId,c.full_name clientName,f.pet_id petId,p.alias petName,f.source_appointment_id sourceAppointmentId,f.reason,f.due_from dueFrom,f.due_to dueTo,f.preferred_branch_id preferredBranchId,f.preferred_doctor_membership_id preferredDoctorId,f.booked_appointment_id bookedAppointmentId,f.status FROM follow_up_plans f JOIN clients c ON c.id=f.client_id JOIN pets p ON p.id=f.pet_id WHERE f.clinic_id=? ORDER BY f.due_from`,[current.clinicId]);res.json({items});}));
  app.post("/api/client-operations/follow-ups", ...requirePermission("followups.manage"), route(async(req,res)=>{const current=actor(req);const clientId=integer(req.body.clientId,"Клиент"),petId=integer(req.body.petId,"Питомец"),from=iso(req.body.dueFrom,"Начало окна"),to=iso(req.body.dueTo,"Конец окна");if(new Date(to)<=new Date(from))throw problem(400,"invalid_window","Конец окна должен быть позже начала");await clientFor(db,current.clinicId,clientId);await petFor(db,current.clinicId,clientId,petId);const sourceId=optionalInteger(req.body.sourceAppointmentId,"Исходный приём");if(sourceId&&!await db.get("SELECT id FROM clinic_appointments WHERE id=? AND subdomain=? AND canonical_client_id=? AND pet_id=?",[sourceId,current.subdomain,clientId,petId]))throw problem(404,"appointment_not_found","Исходный приём не найден");const duplicate=await db.get("SELECT id FROM follow_up_plans WHERE clinic_id=? AND pet_id=? AND status IN ('pending','contacted') AND datetime(due_from)=datetime(?) AND datetime(due_to)=datetime(?)",[current.clinicId,petId,from,to]);if(duplicate)return res.json({id:duplicate.id,replayed:true});const result=await withTransaction(db,async(tx)=>{const created=await tx.run("INSERT INTO follow_up_plans (clinic_id,source_appointment_id,client_id,pet_id,reason,due_from,due_to,preferred_branch_id,preferred_doctor_membership_id,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?)",[current.clinicId,sourceId,clientId,petId,text(req.body.reason,"Причина",500),from,to,optionalInteger(req.body.preferredBranchId,"Филиал"),optionalInteger(req.body.preferredDoctorId,"Врач"),current.accountId]);await tx.run("INSERT INTO follow_up_plan_history (clinic_id,follow_up_plan_id,from_status,to_status,reason,actor_account_id) VALUES (?,?,'','pending',?,?)",[current.clinicId,created.lastID,"Создано",current.accountId]);return created;});await audit(db,req,"create","follow_up",result.lastID);res.status(201).json({id:result.lastID,status:"pending"});}));
  app.post("/api/client-operations/follow-ups/:id/schedule", ...requirePermission("followups.manage"), route(async(req,res)=>{const current=actor(req);const item=await db.get("SELECT * FROM follow_up_plans WHERE clinic_id=? AND id=? AND status IN ('pending','contacted')",[current.clinicId,integer(req.params.id,"План")]);if(!item)throw problem(404,"follow_up_not_found","Активный план не найден");const at=req.body.appointmentAt?iso(req.body.appointmentAt,"Время"):null,branchId=optionalInteger(req.body.branchId,"Филиал")||item.preferred_branch_id,doctorId=optionalInteger(req.body.doctorId,"Врач")||item.preferred_doctor_membership_id,duration=Math.max(5,Math.min(480,Number(req.body.durationMinutes)||30));let slotError="";if(!at||!branchId||!doctorId)slotError="Не выбран полный слот";const end=at?new Date(new Date(at).getTime()+duration*60000).toISOString():null;const doctor=doctorId?await db.get("SELECT a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.id=? AND m.role='doctor'",[current.clinicId,doctorId]):null;if(!doctor)slotError="Врач недоступен";if(!slotError&&await appointmentConflict(db,current.subdomain,doctorId,item.pet_id,at,duration))slotError="Слот занят";if(!slotError){const configured=await db.get("SELECT id FROM doctor_schedule_intervals WHERE clinic_id=? AND doctor_membership_id=? LIMIT 1",[current.clinicId,doctorId]);const covering=await db.get("SELECT id FROM doctor_schedule_intervals WHERE clinic_id=? AND branch_id=? AND doctor_membership_id=? AND interval_type IN ('work','on_call') AND datetime(starts_at)<=datetime(?) AND datetime(ends_at)>=datetime(?) LIMIT 1",[current.clinicId,branchId,doctorId,at,end]);if(configured&&!covering)slotError="Слот вне графика врача";}if(slotError){const task=await db.run("INSERT INTO clinic_tasks (clinic_id,task_type,title,description,due_at,priority,status,client_id,pet_id,created_by_account_id) VALUES (?,'task','Подобрать слот повторного визита',?,?,'high','new',?,?,?)",[current.clinicId,`${item.reason}. ${slotError}`,item.due_from,item.client_id,item.pet_id,current.accountId]);await audit(db,req,"fallback_task","follow_up",item.id,{taskId:task.lastID,reason:slotError});return res.status(202).json({scheduled:false,fallbackTaskId:task.lastID,reason:slotError});}const client=await clientFor(db,current.clinicId,item.client_id),pet=await petFor(db,current.clinicId,item.client_id,item.pet_id);const appointment=await withTransaction(db,async(tx)=>{const created=await tx.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason,status,channel,confirmation_status,amount,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'planned','other','not_sent',0,CURRENT_TIMESTAMP)`,[current.subdomain,branchId,item.client_id,item.pet_id,doctorId,doctor.name,client.full_name,pet.alias,at,duration,item.reason]);await tx.run("UPDATE follow_up_plans SET status='booked',booked_appointment_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[created.lastID,item.id]);await tx.run("INSERT INTO follow_up_plan_history (clinic_id,follow_up_plan_id,from_status,to_status,reason,actor_account_id) VALUES (?,?,?,'booked','Выбран реальный слот',?)",[current.clinicId,item.id,item.status,current.accountId]);return created;});await audit(db,req,"book","follow_up",item.id,{appointmentId:appointment.lastID});res.status(201).json({scheduled:true,appointmentId:appointment.lastID,status:"booked"});}));
  app.post("/api/client-operations/follow-ups/:id/status", ...requirePermission("followups.manage"), route(async(req,res)=>{const current=actor(req);const status=String(req.body.status||"");if(!FOLLOW_UP_STATUSES.has(status))throw problem(400,"invalid_status","Некорректный статус");const item=await db.get("SELECT * FROM follow_up_plans WHERE clinic_id=? AND id=?",[current.clinicId,integer(req.params.id,"План")]);if(!item)throw problem(404,"follow_up_not_found","План не найден");const appointmentId=optionalInteger(req.body.bookedAppointmentId,"Приём");if(status==="booked"&&!appointmentId)throw problem(400,"appointment_required","Для booked нужен приём");if(appointmentId&&!await db.get("SELECT id FROM clinic_appointments WHERE id=? AND subdomain=? AND canonical_client_id=? AND pet_id=?",[appointmentId,current.subdomain,item.client_id,item.pet_id]))throw problem(409,"appointment_mismatch","Приём не относится к плану");await withTransaction(db,async(tx)=>{await tx.run("UPDATE follow_up_plans SET status=?,booked_appointment_id=COALESCE(?,booked_appointment_id),updated_at=CURRENT_TIMESTAMP WHERE id=?",[status,appointmentId,item.id]);await tx.run("INSERT INTO follow_up_plan_history (clinic_id,follow_up_plan_id,from_status,to_status,reason,actor_account_id) VALUES (?,?,?,?,?,?)",[current.clinicId,item.id,item.status,status,text(req.body.reason,"Причина",500),current.accountId]);});await audit(db,req,"status","follow_up",item.id,{from:item.status,to:status,appointmentId});res.json({id:item.id,status});}));
}

export async function reconcileFollowUpsForAppointment(db, { clinicId, subdomain, appointmentId, status, actorAccountId, reason = "" }) {
  const appointment = await db.get("SELECT id,canonical_client_id,pet_id FROM clinic_appointments WHERE id=? AND subdomain=?", [appointmentId, subdomain]);
  if (!appointment) return;
  const plans = await db.all("SELECT * FROM follow_up_plans WHERE clinic_id=? AND booked_appointment_id=? AND status='booked'", [clinicId, appointmentId]);
  for (const plan of plans) {
    const next = status === "cancelled" || status === "no_show" ? "pending" : status === "completed" ? "booked" : null;
    if (!next || next === plan.status) continue;
    await withTransaction(db, async (tx) => {
      await tx.run("UPDATE follow_up_plans SET status=?,booked_appointment_id=CASE WHEN ?='pending' THEN NULL ELSE booked_appointment_id END,updated_at=CURRENT_TIMESTAMP WHERE id=?", [next,next,plan.id]);
      await tx.run("INSERT INTO follow_up_plan_history (clinic_id,follow_up_plan_id,from_status,to_status,reason,actor_account_id) VALUES (?,?,?,?,?,?)", [clinicId,plan.id,plan.status,next,reason || `Приём ${status}`,actorAccountId]);
    });
  }
}
