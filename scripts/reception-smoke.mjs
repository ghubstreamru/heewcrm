import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-reception-"));
const databasePath = path.join(temp, "database.sqlite");
await copyFile(process.env.RECEPTION_SMOKE_DATABASE || path.join(root, "database.sqlite"), databasePath);
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const owner = await fixture.get("SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE a.email='owner@ibolit.ru' LIMIT 1");
const branch = owner ? await fixture.get("SELECT id,name FROM clinic_branches WHERE subdomain=? AND status='active' LIMIT 1", [owner.subdomain]) : null;
const linked = owner ? await fixture.get("SELECT c.id clientId,c.full_name clientName,c.phone,p.id petId,p.alias petName FROM clients c JOIN pets p ON p.client_id=c.id AND p.clinic_id=c.clinic_id WHERE c.clinic_id=? AND c.status='active' AND p.status='active' LIMIT 1", [owner.clinicId]) : null;
await fixture.close();
if (!owner || !branch || !linked) throw new Error("Reception fixture is incomplete");

const port = 5521;
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

const json = (method, body, headers = {}) => ({ method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {}); if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${origin}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
function ok(result, label) {
  if (!result.response.ok) throw new Error(`${label}: ${result.response.status} ${JSON.stringify(result.body)}`);
  return result.body;
}
async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { if ((await fetch(`${origin}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

try {
  await waitForServer();
  const login = await request("/api/auth/login", json("POST", { identifier: "owner@ibolit.ru", password: "owner123" }));
  const cookie = (login.response.headers.get("set-cookie") || "").split(";")[0];
  if (!login.response.ok || !cookie) throw new Error("Owner login failed");
  const options = ok(await request("/api/reception/options", {}, cookie), "options");
  if (!options.branches.some((item) => item.id === branch.id) || !options.doctors.length) throw new Error("Reception options are incomplete");

  const invalidWalkIn = await request("/api/reception/cases", json("POST", { source: "walk_in", contactName: "Без филиала", reason: "Проверка" }), cookie);
  if (invalidWalkIn.response.status !== 400) throw new Error("Walk-in without a branch was accepted");

  const key = "reception-smoke-manual";
  const manual = ok(await request("/api/reception/cases", json("POST", {
    source: "phone_manual", contactName: linked.clientName, phone: linked.phone, petName: linked.petName,
    reason: "Запрос на консультацию", complaint: "Со слов владельца питомец вялый", priority: 75,
  }, { "Idempotency-Key": key }), cookie), "manual phone case");
  if (manual.case.source !== "phone_manual" || manual.case.status !== "new" || manual.case.metricCoverage !== "heew_event") throw new Error("Manual source contract is invalid");
  const replay = ok(await request("/api/reception/cases", json("POST", { source: "phone_manual", contactName: "Повтор", reason: "Повтор" }, { "Idempotency-Key": key }), cookie), "idempotent replay");
  if (!replay.replayed || replay.case.id !== manual.case.id) throw new Error("Reception create is not idempotent");

  const walkIn = ok(await request("/api/reception/cases", json("POST", {
    source: "walk_in", branchId: branch.id, clientId: linked.clientId, petId: linked.petId,
    contactName: linked.clientName, phone: linked.phone, petName: linked.petName, reason: "Пришли без записи",
  }), cookie), "walk-in case");
  if (walkIn.case.status !== "waiting_room" || !walkIn.case.arrivedAt || walkIn.case.clientId !== linked.clientId) throw new Error("Walk-in queue state is invalid");

  const claimed = ok(await request(`/api/reception/cases/${walkIn.case.id}`, json("PATCH", {
    version: walkIn.case.version, status: "in_progress", assignedDoctorId: options.doctors[0].id,
  }), cookie), "claim and assign doctor");
  if (!claimed.case.claimedAt || claimed.case.status !== "in_progress" || claimed.case.version !== walkIn.case.version + 1) throw new Error("Claim/version history is invalid");
  const stale = await request(`/api/reception/cases/${walkIn.case.id}`, json("PATCH", { version: walkIn.case.version, status: "unassigned" }), cookie);
  if (stale.response.status !== 409) throw new Error("Stale reception update was accepted");
  const fakeScheduled = await request(`/api/reception/cases/${walkIn.case.id}`, json("PATCH", { version: claimed.case.version, status: "scheduled" }), cookie);
  if (fakeScheduled.response.status !== 409) throw new Error("Scheduled state without a real appointment was accepted");

  const callback = ok(await request(`/api/reception/cases/${manual.case.id}`, json("PATCH", {
    version: manual.case.version, status: "callback", nextActionAt: "2020-01-01T00:00:00.000Z",
  }), cookie), "callback state");
  const closed = ok(await request(`/api/reception/cases/${manual.case.id}`, json("PATCH", {
    version: callback.case.version, status: "closed", outcome: "handled", closureReason: "Проверено smoke",
  }), cookie), "close case");
  if (!closed.case.resolvedAt) throw new Error("Resolved timestamp is missing");

  const detail = ok(await request(`/api/reception/cases/${walkIn.case.id}`, {}, cookie), "case history");
  if (!detail.events.some((event) => event.eventType === "client.arrived") || !detail.events.some((event) => event.eventType === "doctor.assigned")) throw new Error("Append-only reception history is incomplete");
  const list = ok(await request("/api/reception/cases?status=active", {}, cookie), "active queue");
  if (!list.items.some((item) => item.id === walkIn.case.id) || list.items.some((item) => item.id === manual.case.id)) throw new Error("Active queue filtering is invalid");
  const metrics = ok(await request("/api/reception/metrics?days=30", {}, cookie), "advanced metrics");
  if (metrics.funnel.created < 2 || metrics.funnel.identified < 1 || !metrics.sources.some((item) => item.source === "phone_manual") || !metrics.heatmap.length || metrics.timing.claim.coverage < 1 || metrics.timing.assignment.coverage < 1 || metrics.quality.duplicateRisks < 1 || !metrics.branches.length || !metrics.staff.length || !metrics.segments.sources.some((item) => item.label === "phone_manual") || !metrics.segments.branches.length || !metrics.segments.outcomes.length) throw new Error(`Reception metrics are incomplete: ${JSON.stringify(metrics)}`);

  const doctorLogin = await request("/api/auth/login", json("POST", { identifier: "anna@ibolit.ru", password: "doctor123" }));
  const doctorCookie = (doctorLogin.response.headers.get("set-cookie") || "").split(";")[0];
  const forbiddenCases = await request("/api/reception/cases", {}, doctorCookie);
  const forbiddenMetrics = await request("/api/reception/metrics?days=7", {}, doctorCookie);
  if (forbiddenCases.response.status !== 403 || forbiddenMetrics.response.status !== 403) throw new Error("Doctor accessed registrar workspace or metrics");
  console.log("Reception D1.10-D1.12 smoke passed: 18 checks.");
} finally {
  server.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 2_000))]);
  await rm(temp, { recursive: true, force: true });
}
