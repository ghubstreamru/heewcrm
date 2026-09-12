import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import {
  normalizeMetadataAuditContext,
  writeMetadataSecurityAudit,
} from "./security-audit.js";
import {
  formatReservedApiNamesForSql,
  normalizeDefinitionApiName,
  OBJECT_RESERVED_API_NAMES,
  resolveDefinitionApiName,
} from "./api-names.js";

export const OBJECT_DEFINITION_TYPES = Object.freeze(["system", "custom"]);
export const OBJECT_DEFINITION_STATUSES = Object.freeze([
  "active",
  "deactivated",
  "destroyed",
]);

export const SYSTEM_OBJECT_MANIFEST_VERSION = 3;
export const SYSTEM_OBJECT_MANIFEST = Object.freeze([
  Object.freeze({
    code: "client",
    singularLabel: "Клиент",
    pluralLabel: "Клиенты",
    icon: "users",
    description: "Владелец животного и получатель услуг клиники.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "full_name", "status", "created_at", "updated_at",
    ]),
  }),
  Object.freeze({
    code: "pet",
    singularLabel: "Питомец",
    pluralLabel: "Питомцы",
    icon: "paw-print",
    description: "Пациент клиники с отдельной клинической историей.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "client_id", "alias", "status", "created_at", "updated_at",
    ]),
  }),
  Object.freeze({
    code: "appointment",
    singularLabel: "Приём",
    pluralLabel: "Приёмы",
    icon: "calendar-days",
    description: "Запланированный или проведённый визит питомца в клинику.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "branch_id", "client_id", "pet_id", "starts_at", "status",
      "created_at", "updated_at",
    ]),
  }),
  Object.freeze({
    code: "medical_record",
    singularLabel: "Медицинская карта",
    pluralLabel: "Медицинские карты",
    icon: "stethoscope",
    description: "Версионируемая клиническая запись по приёму питомца.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "client_id", "pet_id", "appointment_id", "status",
      "created_at", "updated_at",
    ]),
  }),
  Object.freeze({
    code: "invoice",
    singularLabel: "Счёт",
    pluralLabel: "Счета",
    icon: "receipt-text",
    description: "Финансовое начисление за услуги и товары клиники.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "client_id", "status", "total", "created_at", "updated_at",
    ]),
  }),
  Object.freeze({
    code: "payment",
    singularLabel: "Платёж",
    pluralLabel: "Платежи",
    icon: "banknote",
    description: "Оплата, возврат или другая операция по счёту.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "invoice_id", "amount", "status", "created_at",
    ]),
  }),
  Object.freeze({
    code: "membership",
    singularLabel: "Сотрудник",
    pluralLabel: "Сотрудники",
    icon: "user-round",
    description: "Участник клиники с ролью и серверными полномочиями.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "account_id", "role", "status", "created_at", "updated_at",
    ]),
  }),
  Object.freeze({
    code: "branch",
    singularLabel: "Филиал",
    pluralLabel: "Филиалы",
    icon: "building-2",
    description: "Подразделение клиники, в котором оказываются услуги.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "name", "status", "created_at", "updated_at",
    ]),
  }),
  Object.freeze({
    code: "task",
    singularLabel: "Задача",
    pluralLabel: "Задачи",
    icon: "list-checks",
    description: "Рабочая задача или звонок с ответственным и сроком.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "title", "status", "created_at", "updated_at",
    ]),
  }),
  Object.freeze({
    code: "encounter_order_line",
    singularLabel: "Позиция приёма",
    pluralLabel: "Состав приёма",
    icon: "list-plus",
    description: "Запланированная, выполненная или отменённая услуга либо товар активного приёма.",
    criticalFieldCodes: Object.freeze([
      "id", "clinic_id", "appointment_id", "name", "item_type", "quantity", "total", "status", "created_at", "updated_at",
    ]),
  }),
]);

export const SYSTEM_CRITICAL_FIELD_MANIFEST = Object.freeze(
  Object.fromEntries(
    SYSTEM_OBJECT_MANIFEST.map((definition) => [
      definition.code,
      definition.criticalFieldCodes,
    ]),
  ),
);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const OBJECT_RESERVED_API_NAMES_SQL = formatReservedApiNamesForSql(
  OBJECT_RESERVED_API_NAMES,
);

