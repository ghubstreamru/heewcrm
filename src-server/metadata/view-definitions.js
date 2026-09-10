import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import {
  normalizeMetadataAuditContext,
  writeMetadataSecurityAudit,
} from "./security-audit.js";

export const VIEW_TYPES = Object.freeze(["table", "kanban", "calendar"]);
export const VIEW_VISIBILITIES = Object.freeze(["personal", "shared"]);
export const VIEW_STATUSES = Object.freeze(["active", "deactivated", "destroyed"]);
export const VIEW_FILTER_OPERATORS = Object.freeze([
  "eq", "neq", "contains", "starts_with", "gt", "gte", "lt", "lte", "in", "is_empty",
]);
const TEXT_FILTER_TYPES = new Set(["text", "long_text", "phone", "email", "url"]);
const ORDERED_FILTER_TYPES = new Set(["number", "money", "percent", "date", "datetime"]);
const GROUPABLE_TYPES = new Set(["select", "relation", "actor", "boolean"]);

function requirePositiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function requireUuid(value, name = "id") {
  const normalized = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalized)) {
    throw new TypeError(`${name} must be a UUID`);
  }
  return normalized;
}

function requireEnum(value, values, name) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!values.includes(normalized)) {
    throw new TypeError(`${name} must be one of: ${values.join(", ")}`);
  }
  return normalized;
}

function requireText(value, name, maximum) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > maximum) {
    throw new TypeError(`${name} must contain 1-${maximum} characters`);
  }
  return normalized;
}

function optionalIcon(value) {
  const normalized = String(value || "").trim();
  if (normalized.length > 120) throw new TypeError("icon must contain at most 120 characters");
  return normalized;
}

function requirePosition(value) {
  const position = Number(value ?? 0);
  if (!Number.isSafeInteger(position) || position < 0) {
    throw new TypeError("position must be a non-negative safe integer");
  }
  return position;
}

