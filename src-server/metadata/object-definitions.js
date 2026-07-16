import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

export const OBJECT_DEFINITION_TYPES = Object.freeze(["system", "custom"]);
export const OBJECT_DEFINITION_STATUSES = Object.freeze([
  "active",
  "deactivated",
  "destroyed",
]);

export const SYSTEM_OBJECT_MANIFEST_VERSION = 1;
export const SYSTEM_OBJECT_MANIFEST = Object.freeze([
  Object.freeze({
    code: "client",
    singularLabel: "Клиент",
    pluralLabel: "Клиенты",
    icon: "users",
    description: "Владелец животного и получатель услуг клиники.",
  }),
  Object.freeze({
    code: "pet",
    singularLabel: "Питомец",
    pluralLabel: "Питомцы",
    icon: "paw-print",
    description: "Пациент клиники с отдельной клинической историей.",
  }),
  Object.freeze({
    code: "appointment",
    singularLabel: "Приём",
    pluralLabel: "Приёмы",
    icon: "calendar-days",
    description: "Запланированный или проведённый визит питомца в клинику.",
  }),
  Object.freeze({
    code: "medical_record",
    singularLabel: "Медицинская карта",
    pluralLabel: "Медицинские карты",
    icon: "stethoscope",
    description: "Версионируемая клиническая запись по приёму питомца.",
  }),
  Object.freeze({
    code: "invoice",
    singularLabel: "Счёт",
    pluralLabel: "Счета",
    icon: "receipt-text",
    description: "Финансовое начисление за услуги и товары клиники.",
  }),
  Object.freeze({
    code: "payment",
    singularLabel: "Платёж",
    pluralLabel: "Платежи",
    icon: "banknote",
    description: "Оплата, возврат или другая операция по счёту.",
  }),
  Object.freeze({
    code: "membership",
    singularLabel: "Сотрудник",
    pluralLabel: "Сотрудники",
    icon: "user-round",
    description: "Участник клиники с ролью и серверными полномочиями.",
  }),
  Object.freeze({
    code: "branch",
    singularLabel: "Филиал",
    pluralLabel: "Филиалы",
    icon: "building-2",
    description: "Подразделение клиники, в котором оказываются услуги.",
  }),
  Object.freeze({
    code: "task",
    singularLabel: "Задача",
    pluralLabel: "Задачи",
    icon: "list-checks",
    description: "Рабочая задача или звонок с ответственным и сроком.",
  }),
]);

const OBJECT_CODE_PATTERN = /^[a-z][a-z0-9_]{1,62}$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  `);
}

export async function installSystemObjectDefinitions(db, clinicId) {
  const tenantId = requireClinicId(clinicId);
  for (const definition of SYSTEM_OBJECT_MANIFEST) {
    const result = await db.run(
      `INSERT INTO object_definitions
       (id, clinic_id, definition_type, code, singular_label, plural_label, icon, description, status)
       VALUES (?, ?, 'system', ?, ?, ?, ?, ?, 'active')
       ON CONFLICT(clinic_id, code) DO UPDATE SET
         singular_label = excluded.singular_label,
         plural_label = excluded.plural_label,
         icon = excluded.icon,
         description = excluded.description,
         updated_at = CURRENT_TIMESTAMP
       WHERE object_definitions.definition_type = 'system'`,
      [
        crypto.randomUUID(),
        tenantId,
        definition.code,
        definition.singularLabel,
        definition.pluralLabel,
        definition.icon,
        definition.description,
      ],
    );
    if (result.changes !== 1) {
      throw new Error(
        `System object code is occupied by a non-system definition: ${definition.code}`,
      );
    }
  }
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

function normalizeCode(value) {
  const code = String(value || "").trim().toLowerCase();
  if (!OBJECT_CODE_PATTERN.test(code)) {
    throw new TypeError(
      "code must contain 2-63 lowercase Latin letters, digits or underscores and start with a letter",
    );
  }
  return code;
}

function mapObjectDefinition(row) {
  if (!row) return null;
  return {
    id: row.id,
    clinicId: row.clinic_id,
    type: row.definition_type,
    code: row.code,
    singularLabel: row.singular_label,
    pluralLabel: row.plural_label,
    icon: row.icon,
    description: row.description,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createObjectDefinitionRegistry(db) {
  return Object.freeze({
    async create(clinicId, input) {
      const tenantId = requireClinicId(clinicId);
      const id = input.id ? requireUuid(input.id) : crypto.randomUUID();
      const definition = {
        id,
        clinicId: tenantId,
        type: requireEnum(input.type, OBJECT_DEFINITION_TYPES, "type"),
        code: normalizeCode(input.code),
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
      await db.run(
        `INSERT INTO object_definitions
         (id, clinic_id, definition_type, code, singular_label, plural_label, icon, description, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      return this.getById(tenantId, id);
    },

    async getById(clinicId, id) {
      const row = await db.get(
        "SELECT * FROM object_definitions WHERE clinic_id = ? AND id = ?",
        [requireClinicId(clinicId), requireUuid(id)],
      );
      return mapObjectDefinition(row);
    },

    async getByCode(clinicId, code) {
      const row = await db.get(
        "SELECT * FROM object_definitions WHERE clinic_id = ? AND code = ?",
        [requireClinicId(clinicId), normalizeCode(code)],
      );
      return mapObjectDefinition(row);
    },

    async list(clinicId, { statuses = OBJECT_DEFINITION_STATUSES } = {}) {
      requireClinicId(clinicId);
      if (!Array.isArray(statuses) || statuses.length === 0) return [];
      const normalizedStatuses = statuses.map((status) =>
        requireEnum(status, OBJECT_DEFINITION_STATUSES, "status"),
      );
      const placeholders = normalizedStatuses.map(() => "?").join(", ");
      const rows = await db.all(
        `SELECT * FROM object_definitions
         WHERE clinic_id = ? AND status IN (${placeholders})
         ORDER BY plural_label, code`,
        [clinicId, ...normalizedStatuses],
      );
      return rows.map(mapObjectDefinition);
    },

    async updatePresentation(clinicId, id, input) {
      const tenantId = requireClinicId(clinicId);
      const definitionId = requireUuid(id);
      const result = await db.run(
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
      return result.changes === 0 ? null : this.getById(tenantId, definitionId);
    },
  });
}
