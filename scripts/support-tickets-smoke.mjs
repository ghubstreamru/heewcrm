import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { initializeTestDatabase } from "./test-fixture.mjs";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-support-tickets-"));
const databasePath = path.join(temp, "database.sqlite");
const port = 5612;
const origin = `http://127.0.0.1:${port}`;
await initializeTestDatabase({ projectRoot: root, databasePath });

const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const admin = await fixture.get("SELECT id, password_hash FROM accounts WHERE lower(email)='admin@heew.ru'");
assert.ok(admin, "Fresh fixture must contain the platform administrator");
const supportAccount = await fixture.run(
  "INSERT INTO accounts (name,email,username,password_hash,is_banned) VALUES (?,?,?,?,0)",
  ["Оператор поддержки", "support-l1@example.test", "support-l1", admin.password_hash],
);
await fixture.run(
  "INSERT INTO memberships (account_id,clinic_id,username,role,is_banned) VALUES (?,NULL,?,'tech_support_l1',0)",
  [supportAccount.lastID, "support-l1"],
);
for (const level of ["l2", "l3"]) {
  const account = await fixture.run(
    "INSERT INTO accounts (name,email,username,password_hash,is_banned) VALUES (?,?,?,?,0)",
    [`Оператор поддержки ${level.toUpperCase()}`, `support-${level}@example.test`, `support-${level}`, admin.password_hash],
  );
  await fixture.run(
    `INSERT INTO memberships (account_id,clinic_id,username,role,is_banned) VALUES (?,NULL,?,'tech_support_${level}',0)`,
    [account.lastID, `support-${level}`],
  );
}
await fixture.close();

const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test", DATABASE_PATH: databasePath },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

