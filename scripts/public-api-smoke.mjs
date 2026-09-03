import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { createCustomObjectService } from "../src-server/metadata/custom-objects.js";
import { createPublicApiService } from "../src-server/public-api/public-api.js";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-public-api-smoke-"));
const port = 5332;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test", HEEW_DEMO_MODE: "1", IMPORT_STAGING_DIR: path.join(tempDir, "imports") },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
server.stdout.on("data", (chunk) => { stderr += chunk.toString(); });

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function login(identifier, password) {
  const result = await request("/api/auth/login", json("POST", { identifier, password }));
  assert.equal(result.response.status, 200, JSON.stringify(result.body));
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}
async function waitForServer() {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}
async function publicRequest(token, url, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return request(`/api/v1${url}`, { ...options, headers });
}

try {
  await waitForServer();
  const ownerCookie = await login("owner@ibolit.ru", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");

  const deniedAdmin = await request("/api/public-api/admin", {}, doctorCookie);
  assert.equal(deniedAdmin.response.status, 403);

  const object = await request("/api/custom-objects", json("POST", {
    singularLabel: "API случай", pluralLabel: "API случаи", code: "api_case", icon: "file-text", reason: "Public API smoke",
    fields: [
      { code: "external_id", label: "Внешний ID", dataType: "text", isRequired: true, isUnique: true },
      { code: "title", label: "Название", dataType: "text", isRequired: true },
      { code: "secret_note", label: "Секретная заметка", dataType: "long_text", isSensitive: true },
    ],
  }), ownerCookie);
  assert.equal(object.response.status, 201, JSON.stringify(object.body));

  const admin = await request("/api/public-api/admin", {}, ownerCookie);
  const ownerRole = admin.body.roles.find((role) => role.code === "owner");
  assert.ok(ownerRole);
  const accountResult = await request("/api/public-api/service-accounts", json("POST", { name: "Public API smoke", roleId: ownerRole.id }), ownerCookie);
  assert.equal(accountResult.response.status, 201, JSON.stringify(accountResult.body));
  const accountId = accountResult.body.account.id;
  const tokenResult = await request(`/api/public-api/service-accounts/${accountId}/tokens`, json("POST", {
    name: "Main", scopes: ["schema:read", "objects:read", "objects:write"], rateLimitPerMinute: 100, dailyQuota: 100,
  }), ownerCookie);
  assert.equal(tokenResult.response.status, 201, JSON.stringify(tokenResult.body));
  const token = tokenResult.body.token.token;
  assert.match(token, /^heew_live_/);
  assert.match(token, /^heew_live_([a-f0-9]{18})_[a-zA-Z0-9_-]{24,}$/);
  const tokenParts = token.split("_");
  const debugDb = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  const storedToken = await debugDb.get(`SELECT t.token_hash AS tokenHash,t.revoked_at AS revokedAt,sa.status AS accountStatus
    FROM api_tokens t JOIN service_accounts sa ON sa.id=t.service_account_id WHERE t.token_prefix=?`, [tokenParts[2]]);
  assert.ok(storedToken);
  assert.equal(storedToken.revokedAt, null);
  assert.equal(storedToken.accountStatus, "active");
  assert.equal(storedToken.tokenHash, crypto.createHash("sha256").update(token).digest("hex"));
  await debugDb.close();

  const openapi = await request("/api/v1/openapi.json");
  assert.equal(openapi.response.status, 200);
  assert.equal(openapi.body.openapi, "3.1.0");
  const schema = await publicRequest(token, "/schema");
  assert.equal(schema.response.status, 200, `${JSON.stringify(schema.body)}\n${stderr}`);
  assert.ok(schema.body.data.some((item) => item.object.code === "api_case"));
  assert.ok(schema.response.headers.get("x-request-id"));

  const createPayload = { values: { external_id: "API-001", title: "Создано API", secret_note: "permission-aware" } };
  const created = await publicRequest(token, "/objects/api_case/records", { ...json("POST", createPayload), headers: { "Content-Type": "application/json", "Idempotency-Key": "create-api-001" } });
  assert.equal(created.response.status, 201, `${JSON.stringify(created.body)}\n${stderr}`);
  const recordId = created.body.data.id;
  const replay = await publicRequest(token, "/objects/api_case/records", { ...json("POST", createPayload), headers: { "Content-Type": "application/json", "Idempotency-Key": "create-api-001" } });
  assert.equal(replay.response.status, 201);
  assert.equal(replay.body.data.id, recordId);
  const conflict = await publicRequest(token, "/objects/api_case/records", { ...json("POST", { values: { external_id: "API-OTHER", title: "Other" } }), headers: { "Content-Type": "application/json", "Idempotency-Key": "create-api-001" } });
  assert.equal(conflict.response.status, 409);
  assert.equal(conflict.body.error.code, "idempotency_conflict");

  const filtered = await publicRequest(token, "/objects/api_case/records?filter%5Bexternal_id%5D=API-001&sort=-title&limit=10&offset=0");
  assert.equal(filtered.response.status, 200);
  assert.equal(filtered.body.data.length, 1);
  assert.equal(filtered.body.pagination.total, 1);
  const updated = await publicRequest(token, `/objects/api_case/records/${recordId}`, { ...json("PATCH", { values: { title: "Обновлено API" } }), headers: { "Content-Type": "application/json", "Idempotency-Key": "update-api-001" } });
  assert.equal(updated.response.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.data.values.title, "Обновлено API");

  const missingKey = await publicRequest(token, `/objects/api_case/records/${recordId}`, json("PATCH", { values: { title: "No key" } }));
  assert.equal(missingKey.response.status, 400);
  assert.equal(missingKey.body.error.code, "idempotency_key_required");

  const readOnlyTokenResult = await request(`/api/public-api/service-accounts/${accountId}/tokens`, json("POST", { name: "Read only", scopes: ["objects:read"], rateLimitPerMinute: 100, dailyQuota: 100 }), ownerCookie);
  const readOnlyToken = readOnlyTokenResult.body.token.token;
  const deniedWrite = await publicRequest(readOnlyToken, "/objects/api_case/records", { ...json("POST", createPayload), headers: { "Content-Type": "application/json", "Idempotency-Key": "denied-write-01" } });
  assert.equal(deniedWrite.response.status, 403);
  assert.equal(deniedWrite.body.error.code, "insufficient_scope");

  const db = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  const membership = await db.get("SELECT id,account_id,clinic_id FROM memberships WHERE role='clinic_owner' LIMIT 1");
  const customObjectService = createCustomObjectService(db);
  const captures = [];
  const webhookService = createPublicApiService(db, {
    customObjectService,
    lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }],
    fetchImpl: async (url, options) => {
      captures.push({ url, options });
      return { ok: !url.includes("fail"), status: url.includes("fail") ? 503 : 204 };
    },
  });
  const webhookActor = { accountId: membership.account_id, membershipId: membership.id };
  const okWebhook = await webhookService.createWebhook(membership.clinic_id, webhookActor, { serviceAccountId: accountId, name: "Signed ok", url: "https://example.com/ok", events: ["record.updated"] });
  await webhookService.createWebhook(membership.clinic_id, webhookActor, { serviceAccountId: accountId, name: "Retry fail", url: "https://example.com/fail", events: ["record.updated"] });
  await webhookService.enqueueRecordEvent({ clinicId: membership.clinic_id, objectCode: "api_case", recordId, eventType: "record.updated" });
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const rows = await db.all("SELECT status FROM webhook_deliveries WHERE event_type='record.updated'");
    if (rows.some((row) => row.status === "delivered") && rows.some((row) => row.status === "failed")) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const deliveries = await db.all("SELECT status,attempts,next_attempt_at,last_error FROM webhook_deliveries WHERE event_type='record.updated'");
  assert.ok(deliveries.some((item) => item.status === "delivered" && item.attempts === 1));
  assert.ok(deliveries.some((item) => item.status === "failed" && item.attempts === 1 && item.last_error.includes("503")));
  const signed = captures.find((item) => item.url.includes("/ok"));
  assert.ok(signed);
  const timestamp = signed.options.headers["Heew-Timestamp"];
  const expectedSignature = crypto.createHmac("sha256", okWebhook.secret).update(`${timestamp}.${signed.options.body}`).digest("hex");
  assert.equal(signed.options.headers["Heew-Signature"], `v1=${expectedSignature}`);
  assert.equal(JSON.parse(signed.options.body).data.record.id, recordId);
  await db.close();

  const adminAfterWebhook = await request("/api/public-api/admin", {}, ownerCookie);
  assert.ok(adminAfterWebhook.body.deliveries.some((item) => item.status === "delivered"));
  assert.ok(adminAfterWebhook.body.deliveries.some((item) => item.status === "failed"));
  const deactivateWebhook = await request(`/api/public-api/webhooks/${okWebhook.id}/deactivate`, json("POST", {}), ownerCookie);
  assert.equal(deactivateWebhook.response.status, 200);

  const rateTokenResult = await request(`/api/public-api/service-accounts/${accountId}/tokens`, json("POST", { name: "Rate", scopes: ["schema:read"], rateLimitPerMinute: 1, dailyQuota: 100 }), ownerCookie);
  const rateToken = rateTokenResult.body.token.token;
  assert.equal((await publicRequest(rateToken, "/schema")).response.status, 200);
  const rateLimited = await publicRequest(rateToken, "/schema");
  assert.equal(rateLimited.response.status, 429);
  assert.equal(rateLimited.body.error.code, "rate_limit_exceeded");

  const quotaTokenResult = await request(`/api/public-api/service-accounts/${accountId}/tokens`, json("POST", { name: "Quota", scopes: ["schema:read"], rateLimitPerMinute: 100, dailyQuota: 1 }), ownerCookie);
  const quotaToken = quotaTokenResult.body.token.token;
  assert.equal((await publicRequest(quotaToken, "/schema")).response.status, 200);
  const quotaLimited = await publicRequest(quotaToken, "/schema");
  assert.equal(quotaLimited.response.status, 429);
  assert.equal(quotaLimited.body.error.code, "daily_quota_exceeded");

  const revoked = await request(`/api/public-api/tokens/${tokenResult.body.token.id}/revoke`, json("POST", {}), ownerCookie);
  assert.equal(revoked.response.status, 200);
  const afterRevoke = await publicRequest(token, "/schema");
  assert.equal(afterRevoke.response.status, 401);

  // 1. Duplicate active account without reuseExisting -> must return 409 Conflict, NEVER 500!
  const dupAccount = await request("/api/public-api/service-accounts", json("POST", { name: "Public API smoke", roleId: ownerRole.id }), ownerCookie);
  assert.equal(dupAccount.response.status, 409, `Expected 409, got ${dupAccount.response.status}: ${JSON.stringify(dupAccount.body)}`);
  assert.equal(dupAccount.body.error, "Интеграционный профиль «Public API smoke» уже существует");

  // 2. Revoke service account -> must revoke account and its active tokens
  const revokeAccountRes = await request(`/api/public-api/service-accounts/${accountId}/revoke`, json("POST", {}), ownerCookie);
  assert.equal(revokeAccountRes.response.status, 200);

  // 3. Attempting to issue token on revoked account -> must return 400 Bad Request, NEVER 500!
  const tokenOnRevoked = await request(`/api/public-api/service-accounts/${accountId}/tokens`, json("POST", { name: "Blocked", scopes: ["schema:read"] }), ownerCookie);
  assert.equal(tokenOnRevoked.response.status, 400);
  assert.equal(tokenOnRevoked.body.code, "service_account_revoked");

  // 4. Re-adding revoked account (like preset button or reuseExisting) -> must restore to active!
  const restoredAccount = await request("/api/public-api/service-accounts", json("POST", { name: "Public API smoke", roleId: ownerRole.id, reuseExisting: true }), ownerCookie);
  assert.equal(restoredAccount.response.status, 201);
  assert.equal(restoredAccount.body.account.status, "active");
  assert.equal(restoredAccount.body.account.id, accountId);

  // 5. Issuing token on restored account -> must succeed (201)!
  const restoredToken = await request(`/api/public-api/service-accounts/${accountId}/tokens`, json("POST", { name: "Восстановленный токен", scopes: ["schema:read"] }), ownerCookie);
  assert.equal(restoredToken.response.status, 201);
  assert.ok(restoredToken.body.token.token.startsWith("heew_live_"));

  const auditDb = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  const secretLeak = await auditDb.get("SELECT COUNT(*) AS count FROM audit_log WHERE payload LIKE '%heew_live_%' OR payload LIKE '%whsec_%'");
  assert.equal(secretLeak.count, 0);
  await auditDb.close();

  console.log("Public API smoke passed: scoped tokens, ACL, OpenAPI, filters, idempotency, quotas, revoke, account restore and signed webhook delivery/retry.");
} finally {
  server.kill("SIGTERM");
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }).catch((error) => {
    if (error.code !== "EBUSY") throw error;
  });
}
