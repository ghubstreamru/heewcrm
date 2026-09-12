import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { seedDemoData, resetDemoDatabase } from "../src-server/demo/demo-seed-service.js";
import { initializeTestDatabase } from "./test-fixture.mjs";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-r1-demo-"));
const databasePath = path.join(temp, "database.sqlite");

console.log("======================================================================");
console.log("R1.3 AUDIT: DETERMINISTIC DEMO SEED & SAFE RESET SUITE");
console.log("======================================================================");
console.log(`[INFO] Isolated test sandbox in: ${temp}`);

await initializeTestDatabase({ projectRoot: root, databasePath });

let checks = 0;
let db;
function check(condition, message) {
  checks += 1;
  if (!condition) throw new Error(`[FAIL] ${message}`);
}

try {
  // =========================================================================
  // STEP 1: Execute Seed on Database
  // =========================================================================
  console.log("\n--- [STEP 1] Execute Seed on Database ---");
  db = await open({ filename: databasePath, driver: sqlite3.Database });

  const seedResult = await seedDemoData({ db, subdomain: "myclinic" });
  check(Boolean(seedResult.clinicId), "Seed returned clinic ID");
  check(seedResult.branchesCount >= 2, "Seed reported at least 2 branches");
  check(seedResult.clientsCount >= 4, "Seed reported at least 4 clients");
  check(seedResult.petsCount >= 5, "Seed reported at least 5 pets");

  // Verify the persisted state through a fresh connection. Besides matching a
  // real application restart, this prevents pending sqlite statement cleanup
  // from the large seed transaction from blocking the audit read phase.
  await db.close();
  db = await open({ filename: databasePath, driver: sqlite3.Database });

  // =========================================================================
  // STEP 2: Deep Entity & Relationship Verification
  // =========================================================================
  console.log("\n--- [STEP 2] Deep Entity & Relationship Verification ---");

  // 1. Clinic and Branches
  const clinic = await db.get("SELECT id, subdomain, name FROM clinics WHERE subdomain = 'myclinic'");
  check(Boolean(clinic), "Clinic 'myclinic' exists in database");
  const branches = await db.all("SELECT id, name FROM clinic_branches WHERE subdomain = ?", [clinic.subdomain]);
  check(branches.length >= 2, `Branches count >= 2 (got ${branches.length})`);

  // 2. Accounts and Memberships
  const accounts = await db.all(
    "SELECT a.email, m.role FROM accounts a JOIN memberships m ON m.account_id = a.id WHERE m.clinic_id = ?",
    [clinic.id]
  );
  check(accounts.some(a => a.email === "demo@heew.ru" && a.role === "clinic_owner"), "Owner account seeded with clinic_owner role");
  check(accounts.some(a => a.email === "anna@ibolit.ru" && a.role === "doctor"), "Doctor Anna seeded with doctor role");
  check(accounts.some(a => a.email === "kuznetsov@ibolit.ru" && a.role === "doctor"), "Doctor Kuznetsov seeded with doctor role");
  check(accounts.some(a => a.email === "maria@mail.ru" && a.role === "client"), "Client Maria seeded with client role");

  // 3. Clients and Diverse Pets
  const clients = await db.all("SELECT id, full_name FROM clients WHERE clinic_id = ?", [clinic.id]);
  check(clients.length >= 4, `Clients count >= 4 (got ${clients.length})`);

  const pets = await db.all("SELECT id, alias, type, client_id FROM pets WHERE clinic_id = ?", [clinic.id]);
  check(pets.length >= 5, `Pets count >= 5 (got ${pets.length})`);
  check(pets.some(p => p.type === "cat" && p.alias === "Барсик"), "Pet Барсик (cat) seeded");
  check(pets.some(p => p.type === "dog" && p.alias === "Рекс"), "Pet Рекс (dog) seeded");
  check(pets.some(p => p.type === "other" && p.alias === "Роджер"), "Pet Роджер (other) seeded");

  // 4. Client Portal Binding
  const portalBinding = await db.get(
    "SELECT b.id, a.email FROM client_portal_bindings b JOIN memberships m ON m.id = b.membership_id JOIN accounts a ON a.id = m.account_id WHERE b.clinic_id = ?",
    [clinic.id]
  );
  check(Boolean(portalBinding), "Client portal binding present for Maria");
  check(portalBinding.email === "maria@mail.ru", "Portal binding linked to maria@mail.ru");

  // 5. Schedules and Appointments
  const schedules = await db.all("SELECT id FROM doctor_schedule_intervals WHERE clinic_id = ?", [clinic.id]);
  check(schedules.length >= 3, `Doctor schedule intervals present (got ${schedules.length})`);

  const appointments = await db.all("SELECT id, status, channel, amount FROM clinic_appointments WHERE clinic_id = ?", [clinic.id]);
  check(appointments.length >= 4, `Appointments seeded across statuses (got ${appointments.length})`);
  check(appointments.some(a => a.status === "done"), "Done appointment present");
  check(appointments.some(a => a.status === "in_progress"), "In_progress appointment present");
  check(appointments.some(a => a.status === "planned"), "Planned appointment present");
  check(appointments.some(a => a.status === "cancelled"), "Cancelled appointment present");

  // 6. Clinical Records and Episodes
  const episodes = await db.all("SELECT id, appointment_id FROM clinical_episodes WHERE clinic_id = ?", [clinic.id]);
  check(episodes.length >= 2, `Clinical episodes created (got ${episodes.length})`);

  const medicalRecords = await db.all("SELECT id, complaint, diagnosis, record_type FROM medical_records WHERE clinic_id = ?", [clinic.id]);
  check(medicalRecords.length >= 2, `Medical records created (got ${medicalRecords.length})`);
  check(medicalRecords.some(m => m.diagnosis && m.diagnosis.includes("гастрит")), "Gastritis medical record diagnosis seeded");

  const prescriptions = await db.all("SELECT id, name FROM medical_record_items WHERE clinic_id = ? AND item_type = 'prescription'", [clinic.id]);
  check(prescriptions.length >= 1, `Medical record prescription items seeded (got ${prescriptions.length})`);

  // 7. Vaccines and Vaccinations
  const vaccines = await db.all("SELECT id, name, manufacturer FROM vaccine_catalog WHERE clinic_id = ?", [clinic.id]);
  check(vaccines.length >= 4, `Vaccine catalog populated (got ${vaccines.length})`);
  check(vaccines.some(v => v.name.includes("Nobivac")), "Nobivac vaccine in catalog");

  const vacRecords = await db.all("SELECT id, batch_number FROM vaccination_records WHERE clinic_id = ?", [clinic.id]);
  check(vacRecords.length >= 1, `Vaccination records present (got ${vacRecords.length})`);

  const reminders = await db.all("SELECT id, status FROM vaccination_reminders WHERE clinic_id = ?", [clinic.id]);
  check(reminders.length >= 1, `Vaccination reminders scheduled (got ${reminders.length})`);

  // 8. Inventory Warehouses, Items and Movements
  const warehouses = await db.all("SELECT id, code FROM inventory_warehouses WHERE clinic_id = ?", [clinic.id]);
  check(warehouses.length >= 2, `Warehouses seeded (got ${warehouses.length})`);

  const categories = await db.all("SELECT id, code FROM inventory_categories WHERE clinic_id = ?", [clinic.id]);
  check(categories.length >= 3, `Inventory categories seeded (got ${categories.length})`);

  const items = await db.all("SELECT id, code, sale_price FROM inventory_items WHERE clinic_id = ?", [clinic.id]);
  check(items.length >= 4, `Inventory items seeded (got ${items.length})`);

  const movements = await db.all("SELECT id, quantity_delta FROM inventory_stock_movements WHERE clinic_id = ?", [clinic.id]);
  check(movements.length >= 4, `Inventory stock movements logged (got ${movements.length})`);

  // 9. Invoices, Payments and Cash Shifts
  const cashShifts = await db.all("SELECT id, status FROM clinic_cash_shifts WHERE clinic_id = ? AND status = 'open'", [clinic.id]);
  check(cashShifts.length >= 1, "Open cash shift present");

  const invoices = await db.all("SELECT id, status, amount, paid_amount FROM clinic_invoices WHERE clinic_id = ?", [clinic.id]);
  check(invoices.some(i => i.status === "paid"), "Paid invoice present");
  check(invoices.some(i => i.status === "open"), "Open invoice present");
  check(invoices.some(i => i.status === "draft"), "Draft invoice present");

  const payments = await db.all("SELECT id, amount, method FROM clinic_payments WHERE subdomain = ?", ["myclinic"]);
  check(payments.length >= 2, `Payments recorded (got ${payments.length})`);

  const financeOps = await db.all("SELECT id, operation_type, amount FROM clinic_finance_operations WHERE clinic_id = ?", [clinic.id]);
  check(financeOps.length >= 2, `Finance ledger operations recorded (got ${financeOps.length})`);

  const fiscalReceipts = await db.all("SELECT id, fiscal_number FROM fiscal_receipts WHERE clinic_id = ?", [clinic.id]);
  check(fiscalReceipts.length >= 2, `Fiscal receipts registered (got ${fiscalReceipts.length})`);

  // 10. Communications
  const commTemplates = await db.all("SELECT id, name FROM communication_templates WHERE clinic_id = ?", [clinic.id]);
  check(commTemplates.length >= 3, `Communication templates seeded (got ${commTemplates.length})`);

  // 11. AI Assistants and Conversations
  const aiAgents = await db.all("SELECT id, code, name FROM ai_agents WHERE clinic_id = ?", [clinic.id]);
  check(aiAgents.length >= 2, `AI agents seeded (got ${aiAgents.length})`);

  const aiMessages = await db.all("SELECT id, role, content_redacted FROM ai_conversation_messages WHERE clinic_id = ?", [clinic.id]);
  check(aiMessages.length >= 2, `AI conversation dialogue seeded (got ${aiMessages.length})`);

  // 12. Payroll Holidays
  const holidays = await db.all("SELECT id, holiday_date FROM payroll_holidays WHERE clinic_id = ?", [clinic.id]);
  check(holidays.length >= 4, `Payroll holidays seeded (got ${holidays.length})`);

  console.log(`[PASS] Step 2 passed: All 12 domain subsystems verified with deep integrity.`);

  // =========================================================================
  // STEP 3: Idempotency Verification
  // =========================================================================
  console.log("\n--- [STEP 3] Idempotency Verification ---");
  const countSnapshot1 = {
    clients: (await db.get("SELECT COUNT(*) as c FROM clients WHERE clinic_id = ?", [clinic.id])).c,
    pets: (await db.get("SELECT COUNT(*) as c FROM pets WHERE clinic_id = ?", [clinic.id])).c,
    services: (await db.get("SELECT COUNT(*) as c FROM clinic_services WHERE clinic_id = ?", [clinic.id])).c,
    invoices: (await db.get("SELECT COUNT(*) as c FROM clinic_invoices WHERE clinic_id = ?", [clinic.id])).c,
    items: (await db.get("SELECT COUNT(*) as c FROM inventory_items WHERE clinic_id = ?", [clinic.id])).c,
  };

  // Reproduce a stale custom-role assignment from an older demo seed. The
  // refresh must reconcile it instead of violating the membership PK.
  const assignedRole = await db.get(
    `SELECT mra.membership_id, mra.role_id
       FROM membership_role_assignments mra
       JOIN memberships m ON m.id = mra.membership_id
      WHERE m.clinic_id = ? LIMIT 1`,
    [clinic.id]
  );
  if (assignedRole) {
    const alternateRole = await db.get(
      "SELECT id FROM clinic_roles WHERE clinic_id = ? AND id != ? LIMIT 1",
      [clinic.id, assignedRole.role_id]
    );
    if (alternateRole) {
      await db.run(
        "UPDATE membership_role_assignments SET role_id = ? WHERE membership_id = ?",
        [alternateRole.id, assignedRole.membership_id]
      );
    }
  }

  // Re-run seed on the same database
  await seedDemoData({ db, subdomain: "myclinic" });

  const countSnapshot2 = {
    clients: (await db.get("SELECT COUNT(*) as c FROM clients WHERE clinic_id = ?", [clinic.id])).c,
    pets: (await db.get("SELECT COUNT(*) as c FROM pets WHERE clinic_id = ?", [clinic.id])).c,
    services: (await db.get("SELECT COUNT(*) as c FROM clinic_services WHERE clinic_id = ?", [clinic.id])).c,
    invoices: (await db.get("SELECT COUNT(*) as c FROM clinic_invoices WHERE clinic_id = ?", [clinic.id])).c,
    items: (await db.get("SELECT COUNT(*) as c FROM inventory_items WHERE clinic_id = ?", [clinic.id])).c,
  };

  check(countSnapshot1.clients === countSnapshot2.clients, "Clients count unchanged after second seed");
  check(countSnapshot1.pets === countSnapshot2.pets, "Pets count unchanged after second seed");
  check(countSnapshot1.services === countSnapshot2.services, "Services count unchanged after second seed");
  check(countSnapshot1.invoices === countSnapshot2.invoices, "Invoices count unchanged after second seed");
  check(countSnapshot1.items === countSnapshot2.items, "Inventory items count unchanged after second seed");

  await db.close();
  db = null;
  console.log(`[PASS] Step 3 passed: 100% idempotent; second seed produced zero duplicate records.`);

  // =========================================================================
  // STEP 4: Production Protection Security Gate
  // =========================================================================
  console.log("\n--- [STEP 4] Production Protection Security Gate ---");

  // Test 4.1: Attempt reset in production environment
  const originalEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    let threwProd = false;
    try {
      await resetDemoDatabase({ dbPath: databasePath, allowReset: true });
    } catch (err) {
      threwProd = true;
      check(err.message.includes("production environment"), "Production reset blocked with critical error message");
    }
    check(threwProd, "Demo reset blocked when NODE_ENV is production");
  } finally {
    process.env.NODE_ENV = originalEnv;
  }

  // Test 4.2: Attempt reset without authorization flag
  let threwUnauth = false;
  try {
    await resetDemoDatabase({ dbPath: databasePath, allowReset: false });
  } catch (err) {
    threwUnauth = true;
    check(err.message.includes("explicit authorization"), "Unauthorized reset blocked with forbidden error message");
  }
  check(threwUnauth, "Demo reset blocked when allowReset is false");

  console.log(`[PASS] Step 4 passed: Production safety gates and authorization checks strictly enforced.`);

  // =========================================================================
  // FINAL RESULT
  // =========================================================================
  console.log("\n======================================================================");
  console.log(`RESULT: R1.3 DEMO SEED AUDIT 100% PASSED (${checks} verification checks passed)`);
  console.log("======================================================================");

} finally {
  if (db) {
    try { await db.close(); } catch {}
  }
  try {
    await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch {}
}