async function request(pathname, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${origin}${pathname}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function login(identifier, password, subdomain) {
  const result = await request("/api/auth/login", json("POST", { identifier, password, subdomain }));
  assert.equal(result.response.status, 200, JSON.stringify(result.body));
  return { cookie: (result.response.headers.get("set-cookie") || "").split(";")[0], body: result.body };
}

try {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try { if ((await fetch(`${origin}/api/settings`)).ok) break; } catch {}
    if (attempt === 299) throw new Error(`Support smoke server did not start: ${stderr}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  const anonymous = await request("/api/support/tickets");
  assert.equal(anonymous.response.status, 401);

  const owner = await login("demo@heew.ru", "owner123", "myclinic");
  const doctor = await login("anna@ibolit.ru", "doctor123", "myclinic");
  const support = await login("support-l1@example.test", "admin123");
  const supportL2 = await login("support-l2@example.test", "admin123");
  const supportL3 = await login("support-l3@example.test", "admin123");

  const invalid = await request("/api/support/tickets", json("POST", { category: "incident", impact: "bad", subject: "Ошибка", body: "Описание" }), owner.cookie);
  assert.equal(invalid.response.status, 400);

  const created = await request("/api/support/tickets", json("POST", {
    category: "incident",
    impact: "many_users",
    subject: "Не открывается расписание",
    body: "После входа сотрудники видят пустую страницу.",
    sourcePath: "/appointments",
    sourceVersion: "support-smoke",
    correlationId: "support-smoke-correlation",
  }), owner.cookie);
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  assert.match(created.body.public_code, /^SUP-\d{6}$/);
  assert.equal(created.body.priority, "high");
  const ticketId = created.body.id;

  const ownerList = await request("/api/support/tickets", {}, owner.cookie);
  assert.equal(ownerList.response.status, 200);
  assert.equal(ownerList.body.items.length, 1);
  const doctorList = await request("/api/support/tickets", {}, doctor.cookie);
  assert.equal(doctorList.response.status, 200);
  assert.equal(doctorList.body.items.length, 0, "Non-owner clinic user sees only own tickets");

  const queue = await request("/api/support/tickets?level=l1", {}, support.cookie);
  assert.equal(queue.response.status, 200);
  assert.equal(queue.body.items.length, 1);
  for (const operator of [supportL2, supportL3]) {
    const visibleQueue = await request("/api/support/tickets", {}, operator.cookie);
    assert.equal(visibleQueue.response.status, 200);
    assert.equal(visibleQueue.body.items.length, 1);
  }

  const forbiddenInternal = await request(`/api/support/tickets/${ticketId}/messages`, json("POST", { internal: true, body: "Скрытая заметка" }), owner.cookie);
  assert.equal(forbiddenInternal.response.status, 403);

  const invalidAssignee = await request(`/api/support/tickets/${ticketId}`, json("PATCH", { assignedAccountId: owner.body.user.account_id }), support.cookie);
  assert.equal(invalidAssignee.response.status, 400);

  const internal = await request(`/api/support/tickets/${ticketId}/messages`, json("POST", { internal: true, body: "Проверить последние trace-события." }), support.cookie);
  assert.equal(internal.response.status, 201);
  const ownerDetailsBeforeReply = await request(`/api/support/tickets/${ticketId}`, {}, owner.cookie);
  assert.equal(ownerDetailsBeforeReply.body.messages.length, 1, "Internal note is hidden from clinic users");

  const supportReply = await request(`/api/support/tickets/${ticketId}/messages`, json("POST", { body: "Проверяем проблему, вернёмся с результатом." }), support.cookie);
  assert.equal(supportReply.response.status, 201);
  assert.equal(supportReply.body.status, "in_progress");

  const waiting = await request(`/api/support/tickets/${ticketId}`, json("PATCH", {
    status: "waiting_customer", level: "l2", assignedAccountId: supportAccount.lastID,
  }), support.cookie);
  assert.equal(waiting.response.status, 200, JSON.stringify(waiting.body));
  assert.equal(waiting.body.support_level, "l2");

  const customerReply = await request(`/api/support/tickets/${ticketId}/messages`, json("POST", { body: "Проблема повторяется у трёх сотрудников." }), owner.cookie);
  assert.equal(customerReply.response.status, 201);
  assert.equal(customerReply.body.status, "in_progress");

  const closed = await request(`/api/support/tickets/${ticketId}`, json("PATCH", { status: "closed", level: "l2" }), support.cookie);
  assert.equal(closed.response.status, 200);
  const afterClose = await request(`/api/support/tickets/${ticketId}/messages`, json("POST", { body: "Поздний ответ" }), owner.cookie);
  assert.equal(afterClose.response.status, 409);
  const reopenClosed = await request(`/api/support/tickets/${ticketId}`, json("PATCH", { status: "in_progress" }), support.cookie);
  assert.equal(reopenClosed.response.status, 409);

  const otherRegistration = await request("/api/auth/register-owner", json("POST", {
    clinicName: "Ветклиника Север", subdomain: "north-support", name: "Владелец Север",
    phone: "+79990000001", email: "north-support@example.test", password: "StrongPass123!",
    city: "Москва", address: "Северная улица, 1", staffSize: "1-5",
  }));
  assert.equal(otherRegistration.response.status, 201, JSON.stringify(otherRegistration.body));
  const otherOwner = await login("north-support@example.test", otherRegistration.body.password, "north-support");
  const crossTenant = await request(`/api/support/tickets/${ticketId}`, {}, otherOwner.cookie);
  assert.equal(crossTenant.response.status, 404);

  const auditDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const audits = await auditDb.get("SELECT COUNT(*) AS count FROM audit_log WHERE entity_type='support_ticket' AND entity_id=?", [ticketId]);
  const events = await auditDb.get("SELECT COUNT(*) AS count FROM support_ticket_events WHERE ticket_id=?", [ticketId]);
  await auditDb.close();
  assert.ok(audits.count >= 5);
  assert.ok(events.count >= 2);
  console.log("Support tickets smoke passed: lifecycle, SLA, RBAC, tenant isolation, internal notes and Zero 500.");
} finally {
  server.kill();
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 3000))]);
  await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
