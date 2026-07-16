import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import {
  normalizeMetadataAuditContext,
  writeMetadataSecurityAudit,
} from "./security-audit.js";

export const VIEW_TYPES = Object.freeze(["table", "kanban", "calendar"]);
export const VIEW_VISIBILITIES = Object.freeze(["personal", "shared"]);
export const VIEW_STATUSES = Object.freeze(["active", "deactivated", "destroyed"]);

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
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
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

    async list(clinicId, { objectId, status = "active", limit = 200 } = {}) {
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
      params.push(normalizedLimit);
      const rows = await db.all(
        `SELECT * FROM view_definitions
         WHERE clinic_id = ? AND status = ?${objectFilter}
         ORDER BY position, name, id LIMIT ?`,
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
      const id = crypto.randomUUID();
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO view_definitions
             (id, clinic_id, object_definition_id, view_type, owner_membership_id,
              visibility, name, icon, position)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, tenantId, objectId,
            requireEnum(input.type, VIEW_TYPES, "type"), ownerMembershipId,
            requireEnum(input.visibility, VIEW_VISIBILITIES, "visibility"),
            requireText(input.name, "name", 120), optionalIcon(input.icon),
            requirePosition(input.position)],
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
      const next = {
        ownerMembershipId,
        visibility: input.visibility === undefined ? before.visibility
          : requireEnum(input.visibility, VIEW_VISIBILITIES, "visibility"),
        name: input.name === undefined ? before.name : requireText(input.name, "name", 120),
        icon: input.icon === undefined ? before.icon : optionalIcon(input.icon),
        position: input.position === undefined ? before.position : requirePosition(input.position),
      };
      if (
        next.ownerMembershipId === before.ownerMembershipId &&
        next.visibility === before.visibility && next.name === before.name &&
        next.icon === before.icon && next.position === before.position
      ) return before;
      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE view_definitions SET owner_membership_id = ?, visibility = ?,
             name = ?, icon = ?, position = ?, updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ?`,
          [next.ownerMembershipId, next.visibility, next.name, next.icon,
            next.position, tenantId, before.id],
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