// ADR 0.7 expand step: this migration adds the tenant-scoped control-plane
// table without changing any legacy read/write owner. Re-running it is safe;
// rollback is to stop registry reads and leave the additive table untouched.
export async function initializeObjectDefinitions(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS object_definitions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      definition_type TEXT NOT NULL CHECK(definition_type IN ('system', 'custom')),
      code TEXT NOT NULL,
      singular_label TEXT NOT NULL,
      plural_label TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      is_protected INTEGER NOT NULL DEFAULT 0 CHECK(is_protected IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'deactivated', 'destroyed')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, code),
      UNIQUE(clinic_id, id),
      CHECK(length(code) BETWEEN 2 AND 63),
      CHECK(length(singular_label) BETWEEN 1 AND 120),
      CHECK(length(plural_label) BETWEEN 1 AND 120),
      CHECK(length(icon) <= 120),
      CHECK(length(description) <= 2000)
    );

    CREATE INDEX IF NOT EXISTS idx_object_definitions_registry
      ON object_definitions(clinic_id, status, plural_label, code);

    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_immutable_identity
    BEFORE UPDATE OF clinic_id, code ON object_definitions
    FOR EACH ROW
    WHEN NEW.clinic_id <> OLD.clinic_id OR NEW.code <> OLD.code
    BEGIN
      SELECT RAISE(ABORT, 'object definition clinic_id and code are immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_reserved_api_name_insert
    BEFORE INSERT ON object_definitions
    FOR EACH ROW
    WHEN NEW.definition_type = 'custom'
      AND NEW.code IN (${OBJECT_RESERVED_API_NAMES_SQL})
    BEGIN
      SELECT RAISE(ABORT, 'custom object API name is reserved');
    END;
  `);

  const columns = await db.all("PRAGMA table_info(object_definitions)");
  if (!columns.some((column) => column.name === "is_protected")) {
    await db.exec(
      "ALTER TABLE object_definitions ADD COLUMN is_protected INTEGER NOT NULL DEFAULT 0 CHECK(is_protected IN (0, 1))",
    );
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS metadata_schema_versions (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      current_version INTEGER NOT NULL DEFAULT 0 CHECK(current_version >= 0),
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS metadata_change_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id),
      schema_version INTEGER NOT NULL CHECK(schema_version > 0),
      entity_type TEXT NOT NULL CHECK(entity_type IN (
        'object', 'field', 'relation', 'view', 'layout', 'workflow'
      )),
      entity_id TEXT NOT NULL,
      entity_code TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('create', 'update', 'delete')),
      snapshot_json TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, schema_version)
    );

    CREATE INDEX IF NOT EXISTS idx_metadata_change_log_entity
      ON metadata_change_log(clinic_id, entity_type, entity_id, schema_version DESC);

    CREATE TRIGGER IF NOT EXISTS trg_metadata_change_log_append_only_update
    BEFORE UPDATE ON metadata_change_log
    FOR EACH ROW
    BEGIN
      SELECT RAISE(ABORT, 'metadata change log is append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_metadata_change_log_append_only_delete
    BEFORE DELETE ON metadata_change_log
    FOR EACH ROW
    BEGIN
      SELECT RAISE(ABORT, 'metadata change log is append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_change_insert
    AFTER INSERT ON object_definitions
    FOR EACH ROW
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1,
        updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'object', NEW.id, NEW.code, 'create',
        json_object(
          'id', NEW.id, 'type', NEW.definition_type, 'code', NEW.code,
          'singularLabel', NEW.singular_label, 'pluralLabel', NEW.plural_label,
          'icon', NEW.icon, 'description', NEW.description,
          'isProtected', json(CASE WHEN NEW.is_protected = 1 THEN 'true' ELSE 'false' END),
          'status', NEW.status
        )
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_change_update
    AFTER UPDATE ON object_definitions
    FOR EACH ROW
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1,
        updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'object', NEW.id, NEW.code, 'update',
        json_object(
          'id', NEW.id, 'type', NEW.definition_type, 'code', NEW.code,
          'singularLabel', NEW.singular_label, 'pluralLabel', NEW.plural_label,
          'icon', NEW.icon, 'description', NEW.description,
          'isProtected', json(CASE WHEN NEW.is_protected = 1 THEN 'true' ELSE 'false' END),
          'status', NEW.status
        )
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_change_delete
    AFTER DELETE ON object_definitions
    FOR EACH ROW
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (OLD.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1,
        updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT OLD.clinic_id, current_version, 'object', OLD.id, OLD.code, 'delete',
        json_object(
          'id', OLD.id, 'type', OLD.definition_type, 'code', OLD.code,
          'singularLabel', OLD.singular_label, 'pluralLabel', OLD.plural_label,
          'icon', OLD.icon, 'description', OLD.description,
          'isProtected', json(CASE WHEN OLD.is_protected = 1 THEN 'true' ELSE 'false' END),
          'status', OLD.status
        )
      FROM metadata_schema_versions WHERE clinic_id = OLD.clinic_id;
    END;
  `);

  await db.run(
    "UPDATE object_definitions SET is_protected = 1 WHERE definition_type = 'system' AND is_protected = 0",
  );

  await db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_protected_insert
    BEFORE INSERT ON object_definitions
    FOR EACH ROW
    WHEN (NEW.definition_type = 'system' AND NEW.is_protected <> 1)
      OR (NEW.definition_type = 'custom' AND NEW.is_protected <> 0)
    BEGIN
      SELECT RAISE(ABORT, 'object definition protection must be server-owned');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_immutable_type
    BEFORE UPDATE OF definition_type ON object_definitions
    FOR EACH ROW
    WHEN NEW.definition_type <> OLD.definition_type
    BEGIN
      SELECT RAISE(ABORT, 'object definition type is immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_protected_update
    BEFORE UPDATE OF is_protected, status ON object_definitions
    FOR EACH ROW
    WHEN (OLD.is_protected = 1 AND (NEW.is_protected <> 1 OR NEW.status <> 'active'))
      OR (NEW.definition_type = 'custom' AND NEW.is_protected <> 0)
    BEGIN
      SELECT RAISE(ABORT, 'protected object definition cannot be changed destructively');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_object_definitions_protected_delete
    BEFORE DELETE ON object_definitions
    FOR EACH ROW
    WHEN OLD.is_protected = 1
    BEGIN
      SELECT RAISE(ABORT, 'protected object definition cannot be deleted');
    END;
  `);
}

export async function installSystemObjectDefinitions(db, clinicId) {
  const tenantId = requireClinicId(clinicId);
  // A new clinic must own an explicit schema-version row before any metadata
  // bootstrap runs. Relying solely on change-log triggers leaves downstream
  // audited installers vulnerable to observing version 0 on a fresh tenant.
  await db.run(
    `INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
     VALUES (?, 0, CURRENT_TIMESTAMP)
     ON CONFLICT(clinic_id) DO NOTHING`,
    [tenantId],
  );
  for (const definition of SYSTEM_OBJECT_MANIFEST) {
    const apiName = resolveDefinitionApiName(definition, "object", {
      allowReserved: true,
    });
    const existing = await db.get(
      "SELECT definition_type FROM object_definitions WHERE clinic_id = ? AND code = ?",
      [tenantId, apiName],
    );
    if (existing && existing.definition_type !== "system") {
      throw new Error(
        `System object code is occupied by a non-system definition: ${apiName}`,
      );
    }
    await db.run(
      `INSERT INTO object_definitions
       (id, clinic_id, definition_type, code, singular_label, plural_label, icon, description,
        is_protected, status)
       VALUES (?, ?, 'system', ?, ?, ?, ?, ?, 1, 'active')
       ON CONFLICT(clinic_id, code) DO UPDATE SET
         singular_label = excluded.singular_label,
         plural_label = excluded.plural_label,
         icon = excluded.icon,
         description = excluded.description,
         is_protected = 1,
         status = 'active',
         updated_at = CURRENT_TIMESTAMP
       WHERE object_definitions.definition_type = 'system'
         AND (
           object_definitions.singular_label <> excluded.singular_label
           OR object_definitions.plural_label <> excluded.plural_label
           OR object_definitions.icon <> excluded.icon
           OR object_definitions.description <> excluded.description
           OR object_definitions.is_protected <> 1
           OR object_definitions.status <> 'active'
         )`,
      [
        crypto.randomUUID(),
        tenantId,
        apiName,
        definition.singularLabel,
        definition.pluralLabel,
        definition.icon,
        definition.description,
      ],
    );
  }
  await db.run(
    `UPDATE metadata_schema_versions
     SET current_version = 1, updated_at = CURRENT_TIMESTAMP
     WHERE clinic_id = ? AND current_version < 1`,
    [tenantId],
  );
}

export async function initializeSystemObjectDefinitions(db) {
  const clinics = await db.all("SELECT id FROM clinics ORDER BY id");
  for (const clinic of clinics) {
    await withTransaction(db, (tx) =>
      installSystemObjectDefinitions(tx, Number(clinic.id)),
    );
  }
}

function requireClinicId(clinicId) {
  if (!Number.isSafeInteger(clinicId) || clinicId <= 0) {
    throw new TypeError("clinicId must be a positive integer");
  }
  return clinicId;
}

function requireUuid(value) {
  const id = String(value || "").trim().toLowerCase();
  if (!UUID_PATTERN.test(id)) throw new TypeError("id must be a canonical UUID");
  return id;
}

function requireEnum(value, allowed, field) {
  if (!allowed.includes(value)) {
    throw new TypeError(`${field} must be one of: ${allowed.join(", ")}`);
  }
  return value;
}

function requireText(value, field, maxLength) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > maxLength) {
    throw new TypeError(`${field} must contain 1-${maxLength} characters`);
  }
  return normalized;
}

function optionalText(value, field, maxLength) {
  const normalized = String(value || "").trim();
  if (normalized.length > maxLength) {
    throw new TypeError(`${field} must contain no more than ${maxLength} characters`);
  }
  return normalized;
}

function mapObjectDefinition(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.id,
    clinicId: row.clinic_id,
    type: row.definition_type,
    code: row.code,
    apiName: row.code,
    singularLabel: row.singular_label,
    pluralLabel: row.plural_label,
    icon: row.icon,
    description: row.description,
    isProtected: row.is_protected === 1,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toObjectAuditSnapshot(definition) {
  if (!definition) return null;
  return {
    id: definition.id,
    apiName: definition.apiName,
    type: definition.type,
    status: definition.status,
    isProtected: definition.isProtected,
    singularLabel: definition.singularLabel,
    pluralLabel: definition.pluralLabel,
    icon: definition.icon,
    description: definition.description,
  };
}

async function getSchemaVersion(db, clinicId) {
  const row = await db.get(
    "SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?",
    [clinicId],
  );
  return Number(row?.current_version || 0);
}

export function createObjectDefinitionRegistry(db) {
  const tenantCaches = new Map();

  function getTenantCache(clinicId) {
    let cache = tenantCaches.get(clinicId);
    if (!cache) {
      cache = { byId: new Map(), byCode: new Map(), lists: new Map() };
      tenantCaches.set(clinicId, cache);
    }
    return cache;
  }

  function invalidateTenant(clinicId) {
    tenantCaches.delete(requireClinicId(clinicId));
  }

  return Object.freeze({
    async create(clinicId, input, auditContext) {
      const tenantId = requireClinicId(clinicId);
      const audit = normalizeMetadataAuditContext(tenantId, auditContext);
      const id = input.id ? requireUuid(input.id) : crypto.randomUUID();
      const definition = {
        id,
        clinicId: tenantId,
        type: requireEnum(input.type, OBJECT_DEFINITION_TYPES, "type"),
        code: resolveDefinitionApiName(input, "object"),
        singularLabel: requireText(input.singularLabel, "singularLabel", 120),
        pluralLabel: requireText(input.pluralLabel, "pluralLabel", 120),
        icon: optionalText(input.icon, "icon", 120),
        description: optionalText(input.description, "description", 2000),
        status: requireEnum(
          input.status || "active",
          OBJECT_DEFINITION_STATUSES,
          "status",
        ),
      };
      if (definition.type !== "custom") {
        throw new TypeError(
          "system object definitions are installed only from the server manifest",
        );
      }
      const conflict = await db.get(
        "SELECT id FROM object_definitions WHERE clinic_id = ? AND code = ?",
        [tenantId, definition.code],
      );
      if (conflict) {
        throw new TypeError(`object apiName already exists: ${definition.code}`);
      }
      let created;
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO object_definitions
           (id, clinic_id, definition_type, code, singular_label, plural_label, icon, description,
            is_protected, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          [
            definition.id,
            definition.clinicId,
            definition.type,
            definition.code,
            definition.singularLabel,
            definition.pluralLabel,
            definition.icon,
            definition.description,
            definition.status,
          ],
        );
        created = mapObjectDefinition(
          await tx.get(
            "SELECT * FROM object_definitions WHERE clinic_id = ? AND id = ?",
            [tenantId, id],
          ),
        );
        await writeMetadataSecurityAudit(tx, {
          context: audit,
          action: "create",
          entityType: "metadata_object_definition",
          entityId: id,
          schemaVersion: await getSchemaVersion(tx, tenantId),
          after: toObjectAuditSnapshot(created),
        });
      });
      invalidateTenant(tenantId);
      return this.getById(tenantId, id);
    },

    async getById(clinicId, id) {
      const tenantId = requireClinicId(clinicId);
      const definitionId = requireUuid(id);
      const cache = getTenantCache(tenantId);
      if (cache.byId.has(definitionId)) return cache.byId.get(definitionId);
      const row = await db.get(
        "SELECT * FROM object_definitions WHERE clinic_id = ? AND id = ?",
        [tenantId, definitionId],
      );
      const definition = mapObjectDefinition(row);
      cache.byId.set(definitionId, definition);
      if (definition) cache.byCode.set(definition.code, definition);
      return definition;
    },

    async getByCode(clinicId, code) {
      const tenantId = requireClinicId(clinicId);
      const objectCode = normalizeDefinitionApiName(code, "object");
      const cache = getTenantCache(tenantId);
      if (cache.byCode.has(objectCode)) return cache.byCode.get(objectCode);
      const row = await db.get(
        "SELECT * FROM object_definitions WHERE clinic_id = ? AND code = ?",
        [tenantId, objectCode],
      );
      const definition = mapObjectDefinition(row);
      cache.byCode.set(objectCode, definition);
      if (definition) cache.byId.set(definition.id, definition);
      return definition;
    },

    async list(clinicId, { statuses = OBJECT_DEFINITION_STATUSES } = {}) {
      const tenantId = requireClinicId(clinicId);
      if (!Array.isArray(statuses) || statuses.length === 0) return [];
      const normalizedStatuses = [
        ...new Set(
          statuses.map((status) =>
            requireEnum(status, OBJECT_DEFINITION_STATUSES, "status"),
          ),
        ),
      ].sort();
      const cache = getTenantCache(tenantId);
      const cacheKey = normalizedStatuses.join(",");
      if (cache.lists.has(cacheKey)) return cache.lists.get(cacheKey);
      const placeholders = normalizedStatuses.map(() => "?").join(", ");
      const rows = await db.all(
        `SELECT * FROM object_definitions
         WHERE clinic_id = ? AND status IN (${placeholders})
         ORDER BY plural_label, code`,
        [tenantId, ...normalizedStatuses],
      );
      const definitions = Object.freeze(rows.map(mapObjectDefinition));
      for (const definition of definitions) {
        cache.byId.set(definition.id, definition);
        cache.byCode.set(definition.code, definition);
      }
      cache.lists.set(cacheKey, definitions);
      return definitions;
    },

    async updatePresentation(clinicId, id, input, auditContext) {
      const tenantId = requireClinicId(clinicId);
      const definitionId = requireUuid(id);
      const audit = normalizeMetadataAuditContext(tenantId, auditContext);
      let updated = null;
      await withTransaction(db, async (tx) => {
        const before = mapObjectDefinition(
          await tx.get(
            "SELECT * FROM object_definitions WHERE clinic_id = ? AND id = ?",
            [tenantId, definitionId],
          ),
        );
        if (!before) return;
        await tx.run(
          `UPDATE object_definitions SET
             singular_label = ?, plural_label = ?, icon = ?, description = ?,
             updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ?`,
          [
            requireText(input.singularLabel, "singularLabel", 120),
            requireText(input.pluralLabel, "pluralLabel", 120),
            optionalText(input.icon, "icon", 120),
            optionalText(input.description, "description", 2000),
            tenantId,
            definitionId,
          ],
        );
        updated = mapObjectDefinition(
          await tx.get(
            "SELECT * FROM object_definitions WHERE clinic_id = ? AND id = ?",
            [tenantId, definitionId],
          ),
        );
        await writeMetadataSecurityAudit(tx, {
          context: audit,
          action: "update",
          entityType: "metadata_object_definition",
          entityId: definitionId,
          schemaVersion: await getSchemaVersion(tx, tenantId),
          before: toObjectAuditSnapshot(before),
          after: toObjectAuditSnapshot(updated),
        });
      });
      if (updated) invalidateTenant(tenantId);
      return updated ? this.getById(tenantId, definitionId) : null;
    },

    invalidate(clinicId) {
      invalidateTenant(clinicId);
    },

    invalidateAll() {
      tenantCaches.clear();
    },

    async getSchemaVersion(clinicId) {
      return getSchemaVersion(db, requireClinicId(clinicId));
    },

    async listChanges(clinicId, { afterVersion = 0, limit = 100 } = {}) {
      const tenantId = requireClinicId(clinicId);
      if (!Number.isSafeInteger(afterVersion) || afterVersion < 0) {
        throw new TypeError("afterVersion must be a non-negative integer");
      }
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 200) {
        throw new TypeError("limit must be an integer between 1 and 200");
      }
      const rows = await db.all(
        `SELECT schema_version, entity_type, entity_id, entity_code, action,
                snapshot_json, created_at
         FROM metadata_change_log
         WHERE clinic_id = ? AND schema_version > ?
         ORDER BY schema_version
         LIMIT ?`,
        [tenantId, afterVersion, limit],
      );
      return rows.map((row) => ({
        schemaVersion: row.schema_version,
        entityType: row.entity_type,
        entityId: row.entity_id,
        entityCode: row.entity_code,
        action: row.action,
        snapshot: JSON.parse(row.snapshot_json),
        createdAt: row.created_at,
      }));
    },
  });
}
