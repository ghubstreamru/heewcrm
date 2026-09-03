import crypto from "node:crypto";
import dns from "node:dns/promises";

const TOKEN_SCOPES = Object.freeze(["schema:read", "objects:read", "objects:write"]);
const WEBHOOK_EVENTS = Object.freeze(["record.created", "record.updated", "record.deactivated", "record.restored"]);
const TOKEN_PREFIX = "heew_live";

function apiError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const parseJson = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };
const safeEqual = (left, right) => {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

function requireUuid(value, name = "id") {
  const id = String(value || "").trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)) throw apiError(400, "invalid_identifier", `${name} must be a UUID`);
  return id;
}

function normalizeScopes(value) {
  const scopes = [...new Set(Array.isArray(value) ? value.map(String) : [])];
  if (!scopes.length || scopes.some((scope) => !TOKEN_SCOPES.includes(scope))) throw apiError(400, "invalid_scopes", "Выберите допустимые scopes");
  return scopes;
}

function normalizeEvents(value) {
  const events = [...new Set(Array.isArray(value) ? value.map(String) : [])];
  if (!events.length || events.some((event) => !WEBHOOK_EVENTS.includes(event))) throw apiError(400, "invalid_events", "Выберите допустимые webhook events");
  return events;
}

function encryptionKey() {
  const configured = process.env.HEEW_WEBHOOK_ENCRYPTION_KEY;
  if (!configured && process.env.NODE_ENV === "production") throw apiError(503, "webhook_vault_unavailable", "Webhook vault не настроен");
  return crypto.createHash("sha256").update(configured || "heew-development-webhook-key").digest();
}

function encryptSecret(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return [iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

function decryptSecret(value) {
  const [iv, tag, encrypted] = String(value || "").split(".");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}

function isPrivateAddress(address) {
  const value = String(address || "").toLowerCase();
  if (value === "::1" || value === "0.0.0.0" || value.startsWith("fe80:") || value.startsWith("fc") || value.startsWith("fd")) return true;
  const parts = value.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 || (parts[0] === 169 && parts[1] === 254)
    || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168);
}

async function validateWebhookUrl(value, lookupImpl = dns.lookup) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw apiError(400, "invalid_webhook_url", "Укажите корректный HTTPS URL"); }
  if (url.protocol !== "https:" || url.username || url.password || url.port) throw apiError(400, "invalid_webhook_url", "Webhook URL должен использовать HTTPS без credentials и нестандартного порта");
  const addresses = await lookupImpl(url.hostname, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some((item) => isPrivateAddress(item.address))) throw apiError(400, "unsafe_webhook_url", "Webhook URL не должен указывать на private network");
  return url.toString();
}

