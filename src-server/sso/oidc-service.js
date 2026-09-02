import crypto from "node:crypto";

/**
 * Heew CRM - Central SSO & OpenID Connect (OIDC) Identity Provider
 * Full compliance with OAuth 2.0 (RFC 6749), OpenID Connect Core 1.0, PKCE (RFC 7636), and RFC 7009 (Token Revocation).
 */

// Generate RSA Keypair for RS256 JWT signing
let rsaKeyPair = null;
const KEY_ID = "heew-sso-key-1";

export function getRsaKeyPair() {
  if (!rsaKeyPair) {
    rsaKeyPair = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });
  }
  return rsaKeyPair;
}

export function hashOidcToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

function base64UrlEncode(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buffer
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecode(str) {
  let base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4) base64 += "=";
  return Buffer.from(base64, "base64");
}

export function signIdToken(payload, issuer, audience) {
  const { privateKey } = getRsaKeyPair();
  const now = Math.floor(Date.now() / 1000);
  
  const header = {
    alg: "RS256",
    typ: "JWT",
    kid: KEY_ID,
  };

  const fullPayload = {
    iss: issuer,
    aud: audience,
    iat: now,
    exp: now + 3600, // 1 hour
    ...payload,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(fullPayload));
  const dataToSign = `${encodedHeader}.${encodedPayload}`;

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(dataToSign);
  const signature = base64UrlEncode(signer.sign(privateKey));

  return `${dataToSign}.${signature}`;
}

export function verifyIdToken(jwtString) {
  const { publicKey } = getRsaKeyPair();
  const parts = jwtString.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid JWT token format");
  }

  const [encodedHeader, encodedPayload, signature] = parts;
  const dataToVerify = `${encodedHeader}.${encodedPayload}`;

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(dataToVerify);
  const isValid = verifier.verify(publicKey, base64UrlDecode(signature));

  if (!isValid) {
    throw new Error("JWT signature verification failed");
  }

  const payload = JSON.parse(base64UrlDecode(encodedPayload).toString("utf8"));
  const now = Math.floor(Date.now() / 1000);
  if (payload.exp && payload.exp < now) {
    throw new Error("JWT token expired");
  }

  return payload;
}

export function getJwks() {
  const { publicKey } = getRsaKeyPair();
  const pubKeyObj = crypto.createPublicKey(publicKey);
  const jwk = pubKeyObj.export({ format: "jwk" });

  return {
    keys: [
      {
        kty: "RSA",
        use: "sig",
        alg: "RS256",
        kid: KEY_ID,
        n: jwk.n,
        e: jwk.e,
      },
    ],
  };
}

