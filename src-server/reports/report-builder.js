import crypto from "node:crypto";
import { renderReportExport } from "./report-export-formats.js";

const AGGREGATES = new Set(["count", "count_distinct", "sum", "avg", "min", "max"]);
const NUMERIC_TYPES = new Set(["number", "money", "percent"]);
const FILTER_OPERATORS = new Set(["eq", "neq", "contains", "gt", "gte", "lt", "lte", "in", "is_empty", "is_not_empty"]);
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
  task: { table: "clinic_tasks", tenant: "clinic_id", fields: { id: "id", title: "title", status: "status", created_at: "created_at", updated_at: "updated_at" } },
  encounter_order_line: { table: "encounter_order_lines", tenant: "clinic_id", fields: { id: "id", appointment_id: "appointment_id", name: "item_name_snapshot", item_type: "item_type", quantity: "quantity", total: "total_minor", status: "status", created_at: "created_at", updated_at: "updated_at" }, transforms: { total: (value) => Number(value || 0) / 100 } },
});

function problem(status, code, message) { const error = new Error(message); error.status = status; error.code = code; throw error; }
function text(value, maximum = 120) { return String(value || "").trim().slice(0, maximum); }
function actorFrom(req) { return { clinicId: req.currentUser.clinic_id, accountId: req.currentUser.account_id, membershipId: req.currentUser.id, role: req.currentUser.role, roleCode: req.currentUser.role_code, permissions: req.currentUser.permissions || [] }; }
function json(value, fallback = null) { try { return JSON.parse(value); } catch { return fallback; } }
function keyOf(ref) { return `${ref.relation || "root"}.${ref.field}`; }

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
  `);
  const jobColumns = new Set((await db.all("PRAGMA table_info(report_jobs)")).map((row) => row.name));
  if (!jobColumns.has("idempotency_key")) await db.exec("ALTER TABLE report_jobs ADD COLUMN idempotency_key TEXT");
  if (!jobColumns.has("export_format")) await db.exec("ALTER TABLE report_jobs ADD COLUMN export_format TEXT");
  if (!jobColumns.has("file_name")) await db.exec("ALTER TABLE report_jobs ADD COLUMN file_name TEXT");
  if (!jobColumns.has("media_type")) await db.exec("ALTER TABLE report_jobs ADD COLUMN media_type TEXT");
  if (!jobColumns.has("file_blob")) await db.exec("ALTER TABLE report_jobs ADD COLUMN file_blob BLOB");
  if (!jobColumns.has("file_size")) await db.exec("ALTER TABLE report_jobs ADD COLUMN file_size INTEGER");
  if (!jobColumns.has("file_sha256")) await db.exec("ALTER TABLE report_jobs ADD COLUMN file_sha256 TEXT");
  await db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_report_jobs_idempotency ON report_jobs(clinic_id,owner_membership_id,idempotency_key) WHERE idempotency_key IS NOT NULL");
}

export function createReportBuilderService(db) {
  let timer = null;
  const audit = (actor, action, entityId, payload = {}) => db.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [actor.clinicId, actor.accountId, actor.membershipId, action, "report", String(entityId), JSON.stringify(payload)],
  );
  const schemaVersion = async (clinicId) => Number((await db.get("SELECT current_version FROM metadata_schema_versions WHERE clinic_id=?", [clinicId]))?.current_version || 1);
  const roleId = async (actor) => (await db.get(`SELECT mra.role_id id FROM membership_role_assignments mra JOIN clinic_roles cr ON cr.id=mra.role_id AND cr.clinic_id=? AND cr.status='active' WHERE mra.membership_id=? ORDER BY cr.is_system DESC,cr.id LIMIT 1`, [actor.clinicId, actor.membershipId]))?.id || null;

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
    let rows = await db.all(`SELECT id,code,label,data_type dataType,value_source valueSource,is_sensitive isSensitive FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY label,code LIMIT 500`, [actor.clinicId, object.id]);
    if (object.definition_type === "system") {
      const adapter = SYSTEM_ADAPTERS[object.code];
      rows = adapter ? rows.filter((field) => adapter.fields[field.code]) : [];
    }
    if (actor.role === "clinic_owner" || actor.roleCode === "owner") return rows;
    const rid = await roleId(actor); if (!rid) return [];
    const grants = await db.all("SELECT field_definition_id,can_view FROM custom_field_role_permissions WHERE clinic_id=? AND role_id=?", [actor.clinicId, rid]);
    const byId = new Map(grants.map((item) => [item.field_definition_id, Boolean(item.can_view)]));
    if (object.definition_type === "custom") rows = rows.filter((field) => byId.get(field.id) === true);
    else rows = rows.filter((field) => byId.get(field.id) !== false);
    return rows.filter((field) => !field.isSensitive || actor.permissions.includes("sensitive_fields.view"));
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
    return { version: await schemaVersion(actor.clinicId), objects: items, limits: { dimensions: 8, measures: 8, filters: 20, relationHops: 1, synchronousSourceRows: 1000, resultRows: 200 } };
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
    const rootObject = text(raw.rootObject, 63); if (!/^[a-z][a-z0-9_]{1,62}$/.test(rootObject)) problem(400, "invalid_root", "Выберите объект отчёта");
    const dimensions = (Array.isArray(raw.dimensions) ? raw.dimensions : []).slice(0, 9).map((item, index) => ({ ...normalizeRef(item, `Измерение ${index + 1}`), alias: text(item.alias, 63) || `dimension_${index + 1}` }));
    const measures = (Array.isArray(raw.measures) ? raw.measures : []).slice(0, 9).map((item, index) => { const aggregate = text(item.aggregate, 30); if (!AGGREGATES.has(aggregate)) problem(400, "invalid_aggregate", "Агрегат недоступен"); return { ...(aggregate === "count" && !item.field ? { field: null, relation: null } : normalizeRef(item, `Метрика ${index + 1}`)), aggregate, alias: text(item.alias, 63) || `measure_${index + 1}` }; });
    if (dimensions.length > 8 || measures.length > 8 || !measures.length) problem(413, "query_too_complex", "Нужно 1–8 метрик и не более 8 измерений");
    const sorts = (Array.isArray(raw.sorts) ? raw.sorts : []).slice(0, 4).map((item) => ({ key: text(item.key, 63), direction: item.direction === "asc" ? "asc" : "desc" }));
    let comparison = null;
    if (raw.comparison) { const ref = normalizeRef(raw.comparison, "Сравнение периода"); const dates = ["start", "end", "compareStart", "compareEnd"].map((key) => text(raw.comparison[key], 40)); if (dates.some((item) => !/^\d{4}-\d{2}-\d{2}/.test(item))) problem(400, "invalid_period", "Укажите оба сравниваемых периода"); comparison = { ...ref, start: dates[0], end: dates[1], compareStart: dates[2], compareEnd: dates[3] }; }
    return { version: 1, rootObject, dimensions, measures, filter: normalizeFilter(raw.filter), sorts, comparison };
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
    const direct = [...new Set(refs.filter((ref) => !ref.relation).map((ref) => ref.field))];
    const rows = await loadObjectRows(validated.root.code, direct, actor); if (!rows.length) return rows;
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
  function matches(row, filter) { if (!filter) return true; if (filter.children) return filter.op === "and" ? filter.children.every((item) => matches(row, item)) : filter.children.some((item) => matches(row, item)); const value = valueOf(row, filter), expected = filter.value; switch (filter.operator) { case "eq": return String(value ?? "") === String(expected ?? ""); case "neq": return String(value ?? "") !== String(expected ?? ""); case "contains": return String(value ?? "").toLocaleLowerCase("ru").includes(String(expected ?? "").toLocaleLowerCase("ru")); case "gt": return value > expected; case "gte": return value >= expected; case "lt": return value < expected; case "lte": return value <= expected; case "in": return Array.isArray(expected) && expected.map(String).includes(String(value)); case "is_empty": return value === null || value === ""; case "is_not_empty": return value !== null && value !== ""; default: return false; } }
  function aggregate(values, type) { const present = values.filter((value) => value !== null && value !== undefined && value !== ""); if (type === "count") return values.length; if (type === "count_distinct") return new Set(present.map((value) => JSON.stringify(value))).size; if (!present.length) return null; if (type === "sum") return present.reduce((sum, value) => sum + Number(value || 0), 0); if (type === "avg") return present.reduce((sum, value) => sum + Number(value || 0), 0) / present.length; if (type === "min") return present.reduce((a, b) => a < b ? a : b); return present.reduce((a, b) => a > b ? a : b); }
  function buildResult(rows, dsl) { const filtered = rows.filter((row) => matches(row, dsl.filter)); const groups = new Map(); for (const row of filtered) { const dimensions = Object.fromEntries(dsl.dimensions.map((ref) => [ref.alias, valueOf(row, ref)])); const key = JSON.stringify(dimensions); if (!groups.has(key)) groups.set(key, { dimensions, rows: [] }); groups.get(key).rows.push(row); } if (!dsl.dimensions.length && !groups.size) groups.set("{}", { dimensions: {}, rows: [] }); let output = [...groups.values()].map((group) => ({ ...group.dimensions, ...Object.fromEntries(dsl.measures.map((measure) => [measure.alias, aggregate(measure.field ? group.rows.map((row) => valueOf(row, measure)) : group.rows.map(() => 1), measure.aggregate)])) })); for (const sort of [...dsl.sorts].reverse()) output.sort((a, b) => (a[sort.key] > b[sort.key] ? 1 : a[sort.key] < b[sort.key] ? -1 : 0) * (sort.direction === "asc" ? 1 : -1)); return { rows: output.slice(0, 200), sourceRows: filtered.length, truncated: output.length > 200 }; }
  async function executeValidated(validated, actor) { const rows = await hydrate(validated, actor); const currentDsl = validated.dsl.comparison ? { ...validated.dsl, filter: { op: "and", children: [validated.dsl.filter, { ...validated.dsl.comparison, operator: "gte", value: validated.dsl.comparison.start }, { ...validated.dsl.comparison, operator: "lt", value: validated.dsl.comparison.end }].filter(Boolean) }, comparison: null } : validated.dsl; const result = buildResult(rows, currentDsl); if (validated.dsl.comparison) { const comparisonDsl = { ...validated.dsl, filter: { op: "and", children: [validated.dsl.filter, { ...validated.dsl.comparison, operator: "gte", value: validated.dsl.comparison.compareStart }, { ...validated.dsl.comparison, operator: "lt", value: validated.dsl.comparison.compareEnd }].filter(Boolean) }, comparison: null }; result.comparison = buildResult(rows, comparisonDsl); } return { ...result, schemaVersion: validated.schemaVersion, generatedAt: new Date().toISOString() }; }
  async function cost(validated, actor) { const estimatedRows = await sourceCount(validated, actor), fieldReferences = validated.resolved.size, relationHops = [...validated.resolved.values()].filter((item) => item.relation).length ? 1 : 0, score = estimatedRows * Math.max(1, fieldReferences) * (relationHops ? 3 : 1); if (estimatedRows > 50000 || score > 500000) problem(413, "query_cost_limit", "Отчёт превышает допустимую стоимость. Сузьте источник фильтрами или периодом"); return { estimatedRows, fieldReferences, relationHops, score, execution: estimatedRows > 1000 || score > 6000 ? "background" : "synchronous" }; }

  function exportColumns(validated) { return [...validated.dsl.dimensions.map((item) => ({ key: item.alias, label: validated.resolved.get(keyOf(item))?.label || item.alias })), ...validated.dsl.measures.map((item) => ({ key: item.alias, label: item.field ? `${item.aggregate}: ${validated.resolved.get(keyOf(item))?.label || item.alias}` : "Количество" }))]; }
  async function runJob(row) { const member = await db.get("SELECT m.*,COALESCE(cr.code,m.role) role_code,a.id account_id FROM memberships m JOIN accounts a ON a.id=m.account_id LEFT JOIN membership_role_assignments mra ON mra.membership_id=m.id LEFT JOIN clinic_roles cr ON cr.id=mra.role_id WHERE m.id=? AND m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0 LIMIT 1", [row.owner_membership_id, row.clinic_id]); if (!member) problem(403, "actor_inactive", "Автор отчёта больше не активен"); const permissionRows = await db.all("SELECT DISTINCT rp.permission FROM membership_role_assignments mra JOIN role_permissions rp ON rp.role_id=mra.role_id WHERE mra.membership_id=?", [member.id]); const actor = { clinicId: member.clinic_id, membershipId: member.id, accountId: member.account_id, role: member.role, roleCode: member.role_code, permissions: permissionRows.map((item) => item.permission) }; if (actor.role === "clinic_owner") actor.permissions.push("reports.view"); if (!actor.permissions.includes("reports.view")) problem(403, "reports_forbidden", "Доступ к отчётам отозван"); const validated = await validate(json(row.dsl_json, {}), actor); return { actor, validated, result: await executeValidated(validated, actor) }; }
  async function work() { const row = await db.get("SELECT * FROM report_jobs WHERE status='queued' AND (lease_until IS NULL OR lease_until<CURRENT_TIMESTAMP) ORDER BY created_at LIMIT 1"); if (!row) return; const claimed = await db.run("UPDATE report_jobs SET status='running',progress=10,started_at=CURRENT_TIMESTAMP,lease_until=datetime('now','+2 minutes') WHERE id=? AND status='queued'", [row.id]); if (!claimed.changes) return; try { const output = await runJob(row); if (!row.export_format) { await db.run("UPDATE report_jobs SET status='completed',progress=100,result_json=?,completed_at=CURRENT_TIMESTAMP,lease_until=NULL WHERE id=? AND status='running'", [JSON.stringify(output.result), row.id]); return; } const queried = await db.run("UPDATE report_jobs SET progress=60,lease_until=datetime('now','+2 minutes') WHERE id=? AND status='running'", [row.id]); if (!queried.changes) return; const artifact = await renderReportExport({ format: row.export_format, result: output.result, columns: exportColumns(output.validated), reportName: row.file_name || "Отчёт Heew" }); const rendered = await db.run("UPDATE report_jobs SET progress=90 WHERE id=? AND status='running'", [row.id]); if (!rendered.changes) return; const safeBase = text(row.file_name || "heew-report", 100).replace(/[^\p{L}\p{N}._-]+/gu, "-").replace(/^-+|-+$/g, "") || "heew-report"; const fileName = `${safeBase}.${artifact.extension}`; const digest = crypto.createHash("sha256").update(artifact.body).digest("hex"); const completed = await db.run("UPDATE report_jobs SET status='completed',progress=100,result_json=?,file_name=?,media_type=?,file_blob=?,file_size=?,file_sha256=?,completed_at=CURRENT_TIMESTAMP,lease_until=NULL WHERE id=? AND status='running'", [JSON.stringify({ sourceRows: output.result.sourceRows, resultRows: output.result.rows.length, schemaVersion: output.result.schemaVersion, generatedAt: output.result.generatedAt }), fileName, artifact.mediaType, artifact.body, artifact.body.length, digest, row.id]); if (completed.changes) await audit(output.actor, "report.export.complete", row.id, { format: row.export_format, sizeBytes: artifact.body.length, sha256: digest }); } catch (error) { await db.run("UPDATE report_jobs SET status='failed',progress=100,error_code=?,completed_at=CURRENT_TIMESTAMP,lease_until=NULL,file_blob=NULL WHERE id=? AND status='running'", [text(error.code || "execution_failed", 80), row.id]); } }

  return {
    catalog,
    async execute(raw, actor, { forceBackground = false, idempotencyKey = null } = {}) { const validated = await validate(raw, actor), plan = await cost(validated, actor); if (forceBackground || plan.execution === "background") { const normalizedKey = text(idempotencyKey, 200) || null; if (normalizedKey) { const existing = await db.get("SELECT id,status,progress,cost_json FROM report_jobs WHERE clinic_id=? AND owner_membership_id=? AND idempotency_key=?", [actor.clinicId, actor.membershipId, normalizedKey]); if (existing) return { queued: true, replayed: true, job: { id: existing.id, status: existing.status, progress: existing.progress, cost: json(existing.cost_json, plan) } }; } const id = crypto.randomUUID(); await db.run("INSERT INTO report_jobs (id,clinic_id,owner_membership_id,dsl_json,schema_version,cost_json,idempotency_key) VALUES (?,?,?,?,?,?,?)", [id, actor.clinicId, actor.membershipId, JSON.stringify(validated.dsl), validated.schemaVersion, JSON.stringify(plan), normalizedKey]); await audit(actor, "report.job.create", id, { schemaVersion: validated.schemaVersion, cost: plan }); return { queued: true, job: { id, status: "queued", progress: 0, cost: plan } }; } const result = await executeValidated(validated, actor); await audit(actor, "report.preview", crypto.randomUUID(), { schemaVersion: validated.schemaVersion, sourceRows: result.sourceRows, resultRows: result.rows.length }); return { queued: false, result, cost: plan }; },
    async export(raw, actor, { format, reportName, savedReportId = null, idempotencyKey = null } = {}) { const normalizedFormat = text(format, 10).toLowerCase(); if (!["csv", "xlsx", "pdf"].includes(normalizedFormat)) problem(400, "invalid_export_format", "Выберите CSV, XLSX или PDF"); const validated = await validate(raw, actor), plan = await cost(validated, actor); if (savedReportId) { const saved = await db.get("SELECT id FROM saved_reports WHERE clinic_id=? AND id=? AND status='active' AND (visibility='shared' OR owner_membership_id=?)", [actor.clinicId, savedReportId, actor.membershipId]); if (!saved) problem(404, "report_not_found", "Сохранённый отчёт не найден"); } const rawKey = text(idempotencyKey, 160), normalizedKey = rawKey ? `export:${normalizedFormat}:${rawKey}` : null; if (normalizedKey) { const existing = await db.get("SELECT id FROM report_jobs WHERE clinic_id=? AND owner_membership_id=? AND idempotency_key=?", [actor.clinicId, actor.membershipId, normalizedKey]); if (existing) return { replayed: true, job: await this.job(existing.id, actor) }; } const id = crypto.randomUUID(), name = text(reportName, 100) || "Отчёт Heew"; await db.run("INSERT INTO report_jobs (id,clinic_id,owner_membership_id,saved_report_id,dsl_json,schema_version,cost_json,idempotency_key,export_format,file_name) VALUES (?,?,?,?,?,?,?,?,?,?)", [id, actor.clinicId, actor.membershipId, savedReportId, JSON.stringify(validated.dsl), validated.schemaVersion, JSON.stringify(plan), normalizedKey, normalizedFormat, name]); await audit(actor, "report.export.create", id, { format: normalizedFormat, schemaVersion: validated.schemaVersion, savedReportId }); return { replayed: false, job: await this.job(id, actor) }; },
    async list(actor) { const rows = await db.all("SELECT * FROM saved_reports WHERE clinic_id=? AND status='active' AND (visibility='shared' OR owner_membership_id=?) ORDER BY updated_at DESC LIMIT 200", [actor.clinicId, actor.membershipId]); const items = []; for (const row of rows) { const storedDsl = json(row.dsl_json, {}); try { await validate(storedDsl, actor); } catch (error) { if ([403, 404].includes(error.status)) continue; throw error; } items.push({ id: row.id, name: row.name, description: row.description, visibility: row.visibility, isOwner: row.owner_membership_id === actor.membershipId, rowVersion: row.row_version, dsl: storedDsl, presentation: json(row.presentation_json, {}), schemaVersion: row.schema_version, updatedAt: row.updated_at }); } return items; },
    async save(body, actor, id = null) { const validated = await validate(body.dsl, actor), name = text(body.name, 120); if (!name) problem(400, "name_required", "Укажите название отчёта"); const visibility = body.visibility === "shared" ? "shared" : "personal"; if (visibility === "shared" && !actor.permissions.includes("reports.manage")) problem(403, "shared_forbidden", "Общие отчёты создаёт только администратор"); const presentation = body.presentation && typeof body.presentation === "object" && !Array.isArray(body.presentation) ? body.presentation : {}; if (JSON.stringify(presentation).length > 10000) problem(413, "presentation_too_large", "Настройки отображения слишком велики"); if (!id) { id = crypto.randomUUID(); await db.run("INSERT INTO saved_reports (id,clinic_id,owner_membership_id,name,description,visibility,dsl_json,presentation_json,schema_version) VALUES (?,?,?,?,?,?,?,?,?)", [id, actor.clinicId, actor.membershipId, name, text(body.description, 1000), visibility, JSON.stringify(validated.dsl), JSON.stringify(presentation), validated.schemaVersion]); await audit(actor, "report.create", id, { visibility, schemaVersion: validated.schemaVersion }); } else { const current = await db.get("SELECT * FROM saved_reports WHERE clinic_id=? AND id=? AND status='active'", [actor.clinicId, id]); if (!current) problem(404, "report_not_found", "Отчёт не найден"); if (current.owner_membership_id !== actor.membershipId && !actor.permissions.includes("reports.manage")) problem(403, "report_forbidden", "Недостаточно прав"); await db.run("UPDATE saved_reports SET name=?,description=?,visibility=?,dsl_json=?,presentation_json=?,schema_version=?,row_version=row_version+1,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [name, text(body.description, 1000), visibility, JSON.stringify(validated.dsl), JSON.stringify(presentation), validated.schemaVersion, actor.clinicId, id]); await audit(actor, "report.update", id, { visibility, schemaVersion: validated.schemaVersion }); } return (await this.list(actor)).find((item) => item.id === id); },
    async deactivate(id, actor) { const current = await db.get("SELECT * FROM saved_reports WHERE clinic_id=? AND id=? AND status='active'", [actor.clinicId, id]); if (!current) problem(404, "report_not_found", "Отчёт не найден"); if (current.owner_membership_id !== actor.membershipId && !actor.permissions.includes("reports.manage")) problem(403, "report_forbidden", "Недостаточно прав"); await db.run("UPDATE saved_reports SET status='deactivated',updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [actor.clinicId, id]); await audit(actor, "report.deactivate", id); },
    async job(id, actor) { const row = await db.get("SELECT * FROM report_jobs WHERE clinic_id=? AND id=? AND owner_membership_id=?", [actor.clinicId, id, actor.membershipId]); if (!row) problem(404, "job_not_found", "Запуск не найден"); return { id: row.id, kind: row.export_format ? "export" : "query", format: row.export_format, status: row.status, progress: row.progress, result: json(row.result_json, null), errorCode: row.error_code, fileName: row.file_name, fileSize: row.file_size, sha256: row.file_sha256, downloadReady: row.status === "completed" && Boolean(row.file_blob), createdAt: row.created_at, completedAt: row.completed_at }; },
    async exportJobs(actor) { const rows = await db.all("SELECT id FROM report_jobs WHERE clinic_id=? AND owner_membership_id=? AND export_format IS NOT NULL ORDER BY created_at DESC,id DESC LIMIT 50", [actor.clinicId, actor.membershipId]); return Promise.all(rows.map((row) => this.job(row.id, actor))); },
    async download(id, actor) { const row = await db.get("SELECT * FROM report_jobs WHERE clinic_id=? AND id=? AND owner_membership_id=? AND export_format IS NOT NULL", [actor.clinicId, id, actor.membershipId]); if (!row) problem(404, "job_not_found", "Экспорт не найден"); if (row.status !== "completed" || !row.file_blob) problem(409, "export_not_ready", "Файл ещё не готов"); await audit(actor, "report.export.download", id, { format: row.export_format, sizeBytes: row.file_size, sha256: row.file_sha256 }); return { body: row.file_blob, fileName: row.file_name, mediaType: row.media_type }; },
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
  app.get("/api/report-jobs/:id", ...requirePermission("reports.view"), route(async (req, res) => res.json({ job: await service.job(req.params.id, actorFrom(req)) })));
  app.post("/api/report-jobs/:id/cancel", ...requirePermission("reports.view"), route(async (req, res) => { await service.cancel(req.params.id, actorFrom(req)); res.json({ ok: true }); }));
  app.get("/api/report-export-jobs", ...requirePermission("reports.view"), route(async (req, res) => res.json({ items: await service.exportJobs(actorFrom(req)) })));
  app.get("/api/report-export-jobs/:id/download", ...requirePermission("reports.view"), route(async (req, res) => { const file = await service.download(req.params.id, actorFrom(req)); res.setHeader("Content-Type", file.mediaType); res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.fileName)}`); res.setHeader("Cache-Control", "private, no-store"); res.send(file.body); }));
}
