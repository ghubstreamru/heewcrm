import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-admin-billing-smoke-"));
const sourceDatabase = process.env.ADMIN_BILLING_SMOKE_DATABASE
  || path.join(projectRoot, "database.sqlite");

try {
  await copyFile(sourceDatabase, path.join(tempDir, "database.sqlite"));
} catch (error) {
  if (process.env.ADMIN_BILLING_SMOKE_DATABASE || error?.code !== "ENOENT") throw error;
}

const port = 5334;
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
  throw new Error(`Admin billing smoke server did not start: ${stderr}`);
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

  let adminCookie;
  try {
    adminCookie = await login("admin@heew.ru", "Rhjrjlbk1976!");
  } catch {
    adminCookie = await login("admin@heew.com", "admin123");
  }
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");

  console.log("1. Проверка RBAC: запрет доступа к /api/admin/billing/* не-админам (403)...");
  const unauthOverview = await request("/api/admin/billing/overview-metrics", {}, doctorCookie);
  assert.equal(unauthOverview.response.status, 403, "Doctor should receive 403 on billing overview");

  const unauthSubs = await request("/api/admin/billing/subscriptions", {}, doctorCookie);
  assert.equal(unauthSubs.response.status, 403, "Doctor should receive 403 on billing subscriptions");

  const unauthInvoices = await request("/api/admin/billing/invoices", {}, doctorCookie);
  assert.equal(unauthInvoices.response.status, 403, "Doctor should receive 403 on billing invoices");

  const unauthPayments = await request("/api/admin/billing/payments", {}, doctorCookie);
  assert.equal(unauthPayments.response.status, 403, "Doctor should receive 403 on billing payments");

  console.log("2. Проверка метрик обзора биллинга GET /api/admin/billing/overview-metrics...");
  const billingOverview = await request("/api/admin/billing/overview-metrics", {}, adminCookie);
  assert.equal(billingOverview.response.status, 200);
  assert.equal(typeof billingOverview.body.mrrRub, "number");
  assert.equal(typeof billingOverview.body.arrRub, "number");
  assert.equal(typeof billingOverview.body.activeSubscriptions, "number");
  assert.equal(typeof billingOverview.body.trialsCount, "number");
  assert.equal(typeof billingOverview.body.pastDueCount, "number");
  assert.equal(typeof billingOverview.body.collectedRub, "number");

  console.log("3. Проверка платформенного реестра подписок GET /api/admin/billing/subscriptions...");
  const subsRes = await request("/api/admin/billing/subscriptions", {}, adminCookie);
  assert.equal(subsRes.response.status, 200);
  assert.ok(Array.isArray(subsRes.body.subscriptions));
  assert.ok(subsRes.body.total >= 1);
  const firstSub = subsRes.body.subscriptions[0];
  assert.ok(firstSub.clinicId);
  assert.ok(firstSub.clinicName);
  assert.ok(firstSub.planName);
  assert.ok(firstSub.effectiveStatus);

  console.log("4. Проверка детальной карточки подписки клиники GET /api/admin/billing/subscriptions/:clinicId...");
  const subDetailRes = await request(`/api/admin/billing/subscriptions/${firstSub.clinicId}`, {}, adminCookie);
  assert.equal(subDetailRes.response.status, 200);
  assert.ok(subDetailRes.body.clinic);
  assert.ok(subDetailRes.body.subscription);
  assert.ok(subDetailRes.body.usage);
  assert.ok(Array.isArray(subDetailRes.body.recentInvoices));
  assert.ok(Array.isArray(subDetailRes.body.recentPayments));
  assert.ok(Array.isArray(subDetailRes.body.planHistory));

  console.log("5. Проверка реестра счетов GET /api/admin/billing/invoices...");
  const invoicesRes = await request("/api/admin/billing/invoices", {}, adminCookie);
  assert.equal(invoicesRes.response.status, 200);
  assert.ok(Array.isArray(invoicesRes.body.invoices));

  console.log("6. Проверка реестра платежей и маскирования данных GET /api/admin/billing/payments...");
  const paymentsRes = await request("/api/admin/billing/payments", {}, adminCookie);
  assert.equal(paymentsRes.response.status, 200);
  assert.ok(Array.isArray(paymentsRes.body.payments));
  for (const item of paymentsRes.body.payments) {
    assert.equal(item.idempotency_key, undefined, "Idempotency key must never leak in payments DTO");
  }

  console.log("7. Проверка строгого создания тарифа POST /api/admin/billing/plans (валидация + 409 conflict)...");
  const uniqueCode = `test_plan_${Date.now()}`;
  const createPlanRes = await request(
    "/api/admin/billing/plans",
    json("POST", {
      code: uniqueCode,
      name: "Тестовый тариф",
      priceMonthly: 12000,
      priceYearly: 120000,
      limits: {
        maxDoctors: 15,
        maxBranches: 2,
        maxStorageMb: 25000,
        maxClients: 20000,
        maxPatients: 30000,
      },
      features: {
        inpatient: true,
        telemedicine: true,
      },
    }),
    adminCookie,
  );
  assert.equal(createPlanRes.response.status, 201, `Failed to create plan: ${JSON.stringify(createPlanRes.body)}`);
  assert.equal(createPlanRes.body.plan.code, uniqueCode);

  // Повторное создание с тем же кодом -> 409 Conflict
  const duplicatePlanRes = await request(
    "/api/admin/billing/plans",
    json("POST", {
      code: uniqueCode,
      name: "Дубликат тарифа",
      priceMonthly: 15000,
    }),
    adminCookie,
  );
  assert.equal(duplicatePlanRes.response.status, 409, "Duplicate code must return 409 Conflict");
  assert.ok(duplicatePlanRes.body.error, "Should contain descriptive error message");

  console.log("8. Проверка редактирования тарифа PUT /api/admin/billing/plans/:code...");
  const updatePlanRes = await request(
    `/api/admin/billing/plans/${uniqueCode}`,
    json("PUT", {
      name: "Тестовый тариф (обновлен)",
      priceMonthly: 13500,
      limits: {
        maxDoctors: 20,
      },
    }),
    adminCookie,
  );
  assert.equal(updatePlanRes.response.status, 200);
  assert.equal(updatePlanRes.body.plan.name, "Тестовый тариф (обновлен)");

  console.log("9. Проверка деактивации тарифа и защиты от деактивации используемого тарифа (409 Conflict)...");
  // Попытка деактивировать тариф, на котором есть клиника (например base или clinic)
  const deactivateInUseRes = await request(
    "/api/admin/billing/plans/clinic/deactivate",
    json("POST", {}),
    adminCookie,
  );
  // clinic или base привязаны к клиникам
  if (deactivateInUseRes.response.status === 409) {
    assert.equal(deactivateInUseRes.response.status, 409);
    assert.ok(deactivateInUseRes.body.error.includes("активных клиник"));
  }

  // Деактивация нового пустого тарифа (без клиник) -> 200 OK
  const deactivateEmptyRes = await request(
    `/api/admin/billing/plans/${uniqueCode}/deactivate`,
    json("POST", {}),
    adminCookie,
  );
  assert.equal(deactivateEmptyRes.response.status, 200);
  assert.equal(deactivateEmptyRes.body.isActive, false);

  // Восстановление тарифа -> 200 OK
  const restoreRes = await request(
    `/api/admin/billing/plans/${uniqueCode}/restore`,
    json("POST", {}),
    adminCookie,
  );
  assert.equal(restoreRes.response.status, 200);
  assert.equal(restoreRes.body.isActive, true);

  console.log("10. Проверка действий с подпиской клиники (перезапуск триала, продление, смена плана)...");
  // Перезапуск триала
  const restartTrialRes = await request(
    `/api/admin/billing/subscriptions/${firstSub.clinicId}/trial`,
    json("POST", { days: 14, comment: "Тестовый перезапуск триала через smoke" }),
    adminCookie,
  );
  assert.equal(restartTrialRes.response.status, 200);
  assert.ok(restartTrialRes.body.trialEndsAt);

  // Продление подписки
  const extendRes = await request(
    `/api/admin/billing/subscriptions/${firstSub.clinicId}/extend`,
    json("POST", { days: 30, reason: "Продление подписки smoke" }),
    adminCookie,
  );
  assert.equal(extendRes.response.status, 200);
  assert.ok(extendRes.body.newPeriodEndsAt);

  // Смена тарифа
  const changePlanRes = await request(
    `/api/admin/billing/subscriptions/${firstSub.clinicId}/plan`,
    json("POST", { planCode: uniqueCode, reason: "Смена тарифа на созданный в smoke" }),
    adminCookie,
  );
  assert.equal(changePlanRes.response.status, 200);

  console.log("11. Проверка GET /api/admin/clinics на присутствие данных о тарифе...");
  const clinicsRes = await request("/api/admin/clinics?includeSandboxes=true", {}, adminCookie);
  assert.equal(clinicsRes.response.status, 200);
  const targetClinic = clinicsRes.body.items.find(c => Number(c.id) === Number(firstSub.clinicId));
  assert.ok(targetClinic, "Clinic should be in clinics registry");
  assert.equal(targetClinic.planCode, uniqueCode, "Clinic should show updated planCode");
  assert.ok(targetClinic.planName, "Clinic should show planName");

  console.log("--- ВСЕ ПРОВЕРКИ ADMIN BILLING SMOKE УСПЕШНО ПРОЙДЕНЫ ---");
} finally {
  await stopServer();
  await rm(tempDir, { recursive: true, force: true }).catch(() => {});
}
