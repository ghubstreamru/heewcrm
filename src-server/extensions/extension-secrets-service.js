import crypto from "node:crypto";
import { assertSafeOutboundUrl } from "./server-functions-runtime.js";

function parseJson(str, fallback = {}) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

function problem(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * Получение 256-битного мастер-ключа шифрования
 */
function getVaultMasterKey(clinicId) {
  const baseSecret =
    process.env.HEEW_EXTENSION_SECRET ||
    process.env.COOKIE_SECRET ||
    "heew_master_default_extension_encryption_key_32";

  // Производный ключ с солью клиники для жесткой межтенантной криптографической изоляции
  return crypto
    .createHmac("sha256", baseSecret)
    .update(`heew_tenant_secrets_vault_${clinicId || 0}`)
    .digest();
}

/**
 * Шифрование произвольной строки через AES-256-GCM
 */
export function encryptVaultValue(plainText, clinicId) {
  if (typeof plainText !== "string") {
    plainText = String(plainText ?? "");
  }
  const key = getVaultMasterKey(clinicId);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return {
    encryptedValue: encrypted.toString("base64url"),
    iv: iv.toString("base64url"),
    authTag: tag.toString("base64url"),
  };
}

/**
 * Расшифровка строки через AES-256-GCM
 */
export function decryptVaultValue({ encryptedValue, iv, authTag }, clinicId) {
  if (!encryptedValue || !iv || !authTag) return "";
  try {
    const key = getVaultMasterKey(clinicId);
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(authTag, "base64url"));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, "base64url")),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch (err) {
    console.error("[CRITICAL] Ошибка расшифровки секрета хранилища:", err.message);
    return "";
  }
}

/**
 * Маскирование значения секрета (например, "••••••••a1b2")
 */
export function maskSecretValue(plainText) {
  if (!plainText || typeof plainText !== "string") return "";
  if (plainText.length <= 4) return "••••";
  return "•".repeat(Math.max(plainText.length - 4, 8)) + plainText.slice(-4);
}

/**
 * Инициализация схем БД для секретов и OAuth-подключений
 */
