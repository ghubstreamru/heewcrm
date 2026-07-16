import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-feature-flags-smoke-"));
const sourceDatabase = process.env.FEATURE_FLAGS_SMOKE_DATABASE
  || path.join(projectRoot, "database.sqlite");
try {
  await copyFile(sourceDatabase, path.join(tempDir, "database.sqlite"));
} catch (error) {
  if (process.env.FEATURE_FLAGS_SMOKE_DATABASE || error?.code !== "ENOENT") throw error;
}

const port = 5310;
const baseUrl = `http://127.0.0.1:${port}`;
let server;
let stderr = "";

async function startServer(extraEnv = {}) {
  stderr = "";
  server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
    cwd: tempDir,
    env: {
      ...process.env,
      HOST: "127.0.0.1",
      PORT: String(port),
      NODE_ENV: "test",
      ...extraEnv,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      if ((await fetch(`${baseUrl}/api/settings`)).ok) return;
    } catch {
      // Starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Feature flag server did not start: ${stderr}`);
}

async function stopServer() {
  if (!server) return;
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  server = undefined;
}

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}

function json(method, body) {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

async function login(identifier, password) {
  const result = await request(
    "/api/auth/login",
    json("POST", { identifier, password }),
  );
  if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}

const change = (enabled, reason = "Проверка поэтапного rollout") =>
  json("PUT", { enabled, reason, confirm: true });

try {
  await startServer();
  const adminCookie = await login("admin@heew.com", "admin123");
  const ownerCookie = await login("owner@ibolit.ru", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");
  const clientCookie = await login("maria@mail.ru", "client123");

  const initial = await request("/api/feature-flags", {}, ownerCookie);
  if (!initial.response.ok || Object.values(initial.body.flags).some(Boolean)) {
    throw new Error("Feature flags are not disabled by default");
  }
  if (!(await request("/api/feature-flags", {}, doctorCookie)).response.ok) {
    throw new Error("Clinic staff cannot read effective feature flags");
  }
  if ((await request("/api/feature-flags", {}, clientCookie)).response.status !== 403) {
    throw new Error("Client portal can read internal feature flags");
  }
  if (
    (await request("/api/admin/clinics/myclinic/feature-flags", {}, ownerCookie)).response.status
    !== 403
  ) {
    throw new Error("Clinic owner can manage rollout flags");
  }

  const adminInitial = await request(
    "/api/admin/clinics/myclinic/feature-flags",
    {},
    adminCookie,
  );
  if (!adminInitial.response.ok || adminInitial.body.items.length !== 4) {
    throw new Error("Super admin feature flag catalog failed");
  }
  const noConfirmation = await request(
    "/api/admin/clinics/myclinic/feature-flags/metadata_registry_read",
    json("PUT", { enabled: true, reason: "Проверка без подтверждения" }),
    adminCookie,
  );
  if (noConfirmation.response.status !== 400) {
    throw new Error("Feature flag change does not require confirmation");
  }
  const missingDependency = await request(
    "/api/admin/clinics/myclinic/feature-flags/metadata_ui",
    change(true),
    adminCookie,
  );
  if (missingDependency.response.status !== 409) {
    throw new Error("Feature flag dependency was not enforced");
  }

  for (const code of [
    "metadata_registry_read",
    "metadata_shadow_read",
    "metadata_ui",
    "metadata_write",
  ]) {
    const enabled = await request(
      `/api/admin/clinics/myclinic/feature-flags/${code}`,
      change(true),
      adminCookie,
    );
    if (!enabled.response.ok || enabled.body.flags[code] !== true) {
      throw new Error(`Feature flag enable failed: ${code}`);
    }
  }

  const activeForClinic = await request("/api/feature-flags", {}, ownerCookie);
  if (!Object.values(activeForClinic.body.flags).every(Boolean)) {
    throw new Error("Clinic does not receive enabled effective flags");
  }
  const blockedDisable = await request(
    "/api/admin/clinics/myclinic/feature-flags/metadata_registry_read",
    change(false),
    adminCookie,
  );
  if (blockedDisable.response.status !== 409) {
    throw new Error("Active dependent flags did not block disable");
  }

  const secondClinic = await request(
    "/api/users",
    json("POST", {
      username: "feature-owner",
      password: "feature-owner-123",
      role: "clinic_owner",
      name: "Feature Owner",
      email: "feature-owner@heew.test",
      subdomain: "feature-clinic",
    }),
    adminCookie,
  );
  if (!secondClinic.response.ok) throw new Error("Second clinic setup failed");
  const isolated = await request(
    "/api/admin/clinics/feature-clinic/feature-flags",
    {},
    adminCookie,
  );
  if (!isolated.response.ok || Object.values(isolated.body.flags).some(Boolean)) {
    throw new Error("Feature flags leaked between clinics");
  }

  const audit = await request("/api/clinic/audit", {}, ownerCookie);
  if (
    !audit.response.ok
    || !audit.body.items.some(
      (item) => item.entityType === "feature_flag" && item.action === "enable",
    )
  ) {
    throw new Error("Feature flag audit is missing from target clinic");
  }

  await stopServer();
  await startServer({ HEEW_METADATA_KILL_SWITCH: "1" });
  const killed = await request("/api/feature-flags", {}, ownerCookie);
  if (
    !killed.response.ok
    || killed.body.globallyDisabled !== true
    || Object.values(killed.body.flags).some(Boolean)
  ) {
    throw new Error("Global metadata kill switch failed");
  }
  const storedUnderKillSwitch = await request(
    "/api/admin/clinics/myclinic/feature-flags",
    {},
    adminCookie,
  );
  if (
    !storedUnderKillSwitch.response.ok
    || !storedUnderKillSwitch.body.items.every(
      (item) => item.storedEnabled && !item.effectiveEnabled,
    )
  ) {
    throw new Error("Kill switch destroyed stored rollout state");
  }

  console.log(JSON.stringify({ ok: true, checks: 15 }));
} finally {
  await stopServer();
  await rm(tempDir, { recursive: true, force: true });
}
