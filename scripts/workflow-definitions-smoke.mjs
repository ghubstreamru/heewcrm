import assert from "node:assert/strict";
import crypto from "node:crypto";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { initializeMetadataSecurityAudit } from "../src-server/metadata/security-audit.js";
import { createWorkflowDefinitionService, initializeWorkflowDefinitions } from "../src-server/workflows/workflow-definitions.js";
import { createWorkflowEngine, initializeWorkflowEngine } from "../src-server/workflows/workflow-engine.js";
import { normalizeWorkflowGraph, workflowVariables } from "../src-server/workflows/workflow-graph.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
let checks = 0;
const check = (value, message) => { assert.ok(value, message); checks += 1; };
const actorA = { clinicId: 1, accountId: 10, membershipId: 100, reason: "Workflow smoke" };

function graph(trigger = { type: "manual", config: { scope: "global" } }, nodes = [{
  id: "notify", type: "notification", name: "Уведомление", position: { x: 0, y: 80 },
  config: { title: "Workflow", body: "Record {{trigger.record.id}}" },
}], edges = []) { return { schemaVersion: 1, trigger, nodes, edges }; }

async function publish(service, input, clinicId = 1, actor = actorA) {
  const created = await service.create(clinicId, input, actor);
  return service.publish(clinicId, created.id, { ...actor, reason: `Publish ${input.code}` });
}