function parseJson(value, fallback) {
  if (typeof value !== "string" || !value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function booleanValue(value, name) {
  if (typeof value !== "boolean") throw new TypeError(`${name} must be boolean`);
  return value;
}

function requireFieldCode(value, name = "fieldCode") {
  const code = String(value || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,62}$/.test(code)) throw new TypeError(`${name} is invalid`);
  return code;
}

function jsonString(value, maximum, name) {
  const serialized = JSON.stringify(value);
  if (serialized.length > maximum) throw new TypeError(`${name} is too large`);
  return serialized;
}

function mapDefinition(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.id,
    clinicId: row.clinic_id,
    objectId: row.object_definition_id,
    type: row.view_type,
    ownerMembershipId: row.owner_membership_id,
    visibility: row.visibility,
    name: row.name,
    icon: row.icon,
    position: row.position,
    columns: Object.freeze(parseJson(row.columns_json, []).map((item) => Object.freeze(item))),
    filters: Object.freeze(parseJson(row.filters_json, []).map((item) => Object.freeze(item))),
    sorts: Object.freeze(parseJson(row.sorts_json, []).map((item) => Object.freeze(item))),
    group: Object.freeze(parseJson(row.group_json, {})),
    rendererConfig: Object.freeze(parseJson(row.renderer_config_json, {})),
    isFavorite: row.is_favorite === 1,
    isPinned: row.is_pinned === 1,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

async function loadObjectFields(db, clinicId, objectId) {
  const rows = await db.all(
    `SELECT code, data_type AS dataType FROM field_definitions
     WHERE clinic_id = ? AND object_definition_id = ? AND status = 'active'`,
    [clinicId, objectId],
  );
  return new Map(rows.map((row) => [row.code, row]));
}

function operatorAllowed(dataType, operator) {
  if (operator === "is_empty" || operator === "eq" || operator === "neq") return true;
  if (TEXT_FILTER_TYPES.has(dataType)) return ["contains", "starts_with", "in"].includes(operator);
  if (ORDERED_FILTER_TYPES.has(dataType)) return ["gt", "gte", "lt", "lte", "in"].includes(operator);
  return ["in"].includes(operator) && ["select", "multi_select", "relation", "actor"].includes(dataType);
}

async function normalizeConfiguration(db, clinicId, objectId, type, input, current = {}) {
  const fields = await loadObjectFields(db, clinicId, objectId);
  const ensureField = (value, name) => {
    const code = requireFieldCode(value, name);
    const field = fields.get(code);
    if (!field) throw new TypeError(`${name} was not found on the view object`);
    return field;
  };

  const rawColumns = input.columns === undefined ? (current.columns || []) : input.columns;
  if (!Array.isArray(rawColumns) || rawColumns.length > 100) {
    throw new TypeError("columns must be an array with at most 100 items");
  }
  const seenColumns = new Set();
  const columns = rawColumns.map((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new TypeError("column config is invalid");
    const field = ensureField(item.fieldCode, "column fieldCode");
    if (seenColumns.has(field.code)) throw new TypeError(`duplicate column fieldCode: ${field.code}`);
    seenColumns.add(field.code);
    const width = Number(item.width ?? 180);
    if (!Number.isInteger(width) || width < 80 || width > 640) throw new TypeError("column width must be 80-640");
    return Object.freeze({
      fieldCode: field.code,
      order: index,
      width,
      visible: item.visible === undefined ? true : booleanValue(item.visible, "column visible"),
      frozen: requireEnum(item.frozen || "none", ["none", "left"], "column frozen"),
    });
  });

  const rawFilters = input.filters === undefined ? (current.filters || []) : input.filters;
  if (!Array.isArray(rawFilters) || rawFilters.length > 20) {
    throw new TypeError("filters must be an array with at most 20 items");
  }
  const filters = rawFilters.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new TypeError("filter config is invalid");
    const field = ensureField(item.fieldCode, "filter fieldCode");
    const operator = requireEnum(item.operator, VIEW_FILTER_OPERATORS, "filter operator");
    if (!operatorAllowed(field.dataType, operator)) {
      throw new TypeError(`operator ${operator} is invalid for ${field.dataType}`);
    }
    const value = operator === "is_empty" ? null : item.value;
    if (operator !== "is_empty" && value === undefined) throw new TypeError("filter value is required");
    if (operator === "in" && (!Array.isArray(value) || value.length > 100)) {
      throw new TypeError("in filter value must be an array with at most 100 items");
    }
    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      throw new TypeError("filter value must be scalar or array");
    }
    return Object.freeze({ fieldCode: field.code, dataType: field.dataType, operator, value });
  });

  const rawSorts = input.sorts === undefined ? (current.sorts || []) : input.sorts;
  if (!Array.isArray(rawSorts) || rawSorts.length > 5) {
    throw new TypeError("sorts must be an array with at most 5 items");
  }
  const seenSorts = new Set();
  const sorts = rawSorts.map((item) => {
    const field = ensureField(item?.fieldCode, "sort fieldCode");
    if (seenSorts.has(field.code)) throw new TypeError(`duplicate sort fieldCode: ${field.code}`);
    seenSorts.add(field.code);
    return Object.freeze({
      fieldCode: field.code,
      direction: requireEnum(item.direction || "asc", ["asc", "desc"], "sort direction"),
    });
  });

  const rawGroup = input.group === undefined ? (current.group || {}) : input.group;
  if (!rawGroup || typeof rawGroup !== "object" || Array.isArray(rawGroup)) throw new TypeError("group must be an object");
  let group = {};
  if (rawGroup.fieldCode) {
    const field = ensureField(rawGroup.fieldCode, "group fieldCode");
    if (!GROUPABLE_TYPES.has(field.dataType)) throw new TypeError(`${field.dataType} field cannot be grouped`);
    group = Object.freeze({
      fieldCode: field.code,
      direction: requireEnum(rawGroup.direction || "asc", ["asc", "desc"], "group direction"),
    });
  }

  const rawRenderer = input.rendererConfig === undefined
    ? (current.rendererConfig || {}) : input.rendererConfig;
  if (!rawRenderer || typeof rawRenderer !== "object" || Array.isArray(rawRenderer)) {
    throw new TypeError("rendererConfig must be an object");
  }
  let rendererConfig = {};
  if (type === "kanban") {
    const field = ensureField(rawRenderer.groupFieldCode || group.fieldCode, "kanban groupFieldCode");
    if (!GROUPABLE_TYPES.has(field.dataType)) throw new TypeError("kanban requires select, relation, actor or boolean group field");
    rendererConfig = Object.freeze({ groupFieldCode: field.code });
  } else if (type === "calendar") {
    const dateField = ensureField(rawRenderer.dateFieldCode, "calendar dateFieldCode");
    if (!["date", "datetime"].includes(dateField.dataType)) throw new TypeError("calendar date field must be date or datetime");
    const titleField = ensureField(rawRenderer.titleFieldCode, "calendar titleFieldCode");
    rendererConfig = Object.freeze({ dateFieldCode: dateField.code, titleFieldCode: titleField.code });
  }

  return Object.freeze({ columns, filters, sorts, group, rendererConfig });
}

async function schemaVersion(db, clinicId) {
  const row = await db.get(
    "SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?",
    [clinicId],
  );
  return Number(row?.current_version || 0);
}