export async function initSsoDatabase(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT NOT NULL UNIQUE,
      client_secret_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      redirect_uris_json TEXT NOT NULL,
      allowed_scopes_json TEXT NOT NULL,
      is_trusted INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS oauth_auth_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_hash TEXT NOT NULL UNIQUE,
      client_id TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      membership_id INTEGER,
      clinic_id INTEGER,
      redirect_uri TEXT NOT NULL,
      scope TEXT NOT NULL,
      code_challenge TEXT,
      code_challenge_method TEXT,
      expires_at DATETIME NOT NULL,
      used_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS oauth_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      access_token_hash TEXT NOT NULL UNIQUE,
      refresh_token_hash TEXT UNIQUE,
      client_id TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      membership_id INTEGER,
      clinic_id INTEGER,
      scope TEXT NOT NULL,
      expires_at DATETIME NOT NULL,
      revoked_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_oauth_auth_codes_hash ON oauth_auth_codes(code_hash);
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_access ON oauth_tokens(access_token_hash);
    CREATE INDEX IF NOT EXISTS idx_oauth_tokens_refresh ON oauth_tokens(refresh_token_hash);
  `);

  // Seed pre-configured clients. Client secrets are NEVER hardcoded: each secret
  // must be provided through a server-side environment variable. When a secret
  // is not configured the client is stored disabled (is_active = 0) so it cannot
  // be used with a guessable credential.
  const defaultClients = [
    {
      client_id: "grafana-sso-client",
      env: "GRAFANA_SSO_CLIENT_SECRET",
      altEnv: "GRAPHANA_SSO_CLIENT_SECRET",
      name: "Grafana Monitoring SSO",
      redirect_uris: [
        "https://grafana.heew.ru/login/generic_oauth",
        "http://localhost:3002/login/generic_oauth",
        "http://127.0.0.1:3002/login/generic_oauth",
      ],
      allowed_scopes: ["openid", "profile", "email", "crm.roles"],
      is_trusted: 1,
    },
    {
      client_id: "heew-backoffice",
      env: "BACKOFFICE_SSO_CLIENT_SECRET",
      name: "Heew Backoffice SSO",
      redirect_uris: [
        "https://crm.heew.ru/backoffice2",
        "http://localhost:5000/backoffice2",
        "http://127.0.0.1:5000/backoffice2",
      ],
      allowed_scopes: ["openid", "profile", "email", "crm.roles", "crm.clinic"],
      is_trusted: 1,
    },
    {
      client_id: "heew-client-portal",
      env: "PORTAL_SSO_CLIENT_SECRET",
      name: "Heew Client Portal",
      redirect_uris: [
        "https://crm.heew.ru/portal/callback",
        "http://localhost:5173/portal/callback",
        "http://127.0.0.1:5173/portal/callback",
      ],
      allowed_scopes: ["openid", "profile", "email"],
      is_trusted: 1,
    },
  ];

  for (const client of defaultClients) {
    const existing = await db.get("SELECT id FROM oauth_clients WHERE client_id = ?", [client.client_id]);
    const configuredSecret = process.env[client.env] || (client.altEnv ? process.env[client.altEnv] : "") || "";
    const secretHash = configuredSecret ? hashOidcToken(configuredSecret) : "";
    const isActive = configuredSecret ? 1 : 0;
    if (!existing) {
      await db.run(
        `INSERT INTO oauth_clients (client_id, client_secret_hash, name, redirect_uris_json, allowed_scopes_json, is_trusted, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          client.client_id,
          secretHash,
          client.name,
          JSON.stringify(client.redirect_uris),
          JSON.stringify(client.allowed_scopes),
          client.is_trusted,
          isActive,
        ]
      );
    } else if (configuredSecret) {
      await db.run(
        `UPDATE oauth_clients 
         SET client_secret_hash = ?, redirect_uris_json = ?, allowed_scopes_json = ?, is_trusted = ?, is_active = 1
         WHERE client_id = ?`,
        [
          secretHash,
          JSON.stringify(client.redirect_uris),
          JSON.stringify(client.allowed_scopes),
          client.is_trusted,
          client.client_id,
        ]
      );
    }
  }
}

export function verifyPkce(codeVerifier, codeChallenge, method = "S256") {
  if (!codeChallenge) return true; // No PKCE required if client didn't submit challenge
  if (!codeVerifier) return false;

  if (method === "S256") {
    const computed = crypto
      .createHash("sha256")
      .update(codeVerifier)
      .digest("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");
    return computed === codeChallenge;
  }
  return false;
}