try {
  await db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE clinics (id INTEGER PRIMARY KEY, name TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'Europe/Moscow');
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, is_banned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE memberships (id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, clinic_id INTEGER NOT NULL, role TEXT NOT NULL, is_banned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, account_id INTEGER, membership_id INTEGER, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, payload TEXT DEFAULT '{}', created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE metadata_schema_versions (clinic_id INTEGER PRIMARY KEY, current_version INTEGER NOT NULL DEFAULT 1, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO clinics VALUES (1, 'A', 'Europe/Moscow'), (2, 'B', 'Europe/Moscow');
    INSERT INTO accounts VALUES (10, 0), (20, 0);
    INSERT INTO memberships VALUES (100, 10, 1, 'clinic_owner', 0), (200, 20, 2, 'clinic_owner', 0);
    INSERT INTO metadata_schema_versions VALUES (1, 7, CURRENT_TIMESTAMP), (2, 3, CURRENT_TIMESTAMP);
  `);
  await initializeMetadataSecurityAudit(db);
  await initializeWorkflowDefinitions(db);
  await initializeWorkflowDefinitions(db);
  await initializeWorkflowEngine(db);
  await initializeWorkflowEngine(db);
  const service = createWorkflowDefinitionService(db);
  const engine = createWorkflowEngine(db, { resolveActor: async () => ({ membership_id: 100, account_id: 10, permissions: [] }) });

  const created = await service.create(1, { code: "manual_notice", name: "Manual notice", definition: graph() }, actorA);
  check(created.status === "draft" && created.draftVersion.number === 1, "draft v1");
  check(await service.get(2, created.id) === null, "tenant read isolation");
  await assert.rejects(service.create(1, { code: "manual_notice", name: "Duplicate" }, actorA), (error) => error.status === 409); checks += 1;
  await assert.rejects(service.create(1, { code: "foreign_actor", name: "Foreign" }, { clinicId: 1, accountId: 20, membershipId: 200, reason: "cross tenant" }), /actor is not active|belongs to another/); checks += 1;

  const preview = await service.publishPreview(1, created.id);
  check(preview.valid && preview.diff.summary.added === 1, "publish preview diff");
  const publishedV1 = await service.publish(1, created.id, { ...actorA, reason: "Publish v1" });
  check(publishedV1.status === "published" && publishedV1.publishedVersion.number === 1, "publish v1");
  check(publishedV1.publishDiff.summary.added === 1, "publish response diff");
  await assert.rejects(db.run("UPDATE workflow_versions SET definition_json = '{}' WHERE id = ?", [publishedV1.publishedVersion.id]), /immutable/); checks += 1;
  await assert.rejects(service.updateDraft(1, created.id, { name: "No draft" }, actorA), (error) => error.status === 409); checks += 1;

  const run = await engine.manualRun(1, created.id, { record: { id: "42" } }, { membershipId: 100 }, "manual-idempotency-1");
  await engine.processQueue();
  const completed = await engine.getRun(1, run.id);
  check(completed.status === "succeeded" && completed.steps.length === 1, "manual persistent run");
  check(completed.schemaVersion === 7 && completed.workflowVersion === 1, "run version snapshot");
  const duplicate = await engine.manualRun(1, created.id, { record: { id: "42" } }, { membershipId: 100 }, "manual-idempotency-1");
  check(duplicate.id === run.id, "run idempotency");
  check((await db.get("SELECT COUNT(*) AS count FROM workflow_notifications WHERE run_id = ?", [run.id])).count === 1, "side effect idempotency");
  check(await engine.getRun(2, run.id) === null, "run tenant isolation");

  const draftV2 = await service.startDraft(1, created.id, { ...actorA, reason: "Draft v2" });
  check(draftV2.draftVersion.number === 2, "draft v2 append-only");
  const v2Graph = graph(undefined, [
    { id: "branch", type: "branch", name: "Условие", position: { x: 0, y: 80 }, config: { condition: { left: "{{trigger.record.id}}", operator: "exists" } } },
    { id: "yes", type: "message_draft", name: "Да", position: { x: 260, y: 20 }, config: { channel: "sms", recipient: "+70000000000", body: "Да" } },
    { id: "no", type: "notification", name: "Нет", position: { x: 260, y: 140 }, config: { title: "Нет", body: "Нет id" } },
  ], [
    { id: "yes-edge", source: "branch", target: "yes", sourceHandle: "true" },
    { id: "no-edge", source: "branch", target: "no", sourceHandle: "false" },
  ]);
  await service.updateDraft(1, created.id, { definition: v2Graph }, { ...actorA, reason: "Branch graph" });
  const tested = await engine.testDraft(1, await service.get(1, created.id), { record: { id: "sample" } });
  check(tested.ok && tested.run.steps.every((step) => ["succeeded", "simulated"].includes(step.status)), "test mode simulation");
  check((await db.get("SELECT COUNT(*) AS count FROM workflow_message_drafts WHERE run_id = ?", [tested.run.id])).count === 0, "test mode has no side effects");
  await service.markTestResult(1, created.id, { ok: true, runId: tested.run.id, steps: [] }, { ...actorA, reason: "Store test result" });
  check((await service.get(1, created.id)).draftVersion.testStatus === "passed", "test status persisted");
  const publishedV2 = await service.publish(1, created.id, { ...actorA, reason: "Publish v2" });
  check(publishedV2.publishedVersion.number === 2 && publishedV2.versions.length === 2, "published history");
  await assert.rejects(service.updateDraft(1, created.id, { code: "renamed" }, actorA), (error) => error.status === 409); checks += 1;

  const rerun = await engine.controlRun(1, run.id, "rerun");
  await engine.processQueue();
  check((await engine.getRun(1, rerun.id)).status === "succeeded", "safe full rerun");
  const v2Run = await engine.manualRun(1, created.id, { record: { id: "rerun-safe" } }, { membershipId: 100 }, "v2-safe-run");
  await engine.processQueue();
  const selectedRerun = await engine.controlRun(1, v2Run.id, "rerun", { nodeId: "branch" });
  await engine.processQueue();
  const selectedResult = await engine.getRun(1, selectedRerun.id);
  check(selectedResult.startNodeId === "branch" && selectedResult.status === "succeeded", "rerun from selected safe node");
  await assert.rejects(engine.controlRun(1, v2Run.id, "rerun", { nodeId: "yes" }), (error) => error.status === 409); checks += 1;
  const rolled = await service.rollback(1, created.id, 1, { ...actorA, reason: "Rollback v1" });
  check(rolled.publishedVersion.number === 3 && rolled.rolledBackFromVersion === 1, "append-only rollback");
  await assert.rejects(service.rollback(1, created.id, 3, actorA), (error) => error.status === 409); checks += 1;

  const eventWorkflow = await publish(service, {
    code: "client_updated", name: "Client updated",
    definition: graph({ type: "field_changed", config: { objectCode: "client", fieldCodes: ["phone"] } }),
  });
  const eventRuns = await engine.enqueueRecordEvent({ clinicId: 1, eventId: "evt-1", eventType: "record.updated", objectCode: "client", recordId: 5, changedFieldCodes: ["phone"], record: { id: 5 } });
  await engine.processQueue();
  check(eventRuns.some((item) => item.workflowId === eventWorkflow.id), "field_changed event trigger");
  const ignored = await engine.enqueueRecordEvent({ clinicId: 1, eventId: "evt-2", eventType: "record.updated", objectCode: "client", changedFieldCodes: ["email"], workflowAncestry: [eventWorkflow.id] });
  check(!ignored.some((item) => item.workflowId === eventWorkflow.id), "loop and field protection");

  const webhookWorkflow = await publish(service, { code: "signed_hook", name: "Signed hook", definition: graph({ type: "webhook", config: { schema: {} } }) });
  const endpoint = await engine.ensureWebhookEndpoint(1, webhookWorkflow.id);
  check(Boolean(endpoint.secret) && endpoint.secret.length === 64, "one-time webhook secret");
  const body = JSON.stringify({ event: "hello" });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac("sha256", endpoint.secret).update(`${timestamp}.${body}`).digest("hex");
  const webhookRun = await engine.receiveWebhook(endpoint.id, body, { "x-heew-timestamp": timestamp, "x-heew-signature": signature });
  await engine.processQueue();
  check((await engine.getRun(1, webhookRun.id)).status === "succeeded", "signed webhook run");
  await assert.rejects(engine.receiveWebhook(endpoint.id, body, { "x-heew-timestamp": timestamp, "x-heew-signature": signature }), (error) => error.status === 409); checks += 1;
  await assert.rejects(engine.receiveWebhook(endpoint.id, body, { "x-heew-timestamp": timestamp, "x-heew-signature": "0".repeat(64) }), (error) => error.status === 401); checks += 1;

  const vault = await engine.createSecret(1, { name: "crm-api", headers: { Authorization: "Bearer secret" } }, { membershipId: 100 });
  const vaultList = await engine.listSecrets(1);
  check(vaultList.some((item) => item.id === vault.id) && !JSON.stringify(vaultList).includes("Bearer"), "vault DTO redaction");
  check(await engine.deactivateSecret(1, vault.id), "vault deactivation");
  check((await engine.listSecrets(2)).length === 0, "vault tenant isolation");

  const now = new Date();
  const local = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const parts = Object.fromEntries(local.filter((item) => item.type !== "literal").map((item) => [item.type, item.value]));
  const scheduleWorkflow = await publish(service, { code: "daily_tick", name: "Schedule", definition: graph({ type: "schedule", config: { timezone: "Europe/Moscow", cadence: "daily", hour: Number(parts.hour), minute: Number(parts.minute), weekday: 1 } }) });
  await engine.scheduleTick(now); await engine.processQueue();
  const scheduled = await engine.listRuns(1, { workflowId: scheduleWorkflow.id });
  check(scheduled.total === 1, "clinic-timezone schedule");
  await engine.scheduleTick(now);
  check((await engine.listRuns(1, { workflowId: scheduleWorkflow.id })).total === 1, "schedule tick idempotency");

  const delayWorkflow = await publish(service, { code: "wait_then_notify", name: "Delay", definition: graph(undefined, [
    { id: "wait", type: "delay", name: "Wait", position: { x: 0, y: 0 }, config: { seconds: 300 } },
    { id: "after", type: "notification", name: "After", position: { x: 260, y: 0 }, config: { title: "After", body: "Done" } },
  ], [{ id: "wait-after", source: "wait", target: "after", sourceHandle: "success" }]) });
  const waitingRun = await engine.manualRun(1, delayWorkflow.id, {}, { membershipId: 100 }, "delay-run");
  await engine.processQueue();
  check((await engine.getRun(1, waitingRun.id)).status === "waiting", "persistent delay wait");
  check((await engine.controlRun(1, waitingRun.id, "pause")).status === "paused", "pause waiting run");
  check((await engine.controlRun(1, waitingRun.id, "cancel")).status === "cancelled", "cancel paused run");

  const deactivated = await service.setActive(1, created.id, false, { ...actorA, reason: "Deactivate" });
  check(deactivated.status === "deactivated", "deactivate lifecycle");
  const restored = await service.setActive(1, created.id, true, { ...actorA, reason: "Restore" });
  check(restored.status === "published", "restore lifecycle");
  await assert.rejects(db.run("DELETE FROM workflow_definitions WHERE id = ?", [created.id]), /cannot be physically deleted/); checks += 1;
  await assert.rejects(db.run("DELETE FROM workflow_versions WHERE workflow_definition_id = ?", [created.id]), /append-only/); checks += 1;

  const variables = workflowVariables(v2Graph, { objectFields: [{ code: "phone", label: "Телефон", dataType: "phone" }] });
  check(variables.yes.some((item) => item.path === "trigger.record.fields.phone"), "variable picker catalog");
  await assert.rejects(async () => normalizeWorkflowGraph(graph(undefined, [
    { id: "a", type: "notification", name: "A", position: {}, config: { title: "A" } },
    { id: "b", type: "notification", name: "B", position: {}, config: { title: "B" } },
  ], [{ id: "ab", source: "a", target: "b", sourceHandle: "success" }, { id: "ba", source: "b", target: "a", sourceHandle: "success" }]), { strict: true }), /цикл|cycle/i); checks += 1;

  const audits = await db.all("SELECT action, payload FROM audit_log WHERE clinic_id = 1 AND entity_type = 'workflow_definition'");
  check(audits.some((item) => item.action === "create") && audits.some((item) => item.action === "deactivate"), "workflow audit");
  check(audits.every((item) => JSON.parse(item.payload).schemaVersion === 7), "audit schema version");
  console.log(JSON.stringify({ ok: true, checks }));
} finally { await db.close(); }
