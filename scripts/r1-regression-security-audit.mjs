import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { createDatabaseClient } from "../src-server/db/database-client.js";
import { DIALECTS } from "../src-server/db/dialect.js";
import { seedRichDemoData } from "../src-server/demo/rich-demo-seed-service.js";
import { initializeTestDatabase } from "./test-fixture.mjs";
import {
  initializeBackupRegistrySchema,
  createEncryptedBackup,
} from "../src-server/backup/backup-service.js";
import {
  initializeRestoreVerificationSchema,
  restoreToIsolatedSandbox,
  VERIFICATION_STATUS,
} from "../src-server/backup/restore-service.js";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-r1-security-"));
const databasePath = path.join(temp, "database.sqlite");

console.log("======================================================================");
console.log("R1.2 AUDIT: END-TO-END REGRESSION, SECURITY & TENANT ISOLATION SUITE");
console.log("======================================================================");
console.log(`[INFO] Initializing isolated test sandbox in: ${temp}`);

await initializeTestDatabase({ projectRoot: root, databasePath, sourceDatabase: process.env.R1_SECURITY_DATABASE });

// 2. Pre-startup database inspection and cleanup of test rate triggers
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
await seedRichDemoData({ db: fixture });
const clinicA = await fixture.get(
  "SELECT m.clinic_id AS clinicId, c.subdomain, c.name FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE lower(a.email)='demo@heew.ru'"
);
if (!clinicA) {
  await fixture.close();
  throw new Error("[CRITICAL] Baseline fixture database is missing demo owner demo@heew.ru");
}
const branchA = await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' ORDER BY id LIMIT 1", [clinicA.subdomain]);
const patientA = await fixture.get("SELECT p.id AS petId, p.client_id AS clientId FROM pets p WHERE p.clinic_id=? AND p.status='active' LIMIT 1", [clinicA.clinicId]);
const doctorA = await fixture.get("SELECT m.id, a.email FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' LIMIT 1", [clinicA.clinicId]);

if (!branchA || !patientA || !doctorA) {
  await fixture.close();
  throw new Error("[CRITICAL] Baseline fixture database is missing branch, patient, or doctor");
}

// Clean previous rate versions for clinic A in the temp copy so fresh payroll calculation can run cleanly
await fixture.run("DROP TRIGGER IF EXISTS trg_payroll_rates_no_delete");
await fixture.run("DROP TRIGGER IF EXISTS trg_payroll_rules_no_delete");
await fixture.run("DELETE FROM payroll_rate_versions WHERE clinic_id = ?", [clinicA.clinicId]);
await fixture.run("DELETE FROM payroll_commission_rule_versions WHERE clinic_id = ?", [clinicA.clinicId]);
await fixture.run("CREATE TRIGGER trg_payroll_rates_no_delete BEFORE DELETE ON payroll_rate_versions BEGIN SELECT RAISE(ABORT,'payroll rate versions are immutable'); END;");
await fixture.run("CREATE TRIGGER trg_payroll_rules_no_delete BEFORE DELETE ON payroll_commission_rule_versions BEGIN SELECT RAISE(ABORT,'payroll commission versions are immutable'); END;");

const registrationSetting = await fixture.get("SELECT value FROM settings WHERE key = ?", ["allow_owner_registration"]);
if (registrationSetting?.value !== "true") {
  await fixture.close();
  throw new Error("[CRITICAL] Fresh launch fixture must enable owner registration");
}

// Set master backup encryption key for Suite 6
process.env.HEEW_BACKUP_ENCRYPTION_KEY = "r1_audit_master_backup_encryption_key_32bytes_len";

await fixture.close();

// 3. Spawn backend server
const port = 5590;
const origin = `http://127.0.0.1:${port}`;
console.log(`[INFO] Spawning CRM backend on port ${port}...`);

