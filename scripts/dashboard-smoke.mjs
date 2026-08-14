import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-dashboard-smoke-"));
const port = 5310;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "development",
    HEEW_DEMO_MODE: "",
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

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      if ((await fetch(`${baseUrl}/api/settings`)).ok) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

try {
  await waitForServer();
  const registration = await request(
    "/api/auth/register-owner",
    json({
      name: "Владелец пустой клиники",
      phone: "+7 900 000-00-00",
      email: "empty-dashboard@example.test",
      clinicName: "Пустая клиника",
      city: "Москва",
      address: "Тестовый адрес",
      staffSize: "1-5",
      subdomain: "empty-dashboard",
    }),
  );
  if (registration.response.status !== 201 || !registration.body.password)
    throw new Error(`Registration failed: ${JSON.stringify(registration.body)}`);

  const login = await request(
    "/api/auth/login",
    json({
      identifier: registration.body.email,
      password: registration.body.password,
    }),
  );
  if (!login.response.ok)
    throw new Error(`Login failed: ${JSON.stringify(login.body)}`);
  const cookie = (login.response.headers.get("set-cookie") || "").split(";")[0];
  const dashboard = await request("/api/owner/dashboard", {}, cookie);
  if (!dashboard.response.ok)
    throw new Error(`Dashboard failed: ${JSON.stringify(dashboard.body)}`);

  const widgetIds = [
    "overview", "clinics", "finance", "problems", "schedule", "stock",
    "paid_number", "status_table", "revenue_line", "branch_bar", "status_pie", "period_text",
  ];
  for (const widgetId of widgetIds) {
    const explanation = dashboard.body.metricExplanations?.[widgetId];
    if (!explanation?.metrics?.length || !explanation?.sources?.length)
      throw new Error(`Metric explanation is missing for ${widgetId}`);
    if (explanation.sources.some((source) => !source.object || !source.fields?.length))
      throw new Error(`Metric source is incomplete for ${widgetId}`);
  }
  const serializedExplanations = JSON.stringify(dashboard.body.metricExplanations);
  if (/\bSELECT\b|\bFROM\b|\bJOIN\b/i.test(serializedExplanations))
    throw new Error("Dashboard explanations expose SQL instead of safe formulas");
  if (
    !dashboard.body.metricExplanations.overview.sources.some(
      (source) => source.object === "clinic_invoices" && source.fields.includes("amount"),
    )
  ) {
    throw new Error("Overview explanation does not name its invoice amount source");
  }

  const numericValues = [
    ...Object.values(dashboard.body.summary),
    dashboard.body.problems.overdueInvoices,
    dashboard.body.problems.lowStockItems,
    dashboard.body.problems.unconfirmedAppointments,
    dashboard.body.problems.overdueTasks,
    dashboard.body.problems.emptySlotsToday,
  ];
  if (numericValues.some((value) => Number(value) !== 0))
    throw new Error(`Empty dashboard contains non-zero metrics: ${JSON.stringify(dashboard.body)}`);
  for (const key of ["clinics", "financeByDay", "debtors", "upcomingAppointments", "overdueTasks", "lowStock"]) {
    if (!Array.isArray(dashboard.body[key]) || dashboard.body[key].length !== 0)
      throw new Error(`Empty dashboard collection ${key} is not empty`);
  }

  const db = await open({
    filename: path.join(tempDir, "database.sqlite"),
    driver: sqlite3.Database,
  });
  const clinic = await db.get(
    "SELECT id FROM clinics WHERE subdomain = 'empty-dashboard'",
  );
  const ownerAccount = await db.get("SELECT password_hash passwordHash FROM accounts WHERE email=?", [registration.body.email]);
  await db.run("UPDATE clinics SET timezone = 'Asia/Kamchatka' WHERE id = ?", [clinic.id]);
  const branch = await db.run(
    "INSERT INTO clinic_branches (subdomain,name,city,address) VALUES ('empty-dashboard','Тестовый филиал','Москва','Тестовый адрес')",
  );
  const doctorAccount = await db.run(
    "INSERT INTO accounts (username,email,password_hash,name) VALUES ('capacity-doctor','capacity-doctor@example.test','test-only','Тестовый врач')",
  );
  const doctor = await db.run(
    "INSERT INTO memberships (account_id,clinic_id,username,role) VALUES (?,?,?,'doctor')",
    [doctorAccount.lastID, clinic.id, "capacity-doctor"],
  );
  const startsAt = new Date(
    Math.ceil((Date.now() + 60000) / 300000) * 300000,
  );
  const endsAt = new Date(startsAt.getTime() + 90 * 60000);
  const appointmentAt = new Date(startsAt.getTime() + 30 * 60000);
  await db.run(
    `INSERT INTO doctor_schedule_intervals
     (clinic_id,branch_id,doctor_membership_id,starts_at,ends_at,interval_type)
     VALUES (?,?,?,?,?,'work')`,
    [
      clinic.id,
      branch.lastID,
      doctor.lastID,
      startsAt.toISOString(),
      endsAt.toISOString(),
    ],
  );
  const appointment = await db.run(
    `INSERT INTO clinic_appointments
     (subdomain,clinic_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,status)
     VALUES ('empty-dashboard',?,?,'Тестовый врач','Клиент','Питомец',?,30,'planned')`,
    [branch.lastID, doctor.lastID, appointmentAt.toISOString()],
  );
  const dashboardOnlyRole = await db.run(
    "INSERT INTO clinic_roles (clinic_id,name,code,status) VALUES (?,'Только dashboard','dashboard_only','active')",
    [clinic.id],
  );
  await db.run("INSERT INTO role_permissions (role_id,permission) VALUES (?,'dashboard.manage')", [dashboardOnlyRole.lastID]);
  const dashboardOnlyAccount = await db.run(
    "INSERT INTO accounts (username,email,password_hash,name) VALUES ('dashboard-only','dashboard-only@example.test',?,'Ограниченный руководитель')",
    [ownerAccount.passwordHash],
  );
  const dashboardOnlyMembership = await db.run(
    "INSERT INTO memberships (account_id,clinic_id,username,role) VALUES (?,?,'dashboard-only','doctor')",
    [dashboardOnlyAccount.lastID, clinic.id],
  );
  await db.run("INSERT INTO membership_role_assignments (membership_id,role_id) VALUES (?,?)", [dashboardOnlyMembership.lastID, dashboardOnlyRole.lastID]);
  await db.close();

  const capacityDashboard = await request("/api/owner/dashboard", {}, cookie);
  const capacityBranch = capacityDashboard.body.clinics?.find(
    (item) => item.id === branch.lastID,
  );
  if (
    !capacityDashboard.response.ok ||
    capacityDashboard.body.period.preset !== "week" ||
    capacityDashboard.body.period.timeZone !== "Asia/Kamchatka" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(capacityDashboard.body.period.localStart) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(capacityDashboard.body.period.localEndInclusive) ||
    capacityDashboard.body.problems.emptySlotsToday !== 2 ||
    capacityDashboard.body.problems.slotDurationMinutes !== 30 ||
    capacityBranch?.occupancyPercent !== 33
  ) {
    throw new Error(
      `Doctor capacity calculation failed: ${JSON.stringify(capacityDashboard.body)}`,
    );
  }
  const periodStartParts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: capacityDashboard.body.period.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(capacityDashboard.body.period.start))
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value]),
  );
  if (
    `${periodStartParts.year}-${periodStartParts.month}-${periodStartParts.day}` !== capacityDashboard.body.period.localStart ||
    periodStartParts.hour !== "00" ||
    periodStartParts.minute !== "00"
  ) {
    throw new Error(`Dashboard period is not aligned to clinic midnight: ${JSON.stringify(capacityDashboard.body.period)}`);
  }

  const sourceRecords = await request("/api/owner/dashboard/source-records?widgetId=overview&object=clinic_appointments&period=week", {}, cookie);
  if (
    !sourceRecords.response.ok ||
    sourceRecords.body.source?.object !== "clinic_appointments" ||
    !sourceRecords.body.items?.some((item) => item.id === String(appointment.lastID)) ||
    JSON.stringify(sourceRecords.body).includes("notes")
  ) {
    throw new Error(`Permission-filtered dashboard source records failed: ${JSON.stringify(sourceRecords.body)}`);
  }
  const invalidSource = await request("/api/owner/dashboard/source-records?widgetId=stock&object=clinic_appointments", {}, cookie);
  if (invalidSource.response.status !== 400 || invalidSource.body.code !== "invalid_dashboard_source")
    throw new Error(`Dashboard source allowlist failed: ${JSON.stringify(invalidSource.body)}`);

  const dashboardOnlyLogin = await request("/api/auth/login", json({
    identifier: "dashboard-only@example.test",
    password: registration.body.password,
  }));
  const dashboardOnlyCookie = (dashboardOnlyLogin.response.headers.get("set-cookie") || "").split(";")[0];
  const dashboardOnlyView = await request("/api/owner/dashboard", {}, dashboardOnlyCookie);
  const deniedSource = await request("/api/owner/dashboard/source-records?widgetId=overview&object=clinic_appointments", {}, dashboardOnlyCookie);
  if (
    !dashboardOnlyLogin.response.ok ||
    !dashboardOnlyView.response.ok ||
    dashboardOnlyView.body.metricExplanations?.overview?.sources?.find((source) => source.object === "clinic_appointments")?.canOpen !== false ||
    deniedSource.response.status !== 403 ||
    deniedSource.body.permission !== "appointments.view"
  ) {
    throw new Error(`Dashboard source permission denial failed: ${JSON.stringify({ dashboardOnlyView: dashboardOnlyView.body, deniedSource: deniedSource.body })}`);
  }

  const otherRegistration = await request("/api/auth/register-owner", json({
    name: "Владелец другой клиники",
    phone: "+7 900 000-00-01",
    email: "other-dashboard@example.test",
    clinicName: "Другая клиника",
    city: "Москва",
    address: "Другой адрес",
    staffSize: "1-5",
    subdomain: "other-dashboard",
  }));
  const otherLogin = await request("/api/auth/login", json({ identifier: otherRegistration.body.email, password: otherRegistration.body.password }));
  const otherCookie = (otherLogin.response.headers.get("set-cookie") || "").split(";")[0];
  const otherSource = await request("/api/owner/dashboard/source-records?widgetId=overview&object=clinic_appointments&period=week", {}, otherCookie);
  if (!otherRegistration.response.ok || !otherLogin.response.ok || !otherSource.response.ok || otherSource.body.items?.length !== 0)
    throw new Error(`Dashboard source tenant isolation failed: ${JSON.stringify(otherSource.body)}`);

  console.log(
    "Dashboard smoke passed: metric explanations, permission-filtered source records, explicit clinic timezone, local period, empty state and doctor capacity are correct.",
  );
} finally {
  server.kill();
  await Promise.race([
    new Promise((resolve) => server.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);
  await rm(tempDir, { recursive: true, force: true });
}