export async function initializeExtensionSecretsVault(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_extension_secrets (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE CASCADE,
      secret_key TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT,
      encrypted_value TEXT NOT NULL DEFAULT '',
      iv TEXT NOT NULL DEFAULT '',
      auth_tag TEXT NOT NULL DEFAULT '',
      key_fingerprint TEXT,
      is_required INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, extension_id, secret_key)
    );

    CREATE INDEX IF NOT EXISTS idx_ext_secrets_lookup
      ON clinic_extension_secrets(clinic_id, extension_id, secret_key);

    CREATE TABLE IF NOT EXISTS clinic_extension_oauth_connections (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE CASCADE,
      connection_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('not_connected', 'connected', 'expired', 'error', 'revoked')) DEFAULT 'not_connected',
      encrypted_access_token TEXT,
      encrypted_refresh_token TEXT,
      iv TEXT,
      auth_tag TEXT,
      token_type TEXT DEFAULT 'Bearer',
      scopes_granted TEXT,
      expires_at DATETIME,
      account_identifier TEXT,
      metadata_json TEXT,
      last_refreshed_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, extension_id, connection_id)
    );

    CREATE INDEX IF NOT EXISTS idx_ext_oauth_lookup
      ON clinic_extension_oauth_connections(clinic_id, extension_id, connection_id);

    CREATE TABLE IF NOT EXISTS clinic_extension_oauth_states (
      state_token TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE CASCADE,
      connection_id TEXT NOT NULL,
      code_verifier TEXT,
      redirect_uri TEXT NOT NULL,
      created_by_account_id INTEGER,
      expires_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_oauth_states_expiry
      ON clinic_extension_oauth_states(expires_at);
  `);
}

// -------------------------------------------------------------
// SECRETS VAULT OPERATIONS
// -------------------------------------------------------------

/**
 * Установка или обновление значения секрета расширения
 */
export async function setExtensionSecret(db, {
  clinicId,
  extensionId,
  secretKey,
  value,
  name,
  description = null,
  isRequired = false,
  actor = null,
}) {
  const normKey = String(secretKey || "").trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,64}$/.test(normKey)) {
    throw problem(400, "invalid_secret_key", "Ключ секрета должен содержать от 2 до 64 символов (A-Z, 0-9, _)");
  }

  const strValue = String(value ?? "");
  if (!strValue) {
    throw problem(400, "empty_secret_value", "Значение секрета не может быть пустым");
  }

  const { encryptedValue, iv, authTag } = encryptVaultValue(strValue, clinicId);
  const fingerprint = maskSecretValue(strValue);
  const secretId = `sec_${crypto.randomUUID()}`;

  const existing = await db.get(
    "SELECT id, name, description, is_required FROM clinic_extension_secrets WHERE clinic_id = ? AND extension_id = ? AND secret_key = ?",
    [clinicId, extensionId, normKey]
  );

  const secretName = name || existing?.name || normKey;
  const secretDesc = description ?? existing?.description ?? null;
  const reqFlag = isRequired ? 1 : (existing?.is_required ?? 0);

  await db.run(
    `INSERT INTO clinic_extension_secrets (
       id, clinic_id, extension_id, secret_key, name, description,
       encrypted_value, iv, auth_tag, key_fingerprint, is_required, updated_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(clinic_id, extension_id, secret_key) DO UPDATE SET
       name = excluded.name,
       description = excluded.description,
       encrypted_value = excluded.encrypted_value,
       iv = excluded.iv,
       auth_tag = excluded.auth_tag,
       key_fingerprint = excluded.key_fingerprint,
       is_required = excluded.is_required,
       updated_at = CURRENT_TIMESTAMP`,
    [secretId, clinicId, extensionId, normKey, secretName, secretDesc, encryptedValue, iv, authTag, fingerprint, reqFlag]
  );

  // Фиксация в аудите без раскрытия содержимого
  if (actor?.accountId) {
    try {
      await db.run(
        `INSERT INTO audit_log (clinic_id, account_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'extension_secret_updated', 'extension_secret', ?, ?)`,
        [
          clinicId,
          actor.accountId,
          normKey,
          JSON.stringify({
            extensionId,
            secretKey: normKey,
            keyFingerprint: fingerprint,
          }),
        ]
      );
    } catch {
      // Игнорируем ошибку аудита, чтобы не срывать транзакцию
    }
  }

  return {
    secretKey: normKey,
    name: secretName,
    isSet: true,
    maskedValue: fingerprint,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Получение расшифрованного значения секрета (только для доверенного бэкенда и рантайма)
 */
export async function getExtensionSecretValue(db, clinicId, extensionId, secretKey) {
  const normKey = String(secretKey || "").trim().toUpperCase();
  const row = await db.get(
    `SELECT encrypted_value, iv, auth_tag
     FROM clinic_extension_secrets
     WHERE clinic_id = ? AND extension_id = ? AND secret_key = ?`,
    [clinicId, extensionId, normKey]
  );

  if (!row || !row.encrypted_value) return null;
  return decryptVaultValue(row, clinicId);
}

/**
 * Список секретов расширения (строго маскированный для UI и API)
 */
export async function listExtensionSecrets(db, clinicId, extensionId) {
  // Получаем манифест расширения, чтобы сопоставить объявленные секреты
  const ext = await db.get(
    "SELECT manifest_json FROM platform_extensions WHERE id = ?",
    [extensionId]
  );
  const manifest = ext ? parseJson(ext.manifest_json) : {};
  const declaredSecrets = Array.isArray(manifest.declarations?.secrets) ? manifest.declarations.secrets : [];

  const storedRows = await db.all(
    `SELECT secret_key, name, description, key_fingerprint, is_required, updated_at
     FROM clinic_extension_secrets
     WHERE clinic_id = ? AND extension_id = ?`,
    [clinicId, extensionId]
  );
  const storedMap = new Map(storedRows.map((r) => [r.secret_key, r]));

  const result = [];
  const processedKeys = new Set();

  // 1. Объявленные в манифесте
  for (const decl of declaredSecrets) {
    const key = String(decl.key || "").trim().toUpperCase();
    processedKeys.add(key);
    const stored = storedMap.get(key);

    result.push({
      key,
      name: decl.name || key,
      description: decl.description || null,
      required: Boolean(decl.required),
      isSet: Boolean(stored?.key_fingerprint),
      maskedValue: stored?.key_fingerprint || null,
      updatedAt: stored?.updated_at || null,
    });
  }

  // 2. Дополнительно сохраненные в БД, если есть
  for (const row of storedRows) {
    if (!processedKeys.has(row.secret_key)) {
      result.push({
        key: row.secret_key,
        name: row.name || row.secret_key,
        description: row.description || null,
        required: Boolean(row.is_required),
        isSet: Boolean(row.key_fingerprint),
        maskedValue: row.key_fingerprint || null,
        updatedAt: row.updated_at,
      });
    }
  }

  return result;
}

/**
 * Удаление значения секрета
 */
export async function deleteExtensionSecret(db, { clinicId, extensionId, secretKey, actor = null }) {
  const normKey = String(secretKey || "").trim().toUpperCase();
  await db.run(
    "DELETE FROM clinic_extension_secrets WHERE clinic_id = ? AND extension_id = ? AND secret_key = ?",
    [clinicId, extensionId, normKey]
  );

  if (actor?.accountId) {
    try {
      await db.run(
        `INSERT INTO audit_log (clinic_id, account_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'extension_secret_deleted', 'extension_secret', ?, ?)`,
        [clinicId, actor.accountId, normKey, JSON.stringify({ extensionId, secretKey: normKey })]
      );
    } catch {
      // Игнорируем
    }
  }

  return { secretKey: normKey, deleted: true };
}

// -------------------------------------------------------------
// OAUTH 2.0 CONNECTIONS & TOKEN LIFECYCLE
// -------------------------------------------------------------

/**
 * Инициация авторизации OAuth 2.0 (генерация state nonce и PKCE параметров)
 */
export async function initiateOAuthAuthorization(db, {
  clinicId,
  extensionId,
  connectionId,
  redirectUri,
  actor = null,
}) {
  const ext = await db.get(
    "SELECT pe.manifest_json, ce.status FROM clinic_extensions ce JOIN platform_extensions pe ON pe.id = ce.extension_id WHERE ce.clinic_id = ? AND ce.extension_id = ?",
    [clinicId, extensionId]
  );
  if (!ext || ext.status !== "active") {
    throw problem(404, "extension_not_active", "Расширение не установлено или деактивировано");
  }

  const manifest = parseJson(ext.manifest_json);
  const connections = Array.isArray(manifest.declarations?.oauthConnections)
    ? manifest.declarations.oauthConnections
    : [];

  const connDecl = connections.find((c) => c.id === connectionId);
  if (!connDecl) {
    throw problem(404, "connection_not_declared", `Подключение ${connectionId} не объявлено в манифесте`);
  }

  if (connDecl.authType !== "oauth2") {
    throw problem(400, "unsupported_auth_type", "Поддерживается только протокол авторизации oauth2");
  }

  // Генерация криптографического state nonce (защита от CSRF)
  const stateToken = crypto.randomBytes(32).toString("hex");

  // Генерация PKCE code_verifier и code_challenge (RFC 7636)
  let codeVerifier = null;
  let codeChallenge = null;
  if (connDecl.pkce !== false) {
    codeVerifier = crypto.randomBytes(32).toString("base64url");
    codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  }

  // Срок жизни state - 10 минут
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  // Удаление старых просроченных состояний
  await db.run("DELETE FROM clinic_extension_oauth_states WHERE expires_at < CURRENT_TIMESTAMP");

  await db.run(
    `INSERT INTO clinic_extension_oauth_states (
       state_token, clinic_id, extension_id, connection_id,
       code_verifier, redirect_uri, created_by_account_id, expires_at
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      stateToken,
      clinicId,
      extensionId,
      connectionId,
      codeVerifier,
      redirectUri,
      actor?.accountId || null,
      expiresAt,
    ]
  );

  // Построение URL авторизации
  const authUrl = new URL(connDecl.authorizationUrl);
  authUrl.searchParams.set("response_type", "code");
  if (connDecl.clientId) {
    authUrl.searchParams.set("client_id", connDecl.clientId);
  }
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("state", stateToken);

  if (Array.isArray(connDecl.scopes) && connDecl.scopes.length > 0) {
    authUrl.searchParams.set("scope", connDecl.scopes.join(" "));
  }

  if (codeChallenge) {
    authUrl.searchParams.set("code_challenge", codeChallenge);
    authUrl.searchParams.set("code_challenge_method", "S256");
  }

  return {
    authorizationUrl: authUrl.toString(),
    stateToken,
    expiresAt,
  };
}