// ADR 3.1.1 expand step: view identity is a tenant-scoped UUID tied to one
// immutable object and renderer type. Presentation, visibility, ordering and
// lifecycle are mutable. Rollback disables registry/API reads and leaves this
// additive table and its audit history intact.
export async function initializeViewDefinitions(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS view_definitions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      object_definition_id TEXT NOT NULL,
      view_type TEXT NOT NULL CHECK(view_type IN ('table', 'kanban', 'calendar')),
      owner_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      visibility TEXT NOT NULL CHECK(visibility IN ('personal', 'shared')),
      name TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0 CHECK(position >= 0),
      columns_json TEXT NOT NULL DEFAULT '[]'
        CHECK(json_valid(columns_json) AND json_type(columns_json) = 'array'),
      filters_json TEXT NOT NULL DEFAULT '[]'
        CHECK(json_valid(filters_json) AND json_type(filters_json) = 'array'),
      sorts_json TEXT NOT NULL DEFAULT '[]'
        CHECK(json_valid(sorts_json) AND json_type(sorts_json) = 'array'),
      group_json TEXT NOT NULL DEFAULT '{}'
        CHECK(json_valid(group_json) AND json_type(group_json) = 'object'),
      renderer_config_json TEXT NOT NULL DEFAULT '{}'
        CHECK(json_valid(renderer_config_json) AND json_type(renderer_config_json) = 'object'),
      is_favorite INTEGER NOT NULL DEFAULT 0 CHECK(is_favorite IN (0, 1)),
      is_pinned INTEGER NOT NULL DEFAULT 0 CHECK(is_pinned IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'deactivated', 'destroyed')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, object_definition_id)
        REFERENCES object_definitions(clinic_id, id) ON DELETE RESTRICT,
      CHECK(length(name) BETWEEN 1 AND 120),
      CHECK(length(icon) <= 120)
    );

    CREATE INDEX IF NOT EXISTS idx_view_definitions_registry
      ON view_definitions(clinic_id, object_definition_id, status, position, name);
    CREATE INDEX IF NOT EXISTS idx_view_definitions_owner
      ON view_definitions(clinic_id, owner_membership_id, visibility, status);

    CREATE TRIGGER IF NOT EXISTS trg_view_definitions_owner_tenant_insert
    BEFORE INSERT ON view_definitions FOR EACH ROW
    WHEN NOT EXISTS (
      SELECT 1 FROM memberships
      WHERE id = NEW.owner_membership_id AND clinic_id = NEW.clinic_id
    ) BEGIN
      SELECT RAISE(ABORT, 'view owner belongs to another clinic');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_view_definitions_owner_tenant_update
    BEFORE UPDATE OF owner_membership_id, clinic_id ON view_definitions FOR EACH ROW
    WHEN NOT EXISTS (
      SELECT 1 FROM memberships
      WHERE id = NEW.owner_membership_id AND clinic_id = NEW.clinic_id
    ) BEGIN
      SELECT RAISE(ABORT, 'view owner belongs to another clinic');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_view_definitions_immutable_identity
    BEFORE UPDATE OF clinic_id, object_definition_id, view_type ON view_definitions
    FOR EACH ROW WHEN NEW.clinic_id <> OLD.clinic_id
      OR NEW.object_definition_id <> OLD.object_definition_id
      OR NEW.view_type <> OLD.view_type
    BEGIN
      SELECT RAISE(ABORT, 'view clinic, object and type are immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_view_definitions_no_delete
    BEFORE DELETE ON view_definitions FOR EACH ROW BEGIN
      SELECT RAISE(ABORT, 'view definitions cannot be physically deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_view_definitions_change_insert
    AFTER INSERT ON view_definitions FOR EACH ROW BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'view', NEW.id, NEW.id, 'create',
        json_object('id', NEW.id, 'objectId', NEW.object_definition_id,
          'type', NEW.view_type, 'ownerMembershipId', NEW.owner_membership_id,
          'visibility', NEW.visibility, 'name', NEW.name, 'icon', NEW.icon,
          'position', NEW.position, 'status', NEW.status)
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_view_definitions_change_update
    AFTER UPDATE ON view_definitions FOR EACH ROW
    WHEN NEW.owner_membership_id <> OLD.owner_membership_id
      OR NEW.visibility <> OLD.visibility OR NEW.name <> OLD.name
      OR NEW.icon <> OLD.icon OR NEW.position <> OLD.position
      OR NEW.status <> OLD.status
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'view', NEW.id, NEW.id, 'update',
        json_object('id', NEW.id, 'objectId', NEW.object_definition_id,
          'type', NEW.view_type, 'ownerMembershipId', NEW.owner_membership_id,
          'visibility', NEW.visibility, 'name', NEW.name, 'icon', NEW.icon,
          'position', NEW.position, 'status', NEW.status)
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;
  `);

  const columns = await db.all("PRAGMA table_info(view_definitions)");
  const additions = [
    ["columns_json", "TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(columns_json) AND json_type(columns_json) = 'array')"],
    ["filters_json", "TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(filters_json) AND json_type(filters_json) = 'array')"],
    ["sorts_json", "TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(sorts_json) AND json_type(sorts_json) = 'array')"],
    ["group_json", "TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(group_json) AND json_type(group_json) = 'object')"],
    ["renderer_config_json", "TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(renderer_config_json) AND json_type(renderer_config_json) = 'object')"],
    ["is_favorite", "INTEGER NOT NULL DEFAULT 0 CHECK(is_favorite IN (0, 1))"],
    ["is_pinned", "INTEGER NOT NULL DEFAULT 0 CHECK(is_pinned IN (0, 1))"],
  ];
  for (const [name, definition] of additions) {
    if (!columns.some((column) => column.name === name)) {
      await db.exec(`ALTER TABLE view_definitions ADD COLUMN ${name} ${definition}`);
    }
  }

  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_view_definitions_navigation
      ON view_definitions(clinic_id, status, is_pinned, is_favorite, position);

    DROP TRIGGER IF EXISTS trg_view_definitions_change_insert;
    DROP TRIGGER IF EXISTS trg_view_definitions_change_update;

    CREATE TRIGGER trg_view_definitions_change_insert
    AFTER INSERT ON view_definitions FOR EACH ROW BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'view', NEW.id, NEW.id, 'create',
        json_object('id', NEW.id, 'objectId', NEW.object_definition_id,
          'type', NEW.view_type, 'ownerMembershipId', NEW.owner_membership_id,
          'visibility', NEW.visibility, 'name', NEW.name, 'icon', NEW.icon,
          'position', NEW.position, 'columns', json(NEW.columns_json),
          'filters', json(NEW.filters_json), 'sorts', json(NEW.sorts_json),
          'group', json(NEW.group_json), 'rendererConfig', json(NEW.renderer_config_json),
          'isFavorite', json(CASE WHEN NEW.is_favorite = 1 THEN 'true' ELSE 'false' END),
          'isPinned', json(CASE WHEN NEW.is_pinned = 1 THEN 'true' ELSE 'false' END),
          'status', NEW.status)
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;

    CREATE TRIGGER trg_view_definitions_change_update
    AFTER UPDATE ON view_definitions FOR EACH ROW
    WHEN NEW.owner_membership_id <> OLD.owner_membership_id
      OR NEW.visibility <> OLD.visibility OR NEW.name <> OLD.name
      OR NEW.icon <> OLD.icon OR NEW.position <> OLD.position
      OR NEW.columns_json <> OLD.columns_json OR NEW.filters_json <> OLD.filters_json
      OR NEW.sorts_json <> OLD.sorts_json OR NEW.group_json <> OLD.group_json
      OR NEW.renderer_config_json <> OLD.renderer_config_json
      OR NEW.is_favorite <> OLD.is_favorite OR NEW.is_pinned <> OLD.is_pinned
      OR NEW.status <> OLD.status
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'view', NEW.id, NEW.id, 'update',
        json_object('id', NEW.id, 'objectId', NEW.object_definition_id,
          'type', NEW.view_type, 'ownerMembershipId', NEW.owner_membership_id,
          'visibility', NEW.visibility, 'name', NEW.name, 'icon', NEW.icon,
          'position', NEW.position, 'columns', json(NEW.columns_json),
          'filters', json(NEW.filters_json), 'sorts', json(NEW.sorts_json),
          'group', json(NEW.group_json), 'rendererConfig', json(NEW.renderer_config_json),
          'isFavorite', json(CASE WHEN NEW.is_favorite = 1 THEN 'true' ELSE 'false' END),
          'isPinned', json(CASE WHEN NEW.is_pinned = 1 THEN 'true' ELSE 'false' END),
          'status', NEW.status)
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;
  `);
  const legacyPreferences = await db.get(
    "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'user_table_preferences'",
  );
  if (legacyPreferences) {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS legacy_view_migrations (
        clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        legacy_preference_id INTEGER NOT NULL REFERENCES user_table_preferences(id) ON DELETE CASCADE,
        view_definition_id TEXT NOT NULL,
        migrated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY(clinic_id, legacy_preference_id),
        UNIQUE(clinic_id, view_definition_id),
        FOREIGN KEY(clinic_id, view_definition_id)
          REFERENCES view_definitions(clinic_id, id) ON DELETE RESTRICT
      );
    `);
  }
}

export function createViewDefinitionRegistry(db) {
  async function get(clinicId, id) {
    const tenantId = requirePositiveInteger(clinicId, "clinicId");
    const viewId = requireUuid(id);
    return mapDefinition(await db.get(
      "SELECT * FROM view_definitions WHERE clinic_id = ? AND id = ?",
      [tenantId, viewId],
    ));
  }

  return Object.freeze({
    get,

    async list(clinicId, {
      objectId, status = "active", limit = 200, membershipId, includeAll = true,
    } = {}) {
      const tenantId = requirePositiveInteger(clinicId, "clinicId");
      const normalizedStatus = requireEnum(status, VIEW_STATUSES, "status");
      const normalizedLimit = Number(limit);
      if (!Number.isInteger(normalizedLimit) || normalizedLimit < 1 || normalizedLimit > 500) {
        throw new TypeError("limit must be an integer between 1 and 500");
      }
      const params = [tenantId, normalizedStatus];
      let objectFilter = "";
      if (objectId) {
        objectFilter = " AND object_definition_id = ?";
        params.push(requireUuid(objectId, "objectId"));
      }
      let visibilityFilter = "";
      if (!includeAll) {
        visibilityFilter = " AND (visibility = 'shared' OR owner_membership_id = ?)";
        params.push(requirePositiveInteger(Number(membershipId), "membershipId"));
      }
      params.push(normalizedLimit);
      const rows = await db.all(
        `SELECT * FROM view_definitions
         WHERE clinic_id = ? AND status = ?${objectFilter}${visibilityFilter}
         ORDER BY is_pinned DESC, is_favorite DESC, position, name, id LIMIT ?`,
        params,
      );
      return Object.freeze(rows.map(mapDefinition));
    },

    async create(clinicId, input, auditContext) {
      const tenantId = requirePositiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const objectId = requireUuid(input.objectId, "objectId");
      const ownerMembershipId = requirePositiveInteger(
        Number(input.ownerMembershipId),
        "ownerMembershipId",
      );
      const [object, owner] = await Promise.all([
        db.get(
          "SELECT id FROM object_definitions WHERE clinic_id = ? AND id = ? AND status = 'active'",
          [tenantId, objectId],
        ),
        db.get(
          `SELECT id FROM memberships
           WHERE clinic_id = ? AND id = ? AND is_banned = 0`,
          [tenantId, ownerMembershipId],
        ),
      ]);
      if (!object) throw new TypeError("active view object was not found in this clinic");
      if (!owner) throw new TypeError("active view owner was not found in this clinic");
      const type = requireEnum(input.type, VIEW_TYPES, "type");
      const configuration = await normalizeConfiguration(
        db, tenantId, objectId, type, input,
      );
      const id = crypto.randomUUID();
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO view_definitions
             (id, clinic_id, object_definition_id, view_type, owner_membership_id,
              visibility, name, icon, position, columns_json, filters_json,
              sorts_json, group_json, renderer_config_json, is_favorite, is_pinned)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, tenantId, objectId, type, ownerMembershipId,
            requireEnum(input.visibility, VIEW_VISIBILITIES, "visibility"),
            requireText(input.name, "name", 120), optionalIcon(input.icon),
            requirePosition(input.position),
            jsonString(configuration.columns, 32000, "columns"),
            jsonString(configuration.filters, 32000, "filters"),
            jsonString(configuration.sorts, 8000, "sorts"),
            jsonString(configuration.group, 4000, "group"),
            jsonString(configuration.rendererConfig, 4000, "rendererConfig"),
            Number(input.isFavorite === true), Number(input.isPinned === true)],
        );
        await writeMetadataSecurityAudit(tx, {
          context,
          action: "create",
          entityType: "metadata_view_definition",
          entityId: id,
          schemaVersion: await schemaVersion(tx, tenantId),
          after: mapDefinition(await tx.get(
            "SELECT * FROM view_definitions WHERE clinic_id = ? AND id = ?",
            [tenantId, id],
          )),
        });
      });
      return get(tenantId, id);
    },

    async update(clinicId, id, input, auditContext) {
      const tenantId = requirePositiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const before = await get(tenantId, id);
      if (!before) return null;
      const ownerMembershipId = input.ownerMembershipId === undefined
        ? before.ownerMembershipId
        : requirePositiveInteger(Number(input.ownerMembershipId), "ownerMembershipId");
      const owner = await db.get(
        `SELECT id FROM memberships
         WHERE clinic_id = ? AND id = ? AND is_banned = 0`,
        [tenantId, ownerMembershipId],
      );
      if (!owner) throw new TypeError("active view owner was not found in this clinic");
      const configuration = await normalizeConfiguration(
        db, tenantId, before.objectId, before.type, input, before,
      );
      const next = {
        ownerMembershipId,
        visibility: input.visibility === undefined ? before.visibility
          : requireEnum(input.visibility, VIEW_VISIBILITIES, "visibility"),
        name: input.name === undefined ? before.name : requireText(input.name, "name", 120),
        icon: input.icon === undefined ? before.icon : optionalIcon(input.icon),
        position: input.position === undefined ? before.position : requirePosition(input.position),
        columns: configuration.columns,
        filters: configuration.filters,
        sorts: configuration.sorts,
        group: configuration.group,
        rendererConfig: configuration.rendererConfig,
        isFavorite: input.isFavorite === undefined ? before.isFavorite
          : booleanValue(input.isFavorite, "isFavorite"),
        isPinned: input.isPinned === undefined ? before.isPinned
          : booleanValue(input.isPinned, "isPinned"),
      };
      const columnsJson = jsonString(next.columns, 32000, "columns");
      const filtersJson = jsonString(next.filters, 32000, "filters");
      const sortsJson = jsonString(next.sorts, 8000, "sorts");
      const groupJson = jsonString(next.group, 4000, "group");
      const rendererConfigJson = jsonString(next.rendererConfig, 4000, "rendererConfig");
      if (
        next.ownerMembershipId === before.ownerMembershipId &&
        next.visibility === before.visibility && next.name === before.name &&
        next.icon === before.icon && next.position === before.position &&
        columnsJson === JSON.stringify(before.columns) && filtersJson === JSON.stringify(before.filters) &&
        sortsJson === JSON.stringify(before.sorts) && groupJson === JSON.stringify(before.group) &&
        rendererConfigJson === JSON.stringify(before.rendererConfig) &&
        next.isFavorite === before.isFavorite && next.isPinned === before.isPinned
      ) return before;
      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE view_definitions SET owner_membership_id = ?, visibility = ?,
             name = ?, icon = ?, position = ?, columns_json = ?, filters_json = ?,
             sorts_json = ?, group_json = ?, renderer_config_json = ?,
             is_favorite = ?, is_pinned = ?, updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ?`,
          [next.ownerMembershipId, next.visibility, next.name, next.icon,
            next.position, columnsJson, filtersJson, sortsJson, groupJson,
            rendererConfigJson, Number(next.isFavorite), Number(next.isPinned),
            tenantId, before.id],
        );
        const after = mapDefinition(await tx.get(
          "SELECT * FROM view_definitions WHERE clinic_id = ? AND id = ?",
          [tenantId, before.id],
        ));
        await writeMetadataSecurityAudit(tx, {
          context,
          action: "update",
          entityType: "metadata_view_definition",
          entityId: before.id,
          schemaVersion: await schemaVersion(tx, tenantId),
          before,
          after,
        });
      });
      return get(tenantId, before.id);
    },

    async setStatus(clinicId, id, status, auditContext) {
      const tenantId = requirePositiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const nextStatus = requireEnum(status, ["active", "deactivated"], "status");
      const before = await get(tenantId, id);
      if (!before) return null;
      if (before.status === "destroyed") throw new TypeError("destroyed view cannot change status");
      if (before.status === nextStatus) return before;
      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE view_definitions SET status = ?, updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ?`,
          [nextStatus, tenantId, before.id],
        );
        const after = mapDefinition(await tx.get(
          "SELECT * FROM view_definitions WHERE clinic_id = ? AND id = ?",
          [tenantId, before.id],
        ));
        await writeMetadataSecurityAudit(tx, {
          context,
          action: nextStatus === "active" ? "restore" : "deactivate",
          entityType: "metadata_view_definition",
          entityId: before.id,
          schemaVersion: await schemaVersion(tx, tenantId),
          before,
          after,
        });
      });
      return get(tenantId, before.id);
    },
  });
}

const LEGACY_PAGE_OBJECTS = Object.freeze({
  clients: "client",
  pets: "pet",
  appointments: "appointment",
});
const LEGACY_COLUMN_CODES = Object.freeze({
  client: "full_name",
  name: "full_name",
  createdAt: "created_at",
  status: "status",
  pet: "alias",
  alias: "alias",
  startsAt: "starts_at",
});

export async function migrateLegacyViewPreferences(db, clinicId) {
  const tenantId = requirePositiveInteger(clinicId, "clinicId");
  const legacyTable = await db.get(
    "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'user_table_preferences'",
  );
  if (!legacyTable) return Object.freeze({ migrated: 0, skipped: 0 });
  const mappingTable = await db.get(
    "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'legacy_view_migrations'",
  );
  if (!mappingTable) throw new TypeError("legacy view migration table is not initialized");
  const preferences = await db.all(
    `SELECT p.* FROM user_table_preferences p
     LEFT JOIN legacy_view_migrations m
       ON m.clinic_id = p.clinic_id AND m.legacy_preference_id = p.id
     WHERE p.clinic_id = ? AND m.legacy_preference_id IS NULL
     ORDER BY p.id LIMIT 500`,
    [tenantId],
  );
  const registry = createViewDefinitionRegistry(db);
  let migrated = 0;
  let skipped = 0;
  for (const preference of preferences) {
    const objectCode = LEGACY_PAGE_OBJECTS[preference.page_key];
    if (!objectCode) {
      skipped += 1;
      continue;
    }
    const [object, owner] = await Promise.all([
      db.get(
        "SELECT id FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'",
        [tenantId, objectCode],
      ),
      db.get(
        `SELECT id, account_id AS accountId FROM memberships
         WHERE clinic_id = ? AND account_id = ? AND is_banned = 0
         ORDER BY id LIMIT 1`,
        [tenantId, preference.account_id],
      ),
    ]);
    if (!object || !owner) {
      skipped += 1;
      continue;
    }
    const fieldRows = await db.all(
      `SELECT code, data_type AS dataType FROM field_definitions
       WHERE clinic_id = ? AND object_definition_id = ? AND status = 'active'`,
      [tenantId, object.id],
    );
    const fields = new Map(fieldRows.map((field) => [field.code, field]));
    const legacyColumns = parseJson(preference.columns_list, []);
    const columnCodes = [...new Set(legacyColumns.map((code) => LEGACY_COLUMN_CODES[code] || code))]
      .filter((code) => fields.has(code));
    const columns = columnCodes.map((fieldCode) => ({
      fieldCode, width: 180, visible: true, frozen: "none",
    }));
    const legacyFilters = parseJson(preference.filters, {});
    const filters = Object.entries(legacyFilters).flatMap(([rawCode, value]) => {
      const fieldCode = LEGACY_COLUMN_CODES[rawCode] || rawCode;
      return value !== "" && value !== "all" && fields.has(fieldCode)
        ? [{ fieldCode, operator: "eq", value }]
        : [];
    });
    const sortCode = LEGACY_COLUMN_CODES[preference.sort_field] || preference.sort_field;
    const sorts = sortCode && fields.has(sortCode)
      ? [{ fieldCode: sortCode, direction: preference.sort_direction === "desc" ? "desc" : "asc" }]
      : [];
    const view = await registry.create(tenantId, {
      objectId: object.id,
      type: "table",
      ownerMembershipId: owner.id,
      visibility: "personal",
      name: preference.name,
      position: preference.id,
      columns,
      filters,
      sorts,
      isFavorite: preference.is_default === 1,
    }, {
      clinicId: tenantId,
      accountId: owner.accountId,
      membershipId: owner.id,
      reason: "Миграция сохранённого legacy-представления",
    });
    await db.run(
      `INSERT INTO legacy_view_migrations
         (clinic_id, legacy_preference_id, view_definition_id)
       VALUES (?, ?, ?)`,
      [tenantId, preference.id, view.id],
    );
    migrated += 1;
  }
  return Object.freeze({ migrated, skipped });
}

export const DEFAULT_OBJECT_VIEW_COLUMNS = Object.freeze({
  client: Object.freeze([
    { fieldCode: "full_name", width: 220, visible: true, frozen: "left" },
    { fieldCode: "pet_names", width: 200, visible: true, frozen: "none" },
    { fieldCode: "phone", width: 160, visible: true, frozen: "none" },
    { fieldCode: "primary_branch_id", width: 160, visible: true, frozen: "none" },
    { fieldCode: "last_visit_at", width: 150, visible: true, frozen: "none" },
    { fieldCode: "debt", width: 120, visible: true, frozen: "none" },
    { fieldCode: "city", width: 150, visible: false, frozen: "none" },
    { fieldCode: "client_type", width: 140, visible: false, frozen: "none" },
    { fieldCode: "source", width: 140, visible: false, frozen: "none" },
    { fieldCode: "discount", width: 100, visible: false, frozen: "none" },
    { fieldCode: "email", width: 180, visible: false, frozen: "none" },
    { fieldCode: "status", width: 120, visible: false, frozen: "none" },
    { fieldCode: "created_at", width: 150, visible: false, frozen: "none" },
  ]),
  pet: Object.freeze([
    { fieldCode: "alias", width: 200, visible: true, frozen: "left" },
    { fieldCode: "type", width: 140, visible: true, frozen: "none" },
    { fieldCode: "breed", width: 160, visible: true, frozen: "none" },
    { fieldCode: "sex", width: 100, visible: true, frozen: "none" },
    { fieldCode: "client_id", width: 180, visible: true, frozen: "none" },
    { fieldCode: "last_visit_at", width: 150, visible: true, frozen: "none" },
    { fieldCode: "birthday", width: 130, visible: false, frozen: "none" },
    { fieldCode: "next_vaccine_at", width: 150, visible: false, frozen: "none" },
    { fieldCode: "next_visit_at", width: 150, visible: false, frozen: "none" },
    { fieldCode: "status", width: 120, visible: false, frozen: "none" },
  ]),
  appointment: Object.freeze([
    { fieldCode: "starts_at", width: 160, visible: true, frozen: "left" },
    { fieldCode: "client_id", width: 180, visible: true, frozen: "none" },
    { fieldCode: "pet_id", width: 160, visible: true, frozen: "none" },
    { fieldCode: "doctor_id", width: 170, visible: true, frozen: "none" },
    { fieldCode: "branch_id", width: 150, visible: true, frozen: "none" },
    { fieldCode: "status", width: 130, visible: true, frozen: "none" },
    { fieldCode: "reason", width: 220, visible: true, frozen: "none" },
    { fieldCode: "ends_at", width: 160, visible: false, frozen: "none" },
    { fieldCode: "created_at", width: 150, visible: false, frozen: "none" },
  ]),
});

export async function installDefaultSystemViews(db, clinicId) {
  const tenantId = requirePositiveInteger(clinicId, "clinicId");
  const owner = await db.get(
    `SELECT m.id, m.account_id AS accountId FROM memberships m
     WHERE m.clinic_id = ? AND m.role = 'clinic_owner' AND m.is_banned = 0 ORDER BY m.id LIMIT 1`,
    [tenantId],
  );
  if (!owner) return 0;

  const registry = createViewDefinitionRegistry(db);
  let updatedCount = 0;

  for (const [objectCode, configuredColumns] of Object.entries(DEFAULT_OBJECT_VIEW_COLUMNS)) {
    const object = await db.get(
      "SELECT id, singular_label AS singularLabel, plural_label AS pluralLabel FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'",
      [tenantId, objectCode],
    );
    if (!object) continue;

    const fieldRows = await db.all(
      "SELECT code FROM field_definitions WHERE clinic_id = ? AND object_definition_id = ? AND status = 'active'",
      [tenantId, object.id],
    );
    const existingFieldCodes = new Set(fieldRows.map((f) => f.code));

    // Combine configured columns (filtered by existing fields) with any remaining fields
    const seen = new Set();
    const columns = [];

    for (const col of configuredColumns) {
      if (existingFieldCodes.has(col.fieldCode)) {
        seen.add(col.fieldCode);
        columns.push({
          fieldCode: col.fieldCode,
          order: columns.length,
          width: col.width,
          visible: col.visible,
          frozen: col.frozen || "none",
        });
      }
    }

    // Append any unconfigured existing fields as hidden
    for (const code of existingFieldCodes) {
      if (!seen.has(code) && !["id", "clinic_id"].includes(code)) {
        seen.add(code);
        columns.push({
          fieldCode: code,
          order: columns.length,
          width: 160,
          visible: false,
          frozen: "none",
        });
      }
    }

    const defaultViewName = `Все ${object.pluralLabel.toLocaleLowerCase("ru")}`;
    const existingView = await db.get(
      `SELECT id, name, columns_json FROM view_definitions
       WHERE clinic_id = ? AND object_definition_id = ? AND view_type = 'table' AND visibility = 'shared'
       ORDER BY position, id LIMIT 1`,
      [tenantId, object.id],
    );

    if (existingView) {
      // Check if primary columns (full_name / alias / starts_at) are missing or hidden
      let currentCols = [];
      try { currentCols = JSON.parse(existingView.columns_json || "[]"); } catch { currentCols = []; }
      const primaryColCode = configuredColumns[0]?.fieldCode;
      const primaryVisible = currentCols.some((c) => c.fieldCode === primaryColCode && c.visible);

      if (!primaryVisible) {
        await registry.update(tenantId, existingView.id, {
          columns,
          visibility: "shared",
        }, {
          clinicId: tenantId,
          accountId: owner.accountId,
          membershipId: owner.id,
          reason: "Актуализация стандартных колонок представления по умолчанию",
        });
        updatedCount += 1;
      }
    } else {
      await registry.create(tenantId, {
        objectId: object.id,
        type: "table",
        ownerMembershipId: owner.id,
        visibility: "shared",
        name: defaultViewName,
        position: 0,
        columns,
        filters: [],
        sorts: [],
        group: {},
        rendererConfig: {},
        isFavorite: true,
        isPinned: true,
      }, {
        clinicId: tenantId,
        accountId: owner.accountId,
        membershipId: owner.id,
        reason: "Создание стандартного представления по умолчанию",
      });
      updatedCount += 1;
    }
  }

  return updatedCount;
}

