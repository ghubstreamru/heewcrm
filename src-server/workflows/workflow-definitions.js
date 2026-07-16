import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import {
  normalizeMetadataAuditContext,
  writeMetadataSecurityAudit,
} from "../metadata/security-audit.js";
import { normalizeWorkflowGraph, workflowDiff } from "./workflow-graph.js";
import { compileWorkflowRecipe, normalizeWorkflowRecipe } from "./workflow-recipes.js";

const WORKFLOW_STATUSES = new Set(["draft", "published", "deactivated"]);
const WORKFLOW_VERSION_STATUSES = new Set(["draft", "published"]);

function problem(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function positiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) throw problem(`${name} must be a positive integer`);
  return value;
}

function workflowId(value) {
  const id = String(value || "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    throw problem("Некорректный идентификатор workflow");
  }
  return id;
}

function text(value, name, max = 160, { optional = false } = {}) {
  const result = String(value ?? "").trim();
  if ((!optional && !result) || result.length > max) {
    throw problem(`${name} должно содержать ${optional ? `не более ${max}` : `от 1 до ${max}`} символов`);
  }
  return result;
}

function code(value) {
  const result = String(value || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{2,62}$/.test(result)) {
    throw problem("Код workflow должен начинаться с латинской буквы и содержать 3–63 строчных символа, цифры или _");
  }
  return result;
}

function versionContent(value) {
  const content = value === undefined
    ? { schemaVersion: 1, trigger: null, nodes: [], edges: [] }
    : value;
  if (!content || typeof content !== "object" || Array.isArray(content)) {
    throw problem("Содержимое workflow должно быть JSON-объектом");
  }
  const normalized = normalizeWorkflowGraph(content, { strict: false });
  const serialized = JSON.stringify(normalized);
  if (serialized.length > 100_000) throw problem("Содержимое workflow превышает 100 КБ");
  return { content: normalized, serialized };
}

function parseJson(value, fallback = {}) {
  try { return JSON.parse(value); } catch { return fallback; }
}

function mapVersion(row, { includeContent = true } = {}) {
  if (!row) return null;
  const version = {
    id: row.id,
    number: Number(row.version_number),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at || null,
    createdByMembershipId: Number(row.created_by_membership_id),
    publishedByMembershipId: row.published_by_membership_id == null
      ? null
      : Number(row.published_by_membership_id),
    testStatus: row.test_status || "not_tested",
    testedAt: row.tested_at || null,
    testResult: parseJson(row.test_result_json, null),
  };
  if (includeContent) version.definition = parseJson(row.definition_json);
  version.recipe = row.recipe_json ? parseJson(row.recipe_json, null) : null;
  version.presentation = row.presentation_json ? parseJson(row.presentation_json, null) : null;
  return version;
}