/**
 * Обработка обратного вызова провайдера OAuth 2.0 (обмен кода на токены)
 */
export async function handleOAuthCallback(db, { stateToken, code, error, allowLocalHttp = false }) {
  if (error) {
    throw problem(400, "oauth_provider_error", `Провайдер авторизации отклонил запрос: ${error}`);
  }

  if (!stateToken || !code) {
    throw problem(400, "missing_oauth_params", "Отсутствуют обязательные параметры state или code");
  }

  const stateRow = await db.get(
    "SELECT * FROM clinic_extension_oauth_states WHERE state_token = ?",
    [stateToken]
  );

  if (!stateRow) {
    throw problem(400, "invalid_or_expired_state", "Сессия авторизации не найдена или истекла");
  }

  if (new Date(stateRow.expires_at) < new Date()) {
    await db.run("DELETE FROM clinic_extension_oauth_states WHERE state_token = ?", [stateToken]);
    throw problem(400, "state_expired", "Срок действия сессии авторизации истек");
  }

  const { clinic_id: clinicId, extension_id: extensionId, connection_id: connectionId, code_verifier: codeVerifier, redirect_uri: redirectUri } = stateRow;

  // Одноразовый state token удаляется сразу
  await db.run("DELETE FROM clinic_extension_oauth_states WHERE state_token = ?", [stateToken]);

  // Загружаем декларацию подключения из манифеста
  const ext = await db.get(
    "SELECT manifest_json FROM platform_extensions WHERE id = ?",
    [extensionId]
  );
  const manifest = parseJson(ext?.manifest_json);
  const connDecl = manifest.declarations?.oauthConnections?.find((c) => c.id === connectionId);
  if (!connDecl) {
    throw problem(404, "connection_not_found", "Подключение расширения не найдено");
  }

  // Обмен кода на токены через tokenUrl
  const tokenUrl = await assertSafeOutboundUrl(connDecl.tokenUrl, allowLocalHttp);

  const tokenParams = new URLSearchParams();
  tokenParams.set("grant_type", "authorization_code");
  tokenParams.set("code", code);
  tokenParams.set("redirect_uri", redirectUri);
  if (connDecl.clientId) {
    tokenParams.set("client_id", connDecl.clientId);
  }
  if (codeVerifier) {
    tokenParams.set("code_verifier", codeVerifier);
  }

  let tokenData;
  try {
    const tokenRes = await fetch(tokenUrl.toString(), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: tokenParams.toString(),
    });

    if (!tokenRes.ok) {
      const errText = await tokenRes.text().catch(() => "");
      throw new Error(`Статус ${tokenRes.status}: ${errText.slice(0, 200)}`);
    }
    tokenData = await tokenRes.json();
  } catch (err) {
    console.error("[CRITICAL] Ошибка обмена токена OAuth:", err.message);
    throw problem(502, "token_exchange_failed", `Не удалось обменять код на токен: ${err.message}`);
  }

  const accessToken = tokenData.access_token;
  const refreshToken = tokenData.refresh_token || null;
  const expiresIn = Number(tokenData.expires_in) || 3600;
  const tokenType = tokenData.token_type || "Bearer";
  const scopes = tokenData.scope || (Array.isArray(connDecl.scopes) ? connDecl.scopes.join(" ") : "");

  if (!accessToken) {
    throw problem(502, "missing_access_token", "Провайдер не вернул access_token");
  }

  // Шифрование токенов
  const encAccess = encryptVaultValue(accessToken, clinicId);
  const encRefresh = refreshToken ? encryptVaultValue(refreshToken, clinicId) : null;

  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();
  const connRecordId = `conn_${crypto.randomUUID()}`;

  await db.run(
    `INSERT INTO clinic_extension_oauth_connections (
       id, clinic_id, extension_id, connection_id, status,
       encrypted_access_token, encrypted_refresh_token, iv, auth_tag,
       token_type, scopes_granted, expires_at, account_identifier,
       last_refreshed_at, updated_at
     )
     VALUES (?, ?, ?, ?, 'connected', ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT(clinic_id, extension_id, connection_id) DO UPDATE SET
       status = 'connected',
       encrypted_access_token = excluded.encrypted_access_token,
       encrypted_refresh_token = excluded.encrypted_refresh_token,
       iv = excluded.iv,
       auth_tag = excluded.auth_tag,
       token_type = excluded.token_type,
       scopes_granted = excluded.scopes_granted,
       expires_at = excluded.expires_at,
       account_identifier = excluded.account_identifier,
       last_refreshed_at = CURRENT_TIMESTAMP,
       updated_at = CURRENT_TIMESTAMP`,
    [
      connRecordId,
      clinicId,
      extensionId,
      connectionId,
      encAccess.encryptedValue,
      encRefresh ? encRefresh.encryptedValue : null,
      encAccess.iv,
      encAccess.authTag,
      tokenType,
      scopes,
      expiresAt,
      tokenData.user_id || tokenData.account_email || null,
    ]
  );

  return {
    connectionId,
    status: "connected",
    expiresAt,
    scopes,
  };
}

