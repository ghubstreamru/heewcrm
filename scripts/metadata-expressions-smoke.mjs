import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { assertAcyclicFormulaGraph, evaluateExpression, validateExpression } from "../src-server/metadata/expressions.js";

const field = (code) => ({ kind: "field", code });
const literal = (value) => ({ kind: "literal", value });
const op = (operator, ...args) => ({ kind: "op", operator, args });

const unit = validateExpression(op("and", op("eq", field("status"), literal("closed")), op("gt", field("amount"), literal(10))), {
  fields: new Map([["status", "select"], ["amount", "money"]]),
}, { expectedType: "boolean" });
assert.deepEqual([...unit.dependencies].sort(), ["amount", "status"]);
assert.equal(evaluateExpression(op("add", field("amount"), literal(5)), { fields: { amount: "10" } }), 15);
assert.throws(() => validateExpression({ kind: "op", operator: "eval", args: [] }, { fields: new Map() }), /unsupported/);
assert.throws(() => assertAcyclicFormulaGraph({ a: ["b"], b: ["a"] }), /cycle/);

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-expressions-smoke-"));
const port = 5321;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test", HEEW_DEMO_MODE: "1" },
  stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {}); if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function waitForServer() {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(stderr);
}

try {
  await waitForServer();
  const login = await request("/api/auth/login", json("POST", { identifier: "owner@ibolit.ru", password: "owner123" }));
  assert.equal(login.response.status, 200);
  const ownerCookie = (login.response.headers.get("set-cookie") || "").split(";")[0];
  const closed = literal("closed");
  const closedCondition = op("eq", field("stage"), closed);
  const optionFilter = op("or", op("eq", { kind: "option", key: "code" }, literal("new")), op("gt", field("amount"), literal(100)));
  const created = await request("/api/custom-objects", json("POST", {
    singularLabel: "Расчёт", pluralLabel: "Расчёты", code: "calculation", icon: "badge-dollar-sign", reason: "Expression smoke object",
    fields: [
      { code: "stage", label: "Этап", dataType: "select", validation: { options: [{ code: "new", label: "Новый" }, { code: "closed", label: "Закрыт" }] }, behavior: { optionFilterExpression: optionFilter } },
      { code: "amount", label: "Сумма", dataType: "money", isUnique: true },
      { code: "discount", label: "Скидка", dataType: "money" },
      { code: "closing_note", label: "Комментарий закрытия", dataType: "text", behavior: { visibilityExpression: closedCondition, requiredExpression: closedCondition } },
      { code: "owner_ref", label: "Текущий пользователь", dataType: "text", behavior: { defaultConfig: { kind: "current_user" } } },
      { code: "branch_ref", label: "Текущий филиал", dataType: "number", behavior: { defaultConfig: { kind: "current_branch" } } },
      { code: "total", label: "Итого", dataType: "money", valueSource: "formula", formulaExpression: op("subtract", field("amount"), field("discount")) },
      { code: "client_count", label: "Количество клиентов", dataType: "number", valueSource: "rollup", rollupConfig: { relationCode: "client", direction: "outgoing", aggregate: "count" } },
    ],
    relations: [{ code: "client", label: "Клиент", reverseLabel: "Расчёты", targetObjectCode: "client", isRequired: true }],
  }), ownerCookie);
  assert.equal(created.response.status, 201, JSON.stringify(created.body));

  const relationFilter = await request("/api/custom-objects/calculation/fields/client/behavior", json("PUT", {
    reason: "Relation option filter smoke", defaultConfig: { kind: "none" },
    optionFilterExpression: op("contains", { kind: "targetField", code: "full_name" }, literal("а")),
  }), ownerCookie);
  assert.equal(relationFilter.response.status, 200, JSON.stringify(relationFilter.body));
  const filteredClients = await request("/api/custom-objects/calculation/relation-options/client", json("POST", { fieldCode: "client", values: {} }), ownerCookie);
  assert.equal(filteredClients.response.status, 200);
  assert.ok(filteredClients.body.items.length > 0);
  assert.ok(filteredClients.body.items.every((item) => item.label.toLocaleLowerCase("ru").includes("а")));
  const clientId = String(filteredClients.body.items[0].id);

  const hiddenPreview = await request("/api/custom-objects/calculation/evaluate", json("POST", { values: { stage: "new", amount: "50", discount: "5" }, relations: { client: clientId } }), ownerCookie);
  assert.equal(hiddenPreview.response.status, 200);
  assert.equal(hiddenPreview.body.states.closing_note.visible, false);
  assert.equal(hiddenPreview.body.values.total, 45);
  assert.deepEqual(hiddenPreview.body.selectOptions.stage.map((item) => item.code), ["new"]);
  assert.ok(hiddenPreview.body.values.owner_ref);
  assert.ok(hiddenPreview.body.values.branch_ref);

  const missingConditional = await request("/api/custom-objects/calculation/records", json("POST", { values: { stage: "closed", amount: "200", discount: "25" }, relations: { client: clientId } }), ownerCookie);
  assert.equal(missingConditional.response.status, 400);
  assert.match(missingConditional.body.error, /Комментарий закрытия/);

  const record = await request("/api/custom-objects/calculation/records", json("POST", { values: { stage: "closed", amount: "200", discount: "25", closing_note: "Проверено" }, relations: { client: clientId } }), ownerCookie);
  assert.equal(record.response.status, 201, JSON.stringify(record.body));
  assert.equal(record.body.record.values.total, 175);
  assert.equal(record.body.record.values.client_count, 1);
  assert.equal(record.body.record.explanations.total.kind, "formula");
  assert.equal(record.body.record.explanations.client_count.relatedRecordCount, 1);

  const exported = await request("/api/custom-objects/calculation/export?includeData=true", {}, ownerCookie);
  assert.equal(exported.response.status, 200);
  assert.ok(exported.body.fields.find((item) => item.code === "total").behavior.formulaExpression);
  exported.body.object.code = "calculation_copy"; exported.body.object.singularLabel = "Копия расчёта"; exported.body.object.pluralLabel = "Копии расчётов";
  const imported = await request("/api/custom-objects/import", json("POST", { definition: exported.body, reason: "Expression config import smoke" }), ownerCookie);
  assert.equal(imported.response.status, 201, JSON.stringify(imported.body));
  const importedRecords = await request("/api/custom-objects/calculation_copy/records", {}, ownerCookie);
  assert.equal(importedRecords.body.items[0].values.total, 175);

  const behaviorConfig = await request("/api/custom-objects/calculation/behaviors", {}, ownerCookie);
  assert.equal(behaviorConfig.response.status, 200);
  assert.equal(behaviorConfig.body.fields.find((item) => item.code === "amount").behavior.isIndexed, true);

  const cycle = await request("/api/custom-objects", json("POST", {
    singularLabel: "Цикл", pluralLabel: "Циклы", code: "formula_cycle", icon: "list-checks", reason: "Cycle rejection smoke",
    fields: [
      { code: "formula_a", label: "A", dataType: "number", valueSource: "formula", formulaExpression: op("add", field("formula_b"), literal(1)) },
      { code: "formula_b", label: "B", dataType: "number", valueSource: "formula", formulaExpression: op("add", field("formula_a"), literal(1)) },
    ], relations: [],
  }), ownerCookie);
  assert.equal(cycle.response.status, 400);
  assert.match(cycle.body.error, /cycle/);

  const db = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  const indexes = await db.all("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_custom_values_%_lookup'");
  assert.equal(indexes.length, 5);
  const leakedCycle = await db.get("SELECT id FROM object_definitions WHERE code='formula_cycle'");
  assert.equal(leakedCycle, undefined);
  await db.close();

  console.log("Metadata expressions smoke passed: 31 checks.");
} finally {
  server.kill(); await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true });
}
