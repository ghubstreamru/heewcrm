import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { seedRichDemoData } from "../src-server/demo/rich-demo-seed-service.js";
import { initializeTestDatabase } from "./test-fixture.mjs";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-super-admin-smoke-"));

await initializeTestDatabase({
  projectRoot,
  databasePath: path.join(tempDir, "database.sqlite"),
  sourceDatabase: process.env.SUPER_ADMIN_SMOKE_DATABASE,
});
const fixtureDb = await open({
  filename: path.join(tempDir, "database.sqlite"),
  driver: sqlite3.Database,
});
await seedRichDemoData({ db: fixtureDb });
await fixtureDb.close();

const port = 5330;
const baseUrl = `http://127.0.0.1:${port}`;
let server;
let stderr = "";

async function startServer() {
  stderr = "";
  server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
    cwd: tempDir,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      NODE_ENV: "test",
      DATABASE_PATH: path.join(tempDir, "database.sqlite"),
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await fetch(`${baseUrl}/api/settings`)).ok) return;
    } catch {
      // Starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Super admin smoke server did not start: ${stderr}`);
}

async function stopServer() {
  if (!server) return;
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  server = undefined;
}

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}

function json(method, body) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

async function login(identifier, password) {
  const result = await request(
    "/api/auth/login",
    json("POST", { identifier, password }),
  );
  if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}

