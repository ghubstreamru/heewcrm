import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-clinic-settings-"));
const databasePath = path.join(temp, "database.sqlite");
await copyFile(process.env.CLINIC_SETTINGS_SMOKE_DATABASE || path.join(root, "database.sqlite"), databasePath);
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const foreignBranch = await fixture.get(
  "SELECT id FROM clinic_branches WHERE subdomain <> 'myclinic' ORDER BY id LIMIT 1",
);
await fixture.close();

const port = 5542;
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

const json = (body, method = "POST") => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${origin}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
async function login(identifier, password) {
  const result = await request("/api/auth/login", json({ identifier, password }));
  if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}
async function wait() {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try { if ((await fetch(`${origin}/api/settings`)).ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}
let checks = 0;
function check(condition, message) { checks += 1; if (!condition) throw new Error(message); }
function ok(result, label) {
  check(result.response.ok, `${label}: ${result.response.status} ${JSON.stringify(result.body)}`);
  return result.body;
}

try {
  await wait();
  const owner = await login("owner@ibolit.ru", "owner123");
  const doctor = await login("anna@ibolit.ru", "doctor123");
  check((await request("/api/branches", json({ name: "Запрещённый" }), doctor)).response.status === 403, "Doctor created branch");
  const initial = ok(await request("/api/branches", {}, doctor), "doctor branch list");
  check(initial.items.length > 0 && initial.items.every((item) => item.status === "active"), "Operational list contains inactive branch");

  const created = ok(await request("/api/branches", json({
    name: "Филиал Smoke",
    city: "Москва",
    address: "ул. Тестовая, 1",
    phone: "+7 900 000-00-00",
    email: "branch@example.test",
  }), owner), "create branch");
  check(created.name === "Филиал Smoke" && created.status === "active", "Created branch DTO is invalid");
  check((await request("/api/branches", json({ name: "филиал smoke" }), owner)).response.status === 409, "Duplicate branch accepted");
  const updated = ok(await request(`/api/branches/${created.id}`, json({
    name: "Филиал Smoke обновлён",
    city: "Москва",
    address: "ул. Новая, 2",
    phone: "+7 900 111-22-33",
    email: "updated@example.test",
  }, "PATCH"), owner), "update branch");
  check(updated.address === "ул. Новая, 2" && updated.email === "updated@example.test", "Branch fields were not updated");
  check((await request(`/api/branches/${created.id}/status`, json({ status: "deactivated" }, "PATCH"), owner)).response.status === 400, "Deactivation without reason accepted");
  ok(await request(`/api/branches/${created.id}/status`, json({ status: "deactivated", reason: "Smoke lifecycle" }, "PATCH"), owner), "deactivate branch");
  const operational = ok(await request("/api/branches", {}, owner), "active branch list");
  check(!operational.items.some((item) => item.id === created.id), "Deactivated branch remains in operational list");
  const managed = ok(await request("/api/branches?includeDeactivated=true", {}, owner), "managed branch list");
  check(managed.items.some((item) => item.id === created.id && item.status === "deactivated"), "Manager cannot see deactivated branch");
  const doctorManaged = ok(await request("/api/branches?includeDeactivated=true", {}, doctor), "doctor managed list");
  check(!doctorManaged.items.some((item) => item.id === created.id), "Doctor bypassed inactive branch filtering");
  check((await request("/api/inpatient/wards", json({ branchId: created.id, name: "Недоступная палата", wardType: "general" }), owner)).response.status === 404, "Inpatient accepted deactivated branch");
  ok(await request(`/api/branches/${created.id}/status`, json({ status: "active" }, "PATCH"), owner), "restore branch");
  const ward = ok(await request("/api/inpatient/wards", json({ branchId: created.id, name: "Палата без кода", wardType: "general" }), owner), "create ward without code");
  check(/^ward_[a-z0-9_]+_[0-9a-f]{8}$/.test(ward.code), "Ward internal code was not generated");
  if (foreignBranch) {
    check((await request(`/api/branches/${foreignBranch.id}`, json({ name: "Чужой филиал" }, "PATCH"), owner)).response.status === 404, "Cross-tenant branch update succeeded");
  }
  const verify = await open({ filename: databasePath, driver: sqlite3.Database });
  const columns = await verify.all("PRAGMA table_info(clinic_branches)");
  const audits = await verify.get(
    "SELECT COUNT(*) count FROM audit_log WHERE entity_type='clinic_branch' AND entity_id=?",
    [String(created.id)],
  );
  await verify.close();
  check(["phone", "email", "updated_at", "deactivated_at"].every((name) => columns.some((column) => column.name === name)), "Branch migration columns are missing");
  check(Number(audits.count) >= 4, "Branch lifecycle audit is incomplete");
  console.log(`Clinic settings smoke passed: ${checks} checks.`);
} finally {
  server.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => server.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);
  await rm(temp, { recursive: true, force: true });
}
