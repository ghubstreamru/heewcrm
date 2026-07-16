import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import {
  normalizeMetadataAuditContext,
  writeMetadataSecurityAudit,
} from "./security-audit.js";

export const LAYOUT_SCOPES = Object.freeze(["global", "role", "branch", "role_branch"]);
export const LAYOUT_STATUSES = Object.freeze(["draft", "published", "deactivated"]);
export const LAYOUT_WIDGET_TYPES = Object.freeze([
  "fields", "related_records", "timeline", "clinical_header",
  "financial_summary", "notes", "attachments",
]);

export const PROTECTED_LAYOUT_WIDGETS = Object.freeze({
  client: Object.freeze(["identity"]),
  pet: Object.freeze(["clinical_header", "medical_timeline"]),
  medical_record: Object.freeze(["clinical_header"]),
  invoice: Object.freeze(["financial_summary"]),
});

function positiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) throw new TypeError(`${name} must be a positive integer`);
  return value;
}

function nonNegativeInteger(value, name) {
  if (!Number.isInteger(value) || value < 0) throw new TypeError(`${name} must be a non-negative integer`);
  return value;
}

function uuid(value, name = "id") {
  const normalized = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalized)) {
    throw new TypeError(`${name} must be a UUID`);
  }
  return normalized;
}

function textValue(value, name, maximum = 120) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > maximum) throw new TypeError(`${name} must contain 1-${maximum} characters`);
  return normalized;
}

function codeValue(value, name = "code") {
  const normalized = String(value || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,62}$/.test(normalized)) throw new TypeError(`${name} is invalid`);
  return normalized;
}

function enumValue(value, values, name) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!values.includes(normalized)) throw new TypeError(`${name} must be one of: ${values.join(", ")}`);
  return normalized;
}

function parseJson(value, fallback) {
  try { return JSON.parse(value); } catch { return fallback; }
}

async function currentSchemaVersion(db, clinicId) {
  const row = await db.get("SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?", [clinicId]);
  return Number(row?.current_version || 0);
}

