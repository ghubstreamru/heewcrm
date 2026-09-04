import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { getCorrelationId, runWithTrace } from "../telemetry/trace-context.js";
import { recordWorkflowStepExecution, recordWorkflowRunExecution } from "../telemetry/metrics.js";
import { recordSecurityEvent } from "../security/security-events.js";
import { normalizeWorkflowGraph, WORKFLOW_SAFE_RERUN_NODE_TYPES } from "./workflow-graph.js";

const RUN_STATUSES = new Set(["queued", "running", "waiting", "paused", "cancelled", "succeeded", "failed"]);
const TERMINAL_STATUSES = new Set(["cancelled", "succeeded", "failed"]);
const MAX_EVENT_DEPTH = 10;
const RETRY_DELAYS_SECONDS = [10, 60, 300];

function problem(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function positiveInteger(value, name = "id") {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) throw problem(`${name} must be a positive integer`);
  return number;
}

function uuid(value, name = "id") {
  const normalized = String(value || "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized)) {
    throw problem(`Некорректный ${name}`);
  }
  return normalized;
}

function parseJson(value, fallback = null) {
  try { return value == null ? fallback : JSON.parse(value); } catch { return fallback; }
}

function json(value, max = 100_000) {
  const serialized = JSON.stringify(value ?? null);
  if (serialized.length > max) throw problem("Workflow payload превышает допустимый размер", 413);
  return serialized;
}

function mapRun(row, steps) {
  if (!row) return null;
  return {
    id: row.id,
    workflowId: row.workflow_definition_id,
    workflowVersionId: row.workflow_version_id,
    workflowVersion: Number(row.workflow_version_number),
    schemaVersion: Number(row.schema_version),
    triggerType: row.trigger_type,
    status: row.status,
    input: parseJson(row.input_json, {}),
    output: parseJson(row.output_json, null),
    error: row.error_message || null,
    correlationId: row.correlation_id,
    idempotencyKey: row.idempotency_key,
    depth: Number(row.depth || 0),
    attempt: Number(row.attempt || 0),
    nextAttemptAt: row.next_attempt_at || null,
    startedAt: row.started_at || null,
    finishedAt: row.finished_at || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    totalCost: steps?.reduce((sum, step) => sum + Number(step.cost_amount || 0), 0) ?? Number(row.total_cost || 0),
    startNodeId: row.start_node_id || null,
    steps: steps?.map(mapStep),
  };
}

function mapStep(row) {
  return {
    id: row.id,
    nodeId: row.node_id,
    nodeType: row.node_type,
    iterationKey: row.iteration_key || "",
    status: row.status,
    attempt: Number(row.attempt || 0),
    input: parseJson(row.input_json, null),
    output: parseJson(row.output_json, null),
    error: row.error_message || null,
    cost: Number(row.cost_amount || 0),
    startedAt: row.started_at || null,
    finishedAt: row.finished_at || null,
  };
}

function getPath(source, path) {
  return String(path || "").split(".").filter(Boolean).reduce((value, key) => value?.[key], source);
}

function render(value, context) {
  if (typeof value === "string") {
    const exact = value.match(/^\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}$/);
    if (exact) return getPath(context, exact[1]);
    return value.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (_match, path) => {
      const resolved = getPath(context, path);
      return resolved == null ? "" : typeof resolved === "object" ? JSON.stringify(resolved) : String(resolved);
    });
  }
  if (Array.isArray(value)) return value.map((item) => render(item, context));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, render(item, context)]));
  return value;
}

function conditionMatches(condition, context) {
  const left = render(condition.left ?? condition.value, context);
  const right = render(condition.right ?? condition.compareTo, context);
  switch (condition.operator) {
    case "eq": return left === right;
    case "neq": return left !== right;
    case "contains": return Array.isArray(left) ? left.includes(right) : String(left ?? "").includes(String(right ?? ""));
    case "gt": return Number(left) > Number(right);
    case "gte": return Number(left) >= Number(right);
    case "lt": return Number(left) < Number(right);
    case "lte": return Number(left) <= Number(right);
    case "exists": return left !== null && left !== undefined && left !== "";
    default: return false;
  }
}

function isPrivateAddress(address) {
  if (!net.isIP(address)) return true;
  if (address === "::1" || address === "0.0.0.0" || address === "127.0.0.1") return true;
  if (address.startsWith("10.") || address.startsWith("127.") || address.startsWith("169.254.") || address.startsWith("192.168.")) return true;
  const match = address.match(/^172\.(\d+)\./);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true;
  const normalized = address.toLowerCase();
  return normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe80:") || normalized === "::";
}

async function assertPublicHttps(rawUrl) {
  let url;
  try { url = new URL(String(rawUrl)); } catch { throw problem("Некорректный HTTP URL"); }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw problem("HTTP action разрешает только публичный HTTPS на стандартном порту");
  }
  const addresses = await dns.lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw problem("HTTP action не может обращаться к локальному или приватному адресу");
  }
  const allowlist = String(process.env.HEEW_WORKFLOW_HTTP_ALLOWLIST || "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (!allowlist.length && process.env.NODE_ENV === "production") throw problem("HTTP action allowlist не настроен", 503);
  if (allowlist.length && !allowlist.includes(url.hostname.toLowerCase())) throw problem("HTTP destination отсутствует в allowlist", 403);
  return url;
}

