import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { resolveDefinitionApiName } from "./api-names.js";
import { normalizeBasicFieldDefinition, normalizeBasicFieldValue } from "./field-types.js";
import { writeMetadataSecurityAudit } from "./security-audit.js";
import {
  createCustomFieldBehaviorService,
  initializeCustomFieldBehaviors,
} from "./custom-field-behaviors.js";
import { evaluateExpression } from "./expressions.js";
import { redactSensitiveFieldValues } from "../permissions/data-redaction.js";

const BASIC_DATA_TYPES = new Set(["text", "long_text", "number", "money", "percent", "boolean", "date", "datetime", "select", "multi_select"]);
const DATA_TYPES = new Set([...BASIC_DATA_TYPES, "phone", "email", "url"]);
const ICON_CODES = new Set(["clipboard-list", "shield-check", "file-text", "file-heart", "heart-pulse", "stethoscope", "paw-print", "users", "user-round", "calendar-days", "list-checks", "badge-dollar-sign", "package", "truck", "flask-conical", "building-2", "tag"]);
const SYSTEM_FIELDS = Object.freeze([
  { code: "id", label: "ID", dataType: "text" },
  { code: "created_at", label: "Создано", dataType: "datetime" },
  { code: "updated_at", label: "Обновлено", dataType: "datetime" },
  { code: "created_by", label: "Создал", dataType: "actor" },
  { code: "position", label: "Позиция", dataType: "number" },
]);

const requireClinicId = (value) => {
  if (!Number.isSafeInteger(value) || value < 1) throw new TypeError("clinicId must be a positive integer");
  return value;
};
const requireUuid = (value, name = "id") => {
  const id = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw new TypeError(`${name} must be a UUID`);
  return id;
};
const requireText = (value, name, maximum = 120) => {
  const text = String(value || "").trim();
  if (!text || text.length > maximum) throw new TypeError(`${name} must contain 1-${maximum} characters`);
  return text;
};
const optionalText = (value, name, maximum = 2000) => {
  const text = String(value || "").trim();
  if (text.length > maximum) throw new TypeError(`${name} must contain no more than ${maximum} characters`);
  return text;
};
const parseJson = (value, fallback = {}) => {
  try { return JSON.parse(value || "{}"); } catch { return fallback; }
};
const boolean = (value) => value === 1 || value === true;
const requireIcon = (value) => {
  const code = String(value || "clipboard-list").trim().toLowerCase();
  if (!ICON_CODES.has(code)) throw new TypeError("Выберите иконку из встроенного набора");
  return code;
};

function mapObject(row) {
  if (!row) return null;
  return {
    id: row.id, code: row.code, singularLabel: row.singular_label, pluralLabel: row.plural_label,
    icon: row.icon, description: row.description, status: row.status,
    fieldsCount: Number(row.fields_count || 0),
    relationsCount: Number(row.relations_count || 0),
    createdAt: row.created_at, updatedAt: row.updated_at,
  };
}

function mapField(row) {
  return {
    id: row.id, code: row.code, label: row.label, description: row.description,
    dataType: row.data_type, cardinality: row.cardinality, valueSource: row.value_source,
    validation: parseJson(row.validation_json), isRequired: boolean(row.is_required),
    isUnique: boolean(row.is_unique), isProtected: boolean(row.is_protected), isSensitive: boolean(row.is_sensitive), status: row.status,
  };
}

function expressionFieldCodes(expression, result = new Set()) {
  if (!expression || typeof expression !== "object") return result;
  if (expression.kind === "field" && expression.code) result.add(String(expression.code));
  for (const arg of Array.isArray(expression.args) ? expression.args : []) expressionFieldCodes(arg, result);
  return result;
}

function expressionTargetFieldCodes(expression, result = new Set()) {
  if (!expression || typeof expression !== "object") return result;
  if (expression.kind === "targetField" && expression.code) result.add(String(expression.code));
  for (const arg of Array.isArray(expression.args) ? expression.args : []) expressionTargetFieldCodes(arg, result);
  return result;
}

