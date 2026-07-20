import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-profile-smoke-"));
const databasePath = path.join(tempDir, "database.sqlite");
const port = 5114;
const baseUrl = `http://127.0.0.1:${port}`;
const sourceDatabase = process.env.PROFILE_SMOKE_DATABASE || path.join(projectRoot, "database.sqlite");
await copyFile(sourceDatabase, databasePath);

const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

async function waitForServer() {
  for (let attempt = 0; attempt < 180; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/settings`);
      if (response.ok) return;
    } catch {
      // Startup is still in progress.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Profile test server did not start. ${stderr}`);
}

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

const json = (body, method = "POST") => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function login(identifier, password) {
  const result = await request("/api/auth/login", json({ identifier, password }));
  if (!result.response.ok || result.body.requiresWorkspaceSelection) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}

let checks = 0;
const check = (condition, message) => {
  checks += 1;
  if (!condition) throw new Error(message);
};

try {
  await waitForServer();
  const anonymous = await request("/api/profile");
  check(anonymous.response.status === 401, "Anonymous profile was not rejected");

  const clientCookie = await login("maria@mail.ru", "client123");
  const clientProfile = await request("/api/profile", {}, clientCookie);
  check(clientProfile.response.status === 403, "Client portal membership received employee profile");

  const firstCookie = await login("anna@ibolit.ru", "doctor123");
  const secondCookie = await login("anna@ibolit.ru", "doctor123");
  const profile = await request("/api/profile", {}, firstCookie);
  check(profile.response.ok, `Profile failed: ${JSON.stringify(profile.body)}`);
  check(profile.body.profile.name && profile.body.profile.role.name && profile.body.profile.clinic.name, "Identity DTO is incomplete");
  check(Array.isArray(profile.body.profile.accessAreas) && profile.body.profile.accessAreas.length > 0, "Readable access areas are missing");
  check(profile.body.workday.capabilities.canViewAppointments === true, "Doctor workday permissions were not applied");
  check(!JSON.stringify(profile.body).includes("password_hash") && !JSON.stringify(profile.body).includes("token_hash"), "Secret fields leaked into profile DTO");

  const permissionDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const doctorRole = await permissionDb.get(`SELECT cr.id FROM clinic_roles cr
    JOIN membership_role_assignments mra ON mra.role_id = cr.id
    JOIN memberships m ON m.id = mra.membership_id JOIN accounts a ON a.id = m.account_id
    WHERE a.email = 'anna@ibolit.ru' LIMIT 1`);
  const hiddenPermissions = ["schedules.view", "appointments.view", "tasks.view"];
  await permissionDb.run(`DELETE FROM role_permissions WHERE role_id = ? AND permission IN (${hiddenPermissions.map(() => "?").join(",")})`, [doctorRole.id, ...hiddenPermissions]);
  await permissionDb.close();
  const restrictedProfile = await request("/api/profile", {}, firstCookie);
  check(Object.values(restrictedProfile.body.workday.capabilities).every((value) => value === false), "Restricted role retained profile work capabilities");
  check(restrictedProfile.body.workday.schedule.length === 0 && restrictedProfile.body.workday.appointments.length === 0 && restrictedProfile.body.workday.tasks.length === 0, "Restricted work data leaked into profile DTO");
  const restoreDb = await open({ filename: databasePath, driver: sqlite3.Database });
  for (const permission of hiddenPermissions) await restoreDb.run("INSERT OR IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)", [doctorRole.id, permission]);
  await restoreDb.close();

  const originalName = profile.body.profile.name;
  const injection = await request("/api/profile", json({ name: "Injected", accountId: 999 }, "PATCH"), firstCookie);
  check(injection.response.status === 400, "Profile accepted account or membership identity from body");
  const afterInjection = await request("/api/profile", {}, firstCookie);
  check(afterInjection.body.profile.name === originalName, "Rejected identity injection changed profile");

  const svg = await request("/api/profile", json({ avatarDataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" }, "PATCH"), firstCookie);
  check(svg.response.status === 400, "SVG avatar was accepted");
  const fakePng = await request("/api/profile", json({ avatarDataUrl: "data:image/png;base64,SGVsbG8=" }, "PATCH"), firstCookie);
  check(fakePng.response.status === 400, "Avatar MIME magic was not validated");

  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const update = await request("/api/profile", json({ name: "Анна Смирнова", avatarDataUrl: png }, "PATCH"), firstCookie);
  check(update.response.ok && update.body.changedFields.includes("name") && update.body.changedFields.includes("avatar"), "Profile update failed");
  const refreshedSession = await request("/api/auth/session", {}, firstCookie);
  check(refreshedSession.body.user.name === "Анна Смирнова" && refreshedSession.body.user.avatarUrl === png, "Session DTO did not refresh profile identity");

  const wrongPassword = await request("/api/profile/change-password", json({ currentPassword: "wrong", newPassword: "NewDoctor123!" }), firstCookie);
  check(wrongPassword.response.status === 403, "Wrong current password was accepted");
  const shortPassword = await request("/api/profile/change-password", json({ currentPassword: "doctor123", newPassword: "short" }), firstCookie);
  check(shortPassword.response.status === 400, "Short new password was accepted");

  const passwordChange = await request("/api/profile/change-password", json({ currentPassword: "doctor123", newPassword: "NewDoctor123!" }), firstCookie);
  check(passwordChange.response.ok && passwordChange.body.revokedSessions >= 1, "Password change did not revoke other sessions");
  const currentStillActive = await request("/api/profile", {}, firstCookie);
  check(currentStillActive.response.ok, "Current session was revoked after password change");
  const otherRevoked = await request("/api/profile", {}, secondCookie);
  check(otherRevoked.response.status === 401, "Other session survived password change");
  const oldLogin = await request("/api/auth/login", json({ identifier: "anna@ibolit.ru", password: "doctor123" }));
  check(oldLogin.response.status === 401, "Old password still works");
  const newLogin = await request("/api/auth/login", json({ identifier: "anna@ibolit.ru", password: "NewDoctor123!" }));
  check(newLogin.response.ok, "New password does not work");

  const revoke = await request("/api/profile/revoke-other-sessions", { method: "POST" }, firstCookie);
  check(revoke.response.ok && revoke.body.revokedSessions >= 1, "Explicit session revoke did not terminate the new login session");

  const auditDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const events = await auditDb.all("SELECT action, payload FROM audit_log WHERE entity_type = 'account_profile' ORDER BY id");
  await auditDb.close();
  check(events.some((event) => event.action === "update"), "Profile update audit is missing");
  check(events.some((event) => event.action === "password_change"), "Password change audit is missing");
  check(events.some((event) => event.action === "sessions_revoke"), "Session revoke audit is missing");
  check(!events.some((event) => /Анна|doctor123|NewDoctor|data:image|password_hash|token_hash/i.test(event.payload)), "Sensitive profile values leaked into audit");

  console.log(JSON.stringify({ ok: true, checks }));
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true });
}
