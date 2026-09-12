import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-tasks-smoke-"));
const databasePath = path.join(tempDir, "database.sqlite");
await copyFile(process.env.TASKS_SMOKE_DATABASE || path.join(projectRoot, "database.sqlite"), databasePath);
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const medicalContext = await fixture.get(
  `SELECT a.id AS appointment_id, tenant.id AS clinic_id, p.client_id, a.pet_id,
          COALESCE(a.doctor_name, '') AS doctor_name
   FROM clinic_appointments a
   JOIN clinics tenant ON tenant.subdomain = a.subdomain
   JOIN pets p ON p.id = a.pet_id AND p.clinic_id = tenant.id
   WHERE tenant.id = (
     SELECT m.clinic_id
     FROM memberships m
     JOIN accounts owner_account ON owner_account.id = m.account_id
     WHERE lower(owner_account.email) = 'demo@heew.ru' AND m.role = 'clinic_owner'
     LIMIT 1
   ) AND a.canonical_client_id IS NOT NULL AND a.pet_id IS NOT NULL
   ORDER BY a.id LIMIT 1`,
);
if (medicalContext) {
  await fixture.run(
    "UPDATE clinic_appointments SET canonical_client_id = ? WHERE id = ?",
    [medicalContext.client_id, medicalContext.appointment_id],
  );
}
if (medicalContext && !(await fixture.get("SELECT id FROM medical_records WHERE admission_id = ?", [medicalContext.appointment_id]))) {
  await fixture.run(
    `INSERT INTO medical_records
       (clinic_id, client_id, pet_id, admission_id, doctor_name, complaint, diagnosis, status)
     VALUES (?, ?, ?, ?, ?, 'Smoke fixture', '', 'draft')`,
    [medicalContext.clinic_id, medicalContext.client_id, medicalContext.pet_id, medicalContext.appointment_id, medicalContext.doctor_name],
  );
}
const foreignClient = await fixture.get(
  `SELECT c.id FROM clients c
   WHERE c.clinic_id <> (SELECT clinic_id FROM memberships WHERE username = 'owner' LIMIT 1)
   ORDER BY c.id LIMIT 1`,
);
await fixture.close();

const port = 5500;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
async function login(identifier, password) {
  const result = await request("/api/auth/login", json("POST", { identifier, password }));
  if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}
async function waitForServer() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