try {
  await startServer();

  const adminCookie = await login("admin@heew.ru", "admin123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");
  const clientCookie = await login("maria@mail.ru", "client123");

  console.log("1. Проверка RBAC и защиты эндпоинтов /api/admin/* от не-суперадминов...");
  const docOverview = await request("/api/admin/overview", {}, doctorCookie);
  assert.equal(docOverview.response.status, 403, "Doctor should get 403 on /api/admin/overview");

  const clientClinics = await request("/api/admin/clinics", {}, clientCookie);
  assert.equal(clientClinics.response.status, 403, "Client should get 403 on /api/admin/clinics");

  const docHealth = await request("/api/admin/system/health", {}, doctorCookie);
  assert.equal(docHealth.response.status, 403, "Doctor should get 403 on /api/admin/system/health");

  console.log("2. Проверка GET /api/admin/overview суперадминистратором...");
  const overview = await request("/api/admin/overview", {}, adminCookie);
  assert.equal(overview.response.status, 200, "Super admin should get 200 on /api/admin/overview");
  assert.ok(overview.body.clinics.total >= 1, "Should report at least 1 clinic");
  assert.ok(overview.body.users.total >= 1, "Should report at least 1 user");
  assert.equal(overview.body.system.quickCheck, "ok", "PRAGMA quick_check should be ok");

  console.log("3. Проверка GET /api/admin/clinics...");
  const clinicsRes = await request("/api/admin/clinics", {}, adminCookie);
  assert.equal(clinicsRes.response.status, 200);
  assert.ok(Array.isArray(clinicsRes.body.items));
  assert.ok(clinicsRes.body.total >= 1);

  console.log("4. Проверка создания новой клиники POST /api/admin/clinics...");
  // Невалидный поддомен
  const badSubdomain = await request(
    "/api/admin/clinics",
    json("POST", {
      subdomain: "Invalid Subdomain!",
      name: "Тестовая",
      ownerName: "Иван",
      ownerEmail: "ivan@test.ru",
      ownerPassword: "password123",
    }),
    adminCookie,
  );
  assert.equal(badSubdomain.response.status, 400);

  // Валидное создание
  const newSubdomain = `vettest-${Date.now()}`;
  const createdClinicRes = await request(
    "/api/admin/clinics",
    json("POST", {
      subdomain: newSubdomain,
      name: "Клиника ВетТест",
      city: "Новосибирск",
      address: "Красный проспект 1",
      ownerName: "Тестовый Владелец",
      ownerEmail: `owner-${newSubdomain}@test.ru`,
      ownerPassword: "password123",
    }),
    adminCookie,
  );
  assert.equal(createdClinicRes.response.status, 201, `Failed creating clinic: ${JSON.stringify(createdClinicRes.body)}`);
  assert.equal(createdClinicRes.body.clinic.name, "Клиника ВетТест");
  assert.equal(createdClinicRes.body.clinic.subdomain, newSubdomain);
  assert.ok(createdClinicRes.body.members.length >= 1, "Owner member must exist");

  const createdClinicId = createdClinicRes.body.clinic.id;
  const ownerMembershipId = createdClinicRes.body.members[0].id;

  console.log("5. Проверка GET /api/admin/clinics/:id...");
  const detailsRes = await request(`/api/admin/clinics/${createdClinicId}`, {}, adminCookie);
  assert.equal(detailsRes.response.status, 200);
  assert.equal(detailsRes.body.clinic.id, createdClinicId);
  assert.equal(detailsRes.body.stats.staffCount, 1);

  console.log("6. Проверка обновления клиники PUT /api/admin/clinics/:id...");
  const updateRes = await request(
    `/api/admin/clinics/${createdClinicId}`,
    json("PUT", {
      name: "Клиника ВетТест Обновленная",
      city: "Новосибирск",
      address: "Красный проспект 10",
    }),
    adminCookie,
  );
  assert.equal(updateRes.response.status, 200);
  assert.equal(updateRes.body.clinic.name, "Клиника ВетТест Обновленная");

  console.log("7. Проверка GET /api/admin/system/health...");
  const healthRes = await request("/api/admin/system/health", {}, adminCookie);
  assert.equal(healthRes.response.status, 200);
  assert.equal(healthRes.body.sqlite.quickCheck, "ok");
  assert.ok(typeof healthRes.body.sqlite.foreignKeyIssuesCount === "number");
  assert.ok(healthRes.body.tableStats.clinics >= 2);

  console.log("8. Проверка имперсонации владельца клиники и выхода из нее...");
  const impRes = await request(`/api/auth/impersonate/${ownerMembershipId}`, json("POST", {}), adminCookie);
  assert.equal(impRes.response.status, 200, `Impersonation failed: ${JSON.stringify(impRes.body)}`);
  assert.equal(impRes.body.user.role, "clinic_owner");
  assert.equal(impRes.body.user.subdomain, newSubdomain);

  const stopImpRes = await request("/api/auth/stop-impersonation", json("POST", {}), adminCookie);
  assert.equal(stopImpRes.response.status, 200);
  assert.equal(stopImpRes.body.user.role, "super_admin");

  console.log("9. Проверка GET /api/admin/audit-logs...");
  const auditRes = await request("/api/admin/audit-logs", {}, adminCookie);
  assert.equal(auditRes.response.status, 200);
  assert.ok(Array.isArray(auditRes.body.items));

  const docAudit = await request("/api/admin/audit-logs", {}, doctorCookie);
  assert.equal(docAudit.response.status, 403, "Doctor cannot access platform audit logs");

  console.log("10. Проверка GET /api/admin/jobs/* (workflows, imports, webhooks)...");
  const wfRes = await request("/api/admin/jobs/workflows", {}, adminCookie);
  assert.equal(wfRes.response.status, 200);
  assert.ok(Array.isArray(wfRes.body.items));

  const impJobsRes = await request("/api/admin/jobs/imports", {}, adminCookie);
  assert.equal(impJobsRes.response.status, 200);
  assert.ok(Array.isArray(impJobsRes.body.items));

  const whRes = await request("/api/admin/jobs/webhooks", {}, adminCookie);
  assert.equal(whRes.response.status, 200);
  assert.ok(Array.isArray(whRes.body.items));

  console.log("11. Проверка управления квотами и балансом AI-кредитов клиники...");
  const aiDetailsInitial = await request(`/api/admin/clinics/${createdClinicId}/ai`, {}, adminCookie);
  assert.equal(aiDetailsInitial.response.status, 200);
  assert.equal(typeof aiDetailsInitial.body.balance, "number");

  const topupRes = await request(
    `/api/admin/clinics/${createdClinicId}/ai/credits/topup`,
    json("POST", { amount: 5000, comment: "Тестовое начисление пакета" }),
    adminCookie,
  );
  assert.equal(topupRes.response.status, 200);
  assert.equal(topupRes.body.balance, aiDetailsInitial.body.balance + 5000);
  assert.ok(topupRes.body.recentTransactions.some((t) => t.entry_type === "grant" && t.credits === 5000));

  const updateAiSettingsRes = await request(
    `/api/admin/clinics/${createdClinicId}/ai/settings`,
    json("PUT", {
      monthly_credit_limit: 25000,
      routing_mode: "auto",
      enabled: 1,
      retention_days: 60,
    }),
    adminCookie,
  );
  assert.equal(updateAiSettingsRes.response.status, 200);
  assert.equal(updateAiSettingsRes.body.settings.monthly_credit_limit, 25000);
  console.log("12. Проверка управления платформенными воркерами (Worker Engine)...");
  const workersRes = await request("/api/admin/workers", {}, adminCookie);
  assert.equal(workersRes.response.status, 200, JSON.stringify(workersRes.body));
  assert.ok(Array.isArray(workersRes.body.workers));
  assert.ok(workersRes.body.workers.length >= 6, "Must contain at least 6 specialized workers");

  const singleWorkerRun = await request("/api/admin/workers/session_cleanup/run", json("POST", {}), adminCookie);
  assert.equal(singleWorkerRun.response.status, 200, JSON.stringify(singleWorkerRun.body));
  assert.equal(singleWorkerRun.body.success, true);
  assert.equal(singleWorkerRun.body.workerId, "session_cleanup");

  const runAllMaintenance = await request("/api/admin/workers/run-all", json("POST", {}), adminCookie);
  assert.equal(runAllMaintenance.response.status, 200, JSON.stringify(runAllMaintenance.body));
  assert.equal(runAllMaintenance.body.success, true);
  assert.ok(Array.isArray(runAllMaintenance.body.results));

  const historyRes = await request("/api/admin/workers/history?limit=10", {}, adminCookie);
  assert.equal(historyRes.response.status, 200, JSON.stringify(historyRes.body));
  assert.ok(Array.isArray(historyRes.body.history));
  console.log("13. Проверка Prometheus /metrics и Телеметрии (Observability)...");
  const metricsPromRes = await fetch(`${baseUrl}/metrics`);
  assert.equal(metricsPromRes.status, 200);
  const metricsText = await metricsPromRes.text();
  assert.ok(metricsText.includes("heew_http_requests_total"), "Must expose Prometheus metrics");
  assert.ok(metricsText.includes("heew_process_resident_memory_bytes"), "Must expose process memory");

  const telemetryMetrics = await request("/api/admin/telemetry/metrics", {}, adminCookie);
  assert.equal(telemetryMetrics.response.status, 200);
  assert.equal(typeof telemetryMetrics.body.latency.p95, "number");
  assert.equal(typeof telemetryMetrics.body.traffic.totalRequests, "number");
  assert.equal(typeof telemetryMetrics.body.memory.heapUsedMb, "number");

  const telemetryLogs = await request("/api/admin/telemetry/logs?limit=10", {}, adminCookie);
  assert.equal(telemetryLogs.response.status, 200);
  assert.ok(Array.isArray(telemetryLogs.body.items));
  assert.ok(telemetryLogs.body.items.length >= 1, "Must contain structured logs");

  const telemetryAlerts = await request("/api/admin/telemetry/alerts", {}, adminCookie);
  assert.equal(telemetryAlerts.response.status, 200);
  assert.ok(Array.isArray(telemetryAlerts.body.alerts));

  console.log("--- ВСЕ ПРОВЕРКИ SUPER ADMIN SMOKE УСПЕШНО ПРОЙДЕНЫ ---");
} finally {
  await stopServer();
  await rm(tempDir, { recursive: true, force: true });
}
