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
  for (let attempt = 0; attempt < 200; attempt += 1) {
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

  const duplicateRegistration = await request(
    "/api/auth/register-owner",
    json({
      name: "Повторный владелец",
      phone: "+7 900 000-00-01",
      email: "duplicate-dashboard@example.test",
      clinicName: "Повторная клиника",
      city: "Москва",
      address: "Тестовый адрес",
      staffSize: "1-5",
      subdomain: "empty-dashboard",
    }),
  );
  if (
    duplicateRegistration.response.status !== 409 ||
    duplicateRegistration.body.code !== "subdomain_conflict"
  ) {
    throw new Error(
      `Duplicate registration must return subdomain_conflict 409: ${JSON.stringify(duplicateRegistration.body)}`,
    );
  }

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
  for (const widgetId of widgetIds) {
    const quality = dashboard.body.dataQuality?.[widgetId];
    if (!quality || !["ready", "empty", "incomplete"].includes(quality.state) || !Array.isArray(quality.issues))
      throw new Error(`Dashboard data quality is missing for ${widgetId}: ${JSON.stringify(quality)}`);
  }
  for (const widgetId of ["overview", "clinics", "finance", "schedule", "stock", "status_table", "revenue_line", "branch_bar", "status_pie", "period_text"]) {
    if (dashboard.body.dataQuality[widgetId].state !== "empty")
      throw new Error(`Empty clinic widget ${widgetId} is not marked empty: ${JSON.stringify(dashboard.body.dataQuality[widgetId])}`);
  }
  if (dashboard.body.dataQuality.problems.state !== "ready")
    throw new Error(`A zero attention queue must remain a valid ready result: ${JSON.stringify(dashboard.body.dataQuality.problems)}`);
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

  const boundaryDb = await open({
    filename: path.join(tempDir, "database.sqlite"),
    driver: sqlite3.Database,
  });
  const todayStart = new Date(capacityDashboard.body.period.end);
  todayStart.setUTCDate(todayStart.getUTCDate() - 1);
  const todayEnd = new Date(capacityDashboard.body.period.end);
  const boundaryTimes = [
    new Date(todayStart.getTime() - 1000),
    todayStart,
    new Date(todayEnd.getTime() - 1000),
    todayEnd,
  ];
  const boundaryAppointments = [];
  for (const [index, value] of boundaryTimes.entries()) {
    boundaryAppointments.push(await boundaryDb.run(
      `INSERT INTO clinic_appointments
       (subdomain,clinic_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,status)
       VALUES ('empty-dashboard',?,?,'Тестовый врач',?,'Граница',?,30,'planned')`,
      [branch.lastID, doctor.lastID, `Граница ${index}`, value.toISOString()],
    ));
  }
  const oldIntervalStart = new Date(todayStart.getTime() - 2 * 86400000 + 3600000);
  const oldIntervalEnd = new Date(oldIntervalStart.getTime() + 3600000);
  const oldInterval = await boundaryDb.run(
    `INSERT INTO doctor_schedule_intervals
     (clinic_id,branch_id,doctor_membership_id,starts_at,ends_at,interval_type)
     VALUES (?,?,?,?,?,'work')`,
    [clinic.id, branch.lastID, doctor.lastID, oldIntervalStart.toISOString(), oldIntervalEnd.toISOString()],
  );
  await boundaryDb.close();

  const dailyDashboard = await request("/api/owner/dashboard?period=today", {}, cookie);
  const dailySource = await request(
    `/api/owner/dashboard/source-records?widgetId=overview&object=clinic_appointments&period=today&asOf=${encodeURIComponent(dailyDashboard.body.generatedAt)}&limit=50`,
    {},
    cookie,
  );
  const dailyIds = new Set(dailySource.body.items?.map((item) => item.id));
  if (
    !dailyDashboard.response.ok ||
    !dailySource.response.ok ||
    dailySource.body.period?.start !== dailyDashboard.body.period.start ||
    dailySource.body.period?.end !== dailyDashboard.body.period.end ||
    dailySource.body.period?.timeZone !== dailyDashboard.body.period.timeZone ||
    dailySource.body.period?.asOf !== dailyDashboard.body.generatedAt ||
    dailySource.body.appliedFilter?.scope !== "selected_period" ||
    dailySource.body.appliedFilter?.start !== dailyDashboard.body.period.start ||
    dailySource.body.appliedFilter?.end !== dailyDashboard.body.period.end ||
    !dailyIds.has(String(boundaryAppointments[1].lastID)) ||
    !dailyIds.has(String(boundaryAppointments[2].lastID)) ||
    dailyIds.has(String(boundaryAppointments[0].lastID)) ||
    dailyIds.has(String(boundaryAppointments[3].lastID)) ||
    Number(dailyDashboard.body.summary?.appointments) !== dailySource.body.items.length
  ) {
    throw new Error(`Aggregate/detail period parity failed: ${JSON.stringify({ dashboard: dailyDashboard.body.period, summary: dailyDashboard.body.summary, source: dailySource.body })}`);
  }

  const intervalSource = await request(
    `/api/owner/dashboard/source-records?widgetId=clinics&object=doctor_schedule_intervals&period=week&asOf=${encodeURIComponent(dailyDashboard.body.generatedAt)}&limit=50`,
    {},
    cookie,
  );
  if (
    !intervalSource.response.ok ||
    intervalSource.body.appliedFilter?.scope !== "clinic_day" ||
    intervalSource.body.appliedFilter?.localStart !== intervalSource.body.appliedFilter?.localEndInclusive ||
    intervalSource.body.items?.some((item) => item.id === String(oldInterval.lastID))
  ) {
    throw new Error(`Clinic-day drill-down filter failed: ${JSON.stringify(intervalSource.body)}`);
  }

  const scopeCases = [
    ["schedule", "clinic_appointments", "as_of_future", dailyDashboard.body.generatedAt, null],
    ["problems", "clinic_invoices", "overdue_as_of", null, dailyDashboard.body.generatedAt],
    ["stock", "clinic_stock_items", "current_state", null, null],
    ["clinics", "clinic_branches", "all_records", null, null],
  ];
  for (const [widgetId, objectCode, scope, expectedStart, expectedEnd] of scopeCases) {
    const scopedSource = await request(
      `/api/owner/dashboard/source-records?widgetId=${widgetId}&object=${objectCode}&period=today&asOf=${encodeURIComponent(dailyDashboard.body.generatedAt)}&limit=1`,
      {},
      cookie,
    );
    if (
      !scopedSource.response.ok ||
      scopedSource.body.appliedFilter?.scope !== scope ||
      scopedSource.body.appliedFilter?.timeZone !== dailyDashboard.body.period.timeZone ||
      scopedSource.body.appliedFilter?.asOf !== dailyDashboard.body.generatedAt ||
      scopedSource.body.appliedFilter?.start !== expectedStart ||
      scopedSource.body.appliedFilter?.end !== expectedEnd
    ) {
      throw new Error(`Dashboard source scope ${scope} failed: ${JSON.stringify(scopedSource.body)}`);
    }
  }

  const invalidAsOf = await request("/api/owner/dashboard/source-records?widgetId=overview&object=clinic_appointments&asOf=not-a-date", {}, cookie);
  if (invalidAsOf.response.status !== 400 || invalidAsOf.body.code !== "invalid_dashboard_as_of")
    throw new Error(`Invalid dashboard snapshot was accepted: ${JSON.stringify(invalidAsOf.body)}`);

  const sourceRecords = await request(`/api/owner/dashboard/source-records?widgetId=overview&object=clinic_appointments&period=week&asOf=${encodeURIComponent(capacityDashboard.body.generatedAt)}`, {}, cookie);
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

  const qualityDb = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  await qualityDb.run(
    `INSERT INTO clinic_invoices (subdomain,clinic_id,invoice_date,due_date,status,amount,paid_amount)
     VALUES ('empty-dashboard',?,? ,NULL,'issued',1000,0)`,
    [branch.lastID, dailyDashboard.body.generatedAt],
  );
  await qualityDb.run(
    `INSERT INTO clinic_invoices (subdomain,clinic_id,invoice_date,due_date,status,amount,paid_amount)
     VALUES ('empty-dashboard',?,'not-a-date',NULL,'issued',500,0)`,
    [branch.lastID],
  );
  await qualityDb.run(
    "INSERT INTO clinic_tasks (clinic_id,title,status,created_by_account_id) VALUES (?,'Без срока','new',?)",
    [clinic.id, doctorAccount.lastID],
  );
  await qualityDb.run(
    "INSERT INTO clinic_stock_items (subdomain,clinic_id,title,quantity,min_quantity) VALUES ('empty-dashboard',?,'Без порога',0,0)",
    [branch.lastID],
  );
  await qualityDb.close();
  const incompleteDashboard = await request("/api/owner/dashboard?period=today", {}, cookie);
  const problemCodes = new Set(incompleteDashboard.body.dataQuality?.problems?.issues?.map((item) => item.code));
  if (
    !incompleteDashboard.response.ok ||
    incompleteDashboard.body.dataQuality?.finance?.state !== "incomplete" ||
    incompleteDashboard.body.dataQuality?.stock?.state !== "incomplete" ||
    incompleteDashboard.body.dataQuality?.problems?.state !== "incomplete" ||
    !problemCodes.has("missing_invoice_due_date") ||
    !problemCodes.has("missing_task_due_date") ||
    !problemCodes.has("missing_stock_threshold") ||
    JSON.stringify(incompleteDashboard.body.dataQuality).includes("not-a-date")
  ) {
    throw new Error(`Incomplete dashboard data was not safely marked: ${JSON.stringify(incompleteDashboard.body.dataQuality)}`);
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
  const otherDashboard = await request("/api/owner/dashboard", {}, otherCookie);
  if (
    !otherRegistration.response.ok || !otherLogin.response.ok || !otherSource.response.ok ||
    otherSource.body.items?.length !== 0 || !otherDashboard.response.ok ||
    Object.values(otherDashboard.body.dataQuality || {}).some((quality) => quality.state === "incomplete")
  ) throw new Error(`Dashboard source/data-quality tenant isolation failed: ${JSON.stringify({ source: otherSource.body, quality: otherDashboard.body.dataQuality })}`);

  console.log(
    "Dashboard smoke passed: metric explanations, permission-filtered source records, aggregate/detail filter parity, explicit clinic timezone, empty/incomplete data control and doctor capacity are correct.",
  );
} finally {
  server.kill();
  await Promise.race([
    new Promise((resolve) => server.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ]);
  await rm(tempDir, { recursive: true, force: true });
}