/**
 * Получение валидного OAuth access-токена с прозрачным авто-обновлением
 */
export async function getValidOAuthConnection(db, clinicId, extensionId, connectionId, { allowLocalHttp = false } = {}) {
  const row = await db.get(
    `SELECT * FROM clinic_extension_oauth_connections
     WHERE clinic_id = ? AND extension_id = ? AND connection_id = ?`,
    [clinicId, extensionId, connectionId]
  );

  if (!row || row.status !== "connected") {
    return null;
  }

  const now = Date.now();
  const expiryTime = row.expires_at ? new Date(row.expires_at).getTime() : Infinity;
  const isExpiredOrClose = expiryTime - now < 60 * 1000; // Менее 60 сек до истечения

  // Если токен еще действует, возвращаем его
  if (!isExpiredOrClose) {
    const accessToken = decryptVaultValue(
      {
        encryptedValue: row.encrypted_access_token,
        iv: row.iv,
        authTag: row.auth_tag,
      },
      clinicId
    );
    return {
      connectionId,
      status: "connected",
      accessToken,
      tokenType: row.token_type || "Bearer",
      expiresAt: row.expires_at,
      accountIdentifier: row.account_identifier,
    };
  }

  // Если токен истекает или истек, пробуем прозрачно обновить его через refresh_token
  if (row.encrypted_refresh_token) {
    try {
      const refreshed = await refreshOAuthConnection(db, {
        clinicId,
        extensionId,
        connectionId,
        allowLocalHttp,
      });
      return refreshed;
    } catch (err) {
      console.error("[WARNING] Ошибка автоматического обновления OAuth токена:", err.message);
      await db.run(
        "UPDATE clinic_extension_oauth_connections SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [row.id]
      );
      return null;
    }
  }

  // Нет refresh token и access token истек
  await db.run(
    "UPDATE clinic_extension_oauth_connections SET status = 'expired', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    [row.id]
  );
  return null;
}

