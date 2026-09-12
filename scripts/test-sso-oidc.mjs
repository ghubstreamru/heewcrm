import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { initializeTestDatabase } from "./test-fixture.mjs";

const projectRoot = path.resolve(import.meta.dirname, "..");
const testDir = await mkdtemp(path.join(os.tmpdir(), "heew-sso-smoke-"));
const databasePath = path.join(testDir, "database.sqlite");
await initializeTestDatabase({
  projectRoot,
  databasePath,
  sourceDatabase: process.env.SSO_TEST_DATABASE,
});
const port = 5541;
const BASE_URL = process.env.CRM_TEST_URL || `http://127.0.0.1:${port}`;
const GRAFANA_SSO_CLIENT_SECRET = process.env.GRAFANA_SSO_CLIENT_SECRET || crypto.randomBytes(32).toString("hex");
const server = process.env.CRM_TEST_URL ? null : spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: testDir,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "test",
    DATABASE_PATH: databasePath,
    GRAFANA_SSO_CLIENT_SECRET,
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let serverError = "";
server?.stderr.on("data", (chunk) => { serverError += chunk.toString(); });

if (server) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try {
      if ((await fetch(`${BASE_URL}/api/settings`)).ok) break;
    } catch { /* starting */ }
    if (attempt === 299) throw new Error(`SSO test server did not start: ${serverError}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function base64UrlEncode(buffer) {
  return buffer
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function generatePkce() {
  const verifier = base64UrlEncode(crypto.randomBytes(32));
  const challenge = base64UrlEncode(
    crypto.createHash("sha256").update(verifier).digest()
  );
  return { verifier, challenge };
}

async function runSsoTests() {
  console.log("=== ЗАПУСК E2E ТЕСТОВ SSO / OAUTH 2.0 / OPENID CONNECT ===");

  // 1. OIDC Discovery Document
  console.log("1. Проверка Discovery эндпоинта (GET /.well-known/openid-configuration)...");
  const discRes = await fetch(`${BASE_URL}/.well-known/openid-configuration`);
  assert.equal(discRes.status, 200, "Discovery must return 200 OK");
  const disc = await discRes.json();
  assert.ok(disc.issuer, "Issuer must be defined");
  assert.ok(disc.authorization_endpoint.includes("/api/oauth/authorize"));
  assert.ok(disc.token_endpoint.includes("/api/oauth/token"));
  assert.ok(disc.userinfo_endpoint.includes("/api/oauth/userinfo"));
  assert.ok(disc.jwks_uri.includes("/api/oauth/jwks.json"));
  assert.ok(disc.scopes_supported.includes("openid"));
  assert.ok(disc.scopes_supported.includes("crm.roles"));
  assert.ok(disc.code_challenge_methods_supported.includes("S256"));
  console.log(`   ✓ Discovery валиден. Issuer: ${disc.issuer}`);

  // 2. JWKS Public Keys
  console.log("2. Проверка JWKS публичных ключей (GET /api/oauth/jwks.json)...");
  const jwksRes = await fetch(`${BASE_URL}/api/oauth/jwks.json`);
  assert.equal(jwksRes.status, 200);
  const jwks = await jwksRes.json();
  assert.ok(Array.isArray(jwks.keys) && jwks.keys.length > 0, "JWKS must contain at least one key");
  assert.equal(jwks.keys[0].kty, "RSA");
  assert.equal(jwks.keys[0].alg, "RS256");
  assert.ok(jwks.keys[0].n && jwks.keys[0].e, "RSA key modulus and exponent must be present");
  console.log(`   ✓ JWKS ключи валидны. Key ID: ${jwks.keys[0].kid}`);

  // 3. Форма логина SSO для неаутентифицированного пользователя
  console.log("3. Проверка брендированной HTML-страницы SSO логина при отсутствии сессии...");
  const unauthAuthRes = await fetch(
    `${BASE_URL}/api/oauth/authorize?client_id=grafana-sso-client&redirect_uri=https://grafana.heew.ru/login/generic_oauth&response_type=code`,
    { headers: { Accept: "text/html,application/xhtml+xml" } }
  );
  assert.equal(unauthAuthRes.status, 200, "Unauthenticated HTML request must render SSO Login page");
  const loginHtml = await unauthAuthRes.text();
  assert.ok(loginHtml.includes("[SSO_AUTHENTICATION]"), "SSO login badge must be present");
  assert.ok(loginHtml.includes("Grafana Monitoring"), "Target client name must be present");
  assert.ok(loginHtml.includes("sso-form"), "SSO login form must be present");
  console.log("   ✓ Встроенная HTML-форма SSO авторизации отображается корректно");

  // 4. Проверка запрета доступа к Grafana обычным сотрудникам клиники (врач)
  console.log("4. Проверка защиты Grafana от неавторизованных ролей (врач)...");
  const doctorLoginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: "anna@ibolit.ru", password: "doctor123", subdomain: "myclinic" }),
  });
  assert.equal(doctorLoginRes.status, 200, "Doctor login must succeed");
  const doctorCookie = (doctorLoginRes.headers.get("set-cookie") || "").split(";")[0];

  const doctorGrafanaRes = await fetch(
    `${BASE_URL}/api/oauth/authorize?client_id=grafana-sso-client&redirect_uri=https://grafana.heew.ru/login/generic_oauth&response_type=code`,
    {
      headers: { Cookie: doctorCookie, Accept: "text/html" },
      redirect: "manual",
    }
  );
  assert.equal(doctorGrafanaRes.status, 403, "Doctor must be forbidden from accessing Grafana");
  const deniedHtml = await doctorGrafanaRes.text();
  assert.ok(deniedHtml.includes("[ACCESS_DENIED]"), "Access denied badge must be shown to doctor");
  console.log("   ✓ Обычный сотрудник клиники корректно заблокирован от входа в Grafana (403)");

  // 5. Авторизация Super Admin в Heew CRM
  console.log("5. Аутентификация Super Admin в CRM...");
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: "admin@heew.ru", password: "admin123" }),
  });
  assert.equal(loginRes.status, 200, "Admin login must succeed");
  const adminCookie = (loginRes.headers.get("set-cookie") || "").split(";")[0];
  assert.ok(adminCookie, "Session cookie must be returned");
  console.log("   ✓ Сессионная кука администратора получена");

  // 6. SSO Authorize Flow с PKCE для Super Admin (Grafana Client)
  console.log("6. Запуск Authorize Flow с PKCE для Super Admin (grafana-sso-client)...");
  const { verifier, challenge } = generatePkce();
  const state = "state_random_xyz_789";
  const redirectUri = "https://grafana.heew.ru/login/generic_oauth";

  const authUrl = new URL(`${BASE_URL}/api/oauth/authorize`);
  authUrl.searchParams.set("client_id", "grafana-sso-client");
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("scope", "openid profile email crm.roles");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  const authorizeRes = await fetch(authUrl.toString(), {
    method: "GET",
    headers: { Cookie: adminCookie },
    redirect: "manual",
  });

  assert.equal(authorizeRes.status, 302, "Authorize must return HTTP 302 Redirect");
  const location = authorizeRes.headers.get("location");
  assert.ok(location, "Location header must be present");
  const redirectParams = new URL(location).searchParams;
  const authCode = redirectParams.get("code");
  const returnedState = redirectParams.get("state");

  assert.ok(authCode && authCode.startsWith("code_"), "Authorization code must be generated");
  assert.equal(returnedState, state, "State must match");
  console.log(`   ✓ Получен Authorization Code: ${authCode.slice(0, 16)}...`);

  // 7. Обмен Authorization Code на Tokens (POST /api/oauth/token)
  console.log("7. Обмен Authorization Code на Access, Refresh и ID токены...");
  const tokenRes = await fetch(`${BASE_URL}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: "grafana-sso-client",
      client_secret: GRAFANA_SSO_CLIENT_SECRET,
      code: authCode,
      redirect_uri: redirectUri,
      code_verifier: verifier,
    }),
  });

  assert.equal(tokenRes.status, 200, "Token exchange must return 200 OK");
  const tokens = await tokenRes.json();
  assert.ok(tokens.access_token && tokens.access_token.startsWith("at_"));
  assert.ok(tokens.refresh_token && tokens.refresh_token.startsWith("rt_"));
  assert.ok(tokens.id_token && tokens.id_token.split(".").length === 3);
  assert.equal(tokens.token_type, "Bearer");
  assert.equal(tokens.expires_in, 3600);
  console.log(`   ✓ Access Token выдан: ${tokens.access_token.slice(0, 16)}...`);
  console.log(`   ✓ Refresh Token выдан: ${tokens.refresh_token.slice(0, 16)}...`);
  console.log(`   ✓ ID Token (RS256 JWT) сформирован`);

  // 8. Запрос UserInfo эндпоинта (GET /api/oauth/userinfo)
  console.log("8. Проверка UserInfo эндпоинта по Bearer токену...");
  const userinfoRes = await fetch(`${BASE_URL}/api/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
  });
  assert.equal(userinfoRes.status, 200);
  const userinfo = await userinfoRes.json();
  assert.ok(userinfo.sub, "Subject (sub) must be present");
  assert.ok(userinfo.email, "Email must be present");
  assert.ok(Array.isArray(userinfo.crm_roles), "crm_roles must be an array");
  assert.ok(userinfo.crm_roles.includes("super_admin"), "Super admin role must be present in crm_roles");
  console.log(`   ✓ UserInfo подтвержден: sub=${userinfo.sub}, email=${userinfo.email}, roles=${userinfo.crm_roles.join(",")}`);

  // 9. Ротация Refresh токена
  console.log("9. Проверка ротации Refresh Token...");
  const refreshRes = await fetch(`${BASE_URL}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: "grafana-sso-client",
      client_secret: GRAFANA_SSO_CLIENT_SECRET,
      refresh_token: tokens.refresh_token,
    }),
  });
  assert.equal(refreshRes.status, 200);
  const refreshedTokens = await refreshRes.json();
  assert.ok(refreshedTokens.access_token);
  assert.ok(refreshedTokens.refresh_token);
  assert.notEqual(refreshedTokens.access_token, tokens.access_token, "New access token must be generated");
  assert.notEqual(refreshedTokens.refresh_token, tokens.refresh_token, "Refresh token must be rotated");
  console.log("   ✓ Refresh Token успешно обновлен с одноразовой ротацией");

  // Проверка запрета повторного использования старого refresh токена
  const replayRes = await fetch(`${BASE_URL}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: "grafana-sso-client",
      client_secret: GRAFANA_SSO_CLIENT_SECRET,
      refresh_token: tokens.refresh_token, // Старый токен
    }),
  });
  assert.equal(replayRes.status, 400, "Replaying revoked refresh token must be rejected");
  console.log("   ✓ Защита от повторного использования отозванного refresh токена подтверждена");

  // 10. Отзыв токена (RFC 7009 Revocation)
  console.log("10. Проверка отзыва токена (POST /api/oauth/revoke)...");
  const revokeRes = await fetch(`${BASE_URL}/api/oauth/revoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: refreshedTokens.access_token }),
  });
  assert.equal(revokeRes.status, 200);

  // Проверка, что отозванный токен больше не дает доступа к UserInfo
  const revokedUserinfoRes = await fetch(`${BASE_URL}/api/oauth/userinfo`, {
    headers: { Authorization: `Bearer ${refreshedTokens.access_token}` },
  });
  assert.equal(revokedUserinfoRes.status, 401, "Revoked token must return 401 Unauthorized");
  console.log("   ✓ Токен успешно отозван и доступ заблокирован");

  // 11. Негативные тесты безопасности
  console.log("11. Проверка негативных сценариев безопасности...");
  const badPkceRes = await fetch(`${BASE_URL}/api/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      client_id: "grafana-sso-client",
      client_secret: GRAFANA_SSO_CLIENT_SECRET,
      code: "code_fake_invalid",
      code_verifier: "wrong_verifier",
    }),
  });
  assert.equal(badPkceRes.status, 400);

  const badRedirectRes = await fetch(`${BASE_URL}/api/oauth/authorize?client_id=grafana-sso-client&redirect_uri=https://evil.com/callback&response_type=code`, {
    headers: { Cookie: adminCookie },
  });
  assert.equal(badRedirectRes.status, 400, "Unregistered redirect_uri must be rejected with 400");
  console.log("   ✓ Защита от поддельных Redirect URI и неверных PKCE кодов подтверждена");

  console.log("\nВСЕ ТЕСТЫ SSO / OAUTH 2.0 / OPENID CONNECT УСПЕШНО ПРОЙДЕНЫ [OK]!");
}

try {
  await runSsoTests();
} catch (err) {
  console.error("Ошибка при выполнении тестов SSO:", err);
  process.exitCode = 1;
} finally {
  if (server) {
    server.kill();
    await new Promise((resolve) => server.once("exit", resolve));
  }
  await rm(testDir, { recursive: true, force: true });
}
