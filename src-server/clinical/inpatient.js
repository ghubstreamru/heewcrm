import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ORDER_TYPES = new Set(["medication", "procedure", "nutrition", "monitoring"]);
const SCHEDULE_KINDS = new Set(["one_time", "interval", "times_daily", "prn"]);
const OBSERVATION_TYPES = new Set(["vitals", "nutrition", "output", "nursing_note"]);

function problem(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function route(handler) { return async (req, res, next) => { try { await handler(req, res); } catch (error) { next(error); } }; }
function actor(req) { return { clinicId: req.currentUser.clinic_id, accountId: req.currentUser.account_id, membershipId: req.currentUser.id, subdomain: req.currentUser.subdomain }; }
function uuid(value, label = "ID") { const result = String(value || "").toLowerCase(); if (!UUID_RE.test(result)) throw problem(400, "invalid_input", `${label}: некорректный UUID`); return result; }
function id(value, label = "ID", optional = false) { if (optional && (value === null || value === undefined || value === "")) return null; const result = Number(value); if (!Number.isInteger(result) || result < 1) throw problem(400, "invalid_input", `${label}: некорректный ID`); return result; }
function text(value, label, limit = 2000, optional = false) { const result = String(value || "").trim(); if (!result && !optional) throw problem(400, "invalid_input", `${label}: заполните поле`); return result.slice(0, limit); }
function iso(value, label, optional = false) { if (optional && !value) return null; const date = new Date(value); if (!Number.isFinite(date.getTime())) throw problem(400, "invalid_input", `${label}: некорректная дата`); return date.toISOString(); }
function number(value, label, { optional = true, min = 0, max = 1000000 } = {}) { if ((value === null || value === undefined || value === "") && optional) return null; const result = Number(value); if (!Number.isFinite(result) || result < min || result > max) throw problem(400, "invalid_input", `${label}: некорректное значение`); return result; }
function bool(value) { return value ? 1 : 0; }
function json(value, fallback) { try { return JSON.parse(value || ""); } catch { return fallback; } }
function pagination(query) { const page = Math.max(1, Number.parseInt(query.page, 10) || 1); const limit = Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || 30)); return { page, limit, offset: (page - 1) * limit }; }
function internalCode(prefix, name) {
  const transliteration = { а:"a",б:"b",в:"v",г:"g",д:"d",е:"e",ё:"e",ж:"zh",з:"z",и:"i",й:"i",к:"k",л:"l",м:"m",н:"n",о:"o",п:"p",р:"r",с:"s",т:"t",у:"u",ф:"f",х:"h",ц:"c",ч:"ch",ш:"sh",щ:"sh",ъ:"",ы:"y",ь:"",э:"e",ю:"yu",я:"ya" };
  const slug = String(name || "")
    .toLocaleLowerCase("ru")
    .split("")
    .map((character) => transliteration[character] ?? character)
    .join("")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return `${prefix}_${slug || "item"}_${crypto.randomUUID().slice(0, 8)}`;
}

async function audit(db, req, action, entityType, entityId, payload = {}) {
  const current = actor(req);
  await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [current.clinicId,current.accountId,current.membershipId,action,entityType,String(entityId),JSON.stringify(payload)]);
}

async function branch(db, current, branchId) {
  const row = await db.get("SELECT id,name,status FROM clinic_branches WHERE id=? AND subdomain=?", [id(branchId, "Филиал"),current.subdomain]);
  if (!row || row.status !== "active") throw problem(404, "branch_not_found", "Активный филиал не найден");
  return row;
}

async function staff(db, current, membershipId, label = "Сотрудник") {
  const row = await db.get("SELECT m.id,a.name,m.role FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.id=? AND m.clinic_id=? AND m.role!='client' AND m.is_banned=0 AND a.is_banned=0", [id(membershipId,label),current.clinicId]);
  if (!row) throw problem(404, "staff_not_found", `${label}: активный сотрудник не найден`);
  return row;
}

async function patient(db, current, petId, clientId = null) {
  const row = await db.get(`SELECT p.id,p.alias,p.client_id,c.full_name client_name FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id WHERE p.id=? AND p.clinic_id=?`, [id(petId,"Питомец"),current.clinicId]);
  if (!row || (clientId && Number(row.client_id) !== id(clientId,"Владелец"))) throw problem(404,"patient_not_found","Питомец и владелец этой клиники не найдены");
  return row;
}

async function place(db, current, placeId, { active = false } = {}) {
  const row = await db.get(`SELECT p.*,w.branch_id,w.name ward_name,b.name branch_name FROM inpatient_places p JOIN inpatient_wards w ON w.id=p.ward_id AND w.clinic_id=p.clinic_id JOIN clinic_branches b ON b.id=w.branch_id WHERE p.id=? AND p.clinic_id=?`, [uuid(placeId,"Место"),current.clinicId]);
  if (!row || (active && (row.status !== "active" || row.operational_status !== "available"))) throw problem(404,"place_not_found",active?"Доступное место не найдено":"Место не найдено");
  return row;
}

async function admission(db, current, admissionId, { writable = false } = {}) {
  const row = await db.get(`SELECT a.*,p.alias pet_name,p.type pet_type,p.breed pet_breed,c.full_name client_name,b.name branch_name,acc.name doctor_name,
    pl.place_id current_place_id,ip.name current_place_name,w.name current_ward_name
    FROM inpatient_admissions a JOIN pets p ON p.id=a.pet_id AND p.clinic_id=a.clinic_id JOIN clients c ON c.id=a.client_id AND c.clinic_id=a.clinic_id
    JOIN clinic_branches b ON b.id=a.branch_id LEFT JOIN memberships dm ON dm.id=a.responsible_membership_id AND dm.clinic_id=a.clinic_id LEFT JOIN accounts acc ON acc.id=dm.account_id
    LEFT JOIN inpatient_placements pl ON pl.admission_id=a.id AND pl.clinic_id=a.clinic_id AND pl.ended_at IS NULL
    LEFT JOIN inpatient_places ip ON ip.id=pl.place_id AND ip.clinic_id=pl.clinic_id LEFT JOIN inpatient_wards w ON w.id=ip.ward_id AND w.clinic_id=ip.clinic_id
    WHERE a.id=? AND a.clinic_id=?`, [uuid(admissionId,"Госпитализация"),current.clinicId]);
  if (!row) throw problem(404,"admission_not_found","Госпитализация не найдена");
  if (writable && !["admitted","discharge_ready"].includes(row.status)) throw problem(409,"admission_closed","Завершённая госпитализация неизменяема");
  return row;
}

async function assertPlaceFree(db, clinicId, placeId, startsAt, endsAt = null, excludeReservation = null) {
  const occupied = await db.get(`SELECT id FROM inpatient_placements WHERE clinic_id=? AND place_id=? AND datetime(started_at)<datetime(COALESCE(?,'9999-12-31')) AND datetime(COALESCE(ended_at,'9999-12-31'))>datetime(?) LIMIT 1`, [clinicId,placeId,endsAt,startsAt]);
  if (occupied) throw problem(409,"place_occupied","Место занято в выбранный период");
  const reserved = await db.get(`SELECT id FROM inpatient_reservations WHERE clinic_id=? AND place_id=? AND status='active' AND id!=COALESCE(?, '') AND datetime(starts_at)<datetime(COALESCE(?,'9999-12-31')) AND datetime(COALESCE(ends_at,'9999-12-31'))>datetime(?) LIMIT 1`, [clinicId,placeId,excludeReservation,endsAt,startsAt]);
  if (reserved) throw problem(409,"place_reserved","Место зарезервировано в выбранный период");
}

function occurrenceTimes(body, timezone) {
  const kind = String(body.scheduleKind || "one_time");
  if (!SCHEDULE_KINDS.has(kind)) throw problem(400,"invalid_schedule","Выберите допустимое расписание");
  const starts = new Date(iso(body.startsAt,"Начало назначения"));
  const ends = body.endsAt ? new Date(iso(body.endsAt,"Окончание назначения")) : new Date(starts.getTime() + 7*86400000);
  if (ends <= starts) throw problem(400,"invalid_schedule","Окончание назначения должно быть позже начала");
  if (ends.getTime()-starts.getTime()>90*86400000) throw problem(400,"schedule_too_long","Одно назначение ограничено 90 днями");
  if (kind === "prn") return { kind, startsAt: starts.toISOString(), endsAt: ends.toISOString(), spec: { timezone }, times: [] };
  if (kind === "one_time") return { kind, startsAt: starts.toISOString(), endsAt: starts.toISOString(), spec: { timezone }, times: [starts.toISOString()] };
  const times = [];
  if (kind === "interval") {
    const minutes = id(body.intervalMinutes,"Интервал");
    if (minutes < 15 || minutes > 10080) throw problem(400,"invalid_schedule","Интервал должен быть от 15 минут до 7 дней");
    for (let at=starts.getTime();at<=ends.getTime()&&times.length<500;at+=minutes*60000) times.push(new Date(at).toISOString());
    return { kind,startsAt:starts.toISOString(),endsAt:ends.toISOString(),spec:{ timezone,intervalMinutes:minutes },times };
  }
  const localTimes = [...new Set((Array.isArray(body.localTimes)?body.localTimes:[]).map(String))];
  if (!localTimes.length || localTimes.some(value=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))) throw problem(400,"invalid_schedule","Укажите время в формате ЧЧ:ММ");
  for (let day=new Date(Date.UTC(starts.getUTCFullYear(),starts.getUTCMonth(),starts.getUTCDate()));day<=ends&&times.length<500;day=new Date(day.getTime()+86400000)) {
    for (const value of localTimes) { const [hours,minutes]=value.split(":").map(Number); const at=new Date(day); at.setUTCHours(hours,minutes,0,0); if(at>=starts&&at<=ends)times.push(at.toISOString()); }
  }
  return { kind,startsAt:starts.toISOString(),endsAt:ends.toISOString(),spec:{ timezone,localTimes },times };
}

function wardDto(row) { return { id:row.id,branchId:Number(row.branch_id),branchName:row.branch_name||"",code:row.code,name:row.name,wardType:row.ward_type,status:row.status,operationalStatus:row.operational_status,description:row.description||"",capacity:Number(row.capacity||0),occupied:Number(row.occupied||0),reserved:Number(row.reserved||0) }; }