export async function initializePublicApi(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS service_accounts (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      role_id INTEGER NOT NULL REFERENCES clinic_roles(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      revoked_at DATETIME,
      UNIQUE(clinic_id, name)
    );
    CREATE INDEX IF NOT EXISTS idx_service_accounts_tenant ON service_accounts(clinic_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS api_tokens (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      service_account_id TEXT NOT NULL REFERENCES service_accounts(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      token_prefix TEXT NOT NULL UNIQUE,
      token_hash TEXT NOT NULL,
      scopes_json TEXT NOT NULL CHECK(json_valid(scopes_json)),
      rate_limit_per_minute INTEGER NOT NULL DEFAULT 120 CHECK(rate_limit_per_minute BETWEEN 1 AND 600),
      daily_quota INTEGER NOT NULL DEFAULT 10000 CHECK(daily_quota BETWEEN 1 AND 1000000),
      expires_at DATETIME,
      last_used_at DATETIME,
      revoked_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_api_tokens_account ON api_tokens(clinic_id, service_account_id, revoked_at);

    CREATE TABLE IF NOT EXISTS api_usage_daily (
      token_id TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
      usage_date DATE NOT NULL,
      request_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(token_id, usage_date)
    );

    CREATE TABLE IF NOT EXISTS api_idempotency (
      token_id TEXT NOT NULL REFERENCES api_tokens(id) ON DELETE CASCADE,
      idempotency_key TEXT NOT NULL,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      request_hash TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('processing','completed')),
      response_status INTEGER,
      response_json TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(token_id, idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_api_idempotency_created ON api_idempotency(created_at);

    CREATE TABLE IF NOT EXISTS webhook_subscriptions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      service_account_id TEXT NOT NULL REFERENCES service_accounts(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      events_json TEXT NOT NULL CHECK(json_valid(events_json)),
      secret_encrypted TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deactivated_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS idx_webhook_subscriptions_tenant ON webhook_subscriptions(clinic_id, status);

    CREATE TABLE IF NOT EXISTS webhook_deliveries (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      subscription_id TEXT NOT NULL REFERENCES webhook_subscriptions(id) ON DELETE RESTRICT,
      event_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      object_code TEXT NOT NULL,
      record_id TEXT NOT NULL,
      payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
      status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','processing','delivered','failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      response_status INTEGER,
      last_error TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      delivered_at DATETIME,
      UNIQUE(subscription_id, event_id)
    );
    CREATE INDEX IF NOT EXISTS idx_webhook_delivery_queue ON webhook_deliveries(status, next_attempt_at);
    CREATE INDEX IF NOT EXISTS idx_webhook_delivery_tenant ON webhook_deliveries(clinic_id, created_at DESC);
  `);
  await db.run("UPDATE webhook_deliveries SET status='queued' WHERE status='processing'");
  await db.run("DELETE FROM api_idempotency WHERE created_at < datetime('now','-24 hours')");
}

export function createPublicApiService(db, { customObjectService, fetchImpl = fetch, lookupImpl = dns.lookup } = {}) {
  const minuteUsage = new Map();
  let workerRunning = false;
  let workerScheduled = false;

  async function rolePermissions(roleId) {
    return (await db.all("SELECT permission FROM role_permissions WHERE role_id=?", [roleId])).map((row) => row.permission);
  }

  async function serviceActor(account) {
    const role = account.role_code ? { code: account.role_code } : await db.get("SELECT code FROM clinic_roles WHERE id=? AND clinic_id=?", [account.role_id, account.clinic_id]);
    return {
      role: "service_account",
      roleCode: role?.code || null,
      roleId: account.role_id,
      membershipId: null,
      accountId: null,
      branchId: null,
      permissions: await rolePermissions(account.role_id),
      serviceAccountId: account.id,
    };
  }

  function auditContext(account, reason) {
    return {
      clinicId: account.clinic_id,
      accountId: account.created_by_account_id,
      membershipId: account.created_by_membership_id,
      reason: `${reason}; serviceAccount=${account.id}`.slice(0, 500),
    };
  }

  async function authenticate(req) {
    const authorization = String(req.get("authorization") || "");
    if (!authorization.startsWith("Bearer ")) throw apiError(401, "missing_token", "Bearer token обязателен");
    const raw = authorization.slice(7).trim();
    const match = raw.match(/^heew_live_([a-f0-9]{18})_[a-zA-Z0-9_-]{24,}$/);
    if (!match) throw apiError(401, "invalid_token", "API token недействителен");
    const row = await db.get(`SELECT t.*, sa.role_id, sa.name AS service_account_name, sa.status AS service_account_status,
      sa.created_by_account_id, sa.created_by_membership_id, cr.code AS role_code
      FROM api_tokens t JOIN service_accounts sa ON sa.id=t.service_account_id AND sa.clinic_id=t.clinic_id
      JOIN clinic_roles cr ON cr.id=sa.role_id AND cr.clinic_id=sa.clinic_id
      WHERE t.token_prefix=?`, [match[1]]);
    if (!row || row.revoked_at || row.service_account_status !== "active" || (row.expires_at && new Date(row.expires_at) <= new Date()) || !safeEqual(row.token_hash, sha256(raw))) {
      throw apiError(401, "invalid_token", "API token недействителен или отозван");
    }
    const now = Date.now();
    const window = minuteUsage.get(row.id);
    const current = !window || now - window.startedAt >= 60_000 ? { startedAt: now, count: 0 } : window;
    if (current.count >= row.rate_limit_per_minute) throw apiError(429, "rate_limit_exceeded", "Превышен минутный rate limit");
    current.count += 1;
    minuteUsage.set(row.id, current);
    await db.run(`INSERT INTO api_usage_daily (token_id,usage_date,request_count) VALUES (?,date('now'),1)
      ON CONFLICT(token_id,usage_date) DO UPDATE SET request_count=request_count+1`, [row.id]);
    const usage = await db.get("SELECT request_count FROM api_usage_daily WHERE token_id=? AND usage_date=date('now')", [row.id]);
    if (usage.request_count > row.daily_quota) throw apiError(429, "daily_quota_exceeded", "Превышена дневная квота API");
    await db.run("UPDATE api_tokens SET last_used_at=CURRENT_TIMESTAMP WHERE id=?", [row.id]);
    return { ...row, scopes: parseJson(row.scopes_json, []), actor: await serviceActor(row) };
  }

  function requireScope(principal, scope) {
    if (!principal.scopes.includes(scope)) throw apiError(403, "insufficient_scope", `Требуется scope ${scope}`);
  }

  async function beginIdempotency(req, principal) {
    const key = String(req.get("idempotency-key") || "").trim();
    if (!/^[a-zA-Z0-9._:-]{8,128}$/.test(key)) throw apiError(400, "idempotency_key_required", "Для write требуется Idempotency-Key длиной 8–128 символов");
    const requestHash = sha256(JSON.stringify({ method: req.method, path: req.path, body: req.body }));
    const existing = await db.get("SELECT * FROM api_idempotency WHERE token_id=? AND idempotency_key=?", [principal.id, key]);
    if (existing) {
      if (existing.request_hash !== requestHash || existing.method !== req.method || existing.path !== req.path) throw apiError(409, "idempotency_conflict", "Idempotency-Key уже использован для другого запроса");
      if (existing.status === "completed") return { replay: true, status: existing.response_status, body: parseJson(existing.response_json, {}) };
      throw apiError(409, "idempotency_in_progress", "Запрос с этим Idempotency-Key уже выполняется");
    }
    await db.run(`INSERT INTO api_idempotency (token_id,idempotency_key,method,path,request_hash,status) VALUES (?,?,?,?,?,'processing')`, [principal.id, key, req.method, req.path, requestHash]);
    return { key, replay: false };
  }

  async function completeIdempotency(principal, reservation, status, body) {
    await db.run("UPDATE api_idempotency SET status='completed',response_status=?,response_json=? WHERE token_id=? AND idempotency_key=?", [status, JSON.stringify(body), principal.id, reservation.key]);
  }

  async function cancelIdempotency(principal, reservation) {
    if (reservation?.key) await db.run("DELETE FROM api_idempotency WHERE token_id=? AND idempotency_key=? AND status='processing'", [principal.id, reservation.key]);
  }

  async function createServiceAccount(clinicId, actor, input) {
    const name = String(input.name || "").trim();
    if (!name || name.length > 120) throw apiError(400, "invalid_name", "Название должно содержать 1–120 символов");
    const role = await db.get("SELECT id,code,name FROM clinic_roles WHERE id=? AND clinic_id=? AND status='active'", [Number(input.roleId), clinicId]);
    if (!role) throw apiError(400, "invalid_role", "Роль не найдена в этой клинике");

    const existing = await db.get("SELECT * FROM service_accounts WHERE clinic_id=? AND name=?", [clinicId, name]);
    if (existing) {
      if (existing.status === "revoked") {
        await db.run("UPDATE service_accounts SET status='active', role_id=?, revoked_at=NULL WHERE id=?", [role.id, existing.id]);
        await writeAudit(clinicId, actor, "service_account.restore", "service_account", existing.id, { name, roleId: role.id });
        return { id: existing.id, name, role, status: "active", restored: true };
      }
      if (input.reuseExisting) {
        return { id: existing.id, name, role: { id: existing.role_id, name: role.name }, status: "active", reused: true };
      }
      throw apiError(409, "service_account_exists", `Интеграционный профиль «${name}» уже существует`);
    }

    const id = crypto.randomUUID();
    await db.run(`INSERT INTO service_accounts (id,clinic_id,role_id,name,created_by_account_id,created_by_membership_id) VALUES (?,?,?,?,?,?)`, [id, clinicId, role.id, name, actor.accountId, actor.membershipId]);
    await writeAudit(clinicId, actor, "service_account.create", "service_account", id, { name, roleId: role.id });
    return { id, name, role, status: "active" };
  }

  async function revokeServiceAccount(clinicId, actor, accountId) {
    const account = await db.get("SELECT * FROM service_accounts WHERE id=? AND clinic_id=?", [requireUuid(accountId), clinicId]);
    if (!account) throw apiError(404, "service_account_not_found", "Интеграционный профиль не найден");
    if (account.status === "revoked") throw apiError(400, "already_revoked", "Интеграционный профиль уже отозван");

    await db.run("UPDATE service_accounts SET status='revoked', revoked_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?", [account.id, clinicId]);
    await db.run("UPDATE api_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE service_account_id=? AND clinic_id=? AND revoked_at IS NULL", [account.id, clinicId]);
    await db.run("UPDATE webhook_subscriptions SET status='deactivated', deactivated_at=CURRENT_TIMESTAMP WHERE service_account_id=? AND clinic_id=? AND status='active'", [account.id, clinicId]);
    await writeAudit(clinicId, actor, "service_account.revoke", "service_account", account.id, { name: account.name });
    return { success: true, id: account.id, status: "revoked" };
  }

  async function createToken(clinicId, actor, accountId, input) {
    const account = await db.get("SELECT * FROM service_accounts WHERE id=? AND clinic_id=?", [requireUuid(accountId), clinicId]);
    if (!account) throw apiError(404, "service_account_not_found", "Интеграционный профиль не найден");
    if (account.status === "revoked") {
      throw apiError(400, "service_account_revoked", "Интеграционный профиль отозван. Восстановите профиль перед выпуском ключей.");
    }
    const name = String(input.name || "Основной токен").trim().slice(0, 120);
    const scopes = normalizeScopes(input.scopes);
    const prefix = crypto.randomBytes(9).toString("hex");
    const secret = crypto.randomBytes(32).toString("base64url");
    const token = `${TOKEN_PREFIX}_${prefix}_${secret}`;
    const id = crypto.randomUUID();
    const rateLimit = Math.max(1, Math.min(600, Number(input.rateLimitPerMinute) || 120));
    const dailyQuota = Math.max(1, Math.min(1_000_000, Number(input.dailyQuota) || 10_000));
    const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt <= new Date())) throw apiError(400, "invalid_expiry", "Срок действия должен быть в будущем");
    await db.run(`INSERT INTO api_tokens (id,clinic_id,service_account_id,name,token_prefix,token_hash,scopes_json,rate_limit_per_minute,daily_quota,expires_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`, [id, clinicId, account.id, name, prefix, sha256(token), JSON.stringify(scopes), rateLimit, dailyQuota, expiresAt?.toISOString() || null]);
    await writeAudit(clinicId, actor, "api_token.create", "api_token", id, { serviceAccountId: account.id, scopes, rateLimit, dailyQuota, expiresAt: expiresAt?.toISOString() || null });
    return { id, name, token, prefix, scopes, rateLimitPerMinute: rateLimit, dailyQuota, expiresAt: expiresAt?.toISOString() || null };
  }

  async function revokeToken(clinicId, actor, tokenId) {
    const result = await db.run("UPDATE api_tokens SET revoked_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND revoked_at IS NULL", [requireUuid(tokenId), clinicId]);
    if (!result.changes) throw apiError(404, "token_not_found", "Токен не найден или уже отозван");
    await writeAudit(clinicId, actor, "api_token.revoke", "api_token", tokenId, {});
  }

  async function createWebhook(clinicId, actor, input) {
    const account = await db.get("SELECT id, status FROM service_accounts WHERE id=? AND clinic_id=?", [requireUuid(input.serviceAccountId, "serviceAccountId"), clinicId]);
    if (!account) throw apiError(404, "invalid_service_account", "Интеграционный профиль не найден");
    if (account.status === "revoked") throw apiError(400, "service_account_revoked", "Интеграционный профиль отозван");
    const name = String(input.name || "").trim();
    if (!name || name.length > 120) throw apiError(400, "invalid_name", "Название должно содержать 1–120 символов");
    const url = await validateWebhookUrl(input.url, lookupImpl);
    const events = normalizeEvents(input.events);
    const secret = `whsec_${crypto.randomBytes(32).toString("base64url")}`;
    const id = crypto.randomUUID();
    await db.run(`INSERT INTO webhook_subscriptions (id,clinic_id,service_account_id,name,url,events_json,secret_encrypted,created_by_account_id,created_by_membership_id)
      VALUES (?,?,?,?,?,?,?,?,?)`, [id, clinicId, account.id, name, url, JSON.stringify(events), encryptSecret(secret), actor.accountId, actor.membershipId]);
    await writeAudit(clinicId, actor, "webhook.create", "webhook_subscription", id, { name, url, events, serviceAccountId: account.id });
    return { id, name, url, events, status: "active", secret };
  }

  async function deactivateWebhook(clinicId, actor, id) {
    const result = await db.run("UPDATE webhook_subscriptions SET status='deactivated',deactivated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='active'", [requireUuid(id), clinicId]);
    if (!result.changes) throw apiError(404, "webhook_not_found", "Webhook не найден или уже выключен");
    await writeAudit(clinicId, actor, "webhook.deactivate", "webhook_subscription", id, {});
  }

  async function writeAudit(clinicId, actor, action, entityType, entityId, payload) {
    await db.run(`INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)`, [clinicId, actor.accountId || null, actor.membershipId || null, action, entityType, entityId, JSON.stringify(payload)]);
  }

  async function listAdmin(clinicId) {
    const roles = await db.all("SELECT id,code,name FROM clinic_roles WHERE clinic_id=? AND status='active' ORDER BY is_system DESC,name", [clinicId]);
    const accounts = await db.all(`SELECT sa.id,sa.name,sa.status,sa.role_id AS roleId,cr.name AS roleName,sa.created_at AS createdAt,
      (SELECT COUNT(*) FROM api_tokens t WHERE t.service_account_id=sa.id AND t.revoked_at IS NULL) AS activeTokens
      FROM service_accounts sa JOIN clinic_roles cr ON cr.id=sa.role_id WHERE sa.clinic_id=? ORDER BY sa.created_at DESC`, [clinicId]);
    const tokens = (await db.all(`SELECT id,service_account_id AS serviceAccountId,name,token_prefix AS prefix,scopes_json,rate_limit_per_minute AS rateLimitPerMinute,
      daily_quota AS dailyQuota,expires_at AS expiresAt,last_used_at AS lastUsedAt,revoked_at AS revokedAt,created_at AS createdAt
      FROM api_tokens WHERE clinic_id=? ORDER BY created_at DESC LIMIT 200`, [clinicId])).map((row) => ({ ...row, scopes: parseJson(row.scopes_json, []), scopes_json: undefined }));
    const webhooks = (await db.all(`SELECT id,service_account_id AS serviceAccountId,name,url,events_json,status,created_at AS createdAt,deactivated_at AS deactivatedAt
      FROM webhook_subscriptions WHERE clinic_id=? ORDER BY created_at DESC LIMIT 200`, [clinicId])).map((row) => ({ ...row, events: parseJson(row.events_json, []), events_json: undefined }));
    const deliveries = await db.all(`SELECT id,subscription_id AS subscriptionId,event_id AS eventId,event_type AS eventType,object_code AS objectCode,
      record_id AS recordId,status,attempts,response_status AS responseStatus,last_error AS lastError,created_at AS createdAt,delivered_at AS deliveredAt
      FROM webhook_deliveries WHERE clinic_id=? ORDER BY created_at DESC LIMIT 100`, [clinicId]);
    return { roles, accounts, tokens, webhooks, deliveries, allowedScopes: TOKEN_SCOPES, allowedEvents: WEBHOOK_EVENTS };
  }

  async function enqueueRecordEvent(event) {
    const subscriptions = await db.all(`SELECT ws.*,sa.role_id,sa.created_by_account_id,sa.created_by_membership_id
      FROM webhook_subscriptions ws JOIN service_accounts sa ON sa.id=ws.service_account_id AND sa.clinic_id=ws.clinic_id
      WHERE ws.clinic_id=? AND ws.status='active' AND sa.status='active'`, [event.clinicId]);
    const eventId = crypto.randomUUID();
    for (const subscription of subscriptions) {
      const events = parseJson(subscription.events_json, []);
      if (!events.includes(event.eventType)) continue;
      const actor = await serviceActor({ ...subscription, id: subscription.service_account_id });
      const recordResult = await customObjectService.getRecord(event.clinicId, event.objectCode, event.recordId, actor);
      if (!recordResult?.record) continue;
      const payload = { id: eventId, type: event.eventType, createdAt: new Date().toISOString(), data: { objectCode: event.objectCode, record: recordResult.record } };
      await db.run(`INSERT OR IGNORE INTO webhook_deliveries (id,clinic_id,subscription_id,event_id,event_type,object_code,record_id,payload_json)
        VALUES (?,?,?,?,?,?,?,?)`, [crypto.randomUUID(), event.clinicId, subscription.id, eventId, event.eventType, event.objectCode, event.recordId, JSON.stringify(payload)]);
    }
    scheduleWorker();
  }

  async function processDeliveries() {
    if (workerRunning) return;
    workerRunning = true;
    try {
      while (true) {
        const delivery = await db.get(`SELECT d.*,s.url,s.secret_encrypted,s.status AS subscription_status FROM webhook_deliveries d
          JOIN webhook_subscriptions s ON s.id=d.subscription_id AND s.clinic_id=d.clinic_id
          WHERE d.status IN ('queued','failed') AND d.next_attempt_at<=CURRENT_TIMESTAMP AND d.attempts<5 ORDER BY d.created_at LIMIT 1`);
        if (!delivery) break;
        const claim = await db.run("UPDATE webhook_deliveries SET status='processing',attempts=attempts+1 WHERE id=? AND status IN ('queued','failed')", [delivery.id]);
        if (!claim.changes) continue;
        try {
          if (delivery.subscription_status !== "active") throw new Error("subscription deactivated");
          await validateWebhookUrl(delivery.url, lookupImpl);
          const timestamp = String(Math.floor(Date.now() / 1000));
          const signature = crypto.createHmac("sha256", decryptSecret(delivery.secret_encrypted)).update(`${timestamp}.${delivery.payload_json}`).digest("hex");
          const response = await fetchImpl(delivery.url, { method: "POST", headers: { "Content-Type": "application/json", "Heew-Event-Id": delivery.event_id, "Heew-Event-Type": delivery.event_type, "Heew-Timestamp": timestamp, "Heew-Signature": `v1=${signature}` }, body: delivery.payload_json, signal: AbortSignal.timeout(10_000), redirect: "error" });
          if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { responseStatus: response.status });
          await db.run("UPDATE webhook_deliveries SET status='delivered',response_status=?,last_error=NULL,delivered_at=CURRENT_TIMESTAMP WHERE id=?", [response.status, delivery.id]);
        } catch (error) {
          const attempts = Number(delivery.attempts) + 1;
          const delayMinutes = Math.min(60, 2 ** Math.max(0, attempts - 1));
          await db.run(`UPDATE webhook_deliveries SET status='failed',response_status=?,last_error=?,next_attempt_at=datetime('now',?) WHERE id=?`, [error.responseStatus || null, String(error.message || "delivery failed").slice(0, 300), `+${delayMinutes} minutes`, delivery.id]);
        }
      }
    } finally { workerRunning = false; }
  }

  function scheduleWorker() {
    if (workerScheduled) return;
    workerScheduled = true;
    setImmediate(() => { workerScheduled = false; processDeliveries().catch((error) => console.error("Ошибка webhook worker:", error)); });
  }

  function start() {
    scheduleWorker();
    const timer = setInterval(scheduleWorker, 30_000);
    timer.unref?.();
  }

  return { authenticate, requireScope, beginIdempotency, completeIdempotency, cancelIdempotency, createServiceAccount, revokeServiceAccount, createToken, revokeToken, createWebhook, deactivateWebhook, listAdmin, enqueueRecordEvent, start, auditContext };
}

function publicError(res, error, requestId) {
  let status = Number(error.status || error.statusCode || 0);
  let message = error.message;
  let code = error.code;

  if (error.code === 'SQLITE_CONSTRAINT' || error.name === 'SqliteError') {
    const rawMsg = String(error.message || '');
    if (rawMsg.includes('UNIQUE constraint failed')) {
      status = 409;
      code = code || 'unique_conflict';
      message = 'Запись с такими уникальными данными уже существует';
    } else if (rawMsg.includes('FOREIGN KEY constraint failed')) {
      status = 400;
      code = code || 'foreign_key_violation';
      message = 'Связанная запись не найдена или используется в других объектах';
    } else if (rawMsg.includes('CHECK constraint failed')) {
      status = 400;
      code = code || 'check_violation';
      message = 'Значение не удовлетворяет условиям валидации данных';
    } else if (rawMsg.includes('NOT NULL constraint failed')) {
      status = 400;
      code = code || 'not_null_violation';
      message = 'Обязательное поле не заполнено';
    } else {
      status = 400;
      code = code || 'constraint_failed';
      message = 'Нарушено ограничение целостности данных';
    }
  }

  if (!status) status = 500;
  if (status >= 500) console.error(`Public API error ${requestId}:`, error);
  return res.status(status).json({
    error: {
      code: code || (status >= 500 ? "internal_error" : "request_failed"),
      message: status >= 500 ? "Внутренняя ошибка сервера" : message,
      requestId
    }
  });
}

function applyFiltersAndSort(items, query) {
  let result = [...items];
  const filters = Object.entries(query).filter(([key]) => key.startsWith("filter[") && key.endsWith("]"));
  for (const [key, expected] of filters) {
    const code = key.slice(7, -1);
    result = result.filter((item) => String(item.values?.[code] ?? item.relations?.[code] ?? "") === String(expected));
  }
  const sort = String(query.sort || "").trim();
  if (sort) {
    const descending = sort.startsWith("-");
    const code = descending ? sort.slice(1) : sort;
    result.sort((left, right) => String(left.values?.[code] ?? "").localeCompare(String(right.values?.[code] ?? ""), "ru", { numeric: true }) * (descending ? -1 : 1));
  }
  return result;
}

export function registerPublicApiRoutes({ app, customObjectService, publicApiService, requirePermission }) {
  app.get("/api/v1/openapi.json", (req, res) => res.json({
    openapi: "3.1.0", info: { title: "Heew Public API", version: "1.0.0" },
    servers: [{ url: `${req.protocol}://${req.get("host")}/api/v1` }],
    security: [{ bearerAuth: [] }],
    paths: {
      "/schema": { get: { summary: "Published permission-filtered schema" } },
      "/objects/{objectCode}/records": { get: { summary: "List records with limit, offset, filter[field] and sort" }, post: { summary: "Create record; Idempotency-Key required" } },
      "/objects/{objectCode}/records/{recordId}": { get: { summary: "Get record" }, patch: { summary: "Update record; Idempotency-Key required" } },
      "/objects/{objectCode}/records/{recordId}/status": { post: { summary: "Deactivate or restore; Idempotency-Key required" } },
    },
    components: { securitySchemes: { bearerAuth: { type: "http", scheme: "bearer" } }, schemas: { Error: { type: "object", properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" }, requestId: { type: "string" } } } } } } },
  }));

  app.use("/api/v1", async (req, res, next) => {
    const requestId = crypto.randomUUID();
    res.set("X-Request-Id", requestId);
    req.publicRequestId = requestId;
    try { req.apiPrincipal = await publicApiService.authenticate(req); next(); } catch (error) { publicError(res, error, requestId); }
  });

  app.get("/api/v1/schema", async (req, res) => {
    try {
      publicApiService.requireScope(req.apiPrincipal, "schema:read");
      const objects = await customObjectService.listObjects(req.apiPrincipal.clinic_id, req.apiPrincipal.actor);
      const data = [];
      for (const object of objects) {
        const schema = await customObjectService.schema(req.apiPrincipal.clinic_id, object.code, req.apiPrincipal.actor);
        data.push({ object: schema.object, fields: schema.fields, relations: schema.relations, permissions: schema.permissions });
      }
      res.json({ data, meta: { requestId: req.publicRequestId } });
    } catch (error) { publicError(res, error, req.publicRequestId); }
  });

  app.get("/api/v1/objects/:code/records", async (req, res) => {
    try {
      publicApiService.requireScope(req.apiPrincipal, "objects:read");
      const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
      const offset = Math.max(0, Number(req.query.offset) || 0);
      const result = await customObjectService.listRecords(req.apiPrincipal.clinic_id, req.params.code, req.apiPrincipal.actor, { status: req.query.status, search: req.query.search, limit: 200, offset: 0 });
      if (!result) throw apiError(404, "object_not_found", "Объект не найден");
      if (result.forbidden) throw apiError(403, "forbidden", "Нет доступа к объекту");
      const filtered = applyFiltersAndSort(result.items, req.query);
      res.json({ data: filtered.slice(offset, offset + limit), pagination: { limit, offset, total: filtered.length, hasMore: offset + limit < filtered.length }, meta: { requestId: req.publicRequestId } });
    } catch (error) { publicError(res, error, req.publicRequestId); }
  });

  app.get("/api/v1/objects/:code/records/:id", async (req, res) => {
    try {
      publicApiService.requireScope(req.apiPrincipal, "objects:read");
      const result = await customObjectService.getRecord(req.apiPrincipal.clinic_id, req.params.code, req.params.id, req.apiPrincipal.actor);
      if (!result) throw apiError(404, "record_not_found", "Запись не найдена");
      if (result.forbidden) throw apiError(403, "forbidden", "Нет доступа к записи");
      res.json({ data: result.record, meta: { requestId: req.publicRequestId } });
    } catch (error) { publicError(res, error, req.publicRequestId); }
  });

  async function publicWrite(req, res, operation) {
    let reservation;
    try {
      publicApiService.requireScope(req.apiPrincipal, "objects:write");
      reservation = await publicApiService.beginIdempotency(req, req.apiPrincipal);
      if (reservation.replay) return res.status(reservation.status).json(reservation.body);
      const data = await operation();
      if (!data) throw apiError(404, "record_not_found", "Запись не найдена");
      if (data.forbidden) throw apiError(403, "forbidden", "Нет доступа к записи");
      const status = req.method === "POST" && !req.params.id ? 201 : 200;
      const body = { data: data.record || data, meta: { requestId: req.publicRequestId, idempotencyKey: reservation.key } };
      await publicApiService.completeIdempotency(req.apiPrincipal, reservation, status, body);
      return res.status(status).json(body);
    } catch (error) {
      await publicApiService.cancelIdempotency(req.apiPrincipal, reservation);
      return publicError(res, error, req.publicRequestId);
    }
  }

  app.post("/api/v1/objects/:code/records", (req, res) => publicWrite(req, res, () => customObjectService.saveRecord(req.apiPrincipal.clinic_id, req.params.code, null, req.body, req.apiPrincipal.actor, publicApiService.auditContext(req.apiPrincipal, "Public API create"))));
  app.patch("/api/v1/objects/:code/records/:id", (req, res) => publicWrite(req, res, () => customObjectService.saveRecord(req.apiPrincipal.clinic_id, req.params.code, req.params.id, req.body, req.apiPrincipal.actor, publicApiService.auditContext(req.apiPrincipal, "Public API update"))));
  app.post("/api/v1/objects/:code/records/:id/status", (req, res) => publicWrite(req, res, () => customObjectService.setRecordStatus(req.apiPrincipal.clinic_id, req.params.code, req.params.id, req.body.status, req.apiPrincipal.actor, publicApiService.auditContext(req.apiPrincipal, "Public API lifecycle"))));

  app.get("/api/public-api/admin", ...requirePermission("api.manage"), async (req, res) => res.json(await publicApiService.listAdmin(req.currentUser.clinic_id)));
  app.post("/api/public-api/service-accounts", ...requirePermission("api.manage"), async (req, res, next) => { try { res.status(201).json({ account: await publicApiService.createServiceAccount(req.currentUser.clinic_id, { accountId: req.currentUser.account_id, membershipId: req.currentUser.id }, req.body) }); } catch (error) { next(error); } });
  app.post("/api/public-api/service-accounts/:id/revoke", ...requirePermission("api.manage"), async (req, res, next) => { try { res.json(await publicApiService.revokeServiceAccount(req.currentUser.clinic_id, { accountId: req.currentUser.account_id, membershipId: req.currentUser.id }, req.params.id)); } catch (error) { next(error); } });
  app.post("/api/public-api/service-accounts/:id/tokens", ...requirePermission("api.manage"), async (req, res, next) => { try { res.status(201).json({ token: await publicApiService.createToken(req.currentUser.clinic_id, { accountId: req.currentUser.account_id, membershipId: req.currentUser.id }, req.params.id, req.body) }); } catch (error) { next(error); } });
  app.post("/api/public-api/tokens/:id/revoke", ...requirePermission("api.manage"), async (req, res, next) => { try { await publicApiService.revokeToken(req.currentUser.clinic_id, { accountId: req.currentUser.account_id, membershipId: req.currentUser.id }, req.params.id); res.json({ success: true }); } catch (error) { next(error); } });
  app.post("/api/public-api/webhooks", ...requirePermission("api.manage"), async (req, res, next) => { try { res.status(201).json({ webhook: await publicApiService.createWebhook(req.currentUser.clinic_id, { accountId: req.currentUser.account_id, membershipId: req.currentUser.id }, req.body) }); } catch (error) { next(error); } });
  app.post("/api/public-api/webhooks/:id/deactivate", ...requirePermission("api.manage"), async (req, res, next) => { try { await publicApiService.deactivateWebhook(req.currentUser.clinic_id, { accountId: req.currentUser.account_id, membershipId: req.currentUser.id }, req.params.id); res.json({ success: true }); } catch (error) { next(error); } });
}

export const PUBLIC_API_SCOPES = TOKEN_SCOPES;
export const PUBLIC_WEBHOOK_EVENTS = WEBHOOK_EVENTS;