function serializeValue(field, value) {
  if (value === undefined || value === null || value === "") {
    if (field.isRequired) throw new TypeError(`Поле «${field.label}» обязательно`);
    return null;
  }
  let normalized;
  if (BASIC_DATA_TYPES.has(field.dataType)) normalized = normalizeBasicFieldValue(field.dataType, value, field.validation, { allowNull: !field.isRequired });
  else {
    normalized = String(value).trim();
    if (!normalized || normalized.length > 2000) throw new TypeError(`Некорректное значение поля «${field.label}»`);
    if (field.dataType === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new TypeError(`Поле «${field.label}» должно содержать email`);
    if (field.dataType === "url") { try { new URL(normalized); } catch { throw new TypeError(`Поле «${field.label}» должно содержать ссылку`); } }
  }
  const slots = { text: null, number: null, bool: null, date: null, datetime: null, json: null };
  if (["text", "long_text", "phone", "email", "url", "select"].includes(field.dataType)) slots.text = String(normalized);
  else if (["number", "money", "percent"].includes(field.dataType)) slots.number = String(normalized);
  else if (field.dataType === "boolean") slots.bool = normalized ? 1 : 0;
  else if (field.dataType === "date") slots.date = normalized;
  else if (field.dataType === "datetime") slots.datetime = normalized;
  else slots.json = JSON.stringify(normalized);
  return slots;
}

function deserializeValue(row) {
  if (row.value_text !== null) return row.value_text;
  if (row.value_number !== null) return row.value_number;
  if (row.value_boolean !== null) return row.value_boolean === 1;
  if (row.value_date !== null) return row.value_date;
  if (row.value_datetime !== null) return row.value_datetime;
  if (row.value_json !== null) return parseJson(row.value_json, null);
  return null;
}

async function schemaVersion(db, clinicId) {
  const row = await db.get("SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?", [clinicId]);
  return Number(row?.current_version || 0);
}

export async function initializeCustomObjects(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS custom_object_records (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      object_definition_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'deactivated')),
      position INTEGER NOT NULL DEFAULT 0,
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, object_definition_id) REFERENCES object_definitions(clinic_id, id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_custom_records_list ON custom_object_records(clinic_id, object_definition_id, status, position, created_at);

    CREATE TABLE IF NOT EXISTS custom_object_record_values (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      record_id TEXT NOT NULL,
      field_definition_id TEXT NOT NULL,
      value_text TEXT,
      value_number TEXT,
      value_boolean INTEGER CHECK(value_boolean IN (0, 1)),
      value_date TEXT,
      value_datetime TEXT,
      value_json TEXT CHECK(value_json IS NULL OR json_valid(value_json)),
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(record_id, field_definition_id),
      FOREIGN KEY(clinic_id, record_id) REFERENCES custom_object_records(clinic_id, id) ON DELETE RESTRICT,
      FOREIGN KEY(clinic_id, field_definition_id) REFERENCES field_definitions(clinic_id, id) ON DELETE RESTRICT,
      CHECK((value_text IS NOT NULL) + (value_number IS NOT NULL) + (value_boolean IS NOT NULL) +
        (value_date IS NOT NULL) + (value_datetime IS NOT NULL) + (value_json IS NOT NULL) = 1)
    );
    CREATE INDEX IF NOT EXISTS idx_custom_values_field ON custom_object_record_values(clinic_id, field_definition_id, record_id);

    CREATE TABLE IF NOT EXISTS custom_object_role_permissions (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      object_definition_id TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES clinic_roles(id) ON DELETE CASCADE,
      can_view INTEGER NOT NULL DEFAULT 0 CHECK(can_view IN (0,1)),
      can_create INTEGER NOT NULL DEFAULT 0 CHECK(can_create IN (0,1)),
      can_update INTEGER NOT NULL DEFAULT 0 CHECK(can_update IN (0,1)),
      can_deactivate INTEGER NOT NULL DEFAULT 0 CHECK(can_deactivate IN (0,1)),
      can_export INTEGER NOT NULL DEFAULT 0 CHECK(can_export IN (0,1)),
      PRIMARY KEY(clinic_id, object_definition_id, role_id),
      FOREIGN KEY(clinic_id, object_definition_id) REFERENCES object_definitions(clinic_id, id) ON DELETE RESTRICT
    );
    CREATE TABLE IF NOT EXISTS custom_field_role_permissions (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      field_definition_id TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES clinic_roles(id) ON DELETE CASCADE,
      can_view INTEGER NOT NULL DEFAULT 0 CHECK(can_view IN (0,1)),
      can_update INTEGER NOT NULL DEFAULT 0 CHECK(can_update IN (0,1)),
      PRIMARY KEY(clinic_id, field_definition_id, role_id),
      FOREIGN KEY(clinic_id, field_definition_id) REFERENCES field_definitions(clinic_id, id) ON DELETE RESTRICT
    );
    CREATE TABLE IF NOT EXISTS record_access_policies (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      object_definition_id TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES clinic_roles(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled = 0),
      policy_mode TEXT NOT NULL DEFAULT 'all' CHECK(policy_mode = 'all'),
      prepared_owner_field_code TEXT,
      prepared_branch_field_code TEXT,
      prepared_team_field_code TEXT,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(clinic_id, object_definition_id, role_id),
      FOREIGN KEY(clinic_id, object_definition_id) REFERENCES object_definitions(clinic_id, id) ON DELETE RESTRICT
    );

    CREATE TRIGGER IF NOT EXISTS trg_custom_records_no_delete BEFORE DELETE ON custom_object_records BEGIN
      SELECT RAISE(ABORT, 'custom records cannot be physically deleted');
    END;
    DROP TRIGGER IF EXISTS trg_custom_values_no_delete;
    CREATE TRIGGER IF NOT EXISTS trg_custom_object_definition_lifecycle BEFORE UPDATE OF status ON object_definitions
    WHEN OLD.definition_type = 'custom' AND (
      (OLD.status = 'destroyed' AND NEW.status <> 'destroyed') OR
      (OLD.status = 'active' AND NEW.status NOT IN ('active','deactivated')) OR
      (OLD.status = 'deactivated' AND NEW.status NOT IN ('deactivated','active','destroyed'))
    ) BEGIN SELECT RAISE(ABORT, 'custom object lifecycle transition is invalid'); END;
    CREATE TRIGGER IF NOT EXISTS trg_custom_object_definition_no_delete BEFORE DELETE ON object_definitions
    WHEN OLD.definition_type = 'custom' BEGIN SELECT RAISE(ABORT, 'custom object definitions cannot be physically deleted'); END;
  `);
  const objectPermissionColumns = new Set((await db.all("PRAGMA table_info(custom_object_role_permissions)")).map((row) => row.name));
  if (!objectPermissionColumns.has("can_restore")) await db.exec("ALTER TABLE custom_object_role_permissions ADD COLUMN can_restore INTEGER NOT NULL DEFAULT 0 CHECK(can_restore IN (0,1))");
  if (!objectPermissionColumns.has("can_destroy")) await db.exec("ALTER TABLE custom_object_role_permissions ADD COLUMN can_destroy INTEGER NOT NULL DEFAULT 0 CHECK(can_destroy IN (0,1))");
  const fieldColumns = new Set((await db.all("PRAGMA table_info(field_definitions)")).map((row) => row.name));
  if (!fieldColumns.has("is_sensitive")) await db.exec("ALTER TABLE field_definitions ADD COLUMN is_sensitive INTEGER NOT NULL DEFAULT 0 CHECK(is_sensitive IN (0,1))");
  await initializeCustomFieldBehaviors(db);
}

export function createCustomObjectService(db) {
  const impactSecret = crypto.randomBytes(32);
  const behaviorService = createCustomFieldBehaviorService(db);
  let recordEventPublisher = async () => {};

  async function roleIdForMembership(clinicId, membershipId) {
    const row = await db.get(`SELECT mra.role_id AS roleId FROM membership_role_assignments mra
      JOIN clinic_roles cr ON cr.id = mra.role_id AND cr.clinic_id = ? AND cr.status = 'active'
      WHERE mra.membership_id = ? ORDER BY cr.is_system DESC, cr.id LIMIT 1`, [clinicId, membershipId]);
    return row?.roleId || null;
  }

  async function access(clinicId, objectId, actor) {
    if (actor?.role === "clinic_owner") return { view: true, create: true, update: true, deactivate: true, restore: true, destroy: true, export: true, manage: true, roleId: await roleIdForMembership(clinicId, actor.membershipId), source: "owner" };
    const roleId = actor?.roleId || await roleIdForMembership(clinicId, actor?.membershipId);
    const row = roleId ? await db.get(`SELECT can_view, can_create, can_update, can_deactivate, can_restore, can_destroy, can_export
      FROM custom_object_role_permissions WHERE clinic_id = ? AND object_definition_id = ? AND role_id = ?`, [clinicId, objectId, roleId]) : null;
    if (row) return { view: boolean(row.can_view), create: boolean(row.can_create), update: boolean(row.can_update), deactivate: boolean(row.can_deactivate), restore: boolean(row.can_restore), destroy: boolean(row.can_destroy), export: boolean(row.can_export), manage: false, roleId, source: "object" };
    const defaults = roleId ? await db.get(`SELECT can_view, can_create, can_update, can_deactivate, can_restore, can_destroy
      FROM role_object_defaults WHERE clinic_id = ? AND role_id = ?`, [clinicId, roleId]) : null;
    return { view: boolean(defaults?.can_view), create: boolean(defaults?.can_create), update: boolean(defaults?.can_update), deactivate: boolean(defaults?.can_deactivate), restore: boolean(defaults?.can_restore), destroy: boolean(defaults?.can_destroy), export: false, manage: false, roleId, source: "global" };
  }

  const canViewSensitive = (actor) => actor?.role === "clinic_owner" || actor?.permissions?.includes("sensitive_fields.view");
  const systemTargetPermission = (code) =>
    code === "client" ? "clients.view" : code === "pet" ? "pets.view" : code === "appointment" ? "appointments.view" : null;

  async function canViewTarget(clinicId, targetCode, actor, fieldCode = null) {
    const systemPermission = systemTargetPermission(targetCode);
    if (systemPermission) return actor?.role === "clinic_owner" || actor?.permissions?.includes(systemPermission);
    const target = await objectByCode(clinicId, targetCode);
    if (!target || !(await access(clinicId, target.id, actor)).view) return false;
    if (!fieldCode) return true;
    return (await visibleFields(clinicId, target.id, actor)).some((field) => field.code === fieldCode && !field.isMasked);
  }

  async function buildExpressionContext(clinicId, actor) {
    let branchId = actor?.branchId || null;
    if (!branchId) {
      const branch = await db.get(`SELECT b.id FROM clinic_branches b JOIN clinics c ON c.subdomain=b.subdomain
        WHERE c.id=? AND b.status='active' ORDER BY b.id LIMIT 1`, [clinicId]);
      branchId = branch?.id || null;
    }
    return { currentUserId: String(actor?.membershipId || ""), currentBranchId: branchId, today: new Date().toISOString().slice(0, 10), now: new Date().toISOString() };
  }

  async function visibleFields(clinicId, objectId, actor, mode = "view") {
    const rows = await db.all(`SELECT * FROM field_definitions WHERE clinic_id = ? AND object_definition_id = ? AND status = 'active' ORDER BY is_protected DESC, created_at, code`, [clinicId, objectId]);
    if (actor?.role === "clinic_owner" || actor?.roleCode === "owner") return rows.map(mapField).map((field) => ({ ...field, isMasked: false }));
    const roleId = actor?.roleId || await roleIdForMembership(clinicId, actor?.membershipId);
    if (!roleId) return [];
    const objectAccess = await access(clinicId, objectId, actor);
    const grants = await db.all(`SELECT field_definition_id, can_view, can_update FROM custom_field_role_permissions WHERE clinic_id = ? AND role_id = ?`, [clinicId, roleId]);
    const byId = new Map(grants.map((row) => [row.field_definition_id, row]));
    const inherited = objectAccess.source === "global" && boolean(objectAccess[mode === "update" ? "update" : "view"]);
    return rows.filter((row) => {
      const grant = byId.get(row.id);
      return grant ? boolean(grant[mode === "update" ? "can_update" : "can_view"]) : inherited;
    }).map(mapField).map((field) => ({ ...field, isMasked: field.isSensitive && !canViewSensitive(actor) }));
  }

  async function canReadRollup(clinicId, config, actor) {
    const target = await db.get("SELECT code FROM object_definitions WHERE clinic_id=? AND id=? AND status='active'", [clinicId, config.targetObjectId]);
    if (!target || !(await canViewTarget(clinicId, target.code, actor, config.targetFieldCode))) return false;
    const field = await db.get("SELECT is_sensitive FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code=? AND status='active'", [clinicId, config.targetObjectId, config.targetFieldCode]);
    return !boolean(field?.is_sensitive) || canViewSensitive(actor);
  }

  async function objectByCode(clinicId, code, { includeInactive = false } = {}) {
    const row = await db.get(`SELECT * FROM object_definitions WHERE clinic_id = ? AND code = ? ${includeInactive ? "" : "AND status = 'active'"}`, [clinicId, String(code || "").trim().toLowerCase()]);
    return mapObject(row);
  }

  async function relatedDefaultValue(clinicId, relation, targetId, fieldCode, actor) {
    if (!targetId) return null;
    if (!(await canViewTarget(clinicId, relation.targetObjectCode, actor, fieldCode))) return null;
    if (relation.targetObjectCode === "client" && ["full_name", "status"].includes(fieldCode)) {
      const row = await db.get(`SELECT ${fieldCode} AS value FROM clients WHERE clinic_id=? AND id=? AND status='active'`, [clinicId, Number(targetId)]);
      return row?.value ?? null;
    }
    if (relation.targetObjectCode === "pet" && ["alias", "type", "breed", "status"].includes(fieldCode)) {
      const row = await db.get(`SELECT ${fieldCode} AS value FROM pets WHERE clinic_id=? AND id=? AND status='active'`, [clinicId, Number(targetId)]);
      return row?.value ?? null;
    }
    const targetObject = await db.get("SELECT id FROM object_definitions WHERE clinic_id=? AND code=? AND definition_type='custom' AND status='active'", [clinicId, relation.targetObjectCode]);
    if (!targetObject) return null;
    const targetField = await db.get("SELECT id FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code=? AND status='active'", [clinicId, targetObject.id, fieldCode]);
    if (!targetField) return null;
    const value = await db.get("SELECT * FROM custom_object_record_values WHERE clinic_id=? AND record_id=? AND field_definition_id=?", [clinicId, String(targetId), targetField.id]);
    return value ? deserializeValue(value) : null;
  }

  async function installField(tx, clinicId, objectId, input) {
    const id = crypto.randomUUID();
    const code = resolveDefinitionApiName(input, "field");
    const dataType = String(input.dataType || "text");
    if (!DATA_TYPES.has(dataType)) throw new TypeError(`unsupported custom field type: ${dataType}`);
    const valueSource = ["formula", "rollup"].includes(input.valueSource)
      ? input.valueSource
      : ["select", "multi_select"].includes(dataType) ? "dictionary" : "manual";
    if (valueSource === "rollup" && !["number", "money", "percent", "date", "datetime"].includes(dataType)) {
      throw new TypeError("rollup fields must use number, money, percent, date or datetime");
    }
    const normalized = BASIC_DATA_TYPES.has(dataType)
      ? normalizeBasicFieldDefinition({ dataType, cardinality: input.cardinality, defaultConfig: ["formula", "rollup"].includes(valueSource) ? { kind: "none" } : input.defaultConfig, validation: input.validation })
      : { cardinality: "one", defaultConfig: { kind: "none" }, validation: {} };
    await tx.run(`INSERT INTO field_definitions
      (id, clinic_id, object_definition_id, code, label, description, data_type, value_source, cardinality,
       default_config_json, validation_json, is_required, is_unique, is_protected, is_sensitive, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'active')`, [id, clinicId, objectId, code,
      requireText(input.label, "field.label"), optionalText(input.description, "field.description"), dataType,
      valueSource, normalized.cardinality,
      JSON.stringify(normalized.defaultConfig), JSON.stringify(normalized.validation), input.isRequired === true ? 1 : 0, input.isUnique === true ? 1 : 0, input.isSensitive === true ? 1 : 0]);
    if (input.isUnique === true) await tx.run("INSERT INTO custom_field_behaviors (clinic_id, field_definition_id, is_indexed) VALUES (?, ?, 1)", [clinicId, id]);
    return id;
  }

  async function installRelation(tx, clinicId, objectId, objectCode, input) {
    const target = await tx.get("SELECT id, code, singular_label, plural_label FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'", [clinicId, String(input.targetObjectCode || "").trim().toLowerCase()]);
    if (!target) throw new TypeError("relation target object was not found");
    const code = resolveDefinitionApiName(input, "field");
    const relationId = crypto.randomUUID();
    await tx.run(`INSERT INTO relation_definitions
      (id, clinic_id, code, source_object_definition_id, target_object_definition_id, source_label, target_label, cardinality, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'many_to_one', 'active')`, [relationId, clinicId, `${objectCode}_${code}`, objectId, target.id,
      requireText(input.label, "relation.label"), input.reverseLabel ? requireText(input.reverseLabel, "relation.reverseLabel") : target.plural_label]);
    await tx.run(`INSERT INTO field_definitions
      (id, clinic_id, object_definition_id, code, label, description, data_type, value_source, cardinality,
       default_config_json, validation_json, is_required, is_unique, is_protected, status)
      VALUES (?, ?, ?, ?, ?, ?, 'relation', 'relation', 'one', '{"kind":"none"}', '{}', ?, 0, 0, 'active')`,
      [crypto.randomUUID(), clinicId, objectId, code, requireText(input.label, "relation.label"), optionalText(input.description, "relation.description"), input.isRequired === true ? 1 : 0]);
    return relationId;
  }

  async function installSystemFields(tx, clinicId, objectId) {
    for (const field of SYSTEM_FIELDS) {
      await tx.run(`INSERT INTO field_definitions
        (id, clinic_id, object_definition_id, code, label, data_type, value_source, cardinality,
         default_config_json, validation_json, is_required, is_unique, is_protected, status)
        VALUES (?, ?, ?, ?, ?, ?, 'system', 'one', '{"kind":"none"}', '{}', 0, 0, 1, 'active')`,
        [crypto.randomUUID(), clinicId, objectId, field.code, field.label, field.dataType]);
    }
  }

  async function installDefaults(tx, clinicId, objectId, membershipId) {
    const ownerRole = await tx.get("SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = 'owner' AND status = 'active'", [clinicId]);
    if (ownerRole) await tx.run(`INSERT OR REPLACE INTO custom_object_role_permissions
      (clinic_id, object_definition_id, role_id, can_view, can_create, can_update, can_deactivate, can_export) VALUES (?, ?, ?, 1,1,1,1,1)`, [clinicId, objectId, ownerRole.id]);
    const viewId = crypto.randomUUID();
    const fields = await tx.all("SELECT code FROM field_definitions WHERE clinic_id = ? AND object_definition_id = ? AND status = 'active' ORDER BY is_protected, created_at LIMIT 8", [clinicId, objectId]);
    await tx.run(`INSERT INTO view_definitions
      (id, clinic_id, object_definition_id, owner_membership_id, name, view_type, visibility, status, columns_json, filters_json, sorts_json, group_json, renderer_config_json)
      VALUES (?, ?, ?, ?, 'Все записи', 'table', 'shared', 'active', ?, '[]', '[]', '{}', '{}')`,
      [viewId, clinicId, objectId, membershipId, JSON.stringify(fields.map((field, index) => ({ fieldCode: field.code, order: index, width: 180, visible: !["id"].includes(field.code), frozen: "none" })))],
    );
    const layoutId = crypto.randomUUID();
    const tabId = crypto.randomUUID();
    await tx.run(`INSERT INTO layout_definitions (id, clinic_id, object_definition_id, owner_membership_id, name, scope, status, is_system)
      VALUES (?, ?, ?, ?, 'Основная карточка', 'global', 'published', 0)`, [layoutId, clinicId, objectId, membershipId]);
    await tx.run("INSERT INTO layout_tabs (id, clinic_id, layout_definition_id, code, label, position) VALUES (?, ?, ?, 'overview', 'Обзор', 0)", [tabId, clinicId, layoutId]);
    await tx.run(`INSERT INTO layout_widgets (id, clinic_id, layout_definition_id, layout_tab_id, code, widget_type, title, field_codes_json, settings_json, position, is_protected)
      VALUES (?, ?, ?, ?, 'main_fields', 'fields', 'Основная информация', ?, '{}', 0, 0)`, [crypto.randomUUID(), clinicId, layoutId, tabId, JSON.stringify(fields.filter((field) => !["id", "created_at", "updated_at"].includes(field.code)).map((field) => field.code))]);
  }

  return Object.freeze({
    setRecordEventPublisher(publisher) {
      recordEventPublisher = typeof publisher === "function" ? publisher : async () => {};
    },
    async listObjects(clinicId, actor, { includeInactive = false } = {}) {
      const tenantId = requireClinicId(clinicId);
      const rows = await db.all(`SELECT o.*,
        (SELECT COUNT(*) FROM field_definitions f WHERE f.clinic_id = o.clinic_id AND f.object_definition_id = o.id AND f.status = 'active') as fields_count,
        (SELECT COUNT(*) FROM relation_definitions r WHERE r.clinic_id = o.clinic_id AND r.source_object_definition_id = o.id AND r.status = 'active') as relations_count
        FROM object_definitions o WHERE o.clinic_id = ? AND o.definition_type = 'custom' AND o.status <> 'destroyed' ${includeInactive ? "" : "AND o.status = 'active'"} ORDER BY o.plural_label, o.code LIMIT 500`, [tenantId]);
      const items = [];
      for (const row of rows) {
        const permissions = await access(tenantId, row.id, actor);
        if (permissions.view || permissions.manage) items.push({ ...mapObject(row), permissions });
      }
      return items;
    },

    async schema(clinicId, code, actor, { includeInactive = false } = {}) {
      const object = await objectByCode(requireClinicId(clinicId), code, { includeInactive });
      if (!object) return null;
      const permissions = await access(clinicId, object.id, actor);
      if (!permissions.view && !permissions.manage) return { forbidden: true, object };
      const rawFields = await visibleFields(clinicId, object.id, actor);
      const behaviorByCode = await behaviorService.list(clinicId, object.id);
      const visibleCodes = new Set(rawFields.filter((field) => !field.isMasked).map((field) => field.code));
      const fields = rawFields
        .filter((field) => field.valueSource !== "formula" || [...expressionFieldCodes(behaviorByCode[field.code]?.formulaExpression)].every((dependency) => visibleCodes.has(dependency)))
        .map((field) => ({ ...field, behavior: behaviorByCode[field.code] }));
      const relationRows = await db.all(`SELECT r.id, r.code, r.source_label AS label, r.cardinality,
        target.code AS targetObjectCode, target.singular_label AS targetLabel
        FROM relation_definitions r JOIN object_definitions target ON target.clinic_id = r.clinic_id AND target.id = r.target_object_definition_id
        WHERE r.clinic_id = ? AND r.source_object_definition_id = ? AND r.status = 'active' ORDER BY r.source_label`, [clinicId, object.id]);
      const finalVisibleCodes = new Set(fields.map((field) => field.code));
      const relations = relationRows.map((relation) => ({ ...relation, code: relation.code.startsWith(`${object.code}_`) ? relation.code.slice(object.code.length + 1) : relation.code })).filter((relation) => finalVisibleCodes.has(relation.code));
      return { object, fields, relations, permissions };
    },

    async writableSchema(clinicId, code, actor) {
      const schema = await this.schema(clinicId, code, actor);
      if (!schema || schema.forbidden) return schema;
      const writable = await visibleFields(clinicId, schema.object.id, actor, "update");
      const writableIds = new Set(writable.map((field) => field.id));
      return { ...schema, fields: schema.fields.filter((field) => writableIds.has(field.id)) };
    },

    async createObject(clinicId, input, actor, auditContext) {
      const tenantId = requireClinicId(clinicId);
      const id = crypto.randomUUID();
      const code = resolveDefinitionApiName(input, "object");
      const fields = Array.isArray(input.fields) ? input.fields : [];
      const relations = Array.isArray(input.relations) ? input.relations : [];
      await withTransaction(db, async (tx) => {
        await tx.run(`INSERT INTO object_definitions
          (id, clinic_id, definition_type, code, singular_label, plural_label, icon, description, is_protected, status)
          VALUES (?, ?, 'custom', ?, ?, ?, ?, ?, 0, 'active')`, [id, tenantId, code,
          requireText(input.singularLabel, "singularLabel"), requireText(input.pluralLabel, "pluralLabel"),
          requireIcon(input.icon), optionalText(input.description, "description")]);
        await installSystemFields(tx, tenantId, id);
        for (const field of fields) await installField(tx, tenantId, id, field);
        for (const relation of relations) await installRelation(tx, tenantId, id, code, relation);
        for (const field of fields) {
          if (field.behavior || ["formula", "rollup"].includes(field.valueSource)) {
            await behaviorService.save(tenantId, id, resolveDefinitionApiName(field, "field"), {
              ...(field.behavior || {}),
              formulaExpression: field.formulaExpression ?? field.behavior?.formulaExpression,
              rollupConfig: field.rollupConfig ?? field.behavior?.rollupConfig,
            });
          }
        }
        await installDefaults(tx, tenantId, id, actor.membershipId);
        await writeMetadataSecurityAudit(tx, { context: auditContext, action: "create", entityType: "metadata_custom_object", entityId: id,
          schemaVersion: await schemaVersion(tx, tenantId), after: { id, code, fieldCount: fields.length, relationCount: relations.length } });
      });
      return objectByCode(tenantId, code);
    },

    async addField(clinicId, code, input, actor, auditContext) {
      const object = await objectByCode(requireClinicId(clinicId), code);
      if (!object) return null;
      const permissions = await access(clinicId, object.id, actor);
      if (!permissions.manage) return { forbidden: true };
      let id;
      await withTransaction(db, async (tx) => {
        id = await installField(tx, clinicId, object.id, input);
        if (input.behavior || ["formula", "rollup"].includes(input.valueSource)) {
          await behaviorService.save(clinicId, object.id, resolveDefinitionApiName(input, "field"), {
            ...(input.behavior || {}),
            formulaExpression: input.formulaExpression ?? input.behavior?.formulaExpression,
            rollupConfig: input.rollupConfig ?? input.behavior?.rollupConfig,
          });
        }
        await writeMetadataSecurityAudit(tx, { context: auditContext, action: "create", entityType: "metadata_custom_field", entityId: id, schemaVersion: await schemaVersion(tx, clinicId), after: { objectId: object.id, code: input.code } });
      });
      return mapField(await db.get("SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?", [clinicId, id]));
    },

    async addRelation(clinicId, code, input, actor, auditContext) {
      const object = await objectByCode(requireClinicId(clinicId), code);
      if (!object) return null;
      if (!(await access(clinicId, object.id, actor)).manage) return { forbidden: true };
      let id;
      await withTransaction(db, async (tx) => {
        id = await installRelation(tx, clinicId, object.id, object.code, input);
        await writeMetadataSecurityAudit(tx, { context: auditContext, action: "create", entityType: "metadata_custom_relation", entityId: id, schemaVersion: await schemaVersion(tx, clinicId), after: { objectId: object.id, targetObjectCode: input.targetObjectCode } });
      });
      return { id };
    },

    async listRecords(clinicId, code, actor, { search = "", status = "active", limit = 100, offset = 0 } = {}) {
      const schema = await this.schema(clinicId, code, actor);
      if (!schema || schema.forbidden) return schema;
      if (!schema.permissions.view) return { forbidden: true, object: schema.object };
      const safeLimit = Math.min(Math.max(Number(limit) || 100, 1), 200);
      const safeOffset = Math.max(Number(offset) || 0, 0);
      const records = await db.all(`SELECT * FROM custom_object_records WHERE clinic_id = ? AND object_definition_id = ? AND status = ? ORDER BY position, created_at DESC LIMIT ? OFFSET ?`, [clinicId, schema.object.id, status === "deactivated" ? "deactivated" : "active", safeLimit, safeOffset]);
      const ids = records.map((record) => record.id);
      const values = ids.length ? await db.all(`SELECT v.* FROM custom_object_record_values v WHERE v.clinic_id = ? AND v.record_id IN (${ids.map(() => "?").join(",")})`, [clinicId, ...ids]) : [];
      const visibleIds = new Set(schema.fields.map((field) => field.id));
      const byRecord = new Map(records.map((record) => [record.id, {}]));
      for (const row of values) if (visibleIds.has(row.field_definition_id)) byRecord.get(row.record_id)[schema.fields.find((field) => field.id === row.field_definition_id).code] = deserializeValue(row);
      const relationValues = ids.length ? await db.all(`SELECT rv.source_record_id, rv.relation_definition_id, rv.target_record_id FROM relation_values rv WHERE rv.clinic_id = ? AND rv.source_record_id IN (${ids.map(() => "?").join(",")}) AND rv.status = 'active'`, [clinicId, ...ids]) : [];
      const relationByRecord = new Map(records.map((record) => [record.id, {}]));
      const relationCodes = new Map(schema.relations.map((relation) => [relation.id, relation.code]));
      for (const row of relationValues) if (relationCodes.has(row.relation_definition_id)) relationByRecord.get(row.source_record_id)[relationCodes.get(row.relation_definition_id)] = row.target_record_id;
      let items = records.map((record) => ({ id: record.id, status: record.status, position: record.position, createdAt: record.created_at, updatedAt: record.updated_at, values: byRecord.get(record.id), relations: relationByRecord.get(record.id) }));
      const behaviorByCode = Object.fromEntries(schema.fields.map((field) => [field.code, field.behavior]));
      const schemaFieldCodes = new Set(schema.fields.map((field) => field.code));
      const expressionContext = await buildExpressionContext(clinicId, actor);
      for (const item of items) {
        if (schemaFieldCodes.has("id")) item.values.id = item.id;
        if (schemaFieldCodes.has("created_at")) item.values.created_at = item.createdAt;
        if (schemaFieldCodes.has("updated_at")) item.values.updated_at = item.updatedAt;
        if (schemaFieldCodes.has("position")) item.values.position = item.position;
        const computed = await behaviorService.computeRecord(clinicId, schema.object.id, item.id, schema.fields, behaviorByCode, item.values, expressionContext, { canReadRelatedField: (config) => canReadRollup(clinicId, config, actor) });
        item.values = computed.values;
        item.explanations = computed.explanations;
        item.fieldStates = behaviorService.evaluateForm(schema.fields, behaviorByCode, item.values, expressionContext).states;
        item.values = redactSensitiveFieldValues(item.values, schema.fields, canViewSensitive(actor));
        for (const field of schema.fields) if (field.isMasked && item.fieldStates[field.code]) item.fieldStates[field.code].defaultValue = null;
      }
      const query = String(search || "").trim().toLocaleLowerCase("ru");
      if (query) items = items.filter((item) => Object.values(item.values).some((value) => String(value ?? "").toLocaleLowerCase("ru").includes(query)));
      return { ...schema, items, limit: safeLimit, offset: safeOffset };
    },

    async getRecord(clinicId, code, recordId, actor) {
      const result = await this.listRecords(clinicId, code, actor, { status: "active", limit: 200 });
      if (!result || result.forbidden) return result;
      let record = result.items.find((item) => item.id === recordId);
      if (!record) {
        const archived = await this.listRecords(clinicId, code, actor, { status: "deactivated", limit: 200 });
        record = archived?.items?.find((item) => item.id === recordId);
      }
      return record ? { object: result.object, fields: result.fields, relations: result.relations, permissions: result.permissions, record } : null;
    },

    async saveRecord(clinicId, code, recordId, input, actor, auditContext) {
      const schema = await this.schema(requireClinicId(clinicId), code, actor);
      if (!schema || schema.forbidden) return schema;
      const isCreate = !recordId;
      if (!(isCreate ? schema.permissions.create : schema.permissions.update)) return { forbidden: true };
      const writable = await visibleFields(clinicId, schema.object.id, actor, "update");
      const writableByCode = new Map(writable.filter((field) => !field.isProtected && !["relation", "formula", "rollup"].includes(field.valueSource)).map((field) => [field.code, field]));
      const values = { ...(input?.values && typeof input.values === "object" ? input.values : {}) };
      const providedCodes = new Set(Object.keys(values));
      const unknown = Object.keys(values).find((key) => !writableByCode.has(key));
      if (unknown) throw new TypeError(`Поле недоступно для записи: ${unknown}`);
      const previous = !isCreate ? await this.getRecord(clinicId, code, recordId, actor) : null;
      const behaviorByCode = Object.fromEntries(schema.fields.map((field) => [field.code, field.behavior]));
      const expressionContext = await buildExpressionContext(clinicId, actor);
      let evaluated = behaviorService.evaluateForm(schema.fields, behaviorByCode, { ...(previous?.record?.values || {}), ...values }, expressionContext);
      if (isCreate) {
        for (const field of writableByCode.values()) if (values[field.code] === undefined && evaluated.values[field.code] !== undefined && evaluated.values[field.code] !== null) values[field.code] = evaluated.values[field.code];
        for (const field of writableByCode.values()) {
          const config = field.behavior?.defaultConfig;
          if (values[field.code] !== undefined || config?.kind !== "relation_field") continue;
          const relation = schema.relations.find((item) => item.code === config.relationCode);
          const targetId = input?.relations?.[config.relationCode];
          const defaultValue = relation ? await relatedDefaultValue(clinicId, relation, targetId, config.fieldCode, actor) : null;
          if (defaultValue !== null) values[field.code] = defaultValue;
        }
        evaluated = behaviorService.evaluateForm(schema.fields, behaviorByCode, values, expressionContext);
      }
      const hiddenInput = [...providedCodes].find((fieldCode) => evaluated.states[fieldCode]?.visible === false);
      if (hiddenInput) throw new TypeError(`Скрытое условием поле недоступно для записи: ${hiddenInput}`);
      const missing = [...writableByCode.values()].find((field) => evaluated.states[field.code]?.visible && evaluated.states[field.code]?.required && (evaluated.values[field.code] === undefined || evaluated.values[field.code] === null || evaluated.values[field.code] === ""));
      if (missing) throw new TypeError(`Поле «${missing.label}» обязательно`);
      const missingRelation = schema.relations.find((relation) => evaluated.states[relation.code]?.visible && evaluated.states[relation.code]?.required && !(input?.relations?.[relation.code] || previous?.record?.relations?.[relation.code]));
      if (missingRelation) throw new TypeError(`Связь «${missingRelation.label}» обязательна`);
      for (const [fieldCode, value] of Object.entries(values)) {
        const field = schema.fields.find((item) => item.code === fieldCode);
        const filter = field?.behavior?.optionFilterExpression;
        if (!filter || !["select", "multi_select"].includes(field.dataType)) continue;
        const selected = Array.isArray(value) ? value : [value];
        const options = field.validation?.options || [];
        for (const optionCode of selected) {
          const option = options.find((item) => item.code === optionCode);
          if (!option || !evaluateExpression(filter, { fields: evaluated.values, context: expressionContext, option })) throw new TypeError(`Вариант «${option?.label || optionCode}» недоступен по условию`);
        }
      }
      const id = recordId ? requireUuid(recordId, "recordId") : crypto.randomUUID();
      await withTransaction(db, async (tx) => {
        if (isCreate) await tx.run(`INSERT INTO custom_object_records (id, clinic_id, object_definition_id, position, created_by_membership_id) VALUES (?, ?, ?, ?, ?)`, [id, clinicId, schema.object.id, Number.isSafeInteger(input.position) ? input.position : 0, actor.membershipId]);
        else {
          const record = await tx.get("SELECT id FROM custom_object_records WHERE clinic_id = ? AND object_definition_id = ? AND id = ? AND status = 'active'", [clinicId, schema.object.id, id]);
          if (!record) throw new TypeError("Запись не найдена или деактивирована");
          await tx.run("UPDATE custom_object_records SET position = ?, updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?", [Number.isSafeInteger(input.position) ? input.position : 0, clinicId, id]);
        }
        for (const [fieldCode, value] of Object.entries(values)) {
          const field = writableByCode.get(fieldCode);
          const slots = serializeValue(field, value);
          if (!slots) {
            await tx.run("DELETE FROM custom_object_record_values WHERE clinic_id = ? AND record_id = ? AND field_definition_id = ?", [clinicId, id, field.id]);
            continue;
          }
          if (field.isUnique) {
            const slot = Object.entries({ value_text: slots.text, value_number: slots.number, value_boolean: slots.bool, value_date: slots.date, value_datetime: slots.datetime, value_json: slots.json }).find(([, slotValue]) => slotValue !== null);
            const duplicate = await tx.get(`SELECT v.record_id FROM custom_object_record_values v JOIN custom_object_records r ON r.clinic_id=v.clinic_id AND r.id=v.record_id
              WHERE v.clinic_id=? AND r.object_definition_id=? AND v.field_definition_id=? AND v.${slot[0]}=? AND v.record_id<>? AND r.status='active' LIMIT 1`, [clinicId, schema.object.id, field.id, slot[1], id]);
            if (duplicate) throw new TypeError(`Значение поля «${field.label}» должно быть уникальным`);
          }
          await tx.run(`INSERT INTO custom_object_record_values
            (clinic_id, record_id, field_definition_id, value_text, value_number, value_boolean, value_date, value_datetime, value_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(record_id, field_definition_id) DO UPDATE SET value_text=excluded.value_text, value_number=excluded.value_number,
              value_boolean=excluded.value_boolean, value_date=excluded.value_date, value_datetime=excluded.value_datetime, value_json=excluded.value_json, updated_at=CURRENT_TIMESTAMP`,
            [clinicId, id, field.id, slots.text, slots.number, slots.bool, slots.date, slots.datetime, slots.json]);
        }
        for (const relation of schema.relations) {
          if (!(relation.code in (input.relations || {}))) continue;
          const targetId = input.relations[relation.code];
          await tx.run("UPDATE relation_values SET status='deactivated', deactivated_at=CURRENT_TIMESTAMP, deactivated_by_account_id=? WHERE clinic_id=? AND relation_definition_id=? AND source_record_id=? AND status='active'", [actor.accountId || null, clinicId, relation.id, id]);
          if (targetId) {
            if (!(await canViewTarget(clinicId, relation.targetObjectCode, actor))) throw new TypeError(`Связанный объект «${relation.targetLabel}» недоступен`);
            const targetObject = await tx.get("SELECT definition_type, code FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'", [clinicId, relation.targetObjectCode]);
            const target = targetObject?.definition_type === "custom"
              ? await tx.get("SELECT id FROM custom_object_records WHERE clinic_id = ? AND id = ? AND status='active'", [clinicId, String(targetId)])
              : relation.targetObjectCode === "client" ? await tx.get("SELECT id FROM clients WHERE clinic_id = ? AND id = ? AND status='active'", [clinicId, Number(targetId)])
                : relation.targetObjectCode === "pet" ? await tx.get("SELECT id FROM pets WHERE clinic_id = ? AND id = ? AND status='active'", [clinicId, Number(targetId)])
                : relation.targetObjectCode === "appointment" ? await tx.get("SELECT id FROM clinic_appointments WHERE clinic_id = ? AND id = ? AND status != 'cancelled'", [clinicId, Number(targetId)]) : null;
            if (!target) throw new TypeError(`Связанная запись «${relation.targetLabel}» не найдена в этой клинике`);
            const relationField = schema.fields.find((field) => field.code === relation.code);
            const optionFilter = relationField?.behavior?.optionFilterExpression;
            if (optionFilter) {
              const targetFields = {};
              for (const fieldCode of expressionTargetFieldCodes(optionFilter)) targetFields[fieldCode] = await relatedDefaultValue(clinicId, relation, targetId, fieldCode, actor);
              if (!evaluateExpression(optionFilter, { fields: evaluated.values, targetFields, context: expressionContext })) throw new TypeError(`Связанная запись «${relation.targetLabel}» недоступна по условию`);
            }
            await tx.run(`INSERT INTO relation_values (id, clinic_id, relation_definition_id, source_record_id, target_record_id, created_by_account_id) VALUES (?, ?, ?, ?, ?, ?)`, [crypto.randomUUID(), clinicId, relation.id, id, String(targetId), actor.accountId || null]);
          }
        }
        await writeMetadataSecurityAudit(tx, { context: auditContext, action: isCreate ? "create" : "update", entityType: `custom_record:${schema.object.code}`, entityId: id, schemaVersion: await schemaVersion(tx, clinicId), after: { id, fields: Object.keys(values) } });
      });
      const saved = await this.getRecord(clinicId, code, id, actor);
      await recordEventPublisher({
        clinicId,
        objectCode: code,
        recordId: id,
        eventId: crypto.randomUUID(),
        eventType: isCreate ? "record.created" : "record.updated",
        changedFieldCodes: Object.keys(values),
        actor,
        record: saved?.record || null,
        workflowAncestry: actor.workflowAncestry || [],
        workflowDepth: actor.workflowDepth || 0,
        correlationId: actor.correlationId || null,
      });
      return saved;
    },

    async setRecordStatus(clinicId, code, recordId, status, actor, auditContext) {
      const schema = await this.schema(requireClinicId(clinicId), code, actor);
      if (!schema || schema.forbidden) return schema;
      const next = status === "active" ? "active" : "deactivated";
      if (!(next === "active" ? schema.permissions.restore : schema.permissions.deactivate)) return { forbidden: true };
      const from = next === "active" ? "deactivated" : "active";
      const result = await db.run("UPDATE custom_object_records SET status=?, updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND object_definition_id=? AND id=? AND status=?", [next, clinicId, schema.object.id, requireUuid(recordId), from]);
      if (!result.changes) return null;
      await writeMetadataSecurityAudit(db, { context: auditContext, action: next === "active" ? "restore" : "deactivate", entityType: `custom_record:${schema.object.code}`, entityId: recordId, schemaVersion: await schemaVersion(db, clinicId), after: { status: next } });
      const saved = await this.getRecord(clinicId, code, recordId, actor);
      await recordEventPublisher({
        clinicId,
        objectCode: code,
        recordId,
        eventId: crypto.randomUUID(),
        eventType: next === "active" ? "record.restored" : "record.deactivated",
        changedFieldCodes: ["status"],
        actor,
        record: saved?.record || null,
        workflowAncestry: actor.workflowAncestry || [],
        workflowDepth: actor.workflowDepth || 0,
        correlationId: actor.correlationId || null,
      });
      return saved;
    },

    async relationOptions(clinicId, targetCode, actor, search = "", filterContext = {}) {
      const code = String(targetCode || "").trim().toLowerCase();
      if (!(await canViewTarget(clinicId, code, actor))) return [];
      const query = `%${String(search || "").trim()}%`;
      let items;
      if (code === "client") items = (await db.all("SELECT id, full_name AS label FROM clients WHERE clinic_id=? AND status='active' AND full_name LIKE ? ORDER BY full_name LIMIT 100", [clinicId, query])).map((item) => ({ ...item, id: String(item.id) }));
      else if (code === "pet") items = (await db.all("SELECT id, alias AS label FROM pets WHERE clinic_id=? AND status='active' AND alias LIKE ? ORDER BY alias LIMIT 100", [clinicId, query])).map((item) => ({ ...item, id: String(item.id) }));
      else {
        const result = await this.listRecords(clinicId, code, actor, { search, limit: 100 });
        if (!result || result.forbidden) return [];
        const primary = result.fields.find((field) => !field.isProtected && ["text", "phone", "email"].includes(field.dataType));
        items = result.items.map((item) => ({ id: item.id, label: String(item.values[primary?.code] || item.id) }));
      }
      if (filterContext.sourceCode && filterContext.fieldCode) {
        const sourceSchema = await this.schema(clinicId, filterContext.sourceCode, actor);
        const relation = sourceSchema?.relations?.find((item) => item.code === filterContext.fieldCode && item.targetObjectCode === code);
        const filter = sourceSchema?.fields?.find((field) => field.code === filterContext.fieldCode)?.behavior?.optionFilterExpression;
        if (relation && filter) {
          const context = await buildExpressionContext(clinicId, actor);
          const filtered = [];
          for (const item of items) {
            const targetFields = {};
            for (const fieldCode of expressionTargetFieldCodes(filter)) targetFields[fieldCode] = await relatedDefaultValue(clinicId, relation, item.id, fieldCode, actor);
            if (evaluateExpression(filter, { fields: filterContext.values || {}, targetFields, context })) filtered.push(item);
          }
          items = filtered;
        }
      }
      return items;
    },

    async behaviorConfiguration(clinicId, code, actor) {
      const object = await objectByCode(requireClinicId(clinicId), code);
      if (!object) return null;
      if (!(await access(clinicId, object.id, actor)).manage) return { forbidden: true };
      const fields = (await db.all("SELECT * FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY is_protected, created_at, code", [clinicId, object.id])).map(mapField);
      const behaviorByCode = await behaviorService.list(clinicId, object.id);
      const relationRows = await db.all(`SELECT r.id, r.code, source.id AS sourceObjectId, source.code AS sourceObjectCode, source.plural_label AS sourceLabel,
        target.id AS targetObjectId, target.code AS targetObjectCode, target.plural_label AS targetLabel
        FROM relation_definitions r JOIN object_definitions source ON source.clinic_id=r.clinic_id AND source.id=r.source_object_definition_id
        JOIN object_definitions target ON target.clinic_id=r.clinic_id AND target.id=r.target_object_definition_id
        WHERE r.clinic_id=? AND r.status='active' AND (r.source_object_definition_id=? OR r.target_object_definition_id=?) ORDER BY r.code`, [clinicId, object.id, object.id]);
      const relations = [];
      for (const relation of relationRows) {
        const direction = relation.sourceObjectId === object.id ? "outgoing" : "incoming";
        const targetObjectId = direction === "outgoing" ? relation.targetObjectId : relation.sourceObjectId;
        const targetFields = (await db.all("SELECT code, label, data_type AS dataType FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY label", [clinicId, targetObjectId]));
        relations.push({ ...relation, direction, targetFields });
      }
      return { object, fields: fields.map((field) => ({ ...field, behavior: behaviorByCode[field.code] })), relations };
    },

    async saveFieldBehavior(clinicId, code, fieldCode, input, actor, auditContext) {
      const object = await objectByCode(requireClinicId(clinicId), code);
      if (!object) return null;
      if (!(await access(clinicId, object.id, actor)).manage) return { forbidden: true };
      const behavior = await behaviorService.save(clinicId, object.id, String(fieldCode || "").trim().toLowerCase(), input || {});
      const field = await db.get("SELECT id FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND code=?", [clinicId, object.id, fieldCode]);
      await writeMetadataSecurityAudit(db, { context: auditContext, action: "update", entityType: "metadata_custom_field_behavior", entityId: field?.id || fieldCode, schemaVersion: await schemaVersion(db, clinicId), after: { objectId: object.id, fieldCode, isIndexed: behavior.isIndexed } });
      return behavior;
    },

    async dryRunFieldBehavior(clinicId, code, fieldCode, input, actor) {
      const object = await objectByCode(requireClinicId(clinicId), code);
      if (!object) return null;
      if (!(await access(clinicId, object.id, actor)).manage) return { forbidden: true };
      return behaviorService.dryRun(clinicId, object.id, String(fieldCode || "").trim().toLowerCase(), input || {});
    },

    async evaluateDraft(clinicId, code, input, actor) {
      const schema = await this.schema(requireClinicId(clinicId), code, actor);
      if (!schema || schema.forbidden) return schema;
      const context = await buildExpressionContext(clinicId, actor);
      const behaviorByCode = Object.fromEntries(schema.fields.map((field) => [field.code, field.behavior]));
      let values = { ...(input?.values && typeof input.values === "object" ? input.values : {}) };
      let evaluated = behaviorService.evaluateForm(schema.fields, behaviorByCode, values, context);
      values = evaluated.values;
      for (const field of schema.fields) {
        const config = field.behavior?.defaultConfig;
        if (values[field.code] !== undefined && values[field.code] !== null && values[field.code] !== "" || config?.kind !== "relation_field") continue;
        const relation = schema.relations.find((item) => item.code === config.relationCode);
        const defaultValue = relation ? await relatedDefaultValue(clinicId, relation, input?.relations?.[config.relationCode], config.fieldCode, actor) : null;
        if (defaultValue !== null) values[field.code] = defaultValue;
      }
      const computed = await behaviorService.computeRecord(clinicId, schema.object.id, input?.recordId || null, schema.fields, behaviorByCode, values, context, { canReadRelatedField: (config) => canReadRollup(clinicId, config, actor) });
      evaluated = behaviorService.evaluateForm(schema.fields, behaviorByCode, computed.values, context);
      const selectOptions = {};
      for (const field of schema.fields.filter((item) => ["select", "multi_select"].includes(item.dataType))) {
        const filter = field.behavior?.optionFilterExpression;
        selectOptions[field.code] = (field.validation?.options || []).filter((option) => !filter || evaluateExpression(filter, { fields: evaluated.values, context, option }));
      }
      return { values: evaluated.values, states: evaluated.states, explanations: computed.explanations, selectOptions };
    },

    async permissions(clinicId, code, actor) {
      const object = await objectByCode(requireClinicId(clinicId), code, { includeInactive: true });
      if (!object) return null;
      if (!(await access(clinicId, object.id, actor)).manage) return { forbidden: true };
      const [roles, objectGrants, fieldRows, fieldGrants] = await Promise.all([
        db.all("SELECT id, code, name FROM clinic_roles WHERE clinic_id=? AND status='active' ORDER BY name", [clinicId]),
        db.all("SELECT * FROM custom_object_role_permissions WHERE clinic_id=? AND object_definition_id=?", [clinicId, object.id]),
        db.all("SELECT * FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY is_protected DESC, label", [clinicId, object.id]),
        db.all(`SELECT p.* FROM custom_field_role_permissions p JOIN field_definitions f ON f.clinic_id=p.clinic_id AND f.id=p.field_definition_id WHERE p.clinic_id=? AND f.object_definition_id=?`, [clinicId, object.id]),
      ]);
      return {
        object,
        roles,
        objectGrants,
        fields: fieldRows.map(mapField),
        fieldGrants: fieldGrants.map((grant) => ({ ...grant, access: boolean(grant.can_update) ? "edit" : boolean(grant.can_view) ? "view" : "none" })),
        recordPolicy: { enabled: false, mode: "all", reason: "Политики уровня записи подготовлены, но отключены до формализации владельца записи, филиала и команды." },
      };
    },

    async savePermissions(clinicId, code, input, actor, auditContext) {
      const snapshot = await this.permissions(clinicId, code, actor);
      if (!snapshot || snapshot.forbidden) return snapshot;
      const roleIds = new Set(snapshot.roles.filter((role) => role.code !== "owner").map((role) => role.id));
      await withTransaction(db, async (tx) => {
        for (const grant of Array.isArray(input.objectGrants) ? input.objectGrants : []) if (roleIds.has(Number(grant.roleId))) {
          await tx.run(`INSERT INTO custom_object_role_permissions (clinic_id, object_definition_id, role_id, can_view, can_create, can_update, can_deactivate, can_restore, can_destroy, can_export)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(clinic_id, object_definition_id, role_id) DO UPDATE SET can_view=excluded.can_view, can_create=excluded.can_create, can_update=excluded.can_update, can_deactivate=excluded.can_deactivate, can_restore=excluded.can_restore, can_destroy=excluded.can_destroy, can_export=excluded.can_export`,
            [clinicId, snapshot.object.id, Number(grant.roleId), grant.canView ? 1 : 0, grant.canCreate ? 1 : 0, grant.canUpdate ? 1 : 0, grant.canDeactivate ? 1 : 0, grant.canRestore ? 1 : 0, grant.canDestroy ? 1 : 0, grant.canExport ? 1 : 0]);
        }
        const fieldIds = new Set(snapshot.fields.map((field) => field.id));
        for (const grant of Array.isArray(input.fieldGrants) ? input.fieldGrants : []) if (roleIds.has(Number(grant.roleId)) && fieldIds.has(grant.fieldId)) {
          const fieldAccess = ["none", "view", "edit"].includes(grant.access) ? grant.access : grant.canUpdate ? "edit" : grant.canView ? "view" : "none";
          await tx.run(`INSERT INTO custom_field_role_permissions (clinic_id, field_definition_id, role_id, can_view, can_update) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(clinic_id, field_definition_id, role_id) DO UPDATE SET can_view=excluded.can_view, can_update=excluded.can_update`, [clinicId, grant.fieldId, Number(grant.roleId), fieldAccess === "none" ? 0 : 1, fieldAccess === "edit" ? 1 : 0]);
        }
        await writeMetadataSecurityAudit(tx, { context: auditContext, action: "update", entityType: "metadata_custom_permissions", entityId: snapshot.object.id, schemaVersion: await schemaVersion(tx, clinicId), after: { roleCount: roleIds.size } });
      });
      return this.permissions(clinicId, code, actor);
    },

    async simulatePermissions(clinicId, roleId, actor) {
      const tenantId = requireClinicId(clinicId);
      const role = await db.get("SELECT id, code, name FROM clinic_roles WHERE clinic_id=? AND id=? AND status='active'", [tenantId, Number(roleId)]);
      if (!role) return null;
      if (actor?.role !== "clinic_owner" && !actor?.permissions?.includes("staff.manage")) return { forbidden: true };
      const permissions = (await db.all("SELECT permission FROM role_permissions WHERE role_id=?", [role.id])).map((row) => row.permission);
      const objects = await db.all("SELECT * FROM object_definitions WHERE clinic_id=? AND definition_type='custom' AND status<>'destroyed' ORDER BY plural_label", [tenantId]);
      const items = [];
      for (const row of objects) {
        const explicit = await db.get("SELECT * FROM custom_object_role_permissions WHERE clinic_id=? AND object_definition_id=? AND role_id=?", [tenantId, row.id, role.id]);
        const defaults = await db.get("SELECT * FROM role_object_defaults WHERE clinic_id=? AND role_id=?", [tenantId, role.id]);
        const effective = role.code === "owner"
          ? { view: true, create: true, update: true, deactivate: true, restore: true, destroy: true, export: true, source: "owner" }
          : explicit ? { view: boolean(explicit.can_view), create: boolean(explicit.can_create), update: boolean(explicit.can_update), deactivate: boolean(explicit.can_deactivate), restore: boolean(explicit.can_restore), destroy: boolean(explicit.can_destroy), export: boolean(explicit.can_export), source: "object" }
            : { view: boolean(defaults?.can_view), create: boolean(defaults?.can_create), update: boolean(defaults?.can_update), deactivate: boolean(defaults?.can_deactivate), restore: boolean(defaults?.can_restore), destroy: boolean(defaults?.can_destroy), export: false, source: "global" };
        const fields = await db.all("SELECT * FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY label", [tenantId, row.id]);
        const grants = new Map((await db.all("SELECT * FROM custom_field_role_permissions WHERE clinic_id=? AND role_id=?", [tenantId, role.id])).map((grant) => [grant.field_definition_id, grant]));
        items.push({ object: mapObject(row), permissions: effective, fields: fields.map((fieldRow) => {
          const field = mapField(fieldRow);
          const grant = grants.get(field.id);
          const inherited = effective.source === "global";
          const accessMode = grant ? boolean(grant.can_update) ? "edit" : boolean(grant.can_view) ? "view" : "none" : inherited && effective.update ? "edit" : inherited && effective.view ? "view" : "none";
          return { id: field.id, code: field.code, label: field.label, access: accessMode, sensitive: field.isSensitive, masked: field.isSensitive && !permissions.includes("sensitive_fields.view") && role.code !== "owner" };
        }), recordPolicy: { enabled: false, mode: "all" } });
      }
      return { role, controlPlane: Object.fromEntries(["schema.manage", "views.manage", "layouts.manage", "workflow.manage", "ai.manage", "sensitive_fields.view"].map((code) => [code, role.code === "owner" || permissions.includes(code)])), items };
    },

    async lifecycle(clinicId, code, action, input, actor, auditContext) {
      const object = await objectByCode(requireClinicId(clinicId), code, { includeInactive: true });
      if (!object) return null;
      if (!(await access(clinicId, object.id, actor)).manage) return { forbidden: true };
      if (action === "impact") {
        if (object.status !== "deactivated") throw new TypeError("Сначала деактивируйте объект");
        const counts = {
          records: Number((await db.get("SELECT COUNT(*) AS count FROM custom_object_records WHERE clinic_id=? AND object_definition_id=?", [clinicId, object.id])).count),
          values: Number((await db.get(`SELECT COUNT(*) AS count FROM custom_object_record_values v JOIN custom_object_records r ON r.clinic_id=v.clinic_id AND r.id=v.record_id WHERE r.clinic_id=? AND r.object_definition_id=?`, [clinicId, object.id])).count),
          relations: Number((await db.get("SELECT COUNT(*) AS count FROM relation_definitions WHERE clinic_id=? AND (source_object_definition_id=? OR target_object_definition_id=?) AND status<>'destroyed'", [clinicId, object.id, object.id])).count),
          views: Number((await db.get("SELECT COUNT(*) AS count FROM view_definitions WHERE clinic_id=? AND object_definition_id=? AND status<>'destroyed'", [clinicId, object.id])).count),
          layouts: Number((await db.get("SELECT COUNT(*) AS count FROM layout_definitions WHERE clinic_id=? AND object_definition_id=? AND status<>'deactivated'", [clinicId, object.id])).count),
        };
        const payload = JSON.stringify({ clinicId, objectId: object.id, updatedAt: object.updatedAt, counts });
        return { object, counts, total: Object.values(counts).reduce((sum, value) => sum + value, 0), confirmationToken: crypto.createHmac("sha256", impactSecret).update(payload).digest("hex") };
      }
      const transitions = { deactivate: ["active", "deactivated"], restore: ["deactivated", "active"], destroy: ["deactivated", "destroyed"] };
      const transition = transitions[action];
      if (!transition || object.status !== transition[0]) throw new TypeError("Недопустимый переход состояния объекта");
      let impact;
      if (action === "destroy") {
        impact = await this.lifecycle(clinicId, code, "impact", {}, actor, auditContext);
        if (!/^[0-9a-f]{64}$/.test(String(input?.confirmationToken || "")) || !crypto.timingSafeEqual(Buffer.from(input.confirmationToken), Buffer.from(impact.confirmationToken))) throw new TypeError("Impact report отсутствует или устарел");
      }
      await db.run("UPDATE object_definitions SET status=?, updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=? AND status=?", [transition[1], clinicId, object.id, transition[0]]);
      await writeMetadataSecurityAudit(db, { context: auditContext, action, entityType: "metadata_custom_object", entityId: object.id, schemaVersion: await schemaVersion(db, clinicId), before: { status: transition[0] }, after: { status: transition[1] }, impact: impact ? { counts: impact.counts, total: impact.total } : undefined });
      return objectByCode(clinicId, code, { includeInactive: true });
    },

    async exportObject(clinicId, code, actor, includeData = false) {
      const schema = await this.schema(requireClinicId(clinicId), code, actor, { includeInactive: true });
      if (!schema || schema.forbidden || (!schema.permissions.export && !schema.permissions.manage)) return { forbidden: true };
      const fields = schema.fields.filter((field) => !field.isProtected);
      const behaviorByCode = await behaviorService.list(clinicId, schema.object.id);
      const relations = await db.all(`SELECT r.code, r.source_label AS label, r.target_label AS reverseLabel, target.code AS targetObjectCode FROM relation_definitions r JOIN object_definitions target ON target.clinic_id=r.clinic_id AND target.id=r.target_object_definition_id WHERE r.clinic_id=? AND r.source_object_definition_id=? AND r.status='active'`, [clinicId, schema.object.id]);
      const envelope = { format: "heew.custom-object", version: 1, exportedAt: new Date().toISOString(), object: { code: schema.object.code, singularLabel: schema.object.singularLabel, pluralLabel: schema.object.pluralLabel, icon: schema.object.icon, description: schema.object.description }, fields: fields.filter((field) => field.valueSource !== "relation").map(({ code: fieldCode, label, description, dataType, cardinality, valueSource, validation, isRequired, isUnique, isSensitive, isMasked }) => ({ code: fieldCode, label, description, dataType, cardinality, valueSource, validation, isRequired, isUnique, isSensitive, masked: isMasked, behavior: behaviorByCode[fieldCode] })), relations: relations.map(({ code: relationCode, ...relation }) => ({ ...relation, code: relationCode.replace(`${schema.object.code}_`, "") })) };
      if (includeData) {
        const [active, deactivated] = await Promise.all([
          this.listRecords(clinicId, code, actor, { status: "active", limit: 200 }),
          this.listRecords(clinicId, code, actor, { status: "deactivated", limit: 200 }),
        ]);
        const storedCodes = new Set(fields.filter((field) => !["formula", "rollup"].includes(field.valueSource)).map((field) => field.code));
        envelope.records = [...active.items, ...deactivated.items].map(({ values, relations: recordRelations, position, status }) => ({ values: Object.fromEntries(Object.entries(values).filter(([fieldCode]) => storedCodes.has(fieldCode))), relations: recordRelations, position, status }));
      }
      return envelope;
    },

    async importObject(clinicId, envelope, actor, auditContext) {
      if (!envelope || envelope.format !== "heew.custom-object" || envelope.version !== 1 || !envelope.object) throw new TypeError("Неподдерживаемый формат импорта");
      const fields = Array.isArray(envelope.fields) ? envelope.fields : [];
      const relations = Array.isArray(envelope.relations) ? envelope.relations : [];
      const records = Array.isArray(envelope.records) ? envelope.records : [];
      if (fields.length > 100 || relations.length > 50 || records.length > 400) throw new TypeError("Импорт превышает допустимый размер");
      const normalizedFields = fields.map((field) => {
        const dataType = String(field.dataType || "text");
        if (!DATA_TYPES.has(dataType)) throw new TypeError(`unsupported custom field type: ${dataType}`);
        const config = BASIC_DATA_TYPES.has(dataType) ? normalizeBasicFieldDefinition({ dataType, cardinality: field.cardinality, validation: field.validation, defaultConfig: field.defaultConfig }) : { validation: {} };
        const valueSource = ["formula", "rollup"].includes(field.valueSource) ? field.valueSource : undefined;
        return { ...field, id: field.code, dataType, valueSource, validation: config.validation, isRequired: field.isRequired === true, isUnique: field.isUnique === true };
      });
      const uniqueValues = new Map(normalizedFields.filter((field) => field.isUnique).map((field) => [field.code, new Set()]));
      for (const [index, record] of records.entries()) {
        if (!record || typeof record !== "object" || !record.values || typeof record.values !== "object") throw new TypeError(`Запись импорта ${index + 1} имеет неверный формат`);
        for (const field of normalizedFields.filter((item) => !["formula", "rollup"].includes(item.valueSource))) {
          const rawValue = record.values[field.code];
          const slots = serializeValue(field, rawValue);
          if (field.isUnique && slots) {
            const key = JSON.stringify(slots);
            if (uniqueValues.get(field.code).has(key)) throw new TypeError(`Дублируется уникальное поле «${field.label}»`);
            uniqueValues.get(field.code).add(key);
          }
        }
        for (const relation of relations) if (relation.isRequired && !record.relations?.[relation.code]) throw new TypeError(`В записи ${index + 1} не заполнена связь «${relation.label}»`);
      }
      const object = await this.createObject(clinicId, { ...envelope.object, fields: envelope.fields || [], relations: envelope.relations || [] }, actor, auditContext);
      for (const record of records) {
        const created = await this.saveRecord(clinicId, object.code, null, record, actor, auditContext);
        if (record.status === "deactivated") await this.setRecordStatus(clinicId, object.code, created.record.id, "deactivated", actor, auditContext);
      }
      return object;
    },
  });
}
