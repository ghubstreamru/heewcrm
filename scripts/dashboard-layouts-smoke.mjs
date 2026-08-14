import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-dashboard-layouts-"));
const port = 5311;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "development", HEEW_DEMO_MODE: "" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
const json = (body, method = "POST") => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function waitForServer() {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

async function registerOwner(email, subdomain) {
  const result = await request("/api/auth/register-owner", json({
    name: `Owner ${subdomain}`, phone: "+7 900 000-00-01", email,
    clinicName: `Clinic ${subdomain}`, city: "Москва", address: "Test", staffSize: "1-5", subdomain,
  }));
  if (result.response.status !== 201) throw new Error(`Registration failed: ${JSON.stringify(result.body)}`);
  return result.body;
}

async function login(identifier, password) {
  const result = await request("/api/auth/login", json({ identifier, password }));
  if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}

const layout = {
  version: 1,
  widgets: [{ instanceId: "summary-1", widgetId: "overview", width: "full", height: "regular", version: 1 }],
};

try {
  await waitForServer();
  const ownerA = await registerOwner("dashboard-a@example.test", "dashboard-a");
  const ownerB = await registerOwner("dashboard-b@example.test", "dashboard-b");
  const ownerCookie = await login(ownerA.email, ownerA.password);
  const otherTenantCookie = await login(ownerB.email, ownerB.password);

  const db = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  const clinic = await db.get("SELECT id FROM clinics WHERE subdomain='dashboard-a'");
  const ownerMembership = await db.get("SELECT id FROM memberships WHERE clinic_id=? AND role='clinic_owner'", [clinic.id]);
  const password = "Dashboard-layout-test-1";
  const passwordHash = await bcrypt.hash(password, 4);
  const managerAccount = await db.run("INSERT INTO accounts (username,email,password_hash,name) VALUES (?,?,?,?)", ["dashboard-manager", "dashboard-manager@example.test", passwordHash, "Manager"]);
  const managerMembership = await db.run("INSERT INTO memberships (account_id,clinic_id,username,role) VALUES (?,?,?,'clinic_owner')", [managerAccount.lastID, clinic.id, "dashboard-manager"]);
  await db.run(`INSERT INTO membership_role_assignments (membership_id,role_id)
                SELECT ?,role_id FROM membership_role_assignments WHERE membership_id=?`, [managerMembership.lastID, ownerMembership.id]);
  const doctorAccount = await db.run("INSERT INTO accounts (username,email,password_hash,name) VALUES (?,?,?,?)", ["dashboard-doctor", "dashboard-doctor@example.test", passwordHash, "Doctor"]);
  await db.run("INSERT INTO memberships (account_id,clinic_id,username,role) VALUES (?,?,?,'doctor')", [doctorAccount.lastID, clinic.id, "dashboard-doctor"]);
  await db.close();

  const managerCookie = await login("dashboard-manager@example.test", password);
  const doctorCookie = await login("dashboard-doctor@example.test", password);
  const shared = await request("/api/owner/dashboard/layouts", json({ title: "Общий", visibility: "shared", position: 0, layout }), ownerCookie);
  const personal = await request("/api/owner/dashboard/layouts", json({ title: "Личный", visibility: "personal", position: 1, layout }), ownerCookie);
  if (shared.response.status !== 201 || personal.response.status !== 201) throw new Error("Dashboard creation failed");

  const managerList = await request("/api/owner/dashboard/layouts", {}, managerCookie);
  if (!managerList.response.ok || managerList.body.items.length !== 1 || managerList.body.items[0].id !== shared.body.item.id)
    throw new Error(`Personal visibility leaked: ${JSON.stringify(managerList.body)}`);

  const favorite = await request(`/api/owner/dashboard/layouts/${shared.body.item.id}/favorite`, json({ favorite: true }, "PUT"), managerCookie);
  if (!favorite.response.ok) throw new Error("Favorite update failed");
  const managerFavorite = await request("/api/owner/dashboard/layouts", {}, managerCookie);
  const ownerList = await request("/api/owner/dashboard/layouts", {}, ownerCookie);
  if (!managerFavorite.body.items[0].favorite || ownerList.body.items.find((item) => item.id === shared.body.item.id)?.favorite)
    throw new Error("Favorite is not membership-scoped");

  const hideForeignShared = await request(`/api/owner/dashboard/layouts/${shared.body.item.id}`, json({ title: "Hidden", visibility: "personal", position: 0, layout }, "PUT"), managerCookie);
  if (hideForeignShared.response.status !== 403) throw new Error(`Foreign shared dashboard was hidden: ${hideForeignShared.response.status}`);
  const tenantEscape = await request(`/api/owner/dashboard/layouts/${shared.body.item.id}`, json({ title: "Escape", visibility: "shared", position: 0, layout }, "PUT"), otherTenantCookie);
  if (tenantEscape.response.status !== 404) throw new Error(`Cross-tenant update was not blocked: ${tenantEscape.response.status}`);
  const forbidden = await request("/api/owner/dashboard/layouts", {}, doctorCookie);
  if (forbidden.response.status !== 403) throw new Error(`Permission check failed: ${forbidden.response.status}`);

  const auditDb = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  const audit = await auditDb.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type='dashboard_tab'", [clinic.id]);
  await auditDb.close();
  if (audit.count < 3) throw new Error("Dashboard changes were not audited");
  console.log("Dashboard layouts smoke passed: shared visibility, personal isolation, favorites, permissions and tenant guards are correct.");
} finally {
  server.kill();
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 2000))]);
  await rm(tempDir, { recursive: true, force: true });
}
