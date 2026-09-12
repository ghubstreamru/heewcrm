import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-booking-smoke-"));
const port = 5201;
const base = `http://127.0.0.1:${port}`;

const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

let stderr = "";
let stdout = "";
let exitCode = null;
server.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
server.on("exit", (code) => { exitCode = code; });

const request = async (url, options = {}, cookie = "") => {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${base}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
};

const json = (data, method = "POST") => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(data),
});

const login = async (identifier, password) => {
  const result = await request("/api/auth/login", json({ identifier, password }));
  if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
};

const waitForServer = async () => {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try { if ((await fetch(`${base}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start (exit ${exitCode}). stdout: ${stdout}\nstderr: ${stderr}`);
};

try {
  await waitForServer();
  const bookingDateValue = new Date();
  const daysUntilThursday = (4 - bookingDateValue.getDay() + 7) % 7 || 7;
  bookingDateValue.setDate(bookingDateValue.getDate() + daysUntilThursday);
  const bookingDate = [
    bookingDateValue.getFullYear(),
    String(bookingDateValue.getMonth() + 1).padStart(2, "0"),
    String(bookingDateValue.getDate()).padStart(2, "0"),
  ].join("-");
  const ownerCookie = await login("owner@ibolit.ru", "owner123");
  const clientCookie = await login("maria@mail.ru", "client123");

  const db = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  const clinic = await db.get("SELECT id, subdomain FROM clinics LIMIT 1");
  const clinicId = clinic.id;
  const member = await db.get(
    "SELECT id FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE email='maria@mail.ru') AND role='client'",
  );
  const clientRecord = await db.get("SELECT id FROM clients WHERE clinic_id=? AND email='maria@mail.ru'", [clinicId])
    || await db.run("INSERT INTO clients (clinic_id, full_name, email, status) VALUES (?, 'Мария Орлова', 'maria@mail.ru', 'active')", [clinicId]);
  const clientId = clientRecord.lastID || clientRecord.id;

  const petRecord = await db.run(
    "INSERT INTO pets (clinic_id, client_id, alias, type, status) VALUES (?, ?, 'Барсик', 'cat', 'active')",
    [clinicId, clientId],
  );
  const petId = petRecord.lastID;

  await db.run(
    "INSERT OR REPLACE INTO client_portal_bindings (clinic_id, membership_id, client_id, role_in_family, status, accepted_at) VALUES (?, ?, ?, 'primary', 'active', CURRENT_TIMESTAMP)",
    [clinicId, member.id, clientId],
  );

  const branch = await db.run(
    "INSERT INTO clinic_branches (subdomain, name, status) VALUES (?, 'Центральный филиал', 'active')",
    [clinic.subdomain],
  );
  const branchId = branch.lastID;

  const service = await db.run(
    "INSERT INTO clinic_services (clinic_id, name, base_price, duration_minutes, status) VALUES (?, 'Первичный осмотр', 1500, 30, 'active')",
    [clinicId],
  );
  const serviceId = service.lastID;
  await db.close();

  console.log("Check 1: Default booking info returns disabled");
  const infoDisabled = await request("/api/portal/booking/info", {}, clientCookie);
  if (!infoDisabled.response.ok || infoDisabled.body.enabled !== false) {
    throw new Error(`Expected disabled booking info: ${JSON.stringify(infoDisabled.body)}`);
  }

  console.log("Check 2: Slot fetching while disabled returns 403");
  const slotsDisabled = await request(`/api/portal/booking/slots?date=${bookingDate}`, {}, clientCookie);
  if (slotsDisabled.response.status !== 403) {
    throw new Error(`Expected 403 when booking disabled, got ${slotsDisabled.response.status}`);
  }

  console.log("Check 3: Owner updates booking settings");
  const updateSettings = await request("/api/clinic/booking-settings", json({
    onlineBookingEnabled: true,
    allowNewBooking: true,
    allowReschedule: true,
    allowCancellation: true,
    slotMode: "windows",
    bookingWindows: [
      { day: 4, from: "10:00", to: "14:00" }, // четверг
    ],
    bookingHorizonDays: 14,
    minAdvanceHours: 2,
    cancelNoticeHours: 12,
    rescheduleNoticeHours: 4,
    maxCancellationsPerMonth: 2,
    showServicePrice: true,
    autoConfirm: false,
    confirmationMessage: "Ждем вас в клинике!",
  }, "PUT"), ownerCookie);

  if (!updateSettings.response.ok || !updateSettings.body.settings.onlineBookingEnabled) {
    throw new Error(`Settings update failed: ${JSON.stringify(updateSettings.body)}`);
  }

  console.log("Check 4: Portal booking info reflects updated settings and services");
  const infoEnabled = await request("/api/portal/booking/info", {}, clientCookie);
  if (!infoEnabled.response.ok || !infoEnabled.body.enabled || infoEnabled.body.services.length === 0) {
    throw new Error(`Enabled booking info failed: ${JSON.stringify(infoEnabled.body)}`);
  }

  console.log(`Check 5: Slot generation for Thursday ${bookingDate} (10:00 to 14:00, 30 min)`);
  const slotsRes = await request(`/api/portal/booking/slots?date=${bookingDate}&branchId=${branchId}&serviceId=${serviceId}`, {}, clientCookie);
  if (!slotsRes.response.ok || slotsRes.body.slots.length !== 8) {
    throw new Error(`Expected 8 slots (4 hours * 2 slots/hr), got ${slotsRes.body.slots?.length}: ${JSON.stringify(slotsRes.body)}`);
  }

  console.log("Check 6: Client creates new appointment request");
  const createReq = await request("/api/portal/booking/requests", json({
    requestType: "new",
    petId,
    branchId,
    serviceId,
    requestedAt: `${bookingDate}T10:30:00`,
    clientComment: "Котик немного чихает",
  }), clientCookie);

  if (!createReq.response.ok || createReq.body.request.status !== "pending") {
    throw new Error(`Create request failed: ${JSON.stringify(createReq.body)}`);
  }
  const requestId = createReq.body.request.id;

  console.log("Check 7: Client views their requests list");
  const myReqs = await request("/api/portal/booking/requests", {}, clientCookie);
  if (!myReqs.response.ok || myReqs.body.requests.length !== 1 || myReqs.body.requests[0].id !== requestId) {
    throw new Error(`Client request list failed: ${JSON.stringify(myReqs.body)}`);
  }

  console.log("Check 8: Clinic sees request in queue");
  const crmQueue = await request("/api/clinic/booking-settings/requests?status=pending", {}, ownerCookie);
  if (!crmQueue.response.ok || crmQueue.body.requests.length !== 1) {
    throw new Error(`CRM queue failed: ${JSON.stringify(crmQueue.body)}`);
  }

  console.log("Check 9: Clinic confirms request and creates appointment");
  const confirmRes = await request(`/api/clinic/booking-settings/requests/${requestId}`, json({
    action: "confirm",
    appointmentData: { durationMinutes: 30 },
  }, "PUT"), ownerCookie);

  if (!confirmRes.response.ok || confirmRes.body.request.status !== "confirmed" || !confirmRes.body.request.resultingAppointmentId) {
    throw new Error(`Confirm request failed: ${JSON.stringify(confirmRes.body)}`);
  }
  const appointmentId = confirmRes.body.request.resultingAppointmentId;

  console.log("Check 10: Client can create cancellation request for confirmed appointment");
  const cancelReq = await request("/api/portal/booking/requests", json({
    requestType: "cancel",
    petId,
    targetAppointmentId: appointmentId,
    clientComment: "Планы изменились",
  }), clientCookie);

  if (!cancelReq.response.ok || cancelReq.body.request.status !== "pending") {
    throw new Error(`Cancel request creation failed: ${JSON.stringify(cancelReq.body)}`);
  }

  console.log("Check 11: Clinic confirms cancellation request");
  const confirmCancel = await request(`/api/clinic/booking-settings/requests/${cancelReq.body.request.id}`, json({
    action: "confirm",
  }, "PUT"), ownerCookie);

  if (!confirmCancel.response.ok || confirmCancel.body.request.status !== "confirmed") {
    throw new Error(`Confirm cancellation failed: ${JSON.stringify(confirmCancel.body)}`);
  }

  console.log("Check 12: Verified appointment status is now cancelled");
  const dbCheck = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  const appt = await dbCheck.get("SELECT status FROM clinic_appointments WHERE id=?", [appointmentId]);
  await dbCheck.close();
  if (appt.status !== "cancelled") {
    throw new Error(`Appointment expected to be cancelled, got ${appt.status}`);
  }

  console.log("Booking Smoke Test PASSED (12/12 checks)");
} finally {
  server.kill("SIGTERM");
  await new Promise((resolve) => server.once("exit", resolve)).catch(() => {});
  await rm(temp, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }).catch(() => {});
}
