import crypto from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-telephony-smoke-"));
const databasePath = path.join(tempDir, "database.sqlite");
await copyFile(process.env.TELEPHONY_SMOKE_DATABASE || path.join(projectRoot, "database.sqlite"), databasePath);
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const owner = await fixture.get("SELECT m.id AS membershipId, m.clinic_id AS clinicId FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE a.email='owner@ibolit.ru' LIMIT 1");
const client = await fixture.get("SELECT id, full_name AS name, phone FROM clients WHERE clinic_id=? AND length(replace(replace(phone,' ',''),'+',''))>=7 LIMIT 1", [owner.clinicId]);
await fixture.close();
if (!owner || !client) throw new Error("Telephony fixture is missing");

const appPort = 5508;
const mangoPort = 5598;
const baseUrl = `http://127.0.0.1:${appPort}`;
let callbackRequest = null;
const mango = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    callbackRequest = { url: req.url, fields: Object.fromEntries(new URLSearchParams(body)) };
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end('{"result":1000}');
  });
});
await new Promise((resolve) => mango.listen(mangoPort, "127.0.0.1", resolve));

const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(appPort), NODE_ENV: "test", MANGO_API_BASE_URL: `http://127.0.0.1:${mangoPort}`, HEEW_INTEGRATION_KEY: "telephony-smoke-test-key" },
  stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

try {
  await waitForServer();
  const login = await request("/api/auth/login", json("POST", { identifier: "owner@ibolit.ru", password: "owner123" }));
  if (!login.response.ok) throw new Error(`Login failed: ${JSON.stringify(login.body)}`);
  const cookie = (login.response.headers.get("set-cookie") || "").split(";")[0];

  const initial = await request("/api/telephony/settings", {}, cookie);
  if (!initial.response.ok || initial.body.enabled || !initial.body.employees.length) throw new Error("Disabled-by-default settings failed");
  const initialDashboard = await request("/api/telephony/dashboard", {}, cookie);
  if (!initialDashboard.response.ok || initialDashboard.body.integration.configured || !Array.isArray(initialDashboard.body.hourly) || initialDashboard.body.hourly.length !== 13 || initialDashboard.body.staff.some((item) => item.role === "client")) throw new Error("Telephony dashboard/employee isolation failed");

  const saved = await request("/api/telephony/settings", json("PUT", {
    enabled: true, apiKey: "smoke-api-key", apiSalt: "smoke-api-salt",
    extensions: [{ membershipId: owner.membershipId, extension: "101" }],
  }), cookie);
  if (!saved.response.ok || !saved.body.webhookUrl.includes("/api/telephony/mango/webhook/")) throw new Error(`Settings save failed: ${JSON.stringify(saved.body)}`);
  const reread = await request("/api/telephony/settings", {}, cookie);
  if (!reread.body.hasApiSalt || "apiSalt" in reread.body || reread.body.employees.find((item) => item.id === owner.membershipId)?.extension !== "101") throw new Error("Secret masking or extension mapping failed");

  const started = await request("/api/telephony/calls", json("POST", { clientId: client.id }), cookie);
  if (started.response.status !== 201 || started.body.call.toNumber.replace(/\D/g, "").length < 7) throw new Error(`Click-to-call failed: ${JSON.stringify(started.body)}`);
  const sentJson = callbackRequest?.fields?.json || "";
  const expectedSign = crypto.createHash("sha256").update("smoke-api-key" + sentJson + "smoke-api-salt").digest("hex");
  if (callbackRequest?.url !== "/vpbx/commands/callback" || callbackRequest.fields.sign !== expectedSign || JSON.parse(sentJson).from.extension !== "101") throw new Error("Mango request signing failed");

  const webhookPath = new URL(saved.body.webhookUrl).pathname;
  const eventJson = JSON.stringify({ call_id: "smoke-inbound-call", call_state: "Connected", from: { number: client.phone }, to: { extension: "101" } });
  const sign = crypto.createHash("sha256").update("smoke-api-key" + eventJson + "smoke-api-salt").digest("hex");
  const form = new URLSearchParams({ vpbx_api_key: "smoke-api-key", sign, json: eventJson });
  const webhook = await request(webhookPath, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form });
  if (!webhook.response.ok) throw new Error(`Signed webhook failed: ${webhook.response.status}`);
  const active = await request("/api/telephony/active", {}, cookie);
  if (!active.response.ok || !active.body.items.some((item) => item.providerCallId === "smoke-inbound-call" && item.clientId === client.id)) throw new Error("Incoming call panel API failed");
  const missedJson = JSON.stringify({ call_id: "smoke-missed-call", call_state: "Disconnected", from: { number: client.phone }, to: { extension: "101" } });
  const missedSign = crypto.createHash("sha256").update("smoke-api-key" + missedJson + "smoke-api-salt").digest("hex");
  const missedForm = new URLSearchParams({ vpbx_api_key: "smoke-api-key", sign: missedSign, json: missedJson });
  const missedWebhook = await request(webhookPath, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: missedForm });
  if (!missedWebhook.response.ok) throw new Error("Missed webhook failed");
  const callbackTasks = await request("/api/tasks?query=Перезвонить", {}, cookie);
  if (!callbackTasks.response.ok || callbackTasks.body.items.filter((item) => item.title.includes(client.name)).length !== 1) throw new Error(`Missed callback task failed: ${JSON.stringify(callbackTasks.body)}`);
  await request(webhookPath, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: missedForm });
  const callbackTasksAgain = await request("/api/tasks?query=Перезвонить", {}, cookie);
  if (callbackTasksAgain.body.items.filter((item) => item.title.includes(client.name)).length !== 1) throw new Error("Missed callback task deduplication failed");
  const badWebhook = await request(webhookPath, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ vpbx_api_key: "smoke-api-key", sign: "bad", json: eventJson }) });
  if (badWebhook.response.status !== 403) throw new Error("Webhook signature protection failed");

  const calls = await request("/api/telephony/calls", {}, cookie);
  const inbound = calls.body.items.find((item) => item.providerCallId === "smoke-inbound-call");
  if (!calls.response.ok || calls.body.items.length < 2 || inbound?.clientId !== client.id || inbound?.status !== "connected") throw new Error(`Call journal/client matching failed: ${JSON.stringify(calls.body)}`);
  const dashboard = await request("/api/telephony/dashboard", {}, cookie);
  if (!dashboard.response.ok || dashboard.body.metrics.total < 2 || dashboard.body.metrics.inbound < 1 || !dashboard.body.staff.some((item) => item.id === owner.membershipId && ["calling", "busy"].includes(item.presence))) throw new Error(`Telephony dashboard aggregation failed: ${JSON.stringify(dashboard.body)}`);
  console.log("Telephony smoke passed: 13 checks.");
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  await new Promise((resolve) => mango.close(resolve));
  await rm(tempDir, { recursive: true, force: true });
}