function mapWorkflow(row, versions = []) {
  const mappedVersions = versions.map((item) => mapVersion(item));
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description || "",
    status: row.status,
    version: Number(row.version),
    draftVersionId: row.draft_version_id || null,
    publishedVersionId: row.published_version_id || null,
    draftVersion: mappedVersions.find((item) => item.id === row.draft_version_id) || null,
    publishedVersion: mappedVersions.find((item) => item.id === row.published_version_id) || null,
    versions: mappedVersions.sort((left, right) => right.number - left.number),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function currentSchemaVersion(db, clinicId) {
  const row = await db.get(
    "SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?",
    [clinicId],
  );
  return Math.max(1, Number(row?.current_version || 1));
}

export async function initializeWorkflowDefinitions(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS workflow_definitions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'deactivated')),
      draft_version_id TEXT,
      published_version_id TEXT,
      version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
      created_by_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (clinic_id, code)
    );

    CREATE TABLE IF NOT EXISTS workflow_versions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      workflow_definition_id TEXT NOT NULL REFERENCES workflow_definitions(id) ON DELETE RESTRICT,
      version_number INTEGER NOT NULL CHECK (version_number > 0),
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
      definition_json TEXT NOT NULL DEFAULT '{}',
      recipe_json TEXT CHECK (recipe_json IS NULL OR json_valid(recipe_json)),
      presentation_json TEXT CHECK (presentation_json IS NULL OR json_valid(presentation_json)),
      created_by_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      published_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE RESTRICT,
      published_at DATETIME,
      test_status TEXT NOT NULL DEFAULT 'not_tested' CHECK (test_status IN ('not_tested', 'passed', 'failed')),
      tested_at DATETIME,
      test_result_json TEXT CHECK (test_result_json IS NULL OR json_valid(test_result_json)),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (workflow_definition_id, version_number)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_versions_one_draft
      ON workflow_versions(workflow_definition_id) WHERE status = 'draft';
    CREATE INDEX IF NOT EXISTS idx_workflow_definitions_tenant_status
      ON workflow_definitions(clinic_id, status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_workflow_versions_tenant_definition
      ON workflow_versions(clinic_id, workflow_definition_id, version_number DESC);

    CREATE TRIGGER IF NOT EXISTS trg_workflow_definition_actor_tenant_insert
    BEFORE INSERT ON workflow_definitions FOR EACH ROW
    WHEN NOT EXISTS (
      SELECT 1 FROM memberships m
      WHERE m.id = NEW.created_by_membership_id AND m.clinic_id = NEW.clinic_id AND m.is_banned = 0
    )
    BEGIN
      SELECT RAISE(ABORT, 'workflow actor belongs to another clinic or is inactive');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_workflow_version_tenant_insert
    BEFORE INSERT ON workflow_versions FOR EACH ROW
    WHEN NOT EXISTS (
      SELECT 1 FROM workflow_definitions w
      WHERE w.id = NEW.workflow_definition_id AND w.clinic_id = NEW.clinic_id
    ) OR NOT EXISTS (
      SELECT 1 FROM memberships m
      WHERE m.id = NEW.created_by_membership_id AND m.clinic_id = NEW.clinic_id AND m.is_banned = 0
    )
    BEGIN
      SELECT RAISE(ABORT, 'workflow version tenant or actor mismatch');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_workflow_version_publisher_tenant_update
    BEFORE UPDATE OF status, published_by_membership_id ON workflow_versions FOR EACH ROW
    WHEN NEW.status = 'published' AND NOT EXISTS (
      SELECT 1 FROM memberships m
      WHERE m.id = NEW.published_by_membership_id AND m.clinic_id = NEW.clinic_id AND m.is_banned = 0
    )
    BEGIN
      SELECT RAISE(ABORT, 'workflow publisher belongs to another clinic or is inactive');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_workflow_definition_version_links_update
    BEFORE UPDATE OF draft_version_id, published_version_id ON workflow_definitions FOR EACH ROW
    WHEN (NEW.draft_version_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM workflow_versions v WHERE v.id = NEW.draft_version_id
        AND v.workflow_definition_id = NEW.id AND v.clinic_id = NEW.clinic_id AND v.status = 'draft'
    )) OR (NEW.published_version_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM workflow_versions v WHERE v.id = NEW.published_version_id
        AND v.workflow_definition_id = NEW.id AND v.clinic_id = NEW.clinic_id AND v.status = 'published'
    ))
    BEGIN
      SELECT RAISE(ABORT, 'workflow version pointer tenant or status mismatch');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_workflow_code_immutable_after_publish
    BEFORE UPDATE OF code ON workflow_definitions FOR EACH ROW
    WHEN OLD.published_version_id IS NOT NULL AND NEW.code <> OLD.code
    BEGIN
      SELECT RAISE(ABORT, 'published workflow code is immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_workflow_published_version_immutable
    BEFORE UPDATE ON workflow_versions FOR EACH ROW WHEN OLD.status = 'published'
    BEGIN
      SELECT RAISE(ABORT, 'published workflow version is immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_workflow_version_no_delete
    BEFORE DELETE ON workflow_versions FOR EACH ROW
    BEGIN
      SELECT RAISE(ABORT, 'workflow version history is append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_workflow_definition_no_delete
    BEFORE DELETE ON workflow_definitions FOR EACH ROW
    BEGIN
      SELECT RAISE(ABORT, 'workflow definition cannot be physically deleted');
    END;
  `);
  const columns = await db.all("PRAGMA table_info(workflow_versions)");
  const names = new Set(columns.map((column) => column.name));
  if (!names.has("test_status")) await db.exec("ALTER TABLE workflow_versions ADD COLUMN test_status TEXT NOT NULL DEFAULT 'not_tested'");
  if (!names.has("tested_at")) await db.exec("ALTER TABLE workflow_versions ADD COLUMN tested_at DATETIME");
  if (!names.has("test_result_json")) await db.exec("ALTER TABLE workflow_versions ADD COLUMN test_result_json TEXT");
  if (!names.has("recipe_json")) await db.exec("ALTER TABLE workflow_versions ADD COLUMN recipe_json TEXT");
  if (!names.has("presentation_json")) await db.exec("ALTER TABLE workflow_versions ADD COLUMN presentation_json TEXT");
}

export function createWorkflowDefinitionService(db) {
  async function row(clinicId, id) {
    return db.get(
      "SELECT * FROM workflow_definitions WHERE clinic_id = ? AND id = ?",
      [positiveInteger(clinicId, "clinicId"), workflowId(id)],
    );
  }

  async function get(clinicId, id) {
    const definition = await row(clinicId, id);
    if (!definition) return null;
    const versions = await db.all(
      `SELECT * FROM workflow_versions
       WHERE clinic_id = ? AND workflow_definition_id = ?
       ORDER BY version_number DESC LIMIT 100`,
      [clinicId, definition.id],
    );
    return mapWorkflow(definition, versions);
  }

  async function audit(tx, context, action, definitionId, before, after) {
    await writeMetadataSecurityAudit(tx, {
      context,
      action,
      entityType: "workflow_definition",
      entityId: definitionId,
      schemaVersion: await currentSchemaVersion(tx, context.clinicId),
      before,
      after,
    });
  }

  return Object.freeze({
    get,

    async list(clinicId, { status, limit = 100, offset = 0 } = {}) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const normalizedLimit = Math.min(200, Math.max(1, Number(limit) || 100));
      const normalizedOffset = Math.max(0, Number(offset) || 0);
      const params = [tenantId];
      let where = "clinic_id = ?";
      if (status) {
        if (!WORKFLOW_STATUSES.has(status)) throw problem("Некорректный статус workflow");
        where += " AND status = ?";
        params.push(status);
      }
      const total = await db.get(`SELECT COUNT(*) AS count FROM workflow_definitions WHERE ${where}`, params);
      const rows = await db.all(
        `SELECT * FROM workflow_definitions WHERE ${where}
         ORDER BY updated_at DESC, name, id LIMIT ? OFFSET ?`,
        [...params, normalizedLimit, normalizedOffset],
      );
      const items = await Promise.all(rows.map((item) => get(tenantId, item.id)));
      return { items, total: Number(total.count), limit: normalizedLimit, offset: normalizedOffset };
    },

    async create(clinicId, input, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const normalizedCode = code(input.code);
      const normalizedName = text(input.name, "Название");
      const description = text(input.description, "Описание", 1000, { optional: true });
      const compiled = input.recipe ? compileWorkflowRecipe(input.recipe, { permissions: auditContext?.permissions || [] }) : null;
      const content = versionContent(compiled?.graph || input.definition);
      const id = crypto.randomUUID();
      const versionId = crypto.randomUUID();
      try {
        await withTransaction(db, async (tx) => {
          await tx.run(
            `INSERT INTO workflow_definitions
               (id, clinic_id, code, name, description, created_by_membership_id)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [id, tenantId, normalizedCode, normalizedName, description, context.membershipId],
          );
          await tx.run(
            `INSERT INTO workflow_versions
               (id, clinic_id, workflow_definition_id, version_number, definition_json, recipe_json, presentation_json, created_by_membership_id)
             VALUES (?, ?, ?, 1, ?, ?, ?, ?)`,
            [versionId, tenantId, id, content.serialized, compiled ? JSON.stringify(compiled.recipe) : null, compiled ? JSON.stringify({ mode: "sentence", schemaVersion: 1 }) : null, context.membershipId],
          );
          await tx.run(
            "UPDATE workflow_definitions SET draft_version_id = ? WHERE clinic_id = ? AND id = ?",
            [versionId, tenantId, id],
          );
          await audit(tx, context, "create", id, null, await get(tenantId, id));
        });
      } catch (error) {
        if (/UNIQUE constraint failed: workflow_definitions\.clinic_id, workflow_definitions\.code/.test(error.message)) {
          throw problem("Workflow с таким кодом уже существует", 409);
        }
        throw error;
      }
      return get(tenantId, id);
    },

    async updateDraft(clinicId, id, input, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const before = await get(tenantId, id);
      if (!before) return null;
      if (before.status === "deactivated") throw problem("Сначала восстановите workflow", 409);
      if (!before.draftVersion) throw problem("Сначала создайте новую draft-версию", 409);
      const normalizedName = input.name === undefined ? before.name : text(input.name, "Название");
      const description = input.description === undefined
        ? before.description
        : text(input.description, "Описание", 1000, { optional: true });
      const normalizedCode = input.code === undefined ? before.code : code(input.code);
      if (before.publishedVersion && normalizedCode !== before.code) {
        throw problem("Код опубликованного workflow нельзя изменить", 409);
      }
      const compiled = input.recipe === undefined ? null : compileWorkflowRecipe(input.recipe, { permissions: auditContext?.permissions || [] });
      const content = compiled ? versionContent(compiled.graph) : input.definition === undefined ? null : versionContent(input.definition);
      try {
        await withTransaction(db, async (tx) => {
          await tx.run(
            `UPDATE workflow_definitions SET code = ?, name = ?, description = ?,
               version = version + 1, updated_at = CURRENT_TIMESTAMP
             WHERE clinic_id = ? AND id = ?`,
            [normalizedCode, normalizedName, description, tenantId, before.id],
          );
          if (content) {
            await tx.run(
              `UPDATE workflow_versions SET definition_json = ?, recipe_json = ?, presentation_json = ?, test_status = 'not_tested',
                 tested_at = NULL, test_result_json = NULL, updated_at = CURRENT_TIMESTAMP
               WHERE clinic_id = ? AND id = ? AND status = 'draft'`,
              [content.serialized, compiled ? JSON.stringify(compiled.recipe) : null, compiled ? JSON.stringify({ mode: "sentence", schemaVersion: 1 }) : null, tenantId, before.draftVersion.id],
            );
          }
          await audit(tx, context, "update", before.id, before, await get(tenantId, before.id));
        });
      } catch (error) {
        if (/UNIQUE constraint failed: workflow_definitions\.clinic_id, workflow_definitions\.code/.test(error.message)) {
          throw problem("Workflow с таким кодом уже существует", 409);
        }
        throw error;
      }
      return get(tenantId, before.id);
    },

    async startDraft(clinicId, id, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const before = await get(tenantId, id);
      if (!before) return null;
      if (before.status === "deactivated") throw problem("Сначала восстановите workflow", 409);
      if (before.draftVersion) throw problem("Draft-версия уже существует", 409);
      if (!before.publishedVersion) throw problem("У workflow нет опубликованной версии для копирования", 409);
      const nextNumber = Math.max(...before.versions.map((item) => item.number)) + 1;
      const versionId = crypto.randomUUID();
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO workflow_versions
             (id, clinic_id, workflow_definition_id, version_number, definition_json, recipe_json, presentation_json, created_by_membership_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [versionId, tenantId, before.id, nextNumber,
            JSON.stringify(before.publishedVersion.definition), before.publishedVersion.recipe ? JSON.stringify(normalizeWorkflowRecipe(before.publishedVersion.recipe)) : null,
            before.publishedVersion.presentation ? JSON.stringify(before.publishedVersion.presentation) : null, context.membershipId],
        );
        await tx.run(
          `UPDATE workflow_definitions SET draft_version_id = ?, version = version + 1,
             updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?`,
          [versionId, tenantId, before.id],
        );
        await audit(tx, context, "update", before.id, before, await get(tenantId, before.id));
      });
      return get(tenantId, before.id);
    },

    async publish(clinicId, id, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const before = await get(tenantId, id);
      if (!before) return null;
      if (before.status === "deactivated") throw problem("Деактивированный workflow нельзя публиковать", 409);
      if (!before.draftVersion) throw problem("Нет draft-версии для публикации", 409);
      normalizeWorkflowGraph(before.draftVersion.definition, { strict: true });
      const diff = workflowDiff(before.publishedVersion?.definition || null, before.draftVersion.definition);
      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE workflow_versions SET status = 'published', published_by_membership_id = ?,
             published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ? AND status = 'draft'`,
          [context.membershipId, tenantId, before.draftVersion.id],
        );
        await tx.run(
          `UPDATE workflow_definitions SET status = 'published', published_version_id = ?,
             draft_version_id = NULL, version = version + 1, updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ?`,
          [before.draftVersion.id, tenantId, before.id],
        );
        await audit(tx, context, "update", before.id, before, await get(tenantId, before.id));
      });
      return { ...(await get(tenantId, before.id)), publishDiff: diff };
    },

    async publishPreview(clinicId, id) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const workflow = await get(tenantId, id);
      if (!workflow) return null;
      if (!workflow.draftVersion) throw problem("Нет draft-версии для preview", 409);
      const graph = normalizeWorkflowGraph(workflow.draftVersion.definition, { strict: true });
      return {
        valid: true,
        graph,
        diff: workflowDiff(workflow.publishedVersion?.definition || null, graph),
      };
    },

    async markTestResult(clinicId, id, result, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const before = await get(tenantId, id);
      if (!before) return null;
      if (!before.draftVersion) throw problem("Нет draft-версии для test mode", 409);
      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE workflow_versions SET test_status = ?, tested_at = CURRENT_TIMESTAMP,
             test_result_json = ?, updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ? AND status = 'draft'`,
          [result.ok ? "passed" : "failed", JSON.stringify(result).slice(0, 100_000), tenantId, before.draftVersion.id],
        );
        await audit(tx, context, "update", before.id, before, await get(tenantId, before.id));
      });
      return get(tenantId, before.id);
    },

    async rollback(clinicId, id, targetVersionNumber, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const before = await get(tenantId, id);
      if (!before) return null;
      if (before.status === "deactivated") throw problem("Сначала восстановите workflow", 409);
      if (before.draftVersion) throw problem("Перед rollback опубликуйте или отмените текущий draft", 409);
      const target = before.versions.find((version) => version.number === Number(targetVersionNumber) && version.status === "published");
      if (!target) throw problem("Published-версия для rollback не найдена", 404);
      if (target.id === before.publishedVersion?.id) throw problem("Выберите предыдущую published-версию", 409);
      normalizeWorkflowGraph(target.definition, { strict: true });
      const nextNumber = Math.max(...before.versions.map((version) => version.number)) + 1;
      const versionId = crypto.randomUUID();
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO workflow_versions
             (id, clinic_id, workflow_definition_id, version_number, definition_json, recipe_json, presentation_json,
              created_by_membership_id, test_status, tested_at, test_result_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'passed', CURRENT_TIMESTAMP, ?)`,
          [versionId, tenantId, before.id, nextNumber, JSON.stringify(target.definition), target.recipe ? JSON.stringify(target.recipe) : null,
            target.presentation ? JSON.stringify(target.presentation) : null, context.membershipId,
            JSON.stringify({ ok: true, rollbackFromVersion: target.number })],
        );
        await tx.run(
          `UPDATE workflow_versions SET status = 'published', published_by_membership_id = ?,
             published_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ? AND status = 'draft'`,
          [context.membershipId, tenantId, versionId],
        );
        await tx.run(
          `UPDATE workflow_definitions SET status = 'published', published_version_id = ?,
             version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?`,
          [versionId, tenantId, before.id],
        );
        await audit(tx, context, "update", before.id, before, await get(tenantId, before.id));
      });
      return { ...(await get(tenantId, before.id)), rolledBackFromVersion: target.number };
    },

    async setActive(clinicId, id, active, auditContext) {
      const tenantId = positiveInteger(clinicId, "clinicId");
      const context = normalizeMetadataAuditContext(tenantId, auditContext);
      const before = await get(tenantId, id);
      if (!before) return null;
      const nextStatus = active
        ? (before.publishedVersion ? "published" : "draft")
        : "deactivated";
      if (!WORKFLOW_STATUSES.has(nextStatus) || !WORKFLOW_VERSION_STATUSES.has(before.draftVersion?.status || "draft")) {
        throw problem("Некорректное состояние workflow");
      }
      if (before.status === nextStatus) return before;
      if (active && before.status !== "deactivated") throw problem("Workflow уже активен", 409);
      await withTransaction(db, async (tx) => {
        await tx.run(
          `UPDATE workflow_definitions SET status = ?, version = version + 1,
             updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?`,
          [nextStatus, tenantId, before.id],
        );
        await audit(tx, context, active ? "restore" : "deactivate", before.id, before, await get(tenantId, before.id));
      });
      return get(tenantId, before.id);
    },
  });
}