/**
 * Обновление OAuth-токена по refresh_token
 */
export async function refreshOAuthConnection(db, { clinicId, extensionId, connectionId, allowLocalHttp = false }) {
  const row = await db.get(
    `SELECT * FROM clinic_extension_oauth_connections
     WHERE clinic_id = ? AND extension_id = ? AND connection_id = ?`,
    [clinicId, extensionId, connectionId]
  );

  if (!row || !row.encrypted_refresh_token) {
    throw problem(400, "no_refresh_token", "Refresh token отсутствует");
  }

  const ext = await db.get("SELECT manifest_json FROM platform_extensions WHERE id = ?", [extensionId]);
  const manifest = parseJson(ext?.manifest_json);
  const connDecl = manifest.declarations?.oauthConnections?.find((c) => c.id === connectionId);
  if (!connDecl) {
    throw problem(404, "connection_not_found", "Декларация подключения не найдена");
  }

  const refreshToken = decryptVaultValue(
    {
      encryptedValue: row.encrypted_refresh_token,
      iv: row.iv,
      authTag: row.auth_tag,
    },
    clinicId
  );

  const tokenUrl = await assertSafeOutboundUrl(connDecl.tokenUrl, allowLocalHttp);

  const tokenParams = new URLSearchParams();
  tokenParams.set("grant_type", "refresh_token");
  tokenParams.set("refresh_token", refreshToken);
  if (connDecl.clientId) {
    tokenParams.set("client_id", connDecl.clientId);
  }

  const tokenRes = await fetch(tokenUrl.toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: tokenParams.toString(),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => "");
    throw new Error(`Провайдер отклонил обновление токена: ${errText.slice(0, 200)}`);
  }

  const tokenData = await tokenRes.json();
  const newAccessToken = tokenData.access_token;
  const newRefreshToken = tokenData.refresh_token || refreshToken;
  const expiresIn = Number(tokenData.expires_in) || 3600;

  const encAccess = encryptVaultValue(newAccessToken, clinicId);
  const encRefresh = encryptVaultValue(newRefreshToken, clinicId);
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

  await db.run(
    `UPDATE clinic_extension_oauth_connections SET
       status = 'connected',
       encrypted_access_token = ?,
       encrypted_refresh_token = ?,
       iv = ?,
       auth_tag = ?,
       expires_at = ?,
       last_refreshed_at = CURRENT_TIMESTAMP,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [encAccess.encryptedValue, encRefresh.encryptedValue, encAccess.iv, encAccess.authTag, expiresAt, row.id]
  );

  return {
    connectionId,
    status: "connected",
    accessToken: newAccessToken,
    tokenType: row.token_type || "Bearer",
    expiresAt,
    accountIdentifier: row.account_identifier,
  };
}

/**
 * Отключение и отзыв OAuth-подключения
 */
export async function disconnectOAuthConnection(db, { clinicId, extensionId, connectionId, actor = null }) {
  const row = await db.get(
    "SELECT id FROM clinic_extension_oauth_connections WHERE clinic_id = ? AND extension_id = ? AND connection_id = ?",
    [clinicId, extensionId, connectionId]
  );

  if (row) {
    await db.run(
      `UPDATE clinic_extension_oauth_connections SET
         status = 'not_connected',
         encrypted_access_token = NULL,
         encrypted_refresh_token = NULL,
         iv = NULL,
         auth_tag = NULL,
         expires_at = NULL,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [row.id]
    );
  }

  if (actor?.accountId) {
    try {
      await db.run(
        `INSERT INTO audit_log (clinic_id, account_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'extension_oauth_disconnected', 'oauth_connection', ?, ?)`,
        [clinicId, actor.accountId, connectionId, JSON.stringify({ extensionId, connectionId })]
      );
    } catch {
      // Игнорируем
    }
  }

  return { connectionId, status: "not_connected" };
}