function mapLayout(row, tabs = []) {
  if (!row) return null;
  return Object.freeze({
    id: row.id,
    clinicId: row.clinic_id,
    objectId: row.object_definition_id,
    objectCode: row.object_code,
    ownerMembershipId: row.owner_membership_id,
    name: row.name,
    scope: row.scope,
    roleId: row.target_role_id || null,
    branchId: row.target_branch_id || null,
    status: row.status,
    version: row.version,
    position: row.position,
    isSystem: row.is_system === 1,
    tabs: Object.freeze(tabs.map((tab) => Object.freeze({
      id: tab.id,
      code: tab.code,
      label: tab.label,
      position: tab.position,
      widgets: Object.freeze((tab.widgets || []).map((widget) => Object.freeze({
        id: widget.id,
        code: widget.code,
        type: widget.widget_type,
        title: widget.title,
        fieldCodes: Object.freeze(parseJson(widget.field_codes_json, [])),
        settings: Object.freeze(parseJson(widget.settings_json, {})),
        position: widget.position,
        isProtected: widget.is_protected === 1,
      }))),
    }))),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export async function initializeLayoutDefinitions(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS layout_definitions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      object_definition_id TEXT NOT NULL,
      owner_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      scope TEXT NOT NULL DEFAULT 'global'
        CHECK(scope IN ('global', 'role', 'branch', 'role_branch')),
      target_role_id INTEGER REFERENCES clinic_roles(id) ON DELETE RESTRICT,
      target_branch_id INTEGER REFERENCES clinic_branches(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'draft'
        CHECK(status IN ('draft', 'published', 'deactivated')),
      version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
      position INTEGER NOT NULL DEFAULT 0 CHECK(position >= 0),
      is_system INTEGER NOT NULL DEFAULT 0 CHECK(is_system IN (0, 1)),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, object_definition_id)
        REFERENCES object_definitions(clinic_id, id) ON DELETE RESTRICT,
      CHECK(length(name) BETWEEN 1 AND 120),
      CHECK((scope = 'global' AND target_role_id IS NULL AND target_branch_id IS NULL)
        OR (scope = 'role' AND target_role_id IS NOT NULL AND target_branch_id IS NULL)
        OR (scope = 'branch' AND target_role_id IS NULL AND target_branch_id IS NOT NULL)
        OR (scope = 'role_branch' AND target_role_id IS NOT NULL AND target_branch_id IS NOT NULL))
    );

    CREATE TABLE IF NOT EXISTS layout_tabs (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL,
      layout_definition_id TEXT NOT NULL,
      code TEXT NOT NULL,
      label TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0 CHECK(position >= 0),
      UNIQUE(clinic_id, layout_definition_id, code),
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, layout_definition_id)
        REFERENCES layout_definitions(clinic_id, id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS layout_widgets (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL,
      layout_definition_id TEXT NOT NULL,
      layout_tab_id TEXT NOT NULL,
      code TEXT NOT NULL,
      widget_type TEXT NOT NULL CHECK(widget_type IN (
        'fields', 'related_records', 'timeline', 'clinical_header',
        'financial_summary', 'notes', 'attachments'
      )),
      title TEXT NOT NULL,
      field_codes_json TEXT NOT NULL DEFAULT '[]'
        CHECK(json_valid(field_codes_json) AND json_type(field_codes_json) = 'array'),
      settings_json TEXT NOT NULL DEFAULT '{}'
        CHECK(json_valid(settings_json) AND json_type(settings_json) = 'object'),
      position INTEGER NOT NULL DEFAULT 0 CHECK(position >= 0),
      is_protected INTEGER NOT NULL DEFAULT 0 CHECK(is_protected IN (0, 1)),
      UNIQUE(clinic_id, layout_definition_id, code),
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, layout_definition_id)
        REFERENCES layout_definitions(clinic_id, id) ON DELETE CASCADE,
      FOREIGN KEY(clinic_id, layout_tab_id)
        REFERENCES layout_tabs(clinic_id, id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_layout_definitions_effective
      ON layout_definitions(clinic_id, object_definition_id, status, scope, position);
    CREATE INDEX IF NOT EXISTS idx_layout_tabs_order
      ON layout_tabs(clinic_id, layout_definition_id, position);
    CREATE INDEX IF NOT EXISTS idx_layout_widgets_order
      ON layout_widgets(clinic_id, layout_definition_id, layout_tab_id, position);

    CREATE TRIGGER IF NOT EXISTS trg_layout_definitions_owner_tenant
    BEFORE INSERT ON layout_definitions FOR EACH ROW
    WHEN NOT EXISTS (
      SELECT 1 FROM memberships WHERE id = NEW.owner_membership_id AND clinic_id = NEW.clinic_id
    ) BEGIN
      SELECT RAISE(ABORT, 'layout owner belongs to another clinic');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_layout_definitions_targets_tenant
    BEFORE INSERT ON layout_definitions FOR EACH ROW
    WHEN (NEW.target_role_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM clinic_roles WHERE id = NEW.target_role_id AND clinic_id = NEW.clinic_id AND status = 'active'
    )) OR (NEW.target_branch_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM clinic_branches b JOIN clinics c ON c.id = NEW.clinic_id
      WHERE b.id = NEW.target_branch_id AND b.subdomain = c.subdomain AND b.status = 'active'
    )) BEGIN
      SELECT RAISE(ABORT, 'layout target belongs to another clinic or is inactive');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_layout_definitions_targets_tenant_update
    BEFORE UPDATE OF target_role_id, target_branch_id, scope ON layout_definitions FOR EACH ROW
    WHEN (NEW.target_role_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM clinic_roles WHERE id = NEW.target_role_id AND clinic_id = NEW.clinic_id AND status = 'active'
    )) OR (NEW.target_branch_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM clinic_branches b JOIN clinics c ON c.id = NEW.clinic_id
      WHERE b.id = NEW.target_branch_id AND b.subdomain = c.subdomain AND b.status = 'active'
    )) BEGIN
      SELECT RAISE(ABORT, 'layout target belongs to another clinic or is inactive');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_layout_definitions_immutable_identity
    BEFORE UPDATE OF clinic_id, object_definition_id, is_system ON layout_definitions
    FOR EACH ROW WHEN NEW.clinic_id <> OLD.clinic_id
      OR NEW.object_definition_id <> OLD.object_definition_id
      OR NEW.is_system <> OLD.is_system
    BEGIN
      SELECT RAISE(ABORT, 'layout clinic, object and system flag are immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_layout_definitions_no_delete
    BEFORE DELETE ON layout_definitions FOR EACH ROW BEGIN
      SELECT RAISE(ABORT, 'layout definitions cannot be physically deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_layout_widgets_protected_delete
    BEFORE DELETE ON layout_widgets FOR EACH ROW WHEN OLD.is_protected = 1 BEGIN
      SELECT RAISE(ABORT, 'protected layout widget cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_layout_widgets_protected_update
    BEFORE UPDATE ON layout_widgets FOR EACH ROW WHEN OLD.is_protected = 1 AND (
      NEW.code <> OLD.code OR NEW.widget_type <> OLD.widget_type OR NEW.is_protected <> 1
    ) BEGIN
      SELECT RAISE(ABORT, 'protected layout widget identity cannot be changed');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_layout_definitions_change_insert
    AFTER INSERT ON layout_definitions FOR EACH ROW BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'layout', NEW.id, NEW.id, 'create',
        json_object('id', NEW.id, 'objectId', NEW.object_definition_id, 'name', NEW.name,
          'scope', NEW.scope, 'roleId', NEW.target_role_id, 'branchId', NEW.target_branch_id,
          'status', NEW.status, 'version', NEW.version)
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_layout_definitions_change_update
    AFTER UPDATE ON layout_definitions FOR EACH ROW WHEN
      NEW.name <> OLD.name OR NEW.scope <> OLD.scope
      OR COALESCE(NEW.target_role_id, 0) <> COALESCE(OLD.target_role_id, 0)
      OR COALESCE(NEW.target_branch_id, 0) <> COALESCE(OLD.target_branch_id, 0)
      OR NEW.status <> OLD.status OR NEW.version <> OLD.version OR NEW.position <> OLD.position
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET current_version = current_version + 1, updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'layout', NEW.id, NEW.id, 'update',
        json_object('id', NEW.id, 'objectId', NEW.object_definition_id, 'name', NEW.name,
          'scope', NEW.scope, 'roleId', NEW.target_role_id, 'branchId', NEW.target_branch_id,
          'status', NEW.status, 'version', NEW.version)
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;
  `);
}

async function normalizeLayoutConfig(db, clinicId, object, tabs, { system = false } = {}) {
  if (!Array.isArray(tabs) || tabs.length < 1 || tabs.length > 20) {
    throw new TypeError("layout tabs must contain 1-20 items");
  }
  const fieldRows = await db.all(
    `SELECT code FROM field_definitions
     WHERE clinic_id = ? AND object_definition_id = ? AND status = 'active'`,
    [clinicId, object.id],
  );
  const fields = new Set(fieldRows.map((field) => field.code));
  const tabCodes = new Set();
  const widgetCodes = new Set();
  let widgetCount = 0;
  const normalized = tabs.map((tab, tabIndex) => {
    const code = codeValue(tab?.code, "tab code");
    if (tabCodes.has(code)) throw new TypeError(`duplicate tab code: ${code}`);
    tabCodes.add(code);
    if (!Array.isArray(tab.widgets) || tab.widgets.length > 40) throw new TypeError("tab widgets must be an array with at most 40 items");
    const widgets = tab.widgets.map((widget, widgetIndex) => {
      widgetCount += 1;
      if (widgetCount > 100) throw new TypeError("layout must contain at most 100 widgets");
      const widgetCode = codeValue(widget?.code, "widget code");
      if (widgetCodes.has(widgetCode)) throw new TypeError(`duplicate widget code: ${widgetCode}`);
      widgetCodes.add(widgetCode);
      const type = enumValue(widget.type, LAYOUT_WIDGET_TYPES, "widget type");
      const fieldCodes = Array.isArray(widget.fieldCodes)
        ? [...new Set(widget.fieldCodes.map((fieldCode) => codeValue(fieldCode, "widget field code")))] : [];
      if (fieldCodes.length > 100 || fieldCodes.some((fieldCode) => !fields.has(fieldCode))) {
        throw new TypeError("widget contains an unknown field code");
      }
      const settings = widget.settings === undefined ? {} : widget.settings;
      if (!settings || typeof settings !== "object" || Array.isArray(settings) || JSON.stringify(settings).length > 8000) {
        throw new TypeError("widget settings must be a small object");
      }
      const required = (PROTECTED_LAYOUT_WIDGETS[object.code] || []).includes(widgetCode);
      return Object.freeze({
        code: widgetCode,
        type,
        title: textValue(widget.title || widgetCode, "widget title"),
        fieldCodes,
        settings,
        position: widgetIndex,
        isProtected: system && required,
      });
    });
    return Object.freeze({ code, label: textValue(tab.label, "tab label"), position: tabIndex, widgets });
  });
  for (const required of PROTECTED_LAYOUT_WIDGETS[object.code] || []) {
    if (!widgetCodes.has(required)) throw new TypeError(`layout must keep protected widget: ${required}`);
  }
  return Object.freeze(normalized);
}

function normalizeTarget(input) {
  const scope = enumValue(input.scope || "global", LAYOUT_SCOPES, "scope");
  const roleId = input.roleId == null ? null : positiveInteger(Number(input.roleId), "roleId");
  const branchId = input.branchId == null ? null : positiveInteger(Number(input.branchId), "branchId");
  if ((scope === "global" && (roleId || branchId))
    || (scope === "role" && (!roleId || branchId))
    || (scope === "branch" && (roleId || !branchId))
    || (scope === "role_branch" && (!roleId || !branchId))) {
    throw new TypeError("layout scope does not match role/branch targets");
  }
  return Object.freeze({ scope, roleId, branchId });
}

export function createLayoutDefinitionRegistry(db) {
  async function get(clinicId, id) {
    const tenantId = positiveInteger(clinicId, "clinicId");
    const layoutId = uuid(id);
    const row = await db.get(
      `SELECT l.*, o.code AS object_code FROM layout_definitions l
       JOIN object_definitions o ON o.id = l.object_definition_id AND o.clinic_id = l.clinic_id
       WHERE l.clinic_id = ? AND l.id = ?`,
      [tenantId, layoutId],
    );
    if (!row) return null;
    const tabRows = await db.all(
      `SELECT * FROM layout_tabs WHERE clinic_id = ? AND layout_definition_id = ? ORDER BY position, code`,
      [tenantId, layoutId],
    );
    const widgets = await db.all(
      `SELECT * FROM layout_widgets WHERE clinic_id = ? AND layout_definition_id = ? ORDER BY position, code`,
      [tenantId, layoutId],
    );
    return mapLayout(row, tabRows.map((tab) => ({
      ...tab,
      widgets: widgets.filter((widget) => widget.layout_tab_id === tab.id),
    })));
  }

  async function replaceConfig(tx, clinicId, layoutId, tabs, { preserveProtected = false } = {}) {
    if (preserveProtected) {
      await tx.run(
        `DELETE FROM layout_widgets WHERE clinic_id = ? AND layout_definition_id = ? AND is_protected = 0`,
        [clinicId, layoutId],
      );
      await tx.run(
        `DELETE FROM layout_tabs WHERE clinic_id = ? AND layout_definition_id = ?
         AND id NOT IN (SELECT layout_tab_id FROM layout_widgets WHERE clinic_id = ? AND layout_definition_id = ?)`,
        [clinicId, layoutId, clinicId, layoutId],
      );
    } else {
      await tx.run("DELETE FROM layout_widgets WHERE clinic_id = ? AND layout_definition_id = ?", [clinicId, layoutId]);
      await tx.run("DELETE FROM layout_tabs WHERE clinic_id = ? AND layout_definition_id = ?", [clinicId, layoutId]);
    }
    for (const tab of tabs) {
      let tabId = crypto.randomUUID();
      const existingTab = preserveProtected ? await tx.get(
        `SELECT id FROM layout_tabs WHERE clinic_id = ? AND layout_definition_id = ? AND code = ?`,
        [clinicId, layoutId, tab.code],
      ) : null;
      if (existingTab) {
        tabId = existingTab.id;
        await tx.run("UPDATE layout_tabs SET label = ?, position = ? WHERE id = ?", [tab.label, tab.position, tabId]);
      } else {
        await tx.run(
          `INSERT INTO layout_tabs (id, clinic_id, layout_definition_id, code, label, position)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [tabId, clinicId, layoutId, tab.code, tab.label, tab.position],
        );
      }
      for (const widget of tab.widgets) {
        const existingWidget = preserveProtected ? await tx.get(
          `SELECT id FROM layout_widgets WHERE clinic_id = ? AND layout_definition_id = ? AND code = ?`,
          [clinicId, layoutId, widget.code],
        ) : null;
        if (existingWidget) {
          await tx.run(
            `UPDATE layout_widgets SET layout_tab_id = ?, title = ?, field_codes_json = ?,
               settings_json = ?, position = ? WHERE id = ?`,
            [tabId, widget.title, JSON.stringify(widget.fieldCodes), JSON.stringify(widget.settings),
              widget.position, existingWidget.id],
          );
        } else {
          await tx.run(
            `INSERT INTO layout_widgets
               (id, clinic_id, layout_definition_id, layout_tab_id, code, widget_type,
                title, field_codes_json, settings_json, position, is_protected)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [crypto.randomUUID(), clinicId, layoutId, tabId, widget.code, widget.type,
              widget.title, JSON.stringify(widget.fieldCodes), JSON.stringify(widget.settings),
              widget.position, Number(widget.isProtected)],
          );
        }
      }
    }
  }

  return Object.freeze({
    get,

    async list(clinicId, { objectId, status } = {}) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const params = [tenantId];
      let where = "l.clinic_id = ?";
      if (objectId) { where += " AND l.object_definition_id = ?"; params.push(uuid(objectId, "objectId")); }
      if (status) { where += " AND l.status = ?"; params.push(enumValue(status, LAYOUT_STATUSES, "status")); }
      const rows = await db.all(
        `SELECT l.*, o.code AS object_code FROM layout_definitions l
         JOIN object_definitions o ON o.id = l.object_definition_id AND o.clinic_id = l.clinic_id
         WHERE ${where} ORDER BY l.position, l.name, l.id LIMIT 500`,
        params,
      );
      return Object.freeze(await Promise.all(rows.map((row) => get(tenantId, row.id))));
    },

    async effective(clinicId, objectCode, { roleId = null, branchId = null } = {}) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const normalizedCode = codeValue(objectCode, "objectCode");
      const row = await db.get(
        `SELECT l.id FROM layout_definitions l
         JOIN object_definitions o ON o.id = l.object_definition_id AND o.clinic_id = l.clinic_id
         WHERE l.clinic_id = ? AND o.code = ? AND l.status = 'published'
           AND (l.scope = 'global'
             OR (l.scope = 'role' AND l.target_role_id = ?)
             OR (l.scope = 'branch' AND l.target_branch_id = ?)
             OR (l.scope = 'role_branch' AND l.target_role_id = ? AND l.target_branch_id = ?))
         ORDER BY CASE l.scope WHEN 'role_branch' THEN 1 WHEN 'role' THEN 2 WHEN 'branch' THEN 3 ELSE 4 END,
           l.is_system, l.position, l.id LIMIT 1`,
        [tenantId, normalizedCode, roleId, branchId, roleId, branchId],
      );
      return row ? get(tenantId, row.id) : null;
    },

    async create(clinicId, input, auditContext, { system = false } = {}) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const objectId = uuid(input.objectId, "objectId");
      const object = await db.get(
        "SELECT id, code FROM object_definitions WHERE clinic_id = ? AND id = ? AND status = 'active'",
        [tenantId, objectId],
      );
      if (!object) throw new TypeError("active layout object was not found in this clinic");
      const ownerId = positiveInteger(Number(input.ownerMembershipId), "ownerMembershipId");
      const owner = await db.get(
        "SELECT id FROM memberships WHERE clinic_id = ? AND id = ? AND is_banned = 0",
        [tenantId, ownerId],
      );
      if (!owner) throw new TypeError("active layout owner was not found in this clinic");
      const target = normalizeTarget(input);
      const tabs = await normalizeLayoutConfig(db, tenantId, object, input.tabs, { system });
      const id = crypto.randomUUID();
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO layout_definitions
             (id, clinic_id, object_definition_id, owner_membership_id, name, scope,
              target_role_id, target_branch_id, position, is_system)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, tenantId, objectId, ownerId, textValue(input.name, "name"), target.scope,
            target.roleId, target.branchId, nonNegativeInteger(Number(input.position || 0), "position"), Number(system)],
        );
        await replaceConfig(tx, tenantId, id, tabs);
        const after = await get(tenantId, id);
        await writeMetadataSecurityAudit(tx, {
          context, action: "create", entityType: "metadata_layout_definition", entityId: id,
          schemaVersion: await currentSchemaVersion(tx, tenantId), after,
        });
      });
      return get(tenantId, id);
    },

    async update(clinicId, id, input, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const before = await get(tenantId, id);
      if (!before) return null;
      if (before.status !== "draft") throw new TypeError("only draft layout can be edited");
      const object = { id: before.objectId, code: before.objectCode };
      const target = normalizeTarget({
        scope: input.scope ?? before.scope,
        roleId: input.roleId === undefined ? before.roleId : input.roleId,
        branchId: input.branchId === undefined ? before.branchId : input.branchId,
      });
      const tabs = await normalizeLayoutConfig(
        db, tenantId, object, input.tabs ?? before.tabs, { system: before.isSystem },
      );
      await withTransaction(db, async (tx) => {
        await replaceConfig(tx, tenantId, before.id, tabs, { preserveProtected: before.isSystem });
        await tx.run(
          `UPDATE layout_definitions SET name = ?, scope = ?, target_role_id = ?,
             target_branch_id = ?, position = ?, version = version + 1,
             updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?`,
          [input.name === undefined ? before.name : textValue(input.name, "name"), target.scope,
            target.roleId, target.branchId, input.position === undefined ? before.position : nonNegativeInteger(Number(input.position), "position"),
            tenantId, before.id],
        );
        const after = await get(tenantId, before.id);
        await writeMetadataSecurityAudit(tx, {
          context, action: "update", entityType: "metadata_layout_definition", entityId: before.id,
          schemaVersion: await currentSchemaVersion(tx, tenantId), before, after,
        });
      });
      return get(tenantId, before.id);
    },

    async setStatus(clinicId, id, status, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const nextStatus = enumValue(status, LAYOUT_STATUSES, "status");
      const before = await get(tenantId, id);
      if (!before) return null;
      if (before.isSystem && nextStatus === "deactivated") throw new TypeError("system layout cannot be deactivated");
      const allowed = (before.status === "draft" && ["published", "deactivated"].includes(nextStatus))
        || (before.status === "published" && nextStatus === "deactivated")
        || (before.status === "deactivated" && nextStatus === "draft")
        || before.status === nextStatus;
      if (!allowed) throw new TypeError(`layout status transition ${before.status} -> ${nextStatus} is not allowed`);
      if (nextStatus === "published") {
        const required = PROTECTED_LAYOUT_WIDGETS[before.objectCode] || [];
        const codes = new Set(before.tabs.flatMap((tab) => tab.widgets.map((widget) => widget.code)));
        if (required.some((code) => !codes.has(code))) throw new TypeError("published layout misses a protected widget");
        if (!before.isSystem) {
          const conflict = await db.get(
            `SELECT id FROM layout_definitions WHERE clinic_id = ? AND object_definition_id = ?
             AND status = 'published' AND is_system = 0 AND id <> ? AND scope = ?
             AND COALESCE(target_role_id, 0) = COALESCE(?, 0)
             AND COALESCE(target_branch_id, 0) = COALESCE(?, 0) LIMIT 1`,
            [tenantId, before.objectId, before.id, before.scope, before.roleId, before.branchId],
          );
          if (conflict) throw new TypeError("another custom layout is already published for this target");
        }
      }
      if (before.status === nextStatus) return before;
      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE layout_definitions SET status = ?, version = version + 1,
             updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?`,
          [nextStatus, tenantId, before.id],
        );
        const after = await get(tenantId, before.id);
        await writeMetadataSecurityAudit(tx, {
          context,
          action: nextStatus === "deactivated" ? "deactivate" : nextStatus === "draft" ? "restore" : "update",
          entityType: "metadata_layout_definition", entityId: before.id,
          schemaVersion: await currentSchemaVersion(tx, tenantId), before, after,
        });
      });
      return get(tenantId, before.id);
    },
  });
}

