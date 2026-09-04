import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-portal-access-"));
const port = 5199;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
let stdout = "";
let exitCode = null;
server.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
server.on("exit", (code) => { exitCode = code; });

const request = async (url, options = {}, cookie = "") => {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${base}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
};

const json = (data, method = "POST") => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

const login = async (identifier, password) => {
  const result = await request("/api/auth/login", json({ identifier, password }));
  if (!result.response.ok) throw new Error(`Login failed for ${identifier}: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
};

const waitForServer = async () => {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try { if ((await fetch(`${base}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start (exit ${exitCode}). stdout: ${stdout}\nstderr: ${stderr}`);
};

try {
  await waitForServer();
  const ownerCookie = await login("owner@ibolit.ru", "owner123");

  const db = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  const clinic = await db.get("SELECT id FROM clinics LIMIT 1");
  const clinicId = clinic.id;

  // 1. Создаем тестового клиента через БД
  const newClient = await db.run(
    "INSERT INTO clients (clinic_id, full_name, email, phone, status) VALUES (?, ?, ?, ?, 'active')",
    [clinicId, "Иван Тестовый", "ivan-test@heew.test", "+79991112233"],
  );
  const clientId = newClient.lastID;
  await db.run(
    "INSERT INTO pets (clinic_id, client_id, alias, type, breed, sex, status) VALUES (?, ?, 'Рекс', 'dog', 'Овчарка', 'male', 'active')",
    [clinicId, clientId],
  );
  await db.close();

  // 2. Проверяем начальный статус: не активирован
  const statusRes = await request(`/api/clients/${clientId}/portal-access`, {}, ownerCookie);
  if (!statusRes.response.ok || statusRes.body.status !== "not_activated") {
    throw new Error(`Initial status check failed: ${JSON.stringify(statusRes.body)}`);
  }

  // 3. Выдаем доступ через credentials
  const credsRes = await request(
    `/api/clients/${clientId}/portal-access/credentials`,
    json({ identifierType: "email", password: "portalpass123" }),
    ownerCookie,
  );
  if (!credsRes.response.ok || credsRes.body.identifier !== "ivan-test@heew.test") {
    throw new Error(`Credentials issue failed: ${JSON.stringify(credsRes.body)}`);
  }

  // 4. Проверяем статус: активен
  const activeStatusRes = await request(`/api/clients/${clientId}/portal-access`, {}, ownerCookie);
  if (!activeStatusRes.response.ok || activeStatusRes.body.status !== "active") {
    throw new Error(`Status should be active: ${JSON.stringify(activeStatusRes.body)}`);
  }

  // 5. Входим в портал под новым клиентом
  const clientCookie = await login("ivan-test@heew.test", "portalpass123");
  const bootstrapRes = await request("/api/portal/bootstrap", {}, clientCookie);
  if (!bootstrapRes.response.ok || bootstrapRes.body.pets.length !== 1 || bootstrapRes.body.pets[0].alias !== "Рекс") {
    throw new Error(`Client bootstrap failed: ${JSON.stringify(bootstrapRes.body)}`);
  }

  // 6. Блокируем доступ клиенту
  const suspendRes = await request(
    `/api/clients/${clientId}/portal-access/toggle-suspend`,
    json({ suspend: true, reason: "Нарушение правил клиники" }),
    ownerCookie,
  );
  if (!suspendRes.response.ok || suspendRes.body.status !== "suspended") {
    throw new Error(`Suspend failed: ${JSON.stringify(suspendRes.body)}`);
  }

  // 7. Проверяем, что существующая сессия удалена (возвращает 401)
  const revokedSessionRes = await request("/api/portal/bootstrap", {}, clientCookie);
  if (revokedSessionRes.response.status !== 401) {
    throw new Error(`Revoked session should get 401, got ${revokedSessionRes.response.status}`);
  }

  // Если клиент снова логинится, вход успешен, но доступ к кабинету запрещен с 403 portal_access_suspended
  const newBlockedCookie = await login("ivan-test@heew.test", "portalpass123");
  const blockedRes = await request("/api/portal/bootstrap", {}, newBlockedCookie);
  if (blockedRes.response.status !== 403 || blockedRes.body.code !== "portal_access_suspended") {
    throw new Error(`Blocked client should get 403 portal_access_suspended, got ${blockedRes.response.status}: ${JSON.stringify(blockedRes.body)}`);
  }

  // 8. Разблокируем клиента
  const unsuspendRes = await request(
    `/api/clients/${clientId}/portal-access/toggle-suspend`,
    json({ suspend: false }),
    ownerCookie,
  );
  if (!unsuspendRes.response.ok || unsuspendRes.body.status !== "active") {
    throw new Error(`Unsuspend failed: ${JSON.stringify(unsuspendRes.body)}`);
  }

  // 9. Клиент снова входит
  const clientCookie2 = await login("ivan-test@heew.test", "portalpass123");
  const unblockedRes = await request("/api/portal/bootstrap", {}, clientCookie2);
  if (!unblockedRes.response.ok) {
    throw new Error("Client should be able to access portal after unsuspend");
  }

  // 10. Тестируем ссылку-приглашение (Invite Link)
  const db2 = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  const linkClient = await db2.run(
    "INSERT INTO clients (clinic_id, full_name, email, phone, status) VALUES (?, ?, ?, ?, 'active')",
    [clinicId, "Ольга Ссылочная", "olga-link@heew.test", "+79994445566"],
  );
  const linkClientId = linkClient.lastID;
  await db2.close();

  const linkRes = await request(
    `/api/clients/${linkClientId}/portal-access/invite-link`,
    json({ identifierType: "email" }),
    ownerCookie,
  );
  if (!linkRes.response.ok || !linkRes.body.token || !linkRes.body.inviteUrl) {
    throw new Error(`Invite link issue failed: ${JSON.stringify(linkRes.body)}`);
  }
  const rawToken = linkRes.body.token;

  // 11. Публичная проверка токена ссылки
  const verifyRes = await request(`/api/portal/activate/verify?token=${rawToken}`);
  if (!verifyRes.response.ok || verifyRes.body.client.fullName !== "Ольга Ссылочная") {
    throw new Error(`Token verify failed: ${JSON.stringify(verifyRes.body)}`);
  }

  // 12. Завершение самостоятельной активации
  const completeRes = await request(
    "/api/portal/activate/complete",
    json({ token: rawToken, password: "olgapassword789" }),
  );
  if (!completeRes.response.ok || !completeRes.body.ok) {
    throw new Error(`Activation complete failed: ${JSON.stringify(completeRes.body)}`);
  }
  const olgaSessionCookie = (completeRes.response.headers.get("set-cookie") || "").split(";")[0];

  // 13. Проверяем авто-вход Ольги по полученной сессии
  const olgaBootstrap = await request("/api/portal/bootstrap", {}, olgaSessionCookie);
  if (!olgaBootstrap.response.ok) {
    throw new Error(`Olga bootstrap failed: ${JSON.stringify(olgaBootstrap.body)}`);
  }

  // 14. Повторное использование токена должно возвращать 410 Gone
  const reuseRes = await request(`/api/portal/activate/verify?token=${rawToken}`);
  if (reuseRes.response.status !== 410) {
    throw new Error(`Re-verifying used token should return 410, got ${reuseRes.response.status}`);
  }

  // 15. Проверяем роуты настроек SMTP
  const getSmtpRes = await request("/api/clinic/smtp", {}, ownerCookie);
  if (!getSmtpRes.response.ok || getSmtpRes.body.configured !== false) {
    throw new Error(`Initial SMTP check failed: ${JSON.stringify(getSmtpRes.body)}`);
  }

  const saveSmtpRes = await request(
    "/api/clinic/smtp",
    json({
      host: "smtp.yandex.ru",
      port: 465,
      secure: true,
      username: "info@ibolit.ru",
      password: "secretSmtpPassword123",
      fromName: "Ветклиника Айболит",
      fromEmail: "info@ibolit.ru",
      isActive: true,
    }, "PUT"),
    ownerCookie,
  );
  if (!saveSmtpRes.response.ok || saveSmtpRes.body.configured !== true || saveSmtpRes.body.hasPassword !== true) {
    throw new Error(`SMTP save failed: ${JSON.stringify(saveSmtpRes.body)}`);
  }

  console.log("Portal Access & Onboarding smoke passed: 15/15 checks successful.");
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(temp, { recursive: true, force: true });
}