export async function initializeInpatient(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS inpatient_wards (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE RESTRICT,
      code TEXT NOT NULL, name TEXT NOT NULL, ward_type TEXT NOT NULL DEFAULT 'general' CHECK(ward_type IN ('general','intensive','infectious','quarantine')),
      description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      operational_status TEXT NOT NULL DEFAULT 'available' CHECK(operational_status IN ('available','unavailable','maintenance')), sort_order INTEGER NOT NULL DEFAULT 0,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,code), UNIQUE(clinic_id,branch_id,name)
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_wards_branch ON inpatient_wards(clinic_id,branch_id,status,sort_order);
    CREATE TABLE IF NOT EXISTS inpatient_places (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, ward_id TEXT NOT NULL REFERENCES inpatient_wards(id) ON DELETE RESTRICT,
      code TEXT NOT NULL, name TEXT NOT NULL, place_type TEXT NOT NULL DEFAULT 'cage' CHECK(place_type IN ('cage','box','pen','oxygen_box')),
      has_oxygen INTEGER NOT NULL DEFAULT 0, has_heating INTEGER NOT NULL DEFAULT 0, is_isolation INTEGER NOT NULL DEFAULT 0, max_weight REAL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')), operational_status TEXT NOT NULL DEFAULT 'available' CHECK(operational_status IN ('available','unavailable','maintenance')),
      note TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0, created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(clinic_id,code), UNIQUE(clinic_id,ward_id,name)
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_places_ward ON inpatient_places(clinic_id,ward_id,status,sort_order);
    CREATE TABLE IF NOT EXISTS inpatient_reservations (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE RESTRICT,
      place_id TEXT NOT NULL REFERENCES inpatient_places(id) ON DELETE RESTRICT, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
      starts_at DATETIME NOT NULL, ends_at DATETIME, priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('normal','urgent')), reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','used','cancelled','expired')), cancellation_reason TEXT NOT NULL DEFAULT '',
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, used_by_admission_id TEXT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_reservations_place ON inpatient_reservations(clinic_id,place_id,status,starts_at,ends_at);
    CREATE TABLE IF NOT EXISTS inpatient_admissions (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, display_number INTEGER NOT NULL,
      branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE RESTRICT, client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT, pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
      appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL, episode_id TEXT REFERENCES clinical_episodes(id) ON DELETE SET NULL, medical_record_id INTEGER REFERENCES medical_records(id) ON DELETE SET NULL,
      reservation_id TEXT REFERENCES inpatient_reservations(id) ON DELETE SET NULL, invoice_id INTEGER REFERENCES clinic_invoices(id) ON DELETE SET NULL,
      reason TEXT NOT NULL, diagnosis_summary TEXT NOT NULL DEFAULT '', care_level TEXT NOT NULL DEFAULT 'standard' CHECK(care_level IN ('standard','enhanced','intensive')),
      isolation_mode TEXT NOT NULL DEFAULT 'none' CHECK(isolation_mode IN ('none','barrier','infectious')), admission_weight REAL,
      responsible_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT, admitted_at DATETIME NOT NULL, expected_discharge_at DATETIME,
      status TEXT NOT NULL DEFAULT 'admitted' CHECK(status IN ('admitted','discharge_ready','discharged','transferred_out')),
      tariff_id TEXT, billing_mode TEXT CHECK(billing_mode IS NULL OR billing_mode IN ('hourly','rolling_24h')), unit_price_minor INTEGER CHECK(unit_price_minor IS NULL OR unit_price_minor>=0),
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, discharged_at DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,display_number)
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_admissions_registry ON inpatient_admissions(clinic_id,status,admitted_at DESC);
    CREATE TABLE IF NOT EXISTS inpatient_placements (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, admission_id TEXT NOT NULL REFERENCES inpatient_admissions(id) ON DELETE RESTRICT,
      place_id TEXT NOT NULL REFERENCES inpatient_places(id) ON DELETE RESTRICT, started_at DATETIME NOT NULL, ended_at DATETIME, event_type TEXT NOT NULL CHECK(event_type IN ('admission','transfer')),
      reason TEXT NOT NULL DEFAULT '', actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_placements_timeline ON inpatient_placements(clinic_id,admission_id,started_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inpatient_one_open_placement ON inpatient_placements(clinic_id,admission_id) WHERE ended_at IS NULL;
    CREATE TABLE IF NOT EXISTS inpatient_responsible_history (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, admission_id TEXT NOT NULL REFERENCES inpatient_admissions(id) ON DELETE RESTRICT,
      from_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, to_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      reason TEXT NOT NULL DEFAULT '', actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS inpatient_handovers (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, admission_id TEXT NOT NULL REFERENCES inpatient_admissions(id) ON DELETE RESTRICT,
      recipient_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, condition_summary TEXT NOT NULL, risks TEXT NOT NULL DEFAULT '', changes TEXT NOT NULL DEFAULT '', pending TEXT NOT NULL DEFAULT '',
      author_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, acknowledged_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      acknowledged_at DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_handovers_admission ON inpatient_handovers(clinic_id,admission_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS inpatient_orders (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, admission_id TEXT NOT NULL REFERENCES inpatient_admissions(id) ON DELETE RESTRICT,
      order_type TEXT NOT NULL CHECK(order_type IN ('medication','procedure','nutrition','monitoring')), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','stopped','completed')),
      current_revision INTEGER NOT NULL DEFAULT 1, created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_orders_admission ON inpatient_orders(clinic_id,admission_id,status,created_at);
    CREATE TABLE IF NOT EXISTS inpatient_order_revisions (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, order_id TEXT NOT NULL REFERENCES inpatient_orders(id) ON DELETE RESTRICT, revision INTEGER NOT NULL,
      title TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '', medication_name TEXT NOT NULL DEFAULT '', dose_value REAL, dose_unit TEXT NOT NULL DEFAULT '', route TEXT NOT NULL DEFAULT '',
      service_id INTEGER REFERENCES clinic_services(id) ON DELETE RESTRICT, service_quantity REAL NOT NULL DEFAULT 1 CHECK(service_quantity>0), schedule_kind TEXT NOT NULL CHECK(schedule_kind IN ('one_time','interval','times_daily','prn')),
      schedule_json TEXT NOT NULL, starts_at DATETIME NOT NULL, ends_at DATETIME, priority TEXT NOT NULL DEFAULT 'required' CHECK(priority IN ('required','recommended','optional')),
      owner_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, author_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,order_id,revision)
    );
    CREATE TABLE IF NOT EXISTS inpatient_order_occurrences (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, admission_id TEXT NOT NULL REFERENCES inpatient_admissions(id) ON DELETE RESTRICT,
      order_id TEXT NOT NULL REFERENCES inpatient_orders(id) ON DELETE RESTRICT, revision_id TEXT NOT NULL REFERENCES inpatient_order_revisions(id) ON DELETE RESTRICT,
      scheduled_at DATETIME, status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','completed','skipped','cancelled')),
      actual_value REAL, actual_unit TEXT NOT NULL DEFAULT '', result_note TEXT NOT NULL DEFAULT '', deviation_reason TEXT NOT NULL DEFAULT '',
      completed_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, completed_at DATETIME, invoice_item_id INTEGER REFERENCES clinic_invoice_items(id) ON DELETE SET NULL,
      corrected_from_id TEXT REFERENCES inpatient_order_occurrences(id) ON DELETE RESTRICT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_occurrences_schedule ON inpatient_order_occurrences(clinic_id,admission_id,status,scheduled_at);
    CREATE TABLE IF NOT EXISTS inpatient_observations (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, admission_id TEXT NOT NULL REFERENCES inpatient_admissions(id) ON DELETE RESTRICT,
      observation_type TEXT NOT NULL CHECK(observation_type IN ('vitals','nutrition','output','nursing_note')), measured_at DATETIME NOT NULL,
      temperature REAL, heart_rate REAL, respiratory_rate REAL, spo2 REAL, systolic_pressure REAL, diastolic_pressure REAL, mean_pressure REAL, crt_seconds REAL,
      pain_scale TEXT NOT NULL DEFAULT '', pain_score REAL, consciousness TEXT NOT NULL DEFAULT '', weight REAL, oxygen_support TEXT NOT NULL DEFAULT '',
      intake_kind TEXT NOT NULL DEFAULT '', offered_amount REAL, consumed_amount REAL, output_kind TEXT NOT NULL DEFAULT '', amount REAL, unit TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '', severity TEXT NOT NULL DEFAULT 'normal' CHECK(severity IN ('normal','important','critical')), requires_doctor INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
      corrected_from_id TEXT REFERENCES inpatient_observations(id) ON DELETE RESTRICT, author_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_observations_timeline ON inpatient_observations(clinic_id,admission_id,measured_at DESC);
    CREATE TABLE IF NOT EXISTS inpatient_tariffs (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE RESTRICT,
      name TEXT NOT NULL, care_level TEXT NOT NULL CHECK(care_level IN ('standard','enhanced','intensive')), service_id INTEGER NOT NULL REFERENCES clinic_services(id) ON DELETE RESTRICT,
      billing_mode TEXT NOT NULL CHECK(billing_mode IN ('hourly','rolling_24h')), unit_price_minor INTEGER NOT NULL CHECK(unit_price_minor>=0), minimum_units INTEGER NOT NULL DEFAULT 1 CHECK(minimum_units>=1),
      grace_minutes INTEGER NOT NULL DEFAULT 0 CHECK(grace_minutes>=0), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,branch_id,name)
    );
    CREATE TABLE IF NOT EXISTS inpatient_charge_periods (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, admission_id TEXT NOT NULL REFERENCES inpatient_admissions(id) ON DELETE RESTRICT,
      invoice_id INTEGER NOT NULL REFERENCES clinic_invoices(id) ON DELETE RESTRICT, invoice_item_id INTEGER NOT NULL REFERENCES clinic_invoice_items(id) ON DELETE RESTRICT,
      starts_at DATETIME NOT NULL, ends_at DATETIME NOT NULL, units INTEGER NOT NULL CHECK(units>0), unit_price_minor INTEGER NOT NULL CHECK(unit_price_minor>=0), total_minor INTEGER NOT NULL CHECK(total_minor>=0),
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_charges_admission ON inpatient_charge_periods(clinic_id,admission_id,created_at);
    CREATE TABLE IF NOT EXISTS inpatient_discharges (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT, admission_id TEXT NOT NULL REFERENCES inpatient_admissions(id) ON DELETE RESTRICT, version INTEGER NOT NULL,
      final_diagnosis TEXT NOT NULL, course_summary TEXT NOT NULL, condition_at_discharge TEXT NOT NULL, medications TEXT NOT NULL DEFAULT '', nutrition TEXT NOT NULL DEFAULT '',
      restrictions TEXT NOT NULL DEFAULT '', wound_care TEXT NOT NULL DEFAULT '', warning_signs TEXT NOT NULL DEFAULT '', recommendations TEXT NOT NULL,
      follow_up_at DATETIME, outcome TEXT NOT NULL CHECK(outcome IN ('home','transfer','deceased')), owner_informed INTEGER NOT NULL DEFAULT 0,
      snapshot_json TEXT NOT NULL, snapshot_hash TEXT NOT NULL, author_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,admission_id,version)
    );
    CREATE INDEX IF NOT EXISTS idx_inpatient_discharges_admission ON inpatient_discharges(clinic_id,admission_id,version DESC);
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_responsible_history_no_update BEFORE UPDATE ON inpatient_responsible_history BEGIN SELECT RAISE(ABORT,'inpatient responsible history is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_responsible_history_no_delete BEFORE DELETE ON inpatient_responsible_history BEGIN SELECT RAISE(ABORT,'inpatient responsible history is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_order_revisions_no_update BEFORE UPDATE ON inpatient_order_revisions BEGIN SELECT RAISE(ABORT,'inpatient order revisions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_order_revisions_no_delete BEFORE DELETE ON inpatient_order_revisions BEGIN SELECT RAISE(ABORT,'inpatient order revisions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_occurrences_transition BEFORE UPDATE ON inpatient_order_occurrences
      WHEN OLD.status!='scheduled' OR NEW.id!=OLD.id OR NEW.clinic_id!=OLD.clinic_id OR NEW.admission_id!=OLD.admission_id OR NEW.order_id!=OLD.order_id OR NEW.revision_id!=OLD.revision_id OR NEW.scheduled_at IS NOT OLD.scheduled_at
      BEGIN SELECT RAISE(ABORT,'inpatient occurrence fact is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_occurrences_no_delete BEFORE DELETE ON inpatient_order_occurrences BEGIN SELECT RAISE(ABORT,'inpatient occurrences are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_observations_no_update BEFORE UPDATE ON inpatient_observations BEGIN SELECT RAISE(ABORT,'inpatient observations are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_observations_no_delete BEFORE DELETE ON inpatient_observations BEGIN SELECT RAISE(ABORT,'inpatient observations are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_charges_no_update BEFORE UPDATE ON inpatient_charge_periods BEGIN SELECT RAISE(ABORT,'inpatient charges are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_charges_no_delete BEFORE DELETE ON inpatient_charge_periods BEGIN SELECT RAISE(ABORT,'inpatient charges are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_discharges_no_update BEFORE UPDATE ON inpatient_discharges BEGIN SELECT RAISE(ABORT,'inpatient discharges are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_discharges_no_delete BEFORE DELETE ON inpatient_discharges BEGIN SELECT RAISE(ABORT,'inpatient discharges are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inpatient_discharge_follow_up AFTER INSERT ON inpatient_discharges
      WHEN NEW.follow_up_at IS NOT NULL
      BEGIN
        INSERT INTO follow_up_plans (clinic_id,source_appointment_id,client_id,pet_id,reason,due_from,due_to,preferred_branch_id,preferred_doctor_membership_id,created_by_account_id)
        SELECT a.clinic_id,a.appointment_id,a.client_id,a.pet_id,'Контроль после стационара',NEW.follow_up_at,datetime(NEW.follow_up_at,'+1 day'),a.branch_id,a.responsible_membership_id,m.account_id
        FROM inpatient_admissions a LEFT JOIN memberships m ON m.id=NEW.author_membership_id WHERE a.id=NEW.admission_id AND a.clinic_id=NEW.clinic_id;
        INSERT INTO follow_up_plan_history (clinic_id,follow_up_plan_id,from_status,to_status,reason,actor_account_id)
        SELECT NEW.clinic_id,MAX(f.id),'','pending','Создано из выписки стационара',m.account_id
        FROM follow_up_plans f LEFT JOIN memberships m ON m.id=NEW.author_membership_id
        WHERE f.clinic_id=NEW.clinic_id AND f.pet_id=(SELECT pet_id FROM inpatient_admissions WHERE id=NEW.admission_id) AND datetime(f.due_from)=datetime(NEW.follow_up_at);
      END;
  `);
}

async function boardData(db, current) {
  const wards = await db.all(`SELECT w.*,b.name branch_name,
    (SELECT COUNT(*) FROM inpatient_places p WHERE p.clinic_id=w.clinic_id AND p.ward_id=w.id AND p.status='active') capacity,
    (SELECT COUNT(*) FROM inpatient_places p JOIN inpatient_placements pl ON pl.place_id=p.id AND pl.clinic_id=p.clinic_id AND pl.ended_at IS NULL WHERE p.clinic_id=w.clinic_id AND p.ward_id=w.id) occupied,
    (SELECT COUNT(*) FROM inpatient_places p JOIN inpatient_reservations r ON r.place_id=p.id AND r.clinic_id=p.clinic_id AND r.status='active' WHERE p.clinic_id=w.clinic_id AND p.ward_id=w.id AND datetime(r.starts_at)<=CURRENT_TIMESTAMP AND datetime(COALESCE(r.ends_at,'9999-12-31'))>CURRENT_TIMESTAMP) reserved
    FROM inpatient_wards w JOIN clinic_branches b ON b.id=w.branch_id WHERE w.clinic_id=? ORDER BY b.name,w.sort_order,w.name`, [current.clinicId]);
  const places = await db.all(`SELECT p.*,w.name ward_name,w.branch_id,pl.admission_id,a.display_number,a.status admission_status,a.pet_id,pt.alias pet_name,pt.type pet_type,pt.breed pet_breed,a.client_id,c.full_name client_name,a.care_level,a.responsible_membership_id,ac.name doctor_name,a.admitted_at,a.expected_discharge_at,a.diagnosis_summary,
    (SELECT COUNT(*) FROM inpatient_order_occurrences occ WHERE occ.clinic_id=p.clinic_id AND occ.admission_id=pl.admission_id AND occ.status='scheduled' AND occ.scheduled_at IS NOT NULL AND datetime(occ.scheduled_at)<CURRENT_TIMESTAMP) overdue_count,
    (SELECT COUNT(*) FROM inpatient_order_occurrences occ WHERE occ.clinic_id=p.clinic_id AND occ.admission_id=pl.admission_id AND occ.status='scheduled') pending_count,
    (SELECT occ.scheduled_at FROM inpatient_order_occurrences occ WHERE occ.clinic_id=p.clinic_id AND occ.admission_id=pl.admission_id AND occ.status='scheduled' AND occ.scheduled_at IS NOT NULL ORDER BY datetime(occ.scheduled_at) ASC LIMIT 1) next_occurrence_at,
    (SELECT r.title FROM inpatient_order_occurrences occ JOIN inpatient_order_revisions r ON r.id=occ.revision_id AND r.clinic_id=occ.clinic_id WHERE occ.clinic_id=p.clinic_id AND occ.admission_id=pl.admission_id AND occ.status='scheduled' AND occ.scheduled_at IS NOT NULL ORDER BY datetime(occ.scheduled_at) ASC LIMIT 1) next_occurrence_title,
    (SELECT obs.severity FROM inpatient_observations obs WHERE obs.clinic_id=p.clinic_id AND obs.admission_id=pl.admission_id AND (obs.severity!='normal' OR obs.requires_doctor=1) ORDER BY datetime(obs.measured_at) DESC,obs.created_at DESC LIMIT 1) alert_severity,
    (SELECT MAX(obs.requires_doctor) FROM inpatient_observations obs WHERE obs.clinic_id=p.clinic_id AND obs.admission_id=pl.admission_id AND datetime(obs.measured_at)>=datetime('now','-24 hours')) requires_doctor,
    (SELECT COUNT(*) FROM inpatient_handovers h WHERE h.clinic_id=p.clinic_id AND h.admission_id=pl.admission_id AND h.acknowledged_at IS NULL) unack_handover_count,
    (SELECT r.id FROM inpatient_reservations r WHERE r.clinic_id=p.clinic_id AND r.place_id=p.id AND r.status='active' AND datetime(r.starts_at)<=CURRENT_TIMESTAMP AND datetime(COALESCE(r.ends_at,'9999-12-31'))>CURRENT_TIMESTAMP LIMIT 1) reservation_id,
    (SELECT rpt.alias FROM inpatient_reservations r JOIN pets rpt ON rpt.id=r.pet_id AND rpt.clinic_id=r.clinic_id WHERE r.clinic_id=p.clinic_id AND r.place_id=p.id AND r.status='active' AND datetime(r.starts_at)<=CURRENT_TIMESTAMP AND datetime(COALESCE(r.ends_at,'9999-12-31'))>CURRENT_TIMESTAMP LIMIT 1) reservation_pet_name,
    (SELECT rc.full_name FROM inpatient_reservations r JOIN clients rc ON rc.id=r.client_id AND rc.clinic_id=r.clinic_id WHERE r.clinic_id=p.clinic_id AND r.place_id=p.id AND r.status='active' AND datetime(r.starts_at)<=CURRENT_TIMESTAMP AND datetime(COALESCE(r.ends_at,'9999-12-31'))>CURRENT_TIMESTAMP LIMIT 1) reservation_client_name,
    (SELECT r.starts_at FROM inpatient_reservations r WHERE r.clinic_id=p.clinic_id AND r.place_id=p.id AND r.status='active' AND datetime(r.starts_at)<=CURRENT_TIMESTAMP AND datetime(COALESCE(r.ends_at,'9999-12-31'))>CURRENT_TIMESTAMP LIMIT 1) reservation_starts_at,
    (SELECT r.ends_at FROM inpatient_reservations r WHERE r.clinic_id=p.clinic_id AND r.place_id=p.id AND r.status='active' AND datetime(r.starts_at)<=CURRENT_TIMESTAMP AND datetime(COALESCE(r.ends_at,'9999-12-31'))>CURRENT_TIMESTAMP LIMIT 1) reservation_ends_at
    FROM inpatient_places p JOIN inpatient_wards w ON w.id=p.ward_id AND w.clinic_id=p.clinic_id
    LEFT JOIN inpatient_placements pl ON pl.place_id=p.id AND pl.clinic_id=p.clinic_id AND pl.ended_at IS NULL LEFT JOIN inpatient_admissions a ON a.id=pl.admission_id AND a.clinic_id=pl.clinic_id
    LEFT JOIN pets pt ON pt.id=a.pet_id AND pt.clinic_id=a.clinic_id LEFT JOIN clients c ON c.id=a.client_id AND c.clinic_id=a.clinic_id
    LEFT JOIN memberships m ON m.id=a.responsible_membership_id AND m.clinic_id=a.clinic_id LEFT JOIN accounts ac ON ac.id=m.account_id
    WHERE p.clinic_id=? ORDER BY w.sort_order,w.name,p.sort_order,p.name`, [current.clinicId]);
  return {
    wards: wards.map(wardDto),
    places: places.map(row => ({
      id: row.id, wardId: row.ward_id, wardName: row.ward_name, branchId: Number(row.branch_id), code: row.code, name: row.name, placeType: row.place_type,
      status: row.status, operationalStatus: row.operational_status, note: row.note || "",
      hasOxygen: Boolean(row.has_oxygen), hasHeating: Boolean(row.has_heating), isIsolation: Boolean(row.is_isolation), maxWeight: row.max_weight,
      admissionId: row.admission_id || null, admissionNumber: row.display_number || null, admissionStatus: row.admission_status || null,
      petId: row.pet_id || null, petName: row.pet_name || "", petType: row.pet_type || "", petBreed: row.pet_breed || "",
      clientId: row.client_id || null, clientName: row.client_name || "", careLevel: row.care_level || null,
      responsibleId: row.responsible_membership_id || null, doctorName: row.doctor_name || "",
      admittedAt: row.admitted_at || null, expectedDischargeAt: row.expected_discharge_at || null, diagnosisSummary: row.diagnosis_summary || "",
      overdueCount: Number(row.overdue_count || 0), pendingCount: Number(row.pending_count || 0),
      nextOccurrenceAt: row.next_occurrence_at || null, nextOccurrenceTitle: row.next_occurrence_title || "",
      alertSeverity: row.alert_severity || null, requiresDoctor: Boolean(row.requires_doctor),
      unackHandoverCount: Number(row.unack_handover_count || 0),
      reservationId: row.reservation_id || null, reservationPetName: row.reservation_pet_name || "",
      reservationClientName: row.reservation_client_name || "", reservationStartsAt: row.reservation_starts_at || null, reservationEndsAt: row.reservation_ends_at || null,
    })),
  };
}

async function shiftOccurrencesData(db, current, query = {}) {
  const scope = String(query.scope || "today");
  const where = ["x.clinic_id=?", "a.status IN ('admitted','discharge_ready')"];
  const params = [current.clinicId];
  if (scope === "scheduled") {
    where.push("x.status='scheduled'");
  } else if (scope === "overdue") {
    where.push("x.status='scheduled' AND x.scheduled_at IS NOT NULL AND datetime(x.scheduled_at)<CURRENT_TIMESTAMP");
  } else if (scope === "today") {
    where.push("(x.status='scheduled' OR date(COALESCE(x.completed_at,x.scheduled_at))=date('now'))");
  }
  if (query.branchId) {
    where.push("a.branch_id=?");
    params.push(id(query.branchId, "Филиал"));
  }
  if (query.wardId) {
    where.push("w.id=?");
    params.push(uuid(query.wardId, "Палата"));
  }
  if (query.orderType && ORDER_TYPES.has(String(query.orderType))) {
    where.push("o.order_type=?");
    params.push(String(query.orderType));
  }
  const items = await db.all(
    `SELECT x.id,x.admission_id admissionId,a.display_number admissionNumber,x.order_id orderId,o.order_type orderType,
      r.title,r.instructions,r.medication_name medicationName,r.dose_value doseValue,r.dose_unit doseUnit,r.route,r.priority,r.schedule_kind scheduleKind,
      x.scheduled_at scheduledAt,x.status,x.completed_at completedAt,x.result_note resultNote,x.deviation_reason deviationReason,
      cb.name completedByName,
      a.pet_id petId,pt.alias petName,pt.type petType,pt.breed petBreed,c.full_name clientName,a.care_level careLevel,
      a.branch_id branchId,b.name branchName,w.id wardId,w.name wardName,ip.name placeName,doc.name doctorName
      FROM inpatient_order_occurrences x
      JOIN inpatient_orders o ON o.id=x.order_id AND o.clinic_id=x.clinic_id
      JOIN inpatient_order_revisions r ON r.id=x.revision_id AND r.clinic_id=x.clinic_id
      JOIN inpatient_admissions a ON a.id=x.admission_id AND a.clinic_id=x.clinic_id
      JOIN pets pt ON pt.id=a.pet_id AND pt.clinic_id=a.clinic_id
      JOIN clients c ON c.id=a.client_id AND c.clinic_id=a.clinic_id
      JOIN clinic_branches b ON b.id=a.branch_id
      LEFT JOIN inpatient_placements pl ON pl.admission_id=a.id AND pl.clinic_id=a.clinic_id AND pl.ended_at IS NULL
      LEFT JOIN inpatient_places ip ON ip.id=pl.place_id AND ip.clinic_id=pl.clinic_id
      LEFT JOIN inpatient_wards w ON w.id=ip.ward_id AND w.clinic_id=ip.clinic_id
      LEFT JOIN memberships dm ON dm.id=a.responsible_membership_id LEFT JOIN accounts doc ON doc.id=dm.account_id
      LEFT JOIN memberships cm ON cm.id=x.completed_by_membership_id LEFT JOIN accounts cb ON cb.id=cm.account_id
      WHERE ${where.join(" AND ")}
      ORDER BY CASE WHEN x.status='scheduled' AND x.scheduled_at IS NOT NULL AND datetime(x.scheduled_at)<CURRENT_TIMESTAMP THEN 0 WHEN x.status='scheduled' THEN 1 ELSE 2 END,
        datetime(COALESCE(x.scheduled_at,x.created_at)) ASC
      LIMIT 300`,
    params,
  );
  const prnOrders = await db.all(
    `SELECT o.id,o.admission_id admissionId,a.display_number admissionNumber,o.order_type orderType,
      r.title,r.instructions,r.medication_name medicationName,r.dose_value doseValue,r.dose_unit doseUnit,r.route,r.priority,
      a.pet_id petId,pt.alias petName,pt.type petType,w.name wardName,ip.name placeName,a.branch_id branchId
      FROM inpatient_orders o
      JOIN inpatient_order_revisions r ON r.order_id=o.id AND r.clinic_id=o.clinic_id AND r.revision=o.current_revision
      JOIN inpatient_admissions a ON a.id=o.admission_id AND a.clinic_id=o.clinic_id
      JOIN pets pt ON pt.id=a.pet_id AND pt.clinic_id=a.clinic_id
      LEFT JOIN inpatient_placements pl ON pl.admission_id=a.id AND pl.clinic_id=a.clinic_id AND pl.ended_at IS NULL
      LEFT JOIN inpatient_places ip ON ip.id=pl.place_id AND ip.clinic_id=pl.clinic_id
      LEFT JOIN inpatient_wards w ON w.id=ip.ward_id AND w.clinic_id=ip.clinic_id
      WHERE o.clinic_id=? AND o.status='active' AND r.schedule_kind='prn' AND a.status IN ('admitted','discharge_ready')
      ORDER BY pt.alias,r.title`,
    [current.clinicId],
  );
  return { items, prnOrders };
}

async function detailData(db, current, admissionId) {
  const row = await admission(db,current,admissionId);
  const [placements,responsibleHistory,handovers,orders,occurrences,observations,charges,discharges] = await Promise.all([
    db.all(`SELECT pl.*,p.name place_name,w.name ward_name,a.name actor_name FROM inpatient_placements pl JOIN inpatient_places p ON p.id=pl.place_id AND p.clinic_id=pl.clinic_id JOIN inpatient_wards w ON w.id=p.ward_id AND w.clinic_id=p.clinic_id LEFT JOIN memberships m ON m.id=pl.actor_membership_id LEFT JOIN accounts a ON a.id=m.account_id WHERE pl.clinic_id=? AND pl.admission_id=? ORDER BY datetime(pl.started_at)`,[current.clinicId,row.id]),
    db.all(`SELECT h.*,f.name from_name,t.name to_name,a.name actor_name FROM inpatient_responsible_history h LEFT JOIN memberships fm ON fm.id=h.from_membership_id LEFT JOIN accounts f ON f.id=fm.account_id JOIN memberships tm ON tm.id=h.to_membership_id JOIN accounts t ON t.id=tm.account_id LEFT JOIN memberships am ON am.id=h.actor_membership_id LEFT JOIN accounts a ON a.id=am.account_id WHERE h.clinic_id=? AND h.admission_id=? ORDER BY h.created_at`,[current.clinicId,row.id]),
    db.all(`SELECT h.*,a.name author_name,r.name recipient_name,k.name acknowledged_name FROM inpatient_handovers h LEFT JOIN memberships am ON am.id=h.author_membership_id LEFT JOIN accounts a ON a.id=am.account_id LEFT JOIN memberships rm ON rm.id=h.recipient_membership_id LEFT JOIN accounts r ON r.id=rm.account_id LEFT JOIN memberships km ON km.id=h.acknowledged_by_membership_id LEFT JOIN accounts k ON k.id=km.account_id WHERE h.clinic_id=? AND h.admission_id=? ORDER BY h.created_at DESC`,[current.clinicId,row.id]),
    db.all(`SELECT o.*,r.id revision_id,r.title,r.instructions,r.medication_name,r.dose_value,r.dose_unit,r.route,r.service_id,r.service_quantity,r.schedule_kind,r.schedule_json,r.starts_at,r.ends_at,r.priority,r.owner_membership_id,a.name owner_name FROM inpatient_orders o JOIN inpatient_order_revisions r ON r.order_id=o.id AND r.clinic_id=o.clinic_id AND r.revision=o.current_revision LEFT JOIN memberships m ON m.id=r.owner_membership_id LEFT JOIN accounts a ON a.id=m.account_id WHERE o.clinic_id=? AND o.admission_id=? ORDER BY o.created_at`,[current.clinicId,row.id]),
    db.all(`SELECT x.*,r.title,o.order_type,a.name completed_by_name FROM inpatient_order_occurrences x JOIN inpatient_orders o ON o.id=x.order_id AND o.clinic_id=x.clinic_id JOIN inpatient_order_revisions r ON r.id=x.revision_id AND r.clinic_id=x.clinic_id LEFT JOIN memberships m ON m.id=x.completed_by_membership_id LEFT JOIN accounts a ON a.id=m.account_id WHERE x.clinic_id=? AND x.admission_id=? ORDER BY COALESCE(x.scheduled_at,x.created_at),x.created_at`,[current.clinicId,row.id]),
    db.all(`SELECT x.*,a.name author_name FROM inpatient_observations x LEFT JOIN memberships m ON m.id=x.author_membership_id LEFT JOIN accounts a ON a.id=m.account_id WHERE x.clinic_id=? AND x.admission_id=? ORDER BY datetime(x.measured_at) DESC,x.created_at DESC`,[current.clinicId,row.id]),
    db.all("SELECT * FROM inpatient_charge_periods WHERE clinic_id=? AND admission_id=? ORDER BY created_at",[current.clinicId,row.id]),
    db.all("SELECT id,version,final_diagnosis,course_summary,condition_at_discharge,medications,nutrition,restrictions,wound_care,warning_signs,recommendations,follow_up_at,outcome,owner_informed,snapshot_hash,created_at FROM inpatient_discharges WHERE clinic_id=? AND admission_id=? ORDER BY version DESC",[current.clinicId,row.id]),
  ]);
  return { admission:{ id:row.id,displayNumber:row.display_number,branchId:row.branch_id,branchName:row.branch_name,clientId:row.client_id,clientName:row.client_name,petId:row.pet_id,petName:row.pet_name,petType:row.pet_type||"",petBreed:row.pet_breed||"",appointmentId:row.appointment_id,episodeId:row.episode_id,medicalRecordId:row.medical_record_id,invoiceId:row.invoice_id,reason:row.reason,diagnosisSummary:row.diagnosis_summary,careLevel:row.care_level,isolationMode:row.isolation_mode,admissionWeight:row.admission_weight,responsibleId:row.responsible_membership_id,doctorName:row.doctor_name,admittedAt:row.admitted_at,expectedDischargeAt:row.expected_discharge_at,status:row.status,currentPlaceId:row.current_place_id,currentPlaceName:row.current_place_name,currentWardName:row.current_ward_name,billingMode:row.billing_mode,unitPrice:row.unit_price_minor===null?null:row.unit_price_minor/100,dischargedAt:row.discharged_at }, placements,responsibleHistory,handovers,orders:orders.map(item=>({...item,schedule:json(item.schedule_json,{})})),occurrences,observations,charges,discharges };
}

function estimateFor(row, now = new Date()) {
  if (!row.billing_mode || row.unit_price_minor === null) return { units:0,totalMinor:0 };
  const start = new Date(row.admitted_at), end = row.discharged_at ? new Date(row.discharged_at) : now;
  const graceMs = Number(row.grace_minutes||0)*60000, elapsed = Math.max(0,end-start-graceMs);
  const unitMs = row.billing_mode === "hourly" ? 3600000 : 86400000;
  const units = Math.max(Number(row.minimum_units||1),Math.ceil(elapsed/unitMs));
  return { units,totalMinor:units*Number(row.unit_price_minor),startsAt:start.toISOString(),endsAt:end.toISOString() };
}

export function registerInpatientRoutes({ app, db, requirePermission, postServiceConsumptionInTransaction }) {
  app.get("/api/inpatient/board",...requirePermission("hospital.census.view"),route(async(req,res)=>res.json(await boardData(db,actor(req)))));
  app.get("/api/inpatient/occurrences",...requirePermission("hospital.census.view"),route(async(req,res)=>res.json(await shiftOccurrencesData(db,actor(req),req.query))));
  app.get("/api/inpatient/references",...requirePermission("hospital.census.view"),route(async(req,res)=>{const current=actor(req),canBilling=req.currentUser.permissions?.includes("billing.invoices.view");const [branches,staffRows,patients,services,warehouses,tariffs,places,invoices]=await Promise.all([
    db.all("SELECT id,name FROM clinic_branches WHERE subdomain=? AND status='active' ORDER BY name",[current.subdomain]),
    db.all("SELECT m.id,a.name,m.role FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role!='client' AND m.is_banned=0 AND a.is_banned=0 ORDER BY a.name",[current.clinicId]),
    db.all("SELECT p.id,p.alias,p.type petType,p.breed petBreed,p.client_id clientId,c.full_name clientName FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id WHERE p.clinic_id=? AND p.status='active' ORDER BY p.alias LIMIT 500",[current.clinicId]),
    db.all("SELECT id,name,base_price basePrice FROM clinic_services WHERE clinic_id=? AND status='active' ORDER BY name",[current.clinicId]),
    db.all("SELECT id,name,branch_id branchId FROM inventory_warehouses WHERE clinic_id=? AND status='active' ORDER BY name",[current.clinicId]),
    db.all("SELECT id,branch_id branchId,name,care_level careLevel,billing_mode billingMode,unit_price_minor/100.0 unitPrice FROM inpatient_tariffs WHERE clinic_id=? AND status='active' ORDER BY name",[current.clinicId]),
    db.all(`SELECT p.id,p.name,w.name wardName,w.branch_id branchId FROM inpatient_places p JOIN inpatient_wards w ON w.id=p.ward_id AND w.clinic_id=p.clinic_id WHERE p.clinic_id=? AND p.status='active' AND p.operational_status='available' AND NOT EXISTS(SELECT 1 FROM inpatient_placements x WHERE x.clinic_id=p.clinic_id AND x.place_id=p.id AND x.ended_at IS NULL) ORDER BY w.name,p.name`,[current.clinicId]),
    canBilling?db.all("SELECT id,pet_id petId,amount FROM clinic_invoices WHERE subdomain=? AND status='draft' ORDER BY invoice_date DESC LIMIT 200",[current.subdomain]):Promise.resolve([]),
  ]);res.json({branches,staff:staffRows,patients,services,warehouses,tariffs,places,invoices});}));
  app.get("/api/inpatient/admissions",...requirePermission("hospital.census.view"),route(async(req,res)=>{const current=actor(req),{page,limit,offset}=pagination(req.query),status=String(req.query.status||"active");const where=["a.clinic_id=?"],params=[current.clinicId];if(status==="active")where.push("a.status IN ('admitted','discharge_ready')");else if(status!=="all"){where.push("a.status=?");params.push(status);}const total=await db.get(`SELECT COUNT(*) count FROM inpatient_admissions a WHERE ${where.join(" AND ")}`,params);const items=await db.all(`SELECT a.id,a.display_number displayNumber,a.status,a.admitted_at admittedAt,a.expected_discharge_at expectedDischargeAt,a.care_level careLevel,p.alias petName,p.type petType,p.breed petBreed,c.full_name clientName,b.name branchName,ac.name doctorName,ip.name placeName,w.name wardName FROM inpatient_admissions a JOIN pets p ON p.id=a.pet_id AND p.clinic_id=a.clinic_id JOIN clients c ON c.id=a.client_id AND c.clinic_id=a.clinic_id JOIN clinic_branches b ON b.id=a.branch_id LEFT JOIN memberships m ON m.id=a.responsible_membership_id LEFT JOIN accounts ac ON ac.id=m.account_id LEFT JOIN inpatient_placements pl ON pl.admission_id=a.id AND pl.clinic_id=a.clinic_id AND pl.ended_at IS NULL LEFT JOIN inpatient_places ip ON ip.id=pl.place_id LEFT JOIN inpatient_wards w ON w.id=ip.ward_id WHERE ${where.join(" AND ")} ORDER BY datetime(a.admitted_at) DESC LIMIT ? OFFSET ?`,[...params,limit,offset]);res.json({items,page,limit,total:Number(total.count)});}));
  app.get("/api/inpatient/admissions/:id",...requirePermission("hospital.view"),route(async(req,res)=>res.json(await detailData(db,actor(req),req.params.id))));

  app.post("/api/inpatient/wards",...requirePermission("hospital.settings.manage"),route(async(req,res)=>{const current=actor(req),b=await branch(db,current,req.body.branchId),wardType=String(req.body.wardType||"general");if(!["general","intensive","infectious","quarantine"].includes(wardType))throw problem(400,"invalid_ward_type","Выберите тип палаты");const name=text(req.body.name,"Название",200),row={id:crypto.randomUUID(),code:internalCode("ward",name),name};await db.run("INSERT INTO inpatient_wards (id,clinic_id,branch_id,code,name,ward_type,description,sort_order,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?)",[row.id,current.clinicId,b.id,row.code,row.name,wardType,text(req.body.description,"Описание",1000,true),Number(req.body.sortOrder)||0,current.accountId]);await audit(db,req,"inpatient_ward_create","inpatient_ward",row.id,{branchId:b.id,code:row.code,wardType});res.status(201).json(row);}));
  app.post("/api/inpatient/places",...requirePermission("hospital.settings.manage"),route(async(req,res)=>{const current=actor(req),ward=await db.get("SELECT * FROM inpatient_wards WHERE id=? AND clinic_id=? AND status='active'",[uuid(req.body.wardId,"Палата"),current.clinicId]);if(!ward)throw problem(404,"ward_not_found","Активная палата не найдена");const placeType=String(req.body.placeType||"cage");if(!["cage","box","pen","oxygen_box"].includes(placeType))throw problem(400,"invalid_place_type","Выберите тип места");const name=text(req.body.name,"Название",200),row={id:crypto.randomUUID(),code:internalCode("place",name),name};await db.run("INSERT INTO inpatient_places (id,clinic_id,ward_id,code,name,place_type,has_oxygen,has_heating,is_isolation,max_weight,note,sort_order,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",[row.id,current.clinicId,ward.id,row.code,row.name,placeType,bool(req.body.hasOxygen),bool(req.body.hasHeating),bool(req.body.isIsolation),number(req.body.maxWeight,"Максимальный вес"),text(req.body.note,"Комментарий",1000,true),Number(req.body.sortOrder)||0,current.accountId]);await audit(db,req,"inpatient_place_create","inpatient_place",row.id,{wardId:ward.id,code:row.code,placeType});res.status(201).json(row);}));
  app.patch("/api/inpatient/places/:id/status",...requirePermission("hospital.settings.manage"),route(async(req,res)=>{const current=actor(req),row=await place(db,current,req.params.id),status=String(req.body.status||row.status),operational=String(req.body.operationalStatus||row.operational_status);if(!["active","deactivated"].includes(status)||!["available","unavailable","maintenance"].includes(operational))throw problem(400,"invalid_status","Некорректный статус места");if((status!=="active"||operational!=="available")&&await db.get("SELECT id FROM inpatient_placements WHERE clinic_id=? AND place_id=? AND ended_at IS NULL",[current.clinicId,row.id]))throw problem(409,"place_occupied","Занятое место нельзя деактивировать");await db.run("UPDATE inpatient_places SET status=?,operational_status=?,note=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[status,operational,text(req.body.note,"Причина",1000,status==="active"&&operational==="available"),row.id,current.clinicId]);await audit(db,req,"inpatient_place_status","inpatient_place",row.id,{fromStatus:row.status,toStatus:status,fromOperationalStatus:row.operational_status,toOperationalStatus:operational});res.json({id:row.id,status,operationalStatus:operational});}));
  app.post("/api/inpatient/reservations",...requirePermission("hospital.admissions.manage"),route(async(req,res)=>{const current=actor(req),p=await patient(db,current,req.body.petId,req.body.clientId),target=await place(db,current,req.body.placeId,{active:true}),startsAt=iso(req.body.startsAt,"Начало резерва"),endsAt=iso(req.body.endsAt,"Окончание резерва",true);if(Number(target.branch_id)!==id(req.body.branchId,"Филиал"))throw problem(409,"place_branch_mismatch","Место относится к другому филиалу");if(endsAt&&new Date(endsAt)<=new Date(startsAt))throw problem(400,"invalid_period","Окончание должно быть позже начала");const reservationId=crypto.randomUUID();await withTransaction(db,async tx=>{await assertPlaceFree(tx,current.clinicId,target.id,startsAt,endsAt);await tx.run("INSERT INTO inpatient_reservations (id,clinic_id,branch_id,place_id,client_id,pet_id,starts_at,ends_at,priority,reason,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)",[reservationId,current.clinicId,target.branch_id,target.id,p.client_id,p.id,startsAt,endsAt,req.body.priority==="urgent"?"urgent":"normal",text(req.body.reason,"Причина"),current.membershipId]);});await audit(db,req,"inpatient_reservation_create","inpatient_reservation",reservationId,{placeId:target.id,petId:p.id,startsAt,endsAt});res.status(201).json({id:reservationId,status:"active"});}));
  app.post("/api/inpatient/reservations/:id/cancel",...requirePermission("hospital.admissions.manage"),route(async(req,res)=>{const current=actor(req),reservationId=uuid(req.params.id,"Резерв"),reason=text(req.body.reason,"Причина отмены");const result=await db.run("UPDATE inpatient_reservations SET status='cancelled',cancellation_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='active'",[reason,reservationId,current.clinicId]);if(!result.changes)throw problem(409,"reservation_closed","Активный резерв не найден");await audit(db,req,"inpatient_reservation_cancel","inpatient_reservation",reservationId,{reason});res.json({id:reservationId,status:"cancelled"});}));
  app.post("/api/inpatient/admissions",...requirePermission("hospital.admissions.manage"),route(async(req,res)=>{const current=actor(req),p=await patient(db,current,req.body.petId,req.body.clientId),b=await branch(db,current,req.body.branchId),doctor=await staff(db,current,req.body.responsibleId,"Ответственный врач"),target=await place(db,current,req.body.placeId,{active:true}),admittedAt=iso(req.body.admittedAt||new Date(),"Время поступления"),expected=iso(req.body.expectedDischargeAt,"Ожидаемая выписка",true),reservationId=req.body.reservationId?uuid(req.body.reservationId,"Резерв"):null;if(Number(target.branch_id)!==Number(b.id))throw problem(409,"place_branch_mismatch","Место относится к другому филиалу");const appointmentId=id(req.body.appointmentId,"Приём",true),medicalRecordId=id(req.body.medicalRecordId,"Медкарта",true),invoiceId=id(req.body.invoiceId,"Счёт",true);const admissionId=crypto.randomUUID(),placementId=crypto.randomUUID();let tariff=null;if(req.body.tariffId){tariff=await db.get("SELECT * FROM inpatient_tariffs WHERE id=? AND clinic_id=? AND branch_id=? AND status='active'",[uuid(req.body.tariffId,"Тариф"),current.clinicId,b.id]);if(!tariff)throw problem(404,"tariff_not_found","Активный тариф филиала не найден");}await withTransaction(db,async tx=>{await assertPlaceFree(tx,current.clinicId,target.id,admittedAt,expected,reservationId);if(await tx.get("SELECT id FROM inpatient_admissions WHERE clinic_id=? AND pet_id=? AND status IN ('admitted','discharge_ready')",[current.clinicId,p.id]))throw problem(409,"patient_already_admitted","Питомец уже находится в стационаре");if(appointmentId&&!await tx.get("SELECT id FROM clinic_appointments WHERE id=? AND subdomain=? AND pet_id=?",[appointmentId,current.subdomain,p.id]))throw problem(404,"appointment_not_found","Связанный приём не найден");if(medicalRecordId&&!await tx.get("SELECT id FROM medical_records WHERE id=? AND clinic_id=? AND pet_id=?",[medicalRecordId,current.clinicId,p.id]))throw problem(404,"medical_record_not_found","Связанная медкарта не найдена");if(invoiceId&&!await tx.get("SELECT id FROM clinic_invoices WHERE id=? AND subdomain=? AND pet_id=? AND status='draft'",[invoiceId,current.subdomain,p.id]))throw problem(409,"invoice_not_draft","Подходит только draft-счёт пациента");const next=await tx.get("SELECT COALESCE(MAX(display_number),0)+1 value FROM inpatient_admissions WHERE clinic_id=?",[current.clinicId]);await tx.run(`INSERT INTO inpatient_admissions (id,clinic_id,display_number,branch_id,client_id,pet_id,appointment_id,episode_id,medical_record_id,reservation_id,invoice_id,reason,diagnosis_summary,care_level,isolation_mode,admission_weight,responsible_membership_id,admitted_at,expected_discharge_at,tariff_id,billing_mode,unit_price_minor,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[admissionId,current.clinicId,next.value,b.id,p.client_id,p.id,appointmentId,req.body.episodeId?uuid(req.body.episodeId,"Эпизод"):null,medicalRecordId,reservationId,invoiceId,text(req.body.reason,"Причина поступления"),text(req.body.diagnosisSummary,"Предварительный диагноз",2000,true),["standard","enhanced","intensive"].includes(req.body.careLevel)?req.body.careLevel:"standard",["none","barrier","infectious"].includes(req.body.isolationMode)?req.body.isolationMode:"none",number(req.body.admissionWeight,"Вес"),doctor.id,admittedAt,expected,tariff?.id||null,tariff?.billing_mode||null,tariff?.unit_price_minor??null,current.membershipId]);await tx.run("INSERT INTO inpatient_placements (id,clinic_id,admission_id,place_id,started_at,event_type,reason,actor_membership_id) VALUES (?,?,?,?,?,'admission',?,?)",[placementId,current.clinicId,admissionId,target.id,admittedAt,text(req.body.placementReason,"Комментарий",1000,true),current.membershipId]);await tx.run("INSERT INTO inpatient_responsible_history (id,clinic_id,admission_id,to_membership_id,reason,actor_membership_id) VALUES (?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,admissionId,doctor.id,"Поступление",current.membershipId]);if(reservationId){const used=await tx.run("UPDATE inpatient_reservations SET status='used',used_by_admission_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='active' AND pet_id=? AND place_id=?",[admissionId,reservationId,current.clinicId,p.id,target.id]);if(!used.changes)throw problem(409,"reservation_invalid","Активный резерв пациента и места не найден");}});await audit(db,req,"inpatient_admission_create","inpatient_admission",admissionId,{petId:p.id,branchId:b.id,placeId:target.id,responsibleId:doctor.id,reservationId});res.status(201).json({id:admissionId,status:"admitted"});}));
  app.post("/api/inpatient/admissions/:id/transfer",...requirePermission("hospital.admissions.manage"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id,{writable:true}),target=await place(db,current,req.body.placeId,{active:true}),at=iso(req.body.at||new Date(),"Время перевода"),reason=text(req.body.reason,"Причина перевода");if(Number(target.branch_id)!==Number(a.branch_id))throw problem(409,"cross_branch_transfer","Межфилиальный перевод оформляется новой госпитализацией");if(target.id===a.current_place_id)throw problem(409,"same_place","Пациент уже находится на этом месте");await withTransaction(db,async tx=>{await assertPlaceFree(tx,current.clinicId,target.id,at,null);const closed=await tx.run("UPDATE inpatient_placements SET ended_at=? WHERE clinic_id=? AND admission_id=? AND ended_at IS NULL AND datetime(started_at)<=datetime(?)",[at,current.clinicId,a.id,at]);if(!closed.changes)throw problem(409,"placement_missing","Активное размещение не найдено");await tx.run("INSERT INTO inpatient_placements (id,clinic_id,admission_id,place_id,started_at,event_type,reason,actor_membership_id) VALUES (?,?,?,?,?,'transfer',?,?)",[crypto.randomUUID(),current.clinicId,a.id,target.id,at,reason,current.membershipId]);});await audit(db,req,"inpatient_transfer","inpatient_admission",a.id,{fromPlaceId:a.current_place_id,toPlaceId:target.id,at,reason});res.json({id:a.id,placeId:target.id});}));
  app.post("/api/inpatient/admissions/:id/responsible",...requirePermission("hospital.admissions.manage"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id,{writable:true}),doctor=await staff(db,current,req.body.responsibleId,"Ответственный врач"),reason=text(req.body.reason,"Причина смены");if(Number(doctor.id)===Number(a.responsible_membership_id))throw problem(409,"same_responsible","Этот врач уже назначен ответственным");await withTransaction(db,async tx=>{await tx.run("UPDATE inpatient_admissions SET responsible_membership_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[doctor.id,a.id,current.clinicId]);await tx.run("INSERT INTO inpatient_responsible_history (id,clinic_id,admission_id,from_membership_id,to_membership_id,reason,actor_membership_id) VALUES (?,?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,a.id,a.responsible_membership_id,doctor.id,reason,current.membershipId]);});await audit(db,req,"inpatient_responsible_change","inpatient_admission",a.id,{fromId:a.responsible_membership_id,toId:doctor.id,reason});res.json({id:a.id,responsibleId:doctor.id});}));
  app.post("/api/inpatient/admissions/:id/handovers",...requirePermission("hospital.handover"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id,{writable:true}),recipient=req.body.recipientId?await staff(db,current,req.body.recipientId,"Получатель"):null,handoverId=crypto.randomUUID();await db.run("INSERT INTO inpatient_handovers (id,clinic_id,admission_id,recipient_membership_id,condition_summary,risks,changes,pending,author_membership_id) VALUES (?,?,?,?,?,?,?,?,?)",[handoverId,current.clinicId,a.id,recipient?.id||null,text(req.body.conditionSummary,"Состояние пациента"),text(req.body.risks,"Риски",2000,true),text(req.body.changes,"Изменения",2000,true),text(req.body.pending,"Ожидаемые действия",2000,true),current.membershipId]);await audit(db,req,"inpatient_handover_create","inpatient_handover",handoverId,{admissionId:a.id,recipientId:recipient?.id||null});res.status(201).json({id:handoverId});}));
  app.post("/api/inpatient/handovers/:id/acknowledge",...requirePermission("hospital.handover"),route(async(req,res)=>{const current=actor(req),handoverId=uuid(req.params.id,"Передача");const result=await db.run("UPDATE inpatient_handovers SET acknowledged_by_membership_id=?,acknowledged_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND acknowledged_at IS NULL AND (recipient_membership_id IS NULL OR recipient_membership_id=?)",[current.membershipId,handoverId,current.clinicId,current.membershipId]);if(!result.changes)throw problem(409,"handover_unavailable","Передача уже подтверждена или адресована другому сотруднику");await audit(db,req,"inpatient_handover_acknowledge","inpatient_handover",handoverId,{});res.json({id:handoverId,acknowledged:true});}));

  app.post("/api/inpatient/admissions/:id/orders",...requirePermission("hospital.orders.manage"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id,{writable:true}),orderType=String(req.body.orderType||"");if(!ORDER_TYPES.has(orderType))throw problem(400,"invalid_order_type","Выберите тип назначения");const owner=req.body.ownerId?await staff(db,current,req.body.ownerId,"Исполнитель"):null,serviceId=id(req.body.serviceId,"Услуга",true);if(serviceId&&!await db.get("SELECT id FROM clinic_services WHERE id=? AND clinic_id=? AND status='active'",[serviceId,current.clinicId]))throw problem(404,"service_not_found","Активная услуга не найдена");const clinic=await db.get("SELECT timezone FROM clinics WHERE id=?",[current.clinicId]),schedule=occurrenceTimes(req.body,clinic?.timezone||"Europe/Moscow"),orderId=crypto.randomUUID(),revisionId=crypto.randomUUID();await withTransaction(db,async tx=>{await tx.run("INSERT INTO inpatient_orders (id,clinic_id,admission_id,order_type,created_by_membership_id) VALUES (?,?,?,?,?)",[orderId,current.clinicId,a.id,orderType,current.membershipId]);await tx.run(`INSERT INTO inpatient_order_revisions (id,clinic_id,order_id,revision,title,instructions,medication_name,dose_value,dose_unit,route,service_id,service_quantity,schedule_kind,schedule_json,starts_at,ends_at,priority,owner_membership_id,author_membership_id) VALUES (?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[revisionId,current.clinicId,orderId,text(req.body.title,"Назначение"),text(req.body.instructions,"Указания",2000,true),text(req.body.medicationName,"Препарат",300,true),number(req.body.doseValue,"Доза"),text(req.body.doseUnit,"Единица дозы",50,true),text(req.body.route,"Путь введения",100,true),serviceId,number(req.body.serviceQuantity,"Количество услуги",{optional:false,min:0.000001})||1,schedule.kind,JSON.stringify(schedule.spec),schedule.startsAt,schedule.endsAt,["required","recommended","optional"].includes(req.body.priority)?req.body.priority:"required",owner?.id||null,current.membershipId]);for(const scheduledAt of schedule.times)await tx.run("INSERT INTO inpatient_order_occurrences (id,clinic_id,admission_id,order_id,revision_id,scheduled_at) VALUES (?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,a.id,orderId,revisionId,scheduledAt]);});await audit(db,req,"inpatient_order_create","inpatient_order",orderId,{admissionId:a.id,orderType,scheduleKind:schedule.kind,occurrenceCount:schedule.times.length,serviceId});res.status(201).json({id:orderId,revisionId,occurrenceCount:schedule.times.length});}));
  app.post("/api/inpatient/orders/:id/stop",...requirePermission("hospital.orders.manage"),route(async(req,res)=>{const current=actor(req),orderId=uuid(req.params.id,"Назначение"),reason=text(req.body.reason,"Причина остановки");const order=await db.get("SELECT o.*,a.status admission_status FROM inpatient_orders o JOIN inpatient_admissions a ON a.id=o.admission_id AND a.clinic_id=o.clinic_id WHERE o.id=? AND o.clinic_id=?",[orderId,current.clinicId]);if(!order||order.status!=="active"||!["admitted","discharge_ready"].includes(order.admission_status))throw problem(409,"order_closed","Активное назначение не найдено");await withTransaction(db,async tx=>{await tx.run("UPDATE inpatient_orders SET status='stopped',updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[orderId,current.clinicId]);await tx.run("UPDATE inpatient_order_occurrences SET status='cancelled',deviation_reason=? WHERE clinic_id=? AND order_id=? AND status='scheduled'",[reason,current.clinicId,orderId]);});await audit(db,req,"inpatient_order_stop","inpatient_order",orderId,{reason});res.json({id:orderId,status:"stopped"});}));
  app.post("/api/inpatient/orders/:id/prn",...requirePermission("hospital.execute"),route(async(req,res)=>{const current=actor(req),orderId=uuid(req.params.id,"Назначение"),row=await db.get(`SELECT o.admission_id,r.id revision_id,r.schedule_kind FROM inpatient_orders o JOIN inpatient_order_revisions r ON r.order_id=o.id AND r.clinic_id=o.clinic_id AND r.revision=o.current_revision JOIN inpatient_admissions a ON a.id=o.admission_id AND a.clinic_id=o.clinic_id WHERE o.id=? AND o.clinic_id=? AND o.status='active' AND a.status IN ('admitted','discharge_ready')`,[orderId,current.clinicId]);if(!row||row.schedule_kind!=="prn")throw problem(409,"prn_unavailable","Активное назначение по необходимости не найдено");const occurrenceId=crypto.randomUUID();await db.run("INSERT INTO inpatient_order_occurrences (id,clinic_id,admission_id,order_id,revision_id,scheduled_at) VALUES (?,?,?,?,?,CURRENT_TIMESTAMP)",[occurrenceId,current.clinicId,row.admission_id,orderId,row.revision_id]);res.status(201).json({id:occurrenceId,status:"scheduled"});}));
  app.post("/api/inpatient/occurrences/:id/complete",...requirePermission("hospital.execute"),route(async(req,res)=>{const current=actor(req),occurrenceId=uuid(req.params.id,"Выполнение"),warehouseId=req.body.warehouseId?String(req.body.warehouseId):null;await withTransaction(db,async tx=>{const row=await tx.get(`SELECT x.*,o.order_type,r.title,r.service_id,r.service_quantity,a.invoice_id,a.branch_id,a.pet_id,a.status admission_status,s.name service_name,COALESCE(bp.price,s.base_price,0) service_price FROM inpatient_order_occurrences x JOIN inpatient_orders o ON o.id=x.order_id AND o.clinic_id=x.clinic_id JOIN inpatient_order_revisions r ON r.id=x.revision_id AND r.clinic_id=x.clinic_id JOIN inpatient_admissions a ON a.id=x.admission_id AND a.clinic_id=x.clinic_id LEFT JOIN clinic_services s ON s.id=r.service_id AND s.clinic_id=r.clinic_id LEFT JOIN clinic_service_branch_prices bp ON bp.service_id=r.service_id AND bp.branch_id=a.branch_id WHERE x.id=? AND x.clinic_id=?`,[occurrenceId,current.clinicId]);if(!row||row.status!=="scheduled"||!["admitted","discharge_ready"].includes(row.admission_status))throw problem(409,"occurrence_closed","Плановое выполнение недоступно");let invoiceItemId=null;if(row.service_id&&row.invoice_id){const invoice=await tx.get("SELECT id,status FROM clinic_invoices WHERE id=? AND subdomain=?",[row.invoice_id,current.subdomain]);if(invoice?.status==="draft"){const total=Number(row.service_price)*Number(row.service_quantity);const result=await tx.run("INSERT INTO clinic_invoice_items (invoice_id,item_type,reference_id,name,quantity,unit_price,total) VALUES (?,'service',?,?,?,?,?)",[invoice.id,row.service_id,row.service_name,row.service_quantity,row.service_price,total]);invoiceItemId=result.lastID;await tx.run("UPDATE clinic_invoices SET amount=(SELECT COALESCE(SUM(total),0) FROM clinic_invoice_items WHERE invoice_id=?),updated_at=CURRENT_TIMESTAMP WHERE id=?",[invoice.id,invoice.id]);}}await tx.run("UPDATE inpatient_order_occurrences SET status='completed',actual_value=?,actual_unit=?,result_note=?,completed_by_membership_id=?,completed_at=CURRENT_TIMESTAMP,invoice_item_id=? WHERE id=? AND clinic_id=?",[number(req.body.actualValue,"Фактическое значение"),text(req.body.actualUnit,"Единица",50,true),text(req.body.note,"Комментарий",2000,true),current.membershipId,invoiceItemId,occurrenceId,current.clinicId]);if(row.service_id){await postServiceConsumptionInTransaction(tx,req,{sourceType:"inpatient",sourceId:occurrenceId,warehouseId,idempotencyKey:`inpatient:${occurrenceId}`,substitutions:req.body.substitutions||{}});}});await audit(db,req,"inpatient_occurrence_complete","inpatient_occurrence",occurrenceId,{warehouseId:warehouseId||null});res.json({id:occurrenceId,status:"completed"});}));
  app.post("/api/inpatient/occurrences/:id/skip",...requirePermission("hospital.execute"),route(async(req,res)=>{const current=actor(req),occurrenceId=uuid(req.params.id,"Выполнение"),reason=text(req.body.reason,"Причина пропуска");const result=await db.run(`UPDATE inpatient_order_occurrences SET status='skipped',deviation_reason=?,completed_by_membership_id=?,completed_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='scheduled' AND admission_id IN (SELECT id FROM inpatient_admissions WHERE clinic_id=? AND status IN ('admitted','discharge_ready'))`,[reason,current.membershipId,occurrenceId,current.clinicId,current.clinicId]);if(!result.changes)throw problem(409,"occurrence_closed","Плановое выполнение недоступно");await audit(db,req,"inpatient_occurrence_skip","inpatient_occurrence",occurrenceId,{reason});res.json({id:occurrenceId,status:"skipped"});}));
  app.post("/api/inpatient/admissions/:id/observations",...requirePermission("hospital.observe"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id,{writable:true}),type=String(req.body.observationType||"");if(!OBSERVATION_TYPES.has(type))throw problem(400,"invalid_observation_type","Выберите тип наблюдения");const values={temperature:number(req.body.temperature,"Температура",{min:20,max:50}),heartRate:number(req.body.heartRate,"ЧСС",{min:0,max:500}),respiratoryRate:number(req.body.respiratoryRate,"ЧДД",{min:0,max:300}),spo2:number(req.body.spo2,"SpO₂",{min:0,max:100}),systolic:number(req.body.systolicPressure,"Систолическое давление"),diastolic:number(req.body.diastolicPressure,"Диастолическое давление"),mean:number(req.body.meanPressure,"Среднее давление"),crt:number(req.body.crtSeconds,"CRT",{min:0,max:60}),pain:number(req.body.painScore,"Боль",{min:0,max:100}),weight:number(req.body.weight,"Вес"),offered:number(req.body.offeredAmount,"Предложено"),consumed:number(req.body.consumedAmount,"Потреблено"),amount:number(req.body.amount,"Количество")};const hasTyped=Object.values(values).some(v=>v!==null)||String(req.body.note||"").trim()||String(req.body.intakeKind||"").trim()||String(req.body.outputKind||"").trim();if(!hasTyped)throw problem(400,"empty_observation","Заполните хотя бы одно наблюдение");const observationId=crypto.randomUUID(),corrected=req.body.correctedFromId?uuid(req.body.correctedFromId,"Исправляемая запись"):null;if(corrected&&!await db.get("SELECT id FROM inpatient_observations WHERE id=? AND clinic_id=? AND admission_id=?",[corrected,current.clinicId,a.id]))throw problem(404,"observation_not_found","Исправляемая запись не найдена");await db.run(`INSERT INTO inpatient_observations (id,clinic_id,admission_id,observation_type,measured_at,temperature,heart_rate,respiratory_rate,spo2,systolic_pressure,diastolic_pressure,mean_pressure,crt_seconds,pain_scale,pain_score,consciousness,weight,oxygen_support,intake_kind,offered_amount,consumed_amount,output_kind,amount,unit,method,category,severity,requires_doctor,note,corrected_from_id,author_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[observationId,current.clinicId,a.id,type,iso(req.body.measuredAt||new Date(),"Время наблюдения"),values.temperature,values.heartRate,values.respiratoryRate,values.spo2,values.systolic,values.diastolic,values.mean,values.crt,text(req.body.painScale,"Шкала боли",50,true),values.pain,text(req.body.consciousness,"Сознание",100,true),values.weight,text(req.body.oxygenSupport,"Кислород",100,true),text(req.body.intakeKind,"Питание",100,true),values.offered,values.consumed,text(req.body.outputKind,"Выделение",100,true),values.amount,text(req.body.unit,"Единица",50,true),text(req.body.method,"Способ",100,true),text(req.body.category,"Категория",100,true),["normal","important","critical"].includes(req.body.severity)?req.body.severity:"normal",bool(req.body.requiresDoctor),text(req.body.note,"Комментарий",4000,true),corrected,current.membershipId]);await audit(db,req,"inpatient_observation_create","inpatient_observation",observationId,{admissionId:a.id,type,correctedFromId:corrected});res.status(201).json({id:observationId});}));

  app.post("/api/inpatient/tariffs",...requirePermission("hospital.billing"),route(async(req,res)=>{const current=actor(req),b=await branch(db,current,req.body.branchId),serviceId=id(req.body.serviceId,"Услуга");if(!await db.get("SELECT id FROM clinic_services WHERE id=? AND clinic_id=? AND status='active'",[serviceId,current.clinicId]))throw problem(404,"service_not_found","Активная услуга не найдена");const mode=String(req.body.billingMode||"");if(!["hourly","rolling_24h"].includes(mode))throw problem(400,"invalid_billing_mode","Выберите почасовой или посуточный тариф");const tariffId=crypto.randomUUID(),price=Math.round(number(req.body.unitPrice,"Цена",{optional:false,max:100000000})*100);await db.run("INSERT INTO inpatient_tariffs (id,clinic_id,branch_id,name,care_level,service_id,billing_mode,unit_price_minor,minimum_units,grace_minutes,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)",[tariffId,current.clinicId,b.id,text(req.body.name,"Название"),["standard","enhanced","intensive"].includes(req.body.careLevel)?req.body.careLevel:"standard",serviceId,mode,price,Math.max(1,Number(req.body.minimumUnits)||1),Math.max(0,Number(req.body.graceMinutes)||0),current.membershipId]);await audit(db,req,"inpatient_tariff_create","inpatient_tariff",tariffId,{branchId:b.id,serviceId,mode,priceMinor:price});res.status(201).json({id:tariffId});}));
  app.get("/api/inpatient/admissions/:id/estimate",...requirePermission("hospital.billing"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id),tariff=a.tariff_id?await db.get("SELECT minimum_units,grace_minutes FROM inpatient_tariffs WHERE id=? AND clinic_id=?",[a.tariff_id,current.clinicId]):null,estimate=estimateFor({...a,...tariff});const services=await db.get(`SELECT COALESCE(SUM(ii.total),0) total FROM inpatient_order_occurrences x JOIN inpatient_admissions ia ON ia.id=x.admission_id AND ia.clinic_id=x.clinic_id LEFT JOIN clinic_invoice_items ii ON ii.id=x.invoice_item_id WHERE x.clinic_id=? AND x.admission_id=? AND x.status='completed'`,[current.clinicId,a.id]);const charged=await db.get("SELECT COALESCE(SUM(units),0) units,COALESCE(SUM(total_minor),0) total FROM inpatient_charge_periods WHERE clinic_id=? AND admission_id=?",[current.clinicId,a.id]);res.json({accommodation:{units:estimate.units,total:estimate.totalMinor/100,chargedUnits:Number(charged.units),chargedTotal:Number(charged.total)/100},performedServices:Number(services.total),currentTotal:estimate.totalMinor/100+Number(services.total)});}));
  app.post("/api/inpatient/admissions/:id/charges/sync",...requirePermission("hospital.billing"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id),tariff=a.tariff_id?await db.get("SELECT * FROM inpatient_tariffs WHERE id=? AND clinic_id=?",[a.tariff_id,current.clinicId]):null;if(!tariff||!a.invoice_id)throw problem(409,"billing_not_configured","У госпитализации нет тарифа или draft-счёта");const invoice=await db.get("SELECT id,status FROM clinic_invoices WHERE id=? AND subdomain=?",[a.invoice_id,current.subdomain]);if(!invoice||invoice.status!=="draft")throw problem(409,"invoice_not_draft","Начисления добавляются только в draft-счёт");const estimate=estimateFor({...a,...tariff}),charged=await db.get("SELECT COALESCE(SUM(units),0) units FROM inpatient_charge_periods WHERE clinic_id=? AND admission_id=?",[current.clinicId,a.id]),units=estimate.units-Number(charged.units);if(units<=0)return res.json({id:a.id,addedUnits:0});await withTransaction(db,async tx=>{const totalMinor=units*Number(a.unit_price_minor),item=await tx.run("INSERT INTO clinic_invoice_items (invoice_id,item_type,reference_id,name,quantity,unit_price,total) VALUES (?,'service',?,?,?,?,?)",[invoice.id,tariff.service_id,tariff.name,units,Number(a.unit_price_minor)/100,totalMinor/100]);await tx.run("INSERT INTO inpatient_charge_periods (id,clinic_id,admission_id,invoice_id,invoice_item_id,starts_at,ends_at,units,unit_price_minor,total_minor,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,a.id,invoice.id,item.lastID,estimate.startsAt,estimate.endsAt,units,a.unit_price_minor,totalMinor,current.membershipId]);await tx.run("UPDATE clinic_invoices SET amount=(SELECT COALESCE(SUM(total),0) FROM clinic_invoice_items WHERE invoice_id=?),updated_at=CURRENT_TIMESTAMP WHERE id=?",[invoice.id,invoice.id]);});await audit(db,req,"inpatient_charges_sync","inpatient_admission",a.id,{invoiceId:invoice.id,units});res.json({id:a.id,addedUnits:units});}));
  app.post("/api/inpatient/admissions/:id/discharge-ready",...requirePermission("hospital.discharge"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id,{writable:true});if(a.status!=="admitted")throw problem(409,"invalid_transition","Госпитализация уже подготовлена или завершена");const overdue=await db.get("SELECT COUNT(*) count FROM inpatient_order_occurrences WHERE clinic_id=? AND admission_id=? AND status='scheduled' AND datetime(scheduled_at)<CURRENT_TIMESTAMP",[current.clinicId,a.id]);const reason=Number(overdue.count)>0?text(req.body.overrideReason,"Причина выписки с просроченными назначениями"):text(req.body.overrideReason,"Причина",1000,true);await db.run("UPDATE inpatient_admissions SET status='discharge_ready',updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[a.id,current.clinicId]);await audit(db,req,"inpatient_discharge_ready","inpatient_admission",a.id,{overdue:Number(overdue.count),overrideReason:reason});res.json({id:a.id,status:"discharge_ready",overdue:Number(overdue.count)});}));
  app.post("/api/inpatient/admissions/:id/discharge",...requirePermission("hospital.discharge"),route(async(req,res)=>{const current=actor(req),a=await admission(db,current,req.params.id,{writable:true});if(a.status!=="discharge_ready")throw problem(409,"invalid_transition","Сначала подтвердите готовность к выписке");const outcome=String(req.body.outcome||"");if(!["home","transfer","deceased"].includes(outcome))throw problem(400,"invalid_outcome","Выберите исход госпитализации");if(!req.body.ownerInformed&&outcome!=="deceased")throw problem(400,"owner_not_informed","Подтвердите информирование владельца");const at=iso(req.body.dischargedAt||new Date(),"Время выписки"),payload={finalDiagnosis:text(req.body.finalDiagnosis,"Итоговый диагноз"),courseSummary:text(req.body.courseSummary,"Течение госпитализации"),conditionAtDischarge:text(req.body.conditionAtDischarge,"Состояние при выписке"),medications:text(req.body.medications,"Домашние препараты",4000,true),nutrition:text(req.body.nutrition,"Питание",2000,true),restrictions:text(req.body.restrictions,"Ограничения",2000,true),woundCare:text(req.body.woundCare,"Уход",2000,true),warningSigns:text(req.body.warningSigns,"Тревожные симптомы",2000,true),recommendations:text(req.body.recommendations,"Рекомендации",4000),followUpAt:iso(req.body.followUpAt,"Контрольный визит",true),outcome,ownerInformed:Boolean(req.body.ownerInformed),dischargedAt:at};const dischargeId=crypto.randomUUID(),snapshot=JSON.stringify({admissionId:a.id,patient:{petId:a.pet_id,petName:a.pet_name,clientId:a.client_id,clientName:a.client_name},admittedAt:a.admitted_at,...payload}),hash=crypto.createHash("sha256").update(snapshot).digest("hex");await withTransaction(db,async tx=>{const version=await tx.get("SELECT COALESCE(MAX(version),0)+1 value FROM inpatient_discharges WHERE clinic_id=? AND admission_id=?",[current.clinicId,a.id]);await tx.run(`INSERT INTO inpatient_discharges (id,clinic_id,admission_id,version,final_diagnosis,course_summary,condition_at_discharge,medications,nutrition,restrictions,wound_care,warning_signs,recommendations,follow_up_at,outcome,owner_informed,snapshot_json,snapshot_hash,author_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[dischargeId,current.clinicId,a.id,version.value,payload.finalDiagnosis,payload.courseSummary,payload.conditionAtDischarge,payload.medications,payload.nutrition,payload.restrictions,payload.woundCare,payload.warningSigns,payload.recommendations,payload.followUpAt,outcome,bool(payload.ownerInformed),snapshot,hash,current.membershipId]);await tx.run("UPDATE inpatient_placements SET ended_at=? WHERE clinic_id=? AND admission_id=? AND ended_at IS NULL",[at,current.clinicId,a.id]);await tx.run("UPDATE inpatient_order_occurrences SET status='cancelled',deviation_reason='Госпитализация завершена' WHERE clinic_id=? AND admission_id=? AND status='scheduled'",[current.clinicId,a.id]);await tx.run("UPDATE inpatient_orders SET status=CASE WHEN status='active' THEN 'completed' ELSE status END,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND admission_id=?",[current.clinicId,a.id]);await tx.run("UPDATE inpatient_admissions SET status=?,discharged_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[outcome==="transfer"?"transferred_out":"discharged",at,a.id,current.clinicId]);});await audit(db,req,"inpatient_discharge","inpatient_discharge",dischargeId,{admissionId:a.id,outcome,version:1,snapshotHash:hash});res.status(201).json({id:dischargeId,admissionId:a.id,status:outcome==="transfer"?"transferred_out":"discharged",snapshotHash:hash});}));
}