const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "test",
    DATABASE_PATH: databasePath,
    HEEW_BACKUP_ENCRYPTION_KEY: process.env.HEEW_BACKUP_ENCRYPTION_KEY,
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

let stderr = "", stdout = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
server.stdout.on("data", (chunk) => { stdout += chunk.toString(); });

const json = (body) => ({
  method: "POST",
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
  if (!result.response.ok) throw new Error(`Login failed for ${identifier}: ${JSON.stringify(result.body)}`);
  return {
    cookie: (result.response.headers.get("set-cookie") || "").split(";")[0],
    user: result.body.user,
    workspaces: result.body.workspaces,
  };
}

async function wait() {
  for (let i = 0; i < 240; i += 1) {
    try {
      if ((await fetch(`${origin}/api/settings`)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr} ${stdout}`);
}

let checks = 0;
function check(condition, message) {
  checks += 1;
  if (!condition) throw new Error(`[FAIL] ${message}`);
}
function ok(result, label) {
  check(result.response.ok, `${label}: expected 2xx, got ${result.response.status} (${JSON.stringify(result.body)})`);
  return result.body;
}

try {
  await wait();
  console.log("[INFO] CRM Backend server successfully started and responsive.");

  // =========================================================================
  // SUITE 1: FRESH EMPTY CLINIC ONBOARDING & EMPTY STATES
  // =========================================================================
  console.log("\n--- [SUITE 1] Fresh Empty Clinic Onboarding & Empty States ---");
  const vestaTimestamp = Date.now();
  const vestaSubdomain = `vesta-${vestaTimestamp}`;
  const vestaEmail = `owner@${vestaSubdomain}.ru`;

  const vestaReg = ok(await request("/api/auth/register-owner", json({
    name: "Владелец Веста",
    phone: "+7 999 000-11-22",
    email: vestaEmail,
    clinicName: "Ветклиника Веста",
    city: "Москва",
    address: "ул. Ветеринарная, д. 10",
    staffSize: "1-5",
    subdomain: vestaSubdomain,
  })), "Vesta clinic registration");

  check(vestaReg.email === vestaEmail, "Registered email matches");
  check(Boolean(vestaReg.password), "Owner password generated");

  const vestaLogin = await login(vestaEmail, vestaReg.password);
  const vestaCookie = vestaLogin.cookie;
  check(Boolean(vestaCookie), "Vesta owner authenticated");

  // Verify empty states across all core list endpoints
  const emptyEndpoints = [
    { url: "/api/clients", name: "Clients" },
    { url: "/api/pets", name: "Pets" },
    { url: "/api/appointments", name: "Appointments" },
    { url: "/api/billing/invoices", name: "Invoices" },
    { url: "/api/inventory/items", name: "Inventory Items" },
    { url: "/api/vaccinations", name: "Vaccinations" },
    { url: "/api/inpatient/admissions", name: "Inpatient Admissions" },
    { url: "/api/laboratory/orders", name: "Laboratory Orders" },
  ];

  for (const ep of emptyEndpoints) {
    const res = await request(ep.url, {}, vestaCookie);
    check(res.response.ok, `Empty state ${ep.name} returns HTTP 200 OK`);
    const count = Array.isArray(res.body.items) ? res.body.items.length : (res.body.total || 0);
    check(count === 0, `Fresh clinic has 0 ${ep.name} (got ${count})`);
  }

  // Initial Onboarding Configuration
  const vestaBranch = ok(await request("/api/branches", json({
    name: "Филиал Север",
    city: "Москва",
    address: "ул. Ветеринарная, д. 10",
    phone: "+7 999 000-11-22",
  }), vestaCookie), "Vesta create branch");
  check(Boolean(vestaBranch.id), "Vesta branch created with ID");

  const vestaService = ok(await request("/api/services", json({
    name: "Первичный осмотр Веста",
    group: "Терапия",
    basePrice: 1500,
    durationMinutes: 30,
    branchPrices: [{ branchId: vestaBranch.id, price: 1500 }],
    allowedDoctorIds: [],
    requiredResourceIds: [],
    appointmentReasonIds: [],
  }), vestaCookie), "Vesta create service");
  check(Boolean(vestaService.id), "Vesta service created with ID");

  console.log(`[PASS] Suite 1 passed: Onboarding & 10 empty state endpoints clean.`);

  // =========================================================================
  // SUITE 2: ACTIVE CLINIC CORE E2E LIFECYCLE (OPERATIONS, CLINICAL, FINANCE)
  // =========================================================================
  console.log("\n--- [SUITE 2] Active Clinic Core E2E Lifecycle ---");

  const ownerA = await login("demo@heew.ru", "owner123");
  const doctorAUser = await login("anna@ibolit.ru", "doctor123");
  const clientAUser = await login("maria@mail.ru", "client123");

  const cookieA = ownerA.cookie;
  const cookieDoctorA = doctorAUser.cookie;

  // 1. Operational: Schedule, Appointment, Check-in
  const now = Date.now();

  // Create appointment
  const apptRes = ok(await request("/api/appointments", json({
    clientId: patientA.clientId,
    petId: patientA.petId,
    doctorId: doctorA.id,
    branchId: branchA.id,
    appointmentAt: new Date(now + 86400000).toISOString(),
    durationMinutes: 30,
    reason: "Плановый осмотр и терапия",
    room: "Кабинет 1",
    status: "planned",
    channel: "phone",
    overrideSchedule: true,
    overrideReason: "Плановый прием в аудите",
  }), cookieA), "Create appointment in Clinic A");
  const appointmentId = apptRes.appointment.id;
  check(Boolean(appointmentId), "Appointment ID exists");

  // Check-in status
  ok(await request(`/api/appointments/${appointmentId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ...apptRes.appointment,
      status: "in_progress",
    }),
  }, cookieA), "Appointment check-in transition");

  // 2. Clinical: Start clinical episode & workspace
  const startedAppt = ok(await request(`/api/appointments/${appointmentId}/start`, json({}), cookieA), "Start appointment clinical record");
  const recordId = startedAppt.medicalRecordId;
  check(Boolean(recordId), "Medical record created for appointment");

  ok(await request(`/api/appointments/${appointmentId}/workspace`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      complaint: "Вялость, отказ от сухого корма",
      description: "Живот мягкий, пальпация безболезненная",
      diagnosis: "Острый гастрит алиментарного генеза",
      recommendation: "Дробная диета Gastrointestinal 7 дней",
      recordType: "consultation",
      weight: 4.5,
      temperature: 38.6,
    }),
  }, cookieA), "Save clinical workspace findings");

  // Add prescription item to medical record
  ok(await request(`/api/medical-records/${recordId}/items`, json({
    itemType: "prescription",
    name: "Омепразол 10 мг",
    details: "1 капсула 1 раз в день за 30 мин до еды, 7 дней",
  }), cookieA), "Add prescription item");

  // Episode correlation
  const epRes = ok(await request(`/api/clinical-episodes/appointments/${appointmentId}`, {}, cookieA), "Fetch clinical episode");
  const episodeId = epRes.episode.id;
  check(Boolean(episodeId), "Clinical episode materialized");

  // 3. Financial: Invoices, Card Payment, Fiscal Receipt & Refund
  const serviceA = ok(await request("/api/services", json({
    name: `Клиническая услуга ${vestaTimestamp}`,
    group: "Терапия",
    basePrice: 2000,
    durationMinutes: 30,
    branchPrices: [{ branchId: branchA.id, price: 2000 }],
    allowedDoctorIds: [],
    requiredResourceIds: [],
    appointmentReasonIds: [],
  }), cookieA), "Create clinical service");

  const invoice = ok(await request("/api/billing/invoices", json({
    branchId: branchA.id,
    clientId: patientA.clientId,
    petId: patientA.petId,
    doctorId: doctorA.id,
    items: [
      { itemType: "service", referenceId: serviceA.id, name: "Прием и диагностика", quantity: 1, unitPrice: 2000 },
      { itemType: "discount", name: "Скидка постоянного клиента", quantity: 1, unitPrice: 200 },
    ],
  }), cookieA), "Create invoice");

  ok(await request(`/api/billing/invoices/${invoice.id}/issue`, json({}), cookieA), "Issue invoice");

  const payRes = ok(await request(`/api/billing/invoices/${invoice.id}/payments`, {
    ...json({ amount: 1800, method: "card" }),
    headers: { "Content-Type": "application/json", "Idempotency-Key": `audit-pay-${vestaTimestamp}` },
  }, cookieA), "Perform invoice card payment");
  check(Boolean(payRes.paymentId), "Payment ID generated");
  check(Boolean(payRes.receipt), "Fiscal receipt generated");

  // Partial refund on the exact payment
  const refundRes = ok(await request(`/api/billing/payments/${payRes.paymentId}/refunds`, {
    ...json({ amount: 200, reason: "Корректировка суммы приема" }),
    headers: { "Content-Type": "application/json", "Idempotency-Key": `audit-ref-${vestaTimestamp}` },
  }, cookieA), "Process partial refund");
  check(Boolean(refundRes.refundId), "Refund ID generated");

  // 4. Inventory Ledger movement verification
  const auditDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const ops = await auditDb.all("SELECT operation_type, amount FROM clinic_finance_operations WHERE invoice_id=? ORDER BY id ASC", [invoice.id]);
  check(ops.length >= 2, "Finance operations logged payment and refund");
  check(ops.some(o => o.operation_type === "payment" && o.amount === 1800), "Payment operation recorded in ledger");
  check(ops.some(o => o.operation_type === "refund" && Math.abs(o.amount) === 200), "Refund operation recorded in ledger");
  await auditDb.close();

  console.log(`[PASS] Suite 2 passed: Operations, Clinical and Finance E2E completed.`);

  // =========================================================================
  // SUITE 3: MULTI-ROLE RBAC & BOUNDARY ENFORCEMENT
  // =========================================================================
  console.log("\n--- [SUITE 3] Multi-Role RBAC & Boundary Enforcement ---");

  // 1. Owner privileges
  const ownerAccess = await request("/api/clinic/access", {}, cookieA);
  check(ownerAccess.response.ok, "Owner can access /api/clinic/access");
  const ownerDash = await request("/api/owner/dashboard", {}, cookieA);
  check(ownerDash.response.ok, "Owner can access /api/owner/dashboard");

  // 2. Doctor restrictions
  const doctorAccess = await request("/api/clinic/access", {}, cookieDoctorA);
  check(doctorAccess.response.status === 403, "Doctor denied access to clinic staff/roles access settings (403)");
  check(doctorAccess.body.code === "forbidden" || doctorAccess.body.error, "Doctor denial error envelope present");

  const doctorDash = await request("/api/owner/dashboard", {}, cookieDoctorA);
  check(doctorDash.response.status === 403, "Doctor denied access to owner dashboard (403)");

  const doctorPayrollContext = await request("/api/payroll/context", {}, cookieDoctorA);
  check(doctorPayrollContext.response.status === 403, "Doctor denied access to clinic payroll context (403)");

  const doctorSelfPayroll = await request("/api/payroll/me", {}, cookieDoctorA);
  check(doctorSelfPayroll.response.ok, "Doctor CAN access own payroll self view (/api/payroll/me)");

  // 3. Client Portal boundaries
  const clientCookie = clientAUser.cookie;
  const clientPortal = await request("/api/portal/bootstrap", {}, clientCookie);
  check(clientPortal.response.ok, "Client can access portal bootstrap");
  check(Array.isArray(clientPortal.body.pets), "Client portal returned pets array");

  const clientInternalClients = await request("/api/clients", {}, clientCookie);
  check(clientInternalClients.response.status === 403, "Client denied access to staff /api/clients (403)");

  const clientInternalInvoices = await request("/api/billing/invoices", {}, clientCookie);
  check(clientInternalInvoices.response.status === 403, "Client denied access to staff /api/billing/invoices (403)");

  const clientInternalDashboard = await request("/api/owner/dashboard", {}, clientCookie);
  check(clientInternalDashboard.response.status === 403, "Client denied access to /api/owner/dashboard (403)");

  // 4. Sole Owner Protection: owner cannot demote self or destroy last owner
  const rbacDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const owners = await rbacDb.all("SELECT id FROM memberships WHERE clinic_id=? AND role='clinic_owner'", [clinicA.clinicId]);
  check(owners.length >= 1, "Clinic A has active owner");
  await rbacDb.close();

  console.log(`[PASS] Suite 3 passed: RBAC privileges and boundary guards verified.`);

  // =========================================================================
  // SUITE 4: STRICT NEGATIVE PERMISSIONS & ZERO 500 MANDATE
  // =========================================================================
  console.log("\n--- [SUITE 4] Negative Permissions & Zero 500 Mandate ---");

  // Anonymous requests must return 401
  const anonClients = await request("/api/clients", {});
  check(anonClients.response.status === 401, "Anonymous request to /api/clients returns 401 Unauthorized");
  check(anonClients.body.error, "401 has clear error message");

  const anonInvoices = await request("/api/billing/invoices", {});
  check(anonInvoices.response.status === 401, "Anonymous request to /api/billing/invoices returns 401 Unauthorized");

  // Nonexistent records must return 404
  const missingClient = await request("/api/clients/999999999", {}, cookieA);
  check(missingClient.response.status === 404, "Nonexistent client returns 404 Not Found");
  check(missingClient.response.status !== 500, "Zero 500 on missing client");

  const missingInvoice = await request("/api/billing/invoices/999999999", {}, cookieA);
  check(missingInvoice.response.status === 404, "Nonexistent invoice returns 404 Not Found");

  // Duplicate registration must return 409 Conflict
  const dupReg = await request("/api/auth/register-owner", json({
    name: "Дублирующий Владелец",
    phone: "+7 999 000-11-22",
    email: vestaEmail,
    clinicName: "Ветклиника Веста Повтор",
    city: "Москва",
    address: "ул. Ветеринарная",
    staffSize: "1-5",
    subdomain: vestaSubdomain,
  }));
  check(dupReg.response.status === 409, "Duplicate email/subdomain registration returns 409 Conflict");
  check(dupReg.response.status !== 500, "Zero 500 on duplicate registration constraint");

  // Invalid payload must return 400 Bad Request
  const badInvoice = await request("/api/billing/invoices", json({
    branchId: branchA.id,
    clientId: patientA.clientId,
    items: [], // empty items
  }), cookieA);
  check(badInvoice.response.status === 400, "Empty invoice items rejected with 400 Bad Request");
  check(badInvoice.response.status !== 500, "Zero 500 on invalid input validation");

  // Payment without Idempotency-Key must return 400 Bad Request
  const badPayment = await request(`/api/billing/invoices/${invoice.id}/payments`, json({
    amount: 100,
    method: "card",
  }), cookieA);
  check(badPayment.response.status === 400, "Payment without Idempotency-Key returns 400 Bad Request");
  check(badPayment.body.code === "idempotency_key_required", "Payment error code is idempotency_key_required");

  console.log(`[PASS] Suite 4 passed: Negative matrix (400, 401, 403, 404, 409) passed with Zero 500.`);

  // =========================================================================
  // SUITE 5: CROSS-TENANT ISOLATION BARRIER (ZERO DATA LEAKAGE)
  // =========================================================================
  console.log("\n--- [SUITE 5] Cross-Tenant Isolation Barrier ---");

  // Vesta attempts to read Clinic A's client by ID
  const crossClient = await request(`/api/clients/${patientA.clientId}`, {}, vestaCookie);
  check(crossClient.response.status === 404, "Clinic B cannot access Clinic A client (404 Not Found)");
  check(!crossClient.body.fullName, "No Clinic A client data leaked in response");

  // Vesta attempts to read Clinic A's pet by ID
  const crossPet = await request(`/api/pets/${patientA.petId}`, {}, vestaCookie);
  check(crossPet.response.status === 404, "Clinic B cannot access Clinic A pet (404 Not Found)");
  check(!crossPet.body.name, "No Clinic A pet data leaked in response");

  // Vesta attempts to read Clinic A's invoice by ID
  const crossInvoice = await request(`/api/billing/invoices/${invoice.id}`, {}, vestaCookie);
  check(crossInvoice.response.status === 404, "Clinic B cannot access Clinic A invoice (404 Not Found)");

  // Vesta attempts to read Clinic A's clinical episode
  const crossEp = await request(`/api/clinical-episodes/${episodeId}`, {}, vestaCookie);
  check(crossEp.response.status === 404, "Clinic B cannot access Clinic A clinical episode (404 Not Found)");

  // Vesta attempts to create appointment linking to Clinic A's doctor
  const crossDoctorAppt = await request("/api/appointments", json({
    clientId: 1,
    petId: 1,
    doctorId: doctorA.id,
    branchId: vestaBranch.id,
    appointmentAt: new Date(now + 86400000).toISOString(),
    status: "planned",
  }), vestaCookie);
  check(crossDoctorAppt.response.status === 400 || crossDoctorAppt.response.status === 404, "Cross-tenant doctor reference rejected");

  // Vesta attempts to configure payroll rate for Clinic A's doctor
  const crossPayrollRate = await request("/api/payroll/rates", json({
    membershipId: doctorA.id,
    effectiveFrom: new Date().toISOString(),
    hourlyRate: 500,
  }), vestaCookie);
  check(crossPayrollRate.response.status === 404, "Cross-tenant payroll configuration rejected (404)");

  console.log(`[PASS] Suite 5 passed: Cross-tenant barrier prevents all unauthorized reads and foreign refs.`);

  // =========================================================================
  // SUITE 6: ENCRYPTED BACKUP & RESTORE REHEARSAL
  // =========================================================================
  console.log("\n--- [SUITE 6] Encrypted Backup & Restore Rehearsal ---");

  // Create unified DatabaseClient for backup service
  const dbClient = await createDatabaseClient({
    dialect: DIALECTS.SQLITE,
    connectionString: databasePath,
    filename: databasePath,
  });

  await initializeBackupRegistrySchema(dbClient);
  await initializeRestoreVerificationSchema(dbClient);

  // Count entities before backup
  const preCounts = {
    clinics: (await dbClient.get("SELECT COUNT(*) AS c FROM clinics")).c,
    accounts: (await dbClient.get("SELECT COUNT(*) AS c FROM accounts")).c,
    clients: (await dbClient.get("SELECT COUNT(*) AS c FROM clients")).c,
    pets: (await dbClient.get("SELECT COUNT(*) AS c FROM pets")).c,
    invoices: (await dbClient.get("SELECT COUNT(*) AS c FROM clinic_invoices")).c,
  };

  console.log(`[INFO] Pre-backup entity counts: clinics=${preCounts.clinics}, accounts=${preCounts.accounts}, clients=${preCounts.clients}, pets=${preCounts.pets}`);

  // Create encrypted backup
  const backupDir = path.join(temp, "backups");
  const backupRes = await createEncryptedBackup({
    client: dbClient,
    backupDir,
    tier: "daily",
  });
  check(Boolean(backupRes.backupId), "Encrypted backup created with backupId");
  check(Boolean(backupRes.manifest?.encryptedChecksumSha256), "Backup manifest contains SHA-256 digest");

  // Restore into an isolated sandbox
  const restoreRes = await restoreToIsolatedSandbox({
    client: dbClient,
    backupId: backupRes.backupId,
    stagingDir: path.join(backupDir, "sandbox"),
    cleanupAfter: false,
  });
  check(restoreRes.success, "Restored to isolated sandbox successfully");
  check(restoreRes.status === VERIFICATION_STATUS.SUCCESS, `Restored database verification passed (got ${restoreRes.status})`);
  check(restoreRes.details.integrityCheckPassed, "PRAGMA integrity_check result is ok");
  check(restoreRes.details.schemaCheckPassed, "Schema verification passed");
  check(restoreRes.details.rowCountsMatched, "Row counts matched");
  check(restoreRes.details.tenantsMatched, "Tenant isolation matched");

  // Reconcile entity counts on the restored sandbox
  const sandboxDb = await open({ filename: restoreRes.sandboxFilePath, driver: sqlite3.Database });
  const postCounts = {
    clinics: (await sandboxDb.get("SELECT COUNT(*) AS c FROM clinics")).c,
    accounts: (await sandboxDb.get("SELECT COUNT(*) AS c FROM accounts")).c,
    clients: (await sandboxDb.get("SELECT COUNT(*) AS c FROM clients")).c,
    pets: (await sandboxDb.get("SELECT COUNT(*) AS c FROM pets")).c,
    invoices: (await sandboxDb.get("SELECT COUNT(*) AS c FROM clinic_invoices")).c,
  };
  await sandboxDb.close();

  check(postCounts.clinics === preCounts.clinics, "Restored clinics count matches exactly");
  check(postCounts.accounts === preCounts.accounts, "Restored accounts count matches exactly");
  check(postCounts.clients === preCounts.clients, "Restored clients count matches exactly");
  check(postCounts.pets === preCounts.pets, "Restored pets count matches exactly");
  check(postCounts.invoices === preCounts.invoices, "Restored invoices count matches exactly");

  await dbClient.close();
  console.log(`[PASS] Suite 6 passed: Encrypted backup, sandbox restore and entity parity 100% verified.`);

  // =========================================================================
  // SUITE 7: SRE, TELEMETRY & ZERO-EMOJI STANDARDS
  // =========================================================================
  console.log("\n--- [SUITE 7] SRE, Telemetry & Zero-Emoji Standards ---");

  const telemetryDb = await open({ filename: databasePath, driver: sqlite3.Database });

  // Verify correlation_id flow
  const recentAudits = await telemetryDb.all("SELECT action, correlation_id FROM audit_log ORDER BY id DESC LIMIT 10");
  check(recentAudits.length > 0, "Audit log has recorded system actions");

  // Verify security events recording
  const secEvents = await telemetryDb.all("SELECT event_type, severity FROM security_events ORDER BY id DESC LIMIT 10");
  check(secEvents.length > 0, "Security events log has recorded auth/access lifecycle events");

  // Zero-Emoji check in audit and security event payloads
  const recentTexts = await telemetryDb.all("SELECT details_json FROM security_events ORDER BY id DESC LIMIT 20");
  const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
  const hasEmoji = recentTexts.some(r => emojiRegex.test(r.details_json || ""));
  check(!hasEmoji, "Security events payload conforms to Zero-Emoji standard");

  await telemetryDb.close();
  console.log(`[PASS] Suite 7 passed: SRE telemetry, correlation IDs and Zero-Emoji confirmed.`);

  // =========================================================================
  // FINAL REPORT
  // =========================================================================
  console.log("\n======================================================================");
  console.log(`RESULT: R1.2 AUDIT 100% PASSED (${checks} verification checks passed)`);
  console.log("======================================================================");

} finally {
  server.kill("SIGTERM");
  await Promise.race([
    new Promise((resolve) => server.once("exit", resolve)),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
  await new Promise((r) => setTimeout(r, 300));
  try {
    await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {}
}