function encryptionKey() {
  const configured = process.env.HEEW_WORKFLOW_ENCRYPTION_KEY || process.env.HEEW_WEBHOOK_ENCRYPTION_KEY;
  if (!configured && process.env.NODE_ENV === "production") throw problem("Workflow vault encryption key не настроен", 503);
  return crypto.createHash("sha256").update(configured || "heew-workflow-development-only-key").digest();
}

function encryptSecret(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(json(value, 20_000), "utf8"), cipher.final()]);
  return { encrypted: encrypted.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

function decryptSecret(row) {
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(row.iv, "base64"));
  decipher.setAuthTag(Buffer.from(row.auth_tag, "base64"));
  return parseJson(Buffer.concat([decipher.update(Buffer.from(row.encrypted_value, "base64")), decipher.final()]).toString("utf8"), {});
}

function scheduleKey(date, timezone) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { key: `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`, hour: Number(parts.hour), minute: Number(parts.minute), weekday };
}

export async function initializeWorkflowEngine(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS workflow_runs (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      workflow_definition_id TEXT NOT NULL REFERENCES workflow_definitions(id) ON DELETE RESTRICT,
      workflow_version_id TEXT NOT NULL REFERENCES workflow_versions(id) ON DELETE RESTRICT,
      workflow_version_number INTEGER NOT NULL,
      schema_version INTEGER NOT NULL,
      trigger_type TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','waiting','paused','cancelled','succeeded','failed')),
      input_json TEXT NOT NULL CHECK (json_valid(input_json)),
      context_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(context_json)),
      output_json TEXT CHECK (output_json IS NULL OR json_valid(output_json)),
      error_message TEXT,
      correlation_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      ancestry_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(ancestry_json)),
      depth INTEGER NOT NULL DEFAULT 0,
      attempt INTEGER NOT NULL DEFAULT 0,
      next_attempt_at DATETIME,
      start_node_id TEXT,
      started_at DATETIME,
      finished_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (clinic_id, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_workflow_runs_queue ON workflow_runs(status, next_attempt_at, created_at);
    CREATE INDEX IF NOT EXISTS idx_workflow_runs_tenant ON workflow_runs(clinic_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS workflow_run_steps (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE RESTRICT,
      node_id TEXT NOT NULL,
      node_type TEXT NOT NULL,
      iteration_key TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('running','simulated','succeeded','failed','waiting','skipped')),
      input_json TEXT CHECK (input_json IS NULL OR json_valid(input_json)),
      output_json TEXT CHECK (output_json IS NULL OR json_valid(output_json)),
      error_message TEXT,
      idempotency_key TEXT NOT NULL,
      attempt INTEGER NOT NULL DEFAULT 1,
      cost_amount REAL NOT NULL DEFAULT 0,
      started_at DATETIME,
      finished_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (run_id, node_id, iteration_key)
    );
    CREATE INDEX IF NOT EXISTS idx_workflow_steps_run ON workflow_run_steps(clinic_id, run_id, created_at);

    CREATE TABLE IF NOT EXISTS workflow_notifications (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE RESTRICT,
      recipient_membership_id INTEGER REFERENCES memberships(id) ON DELETE RESTRICT,
      title TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unread',
      idempotency_key TEXT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (clinic_id, idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS workflow_message_drafts (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      run_id TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE RESTRICT,
      channel TEXT NOT NULL, recipient TEXT NOT NULL, body TEXT NOT NULL,
      idempotency_key TEXT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (clinic_id, idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS workflow_secrets (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      name TEXT NOT NULL, encrypted_value TEXT NOT NULL, iv TEXT NOT NULL, auth_tag TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','deactivated')),
      created_by_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (clinic_id, name)
    );
    CREATE TABLE IF NOT EXISTS workflow_webhook_endpoints (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      workflow_definition_id TEXT NOT NULL REFERENCES workflow_definitions(id) ON DELETE RESTRICT,
      secret_hash TEXT NOT NULL, encrypted_secret TEXT NOT NULL, iv TEXT NOT NULL, auth_tag TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','deactivated')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (clinic_id, workflow_definition_id)
    );
    CREATE TABLE IF NOT EXISTS workflow_webhook_replays (
      endpoint_id TEXT NOT NULL REFERENCES workflow_webhook_endpoints(id) ON DELETE RESTRICT,
      signature TEXT NOT NULL, received_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (endpoint_id, signature)
    );
    CREATE TABLE IF NOT EXISTS workflow_schedule_ticks (
      workflow_version_id TEXT NOT NULL REFERENCES workflow_versions(id) ON DELETE RESTRICT,
      local_minute TEXT NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (workflow_version_id, local_minute)
    );
  `);
  const runColumns = new Set((await db.all("PRAGMA table_info(workflow_runs)")).map((column) => column.name));
  if (!runColumns.has("start_node_id")) await db.exec("ALTER TABLE workflow_runs ADD COLUMN start_node_id TEXT");
  const stepColumns = new Set((await db.all("PRAGMA table_info(workflow_run_steps)")).map((column) => column.name));
  if (!stepColumns.has("cost_amount")) await db.exec("ALTER TABLE workflow_run_steps ADD COLUMN cost_amount REAL NOT NULL DEFAULT 0");
  await db.run("UPDATE workflow_runs SET status = 'queued', next_attempt_at = CURRENT_TIMESTAMP WHERE status = 'running'");
}

export function createWorkflowEngine(db, options = {}) {
  const executeRecordAction = options.executeRecordAction || (async () => { throw problem("Record adapter не настроен", 503); });
  const executeTaskAction = options.executeTaskAction || (async () => { throw problem("Task adapter не настроен", 503); });
  const executeAiAction = options.executeAiAction || (async () => { throw problem("AI adapter не настроен", 503); });
  const resolveActor = options.resolveActor || (async () => null);
  let timer = null;
  let processingPromise = null;

  async function currentSchemaVersion(clinicId) {
    const row = await db.get("SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?", [clinicId]);
    return Math.max(1, Number(row?.current_version || 1));
  }

  async function definitionSnapshot(clinicId, workflowId) {
    return db.get(
      `SELECT w.id, w.code, w.name, w.status, v.id AS version_id, v.version_number, v.definition_json,
              v.published_by_membership_id
       FROM workflow_definitions w JOIN workflow_versions v ON v.id = w.published_version_id
       WHERE w.clinic_id = ? AND w.id = ? AND w.status = 'published' AND v.status = 'published'`,
      [positiveInteger(clinicId, "clinicId"), uuid(workflowId, "workflow id")],
    );
  }

  async function createRun(clinicId, snapshot, trigger, { idempotencyKey, correlationId, ancestry = [], depth = 0, startNodeId = null } = {}) {
    if (depth > MAX_EVENT_DEPTH) throw problem("Workflow loop protection: превышена глубина", 409);
    const runId = crypto.randomUUID();
    const key = String(idempotencyKey || crypto.randomUUID()).slice(0, 240);
    const correlation = String(correlationId || getCorrelationId() || crypto.randomUUID()).slice(0, 120);
    try {
      await db.run(
        `INSERT INTO workflow_runs
          (id, clinic_id, workflow_definition_id, workflow_version_id, workflow_version_number,
           schema_version, trigger_type, input_json, correlation_id, idempotency_key, ancestry_json, depth, start_node_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [runId, clinicId, snapshot.id, snapshot.version_id, snapshot.version_number,
          await currentSchemaVersion(clinicId), trigger.eventType || trigger.type || "manual", json(trigger), correlation,
          key, json(ancestry), depth, startNodeId],
      );
    } catch (error) {
      if (/UNIQUE constraint failed: workflow_runs\.clinic_id, workflow_runs\.idempotency_key/.test(error.message)) {
        const existing = await db.get("SELECT * FROM workflow_runs WHERE clinic_id = ? AND idempotency_key = ?", [clinicId, key]);
        return mapRun(existing);
      }
      throw error;
    }
    void processQueue();
    return mapRun(await db.get("SELECT * FROM workflow_runs WHERE clinic_id = ? AND id = ?", [clinicId, runId]));
  }

  function triggerMatches(trigger, event) {
    const config = trigger.config || {};
    const eventMap = { record_created: "record.created", record_updated: "record.updated", record_deactivated: "record.deactivated" };
    if (eventMap[trigger.type] && event.eventType !== eventMap[trigger.type]) return false;
    if (["record_created", "record_updated", "record_deactivated", "field_changed"].includes(trigger.type) && config.objectCode !== event.objectCode) return false;
    const changed = new Set(event.changedFieldCodes || []);
    if (trigger.type === "field_changed" && !config.fieldCodes.some((code) => changed.has(code))) return false;
    if (trigger.type === "record_updated" && config.fieldCodes?.length && !config.fieldCodes.some((code) => changed.has(code))) return false;
    return true;
  }

  async function enqueueRecordEvent(event) {
    const clinicId = positiveInteger(event.clinicId, "clinicId");
    const rows = await db.all(
      `SELECT w.id, w.code, w.name, w.status, v.id AS version_id, v.version_number, v.definition_json,
              v.published_by_membership_id
       FROM workflow_definitions w JOIN workflow_versions v ON v.id = w.published_version_id
       WHERE w.clinic_id = ? AND w.status = 'published'`, [clinicId],
    );
    const ancestry = Array.isArray(event.workflowAncestry) ? event.workflowAncestry : [];
    const created = [];
    for (const row of rows) {
      const graph = normalizeWorkflowGraph(parseJson(row.definition_json, {}), { strict: true });
      if (!triggerMatches(graph.trigger, event) || ancestry.includes(row.id)) continue;
      created.push(await createRun(clinicId, row, { ...event, type: graph.trigger.type }, {
        correlationId: event.correlationId,
        idempotencyKey: `event:${event.eventId || crypto.randomUUID()}:${row.version_id}`,
        ancestry: [...ancestry, row.id], depth: Number(event.workflowDepth || 0) + 1,
      }));
    }
    return created;
  }

  async function manualRun(clinicId, workflowId, input, actor, idempotencyKey) {
    const snapshot = await definitionSnapshot(clinicId, workflowId);
    if (!snapshot) return null;
    const graph = normalizeWorkflowGraph(parseJson(snapshot.definition_json, {}), { strict: true });
    if (graph.trigger.type !== "manual") throw problem("Workflow не имеет manual trigger", 409);
    const records = Array.isArray(input?.records) ? input.records : input?.record ? [input.record] : [];
    if (graph.trigger.config.scope === "single" && records.length !== 1) throw problem("Для single scope нужна одна запись");
    if (graph.trigger.config.scope === "bulk" && (!records.length || records.length > 100)) throw problem("Bulk scope принимает 1–100 записей");
    return createRun(positiveInteger(clinicId, "clinicId"), snapshot, {
      type: "manual", eventType: "manual", record: records[0] || null, records, input: input?.input || {},
      actorMembershipId: actor?.membershipId || null,
    }, { idempotencyKey: idempotencyKey || `manual:${crypto.randomUUID()}`, correlationId: actor?.correlationId });
  }

  async function loadSecret(clinicId, secretId) {
    const row = await db.get("SELECT * FROM workflow_secrets WHERE clinic_id = ? AND id = ? AND status = 'active'", [clinicId, secretId]);
    if (!row) throw problem("Workflow secret не найден", 404);
    await recordSecurityEvent(db, {
      clinicId,
      category: "secret_access",
      type: "secret.access.read",
      severity: "info",
      status: "success",
      actorType: "system",
      details: {
        secretId: row.id,
        name: row.name,
        purpose: "workflow_action",
      },
    });
    return decryptSecret(row);
  }

  async function runNode(run, node, context, { simulate = false, iterationKey = "" } = {}) {
    const stepKey = `${run.id}:${node.id}:${iterationKey}`;
    const existing = await db.get("SELECT * FROM workflow_run_steps WHERE run_id = ? AND node_id = ? AND iteration_key = ?", [run.id, node.id, iterationKey]);
    if (existing?.status === "succeeded" || existing?.status === "simulated") return parseJson(existing.output_json, null);
    const rendered = render(node.config, context);
    const stepId = existing?.id || crypto.randomUUID();
    if (existing) {
      await db.run("UPDATE workflow_run_steps SET status = 'running', attempt = attempt + 1, input_json = ?, error_message = NULL, started_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [json(rendered), stepId]);
    } else {
      await db.run(
        `INSERT INTO workflow_run_steps (id, clinic_id, run_id, node_id, node_type, iteration_key, status, input_json, idempotency_key, started_at)
         VALUES (?, ?, ?, ?, ?, ?, 'running', ?, ?, CURRENT_TIMESTAMP)`,
        [stepId, run.clinic_id, run.id, node.id, node.type, iterationKey, json(rendered), stepKey],
      );
    }
    let output;
    const nodeStartedAt = Date.now();
    try {
      if (simulate && ["search_record", "create_record", "update_record", "create_task", "notification", "message_draft", "http_request", "ai_action"].includes(node.type)) {
        output = { simulated: true, type: node.type, input: rendered };
      } else if (["search_record", "create_record", "update_record"].includes(node.type)) {
        output = await executeRecordAction({ clinicId: run.clinic_id, run, node: { ...node, config: rendered }, actor: await resolveActor(run), idempotencyKey: stepKey });
      } else if (node.type === "create_task") {
        output = await executeTaskAction({ clinicId: run.clinic_id, run, config: rendered, actor: await resolveActor(run), idempotencyKey: stepKey });
      } else if (node.type === "ai_action") {
        output = await executeAiAction({ clinicId: run.clinic_id, run, config: rendered, actor: await resolveActor(run), idempotencyKey: stepKey });
      } else if (node.type === "human_approval") {
        output = { requiresApproval: true, scope: rendered.scope, title: rendered.title };
      } else if (node.type === "notification") {
        const id = crypto.randomUUID();
        await db.run(
          `INSERT OR IGNORE INTO workflow_notifications (id, clinic_id, run_id, recipient_membership_id, title, body, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, run.clinic_id, run.id, rendered.recipientMembershipId || null, String(rendered.title || "Workflow"), String(rendered.body || ""), stepKey],
        );
        output = { id, status: "unread" };
      } else if (node.type === "message_draft") {
        const id = crypto.randomUUID();
        await db.run(
          `INSERT OR IGNORE INTO workflow_message_drafts (id, clinic_id, run_id, channel, recipient, body, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [id, run.clinic_id, run.id, rendered.channel, String(rendered.recipient || ""), String(rendered.body || ""), stepKey],
        );
        output = { id, status: "draft" };
      } else if (node.type === "filter" || node.type === "branch") {
        output = { matched: conditionMatches(rendered.condition, context) };
      } else if (node.type === "iterator") {
        const items = render(rendered.items, context);
        if (!Array.isArray(items) || items.length > 100) throw problem("Iterator ожидает массив до 100 элементов");
        output = { items, count: items.length };
      } else if (node.type === "delay") {
        output = { delaySeconds: rendered.seconds };
      } else if (node.type === "http_request") {
        const url = await assertPublicHttps(rendered.url);
        const headers = rendered.secretId ? await loadSecret(run.clinic_id, rendered.secretId) : {};
        const response = await fetch(url, {
          method: rendered.method,
          headers: { ...headers, "content-type": "application/json", "idempotency-key": stepKey },
          body: rendered.method === "GET" ? undefined : JSON.stringify(rendered.body ?? {}),
          redirect: "error", signal: AbortSignal.timeout(10_000),
        });
        const body = (await response.text()).slice(0, 20_000);
        if (!response.ok) throw problem(`HTTP action ответил ${response.status}`, 502);
        output = { status: response.status, body };
      } else output = {};
      await db.run(
        "UPDATE workflow_run_steps SET status = ?, output_json = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [simulate ? "simulated" : "succeeded", json(output), stepId],
      );
      recordWorkflowStepExecution({
        nodeType: node.type,
        status: simulate ? 'simulated' : 'succeeded',
        durationSec: Math.max(0, (Date.now() - nodeStartedAt) / 1000),
        clinicId: run.clinic_id,
      });
      return output;
    } catch (error) {
      await db.run("UPDATE workflow_run_steps SET status = 'failed', error_message = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [String(error.message).slice(0, 1000), stepId]);
      recordWorkflowStepExecution({
        nodeType: node.type,
        status: 'failed',
        durationSec: Math.max(0, (Date.now() - nodeStartedAt) / 1000),
        clinicId: run.clinic_id,
      });
      throw error;
    }
  }

  async function executeRun(row, { simulate = false, startNodeId = null } = {}) {
    return runWithTrace({
      correlationId: row.correlation_id || row.correlationId,
      clinicId: row.clinic_id || row.clinicId,
      source: "workflow",
      metadata: { runId: row.id },
    }, async () => {
      const version = await db.get("SELECT * FROM workflow_versions WHERE clinic_id = ? AND id = ?", [row.clinic_id, row.workflow_version_id]);
      if (!version) throw problem("Workflow version для run не найдена", 409);
      const graph = normalizeWorkflowGraph(parseJson(version.definition_json, {}), { strict: true });
      const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
      const roots = graph.nodes.filter((node) => !graph.edges.some((edge) => edge.target === node.id));
      let state = parseJson(row.context_json, null);
      if (!state?.queue) state = { queue: [{ nodeId: startNodeId || row.start_node_id || roots[0].id, iterationKey: "", item: null }], steps: {} };
      const trigger = parseJson(row.input_json, {});
      while (state.queue.length) {
        const latest = await db.get("SELECT status FROM workflow_runs WHERE id = ?", [row.id]);
        if (latest.status === "paused" || latest.status === "cancelled") return;
        const current = state.queue.shift();
        const node = nodes.get(current.nodeId);
        if (!node) continue;
        const context = { trigger, steps: state.steps, item: current.item };
        const output = await runNode(row, node, context, { simulate, iterationKey: current.iterationKey });
        state.steps[node.id] = { output };
        let outgoing = graph.edges.filter((edge) => edge.source === node.id);
        if (node.type === "branch" || node.type === "filter") outgoing = outgoing.filter((edge) => edge.sourceHandle === String(Boolean(output.matched)));
        if (node.type === "iterator") {
          const itemEdge = outgoing.find((edge) => edge.sourceHandle === "item");
          const doneEdge = outgoing.find((edge) => edge.sourceHandle === "done");
          if (doneEdge) state.queue.push({ nodeId: doneEdge.target, iterationKey: current.iterationKey, item: current.item });
          if (itemEdge) output.items.slice().reverse().forEach((item, index) => state.queue.unshift({ nodeId: itemEdge.target, iterationKey: `${current.iterationKey}${index}`, item }));
          outgoing = [];
        }
        if (node.type === "delay" && !simulate && Number(output.delaySeconds) > 0) {
          outgoing.forEach((edge) => state.queue.push({ nodeId: edge.target, iterationKey: current.iterationKey, item: current.item }));
          await db.run(
            "UPDATE workflow_runs SET status = 'waiting', context_json = ?, next_attempt_at = datetime('now', ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            [json(state), `+${Number(output.delaySeconds)} seconds`, row.id],
          );
          return;
        }
        outgoing.forEach((edge) => state.queue.push({ nodeId: edge.target, iterationKey: current.iterationKey, item: current.item }));
        if (node.type === "human_approval" && !simulate) {
          state.pendingApproval = { nodeId: node.id, scope: output.scope, title: output.title };
          await db.run("UPDATE workflow_runs SET status='paused',context_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", [json(state), row.id]);
          return;
        }
        await db.run("UPDATE workflow_runs SET context_json = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [json(state), row.id]);
      }
      await db.run(
        "UPDATE workflow_runs SET status = 'succeeded', output_json = ?, context_json = ?, finished_at = CURRENT_TIMESTAMP, next_attempt_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [json(state.steps), json(state), row.id],
      );
      recordWorkflowRunExecution({
        status: 'succeeded',
        durationSec: Math.max(0, (Date.now() - new Date(row.started_at || row.created_at || Date.now()).getTime()) / 1000),
        clinicId: row.clinic_id,
      });
    });
  }

  async function processQueue() {
    if (processingPromise) return processingPromise;
    processingPromise = (async () => {
      await db.run("UPDATE workflow_runs SET status = 'queued' WHERE status = 'waiting' AND next_attempt_at <= CURRENT_TIMESTAMP");
      while (true) {
        const run = await db.get("SELECT * FROM workflow_runs WHERE status = 'queued' AND (next_attempt_at IS NULL OR next_attempt_at <= CURRENT_TIMESTAMP) ORDER BY created_at LIMIT 1");
        if (!run) break;
        await db.run("UPDATE workflow_runs SET status = 'running', attempt = attempt + 1, started_at = COALESCE(started_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'queued'", [run.id]);
        const claimed = await db.get("SELECT * FROM workflow_runs WHERE id = ?", [run.id]);
        if (claimed.status !== "running") continue;
        try { await executeRun(claimed); }
        catch (error) {
          const attempt = Number(claimed.attempt || 0) + 1;
          if (attempt <= RETRY_DELAYS_SECONDS.length) {
            await db.run("UPDATE workflow_runs SET status = 'queued', error_message = ?, next_attempt_at = datetime('now', ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?", [String(error.message).slice(0, 1000), `+${RETRY_DELAYS_SECONDS[attempt - 1]} seconds`, claimed.id]);
          } else {
            await db.run("UPDATE workflow_runs SET status = 'failed', error_message = ?, finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?", [String(error.message).slice(0, 1000), claimed.id]);
            recordWorkflowRunExecution({
              status: 'failed',
              durationSec: Math.max(0, (Date.now() - new Date(claimed.started_at || claimed.created_at || Date.now()).getTime()) / 1000),
              clinicId: claimed.clinic_id,
            });
          }
        }
      }
    })();
    try { await processingPromise; }
    finally { processingPromise = null; }
  }

  async function testDraft(clinicId, workflow, sample) {
    if (!workflow?.draftVersion) throw problem("Нет draft-версии для test mode", 409);
    normalizeWorkflowGraph(workflow.draftVersion.definition, { strict: true });
    const fake = {
      id: crypto.randomUUID(), clinic_id: positiveInteger(clinicId, "clinicId"), workflow_definition_id: workflow.id,
      workflow_version_id: workflow.draftVersion.id, workflow_version_number: workflow.draftVersion.number,
      schema_version: await currentSchemaVersion(clinicId), input_json: json({ eventType: "test", ...sample }),
      context_json: "{}", status: "running", correlation_id: crypto.randomUUID(), idempotency_key: `test:${crypto.randomUUID()}`,
    };
    await db.run(
      `INSERT INTO workflow_runs (id, clinic_id, workflow_definition_id, workflow_version_id, workflow_version_number,
       schema_version, trigger_type, status, input_json, context_json, correlation_id, idempotency_key)
       VALUES (?, ?, ?, ?, ?, ?, 'test', 'running', ?, '{}', ?, ?)`,
      [fake.id, fake.clinic_id, fake.workflow_definition_id, fake.workflow_version_id, fake.workflow_version_number,
        fake.schema_version, fake.input_json, fake.correlation_id, fake.idempotency_key],
    );
    try {
      await executeRun(fake, { simulate: true });
      const result = await getRun(clinicId, fake.id);
      return { ok: true, run: result };
    } catch (error) {
      await db.run("UPDATE workflow_runs SET status = 'failed', error_message = ?, finished_at = CURRENT_TIMESTAMP WHERE id = ?", [String(error.message).slice(0, 1000), fake.id]);
      return { ok: false, error: String(error.message), run: await getRun(clinicId, fake.id) };
    }
  }

  async function getRun(clinicId, id) {
    const row = await db.get("SELECT * FROM workflow_runs WHERE clinic_id = ? AND id = ?", [positiveInteger(clinicId, "clinicId"), uuid(id, "run id")]);
    if (!row) return null;
    const steps = await db.all("SELECT * FROM workflow_run_steps WHERE clinic_id = ? AND run_id = ? ORDER BY created_at, node_id", [clinicId, row.id]);
    return mapRun(row, steps);
  }

  async function scheduleTick(date = new Date()) {
    const rows = await db.all(
      `SELECT w.id, w.code, w.name, w.status, v.id AS version_id, v.version_number, v.definition_json,
              v.published_by_membership_id, w.clinic_id, c.timezone AS clinic_timezone
       FROM workflow_definitions w JOIN workflow_versions v ON v.id = w.published_version_id
       JOIN clinics c ON c.id = w.clinic_id
       WHERE w.status = 'published'`,
    );
    for (const row of rows) {
      const graph = normalizeWorkflowGraph(parseJson(row.definition_json, {}), { strict: true });
      if (graph.trigger.type !== "schedule") continue;
      const config = graph.trigger.config;
      const local = scheduleKey(date, row.clinic_timezone || config.timezone);
      const matches = config.minute === local.minute
        && (config.cadence === "hourly" || config.hour === local.hour)
        && (config.cadence !== "weekly" || config.weekday === local.weekday);
      if (!matches) continue;
      const inserted = await db.run("INSERT OR IGNORE INTO workflow_schedule_ticks (workflow_version_id, local_minute) VALUES (?, ?)", [row.version_id, local.key]);
      if (inserted.changes) await createRun(row.clinic_id, row, { type: "schedule", eventType: "schedule", localMinute: local.key }, { idempotencyKey: `schedule:${row.version_id}:${local.key}` });
    }
    await db.run("DELETE FROM workflow_webhook_replays WHERE received_at < datetime('now', '-1 day')");
  }

  return Object.freeze({
    enqueueRecordEvent,
    manualRun,
    processQueue,
    testDraft,
    getRun,
    async listRuns(clinicId, { status, workflowId, limit = 50, offset = 0 } = {}) {
      const params = [positiveInteger(clinicId, "clinicId")];
      let where = "clinic_id = ?";
      if (status) { if (!RUN_STATUSES.has(status)) throw problem("Некорректный run status"); where += " AND status = ?"; params.push(status); }
      if (workflowId) { where += " AND workflow_definition_id = ?"; params.push(uuid(workflowId, "workflow id")); }
      const safeLimit = Math.min(200, Math.max(1, Number(limit) || 50));
      const safeOffset = Math.max(0, Number(offset) || 0);
      const total = await db.get(`SELECT COUNT(*) AS count FROM workflow_runs WHERE ${where}`, params);
      const rows = await db.all(`SELECT * FROM workflow_runs WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...params, safeLimit, safeOffset]);
      return { items: rows.map((row) => mapRun(row)), total: Number(total.count), limit: safeLimit, offset: safeOffset };
    },
    async controlRun(clinicId, id, action, { nodeId } = {}) {
      const run = await getRun(clinicId, id);
      if (!run) return null;
      if (action === "pause" && ["queued", "running", "waiting"].includes(run.status)) await db.run("UPDATE workflow_runs SET status = 'paused', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?", [clinicId, run.id]);
      else if (action === "resume" && run.status === "paused") {
        const stored = await db.get("SELECT context_json FROM workflow_runs WHERE clinic_id=? AND id=?", [clinicId, run.id]);
        if (parseJson(stored?.context_json, {})?.pendingApproval) throw problem("Run ожидает явного approve, обычный resume запрещён", 409);
        await db.run("UPDATE workflow_runs SET status = 'queued', next_attempt_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?", [clinicId, run.id]); void processQueue();
      }
      else if (action === "approve" && run.status === "paused") {
        const stored = await db.get("SELECT context_json FROM workflow_runs WHERE clinic_id=? AND id=?", [clinicId, run.id]);
        const context = parseJson(stored?.context_json, {});
        if (!context.pendingApproval) throw problem("Run не ожидает approval", 409);
        context.approved = [...(context.approved || []), { ...context.pendingApproval, approvedAt: new Date().toISOString() }]; delete context.pendingApproval;
        await db.run("UPDATE workflow_runs SET status='queued',context_json=?,next_attempt_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [json(context), clinicId, run.id]); void processQueue();
      }
      else if (action === "cancel" && !TERMINAL_STATUSES.has(run.status)) await db.run("UPDATE workflow_runs SET status = 'cancelled', finished_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?", [clinicId, run.id]);
      else if (action === "rerun") {
        if (!TERMINAL_STATUSES.has(run.status)) throw problem("Rerun доступен только для завершённого run", 409);
        if (nodeId) {
          const version = await db.get("SELECT definition_json FROM workflow_versions WHERE clinic_id = ? AND id = ?", [clinicId, run.workflowVersionId]);
          const graph = normalizeWorkflowGraph(parseJson(version.definition_json, {}), { strict: true });
          const node = graph.nodes.find((item) => item.id === nodeId);
          if (!node || !WORKFLOW_SAFE_RERUN_NODE_TYPES.includes(node.type)) throw problem("Выбранный шаг нельзя безопасно перезапустить", 409);
        }
        const snapshot = await db.get("SELECT id, version_id, version_number FROM (SELECT workflow_definition_id AS id, workflow_version_id AS version_id, workflow_version_number AS version_number FROM workflow_runs WHERE id = ?)", [run.id]);
        return createRun(clinicId, snapshot, run.input, {
          idempotencyKey: `rerun:${run.id}:${nodeId || "all"}:${crypto.randomUUID()}`,
          correlationId: run.correlationId,
          startNodeId: nodeId || null,
        });
      } else throw problem("Действие недоступно для текущего run status", 409);
      return getRun(clinicId, run.id);
    },
    async listSecrets(clinicId) {
      const rows = await db.all("SELECT id, name, status, created_at, updated_at FROM workflow_secrets WHERE clinic_id = ? ORDER BY name", [positiveInteger(clinicId, "clinicId")]);
      return rows.map((row) => ({ id: row.id, name: row.name, status: row.status, createdAt: row.created_at, updatedAt: row.updated_at }));
    },
    async createSecret(clinicId, input, actor) {
      const name = String(input?.name || "").trim();
      if (!name || name.length > 120 || !input?.headers || typeof input.headers !== "object" || Array.isArray(input.headers)) throw problem("Укажите имя и объект HTTP headers");
      const encrypted = encryptSecret(input.headers);
      const id = crypto.randomUUID();
      await db.run("INSERT INTO workflow_secrets (id, clinic_id, name, encrypted_value, iv, auth_tag, created_by_membership_id) VALUES (?, ?, ?, ?, ?, ?, ?)", [id, positiveInteger(clinicId, "clinicId"), name, encrypted.encrypted, encrypted.iv, encrypted.tag, positiveInteger(actor.membershipId, "membershipId")]);
      await recordSecurityEvent(db, {
        clinicId: positiveInteger(clinicId, "clinicId"),
        accountId: actor?.accountId || null,
        membershipId: actor?.membershipId || null,
        category: "secret_access",
        type: "secret.created",
        severity: "info",
        status: "success",
        actorType: "user",
        details: { secretId: id, name },
      });
      return { id, name, status: "active" };
    },
    async deactivateSecret(clinicId, id) {
      const result = await db.run("UPDATE workflow_secrets SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?", [positiveInteger(clinicId, "clinicId"), uuid(id, "secret id")]);
      if (result.changes) {
        await recordSecurityEvent(db, {
          clinicId: positiveInteger(clinicId, "clinicId"),
          category: "secret_access",
          type: "secret.revoked",
          severity: "warning",
          status: "success",
          actorType: "user",
          details: { secretId: id },
        });
      }
      return Boolean(result.changes);
    },
    async ensureWebhookEndpoint(clinicId, workflowId) {
      const snapshot = await definitionSnapshot(clinicId, workflowId);
      if (!snapshot) return null;
      const graph = normalizeWorkflowGraph(parseJson(snapshot.definition_json, {}), { strict: true });
      if (graph.trigger.type !== "webhook") throw problem("Workflow не имеет webhook trigger", 409);
      const existing = await db.get("SELECT id, status, created_at, updated_at FROM workflow_webhook_endpoints WHERE clinic_id = ? AND workflow_definition_id = ?", [clinicId, workflowId]);
      if (existing) return { id: existing.id, status: existing.status, secret: null, createdAt: existing.created_at, updatedAt: existing.updated_at };
      const secret = crypto.randomBytes(32).toString("hex");
      const encrypted = encryptSecret({ secret });
      const id = crypto.randomUUID();
      await db.run("INSERT INTO workflow_webhook_endpoints (id, clinic_id, workflow_definition_id, secret_hash, encrypted_secret, iv, auth_tag) VALUES (?, ?, ?, ?, ?, ?, ?)", [id, clinicId, workflowId, crypto.createHash("sha256").update(secret).digest("hex"), encrypted.encrypted, encrypted.iv, encrypted.tag]);
      return { id, status: "active", secret };
    },
    async receiveWebhook(endpointId, rawBody, headers) {
      const endpoint = await db.get("SELECT * FROM workflow_webhook_endpoints WHERE id = ? AND status = 'active'", [uuid(endpointId, "endpoint id")]);
      if (!endpoint) throw problem("Webhook endpoint не найден", 404);
      const timestamp = String(headers["x-heew-timestamp"] || "");
      const signature = String(headers["x-heew-signature"] || "");
      const seconds = Number(timestamp);
      if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) throw problem("Webhook timestamp истёк", 401);
      const secret = decryptSecret({ encrypted_value: endpoint.encrypted_secret, iv: endpoint.iv, auth_tag: endpoint.auth_tag }).secret;
      const expected = crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
      if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw problem("Некорректная webhook signature", 401);
      try { await db.run("INSERT INTO workflow_webhook_replays (endpoint_id, signature) VALUES (?, ?)", [endpoint.id, signature]); }
      catch { throw problem("Webhook replay отклонён", 409); }
      const snapshot = await definitionSnapshot(endpoint.clinic_id, endpoint.workflow_definition_id);
      return createRun(endpoint.clinic_id, snapshot, { type: "webhook", eventType: "webhook", body: parseJson(rawBody, {}), receivedAt: new Date().toISOString() }, { idempotencyKey: `webhook:${endpoint.id}:${signature}` });
    },
    start() {
      if (timer) return;
      timer = setInterval(() => { void processQueue(); void scheduleTick(); }, 15_000);
      timer.unref?.();
      void processQueue();
      void scheduleTick();
    },
    stop() { if (timer) clearInterval(timer); timer = null; },
    scheduleTick,
  });
}

export const WORKFLOW_RUN_STATUSES = [...RUN_STATUSES];