/**
 * Список OAuth-подключений расширения
 */
export async function listOAuthConnections(db, clinicId, extensionId) {
  const ext = await db.get("SELECT manifest_json FROM platform_extensions WHERE id = ?", [extensionId]);
  const manifest = ext ? parseJson(ext.manifest_json) : {};
  const declaredConns = Array.isArray(manifest.declarations?.oauthConnections)
    ? manifest.declarations.oauthConnections
    : [];

  const storedRows = await db.all(
    `SELECT connection_id, status, scopes_granted, expires_at, account_identifier, last_refreshed_at, updated_at
     FROM clinic_extension_oauth_connections
     WHERE clinic_id = ? AND extension_id = ?`,
    [clinicId, extensionId]
  );
  const storedMap = new Map(storedRows.map((r) => [r.connection_id, r]));

  return declaredConns.map((decl) => {
    const stored = storedMap.get(decl.id);
    let status = stored?.status || "not_connected";

    // Если токен просрочен, отражаем статус честно
    if (status === "connected" && stored?.expires_at && new Date(stored.expires_at) < new Date()) {
      status = "expired";
    }

    return {
      id: decl.id,
      name: decl.name || decl.id,
      description: decl.description || null,
      authType: decl.authType || "oauth2",
      scopes: decl.scopes || [],
      status,
      accountIdentifier: stored?.account_identifier || null,
      expiresAt: stored?.expires_at || null,
      lastRefreshedAt: stored?.last_refreshed_at || null,
    };
  });
}