try {
  await waitForServer();
  const ownerCookie = await login("demo@heew.ru", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");
  const clientCookie = await login("maria@mail.ru", "client123");

  const options = await request("/api/tasks/options", {}, ownerCookie);
  if (
    !options.response.ok ||
    options.body.assignees.length < 2 ||
    !options.body.currentMembershipId ||
    options.body.assignees.some((item) => item.role === "client")
  )
    throw new Error("Task assignee options failed");

  const records = await request("/api/medical-records", {}, ownerCookie);
  const record = records.body.items.find((item) => item.appointmentId);
  if (!records.response.ok || !record)
    throw new Error(`Task context fixture missing: ${JSON.stringify(records.body)}`);
  const doctorClient = await request(`/api/clients/${record.clientId}`, {}, doctorCookie);
  if (
    !doctorClient.response.ok ||
    "invoicedAmount" in doctorClient.body.client ||
    "paidAmount" in doctorClient.body.client ||
    "balance" in doctorClient.body.client
  ) throw new Error("Doctor client card financial isolation failed");
  const doctorDebtFilter = await request("/api/clients?sort=debt&direction=desc", {}, doctorCookie);
  if (doctorDebtFilter.response.status !== 403)
    throw new Error("Doctor client financial filter protection failed");

  const dueAt = new Date(Date.now() + 2 * 86400000).toISOString();
  const callWithoutClient = await request(
    "/api/tasks",
    json("POST", {
      taskType: "call",
      title: "Некорректный звонок",
      priority: "normal",
      assigneeId: options.body.assignees[0].id,
      dueAt,
    }),
    ownerCookie,
  );
  if (callWithoutClient.response.status !== 400)
    throw new Error("Callback task client requirement failed");
  const created = await request(
    "/api/tasks",
    json("POST", {
      taskType: "call",
      title: "Smoke контрольный звонок",
      description: "Уточнить состояние питомца",
      priority: "high",
      assigneeId: options.body.assignees[0].id,
      dueAt,
      clientId: record.clientId,
      petId: record.petId,
      appointmentId: record.appointmentId,
      medicalRecordId: record.id,
    }),
    ownerCookie,
  );
  if (
    created.response.status !== 201 ||
    created.body.task.status !== "new" ||
    created.body.task.taskType !== "call" ||
    created.body.task.medicalRecordId !== record.id ||
    created.body.task.appointmentId !== record.appointmentId
  ) throw new Error(`Task creation/context failed: ${JSON.stringify(created.body)}`);
  const taskId = created.body.task.id;

  const listed = await request(`/api/tasks?clientId=${record.clientId}&query=Smoke`, {}, ownerCookie);
  if (
    !listed.response.ok ||
    !listed.body.items.some((item) => item.id === taskId) ||
    typeof listed.body.summary?.active !== "number" ||
    listed.body.total < 1 ||
    listed.body.limit !== 50
  )
    throw new Error("Task registry filters failed");

  const mine = await request("/api/tasks?scope=mine&status=all&limit=1", {}, ownerCookie);
  if (
    !mine.response.ok ||
    mine.body.limit !== 1 ||
    mine.body.items.some((item) => item.assigneeId !== options.body.currentMembershipId)
  ) throw new Error("Personal task scope or pagination failed");

  const detail = await request(`/api/tasks/${taskId}`, {}, doctorCookie);
  if (!detail.response.ok || detail.body.history.length !== 1 || detail.body.history[0].action !== "create")
    throw new Error(`Task detail/history failed: ${JSON.stringify(detail.body)}`);

  const updated = await request(
    `/api/tasks/${taskId}`,
    json("PUT", { title: "Smoke звонок обновлен", priority: "urgent" }),
    doctorCookie,
  );
  if (!updated.response.ok || updated.body.task.priority !== "urgent")
    throw new Error("Task update failed");

  const started = await request(`/api/tasks/${taskId}/status`, json("POST", { status: "in_progress" }), doctorCookie);
  if (!started.response.ok || started.body.task.status !== "in_progress")
    throw new Error("Task start failed");
  const completed = await request(`/api/tasks/${taskId}/status`, json("POST", { status: "completed", note: "Клиент проинформирован" }), doctorCookie);
  if (!completed.response.ok || completed.body.task.status !== "completed" || !completed.body.task.completedAt)
    throw new Error("Task completion failed");
  const reopened = await request(`/api/tasks/${taskId}/status`, json("POST", { status: "in_progress" }), doctorCookie);
  if (reopened.response.status !== 409)
    throw new Error("Terminal task transition protection failed");

  const completedDetail = await request(`/api/tasks/${taskId}`, {}, ownerCookie);
  if (completedDetail.body.history.length !== 4 || completedDetail.body.history.at(-1).toStatus !== "completed")
    throw new Error("Task immutable history failed");

  if (foreignClient) {
    const foreignLink = await request(
      "/api/tasks",
      json("POST", { taskType: "task", title: "Foreign", priority: "normal", assigneeId: options.body.assignees[0].id, dueAt, clientId: foreignClient.id }),
      ownerCookie,
    );
    if (foreignLink.response.status !== 400) throw new Error(`Task tenant link isolation failed: ${JSON.stringify(foreignLink.body)}`);
  }

  const forbidden = await request("/api/tasks", {}, clientCookie);
  if (forbidden.response.status !== 403) throw new Error("Task staff API protection failed");
  const audit = await request("/api/clinic/audit", {}, ownerCookie);
  if (!audit.response.ok || !audit.body.items.some((item) => item.entityType === "task" && item.entityId === taskId))
    throw new Error("Task audit failed");

  console.log("Tasks smoke passed: 17 checks.");
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true });
}
