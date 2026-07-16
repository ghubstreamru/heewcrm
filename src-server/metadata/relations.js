import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { writeMetadataSecurityAudit } from "./security-audit.js";

export const RELATION_CARDINALITIES = Object.freeze(["many_to_one", "many_to_many"]);

function requireClinicId(value) {
  if (!Number.isInteger(value) || value <= 0) throw new TypeError("clinicId must be a positive integer");
  return value;
}

function requireUuid(value, name = "id") {
  const normalized = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalized)) {
    throw new TypeError(`${name} must be a UUID`);
  }
  return normalized;
}

function requireText(value, name, maximum = 120) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > maximum) throw new TypeError(`${name} must contain 1-${maximum} characters`);
  return normalized;
}

function requireCode(value) {
  const code = String(value || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,62}$/.test(code)) throw new TypeError("relation code is invalid");
  return code;
}

function mapDefinition(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.id,
    clinicId: row.clinic_id,
    code: row.code,
    sourceObjectId: row.source_object_definition_id,
    targetObjectId: row.target_object_definition_id,
    sourceLabel: row.source_label,
    targetLabel: row.target_label,
    cardinality: row.cardinality,
    junctionObjectId: row.junction_object_definition_id || null,
    isProtected: row.is_protected === 1,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

async function schemaVersion(db, clinicId) {
  const row = await db.get("SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?", [clinicId]);
  return Number(row?.current_version || 0);
}

export async function initializeRelationDefinitions(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS relation_definitions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      source_object_definition_id TEXT NOT NULL,
      target_object_definition_id TEXT NOT NULL,
      source_label TEXT NOT NULL,
      target_label TEXT NOT NULL,
      cardinality TEXT NOT NULL CHECK(cardinality IN ('many_to_one', 'many_to_many')),
      junction_object_definition_id TEXT,
      is_protected INTEGER NOT NULL DEFAULT 0 CHECK(is_protected IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'deactivated', 'destroyed')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, code),
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, source_object_definition_id)
        REFERENCES object_definitions(clinic_id, id) ON DELETE RESTRICT,
      FOREIGN KEY(clinic_id, target_object_definition_id)
        REFERENCES object_definitions(clinic_id, id) ON DELETE RESTRICT,
      FOREIGN KEY(clinic_id, junction_object_definition_id)
        REFERENCES object_definitions(clinic_id, id) ON DELETE RESTRICT,
      CHECK((cardinality = 'many_to_many') = (junction_object_definition_id IS NOT NULL))
    );

    CREATE TABLE IF NOT EXISTS relation_values (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      relation_definition_id TEXT NOT NULL,
      source_record_id TEXT NOT NULL,
      target_record_id TEXT NOT NULL,
      junction_record_id TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      deactivated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deactivated_at DATETIME,
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, relation_definition_id)
        REFERENCES relation_definitions(clinic_id, id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_relation_values_source
      ON relation_values(clinic_id, relation_definition_id, source_record_id, status);
    CREATE INDEX IF NOT EXISTS idx_relation_values_target
      ON relation_values(clinic_id, relation_definition_id, target_record_id, status);

    CREATE TRIGGER IF NOT EXISTS trg_relation_definitions_no_delete
    BEFORE DELETE ON relation_definitions FOR EACH ROW BEGIN
      SELECT RAISE(ABORT, 'relation definitions cannot be physically deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_relation_definitions_protected
    BEFORE UPDATE ON relation_definitions FOR EACH ROW
    WHEN OLD.is_protected = 1 AND (
      NEW.is_protected <> 1 OR NEW.status <> 'active' OR NEW.code <> OLD.code OR
      NEW.source_object_definition_id <> OLD.source_object_definition_id OR
      NEW.target_object_definition_id <> OLD.target_object_definition_id OR
      NEW.cardinality <> OLD.cardinality OR
      COALESCE(NEW.junction_object_definition_id, '') <> COALESCE(OLD.junction_object_definition_id, '')
    ) BEGIN
      SELECT RAISE(ABORT, 'protected relation definition cannot be changed destructively');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_relation_definitions_change_insert
    AFTER INSERT ON relation_definitions FOR EACH ROW BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'relation', NEW.id, NEW.code, 'create',
        json_object('id', NEW.id, 'code', NEW.code, 'sourceObjectId', NEW.source_object_definition_id,
          'targetObjectId', NEW.target_object_definition_id, 'cardinality', NEW.cardinality,
          'status', NEW.status)
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_relation_definitions_change_update
    AFTER UPDATE ON relation_definitions FOR EACH ROW
    WHEN NEW.source_label <> OLD.source_label OR NEW.target_label <> OLD.target_label OR NEW.status <> OLD.status
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'relation', NEW.id, NEW.code, 'update',
        json_object('id', NEW.id, 'code', NEW.code, 'sourceObjectId', NEW.source_object_definition_id,
          'targetObjectId', NEW.target_object_definition_id, 'cardinality', NEW.cardinality,
          'status', NEW.status)
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;
  `);
}

export async function installClientManagerRelation(db, clinicId) {
  const tenantId = requireClinicId(clinicId);
  const objects = await db.all(
    "SELECT id, code FROM object_definitions WHERE clinic_id = ? AND code IN ('client', 'membership') AND status = 'active'",
    [tenantId],
  );
  const ids = Object.fromEntries(objects.map((item) => [item.code, item.id]));
  if (!ids.client || !ids.membership) throw new TypeError("client and membership definitions are required");
  const existing = await db.get(
    "SELECT id FROM relation_definitions WHERE clinic_id = ? AND code = 'client_manager'",
    [tenantId],
  );
  if (existing) {
    await db.run(
      `UPDATE relation_definitions SET source_label = 'Менеджер', target_label = 'Клиенты',
         is_protected = 1, status = 'active', updated_at = CURRENT_TIMESTAMP
       WHERE clinic_id = ? AND id = ?`,
      [tenantId, existing.id],
    );
    return existing.id;
  }
  const id = crypto.randomUUID();
  await db.run(
    `INSERT INTO relation_definitions
       (id, clinic_id, code, source_object_definition_id, target_object_definition_id,
        source_label, target_label, cardinality, is_protected, status)
     VALUES (?, ?, 'client_manager', ?, ?, 'Менеджер', 'Клиенты', 'many_to_one', 1, 'active')`,
    [id, tenantId, ids.client, ids.membership],
  );
  return id;
}

export function createRelationRegistry(db, { resolveRecord } = {}) {
  if (typeof resolveRecord !== "function") throw new TypeError("relation record resolver is required");

  async function definition(clinicId, idOrCode) {
    const tenantId = requireClinicId(clinicId);
    const value = String(idOrCode || "").trim();
    const row = await db.get(
      `SELECT * FROM relation_definitions WHERE clinic_id = ? AND ${value.includes("-") ? "id" : "code"} = ?`,
      [tenantId, value],
    );
    return mapDefinition(row);
  }

  async function validateRecord(tenantId, objectId, recordId, { allowInactive = false } = {}) {
    const object = await db.get(
      "SELECT id, code FROM object_definitions WHERE clinic_id = ? AND id = ? AND status = 'active'",
      [tenantId, objectId],
    );
    if (!object) throw new TypeError("relation object definition was not found");
    const record = await resolveRecord({ clinicId: tenantId, objectCode: object.code, recordId: String(recordId) });
    if (!record || record.exists === false) throw new TypeError("related record was not found");
    if (record.clinicId !== tenantId) throw new TypeError("related record belongs to another clinic");
    if (!allowInactive && record.status !== "active") throw new TypeError("related record is not active");
    return Object.freeze({ ...record, id: String(recordId) });
  }

  return Object.freeze({
    getDefinition: definition,

    async create(clinicId, input, auditContext) {
      const tenantId = requireClinicId(clinicId);
      const cardinality = String(input.cardinality || "");
      if (!RELATION_CARDINALITIES.includes(cardinality)) throw new TypeError("relation cardinality is invalid");
      const sourceObjectId = requireUuid(input.sourceObjectId, "sourceObjectId");
      const targetObjectId = requireUuid(input.targetObjectId, "targetObjectId");
      const junctionObjectId = input.junctionObjectId ? requireUuid(input.junctionObjectId, "junctionObjectId") : null;
      const objects = await db.all(
        `SELECT id, definition_type FROM object_definitions
         WHERE clinic_id = ? AND id IN (?, ?) AND status = 'active'`,
        [tenantId, sourceObjectId, targetObjectId],
      );
      if (objects.length !== new Set([sourceObjectId, targetObjectId]).size) throw new TypeError("relation objects were not found in this clinic");
      if (cardinality === "many_to_many") {
        const junction = await db.get(
          "SELECT id FROM object_definitions WHERE clinic_id = ? AND id = ? AND definition_type = 'custom' AND status = 'active'",
          [tenantId, junctionObjectId],
        );
        if (!junction) throw new TypeError("many-to-many relation requires an active custom junction object");
      } else if (junctionObjectId) throw new TypeError("many-to-one relation cannot use a junction object");
      const id = crypto.randomUUID();
      const code = requireCode(input.code);
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO relation_definitions
             (id, clinic_id, code, source_object_definition_id, target_object_definition_id,
              source_label, target_label, cardinality, junction_object_definition_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, tenantId, code, sourceObjectId, targetObjectId,
            requireText(input.sourceLabel, "sourceLabel"), requireText(input.targetLabel, "targetLabel"),
            cardinality, junctionObjectId],
        );
        await writeMetadataSecurityAudit(tx, {
          context: auditContext,
          action: "create",
          entityType: "metadata_relation_definition",
          entityId: id,
          schemaVersion: await schemaVersion(tx, tenantId),
          after: { id, apiName: code, sourceObjectId, targetObjectId, cardinality, junctionObjectId, status: "active" },
        });
      });
      return definition(tenantId, id);
    },

    async setManyToOne(clinicId, idOrCode, sourceRecordId, targetRecordId, actor = {}) {
      const tenantId = requireClinicId(clinicId);
      const relation = await definition(tenantId, idOrCode);
      if (!relation || relation.status !== "active" || relation.cardinality !== "many_to_one") {
        throw new TypeError("active many-to-one relation was not found");
      }
      await validateRecord(tenantId, relation.sourceObjectId, sourceRecordId);
      await validateRecord(tenantId, relation.targetObjectId, targetRecordId);
      return withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE relation_values SET status = 'deactivated', deactivated_at = CURRENT_TIMESTAMP,
             deactivated_by_account_id = ?
           WHERE clinic_id = ? AND relation_definition_id = ? AND source_record_id = ? AND status = 'active'`,
          [actor.accountId || null, tenantId, relation.id, String(sourceRecordId)],
        );
        const id = crypto.randomUUID();
        await tx.run(
          `INSERT INTO relation_values
             (id, clinic_id, relation_definition_id, source_record_id, target_record_id, created_by_account_id)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [id, tenantId, relation.id, String(sourceRecordId), String(targetRecordId), actor.accountId || null],
        );
        return Object.freeze({ id, sourceRecordId: String(sourceRecordId), targetRecordId: String(targetRecordId) });
      });
    },

    async linkManyToMany(clinicId, idOrCode, sourceRecordId, targetRecordId, actor = {}) {
      const tenantId = requireClinicId(clinicId);
      const relation = await definition(tenantId, idOrCode);
      if (!relation || relation.status !== "active" || relation.cardinality !== "many_to_many") {
        throw new TypeError("active many-to-many relation was not found");
      }
      await validateRecord(tenantId, relation.sourceObjectId, sourceRecordId);
      await validateRecord(tenantId, relation.targetObjectId, targetRecordId);
      const duplicate = await db.get(
        `SELECT id FROM relation_values WHERE clinic_id = ? AND relation_definition_id = ?
         AND source_record_id = ? AND target_record_id = ? AND status = 'active'`,
        [tenantId, relation.id, String(sourceRecordId), String(targetRecordId)],
      );
      if (duplicate) return Object.freeze({ id: duplicate.id, sourceRecordId: String(sourceRecordId), targetRecordId: String(targetRecordId) });
      const id = crypto.randomUUID();
      const junctionRecordId = crypto.randomUUID();
      await db.run(
        `INSERT INTO relation_values
           (id, clinic_id, relation_definition_id, source_record_id, target_record_id,
            junction_record_id, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, tenantId, relation.id, String(sourceRecordId), String(targetRecordId), junctionRecordId, actor.accountId || null],
      );
      return Object.freeze({ id, junctionRecordId, sourceRecordId: String(sourceRecordId), targetRecordId: String(targetRecordId) });
    },

    async getManyToOne(clinicId, idOrCode, sourceRecordId) {
      const tenantId = requireClinicId(clinicId);
      const relation = await definition(tenantId, idOrCode);
      if (!relation) return null;
      const link = await db.get(
        `SELECT * FROM relation_values WHERE clinic_id = ? AND relation_definition_id = ?
         AND source_record_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`,
        [tenantId, relation.id, String(sourceRecordId)],
      );
      if (!link) return null;
      const target = await validateRecord(tenantId, relation.targetObjectId, link.target_record_id, { allowInactive: true });
      return Object.freeze({
        id: link.id,
        sourceRecordId: link.source_record_id,
        targetRecordId: link.target_record_id,
        target,
        targetIsActive: target.status === "active",
      });
    },

    async listSides(clinicId, idOrCode) {
      const relation = await definition(clinicId, idOrCode);
      if (!relation) return null;
      return Object.freeze({
        source: Object.freeze({ objectId: relation.sourceObjectId, label: relation.sourceLabel,
          cardinality: relation.cardinality === "many_to_one" ? "many_to_one" : "many_to_many" }),
        target: Object.freeze({ objectId: relation.targetObjectId, label: relation.targetLabel,
          cardinality: relation.cardinality === "many_to_one" ? "one_to_many" : "many_to_many" }),
      });
    },
  });
}
