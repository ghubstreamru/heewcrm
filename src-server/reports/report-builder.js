import crypto from "node:crypto";
import { renderReportExport } from "./report-export-formats.js";
import { recordSecurityEvent } from "../security/security-events.js";

const AGGREGATES = new Set(["count", "count_distinct", "sum", "avg", "min", "max"]);
const NUMERIC_TYPES = new Set(["number", "money", "percent"]);
const FILTER_OPERATORS = new Set(["eq", "neq", "contains", "gt", "gte", "lt", "lte", "in", "is_empty", "is_not_empty"]);
const LIST_SOURCE_ROWS = 10000;
const LIST_RESULT_ROWS = 5000;
const LIST_MAX_COLUMNS = 50;
// Служебные поля не подставляются в «все поля», но доступны при явном выборе.
const LIST_HIDDEN_FIELD_CODES = new Set(["id", "clinic_id"]);
const AGGREGATE_LABELS = Object.freeze({ count: "Количество", count_distinct: "Количество уникальных", sum: "Сумма", avg: "Среднее", min: "Минимум", max: "Максимум" });
// Метки системных select-полей (серверный источник; опции пользовательских select читаются из validation.options).
const SYSTEM_SELECT_LABELS = Object.freeze({
  status: { active: "Активен", archived: "В архиве", draft: "Черновик", completed: "Завершён", planned: "Запланирован", cancelled: "Отменён", no_show: "Не явился", new: "Новый", in_progress: "В работе", pending: "Ожидает", contacted: "Связались", booked: "Приём назначен", paid: "Оплачен", partially_paid: "Оплачен частично", unpaid: "Не оплачен", overdue: "Просрочен", refunded: "Возвращён", open: "Открыт", partial: "Частично оплачен", deactivated: "Деактивирован", blocked: "Заблокирован", queued: "В очереди", delivered: "Доставлен", denied: "Отказано", failed: "Ошибка" },
  type: { dog: "Собака", cat: "Кошка", bird: "Птица", reptile: "Рептилия", other: "Другое" },
  sex: { male: "Самец", female: "Самка", unknown: "Не указан" },
  client_type: { permanent: "Постоянный", temporary: "Временный" },
  source: { reception: "Ресепшн", website: "Сайт", referral: "Рекомендация", social: "Соцсети", advertising: "Реклама", other: "Другое" },
  item_type: { service: "Услуга", product: "Товар" },
  role: { owner: "Владелец", doctor: "Врач", registrar: "Регистратор", assistant: "Ассистент", laboratory: "Лаборант", groomer: "Грумер", accountant: "Бухгалтер", manager: "Менеджер", client: "Клиент" },
});
// Display-резолвер relation-полей: сырой FK заменяется на название связанной записи.
const RELATION_DISPLAY = Object.freeze({
  client_id: "client", pet_id: "pet", primary_branch_id: "branch", branch_id: "branch", doctor_id: "doctor", account_id: "account",
});
const OBJECT_PERMISSIONS = Object.freeze({
  client: "clients.view", pet: "pets.view", appointment: "appointments.view",
  medical_record: "medical_records.view", invoice: "billing.invoices.view",
  payment: "billing.payments.view", membership: "staff.manage", branch: "resources.view",
  task: "tasks.view", encounter_order_line: "encounter_orders.view",
});

// Server-owned storage adapters. DSL codes are never interpolated as identifiers.
const SYSTEM_ADAPTERS = Object.freeze({
  client: { table: "clients", tenant: "clinic_id", fields: { id: "id", full_name: "full_name", status: "status", created_at: "created_at", updated_at: "updated_at", phone: "phone", email: "email", primary_branch_id: "primary_branch_id", city: "city", client_type: "client_type", source: "source", discount: "discount" } },
  pet: { table: "pets", tenant: "clinic_id", fields: { id: "id", client_id: "client_id", alias: "alias", type: "type", breed: "breed", sex: "sex", birthday: "birthday", status: "status", created_at: "created_at", updated_at: "updated_at" } },
  appointment: { table: "clinic_appointments", tenant: "subdomain", fields: { id: "id", branch_id: "clinic_id", client_id: "canonical_client_id", pet_id: "pet_id", starts_at: "appointment_at", reason: "reason", doctor_id: "doctor_membership_id", status: "status", created_at: "created_at", updated_at: "updated_at" } },
  medical_record: { table: "medical_records", tenant: "clinic_id", fields: { id: "id", client_id: "client_id", pet_id: "pet_id", appointment_id: "appointment_id", status: "status", created_at: "created_at", updated_at: "updated_at" } },
  invoice: { table: "clinic_invoices", tenant: "subdomain", fields: { id: "id", client_id: "canonical_client_id", status: "status", total: "amount", created_at: "invoice_date", updated_at: "updated_at" } },
  payment: { table: "clinic_payments", tenant: "subdomain", fields: { id: "id", invoice_id: "invoice_id", amount: "amount", created_at: "payment_date" } },
  membership: { table: "memberships", tenant: "clinic_id", fields: { id: "id", clinic_id: "clinic_id", account_id: "account_id", role: "role", created_at: "created_at", updated_at: "updated_at" } },
  branch: { table: "clinic_branches", tenant: "subdomain", fields: { id: "id", name: "name", status: "status", created_at: "created_at", updated_at: "updated_at" } },
  task: { table: "clinic_tasks", tenant: "clinic_id", fields: { id: "id", title: "title", status: "status", created_at: "created_at", updated_at: "updated_at" } },
  encounter_order_line: { table: "encounter_order_lines", tenant: "clinic_id", fields: { id: "id", appointment_id: "appointment_id", name: "item_name_snapshot", item_type: "item_type", quantity: "quantity", total: "total_minor", status: "status", created_at: "created_at", updated_at: "updated_at" }, transforms: { total: (value) => Number(value || 0) / 100 } },
});

function problem(status, code, message) { const error = new Error(message); error.status = status; error.code = code; throw error; }
function text(value, maximum = 120) { return String(value || "").trim().slice(0, maximum); }
function actorFrom(req) { return { clinicId: req.currentUser.clinic_id, accountId: req.currentUser.account_id, membershipId: req.currentUser.id, role: req.currentUser.role, roleCode: req.currentUser.role_code, permissions: req.currentUser.permissions || [] }; }
function json(value, fallback = null) { try { return JSON.parse(value); } catch { return fallback; } }
function keyOf(ref) { return `${ref.relation || "root"}.${ref.field}`; }
function selectLabel(field, value) {
  if (value === null || value === undefined || value === "") return value;
  const option = (field?.options || []).find((item) => String(item.code) === String(value));
  return option ? option.label : value;
}
function timeZoneParts(value, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(value);
  return Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
}
function localDateTimeUtc(date, localTime, timeZone) {
  const [year, month, day] = date.split("-").map(Number), [hour, minute] = localTime.split(":").map(Number);
  const target = Date.UTC(year, month - 1, day, hour, minute, 0); let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) { const actual = timeZoneParts(new Date(guess), timeZone); const delta = target - Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute, actual.second); if (!delta) break; guess += delta; }
  return new Date(guess);
}
function nextScheduleAt(schedule, after = new Date()) {
  const local = timeZoneParts(after, schedule.time_zone), cursor = new Date(Date.UTC(local.year, local.month - 1, local.day));
  for (let offset = 0; offset < 400; offset += 1) {
    const date = new Date(cursor.getTime() + offset * 86400000), isoDate = date.toISOString().slice(0, 10), weekday = date.getUTCDay() || 7;
    const matches = schedule.cadence === "daily" || (schedule.cadence === "weekly" && weekday === Number(schedule.weekday)) || (schedule.cadence === "monthly" && date.getUTCDate() === Number(schedule.monthday));
    if (!matches) continue; const candidate = localDateTimeUtc(isoDate, schedule.local_time, schedule.time_zone); if (candidate > after) return candidate.toISOString();
  }
  problem(400, "schedule_range_invalid", "Не удалось рассчитать следующий запуск");
}