export function createOidcService({ db, getSessionFromRequest, withEffectivePermissions, getBaseUrl }) {
  return {
    getDiscovery(req) {
      const issuer = getBaseUrl(req);
      return {
        issuer,
        authorization_endpoint: `${issuer}/api/oauth/authorize`,
        token_endpoint: `${issuer}/api/oauth/token`,
        userinfo_endpoint: `${issuer}/api/oauth/userinfo`,
        jwks_uri: `${issuer}/api/oauth/jwks.json`,
        revocation_endpoint: `${issuer}/api/oauth/revoke`,
        end_session_endpoint: `${issuer}/api/oauth/logout`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        scopes_supported: ["openid", "profile", "email", "crm.roles", "crm.clinic", "offline_access"],
        token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post", "none"],
        claims_supported: [
          "sub",
          "iss",
          "aud",
          "exp",
          "iat",
          "name",
          "email",
          "email_verified",
          "preferred_username",
          "clinic_id",
          "clinic_name",
          "role",
          "crm_roles",
          "permissions",
        ],
        code_challenge_methods_supported: ["S256", "plain"],
      };
    },

    getJwks() {
      return getJwks();
    },

    async authorize(req, res) {
      const {
        client_id,
        redirect_uri,
        response_type = "code",
        scope = "openid",
        state = "",
        code_challenge,
        code_challenge_method = "S256",
        prompt: _prompt,
      } = req.query;

      if (!client_id || !redirect_uri) {
        return res.status(400).json({ error: "invalid_request", error_description: "Missing client_id or redirect_uri" });
      }

      if (response_type !== "code") {
        return res.status(400).json({ error: "unsupported_response_type", error_description: "Only response_type=code is supported" });
      }

      if (code_challenge_method !== "S256") {
        return res.status(400).json({ error: "invalid_request", error_description: "Only code_challenge_method=S256 is supported" });
      }

      const client = await db.get("SELECT * FROM oauth_clients WHERE client_id = ? AND is_active = 1", [client_id]);
      if (!client) {
        return res.status(400).json({ error: "invalid_client", error_description: "Unknown client_id" });
      }

      const allowedUris = JSON.parse(client.redirect_uris_json || "[]");
      const isUriAllowed = allowedUris.includes(redirect_uri);
      if (!isUriAllowed) {
        return res.status(400).json({ error: "invalid_grant", error_description: "redirect_uri is not registered for this client" });
      }

function escapeHtml(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function isGrafanaAuthorized(user) {
  if (!user) return false;
  if (user.role === "super_admin") return true;
  if (Array.isArray(user.crm_roles) && user.crm_roles.includes("super_admin")) return true;
  if (user.role === "tech_support" || user.role === "sre") return true;
  if (Array.isArray(user.crm_roles) && (user.crm_roles.includes("tech_support") || user.crm_roles.includes("sre"))) return true;
  if (Array.isArray(user.permissions) && (
    user.permissions.includes("telemetry.view") ||
    user.permissions.includes("super_admin:all") ||
    user.permissions.includes("system.health.view")
  )) return true;
  return false;
}

function renderSsoLoginPage({ clientName, authorizeUrl }) {
  return `<!DOCTYPE html>
<html lang="ru" class="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Heew CRM | Единая Авторизация SSO</title>
  <style>
    :root {
      --bg: #090a0f;
      --card: #12151f;
      --border: #232738;
      --text: #f1f3f9;
      --muted: #8c93a8;
      --primary: #3b82f6;
      --primary-hover: #2563eb;
      --danger: #ef4444;
      --danger-bg: rgba(239, 68, 68, 0.1);
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    body { background: var(--bg); color: var(--text); display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; width: 100%; max-width: 420px; padding: 32px; box-shadow: 0 20px 40px rgba(0,0,0,0.6); }
    .header { text-align: center; margin-bottom: 24px; }
    .logo { font-size: 22px; font-weight: 800; letter-spacing: -0.5px; color: var(--text); margin-bottom: 8px; }
    .badge { display: inline-block; font-size: 11px; font-family: monospace; font-weight: 700; background: rgba(59, 130, 246, 0.12); color: var(--primary); border: 1px solid rgba(59, 130, 246, 0.3); padding: 4px 12px; border-radius: 9999px; margin-bottom: 12px; }
    .desc { font-size: 13px; color: var(--muted); line-height: 1.4; }
    .client-target { color: var(--text); font-weight: 600; }
    .form-group { margin-bottom: 16px; }
    label { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: var(--muted); margin-bottom: 6px; }
    input { width: 100%; background: #0c0e17; border: 1px solid var(--border); border-radius: 8px; color: var(--text); padding: 12px 14px; font-size: 14px; outline: none; transition: border-color 0.2s; }
    input:focus { border-color: var(--primary); }
    button { width: 100%; background: var(--primary); color: #fff; border: none; border-radius: 8px; padding: 12px; font-size: 14px; font-weight: 600; cursor: pointer; transition: background 0.2s; margin-top: 8px; }
    button:hover { background: var(--primary-hover); }
    button:disabled { opacity: 0.6; cursor: not-allowed; }
    .error-box { background: var(--danger-bg); border: 1px solid rgba(239, 68, 68, 0.3); color: var(--danger); font-size: 12px; padding: 10px; border-radius: 8px; margin-bottom: 16px; display: none; }
    .footer-text { margin-top: 20px; text-align: center; font-size: 11px; color: var(--muted); }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div class="logo">Heew Identity Provider</div>
      <div class="badge">[SSO_AUTHENTICATION]</div>
      <p class="desc">Вход в сервис <span class="client-target">${escapeHtml(clientName)}</span> через единую учетную запись Heew CRM</p>
    </div>

    <div id="error-box" class="error-box"></div>

    <form id="sso-form">
      <div class="form-group">
        <label for="identifier">Email или Логин</label>
        <input type="text" id="identifier" name="identifier" autocomplete="username" required autofocus placeholder="admin@heew.com">
      </div>
      <div class="form-group">
        <label for="password">Пароль</label>
        <input type="password" id="password" name="password" autocomplete="current-password" required placeholder="••••••••">
      </div>
      <button type="submit" id="submit-btn">Войти и продолжить</button>
    </form>

    <div class="footer-text">
      Защищенный шлюз OpenID Connect Core 1.0 &bull; Heew CRM
    </div>
  </div>

  <script>
    const form = document.getElementById("sso-form");
    const errorBox = document.getElementById("error-box");
    const submitBtn = document.getElementById("submit-btn");

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      errorBox.style.display = "none";
      submitBtn.disabled = true;
      submitBtn.innerText = "Авторизация...";

      const identifier = document.getElementById("identifier").value.trim();
      const password = document.getElementById("password").value;

      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ identifier, password }),
        });

        const data = await res.json();
        if (res.ok) {
          submitBtn.innerText = "Успешно! Перенаправление...";
          window.location.href = ${JSON.stringify(authorizeUrl)};
        } else {
          errorBox.innerText = data.error || "Неверный логин или пароль";
          errorBox.style.display = "block";
          submitBtn.disabled = false;
          submitBtn.innerText = "Войти и продолжить";
        }
      } catch (err) {
        errorBox.innerText = "Ошибка соединения с сервером авторизации";
        errorBox.style.display = "block";
        submitBtn.disabled = false;
        submitBtn.innerText = "Войти и продолжить";
      }
    });
  </script>
</body>
</html>`;
}

function renderAccessDeniedPage({ user, clientName, returnTo }) {
  return `<!DOCTYPE html>
<html lang="ru" class="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Heew CRM | Доступ ограничен</title>
  <style>
    :root {
      --bg: #090a0f;
      --card: #12151f;
      --border: #351c1c;
      --text: #f1f3f9;
      --muted: #8c93a8;
      --danger: #ef4444;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    body { background: var(--bg); color: var(--text); display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 16px; width: 100%; max-width: 440px; padding: 32px; text-align: center; box-shadow: 0 20px 40px rgba(0,0,0,0.6); }
    .badge { display: inline-block; font-size: 11px; font-weight: 700; font-family: monospace; background: rgba(239, 68, 68, 0.15); color: var(--danger); border: 1px solid rgba(239, 68, 68, 0.3); padding: 4px 12px; border-radius: 9999px; margin-bottom: 16px; }
    h2 { font-size: 18px; font-weight: 700; margin-bottom: 12px; }
    p { font-size: 13px; color: var(--muted); line-height: 1.5; margin-bottom: 20px; }
    .user-info { background: #0c0e17; border: 1px solid #232738; padding: 12px; border-radius: 8px; font-size: 12px; font-family: monospace; color: #cbd5e1; margin-bottom: 20px; text-align: left; }
    a.btn { display: block; background: #232738; color: #f1f3f9; text-decoration: none; padding: 12px; border-radius: 8px; font-size: 13px; font-weight: 600; transition: background 0.2s; }
    a.btn:hover { background: #2d3248; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">[ACCESS_DENIED]</div>
    <h2>Доступ к ${escapeHtml(clientName)} ограничен</h2>
    <p>Сервис мониторинга и телеметрии доступен исключительно сотрудникам технической поддержки (Tech Support / SRE) и супер-администраторам платформы Heew CRM.</p>
    <div class="user-info">
      <div>Пользователь: <b>${escapeHtml(user.email || user.username || user.name)}</b></div>
      <div>Роль в системе: <b>${escapeHtml(user.role || "Пользователь клиники")}</b></div>
    </div>
    <a href="/api/auth/logout?return_to=${encodeURIComponent(returnTo)}" class="btn">Выйти и сменить учетную запись</a>
  </div>
</body>
</html>`;
}

      const session = await getSessionFromRequest(req);
      if (!session) {
        if (req.accepts("html") && !req.xhr) {
          return res.send(
            renderSsoLoginPage({
              clientName: client.name || client_id,
              authorizeUrl: req.originalUrl || req.url,
            })
          );
        }
        return res.status(401).json({ error: "login_required", error_description: "User is not authenticated in Heew CRM" });
      }

      // Check role/permissions for client (Grafana: only tech support & super admin)
      const effectiveUser = await withEffectivePermissions(session);
      if (client_id === "grafana-sso-client" && !isGrafanaAuthorized(effectiveUser)) {
        if (req.accepts("html") && !req.xhr) {
          return res.status(403).send(
            renderAccessDeniedPage({
              user: effectiveUser,
              clientName: client.name || "Grafana Monitoring",
              returnTo: req.originalUrl || req.url,
            })
          );
        }
        return res.status(403).json({
          error: "access_denied",
          error_description: "Доступ к Grafana разрешен только сотрудникам техподдержки и супер-администраторам",
        });
      }

      // Generate Authorization Code
      const rawCode = `code_${crypto.randomBytes(24).toString("hex")}`;
      const codeHash = hashOidcToken(rawCode);
      const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString(); // 5 minutes TTL

      await db.run(
        `INSERT INTO oauth_auth_codes (code_hash, client_id, account_id, membership_id, clinic_id, redirect_uri, scope, code_challenge, code_challenge_method, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          codeHash,
          client_id,
          session.account_id,
          session.membership_id || null,
          session.clinic_id || null,
          redirect_uri,
          scope,
          code_challenge || null,
          code_challenge_method || null,
          expiresAt,
        ]
      );

      const targetUrl = new URL(redirect_uri);
      targetUrl.searchParams.set("code", rawCode);
      if (state) targetUrl.searchParams.set("state", state);

      return res.redirect(targetUrl.toString());
    },

    async token(req, res) {
      let {
        grant_type,
        code,
        redirect_uri,
        client_id,
        client_secret,
        code_verifier,
        refresh_token,
      } = req.body;

      // Also check HTTP Basic Auth header for client_id:client_secret
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Basic ")) {
        const credentials = Buffer.from(authHeader.slice(6), "base64").toString("utf8").split(":");
        if (credentials.length === 2) {
          client_id = credentials[0];
          client_secret = credentials[1];
        }
      }

      if (!client_id) {
        return res.status(400).json({ error: "invalid_client", error_description: "Missing client_id" });
      }

      const client = await db.get("SELECT * FROM oauth_clients WHERE client_id = ? AND is_active = 1", [client_id]);
      if (!client) {
        return res.status(401).json({ error: "invalid_client", error_description: "Client not found or inactive" });
      }

      // Trusted (confidential) clients MUST present a valid client_secret.
      // Clients without a configured secret are rejected outright.
      if (!client.client_secret_hash || client.client_secret_hash === "") {
        return res.status(401).json({ error: "invalid_client", error_description: "Client has no configured secret" });
      }
      if (!client_secret) {
        return res.status(401).json({ error: "invalid_client", error_description: "client_secret is required" });
      }
      const secretHash = hashOidcToken(client_secret);
      const expectedHash = Buffer.from(client.client_secret_hash, "hex");
      const providedHash = Buffer.from(secretHash, "hex");
      const safeEqual =
        expectedHash.length === providedHash.length &&
        crypto.timingSafeEqual(expectedHash, providedHash);
      if (!safeEqual) {
        return res.status(401).json({ error: "invalid_client", error_description: "Invalid client_secret" });
      }

      const issuer = getBaseUrl(req);

      if (grant_type === "authorization_code") {
        if (!code) {
          return res.status(400).json({ error: "invalid_request", error_description: "Missing authorization code" });
        }

        const codeHash = hashOidcToken(code);
        const authCodeRecord = await db.get(
          `SELECT * FROM oauth_auth_codes 
           WHERE code_hash = ? AND client_id = ? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP`,
          [codeHash, client_id]
        );

        if (!authCodeRecord) {
          return res.status(400).json({ error: "invalid_grant", error_description: "Authorization code invalid, expired, or already used" });
        }

        // Validate redirect_uri match if specified
        if (redirect_uri && redirect_uri !== authCodeRecord.redirect_uri) {
          return res.status(400).json({ error: "invalid_grant", error_description: "redirect_uri mismatch" });
        }

        // Validate PKCE if challenge exists
        if (authCodeRecord.code_challenge) {
          const pkceValid = verifyPkce(code_verifier, authCodeRecord.code_challenge, authCodeRecord.code_challenge_method);
          if (!pkceValid) {
            return res.status(400).json({ error: "invalid_grant", error_description: "PKCE verification failed" });
          }
        }

        // Mark code as used
        await db.run("UPDATE oauth_auth_codes SET used_at = CURRENT_TIMESTAMP WHERE id = ?", [authCodeRecord.id]);

        // Load account and membership details
        const account = await db.get("SELECT id, name, email, is_banned FROM accounts WHERE id = ?", [authCodeRecord.account_id]);
        let membership = null;
        if (authCodeRecord.membership_id) {
          membership = await db.get("SELECT id, clinic_id, role, username, is_banned FROM memberships WHERE id = ?", [authCodeRecord.membership_id]);
        }

        if (!account || account.is_banned === 1 || (membership && membership.is_banned === 1)) {
          return res.status(403).json({ error: "access_denied", error_description: "User account or membership is banned" });
        }

        // Issue Access Token & Refresh Token
        const rawAccessToken = `at_${crypto.randomBytes(32).toString("hex")}`;
        const rawRefreshToken = `rt_${crypto.randomBytes(32).toString("hex")}`;
        const accessHash = hashOidcToken(rawAccessToken);
        const refreshHash = hashOidcToken(rawRefreshToken);
        const tokenExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString(); // 1 hour

        await db.run(
          `INSERT INTO oauth_tokens (access_token_hash, refresh_token_hash, client_id, account_id, membership_id, clinic_id, scope, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            accessHash,
            refreshHash,
            client_id,
            account.id,
            membership?.id || null,
            authCodeRecord.clinic_id || null,
            authCodeRecord.scope,
            tokenExpiresAt,
          ]
        );

        const effectiveUser = await withEffectivePermissions({
          account_id: account.id,
          membership_id: membership?.id,
          clinic_id: authCodeRecord.clinic_id,
          role: membership?.role || "viewer",
        });

        const effectivePermissions = effectiveUser.permissions || [];
        const crmRoles = effectiveUser.clinic_roles || [];
        if (effectiveUser.role && !crmRoles.includes(effectiveUser.role)) {
          crmRoles.push(effectiveUser.role);
        }

        // Sign ID Token JWT
        const idToken = signIdToken(
          {
            sub: String(account.id),
            name: account.name,
            email: account.email,
            email_verified: true,
            preferred_username: membership?.username || account.name || account.email,
            clinic_id: authCodeRecord.clinic_id || null,
            role: effectiveUser.role || "viewer",
            crm_roles: crmRoles,
            permissions: effectivePermissions,
          },
          issuer,
          client_id
        );

        return res.json({
          access_token: rawAccessToken,
          token_type: "Bearer",
          expires_in: 3600,
          refresh_token: rawRefreshToken,
          id_token: idToken,
          scope: authCodeRecord.scope,
        });
      }

      if (grant_type === "refresh_token") {
        if (!refresh_token) {
          return res.status(400).json({ error: "invalid_request", error_description: "Missing refresh_token" });
        }

        const refreshHash = hashOidcToken(refresh_token);
        const existingToken = await db.get(
          `SELECT * FROM oauth_tokens 
           WHERE refresh_token_hash = ? AND client_id = ? AND revoked_at IS NULL`,
          [refreshHash, client_id]
        );

        if (!existingToken) {
          return res.status(400).json({ error: "invalid_grant", error_description: "Invalid or revoked refresh token" });
        }

        // Revoke old token
        await db.run("UPDATE oauth_tokens SET revoked_at = CURRENT_TIMESTAMP WHERE id = ?", [existingToken.id]);

        // Issue new rotated tokens
        const rawNewAccessToken = `at_${crypto.randomBytes(32).toString("hex")}`;
        const rawNewRefreshToken = `rt_${crypto.randomBytes(32).toString("hex")}`;
        const newAccessHash = hashOidcToken(rawNewAccessToken);
        const newRefreshHash = hashOidcToken(rawNewRefreshToken);
        const tokenExpiresAt = new Date(Date.now() + 3600 * 1000).toISOString();

        await db.run(
          `INSERT INTO oauth_tokens (access_token_hash, refresh_token_hash, client_id, account_id, membership_id, clinic_id, scope, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newAccessHash,
            newRefreshHash,
            client_id,
            existingToken.account_id,
            existingToken.membership_id,
            existingToken.clinic_id,
            existingToken.scope,
            tokenExpiresAt,
          ]
        );

        const account = await db.get("SELECT id, name, email FROM accounts WHERE id = ?", [existingToken.account_id]);
        let membership = null;
        if (existingToken.membership_id) {
          membership = await db.get("SELECT id, role, username FROM memberships WHERE id = ?", [existingToken.membership_id]);
        }

        const idToken = signIdToken(
          {
            sub: String(account.id),
            name: account?.name || "",
            email: account?.email || "",
            email_verified: true,
            preferred_username: membership?.username || account?.name || "",
            clinic_id: existingToken.clinic_id,
            role: membership?.role || "viewer",
            crm_roles: [membership?.role || "viewer"],
          },
          issuer,
          client_id
        );

        return res.json({
          access_token: rawNewAccessToken,
          token_type: "Bearer",
          expires_in: 3600,
          refresh_token: rawNewRefreshToken,
          id_token: idToken,
          scope: existingToken.scope,
        });
      }

      return res.status(400).json({ error: "unsupported_grant_type", error_description: "Supported: authorization_code, refresh_token" });
    },

    async userInfo(req, res) {
      const authHeader = req.headers.authorization || "";
      let rawToken = "";
      if (authHeader.startsWith("Bearer ")) {
        rawToken = authHeader.slice(7).trim();
      } else if (req.query.access_token) {
        rawToken = req.query.access_token;
      }

      if (!rawToken) {
        return res.status(401).json({ error: "unauthorized", error_description: "Missing Bearer access token" });
      }

      const accessHash = hashOidcToken(rawToken);
      const tokenRecord = await db.get(
        `SELECT * FROM oauth_tokens 
         WHERE access_token_hash = ? AND revoked_at IS NULL AND expires_at > CURRENT_TIMESTAMP`,
        [accessHash]
      );

      if (!tokenRecord) {
        return res.status(401).json({ error: "invalid_token", error_description: "Token is invalid, expired, or revoked" });
      }

      const account = await db.get("SELECT id, name, email, is_banned, avatar_data_url FROM accounts WHERE id = ?", [tokenRecord.account_id]);
      if (!account || account.is_banned === 1) {
        return res.status(403).json({ error: "access_denied", error_description: "User account is inactive" });
      }

      let membership = null;
      let clinic = null;
      if (tokenRecord.membership_id) {
        membership = await db.get("SELECT id, clinic_id, role, username, is_banned FROM memberships WHERE id = ?", [tokenRecord.membership_id]);
        if (membership?.clinic_id) {
          clinic = await db.get("SELECT id, name, subdomain FROM clinics WHERE id = ?", [membership.clinic_id]);
        }
      }

      let effectivePermissions = [];
      let crmRoles = [];
      let primaryRole = "viewer";

      if (membership) {
        const fullUser = await withEffectivePermissions({
          account_id: account.id,
          membership_id: membership.id,
          role: membership.role,
          clinic_id: membership.clinic_id,
        });
        effectivePermissions = fullUser?.permissions || [];
        crmRoles = fullUser?.clinic_roles || [membership.role];
        primaryRole = membership.role;
      } else {
        const superMembership = await db.get("SELECT role FROM memberships WHERE account_id = ? AND role IN ('super_admin', 'tech_support_l1', 'tech_support_l2', 'tech_support_l3')", [account.id]);
        if (superMembership) {
          primaryRole = superMembership.role;
          crmRoles = [superMembership.role];
          effectivePermissions = ["super_admin:all", "telemetry.view", "system.health.view"];
        }
      }

      if (primaryRole && !crmRoles.includes(primaryRole)) {
        crmRoles.push(primaryRole);
      }

      const isSuperAdmin = primaryRole === "super_admin" || crmRoles.includes("super_admin") || primaryRole === "tech_support_l3" || crmRoles.includes("tech_support_l3");
      const isTechSupport = primaryRole === "tech_support" || primaryRole?.startsWith("tech_support") || crmRoles.some(r => r === "tech_support" || r.startsWith("tech_support")) || primaryRole === "sre" || crmRoles.includes("sre");
      const grafanaRole = isSuperAdmin ? "Admin" : (isTechSupport ? "Editor" : "Viewer");

      return res.json({
        sub: String(account.id),
        name: account.name || "",
        email: account.email || "",
        email_verified: true,
        picture: account.avatar_data_url || null,
        preferred_username: membership?.username || account.email || account.name,
        clinic_id: tokenRecord.clinic_id || null,
        clinic_name: clinic?.name || null,
        clinic_subdomain: clinic?.subdomain || null,
        role: primaryRole,
        crm_roles: crmRoles,
        permissions: effectivePermissions,
        grafana_role: grafanaRole,
        is_grafana_admin: isSuperAdmin,
      });
    },

    async revoke(req, res) {
      const { token } = req.body;
      if (!token) {
        return res.status(400).json({ error: "invalid_request", error_description: "Missing token parameter" });
      }

      const tokenHash = hashOidcToken(token);
      await db.run(
        `UPDATE oauth_tokens 
         SET revoked_at = CURRENT_TIMESTAMP 
         WHERE access_token_hash = ? OR refresh_token_hash = ?`,
        [tokenHash, tokenHash]
      );

      return res.status(200).json({ ok: true, message: "Token successfully revoked" });
    },

    async logout(req, res) {
      const { post_logout_redirect_uri } = req.query;
      // Clear session cookie in CRM
      res.clearCookie("crm_session");
      res.clearCookie("heew_session");

      if (post_logout_redirect_uri) {
        return res.redirect(post_logout_redirect_uri);
      }
      return res.json({ ok: true, message: "Logged out from SSO" });
    },
  };
}
