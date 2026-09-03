import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { open } from "sqlite";
import sqlite3 from "sqlite3";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(
  path.join(os.tmpdir(), "heew-permissions-smoke-"),
);
await copyFile(
  process.env.PERMISSIONS_SMOKE_DATABASE ||
    path.join(projectRoot, "database.sqlite"),
  path.join(tempDir, "database.sqlite"),
);
const port = 5300;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "test",
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
const json = (method, body, headers = {}) => ({
  method,
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body),
});
async function login(identifier, password) {
  const result = await request(
    "/api/auth/login",
    json("POST", { identifier, password }),
  );
  if (!result.response.ok)
    throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}
async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      if ((await fetch(`${baseUrl}/api/settings`)).ok) return;
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

try {
  await waitForServer();
  const ownerCookie = await login("owner@ibolit.ru", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");
  const access = await request("/api/clinic/access", {}, ownerCookie);
  const expectedSystemRoles = [
    "Админы",
    "Ассистенты врачей",
    "Бухгалтер",
    "Врач",
    "Грумер",
    "Лаборант",
    "Регистраторы",
    "Руководитель",
  ];
  if (
    !access.response.ok ||
    access.body.permissionGroups.length !== 8 ||
    !access.body.permissionGroups
      .find((group) => group.id === "billing")
      ?.permissions.some(
        (permission) => permission.id === "billing.payments.create",
      ) ||
    !access.body.permissionGroups
      .find((group) => group.id === "operations")
      ?.permissions.some((permission) => permission.id === "tasks.manage") ||
    !expectedSystemRoles.every((name) =>
      access.body.roles.some(
        (role) => role.name === name && role.isSystem === 1,
      ),
    )
  )
    throw new Error("Owner access settings/system roles failed");
  const ownerRole = access.body.roles.find((role) => role.code === "owner");
  const doctorRole = access.body.roles.find((role) => role.code === "doctor");
  const doctorMember = access.body.members.find(
    (member) => member.email === "anna@ibolit.ru",
  );
  const ownerMember = access.body.members.find(
    (member) => member.legacyRole === "clinic_owner",
  );
  if (!ownerRole || !doctorRole || !doctorMember || !ownerMember)
    throw new Error("System roles or members missing");
  if (
    !Object.values(ownerRole.objectDefaults || {}).every(Boolean) ||
    Object.values(doctorRole.objectDefaults || {}).some(Boolean)
  )
    throw new Error("Safe role object defaults failed");
  const forbiddenAccess = await request("/api/clinic/access", {}, doctorCookie);
  if (forbiddenAccess.response.status !== 403)
    throw new Error("Doctor staff.manage denial failed");
  const ownerDashboard = await request("/api/owner/dashboard", {}, ownerCookie);
  if (!ownerDashboard.response.ok)
    throw new Error("Owner dashboard permission failed");
  const doctorDashboard = await request(
    "/api/owner/dashboard",
    {},
    doctorCookie,
  );
  if (
    doctorDashboard.response.status !== 403 ||
    doctorDashboard.body.permission !== "dashboard.manage"
  )
    throw new Error("Doctor dashboard denial failed");
  const ownerViews = await request("/api/metadata/views", {}, ownerCookie);
  if (!ownerViews.response.ok || !Array.isArray(ownerViews.body.items))
    throw new Error("Owner views.manage access failed");
  const ownerLayoutTargets = await request(
    "/api/metadata/layout-targets",
    {},
    ownerCookie,
  );
  if (
    !ownerLayoutTargets.response.ok ||
    !Array.isArray(ownerLayoutTargets.body.roles) ||
    !Array.isArray(ownerLayoutTargets.body.branches)
  )
    throw new Error("Owner layouts.manage target access failed");
  const doctorLayoutTargets = await request(
    "/api/metadata/layout-targets",
    {},
    doctorCookie,
  );
  if (
    doctorLayoutTargets.response.status !== 403 ||
    doctorLayoutTargets.body.permission !== "layouts.manage"
  )
    throw new Error("Doctor layouts.manage target denial failed");
  const ownerWorkflows = await request("/api/workflows", {}, ownerCookie);
  if (!ownerWorkflows.response.ok || !Array.isArray(ownerWorkflows.body.items))
    throw new Error("Owner workflow.manage read failed");
  const doctorWorkflows = await request("/api/workflows", {}, doctorCookie);
  if (
    doctorWorkflows.response.status !== 403 ||
    doctorWorkflows.body.permission !== "workflow.manage"
  )
    throw new Error("Doctor workflow.manage denial failed");
  const ownerAdvancedWorkflow = await request("/api/workflows/advanced/catalog", {}, ownerCookie);
  if (!ownerAdvancedWorkflow.response.ok || !Array.isArray(ownerAdvancedWorkflow.body.nodes))
    throw new Error("Owner workflow.advanced access failed");
  const doctorAdvancedWorkflow = await request("/api/workflows/advanced/catalog", {}, doctorCookie);
  if (doctorAdvancedWorkflow.response.status !== 403 || doctorAdvancedWorkflow.body.permission !== "workflow.advanced")
    throw new Error("Doctor workflow.advanced denial failed");
  const doctorCopilot = await request("/api/ai/copilot/catalog", {}, doctorCookie);
  if (!doctorCopilot.response.ok || doctorCopilot.body.featureFlags.sidebar !== true)
    throw new Error("Doctor Copilot permission access failed");
  const createdWorkflow = await request(
    "/api/workflows",
    json("POST", {
      code: "permission_smoke_workflow",
      name: "Workflow permission smoke",
      definition: {
        schemaVersion: 1,
        trigger: { type: "manual", config: { scope: "global" } },
        nodes: [
          {
            id: "notify",
            type: "notification",
            name: "Smoke",
            position: { x: 0, y: 0 },
            config: { title: "Smoke", body: "Permission check" },
          },
        ],
        edges: [],
      },
      reason: "Verify workflow owner permission",
    }),
    ownerCookie,
  );
  if (
    createdWorkflow.response.status !== 201 ||
    createdWorkflow.body.workflow?.draftVersion?.number !== 1
  )
    throw new Error(
      `Owner workflow create failed: ${JSON.stringify(createdWorkflow.body)}`,
    );
  const publishedWorkflow = await request(
    `/api/workflows/${createdWorkflow.body.workflow.id}/publish`,
    json("POST", {
      confirm: true,
      reason: "Verify workflow publish lifecycle",
    }),
    ownerCookie,
  );
  if (
    !publishedWorkflow.response.ok ||
    publishedWorkflow.body.workflow?.status !== "published"
  )
    throw new Error(
      `Owner workflow publish failed: ${JSON.stringify(publishedWorkflow.body)}`,
    );
  const ownerRuns = await request("/api/workflow-runs", {}, ownerCookie);
  if (!ownerRuns.response.ok || !Array.isArray(ownerRuns.body.items))
    throw new Error("Owner workflow run log access failed");
  const doctorRuns = await request("/api/workflow-runs", {}, doctorCookie);
  if (
    doctorRuns.response.status !== 403 ||
    doctorRuns.body.permission !== "workflow.manage"
  )
    throw new Error("Doctor workflow run log denial failed");
  const doctorSecrets = await request(
    "/api/workflow-secrets",
    {},
    doctorCookie,
  );
  if (
    doctorSecrets.response.status !== 403 ||
    doctorSecrets.body.permission !== "workflow.manage"
  )
    throw new Error("Doctor workflow vault denial failed");
  const doctorActionsDenied = await request(
    "/api/workflow-actions",
    {},
    doctorCookie,
  );
  if (
    doctorActionsDenied.response.status !== 403 ||
    doctorActionsDenied.body.permission !== "workflow.run"
  )
    throw new Error("Doctor workflow.run denial failed");
  const fixtureDb = await open({
    filename: path.join(tempDir, "database.sqlite"),
    driver: sqlite3.Database,
  });
  const clientObject = await fixtureDb.get(
    `SELECT od.id FROM object_definitions od
     JOIN memberships m ON m.clinic_id = od.clinic_id
     JOIN accounts a ON a.id = m.account_id
     WHERE a.email = 'owner@ibolit.ru' AND m.role = 'clinic_owner'
       AND od.code = 'client' LIMIT 1`,
  );
  const foreignRole = await fixtureDb.get(
    `SELECT cr.id FROM clinic_roles cr
     WHERE cr.clinic_id != (
       SELECT m.clinic_id FROM memberships m JOIN accounts a ON a.id = m.account_id
       WHERE a.email = 'owner@ibolit.ru' AND m.role = 'clinic_owner' LIMIT 1
     ) AND cr.status = 'active' ORDER BY cr.id LIMIT 1`,
  );
  await fixtureDb.run(
    `INSERT OR IGNORE INTO role_permissions (role_id, permission)
     SELECT cr.id, 'workflow.run' FROM clinic_roles cr
     JOIN memberships m ON m.clinic_id = cr.clinic_id
     JOIN accounts a ON a.id = m.account_id
     WHERE a.email = 'owner@ibolit.ru' AND m.role = 'clinic_owner'
       AND cr.code = 'doctor'`,
  );
  await fixtureDb.close();
  const doctorActions = await request(
    "/api/workflow-actions",
    {},
    doctorCookie,
  );
  if (
    !doctorActions.response.ok ||
    !doctorActions.body.items?.some(
      (item) => item.id === createdWorkflow.body.workflow.id,
    )
  )
    throw new Error("Doctor workflow.run action catalog failed");
  const doctorManualRun = await request(
    `/api/workflows/${createdWorkflow.body.workflow.id}/run`,
    json(
      "POST",
      { input: { source: "permission-smoke" } },
      { "Idempotency-Key": randomUUID() },
    ),
    doctorCookie,
  );
  if (doctorManualRun.response.status !== 202 || !doctorManualRun.body.run?.id)
    throw new Error(
      `Doctor workflow.run execution failed: ${JSON.stringify(doctorManualRun.body)}`,
    );
  const doctorRunsStillDenied = await request(
    "/api/workflow-runs",
    {},
    doctorCookie,
  );
  if (
    doctorRunsStillDenied.response.status !== 403 ||
    doctorRunsStillDenied.body.permission !== "workflow.manage"
  )
    throw new Error("workflow.run unexpectedly exposed workflow run logs");
  const foreignRoleDenied = await request(
    `/api/clinic/roles/${foreignRole?.id}`,
    json("PUT", {
      name: "Cross tenant denied",
      permissions: [],
      objectDefaults: { view: true },
    }),
    ownerCookie,
  );
  if (foreignRoleDenied.response.status !== 404)
    throw new Error("Cross-tenant role defaults isolation failed");
  const createdView = await request(
    "/api/metadata/views",
    json("POST", {
      objectId: clientObject?.id,
      type: "table",
      visibility: "shared",
      name: "Клиенты permission smoke",
      icon: "users",
      position: 0,
      reason: "Verify owner metadata view management",
    }),
    ownerCookie,
  );
  if (
    createdView.response.status !== 201 ||
    createdView.body.view?.ownerMembershipId !== ownerMember.id
  )
    throw new Error(
      `Owner view create failed: ${JSON.stringify(createdView.body)}`,
    );
  const doctorViews = await request("/api/metadata/views", {}, doctorCookie);
  if (
    !doctorViews.response.ok ||
    !doctorViews.body.items?.some(
      (view) => view.id === createdView.body.view.id,
    )
  )
    throw new Error("Doctor shared view read failed");
  const doctorSharedCreate = await request(
    "/api/metadata/views",
    json("POST", {
      objectId: clientObject?.id,
      type: "table",
      visibility: "shared",
      name: "Forbidden shared",
      reason: "Negative permission test",
    }),
    doctorCookie,
  );
  if (
    doctorSharedCreate.response.status !== 403 ||
    doctorSharedCreate.body.permission !== "views.manage"
  )
    throw new Error("Doctor shared views.manage denial failed");
  const doctorWorkday = await request("/api/doctor/workday", {}, doctorCookie);
  if (
    !doctorWorkday.response.ok ||
    !Array.isArray(doctorWorkday.body.appointments) ||
    !Array.isArray(doctorWorkday.body.unfinishedRecords) ||
    !Array.isArray(doctorWorkday.body.tasks) ||
    typeof doctorWorkday.body.summary?.activeTasks !== "number"
  )
    throw new Error("Doctor workday access failed");
  const ownerWorkday = await request("/api/doctor/workday", {}, ownerCookie);
  if (ownerWorkday.response.status !== 403)
    throw new Error("Owner doctor workday denial failed");
  const doctorInvoices = await request(
    "/api/billing/invoices",
    {},
    doctorCookie,
  );
  if (
    doctorInvoices.response.status !== 403 ||
    doctorInvoices.body.permission !== "billing.invoices.view"
  )
    throw new Error("Default doctor invoice denial failed");
  const doctorServices = await request("/api/services", {}, doctorCookie);
  if (
    doctorServices.response.status !== 403 ||
    doctorServices.body.permission !== "billing.services.view"
  )
    throw new Error("Default doctor service prices denial failed");
  const created = await request(
    "/api/clinic/roles",
    json("POST", {
      name: "Регистратор smoke",
      description: "Тестовая роль",
      permissions: ["appointments.view"],
      objectDefaults: {
        view: true,
        create: false,
        update: false,
        deactivate: false,
        restore: false,
        destroy: false,
      },
    }),
    ownerCookie,
  );
  if (created.response.status !== 201)
    throw new Error(`Role create failed: ${JSON.stringify(created.body)}`);
  const customRoleId = created.body.id;
  const accessAfterCreate = await request(
    "/api/clinic/access",
    {},
    ownerCookie,
  );
  const customRole = accessAfterCreate.body.roles.find(
    (role) => role.id === customRoleId,
  );
  if (
    !customRole?.objectDefaults?.view ||
    Object.entries(customRole.objectDefaults).some(
      ([key, value]) => key !== "view" && value,
    )
  )
    throw new Error("Custom role object defaults persistence failed");
  const assigned = await request(
    `/api/clinic/members/${doctorMember.id}/role`,
    json("PUT", { roleId: customRoleId }),
    ownerCookie,
  );
  if (!assigned.response.ok) throw new Error("Role assignment failed");
  const appointmentAccess = await request(
    "/api/appointments?from=2026-01-01&to=2026-01-02",
    {},
    doctorCookie,
  );
  if (!appointmentAccess.response.ok)
    throw new Error("Granted appointments.view failed");
  const clientsDenied = await request("/api/clients", {}, doctorCookie);
  if (
    clientsDenied.response.status !== 403 ||
    clientsDenied.body.permission !== "clients.view"
  )
    throw new Error("Missing clients.view denial failed");
  const updated = await request(
    `/api/clinic/roles/${customRoleId}`,
    json("PUT", {
      name: "Регистратор smoke",
      description: "Обновлено",
      permissions: ["appointments.view", "clients.view"],
      objectDefaults: {
        view: true,
        create: true,
        update: true,
        deactivate: true,
        restore: false,
        destroy: false,
      },
    }),
    ownerCookie,
  );
  if (!updated.response.ok) throw new Error("Role update failed");
  const clientsGranted = await request("/api/clients", {}, doctorCookie);
  if (!clientsGranted.response.ok)
    throw new Error("Dynamic clients.view grant failed");
  const ownerRoleProtected = await request(
    `/api/clinic/roles/${ownerRole.id}`,
    json("PUT", { permissions: [], objectDefaults: {} }),
    ownerCookie,
  );
  if (ownerRoleProtected.response.status !== 403)
    throw new Error("Owner permissions protection failed");
  const ownerAssignmentProtected = await request(
    `/api/clinic/members/${ownerMember.id}/role`,
    json("PUT", { roleId: doctorRole.id }),
    ownerCookie,
  );
  if (ownerAssignmentProtected.response.status !== 403)
    throw new Error("Owner role assignment protection failed");

  // Negative check: Creating role with duplicate name must return 409 Conflict, NEVER 500!
  const duplicateRoleRes = await request(
    "/api/clinic/roles",
    json("POST", { name: "Врач", permissions: [] }),
    ownerCookie,
  );
  if (duplicateRoleRes.response.status !== 409)
    throw new Error(`Duplicate role name did not return 409: got ${duplicateRoleRes.response.status}`);

  const assignedArchive = await request(
    `/api/clinic/roles/${customRoleId}`,
    { method: "DELETE" },
    ownerCookie,
  );
  if (assignedArchive.response.status !== 409)
    throw new Error("Assigned role archive protection failed");
  await request(
    `/api/clinic/members/${doctorMember.id}/role`,
    json("PUT", { roleId: doctorRole.id }),
    ownerCookie,
  );
  const archived = await request(
    `/api/clinic/roles/${customRoleId}`,
    { method: "DELETE" },
    ownerCookie,
  );
  if (!archived.response.ok) throw new Error("Role archive failed");
  const audit = await request("/api/clinic/audit", {}, ownerCookie);
  if (
    !audit.response.ok ||
    !audit.body.items.some(
      (item) => item.entityType === "clinic_role" && item.action === "update",
    ) ||
    !audit.body.items.some(
      (item) =>
        item.entityType === "membership" && item.action === "assign_role",
    ) ||
    !audit.body.items.some(
      (item) =>
        item.entityType === "workflow_definition" && item.action === "update",
    )
  )
    throw new Error("Permission audit failed");
  console.log("Permissions smoke passed: 37 checks.");
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true });
}