export async function initializeReportBuilder(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS saved_reports (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      owner_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', visibility TEXT NOT NULL DEFAULT 'personal' CHECK(visibility IN ('personal','shared')),
      dsl_json TEXT NOT NULL CHECK(json_valid(dsl_json)), presentation_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(presentation_json)),
      schema_version INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      row_version INTEGER NOT NULL DEFAULT 1, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,id)
    );
    CREATE INDEX IF NOT EXISTS idx_saved_reports_visible ON saved_reports(clinic_id,status,visibility,owner_membership_id,updated_at);
    CREATE TABLE IF NOT EXISTS report_jobs (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      owner_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT, saved_report_id TEXT,
      dsl_json TEXT NOT NULL CHECK(json_valid(dsl_json)), schema_version INTEGER NOT NULL, cost_json TEXT NOT NULL CHECK(json_valid(cost_json)),
      idempotency_key TEXT,
      status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed','cancelled')),
      progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100), result_json TEXT CHECK(result_json IS NULL OR json_valid(result_json)),
      error_code TEXT, lease_until DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, started_at DATETIME, completed_at DATETIME,
      expires_at DATETIME NOT NULL DEFAULT (datetime('now','+7 days')), UNIQUE(clinic_id,id)
    );
    CREATE INDEX IF NOT EXISTS idx_report_jobs_queue ON report_jobs(status,lease_until,created_at);
    CREATE TRIGGER IF NOT EXISTS trg_report_job_no_delete BEFORE DELETE ON report_jobs BEGIN SELECT RAISE(ABORT,'report jobs cannot be deleted'); END;
    CREATE TRIGGER IF NOT EXISTS trg_saved_report_owner_insert BEFORE INSERT ON saved_reports
    WHEN NOT EXISTS(SELECT 1 FROM memberships WHERE id=NEW.owner_membership_id AND clinic_id=NEW.clinic_id)
    BEGIN SELECT RAISE(ABORT,'report owner tenant mismatch'); END;
    CREATE TABLE IF NOT EXISTS report_schedules (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      saved_report_id TEXT NOT NULL, creator_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      name TEXT NOT NULL, export_format TEXT NOT NULL CHECK(export_format IN ('csv','xlsx','pdf')),
      cadence TEXT NOT NULL CHECK(cadence IN ('daily','weekly','monthly')), local_time TEXT NOT NULL,
      weekday INTEGER CHECK(weekday BETWEEN 1 AND 7), monthday INTEGER CHECK(monthday BETWEEN 1 AND 28), time_zone TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated','blocked')),
      next_run_at DATETIME, last_run_at DATETIME, blocked_reason TEXT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(clinic_id,id),
      FOREIGN KEY(clinic_id,saved_report_id) REFERENCES saved_reports(clinic_id,id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_report_schedules_due ON report_schedules(status,next_run_at);
    CREATE TABLE IF NOT EXISTS report_schedule_recipients (
      schedule_id TEXT NOT NULL REFERENCES report_schedules(id) ON DELETE CASCADE,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(schedule_id,membership_id)
    );
    CREATE TABLE IF NOT EXISTS report_schedule_deliveries (
      id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL REFERENCES report_schedules(id) ON DELETE RESTRICT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE, membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      scheduled_for DATETIME NOT NULL, report_job_id TEXT, status TEXT NOT NULL CHECK(status IN ('queued','delivered','denied','failed')),
      reason_code TEXT, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, completed_at DATETIME,
      UNIQUE(schedule_id,membership_id,scheduled_for)
    );
    CREATE INDEX IF NOT EXISTS idx_report_schedule_deliveries_recipient ON report_schedule_deliveries(clinic_id,membership_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS report_retention_policies (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      retention_days INTEGER NOT NULL DEFAULT 7 CHECK(retention_days IN (1,7,30)),
      updated_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE RESTRICT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS report_download_tokens (
      id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      report_job_id TEXT NOT NULL REFERENCES report_jobs(id) ON DELETE RESTRICT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      expires_at DATETIME NOT NULL, used_at DATETIME, revoked_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_report_download_tokens_job ON report_download_tokens(clinic_id,report_job_id,created_at DESC);
    CREATE TRIGGER IF NOT EXISTS trg_report_download_token_no_delete BEFORE DELETE ON report_download_tokens BEGIN SELECT RAISE(ABORT,'report download tokens cannot be deleted'); END;
    CREATE TRIGGER IF NOT EXISTS trg_report_schedule_recipient_tenant BEFORE INSERT ON report_schedule_recipients
    WHEN NOT EXISTS(SELECT 1 FROM report_schedules rs JOIN memberships m ON m.id=NEW.membership_id WHERE rs.id=NEW.schedule_id AND rs.clinic_id=NEW.clinic_id AND m.clinic_id=NEW.clinic_id)
    BEGIN SELECT RAISE(ABORT,'report schedule recipient tenant mismatch'); END;
  `);
  const jobColumns = new Set((await db.all("PRAGMA table_info(report_jobs)")).map((row) => row.name));
  if (!jobColumns.has("idempotency_key")) await db.exec("ALTER TABLE report_jobs ADD COLUMN idempotency_key TEXT");
  if (!jobColumns.has("export_format")) await db.exec("ALTER TABLE report_jobs ADD COLUMN export_format TEXT");
  if (!jobColumns.has("file_name")) await db.exec("ALTER TABLE report_jobs ADD COLUMN file_name TEXT");
  if (!jobColumns.has("media_type")) await db.exec("ALTER TABLE report_jobs ADD COLUMN media_type TEXT");
  if (!jobColumns.has("file_blob")) await db.exec("ALTER TABLE report_jobs ADD COLUMN file_blob BLOB");
  if (!jobColumns.has("file_size")) await db.exec("ALTER TABLE report_jobs ADD COLUMN file_size INTEGER");
  if (!jobColumns.has("file_sha256")) await db.exec("ALTER TABLE report_jobs ADD COLUMN file_sha256 TEXT");
  if (!jobColumns.has("schedule_id")) await db.exec("ALTER TABLE report_jobs ADD COLUMN schedule_id TEXT");
  if (!jobColumns.has("scheduled_for")) await db.exec("ALTER TABLE report_jobs ADD COLUMN scheduled_for DATETIME");
  if (!jobColumns.has("artifact_purged_at")) await db.exec("ALTER TABLE report_jobs ADD COLUMN artifact_purged_at DATETIME");
  if (!jobColumns.has("links_revoked_at")) await db.exec("ALTER TABLE report_jobs ADD COLUMN links_revoked_at DATETIME");
  await db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_report_jobs_idempotency ON report_jobs(clinic_id,owner_membership_id,idempotency_key) WHERE idempotency_key IS NOT NULL");
  await db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_report_jobs_schedule_occurrence ON report_jobs(schedule_id,owner_membership_id,scheduled_for) WHERE schedule_id IS NOT NULL");
}

export function createReportBuilderService(db) {
  let timer = null;
  const adapterColumnsCache = new Map();
  const audit = async (actor, action, entityId, payload = {}) => {
    const runResult = await db.run(
      "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
      [actor.clinicId, actor.accountId, actor.membershipId, action, "report", String(entityId), JSON.stringify(payload)],
    );
    if (action && (action.startsWith("report.export.") || action.startsWith("report.download_link."))) {
      await recordSecurityEvent(db, {
        clinicId: actor.clinicId,
        accountId: actor.accountId,
        membershipId: actor.membershipId,
        category: "export",
        type: action,
        severity: "info",
        status: "success",
        details: { entityId, ...payload },
      }).catch((err) => console.warn("[WARNING] Failed to record report export security event:", err.message));
    }
    return runResult;
  };
  const schemaVersion = async (clinicId) => Number((await db.get("SELECT current_version FROM metadata_schema_versions WHERE clinic_id=?", [clinicId]))?.current_version || 1);
  const adapterColumns = async (code) => {
    const adapter = SYSTEM_ADAPTERS[code]; if (!adapter) return new Set();
    if (!adapterColumnsCache.has(code)) adapterColumnsCache.set(code, new Set((await db.all(`PRAGMA table_info(${adapter.table})`)).map((item) => item.name)));
    return adapterColumnsCache.get(code);
  };
  const roleId = async (actor) => (await db.get(`SELECT mra.role_id id FROM membership_role_assignments mra JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.clinic_id=? AND cr.status='active' WHERE mra.membership_id=? ORDER BY cr.is_system DESC,cr.id LIMIT 1`, [actor.clinicId, actor.membershipId]))?.id || null;
  async function resolveActor(clinicId, membershipId) {
    const member = await db.get("SELECT m.*,COALESCE(cr.code,m.role) role_code,a.id account_id,a.name account_name,a.email account_email FROM memberships m JOIN accounts a ON a.id=m.account_id LEFT JOIN membership_role_assignments mra ON mra.membership_id=m.id LEFT JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.status='active' WHERE m.id=? AND m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0 LIMIT 1", [membershipId, clinicId]);
    if (!member) problem(403, "actor_inactive", "Сотрудник больше не активен");
    const permissionRows = await db.all("SELECT DISTINCT rp.permission FROM membership_role_assignments mra JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.status='active' JOIN role_permissions rp ON rp.role_id=mra.role_id WHERE mra.membership_id=?", [member.id]);
    const actor = { clinicId: member.clinic_id, membershipId: member.id, accountId: member.account_id, role: member.role, roleCode: member.role_code, permissions: permissionRows.map((item) => item.permission), name: member.account_name, email: member.account_email };
    if (actor.role === "clinic_owner" || actor.roleCode === "owner") actor.permissions.push("reports.view", "reports.manage");
    return actor;
  }

  async function objectAccess(object, actor) {
    if (actor.role === "clinic_owner" || actor.roleCode === "owner") return true;
    const permission = OBJECT_PERMISSIONS[object.code];
    if (object.definition_type === "system") return !permission || actor.permissions.includes(permission);
    const rid = await roleId(actor); if (!rid) return false;
    const grant = await db.get("SELECT can_view FROM custom_object_role_permissions WHERE clinic_id=? AND object_definition_id=? AND role_id=?", [actor.clinicId, object.id, rid]);
    if (grant) return Boolean(grant.can_view);
    const defaults = await db.get("SELECT can_view FROM role_object_defaults WHERE clinic_id=? AND role_id=?", [actor.clinicId, rid]);
    return Boolean(defaults?.can_view);
  }

  async function visibleFields(object, actor) {
    let rows = await db.all(`SELECT id,code,label,data_type dataType,value_source valueSource,is_sensitive isSensitive,validation_json FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY label,code LIMIT 500`, [actor.clinicId, object.id]);
    if (object.definition_type === "system") {
      const adapter = SYSTEM_ADAPTERS[object.code];
      if (adapter) {
        const columns = await adapterColumns(object.code);
        rows = rows.filter((field) => adapter.fields[field.code] && columns.has(adapter.fields[field.code]));
      } else rows = [];
    }
    if (actor.role === "clinic_owner" || actor.roleCode === "owner") return rows.map(withFieldOptions);
    const rid = await roleId(actor); if (!rid) return [];
    const grants = await db.all("SELECT field_definition_id,can_view FROM custom_field_role_permissions WHERE clinic_id=? AND role_id=?", [actor.clinicId, rid]);
    const byId = new Map(grants.map((item) => [item.field_definition_id, Boolean(item.can_view)]));
    if (object.definition_type === "custom") rows = rows.filter((field) => byId.get(field.id) === true);
    else rows = rows.filter((field) => byId.get(field.id) !== false);
    return rows.filter((field) => !field.isSensitive || actor.permissions.includes("sensitive_fields.view")).map(withFieldOptions);
  }

  function withFieldOptions(field) {
    const result = { ...field };
    const validation = json(result.validation_json, {});
    delete result.validation_json;
    if (result.dataType === "select") {
      let options = [];
      if (result.valueSource === "system") options = Object.entries(SYSTEM_SELECT_LABELS[result.code] || {}).map(([code, label]) => ({ code, label }));
      else options = Array.isArray(validation.options) ? validation.options : [];
      result.options = options;
    }
    return result;
  }

  async function catalog(actor) {
    const objects = await db.all("SELECT * FROM object_definitions WHERE clinic_id=? AND status='active' ORDER BY plural_label,code LIMIT 500", [actor.clinicId]);
    const items = [];
    for (const object of objects) {
      if (!(await objectAccess(object, actor))) continue;
      const fields = await visibleFields(object, actor); if (!fields.length) continue;
      const relations = [];
      for (const relation of await db.all(`SELECT r.id,r.code,r.source_label label,r.cardinality,o.id targetId,o.code targetObjectCode,o.singular_label targetLabel,o.definition_type targetType FROM relation_definitions r JOIN object_definitions o ON o.clinic_id=r.clinic_id AND o.id=r.target_object_definition_id WHERE r.clinic_id=? AND r.source_object_definition_id=? AND r.status='active' AND o.status='active' ORDER BY r.source_label`, [actor.clinicId, object.id])) {
        if (relation.cardinality !== "many_to_one" || !(await objectAccess({ id: relation.targetId, code: relation.targetObjectCode, definition_type: relation.targetType }, actor))) continue;
        const target = { id: relation.targetId, code: relation.targetObjectCode, definition_type: relation.targetType };
        const targetFields = await visibleFields(target, actor);
        if (targetFields.length) relations.push({ code: relation.code, label: relation.label, targetObjectCode: relation.targetObjectCode, targetLabel: relation.targetLabel, fields: targetFields });
      }
      items.push({ code: object.code, label: object.singular_label, pluralLabel: object.plural_label, definitionType: object.definition_type, fields, relations });
    }
    const clinic = await db.get("SELECT timezone, subdomain FROM clinics WHERE id=?", [actor.clinicId]);
    const branchCols = new Set((await db.all("PRAGMA table_info(clinic_branches)")).map((item) => item.name));
    const hasStatus = branchCols.has("status");
    const branches = await db.all(`SELECT id, name FROM clinic_branches WHERE subdomain=? ${hasStatus ? "AND (status IS NULL OR status='active')" : ""} ORDER BY id`, [clinic?.subdomain || ""]);
    const doctors = await db.all("SELECT m.id, a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0 AND m.role IN ('doctor','owner','clinic_owner','registrar','assistant','manager') ORDER BY a.name", [actor.clinicId]);
    return {
      version: await schemaVersion(actor.clinicId),
      objects: items,
      branches: branches.map((b) => ({ id: b.id, name: b.name })),
      doctors: doctors.map((d) => ({ id: d.id, name: d.name })),
      timeZone: clinic?.timezone || "Europe/Moscow",
      limits: { dimensions: 8, measures: 8, filters: 20, relationHops: 1, synchronousSourceRows: 1000, resultRows: 200, listSourceRows: LIST_SOURCE_ROWS, listResultRows: LIST_RESULT_ROWS }
    };
  }

  function normalizeRef(raw, name) {
    if (!raw || typeof raw !== "object") problem(400, "invalid_dsl", `${name}: выберите поле`);
    const field = text(raw.field, 63), relation = raw.relation ? text(raw.relation, 63) : null;
    if (!/^[a-z][a-z0-9_]{1,62}$/.test(field) || (relation && !/^[a-z][a-z0-9_]{1,62}$/.test(relation))) problem(400, "invalid_dsl", `${name}: некорректный code`);
    return { field, relation };
  }
  function normalizeFilter(raw, counter = { value: 0 }) {
    if (!raw) return null; counter.value += 1; if (counter.value > 20) problem(413, "query_too_complex", "В отчёте может быть не более 20 условий");
    if (["and", "or"].includes(raw.op) && Array.isArray(raw.children)) return { op: raw.op, children: raw.children.map((item) => normalizeFilter(item, counter)).filter(Boolean) };
    const ref = normalizeRef(raw, "Условие"), operator = text(raw.operator, 30);
    if (!FILTER_OPERATORS.has(operator)) problem(400, "invalid_operator", "Оператор фильтра недоступен");
    return { ...ref, operator, value: raw.value };
  }
  function normalizeDsl(raw) {
    if (!raw || Number(raw.version) !== 1) problem(400, "invalid_dsl_version", "Поддерживается DSL версии 1");
    const mode = raw.mode === "list" ? "list" : "aggregate";
    const rootObject = text(raw.rootObject, 63); if (!/^[a-z][a-z0-9_]{1,62}$/.test(rootObject)) problem(400, "invalid_root", "Выберите объект отчёта");
    const dimensions = (Array.isArray(raw.dimensions) ? raw.dimensions : []).slice(0, mode === "list" ? LIST_MAX_COLUMNS + 1 : 9).map((item, index) => ({ ...normalizeRef(item, `Измерение ${index + 1}`), alias: text(item.alias, 63) || `dimension_${index + 1}` }));
    const measures = (Array.isArray(raw.measures) ? raw.measures : []).slice(0, 9).map((item, index) => { const aggregate = text(item.aggregate, 30); if (!AGGREGATES.has(aggregate)) problem(400, "invalid_aggregate", "Агрегат недоступен"); return { ...(aggregate === "count" && !item.field ? { field: null, relation: null } : normalizeRef(item, `Метрика ${index + 1}`)), aggregate, alias: text(item.alias, 63) || `measure_${index + 1}` }; });
    if (mode === "list") {
      if (dimensions.length > LIST_MAX_COLUMNS) problem(413, "query_too_complex", "В списке можно вывести не более 50 полей");
      if (measures.length) problem(400, "list_measures_forbidden", "В списке записей показатели не нужны");
      if (raw.comparison) problem(400, "list_period_forbidden", "Сравнение периодов доступно только в сводных итогах");
    } else if (dimensions.length > 8 || measures.length > 8 || !measures.length) problem(413, "query_too_complex", "Нужно 1–8 метрик и не более 8 измерений");
    const sorts = (Array.isArray(raw.sorts) ? raw.sorts : []).slice(0, 4).map((item) => ({ key: text(item.key, 63), direction: item.direction === "asc" ? "asc" : "desc" }));
    let comparison = null;
    if (raw.comparison) { const ref = normalizeRef(raw.comparison, "Сравнение периода"); const dates = ["start", "end", "compareStart", "compareEnd"].map((key) => text(raw.comparison[key], 40)); if (dates.some((item) => !/^\d{4}-\d{2}-\d{2}/.test(item))) problem(400, "invalid_period", "Укажите оба сравниваемых периода"); comparison = { ...ref, start: dates[0], end: dates[1], compareStart: dates[2], compareEnd: dates[3] }; }
    return { version: 1, mode, rootObject, dimensions, measures, filter: normalizeFilter(raw.filter), sorts, comparison };
  }

  function listColumnsOf(validated) {
    const dsl = validated.dsl;
    if (dsl.mode !== "list") return [];
    if (dsl.dimensions.length) return dsl.dimensions;
    return validated.root.fields.filter((field) => !LIST_HIDDEN_FIELD_CODES.has(field.code)).map((field) => ({ field: field.code, relation: null, alias: field.code }));
  }

  async function validate(raw, actor) {
    const dsl = normalizeDsl(raw), available = await catalog(actor), root = available.objects.find((item) => item.code === dsl.rootObject);
    if (!root) problem(403, "object_forbidden", "Объект недоступен для отчёта");
    const refs = [...dsl.dimensions, ...dsl.measures.filter((item) => item.field), ...(dsl.comparison ? [dsl.comparison] : [])];
    const walk = (filter) => { if (!filter) return; if (filter.children) filter.children.forEach(walk); else refs.push(filter); }; walk(dsl.filter);
    const resolved = new Map();
    for (const ref of refs) {
      const source = ref.relation ? root.relations.find((item) => item.code === ref.relation) : root;
      const field = source?.fields.find((item) => item.code === ref.field);
      if (!source || !field) problem(403, "field_forbidden", "Одно из полей недоступно для отчёта");
      resolved.set(keyOf(ref), { ...field, relation: ref.relation || null });
    }
    for (const measure of dsl.measures) if (measure.field && !["count", "count_distinct", "min", "max"].includes(measure.aggregate) && !NUMERIC_TYPES.has(resolved.get(keyOf(measure))?.dataType)) problem(400, "aggregate_type_mismatch", "Для sum/avg нужно числовое поле");
    if (dsl.comparison && !["date", "datetime"].includes(resolved.get(keyOf(dsl.comparison))?.dataType)) problem(400, "period_type_mismatch", "Сравнение периода требует дату");
    return { dsl, root, resolved, schemaVersion: available.version };
  }

  async function sourceCount(validated, actor) {
    const { root } = validated;
    if (root.definitionType === "custom") return Number((await db.get("SELECT COUNT(*) count FROM custom_object_records WHERE clinic_id=? AND object_definition_id=? AND status='active'", [actor.clinicId, (await db.get("SELECT id FROM object_definitions WHERE clinic_id=? AND code=?", [actor.clinicId, root.code])).id]))?.count || 0);
    const adapter = SYSTEM_ADAPTERS[root.code];
    const row = adapter.tenant === "clinic_id" ? await db.get(`SELECT COUNT(*) count FROM ${adapter.table} WHERE clinic_id=?`, [actor.clinicId]) : await db.get(`SELECT COUNT(*) count FROM ${adapter.table} WHERE subdomain=(SELECT subdomain FROM clinics WHERE id=?)`, [actor.clinicId]);
    return Number(row?.count || 0);
  }

  function decodeValue(row, type) { if (!row) return null; if (row.value_text !== null) return row.value_text; if (row.value_number !== null) return Number(row.value_number); if (row.value_boolean !== null) return Boolean(row.value_boolean); if (row.value_date !== null) return row.value_date; if (row.value_datetime !== null) return row.value_datetime; if (row.value_json !== null) return json(row.value_json, null); return type === "number" ? 0 : null; }
  async function loadRelationTitles(target, ids, actor) {
    const filtered = [...new Set(ids.map(String))];
    if (!filtered.length) return new Map();
    const placeholders = filtered.map(() => "?").join(",");
    const rows = target === "client" ? await db.all(`SELECT id,full_name name FROM clients WHERE clinic_id=? AND id IN (${placeholders})`, [actor.clinicId, ...filtered])
      : target === "pet" ? await db.all(`SELECT id,alias name FROM pets WHERE clinic_id=? AND id IN (${placeholders})`, [actor.clinicId, ...filtered])
      : target === "branch" ? await db.all(`SELECT id,name name FROM clinic_branches WHERE subdomain=(SELECT subdomain FROM clinics WHERE id=?) AND id IN (${placeholders})`, [actor.clinicId, ...filtered])
      : target === "doctor" ? await db.all(`SELECT m.id,a.name name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.id IN (${placeholders})`, [actor.clinicId, ...filtered])
      : target === "account" ? await db.all(`SELECT id,name name FROM accounts WHERE id IN (${placeholders})`, [...filtered])
      : [];
    return new Map(rows.map((row) => [String(row.id), row.name]));
  }
  async function loadObjectRows(objectCode, fieldCodes, actor, ids = null) {
    const object = await db.get("SELECT id,definition_type FROM object_definitions WHERE clinic_id=? AND code=? AND status='active'", [actor.clinicId, objectCode]); if (!object) return [];
    if (object.definition_type === "custom") {
      const records = ids?.length ? await db.all(`SELECT id,status,created_at,updated_at FROM custom_object_records WHERE clinic_id=? AND object_definition_id=? AND id IN (${ids.map(() => "?").join(",")}) LIMIT 10001`, [actor.clinicId, object.id, ...ids]) : await db.all("SELECT id,status,created_at,updated_at FROM custom_object_records WHERE clinic_id=? AND object_definition_id=? AND status='active' LIMIT 10001", [actor.clinicId, object.id]);
      if (!records.length) return [];
      const fields = await db.all(`SELECT id,code,data_type dataType FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code IN (${fieldCodes.map(() => "?").join(",")})`, [actor.clinicId, object.id, ...fieldCodes]);
      const values = fields.length ? await db.all(`SELECT * FROM custom_object_record_values WHERE clinic_id=? AND record_id IN (${records.map(() => "?").join(",")}) AND field_definition_id IN (${fields.map(() => "?").join(",")})`, [actor.clinicId, ...records.map((item) => item.id), ...fields.map((item) => item.id)]) : [];
      const byKey = new Map(values.map((item) => [`${item.record_id}:${item.field_definition_id}`, item]));
      return records.map((record) => ({ ...record, ...Object.fromEntries(fields.map((field) => [field.code, decodeValue(byKey.get(`${record.id}:${field.id}`), field.dataType)])) }));
    }
    const adapter = SYSTEM_ADAPTERS[objectCode]; if (!adapter) return [];
    const selected = [...new Set(["id", ...fieldCodes])].filter((code) => adapter.fields[code]);
    const columns = selected.map((code) => `${adapter.fields[code]} AS "${code}"`).join(",");
    const params = [actor.clinicId]; let where = adapter.tenant === "clinic_id" ? "clinic_id=?" : "subdomain=(SELECT subdomain FROM clinics WHERE id=?)";
    if (ids?.length) { where += ` AND id IN (${ids.map(() => "?").join(",")})`; params.push(...ids); }
    const rows = await db.all(`SELECT ${columns} FROM ${adapter.table} WHERE ${where} LIMIT 10001`, params);
    return rows.map((row) => { for (const [code, transform] of Object.entries(adapter.transforms || {})) if (code in row) row[code] = transform(row[code]); return row; });
  }

  async function hydrate(validated, actor) {
    const refs = [...validated.dsl.dimensions, ...validated.dsl.measures.filter((item) => item.field), ...(validated.dsl.comparison ? [validated.dsl.comparison] : [])]; const walk = (filter) => { if (!filter) return; if (filter.children) filter.children.forEach(walk); else refs.push(filter); }; walk(validated.dsl.filter);
    const listColumns = listColumnsOf(validated);
    const direct = [...new Set([...refs.filter((ref) => !ref.relation).map((ref) => ref.field), ...listColumns.filter((ref) => !ref.relation).map((ref) => ref.field)])];
    const rows = await loadObjectRows(validated.root.code, direct, actor); if (!rows.length) return rows;
    for (const [fieldCode, target] of Object.entries(RELATION_DISPLAY)) {
      if (!(fieldCode in rows[0])) continue;
      const ids = rows.map((row) => row[fieldCode]).filter((value) => value !== null && value !== undefined && value !== "");
      const titles = await loadRelationTitles(target, ids, actor);
      for (const row of rows) row[`@display_${fieldCode}`] = titles.get(String(row[fieldCode])) ?? row[fieldCode] ?? null;
    }
    for (const relationCode of [...new Set(refs.filter((ref) => ref.relation).map((ref) => ref.relation))]) {
      const relation = validated.root.relations.find((item) => item.code === relationCode); const relationRow = await db.get("SELECT id FROM relation_definitions WHERE clinic_id=? AND code=? AND status='active'", [actor.clinicId, relationCode]);
      const links = relationRow ? await db.all(`SELECT source_record_id sourceId,target_record_id targetId FROM relation_values WHERE clinic_id=? AND relation_definition_id=? AND status='active' AND source_record_id IN (${rows.map(() => "?").join(",")})`, [actor.clinicId, relationRow.id, ...rows.map((item) => String(item.id))]) : [];
      const targetIds = [...new Set(links.map((item) => item.targetId))], fields = [...new Set(refs.filter((ref) => ref.relation === relationCode).map((ref) => ref.field))];
      const targets = await loadObjectRows(relation.targetObjectCode, fields, actor, targetIds); const byId = new Map(targets.map((item) => [String(item.id), item])), linkBySource = new Map(links.map((item) => [String(item.sourceId), String(item.targetId)]));
      for (const row of rows) row[`@${relationCode}`] = byId.get(linkBySource.get(String(row.id))) || null;
    }
    return rows;
  }
  const valueOf = (row, ref) => ref.relation ? row[`@${ref.relation}`]?.[ref.field] ?? null : row[ref.field] ?? null;
  function displayValueOf(validated, row, ref) {
    if (!ref.relation) {
      if (row[`@display_${ref.field}`] !== undefined) return row[`@display_${ref.field}`];
      const field = validated.resolved.get(keyOf(ref)) || validated.root.fields.find((item) => item.code === ref.field);
      if (field?.dataType === "select") return selectLabel(field, valueOf(row, ref));
      return valueOf(row, ref);
    }
    const relation = validated.root.relations.find((item) => item.code === ref.relation);
    const targetField = relation?.fields.find((item) => item.code === ref.field);
    if (targetField?.dataType === "select") return selectLabel(targetField, valueOf(row, ref));
    return valueOf(row, ref);
  }
  function matches(row, filter) { if (!filter) return true; if (filter.children) return filter.op === "and" ? filter.children.every((item) => matches(row, item)) : filter.children.some((item) => matches(row, item)); const value = valueOf(row, filter), expected = filter.value; switch (filter.operator) { case "eq": return String(value ?? "") === String(expected ?? ""); case "neq": return String(value ?? "") !== String(expected ?? ""); case "contains": return String(value ?? "").toLocaleLowerCase("ru").includes(String(expected ?? "").toLocaleLowerCase("ru")); case "gt": return value > expected; case "gte": return value >= expected; case "lt": return value < expected; case "lte": return value <= expected; case "in": return Array.isArray(expected) && expected.map(String).includes(String(value)); case "is_empty": return value === null || value === ""; case "is_not_empty": return value !== null && value !== ""; default: return false; } }
  function aggregate(values, type) { const present = values.filter((value) => value !== null && value !== undefined && value !== ""); if (type === "count") return values.length; if (type === "count_distinct") return new Set(present.map((value) => JSON.stringify(value))).size; if (!present.length) return null; if (type === "sum") return present.reduce((sum, value) => sum + Number(value || 0), 0); if (type === "avg") return present.reduce((sum, value) => sum + Number(value || 0), 0) / present.length; if (type === "min") return present.reduce((a, b) => a < b ? a : b); return present.reduce((a, b) => a > b ? a : b); }
  function buildResult(rows, dsl, validated) { const filtered = rows.filter((row) => matches(row, dsl.filter)); const groups = new Map(); for (const row of filtered) { const dimensions = Object.fromEntries(dsl.dimensions.map((ref) => [ref.alias, displayValueOf(validated, row, ref)])); const key = JSON.stringify(dimensions); if (!groups.has(key)) groups.set(key, { dimensions, rows: [] }); groups.get(key).rows.push(row); } if (!dsl.dimensions.length && !groups.size) groups.set("{}", { dimensions: {}, rows: [] }); let output = [...groups.values()].map((group) => ({ ...group.dimensions, ...Object.fromEntries(dsl.measures.map((measure) => [measure.alias, aggregate(measure.field ? group.rows.map((row) => valueOf(row, measure)) : group.rows.map(() => 1), measure.aggregate)])) })); for (const sort of [...dsl.sorts].reverse()) output.sort((a, b) => (a[sort.key] > b[sort.key] ? 1 : a[sort.key] < b[sort.key] ? -1 : 0) * (sort.direction === "asc" ? 1 : -1)); return { rows: output.slice(0, 200), sourceRows: filtered.length, truncated: output.length > 200 }; }
  function buildListResult(rows, dsl, validated) { const filtered = rows.filter((row) => matches(row, dsl.filter)); const columns = listColumnsOf(validated); let output = filtered.map((row) => Object.fromEntries(columns.map((ref) => [ref.alias, displayValueOf(validated, row, ref)]))); for (const sort of [...dsl.sorts].reverse()) output.sort((a, b) => (a[sort.key] > b[sort.key] ? 1 : a[sort.key] < b[sort.key] ? -1 : 0) * (sort.direction === "asc" ? 1 : -1)); output = output.slice(0, LIST_RESULT_ROWS); return { rows: output, sourceRows: filtered.length, truncated: filtered.length > LIST_RESULT_ROWS }; }
  function resultColumns(validated) {
    const { dsl } = validated;
    const fieldInfo = (ref) => { const resolvedField = validated.resolved.get(keyOf(ref)); if (resolvedField) return resolvedField; if (!ref.relation) return validated.root.fields.find((field) => field.code === ref.field); const relation = validated.root.relations.find((item) => item.code === ref.relation); return relation?.fields.find((field) => field.code === ref.field); };
    const labelOf = (ref) => { const field = fieldInfo(ref); if (field?.label) return field.label; if (!ref.relation) return ref.alias; const relation = validated.root.relations.find((item) => item.code === ref.relation); return `${relation?.label || ref.relation} → ${ref.alias}`; };
    if (dsl.mode === "list") return listColumnsOf(validated).map((ref) => ({ key: ref.alias, label: labelOf(ref), dataType: fieldInfo(ref)?.dataType || null }));
    return [...dsl.dimensions.map((ref) => ({ key: ref.alias, label: labelOf(ref), dataType: fieldInfo(ref)?.dataType || null })), ...dsl.measures.map((measure) => ({ key: measure.alias, label: measure.field ? `${AGGREGATE_LABELS[measure.aggregate] || measure.aggregate}: ${labelOf(measure)}` : "Количество", dataType: measure.field ? fieldInfo(measure)?.dataType || "number" : "count" }))];
  }
  async function executeValidated(validated, actor) { const rows = await hydrate(validated, actor); const currentDsl = validated.dsl.comparison ? { ...validated.dsl, filter: { op: "and", children: [validated.dsl.filter, { ...validated.dsl.comparison, operator: "gte", value: validated.dsl.comparison.start }, { ...validated.dsl.comparison, operator: "lt", value: validated.dsl.comparison.end }].filter(Boolean) }, comparison: null } : validated.dsl; const result = validated.dsl.mode === "list" ? buildListResult(rows, currentDsl, validated) : buildResult(rows, currentDsl, validated); if (validated.dsl.comparison) { const comparisonDsl = { ...validated.dsl, filter: { op: "and", children: [validated.dsl.filter, { ...validated.dsl.comparison, operator: "gte", value: validated.dsl.comparison.compareStart }, { ...validated.dsl.comparison, operator: "lt", value: validated.dsl.comparison.compareEnd }].filter(Boolean) }, comparison: null }; result.comparison = buildResult(rows, comparisonDsl, validated); } return { ...result, columns: resultColumns(validated), schemaVersion: validated.schemaVersion, generatedAt: new Date().toISOString() }; }
  async function cost(validated, actor) { const estimatedRows = await sourceCount(validated, actor); if (validated.dsl.mode === "list") { if (estimatedRows > LIST_SOURCE_ROWS) problem(413, "list_too_many_rows", "Слишком много записей для списка. Добавьте условие, чтобы сузить выборку"); return { estimatedRows, fieldReferences: validated.resolved.size, relationHops: 0, score: estimatedRows, execution: estimatedRows > 1000 ? "background" : "synchronous" }; } const fieldReferences = validated.resolved.size, relationHops = [...validated.resolved.values()].filter((item) => item.relation).length ? 1 : 0, score = estimatedRows * Math.max(1, fieldReferences) * (relationHops ? 3 : 1); if (estimatedRows > 50000 || score > 500000) problem(413, "query_cost_limit", "Отчёт превышает допустимую стоимость. Сузьте источник фильтрами или периодом"); return { estimatedRows, fieldReferences, relationHops, score, execution: estimatedRows > 1000 || score > 6000 ? "background" : "synchronous" }; }

  async function savedForSchedule(savedReportId, actor) {
    const saved = await db.get("SELECT * FROM saved_reports WHERE clinic_id=? AND id=? AND status='active' AND (owner_membership_id=? OR visibility='shared')", [actor.clinicId, savedReportId, actor.membershipId]);
    if (!saved) problem(404, "report_not_found", "Сохранённый отчёт не найден");
    await validate(json(saved.dsl_json, {}), actor); return saved;
  }
  function normalizeSchedule(body, timeZone) {
    const name = text(body?.name, 120), exportFormat = text(body?.format, 10).toLowerCase(), cadence = text(body?.cadence, 20).toLowerCase(), localTime = text(body?.localTime, 5);
    if (!name) problem(400, "schedule_name_required", "Укажите название расписания");
    if (!["csv", "xlsx", "pdf"].includes(exportFormat)) problem(400, "invalid_export_format", "Выберите CSV, XLSX или PDF");
    if (!["daily", "weekly", "monthly"].includes(cadence)) problem(400, "invalid_cadence", "Выберите периодичность");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(localTime)) problem(400, "invalid_local_time", "Укажите время от 00:00 до 23:59");
    try { new Intl.DateTimeFormat("ru-RU", { timeZone }).format(); } catch { problem(400, "invalid_timezone", "Часовой пояс клиники некорректен"); }
    const weekday = cadence === "weekly" ? Number(body?.weekday) : null, monthday = cadence === "monthly" ? Number(body?.monthday) : null;
    if (cadence === "weekly" && (!Number.isInteger(weekday) || weekday < 1 || weekday > 7)) problem(400, "invalid_weekday", "Выберите день недели");
    if (cadence === "monthly" && (!Number.isInteger(monthday) || monthday < 1 || monthday > 28)) problem(400, "invalid_monthday", "Выберите день месяца от 1 до 28");
    const recipientIds = [...new Set((Array.isArray(body?.recipientMembershipIds) ? body.recipientMembershipIds : []).map(Number).filter(Number.isInteger))];
    if (!recipientIds.length || recipientIds.length > 20) problem(400, "invalid_recipients", "Выберите от 1 до 20 получателей");
    return { name, exportFormat, cadence, localTime, weekday, monthday, timeZone, recipientIds };
  }
  async function eligibleRecipients(saved, actor) {
    const members = await db.all("SELECT m.id FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role!='client' AND m.is_banned=0 AND a.is_banned=0 ORDER BY a.name,m.id LIMIT 200", [actor.clinicId]);
    const items = [];
    for (const member of members) { try { const recipient = await resolveActor(actor.clinicId, member.id); if (!recipient.permissions.includes("reports.view")) continue; await validate(json(saved.dsl_json, {}), recipient); items.push({ id: recipient.membershipId, name: recipient.name || "Сотрудник", role: recipient.roleCode || recipient.role }); } catch (error) { if (![403, 404].includes(error.status)) throw error; } }
    return items;
  }
  async function scheduleDto(row) {
    const recipients = await db.all("SELECT rsr.membership_id id,a.name FROM report_schedule_recipients rsr JOIN memberships m ON m.id=rsr.membership_id AND m.clinic_id=rsr.clinic_id JOIN accounts a ON a.id=m.account_id WHERE rsr.schedule_id=? ORDER BY a.name,m.id", [row.id]);
    return { id: row.id, savedReportId: row.saved_report_id, reportName: row.report_name, name: row.name, format: row.export_format, cadence: row.cadence, localTime: row.local_time, weekday: row.weekday, monthday: row.monthday, timeZone: row.time_zone, status: row.status, blockedReason: row.blocked_reason, nextRunAt: row.next_run_at, lastRunAt: row.last_run_at, recipients };
  }
  async function retentionDays(clinicId) { return Number((await db.get("SELECT retention_days days FROM report_retention_policies WHERE clinic_id=?", [clinicId]))?.days || 7); }
  async function artifactExpiry(clinicId) { return new Date(Date.now() + (await retentionDays(clinicId)) * 86400000).toISOString(); }
  const databaseDate = (value) => new Date(String(value || "").includes("T") ? value : `${String(value || "").replace(" ", "T")}Z`);
  async function downloadable(row, actor) {
    if (!row) problem(404, "job_not_found", "Экспорт не найден");
    if (!actor.permissions.includes("reports.view")) problem(403, "reports_forbidden", "Доступ к отчётам отозван");
    await validate(json(row.dsl_json, {}), actor);
    if (row.status !== "completed") problem(409, "export_not_ready", "Файл ещё не готов");
    if (databaseDate(row.expires_at) <= new Date() || row.artifact_purged_at) problem(410, "export_expired", "Срок хранения файла истёк. Сформируйте новую выгрузку");
    if (!row.file_blob) problem(409, "export_not_ready", "Файл недоступен");
    return row;
  }
  async function purgeExpiredArtifact() {
    const row = await db.get("SELECT * FROM report_jobs WHERE export_format IS NOT NULL AND file_blob IS NOT NULL AND datetime(expires_at)<=CURRENT_TIMESTAMP ORDER BY datetime(expires_at),id LIMIT 1"); if (!row) return false;
    const purged = await db.run("UPDATE report_jobs SET file_blob=NULL,artifact_purged_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND file_blob IS NOT NULL AND datetime(expires_at)<=CURRENT_TIMESTAMP", [row.id, row.clinic_id]); if (!purged.changes) return true;
    await db.run("UPDATE report_download_tokens SET revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP) WHERE clinic_id=? AND report_job_id=? AND used_at IS NULL", [row.clinic_id, row.id]);
    try { await audit(await resolveActor(row.clinic_id, row.owner_membership_id), "report.export.expire", row.id, { expiresAt: row.expires_at, sizeBytes: row.file_size, sha256: row.file_sha256 }); }
    catch { const owner = await db.get("SELECT account_id FROM memberships WHERE clinic_id=? AND id=?", [row.clinic_id, row.owner_membership_id]); if (owner) await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [row.clinic_id, owner.account_id, row.owner_membership_id, "report.export.expire", "report", row.id, JSON.stringify({ expiresAt: row.expires_at, sizeBytes: row.file_size, sha256: row.file_sha256 })]); }
    return true;
  }

    async function loadClinicBranding(clinicId) {
    try {
      const row = await db.get("SELECT c.name,c.city,c.address,ps.legal_name legalName,ps.legal_address legalAddress,ps.phone,ps.email,ps.website,ps.accent_color accentColor,ps.logo_data_url logoDataUrl FROM clinics c LEFT JOIN clinic_print_settings ps ON ps.clinic_id=c.id WHERE c.id=?", [clinicId]);
      if (!row) return null;
      return { clinicName: row.name, legalName: row.legalName || row.name || "", legalAddress: row.legalAddress || [row.city, row.address].filter(Boolean).join(", "), phone: row.phone, email: row.email, website: row.website, accentColor: row.accentColor, logoDataUrl: row.logoDataUrl };
    } catch { return null; }
  }
  async function runJob(row) { const actor = await resolveActor(row.clinic_id, row.owner_membership_id); if (!actor.permissions.includes("reports.view")) problem(403, "reports_forbidden", "Доступ к отчётам отозван"); const validated = await validate(json(row.dsl_json, {}), actor); const clinic = await db.get("SELECT timezone FROM clinics WHERE id=?", [row.clinic_id]); return { actor, validated, result: await executeValidated(validated, actor), timeZone: clinic?.timezone || "Europe/Moscow", branding: await loadClinicBranding(row.clinic_id) }; }
  async function enqueueDueSchedule() {
    const moved = await db.get("SELECT rs.* FROM report_schedules rs JOIN clinics c ON c.id=rs.clinic_id WHERE rs.status='active' AND rs.time_zone!=COALESCE(c.timezone,'Europe/Moscow') ORDER BY rs.updated_at LIMIT 1");
    if (moved) { const clinic = await db.get("SELECT timezone FROM clinics WHERE id=?", [moved.clinic_id]), timeZone = clinic?.timezone || "Europe/Moscow", nextRunAt = nextScheduleAt({ ...moved, time_zone: timeZone }, new Date()); await db.run("UPDATE report_schedules SET time_zone=?,next_run_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='active'", [timeZone, nextRunAt, moved.id, moved.clinic_id]); try { const creator = await resolveActor(moved.clinic_id, moved.creator_membership_id); await audit(creator, "report.schedule.timezone_reschedule", moved.id, { from: moved.time_zone, to: timeZone, nextRunAt }); } catch { /* Clinic preference audit remains the source when the creator is inactive. */ } return true; }
    const row = await db.get(`SELECT rs.*,sr.name report_name,sr.dsl_json,sr.schema_version FROM report_schedules rs JOIN saved_reports sr ON sr.clinic_id=rs.clinic_id AND sr.id=rs.saved_report_id AND sr.status='active' WHERE rs.status='active' AND datetime(rs.next_run_at)<=CURRENT_TIMESTAMP ORDER BY datetime(rs.next_run_at),rs.created_at LIMIT 1`);
    if (!row) return false;
    const clinic = await db.get("SELECT timezone FROM clinics WHERE id=?", [row.clinic_id]), currentTimeZone = clinic?.timezone || "Europe/Moscow";
    if (currentTimeZone !== row.time_zone) { const nextRunAt = nextScheduleAt({ ...row, time_zone: currentTimeZone }, new Date()); await db.run("UPDATE report_schedules SET time_zone=?,next_run_at=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?", [currentTimeZone, nextRunAt, row.id, row.clinic_id]); return true; }
    let creator;
    try { creator = await resolveActor(row.clinic_id, row.creator_membership_id); if (!creator.permissions.includes("reports.manage")) problem(403, "schedule_manage_revoked", "Право управления расписанием отозвано"); await validate(json(row.dsl_json, {}), creator); }
    catch (error) { await db.run("UPDATE report_schedules SET status='blocked',blocked_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?", [text(error.code || "creator_forbidden", 80), row.id, row.clinic_id]); return true; }
    const dueValue = String(row.next_run_at), scheduledFor = new Date(dueValue.endsWith("Z") ? dueValue : `${dueValue.replace(" ", "T")}Z`).toISOString(), recipients = await db.all("SELECT membership_id FROM report_schedule_recipients WHERE schedule_id=? AND clinic_id=? ORDER BY membership_id", [row.id, row.clinic_id]);
    let queued = 0, denied = 0;
    for (const recipientRow of recipients) {
      const deliveryId = crypto.randomUUID();
      try {
        const recipient = await resolveActor(row.clinic_id, recipientRow.membership_id); if (!recipient.permissions.includes("reports.view")) problem(403, "reports_forbidden", "Доступ к отчётам отозван");
        const validated = await validate(json(row.dsl_json, {}), recipient), plan = await cost(validated, recipient), jobId = crypto.randomUUID(), expiresAt = await artifactExpiry(row.clinic_id);
        const inserted = await db.run("INSERT OR IGNORE INTO report_jobs (id,clinic_id,owner_membership_id,saved_report_id,dsl_json,schema_version,cost_json,idempotency_key,export_format,file_name,schedule_id,scheduled_for,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", [jobId, row.clinic_id, recipient.membershipId, row.saved_report_id, JSON.stringify(validated.dsl), validated.schemaVersion, JSON.stringify(plan), `schedule:${row.id}:${recipient.membershipId}:${scheduledFor}`, row.export_format, row.report_name, row.id, scheduledFor, expiresAt]);
        const actualJob = inserted.changes ? jobId : (await db.get("SELECT id FROM report_jobs WHERE schedule_id=? AND owner_membership_id=? AND scheduled_for=?", [row.id, recipient.membershipId, scheduledFor]))?.id;
        await db.run("INSERT OR IGNORE INTO report_schedule_deliveries (id,schedule_id,clinic_id,membership_id,scheduled_for,report_job_id,status) VALUES (?,?,?,?,?,?, 'queued')", [deliveryId, row.id, row.clinic_id, recipient.membershipId, scheduledFor, actualJob]); queued += 1;
      } catch (error) { await db.run("INSERT OR IGNORE INTO report_schedule_deliveries (id,schedule_id,clinic_id,membership_id,scheduled_for,status,reason_code,completed_at) VALUES (?,?,?,?,?,'denied',?,CURRENT_TIMESTAMP)", [deliveryId, row.id, row.clinic_id, recipientRow.membership_id, scheduledFor, text(error.code || "recipient_forbidden", 80)]); denied += 1; }
    }
    const nextRunAt = nextScheduleAt(row, new Date());
    await db.run("UPDATE report_schedules SET last_run_at=?,next_run_at=?,blocked_reason=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='active'", [scheduledFor, nextRunAt, row.id, row.clinic_id]);
    await audit(creator, "report.schedule.run", row.id, { scheduledFor, queued, denied, nextRunAt }); return true;
  }
  async function work() {
    if (await purgeExpiredArtifact()) return;
    if (await enqueueDueSchedule()) return;
    const row = await db.get("SELECT * FROM report_jobs WHERE status='queued' AND (lease_until IS NULL OR lease_until<CURRENT_TIMESTAMP) ORDER BY created_at LIMIT 1"); if (!row) return; const claimed = await db.run("UPDATE report_jobs SET status='running',progress=10,started_at=CURRENT_TIMESTAMP,lease_until=datetime('now','+2 minutes') WHERE id=? AND status='queued'", [row.id]); if (!claimed.changes) return;
    try { const output = await runJob(row); if (!row.export_format) { await db.run("UPDATE report_jobs SET status='completed',progress=100,result_json=?,completed_at=CURRENT_TIMESTAMP,lease_until=NULL WHERE id=? AND status='running'", [JSON.stringify(output.result), row.id]); return; } const queried = await db.run("UPDATE report_jobs SET progress=60,lease_until=datetime('now','+2 minutes') WHERE id=? AND status='running'", [row.id]); if (!queried.changes) return;     const artifact = await renderReportExport({ format: row.export_format, result: output.result, columns: resultColumns(output.validated), reportName: row.file_name || "Отчёт Heew", timeZone: output.timeZone, branding: output.branding }); const rendered = await db.run("UPDATE report_jobs SET progress=90 WHERE id=? AND status='running'", [row.id]); if (!rendered.changes) return; const safeBase = text(row.file_name || "heew-report", 100).replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "heew-report"; const fileName = `${safeBase}.${artifact.extension}`; const digest = crypto.createHash("sha256").update(artifact.body).digest("hex"); const completed = await db.run("UPDATE report_jobs SET status='completed',progress=100,result_json=?,file_name=?,media_type=?,file_blob=?,file_size=?,file_sha256=?,completed_at=CURRENT_TIMESTAMP,lease_until=NULL WHERE id=? AND status='running'", [JSON.stringify({ sourceRows: output.result.sourceRows, resultRows: output.result.rows.length, schemaVersion: output.result.schemaVersion, generatedAt: output.result.generatedAt }), fileName, artifact.mediaType, artifact.body, artifact.body.length, digest, row.id]); if (completed.changes) { if (row.schedule_id) await db.run("UPDATE report_schedule_deliveries SET status='delivered',completed_at=CURRENT_TIMESTAMP WHERE report_job_id=? AND status='queued'", [row.id]); await audit(output.actor, "report.export.complete", row.id, { format: row.export_format, sizeBytes: artifact.body.length, sha256: digest, scheduleId: row.schedule_id || null }); } }
    catch (error) { const code = text(error.code || "execution_failed", 80); await db.run("UPDATE report_jobs SET status='failed',progress=100,error_code=?,completed_at=CURRENT_TIMESTAMP,lease_until=NULL,file_blob=NULL WHERE id=? AND status='running'", [code, row.id]); if (row.schedule_id) await db.run("UPDATE report_schedule_deliveries SET status='failed',reason_code=?,completed_at=CURRENT_TIMESTAMP WHERE report_job_id=? AND status='queued'", [code, row.id]); }
  }

  return {
    catalog,
    async execute(raw, actor, { forceBackground = false, idempotencyKey = null } = {}) { const validated = await validate(raw, actor), plan = await cost(validated, actor); if (forceBackground || plan.execution === "background") { const normalizedKey = text(idempotencyKey, 200) || null; if (normalizedKey) { const existing = await db.get("SELECT id,status,progress,cost_json FROM report_jobs WHERE clinic_id=? AND owner_membership_id=? AND idempotency_key=?", [actor.clinicId, actor.membershipId, normalizedKey]); if (existing) return { queued: true, replayed: true, job: { id: existing.id, status: existing.status, progress: existing.progress, cost: json(existing.cost_json, plan) } }; } const id = crypto.randomUUID(); await db.run("INSERT INTO report_jobs (id,clinic_id,owner_membership_id,dsl_json,schema_version,cost_json,idempotency_key) VALUES (?,?,?,?,?,?,?)", [id, actor.clinicId, actor.membershipId, JSON.stringify(validated.dsl), validated.schemaVersion, JSON.stringify(plan), normalizedKey]); await audit(actor, "report.job.create", id, { schemaVersion: validated.schemaVersion, cost: plan }); return { queued: true, job: { id, status: "queued", progress: 0, cost: plan } }; } const result = await executeValidated(validated, actor); await audit(actor, "report.preview", crypto.randomUUID(), { schemaVersion: validated.schemaVersion, sourceRows: result.sourceRows, resultRows: result.rows.length }); return { queued: false, result, cost: plan }; },
    async export(raw, actor, { format, reportName, savedReportId = null, idempotencyKey = null } = {}) { const normalizedFormat = text(format, 10).toLowerCase(); if (!["csv", "xlsx", "pdf"].includes(normalizedFormat)) problem(400, "invalid_export_format", "Выберите CSV, XLSX или PDF"); const validated = await validate(raw, actor), plan = await cost(validated, actor); if (savedReportId) { const saved = await db.get("SELECT id FROM saved_reports WHERE clinic_id=? AND id=? AND status='active' AND (visibility='shared' OR owner_membership_id=?)", [actor.clinicId, savedReportId, actor.membershipId]); if (!saved) problem(404, "report_not_found", "Сохранённый отчёт не найден"); } const rawKey = text(idempotencyKey, 160), normalizedKey = rawKey ? `export:${normalizedFormat}:${rawKey}` : null; if (normalizedKey) { const existing = await db.get("SELECT id FROM report_jobs WHERE clinic_id=? AND owner_membership_id=? AND idempotency_key=?", [actor.clinicId, actor.membershipId, normalizedKey]); if (existing) return { replayed: true, job: await this.job(existing.id, actor) }; } const id = crypto.randomUUID(), name = text(reportName, 100) || "Отчёт Heew", expiresAt = await artifactExpiry(actor.clinicId); await db.run("INSERT INTO report_jobs (id,clinic_id,owner_membership_id,saved_report_id,dsl_json,schema_version,cost_json,idempotency_key,export_format,file_name,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", [id, actor.clinicId, actor.membershipId, savedReportId, JSON.stringify(validated.dsl), validated.schemaVersion, JSON.stringify(plan), normalizedKey, normalizedFormat, name, expiresAt]); await audit(actor, "report.export.create", id, { format: normalizedFormat, schemaVersion: validated.schemaVersion, savedReportId, expiresAt }); return { replayed: false, job: await this.job(id, actor) }; },
    async list(actor) { const rows = await db.all("SELECT * FROM saved_reports WHERE clinic_id=? AND status='active' AND (visibility='shared' OR owner_membership_id=?) ORDER BY updated_at DESC LIMIT 200", [actor.clinicId, actor.membershipId]); const items = []; for (const row of rows) { const storedDsl = json(row.dsl_json, {}); try { await validate(storedDsl, actor); } catch (error) { if ([403, 404].includes(error.status)) continue; throw error; } items.push({ id: row.id, name: row.name, description: row.description, visibility: row.visibility, isOwner: row.owner_membership_id === actor.membershipId, rowVersion: row.row_version, dsl: storedDsl, presentation: json(row.presentation_json, {}), schemaVersion: row.schema_version, updatedAt: row.updated_at }); } return items; },
    async save(body, actor, id = null) { const validated = await validate(body.dsl, actor), name = text(body.name, 120); if (!name) problem(400, "name_required", "Укажите название отчёта"); const visibility = body.visibility === "shared" ? "shared" : "personal"; if (visibility === "shared" && !actor.permissions.includes("reports.manage")) problem(403, "shared_forbidden", "Общие отчёты создаёт только администратор"); const presentation = body.presentation && typeof body.presentation === "object" && !Array.isArray(body.presentation) ? body.presentation : {}; if (JSON.stringify(presentation).length > 10000) problem(413, "presentation_too_large", "Настройки отображения слишком велики"); if (!id) { id = crypto.randomUUID(); await db.run("INSERT INTO saved_reports (id,clinic_id,owner_membership_id,name,description,visibility,dsl_json,presentation_json,schema_version) VALUES (?,?,?,?,?,?,?,?,?)", [id, actor.clinicId, actor.membershipId, name, text(body.description, 1000), visibility, JSON.stringify(validated.dsl), JSON.stringify(presentation), validated.schemaVersion]); await audit(actor, "report.create", id, { visibility, schemaVersion: validated.schemaVersion }); } else { const current = await db.get("SELECT * FROM saved_reports WHERE clinic_id=? AND id=? AND status='active'", [actor.clinicId, id]); if (!current) problem(404, "report_not_found", "Отчёт не найден"); if (current.owner_membership_id !== actor.membershipId && !actor.permissions.includes("reports.manage")) problem(403, "report_forbidden", "Недостаточно прав"); await db.run("UPDATE saved_reports SET name=?,description=?,visibility=?,dsl_json=?,presentation_json=?,schema_version=?,row_version=row_version+1,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [name, text(body.description, 1000), visibility, JSON.stringify(validated.dsl), JSON.stringify(presentation), validated.schemaVersion, actor.clinicId, id]); await audit(actor, "report.update", id, { visibility, schemaVersion: validated.schemaVersion }); } return (await this.list(actor)).find((item) => item.id === id); },
    async deactivate(id, actor) { const current = await db.get("SELECT * FROM saved_reports WHERE clinic_id=? AND id=? AND status='active'", [actor.clinicId, id]); if (!current) problem(404, "report_not_found", "Отчёт не найден"); if (current.owner_membership_id !== actor.membershipId && !actor.permissions.includes("reports.manage")) problem(403, "report_forbidden", "Недостаточно прав"); await db.run("UPDATE saved_reports SET status='deactivated',updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [actor.clinicId, id]); await db.run("UPDATE report_schedules SET status='blocked',blocked_reason='report_deactivated',next_run_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND saved_report_id=? AND status='active'", [actor.clinicId, id]); await audit(actor, "report.deactivate", id); },
    async scheduleRecipients(savedReportId, actor) { const saved = await savedForSchedule(savedReportId, actor); return eligibleRecipients(saved, actor); },
    async schedules(actor) { const rows = await db.all("SELECT rs.*,sr.name report_name FROM report_schedules rs JOIN saved_reports sr ON sr.clinic_id=rs.clinic_id AND sr.id=rs.saved_report_id WHERE rs.clinic_id=? ORDER BY CASE rs.status WHEN 'active' THEN 0 WHEN 'blocked' THEN 1 ELSE 2 END,rs.created_at DESC LIMIT 200", [actor.clinicId]); const clinic = await db.get("SELECT timezone FROM clinics WHERE id=?", [actor.clinicId]); return { timeZone: clinic?.timezone || "Europe/Moscow", items: await Promise.all(rows.map(scheduleDto)) }; },
    async saveSchedule(body, actor, id = null) {
      const action = id ? "report.schedule.update" : "report.schedule.create", savedReportId = text(body?.savedReportId, 80), saved = await savedForSchedule(savedReportId, actor), clinic = await db.get("SELECT timezone FROM clinics WHERE id=?", [actor.clinicId]), normalized = normalizeSchedule(body, clinic?.timezone || "Europe/Moscow"), eligible = await eligibleRecipients(saved, actor), eligibleIds = new Set(eligible.map((item) => item.id));
      if (normalized.recipientIds.some((recipientId) => !eligibleIds.has(recipientId))) problem(403, "recipient_forbidden", "Один из получателей не имеет доступа ко всем данным отчёта");
      const scheduleShape = { cadence: normalized.cadence, local_time: normalized.localTime, weekday: normalized.weekday, monthday: normalized.monthday, time_zone: normalized.timeZone }, nextRunAt = nextScheduleAt(scheduleShape);
      if (!id) { id = crypto.randomUUID(); await db.run("INSERT INTO report_schedules (id,clinic_id,saved_report_id,creator_membership_id,name,export_format,cadence,local_time,weekday,monthday,time_zone,next_run_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", [id, actor.clinicId, saved.id, actor.membershipId, normalized.name, normalized.exportFormat, normalized.cadence, normalized.localTime, normalized.weekday, normalized.monthday, normalized.timeZone, nextRunAt]); }
      else { const current = await db.get("SELECT id FROM report_schedules WHERE clinic_id=? AND id=?", [actor.clinicId, id]); if (!current) problem(404, "schedule_not_found", "Расписание не найдено"); await db.run("UPDATE report_schedules SET saved_report_id=?,creator_membership_id=?,name=?,export_format=?,cadence=?,local_time=?,weekday=?,monthday=?,time_zone=?,status='active',blocked_reason=NULL,next_run_at=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [saved.id, actor.membershipId, normalized.name, normalized.exportFormat, normalized.cadence, normalized.localTime, normalized.weekday, normalized.monthday, normalized.timeZone, nextRunAt, actor.clinicId, id]); await db.run("DELETE FROM report_schedule_recipients WHERE schedule_id=? AND clinic_id=?", [id, actor.clinicId]); }
      for (const recipientId of normalized.recipientIds) await db.run("INSERT INTO report_schedule_recipients (schedule_id,clinic_id,membership_id) VALUES (?,?,?)", [id, actor.clinicId, recipientId]);
      await audit(actor, action, id, { savedReportId: saved.id, format: normalized.exportFormat, cadence: normalized.cadence, localTime: normalized.localTime, timeZone: normalized.timeZone, recipientCount: normalized.recipientIds.length, nextRunAt });
      return (await this.schedules(actor)).items.find((item) => item.id === id);
    },
    async deactivateSchedule(id, actor) { const result = await db.run("UPDATE report_schedules SET status='deactivated',next_run_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=? AND status!='deactivated'", [actor.clinicId, id]); if (!result.changes) problem(404, "schedule_not_found", "Активное расписание не найдено"); await audit(actor, "report.schedule.deactivate", id); },
    async job(id, actor) { const row = await db.get("SELECT * FROM report_jobs WHERE clinic_id=? AND id=? AND owner_membership_id=?", [actor.clinicId, id, actor.membershipId]); if (!row) problem(404, "job_not_found", "Запуск не найден"); const expired = Boolean(row.artifact_purged_at) || (row.export_format && databaseDate(row.expires_at) <= new Date()); return { id: row.id, kind: row.export_format ? "export" : "query", format: row.export_format, status: row.status, progress: row.progress, result: json(row.result_json, null), errorCode: row.error_code, fileName: row.file_name, fileSize: row.file_size, sha256: row.file_sha256, downloadReady: row.status === "completed" && Boolean(row.file_blob) && !expired, expiresAt: row.export_format ? row.expires_at : null, expired: Boolean(expired), purgedAt: row.artifact_purged_at, linksRevokedAt: row.links_revoked_at, createdAt: row.created_at, completedAt: row.completed_at }; },
    async exportJobs(actor) { const rows = await db.all("SELECT id FROM report_jobs WHERE clinic_id=? AND owner_membership_id=? AND export_format IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT 50", [actor.clinicId, actor.membershipId]); return Promise.all(rows.map((row) => this.job(row.id, actor))); },
    async retention(actor) { return { retentionDays: await retentionDays(actor.clinicId), options: [1, 7, 30] }; },
    async saveRetention(value, actor) { const days = Number(value); if (![1, 7, 30].includes(days)) problem(400, "invalid_retention", "Выберите срок хранения 1, 7 или 30 дней"); await db.run("INSERT INTO report_retention_policies (clinic_id,retention_days,updated_by_membership_id) VALUES (?,?,?) ON CONFLICT(clinic_id) DO UPDATE SET retention_days=excluded.retention_days,updated_by_membership_id=excluded.updated_by_membership_id,updated_at=CURRENT_TIMESTAMP", [actor.clinicId, days, actor.membershipId]); await audit(actor, "report.retention.update", actor.clinicId, { retentionDays: days }); return this.retention(actor); },
    async createDownloadLink(id, actor) { const row = await downloadable(await db.get("SELECT * FROM report_jobs WHERE clinic_id=? AND id=? AND owner_membership_id=? AND export_format IS NOT NULL", [actor.clinicId, id, actor.membershipId]), actor), rawToken = crypto.randomBytes(32).toString("base64url"), tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex"), expiresAt = new Date(Math.min(Date.now() + 10 * 60000, databaseDate(row.expires_at).getTime())).toISOString(), tokenId = crypto.randomUUID(); if (new Date(expiresAt) <= new Date()) problem(410, "export_expired", "Срок хранения файла истёк"); await db.run("INSERT INTO report_download_tokens (id,token_hash,clinic_id,report_job_id,membership_id,expires_at) VALUES (?,?,?,?,?,?)", [tokenId, tokenHash, actor.clinicId, row.id, actor.membershipId, expiresAt]); await audit(actor, "report.download_link.create", row.id, { tokenId, expiresAt }); return { url: `/api/report-downloads/${rawToken}`, expiresAt, oneTime: true }; },
    async revokeDownloadLinks(id, actor) { const row = await db.get("SELECT id FROM report_jobs WHERE clinic_id=? AND id=? AND owner_membership_id=? AND export_format IS NOT NULL", [actor.clinicId, id, actor.membershipId]); if (!row) problem(404, "job_not_found", "Экспорт не найден"); await db.run("UPDATE report_download_tokens SET revoked_at=COALESCE(revoked_at,CURRENT_TIMESTAMP) WHERE clinic_id=? AND report_job_id=? AND membership_id=? AND used_at IS NULL", [actor.clinicId, id, actor.membershipId]); await db.run("UPDATE report_jobs SET links_revoked_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [actor.clinicId, id]); await audit(actor, "report.download_link.revoke", id); },
    async consumeDownloadToken(rawToken) { const token = text(rawToken, 100); if (!/^[A-Za-z0-9_-]{43}$/.test(token)) problem(404, "download_link_not_found", "Ссылка недействительна"); const tokenHash = crypto.createHash("sha256").update(token).digest("hex"), row = await db.get("SELECT j.*,t.id token_id,t.membership_id token_membership_id,t.expires_at token_expires_at,t.used_at token_used_at,t.revoked_at token_revoked_at FROM report_download_tokens t JOIN report_jobs j ON j.id=t.report_job_id AND j.clinic_id=t.clinic_id WHERE t.token_hash=?", [tokenHash]); if (!row) problem(404, "download_link_not_found", "Ссылка недействительна"); if (row.token_used_at || row.token_revoked_at || databaseDate(row.token_expires_at) <= new Date()) problem(410, "download_link_expired", "Ссылка уже использована или истекла"); const actor = await resolveActor(row.clinic_id, row.token_membership_id); if (actor.membershipId !== row.owner_membership_id) problem(403, "download_forbidden", "Получатель файла изменился"); await downloadable(row, actor); const used = await db.run("UPDATE report_download_tokens SET used_at=CURRENT_TIMESTAMP WHERE id=? AND used_at IS NULL AND revoked_at IS NULL AND datetime(expires_at)>CURRENT_TIMESTAMP", [row.token_id]); if (!used.changes) problem(410, "download_link_expired", "Ссылка уже использована или истекла"); await audit(actor, "report.download_link.consume", row.id, { tokenId: row.token_id, format: row.export_format, sizeBytes: row.file_size, sha256: row.file_sha256 }); return { body: row.file_blob, fileName: row.file_name, mediaType: row.media_type }; },
    async download(id, actor) { const row = await downloadable(await db.get("SELECT * FROM report_jobs WHERE clinic_id=? AND id=? AND owner_membership_id=? AND export_format IS NOT NULL", [actor.clinicId, id, actor.membershipId]), actor); await audit(actor, "report.export.download", id, { format: row.export_format, sizeBytes: row.file_size, sha256: row.file_sha256 }); return { body: row.file_blob, fileName: row.file_name, mediaType: row.media_type }; },
    async cancel(id, actor) { const result = await db.run("UPDATE report_jobs SET status='cancelled',completed_at=CURRENT_TIMESTAMP,lease_until=NULL WHERE clinic_id=? AND id=? AND owner_membership_id=? AND status IN ('queued','running')", [actor.clinicId, id, actor.membershipId]); if (!result.changes) problem(409, "job_not_cancellable", "Запуск уже завершён или недоступен"); await audit(actor, "report.job.cancel", id); },
    start() { if (!timer) { timer = setInterval(() => { void work(); }, 250); timer.unref?.(); } },
    stop() { if (timer) clearInterval(timer); timer = null; },
    work,
  };
}

export function registerReportBuilderRoutes({ app, service, requirePermission }) {
  const route = (handler) => async (req, res, next) => { try { await handler(req, res); } catch (error) { next(error); } };
  app.get("/api/reports/catalog", ...requirePermission("reports.view"), route(async (req, res) => res.json(await service.catalog(actorFrom(req)))));
  app.get("/api/reports", ...requirePermission("reports.view"), route(async (req, res) => res.json({ items: await service.list(actorFrom(req)) })));
  app.post("/api/reports/execute", ...requirePermission("reports.view"), route(async (req, res) => { const output = await service.execute(req.body?.dsl, actorFrom(req), { forceBackground: req.body?.execution === "background", idempotencyKey: req.get("Idempotency-Key") || req.body?.idempotencyKey }); res.status(output.queued ? 202 : 200).json(output); }));
  app.post("/api/reports/export", ...requirePermission("reports.view"), route(async (req, res) => res.status(202).json(await service.export(req.body?.dsl, actorFrom(req), { format: req.body?.format, reportName: req.body?.reportName, savedReportId: req.body?.savedReportId, idempotencyKey: req.get("Idempotency-Key") || req.body?.idempotencyKey }))));
  app.post("/api/reports", ...requirePermission("reports.view"), route(async (req, res) => res.status(201).json({ item: await service.save(req.body, actorFrom(req)) })));
  app.put("/api/reports/:id", ...requirePermission("reports.view"), route(async (req, res) => res.json({ item: await service.save(req.body, actorFrom(req), req.params.id) })));
  app.delete("/api/reports/:id", ...requirePermission("reports.view"), route(async (req, res) => { await service.deactivate(req.params.id, actorFrom(req)); res.status(204).end(); }));
  app.get("/api/report-schedules", ...requirePermission("reports.manage"), route(async (req, res) => res.json(await service.schedules(actorFrom(req)))));
  app.get("/api/report-schedules/recipients", ...requirePermission("reports.manage"), route(async (req, res) => res.json({ items: await service.scheduleRecipients(req.query.savedReportId, actorFrom(req)) })));
  app.post("/api/report-schedules", ...requirePermission("reports.manage"), route(async (req, res) => res.status(201).json({ item: await service.saveSchedule(req.body, actorFrom(req)) })));
  app.put("/api/report-schedules/:id", ...requirePermission("reports.manage"), route(async (req, res) => res.json({ item: await service.saveSchedule(req.body, actorFrom(req), req.params.id) })));
  app.delete("/api/report-schedules/:id", ...requirePermission("reports.manage"), route(async (req, res) => { await service.deactivateSchedule(req.params.id, actorFrom(req)); res.status(204).end(); }));
  app.get("/api/report-jobs/:id", ...requirePermission("reports.view"), route(async (req, res) => res.json({ job: await service.job(req.params.id, actorFrom(req)) })));
  app.post("/api/report-jobs/:id/cancel", ...requirePermission("reports.view"), route(async (req, res) => { await service.cancel(req.params.id, actorFrom(req)); res.json({ ok: true }); }));
  app.get("/api/report-retention", ...requirePermission("reports.view"), route(async (req, res) => res.json(await service.retention(actorFrom(req)))));
  app.put("/api/report-retention", ...requirePermission("reports.manage"), route(async (req, res) => res.json(await service.saveRetention(req.body?.retentionDays, actorFrom(req)))));
  app.get("/api/report-export-jobs", ...requirePermission("reports.view"), route(async (req, res) => res.json({ items: await service.exportJobs(actorFrom(req)) })));
  app.post("/api/report-export-jobs/:id/download-link", ...requirePermission("reports.view"), route(async (req, res) => res.status(201).json(await service.createDownloadLink(req.params.id, actorFrom(req)))));
  app.delete("/api/report-export-jobs/:id/download-links", ...requirePermission("reports.view"), route(async (req, res) => { await service.revokeDownloadLinks(req.params.id, actorFrom(req)); res.status(204).end(); }));
  app.get("/api/report-export-jobs/:id/download", ...requirePermission("reports.view"), route(async (req, res) => { const file = await service.download(req.params.id, actorFrom(req)); res.setHeader("Content-Type", file.mediaType); res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`); res.setHeader("Cache-Control", "private, no-store"); res.send(file.body); }));
  app.get("/api/report-jobs/:id/download", ...requirePermission("reports.view"), route(async (req, res) => { const file = await service.download(req.params.id, actorFrom(req)); res.setHeader("Content-Type", file.mediaType); res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`); res.setHeader("Cache-Control", "private, no-store"); res.send(file.body); }));
  app.get("/api/report-downloads/:token", route(async (req, res) => { const file = await service.consumeDownloadToken(req.params.token); res.setHeader("Content-Type", file.mediaType); res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`); res.setHeader("Cache-Control", "private, no-store, max-age=0"); res.setHeader("Referrer-Policy", "no-referrer"); res.send(file.body); }));
}