const DEFAULT_LAYOUTS = Object.freeze({
  client: Object.freeze([
    Object.freeze({ code: "overview", label: "Обзор", widgets: Object.freeze([
      Object.freeze({ code: "identity", type: "fields", title: "Клиент", fieldCodes: Object.freeze(["full_name", "status"]), settings: Object.freeze({ columns: 2 }) }),
      Object.freeze({ code: "related_pets", type: "related_records", title: "Питомцы", fieldCodes: Object.freeze([]), settings: Object.freeze({ relation: "pets" }) }),
    ]) }),
  ]),
  pet: Object.freeze([
    Object.freeze({ code: "overview", label: "Обзор", widgets: Object.freeze([
      Object.freeze({ code: "clinical_header", type: "clinical_header", title: "Клиническая шапка", fieldCodes: Object.freeze(["alias", "status"]), settings: Object.freeze({}) }),
      Object.freeze({ code: "medical_timeline", type: "timeline", title: "История пациента", fieldCodes: Object.freeze([]), settings: Object.freeze({ source: "medical" }) }),
    ]) }),
  ]),
});

export async function installSystemLayouts(db, clinicId) {
  const tenantId = positiveInteger(clinicId, "clinicId");
  const owner = await db.get(
    `SELECT m.id, m.account_id AS accountId FROM memberships m
     WHERE m.clinic_id = ? AND m.role = 'clinic_owner' AND m.is_banned = 0 ORDER BY m.id LIMIT 1`,
    [tenantId],
  );
  if (!owner) return 0;
  const registry = createLayoutDefinitionRegistry(db);
  let installed = 0;
  for (const [objectCode, tabs] of Object.entries(DEFAULT_LAYOUTS)) {
    const object = await db.get(
      "SELECT id FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'",
      [tenantId, objectCode],
    );
    if (!object) continue;
    const existing = await db.get(
      `SELECT id FROM layout_definitions
       WHERE clinic_id = ? AND object_definition_id = ? AND is_system = 1`,
      [tenantId, object.id],
    );
    if (existing) continue;
    const layout = await registry.create(tenantId, {
      objectId: object.id,
      ownerMembershipId: owner.id,
      name: objectCode === "client" ? "Карточка клиента" : "Карточка питомца",
      scope: "global",
      tabs,
    }, {
      clinicId: tenantId,
      accountId: owner.accountId,
      membershipId: owner.id,
      reason: "Установка защищённого системного layout",
    }, { system: true });
    await registry.setStatus(tenantId, layout.id, "published", {
      clinicId: tenantId,
      accountId: owner.accountId,
      membershipId: owner.id,
      reason: "Публикация защищённого системного layout",
    });
    installed += 1;
  }
  return installed;
}
