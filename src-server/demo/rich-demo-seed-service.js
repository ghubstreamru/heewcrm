import crypto from "node:crypto";
import { populateRussianHolidays } from "../payroll/payroll.js";

// Deterministic bcrypt password hashes for standard users:
// Passwords: admin123, owner123, doctor123, client123
export const DEMO_PASSWORD_HASHES = Object.freeze({
  admin: "$2b$12$1wGmLO9ZY7l0JNgv8dOt0OrzSTyv.BTkF9l4.v2c3ChQjlWfVFfI6",
  owner: "$2b$12$F3Vy7s2XgOX5ZngtGyxlp.jRTcmmMR2CjOT7x5G8.FZPQz8YHP/Ni",
  doctor: "$2b$12$pCHCfQkMYRi43Lg7ew5a4ex5isJvZc9jawkL.VPt3BySewttnCN7.",
  client: "$2b$12$Ru6fgof9cVGpwJIh2cc8HuaoEXHwpYZ5oWbVPZU5TRGnTQ5qljhTy",
});

/**
 * Seeds a comprehensive, realistic, fully interconnected demo dataset
 * for the "myclinic" veterinary hospital.
 *
 * @param {object} options
 * @param {object} options.db - SQLite database client handle (from sqlite package)
 * @param {string} [options.subdomain='myclinic']
 * @param {string} [options.clinicName='Ветеринарный госпиталь "Айболит"']
 * @returns {Promise<object>} Summary of seeded entities
 */
export async function seedRichDemoData({
  db,
  subdomain = "myclinic",
  clinicName = 'Ветеринарный госпиталь "Айболит"',
} = {}) {
  if (!db) throw new Error("[CRITICAL] Database handle is required for seedRichDemoData");

  console.log(`[INFO] Starting rich veterinary demo seed for clinic [${subdomain}]...`);

  const nowMs = Date.now();
  const dayMs = 86400000;
  const hourMs = 3600000;

  const iso = (timestamp) => new Date(timestamp).toISOString();
  const dtStr = (timestamp) => new Date(timestamp).toISOString().replace("T", " ").slice(0, 19);
  const dateStr = (timestamp) => new Date(timestamp).toISOString().slice(0, 10);

  // =========================================================================
  // 1. CLINIC
  // =========================================================================
  let clinic = await db.get("SELECT id, subdomain, name FROM clinics WHERE subdomain = ?", [subdomain]);
  if (!clinic) {
    const res = await db.run(
      `INSERT INTO clinics (subdomain, name, city, address, staff_size, timezone, is_sandbox)
       VALUES (?, ?, 'Москва', 'ул. Ленина, д. 10', '6-15', 'Europe/Moscow', 0)`,
      [subdomain, clinicName]
    );
    clinic = { id: res.lastID, subdomain, name: clinicName };
  } else {
    await db.run(
      "UPDATE clinics SET name = ?, city = 'Москва', address = 'ул. Ленина, д. 10', is_sandbox = 0 WHERE id = ?",
      [clinicName, clinic.id]
    );
  }
  const clinicId = clinic.id;

  // =========================================================================
  // 1.1 SAFE CLEANUP IN REVERSE DEPENDENCY ORDER
  // =========================================================================
  console.log(`[INFO] Cleaning mutable clinic data for [${subdomain}] (clinicId=${clinicId})...`);

  // Temporarily disable immutable triggers to allow resetting demo clinic state
  const triggersToDrop = [
    "trg_fiscal_receipts_no_update",
    "trg_fiscal_receipts_no_delete",
    "trg_inpatient_observations_no_update",
    "trg_inpatient_observations_no_delete",
    "trg_custom_records_no_delete",
    "trg_custom_object_definition_lifecycle",
  ];
  for (const trg of triggersToDrop) {
    try {
      await db.exec(`DROP TRIGGER IF EXISTS ${trg}`);
    } catch (e) {
      console.warn(`[WARN] Could not drop trigger ${trg}: ${e.message}`);
    }
  }

  // Restore any deactivated or destroyed custom object definitions (e.g. lab_referral, insurance_policy)
  try {
    await db.run(
      `UPDATE object_definitions SET status = 'active' WHERE clinic_id = ? AND definition_type = 'custom'`,
      [clinicId]
    );
    await db.run(
      `UPDATE view_definitions SET status = 'active' WHERE clinic_id = ? AND name = 'Все записи'`,
      [clinicId]
    );
  } catch (e) {
    console.warn(`[WARN] Could not restore custom objects: ${e.message}`);
  }

  // Dependent tables in strict reverse-foreign-key order
  const cleanupTables = [
    "inpatient_observations",
    "inpatient_admissions",
    "laboratory_results",
    "laboratory_reports",
    "laboratory_sample_events",
    "laboratory_samples",
    "laboratory_order_billing_links",
    "laboratory_order_tests",
    "laboratory_orders",
    "fiscal_receipts",
    "clinic_finance_operations",
    "clinic_payments",
    "clinic_invoice_items",
    "clinic_invoices",
    "clinic_cash_shifts",
    "medical_record_items",
    "medical_records",
    "clinical_episodes",
    "clinic_appointments",
    "clinic_clients",
    "vaccination_reminders",
    "vaccination_records",
    "vaccine_catalog",
    "doctor_schedule_intervals",
    "doctor_schedule_templates",
    "clinic_tasks",
    "communication_templates",
    "ai_conversation_messages",
    "ai_conversations",
    "ai_agents",
    "pet_medication_logs",
    "pet_health_diary_entries",
    "pet_access",
    "client_portal_bindings",
    "client_portal_invitations",
    "reception_cases",
    "custom_object_record_values",
    "custom_object_records",
    "relation_values",
    "pets",
    "clients",
  ];

  await db.run("PRAGMA foreign_keys = OFF");
  for (const tbl of cleanupTables) {
    try {
      if (tbl === "clinic_invoice_items") {
        await db.run(
          `DELETE FROM clinic_invoice_items WHERE invoice_id IN (SELECT id FROM clinic_invoices WHERE clinic_id = ?)`,
          [clinicId]
        );
      } else if (tbl === "clinic_appointments" || tbl === "clinic_clients") {
        await db.run(`DELETE FROM "${tbl}" WHERE subdomain = ? OR clinic_id = ?`, [subdomain, clinicId]);
      } else if (tbl === "relation_values") {
        // Keep system manager relations, clear custom record relations
        await db.run(
          `DELETE FROM relation_values WHERE clinic_id = ? AND relation_definition_id != '6c36677a-ac63-4b72-b727-6f59c9c0841c'`,
          [clinicId]
        );
      } else {
        await db.run(`DELETE FROM "${tbl}" WHERE clinic_id = ?`, [clinicId]);
      }
    } catch (err) {
      console.warn(`[WARN] Could not clean table ${tbl}: ${err.message}`);
    }
  }
  await db.run("PRAGMA foreign_keys = ON");

  // =========================================================================
  // 2. CLINIC BRANCHES
  // =========================================================================
  console.log("[INFO] Seeding branches...");
  const branchesDef = [
    {
      name: "Айболит Центр",
      city: "Москва",
      address: "ул. Ленина, д. 10",
      phone: "+7 (495) 100-20-30",
      email: "center@ibolit.ru",
      working_hours: "Круглосуточно (24/7)",
      is_primary: 1,
    },
    {
      name: "Айболит Север",
      city: "Москва",
      address: "пр-т Мира, д. 84",
      phone: "+7 (495) 200-30-40",
      email: "north@ibolit.ru",
      working_hours: "Пн-Вс: 09:00 - 21:00",
      is_primary: 0,
    },
  ];

  const branches = [];
  for (let i = 0; i < branchesDef.length; i++) {
    const b = branchesDef[i];
    let branch = null;

    if (i === 0 && subdomain === "myclinic") {
      branch = await db.get("SELECT id, name FROM clinic_branches WHERE id = ?", [clinicId]);
      if (!branch) {
        // If an existing branch had this name with another ID, rename it to preserve FK integrity
        await db.run(
          "UPDATE clinic_branches SET name = 'Айболит Юг', name_normalized = 'айболит юг' WHERE subdomain = ? AND name = ?",
          [subdomain, b.name]
        );
        await db.run(
          `INSERT INTO clinic_branches (id, subdomain, name, name_normalized, city, address, phone, email, working_hours, is_primary, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
          [clinicId, subdomain, b.name, b.name.toLowerCase(), b.city, b.address, b.phone, b.email, b.working_hours, b.is_primary]
        );
        branch = { id: clinicId, ...b };
      }
    } else {
      branch = await db.get(
        "SELECT id, name FROM clinic_branches WHERE subdomain = ? AND name = ?",
        [subdomain, b.name]
      );
      if (!branch) {
        const res = await db.run(
          `INSERT INTO clinic_branches (subdomain, name, name_normalized, city, address, phone, email, working_hours, is_primary, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
          [subdomain, b.name, b.name.toLowerCase(), b.city, b.address, b.phone, b.email, b.working_hours, b.is_primary]
        );
        branch = { id: res.lastID, ...b };
      }
    }
    branches.push(branch);
  }

  // =========================================================================
  // 3. ACCOUNTS AND MEMBERSHIPS (VALID ROLES ONLY)
  // =========================================================================
  console.log("[INFO] Seeding accounts and staff memberships...");
  const staffDef = [
    {
      username: "admin",
      email: "admin@heew.com",
      name: "Александр Руководитель",
      phone: "+7 (999) 000-00-01",
      role: "super_admin",
      clinicId: null,
      pw: DEMO_PASSWORD_HASHES.admin,
    },
    {
      username: "owner",
      email: "demo@heew.ru",
      name: "Дмитрий Алексеев",
      phone: "+7 999 999 99 99",
      role: "clinic_owner",
      clinicId,
      pw: DEMO_PASSWORD_HASHES.owner,
    },
    {
      username: "anna",
      email: "anna@ibolit.ru",
      name: "Д-р Анна Смирнова",
      phone: "+7 (999) 100-11-33",
      role: "doctor",
      clinicId,
      pw: DEMO_PASSWORD_HASHES.doctor,
    },
    {
      username: "kuznetsov",
      email: "kuznetsov@ibolit.ru",
      name: "Д-р Алексей Кузнецов",
      phone: "+7 (999) 100-11-44",
      role: "doctor",
      clinicId,
      pw: DEMO_PASSWORD_HASHES.doctor,
    },
    {
      username: "vasilieva",
      email: "vasilieva@ibolit.ru",
      name: "Д-р Елена Васильева",
      phone: "+7 (999) 100-11-55",
      role: "doctor",
      clinicId,
      pw: DEMO_PASSWORD_HASHES.doctor,
    },
    {
      username: "morozov",
      email: "morozov@ibolit.ru",
      name: "Д-р Михаил Морозов",
      phone: "+7 (999) 100-11-66",
      role: "doctor",
      clinicId,
      pw: DEMO_PASSWORD_HASHES.doctor,
    },
    {
      username: "sokolova_doc",
      email: "sokolova.doc@ibolit.ru",
      name: "Д-р Дарья Соколова",
      phone: "+7 (999) 100-11-77",
      role: "doctor",
      clinicId,
      pw: DEMO_PASSWORD_HASHES.doctor,
    },
    {
      username: "melnikova",
      email: "melnikova@ibolit.ru",
      name: "Ольга Мельникова",
      phone: "+7 (999) 100-11-88",
      role: "doctor", // system role in memberships
      clinicId,
      pw: DEMO_PASSWORD_HASHES.owner,
      customRoleCode: "registrar",
    },
    {
      username: "popova",
      email: "popova@ibolit.ru",
      name: "Ирина Попова",
      phone: "+7 (999) 100-11-99",
      role: "doctor", // system role in memberships
      clinicId,
      pw: DEMO_PASSWORD_HASHES.doctor,
      customRoleCode: "assistant",
    },
    {
      username: "maria",
      email: "maria@mail.ru",
      name: "Мария Орлова",
      phone: "+7 (999) 111-22-33",
      role: "client",
      clinicId,
      pw: DEMO_PASSWORD_HASHES.client,
    },
    {
      username: "petrov",
      email: "petrov@mail.ru",
      name: "Иван Петров",
      phone: "+7 (999) 222-33-44",
      role: "client",
      clinicId,
      pw: DEMO_PASSWORD_HASHES.client,
    },
  ];

  const members = {};
  for (const s of staffDef) {
    let acc = await db.get(
      "SELECT id, name, email, username FROM accounts WHERE lower(email) = lower(?) OR (username = ? AND (lower(email) = 'owner@ibolit.ru' OR lower(email) = 'demo@heew.ru')) OR username = ?",
      [s.email, s.username, s.username]
    );
    if (!acc) {
      const res = await db.run(
        `INSERT INTO accounts (name, email, username, phone, password_hash, is_banned)
         VALUES (?, ?, ?, ?, ?, 0)`,
        [s.name, s.email, s.username, s.phone, s.pw]
      );
      acc = { id: res.lastID, name: s.name, email: s.email, username: s.username };
    } else {
      if (s.role === "super_admin") {
        await db.run(
          "UPDATE accounts SET name = ?, email = ?, username = ?, phone = ? WHERE id = ?",
          [s.name, s.email, s.username, s.phone, acc.id]
        );
      } else {
        await db.run(
          "UPDATE accounts SET name = ?, email = ?, username = ?, phone = ?, password_hash = ? WHERE id = ?",
          [s.name, s.email, s.username, s.phone, s.pw, acc.id]
        );
      }
    }

    let mem = await db.get(
      "SELECT id, role, username FROM memberships WHERE (account_id = ? OR username = ?) AND (clinic_id = ? OR (clinic_id IS NULL AND ? IS NULL))",
      [acc.id, s.username, s.clinicId, s.clinicId]
    );
    if (!mem) {
      const res = await db.run(
        `INSERT INTO memberships (account_id, clinic_id, username, role, is_banned)
         VALUES (?, ?, ?, ?, 0)`,
        [acc.id, s.clinicId, s.username, s.role]
      );
      mem = { id: res.lastID, role: s.role, username: s.username };
    } else {
      await db.run(
        "UPDATE memberships SET account_id = ?, username = ?, role = ?, is_banned = 0 WHERE id = ?",
        [acc.id, s.username, s.role, mem.id]
      );
    }

    // Custom role assignment if needed
    if (s.customRoleCode) {
      const cRole = await db.get(
        "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = ?",
        [clinicId, s.customRoleCode]
      );
      if (cRole) {
        const existingAssign = await db.get(
          "SELECT membership_id, role_id FROM membership_role_assignments WHERE membership_id = ?",
          [mem.id]
        );
        if (!existingAssign) {
          await db.run(
            "INSERT INTO membership_role_assignments (membership_id, role_id, assigned_by_account_id) VALUES (?, ?, ?)",
            [mem.id, cRole.id, 1]
          );
        } else if (existingAssign.role_id !== cRole.id) {
          await db.run(
            "UPDATE membership_role_assignments SET role_id = ?, assigned_by_account_id = ?, assigned_at = CURRENT_TIMESTAMP WHERE membership_id = ?",
            [cRole.id, 1, mem.id]
          );
        }
      }
    }

    members[s.username] = {
      accountId: acc.id,
      membershipId: mem.id,
      role: mem.role,
      name: s.name,
      email: s.email,
    };
  }

  // =========================================================================
  // 4. DOCTOR SCHEDULE INTERVALS
  // =========================================================================
  console.log("[INFO] Seeding doctor shifts and schedules...");
  const activeDoctorKeys = ["owner", "anna", "kuznetsov", "vasilieva", "morozov", "sokolova_doc"];
  for (let d = -7; d <= 14; d++) {
    const shiftDate = new Date(nowMs + d * dayMs);

    for (let i = 0; i < activeDoctorKeys.length; i++) {
      const docKey = activeDoctorKeys[i];
      const doc = members[docKey];
      if (!doc) continue;

      const isWorking = (d + i) % 3 !== 0;
      if (!isWorking) continue;

      const branch = (i % 2 === 0) ? branches[0] : branches[1];

      const startShift = new Date(shiftDate);
      startShift.setHours(9, 0, 0, 0);
      const endShift = new Date(shiftDate);
      endShift.setHours(21, 0, 0, 0);

      await db.run(
        `INSERT INTO doctor_schedule_intervals (clinic_id, branch_id, doctor_membership_id, interval_type, starts_at, ends_at)
         VALUES (?, ?, ?, 'working_shift', ?, ?)`,
        [clinicId, branch.id, doc.membershipId, startShift.toISOString(), endShift.toISOString()]
      );
    }
  }

  // =========================================================================
  // 5. INVENTORY: UNITS, WAREHOUSES, CATEGORIES, ITEMS & BATCHES (FEFO)
  // =========================================================================
  console.log("[INFO] Seeding inventory and FEFO batches...");

  // Units
  const unitsDef = [
    { code: "piece", name: "Штука", symbol: "шт", precision: 0 },
    { code: "milliliter", name: "Миллилитр", symbol: "мл", precision: 2 },
    { code: "gram", name: "Грамм", symbol: "г", precision: 2 },
    { code: "package", name: "Упаковка", symbol: "уп", precision: 0 },
    { code: "dose", name: "Доза", symbol: "доз", precision: 0 },
  ];
  const units = {};
  for (const u of unitsDef) {
    let unit = await db.get("SELECT id FROM inventory_units WHERE clinic_id = ? AND code = ?", [clinicId, u.code]);
    if (!unit) {
      const uId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_units (id, clinic_id, code, name, symbol, precision, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [uId, clinicId, u.code, u.name, u.symbol, u.precision, members.owner.accountId]
      );
      unit = { id: uId };
    }
    units[u.code] = unit.id;
  }

  // Warehouses
  const whDef = [
    { code: "WH-CENTRAL", name: "Основной аптечный склад (Центр)", branchId: branches[0].id },
    { code: "WH-SURGERY", name: "Хирургический блок (Центр)", branchId: branches[0].id },
    { code: "WH-ICU", name: "Отделение реанимации (ОРИТ)", branchId: branches[0].id },
    { code: "WH-NORTH", name: "Расходный склад (Север)", branchId: branches[1].id },
  ];
  const warehouses = {};
  for (const w of whDef) {
    let wh = await db.get("SELECT id FROM inventory_warehouses WHERE clinic_id = ? AND code = ?", [clinicId, w.code]);
    if (!wh) {
      const whId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_warehouses (id, clinic_id, branch_id, code, name, status, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, 'active', ?)`,
        [whId, clinicId, w.branchId, w.code, w.name, members.owner.accountId]
      );
      wh = { id: whId };
    }
    warehouses[w.code] = wh.id;
  }

  // Categories
  const catDef = [
    { code: "CAT-VACCINES", name: "Биопрепараты и вакцины" },
    { code: "CAT-ANESTHESIA", name: "Наркоз и анестезия" },
    { code: "CAT-ANTIBIOTICS", name: "Антибиотики и противомикробные" },
    { code: "CAT-THERAPY", name: "Фармакология и терапия" },
    { code: "CAT-INFUSION", name: "Инфузионные растворы" },
    { code: "CAT-SUTURE", name: "Шовный материал и хирургия" },
    { code: "CAT-CONSUMABLES", name: "Расходные материалы и уход" },
  ];
  const categories = {};
  for (const c of catDef) {
    let cat = await db.get("SELECT id FROM inventory_categories WHERE clinic_id = ? AND code = ?", [clinicId, c.code]);
    if (!cat) {
      const catId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_categories (id, clinic_id, code, name, status, created_by_account_id)
         VALUES (?, ?, ?, ?, 'active', ?)`,
        [catId, clinicId, c.code, c.name, members.owner.accountId]
      );
      cat = { id: catId };
    }
    categories[c.code] = cat.id;
  }

  // Items definition with FEFO batches
  const itemsDef = [
    {
      code: "ITEM-NOBIVAC-DHPPI",
      name: "Вакцина Nobivac DHPPI (собаки)",
      category: "CAT-VACCINES",
      unit: "dose",
      price: 1200,
      minStock: 15,
      batches: [
        { batch: "L402A01", days: 25, purchasePrice: 580, qty: 12, wh: "WH-CENTRAL" },
        { batch: "L510B02", days: 420, purchasePrice: 620, qty: 80, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-NOBIVAC-RABIES",
      name: "Вакцина Nobivac Rabies (бешенство)",
      category: "CAT-VACCINES",
      unit: "dose",
      price: 900,
      minStock: 20,
      batches: [
        { batch: "R-1020", days: 360, purchasePrice: 420, qty: 65, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-PUREVAX-RCP",
      name: "Вакцина Purevax RCP (кошки)",
      category: "CAT-VACCINES",
      unit: "dose",
      price: 1400,
      minStock: 15,
      batches: [
        { batch: "PV-8891", days: 280, purchasePrice: 720, qty: 45, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-PROPOFOL",
      name: "Пропофол 1% эмульсия 20 мл",
      category: "CAT-ANESTHESIA",
      unit: "milliliter",
      price: 30,
      minStock: 100,
      batches: [
        { batch: "P1102", days: 40, purchasePrice: 14, qty: 60, wh: "WH-SURGERY" },
        { batch: "P2205", days: 500, purchasePrice: 16, qty: 300, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-ZOLETIL-100",
      name: "Золетил 100 (флакон с лиофилизатом)",
      category: "CAT-ANESTHESIA",
      unit: "piece",
      price: 3200,
      minStock: 5,
      batches: [
        { batch: "Z-901B", days: 365, purchasePrice: 1950, qty: 10, wh: "WH-SURGERY" },
      ],
    },
    {
      code: "ITEM-OMEPRAZOLE",
      name: "Омепразол 10 мг (капсулы)",
      category: "CAT-THERAPY",
      unit: "package",
      price: 180,
      minStock: 20,
      batches: [
        { batch: "OM-2024", days: 600, purchasePrice: 85, qty: 45, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-CERENIA",
      name: "Серения (маропитант) раствор 20 мл",
      category: "CAT-THERAPY",
      unit: "milliliter",
      price: 320,
      minStock: 20,
      batches: [
        { batch: "SER-77", days: 320, purchasePrice: 220, qty: 40, wh: "WH-ICU" },
      ],
    },
    {
      code: "ITEM-SYNULOX-RTU",
      name: "Синулокс RTU инъекционный 40 мл",
      category: "CAT-ANTIBIOTICS",
      unit: "milliliter",
      price: 60,
      minStock: 80,
      batches: [
        { batch: "SN-304", days: 340, purchasePrice: 38, qty: 120, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-RINGER-LOCK",
      name: "Раствор Рингера-Локка 500 мл",
      category: "CAT-INFUSION",
      unit: "piece",
      price: 150,
      minStock: 30,
      batches: [
        { batch: "RL-441", days: 450, purchasePrice: 65, qty: 70, wh: "WH-ICU" },
      ],
    },
    {
      code: "ITEM-NACL-09",
      name: "Физраствор NaCl 0.9% 400 мл",
      category: "CAT-INFUSION",
      unit: "piece",
      price: 120,
      minStock: 40,
      batches: [
        { batch: "NC-881", days: 400, purchasePrice: 50, qty: 95, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-PGA-3-0",
      name: "Шовный материал ПГА 3/0 колющий 75 см",
      category: "CAT-SUTURE",
      unit: "piece",
      price: 380,
      minStock: 30,
      batches: [
        { batch: "PGA-2024-08", days: 720, purchasePrice: 180, qty: 110, wh: "WH-SURGERY" },
      ],
    },
    {
      code: "ITEM-CATHETER-22G",
      name: "Катетер венозный 22G (синий)",
      category: "CAT-CONSUMABLES",
      unit: "piece",
      price: 90,
      minStock: 50,
      batches: [
        { batch: "CATH-22-01", days: 800, purchasePrice: 28, qty: 180, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-CATHETER-24G",
      name: "Катетер венозный 24G (желтый)",
      category: "CAT-CONSUMABLES",
      unit: "piece",
      price: 90,
      minStock: 50,
      batches: [
        { batch: "CATH-24-01", days: 800, purchasePrice: 28, qty: 160, wh: "WH-SURGERY" },
      ],
    },
    {
      code: "ITEM-SYRINGE-2",
      name: "Шприц одноразовый 2 мл",
      category: "CAT-CONSUMABLES",
      unit: "piece",
      price: 20,
      minStock: 150,
      batches: [
        { batch: "SYR-2-2024", days: 900, purchasePrice: 6, qty: 450, wh: "WH-CENTRAL" },
      ],
    },
    {
      code: "ITEM-INFUSION-SET",
      name: "Система инфузионная (капельница)",
      category: "CAT-CONSUMABLES",
      unit: "piece",
      price: 95,
      minStock: 40,
      batches: [
        { batch: "INF-01-A", days: 700, purchasePrice: 32, qty: 130, wh: "WH-ICU" },
      ],
    },
    {
      code: "ITEM-BLANKET-CAT",
      name: "Попона послеоперационная №2 (для кошек)",
      category: "CAT-CONSUMABLES",
      unit: "piece",
      price: 280,
      minStock: 15,
      batches: [
        { batch: "POP-2-LOT", days: 1200, purchasePrice: 110, qty: 40, wh: "WH-SURGERY" },
      ],
    },
  ];

  const itemEntities = {};
  for (const it of itemsDef) {
    let dbItem = await db.get("SELECT id, name FROM inventory_items WHERE clinic_id = ? AND code = ?", [clinicId, it.code]);
    if (!dbItem) {
      const itemId = crypto.randomUUID();
      const unitId = units[it.unit];
      const catId = categories[it.category];

      await db.run(
        `INSERT INTO inventory_items (
          id, clinic_id, code, name, category_id, storage_unit_id, sale_unit_id,
          sale_price, min_stock, status, created_by_account_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        [itemId, clinicId, it.code, it.name, catId, unitId, unitId, it.price, it.minStock, members.owner.accountId]
      );
      dbItem = { id: itemId, name: it.name };

      for (const b of it.batches) {
        const batchId = crypto.randomUUID();
        const expiresAt = dateStr(nowMs + b.days * dayMs);
        const whId = warehouses[b.wh];

        await db.run(
          `INSERT INTO inventory_batches (
            id, clinic_id, item_id, warehouse_id, batch_number, expires_at, purchase_price, created_by_account_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [batchId, clinicId, itemId, whId, b.batch, expiresAt, b.purchasePrice, members.owner.accountId]
        );

        // Movement record
        await db.run(
          `INSERT INTO inventory_stock_movements (
            id, clinic_id, item_id, warehouse_id, batch_id, movement_type, quantity_delta,
            unit_cost, source_type, source_id, note, actor_account_id
          ) VALUES (?, ?, ?, ?, ?, 'opening', ?, ?, 'opening_balance', ?, 'Ввод начальных партий FEFO', ?)`,
          [
            crypto.randomUUID(),
            clinicId,
            itemId,
            whId,
            batchId,
            b.qty,
            b.purchasePrice,
            crypto.randomUUID(),
            members.owner.accountId,
          ]
        );
      }
    }
    itemEntities[it.code] = { id: dbItem.id, name: it.name, price: it.price };
  }

  // =========================================================================
  // 6. CLINIC SERVICES & RECIPES
  // =========================================================================
  console.log("[INFO] Seeding services...");
  const servicesDef = [
    { code: "SRV-THERAPY-1", name: "Первичный терапевтический прием", group: "Терапия", price: 1500, dur: 30 },
    { code: "SRV-THERAPY-2", name: "Повторный прием терапевта", group: "Терапия", price: 1000, dur: 20 },
    { code: "SRV-SURGERY-CONSULT", name: "Консультация хирурга-ортопеда", group: "Хирургия", price: 2200, dur: 40 },
    { code: "SRV-US-ABDOMEN", name: "УЗИ брюшной полости экспертное", group: "Диагностика", price: 2500, dur: 45 },
    { code: "SRV-ECHO-HEART", name: "ЭхоКГ скрининг сердца перед наркозом", group: "Диагностика", price: 2500, dur: 45 },
    { code: "SRV-DERM-EXAM", name: "Прием дерматолога и соскоб", group: "Дерматология", price: 1800, dur: 30 },
    { code: "SRV-VAC-DOG", name: "Комплексная вакцинация собак (Nobivac)", group: "Вакцинация", price: 2400, dur: 30 },
    { code: "SRV-VAC-CAT", name: "Комплексная вакцинация кошек (Purevax)", group: "Вакцинация", price: 2200, dur: 30 },
    { code: "SRV-CAT-STERIL", name: "Плановая стерилизация кошки (овариогистерэктомия)", group: "Хирургия", price: 5500, dur: 60 },
    { code: "SRV-DENTAL-CLEAN", name: "Ультразвуковая санация ротовой полости", group: "Стоматология", price: 3500, dur: 60 },
    { code: "SRV-GASTROTOMY", name: "Гастротомия (извлечение инородного тела)", group: "Хирургия", price: 14000, dur: 90 },
    { code: "SRV-ICU-DAY", name: "Суточное пребывание в ОРИТ (реанимация)", group: "Стационар", price: 4500, dur: 1440 },
    { code: "SRV-THERAPY-DAY", name: "Суточное пребывание в терапевтическом стационаре", group: "Стационар", price: 2500, dur: 1440 },
    { code: "SRV-CBC", name: "Клинический анализ крови (ОАК) с лейкоформулой", group: "Лаборатория", price: 950, dur: 60 },
    { code: "SRV-BIOCHEM-12", name: "Биохимический профиль (12 показателей)", group: "Лаборатория", price: 1800, dur: 60 },
  ];

  const serviceEntities = {};
  for (const s of servicesDef) {
    let srv = await db.get("SELECT id, name FROM clinic_services WHERE clinic_id = ? AND name = ?", [clinicId, s.name]);
    if (!srv) {
      const res = await db.run(
        `INSERT INTO clinic_services (clinic_id, name, service_group, base_price, duration_minutes, status, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, 'active', ?)`,
        [clinicId, s.name, s.group, s.price, s.dur, members.owner.accountId]
      );
      srv = { id: res.lastID, name: s.name };
    }
    serviceEntities[s.code] = { id: srv.id, name: s.name, price: s.price, group: s.group };
  }

  // Recipes (check if already exist)
  const catSterilSrv = serviceEntities["SRV-CAT-STERIL"];
  if (catSterilSrv) {
    const existingRecipe = await db.get(
      "SELECT id FROM inventory_service_recipes WHERE clinic_id = ? AND service_id = ?",
      [clinicId, catSterilSrv.id]
    );
    if (!existingRecipe) {
      const recipeId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_service_recipes (
          id, clinic_id, service_id, version, status, note, created_by_account_id
        ) VALUES (?, ?, ?, 1, 'draft', 'Стандартная технологическая карта стерилизации кошки', ?)`,
        [recipeId, clinicId, catSterilSrv.id, members.owner.accountId]
      );

      const recipeLines = [
        { item: itemEntities["ITEM-PROPOFOL"], qty: 4 },
        { item: itemEntities["ITEM-PGA-3-0"], qty: 1 },
        { item: itemEntities["ITEM-CATHETER-24G"], qty: 1 },
        { item: itemEntities["ITEM-SYRINGE-2"], qty: 2 },
        { item: itemEntities["ITEM-BLANKET-CAT"], qty: 1 },
      ];

      for (const rl of recipeLines) {
        if (!rl.item) continue;
        await db.run(
          `INSERT INTO inventory_service_recipe_lines (
            id, clinic_id, recipe_id, item_id, quantity, is_required, allow_substitution
          ) VALUES (?, ?, ?, ?, ?, 1, 0)`,
          [crypto.randomUUID(), clinicId, recipeId, rl.item.id, rl.qty]
        );
      }

      await db.run(
        `UPDATE inventory_service_recipes SET status = 'published', published_by_account_id = ?, published_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [members.owner.accountId, recipeId]
      );
    }
  }

  // =========================================================================
  // 7. CLIENTS AND PETS
  // =========================================================================
  console.log("[INFO] Seeding clients and pets...");
  const clientsDef = [
    {
      key: "maria",
      fullName: "Мария Орлова",
      firstName: "Мария",
      lastName: "Орлова",
      phone: "+7 (999) 111-22-33",
      email: "maria@mail.ru",
      address: "г. Москва, ул. Тверская, д. 15, кв. 4",
      discount: 10,
      clientType: "vip",
      pets: [
        {
          key: "barsik",
          alias: "Барсик",
          type: "cat",
          breed: "Британская короткошерстная",
          birthday: "2023-04-12",
          sex: "male",
          chipNumber: "643098100123456",
          color: "Серый табби",
          weight: 4.6,
        },
        {
          key: "murka",
          alias: "Мурка",
          type: "cat",
          breed: "Шотландская вислоухая",
          birthday: "2024-02-18",
          sex: "female",
          chipNumber: "643098100123457",
          color: "Черепаховый",
          weight: 3.4,
        },
      ],
    },
    {
      key: "petrov",
      fullName: "Иван Петров",
      firstName: "Иван",
      lastName: "Петров",
      phone: "+7 (999) 222-33-44",
      email: "petrov@mail.ru",
      address: "г. Москва, пр-т Вернадского, д. 88, кв. 12",
      discount: 5,
      clientType: "permanent",
      pets: [
        {
          key: "rex",
          alias: "Рекс",
          type: "dog",
          breed: "Немецкая овчарка",
          birthday: "2022-06-10",
          sex: "male",
          chipNumber: "643098100654321",
          color: "Чепрачный",
          weight: 34.2,
        },
      ],
    },
    {
      key: "smirnova_elena",
      fullName: "Елена Смирнова",
      firstName: "Елена",
      lastName: "Смирнова",
      phone: "+7 (999) 333-44-11",
      email: "elena.smirnova@gmail.com",
      address: "г. Москва, Кутузовский пр-т, д. 24",
      discount: 5,
      clientType: "permanent",
      pets: [
        {
          key: "archie",
          alias: "Арчи",
          type: "dog",
          breed: "Вельш-корги пемброк",
          birthday: "2024-05-14",
          sex: "male",
          chipNumber: "643098100889900",
          color: "Рыже-белый",
          weight: 11.8,
        },
      ],
    },
    {
      key: "lebedev",
      fullName: "Константин Лебедев",
      firstName: "Константин",
      lastName: "Лебедев",
      phone: "+7 (999) 444-55-22",
      email: "lebedev.k@yandex.ru",
      address: "г. Москва, Ломоносовский пр-т, д. 18",
      discount: 0,
      clientType: "permanent",
      pets: [
        {
          key: "zeus",
          alias: "Зевс",
          type: "cat",
          breed: "Мейн-кун",
          birthday: "2022-11-04",
          sex: "male",
          chipNumber: "643098100778899",
          color: "Черный мрамор",
          weight: 8.9,
        },
      ],
    },
    {
      key: "sokolova_olga",
      fullName: "Ольга Соколова",
      firstName: "Ольга",
      lastName: "Соколова",
      phone: "+7 (999) 555-66-33",
      email: "sokolova.olga@mail.ru",
      address: "г. Москва, ул. Профсоюзная, д. 42",
      discount: 0,
      clientType: "permanent",
      pets: [
        {
          key: "roger",
          alias: "Роджер",
          type: "other",
          breed: "Кролик Вислоухий баран",
          birthday: "2024-10-01",
          sex: "male",
          chipNumber: "",
          color: "Белый с серым",
          weight: 2.1,
        },
      ],
    },
    {
      key: "kuznetsova_anna",
      fullName: "Анна Кузнецова",
      firstName: "Анна",
      lastName: "Кузнецова",
      phone: "+7 (999) 666-77-44",
      email: "kuznetsova@bk.ru",
      address: "г. Москва, Ленинградский пр-т, д. 62",
      discount: 5,
      clientType: "permanent",
      pets: [
        {
          key: "buddy",
          alias: "Бадди",
          type: "dog",
          breed: "Лабрадор-ретривер",
          birthday: "2020-08-15",
          sex: "male",
          chipNumber: "643098100554433",
          color: "Палевый",
          weight: 31.5,
        },
      ],
    },
    {
      key: "morozov_dmitry",
      fullName: "Дмитрий Морозов",
      firstName: "Дмитрий",
      lastName: "Морозов",
      phone: "+7 (999) 777-88-55",
      email: "morozov.d@mail.ru",
      address: "г. Москва, ул. Вавилова, д. 38",
      discount: 0,
      clientType: "new",
      pets: [
        {
          key: "thomas",
          alias: "Томас",
          type: "cat",
          breed: "Европейская короткошерстная",
          birthday: "2021-07-20",
          sex: "male",
          chipNumber: "643098100443322",
          color: "Черно-белый",
          weight: 5.1,
        },
      ],
    },
    {
      key: "belov_roman",
      fullName: "Роман Белов",
      firstName: "Роман",
      lastName: "Белов",
      phone: "+7 (999) 888-99-66",
      email: "belov.r@inbox.ru",
      address: "г. Москва, ул. Новослободская, д. 14",
      discount: 0,
      clientType: "permanent",
      pets: [
        {
          key: "zhorik",
          alias: "Жорик",
          type: "dog",
          breed: "Французский бульдог",
          birthday: "2023-09-02",
          sex: "male",
          chipNumber: "643098100332211",
          color: "Тигровый",
          weight: 13.2,
        },
      ],
    },
    {
      key: "vasilieva_ekaterina",
      fullName: "Екатерина Васильева",
      firstName: "Екатерина",
      lastName: "Васильева",
      phone: "+7 (999) 123-45-67",
      email: "vasilieva.e@mail.ru",
      address: "г. Москва, Мичуринский пр-т, д. 7",
      discount: 5,
      clientType: "permanent",
      pets: [
        {
          key: "milo",
          alias: "Майло",
          type: "dog",
          breed: "Джек-рассел-терьер",
          birthday: "2023-01-11",
          sex: "male",
          chipNumber: "643098100221100",
          color: "Бело-рыжий",
          weight: 7.4,
        },
      ],
    },
    {
      key: "fedorova_yulia",
      fullName: "Юлия Федорова",
      firstName: "Юлия",
      lastName: "Федорова",
      phone: "+7 (999) 234-56-78",
      email: "fedorova.y@yandex.ru",
      address: "г. Москва, ул. Большая Дорогомиловская, д. 5",
      discount: 0,
      clientType: "permanent",
      pets: [
        {
          key: "felix",
          alias: "Феликс",
          type: "cat",
          breed: "Сфинкс канадский",
          birthday: "2022-03-25",
          sex: "male",
          chipNumber: "643098100110099",
          color: "Розово-серый",
          weight: 3.8,
        },
      ],
    },
    {
      key: "tarasov_maxim",
      fullName: "Максим Тарасов",
      firstName: "Максим",
      lastName: "Тарасов",
      phone: "+7 (999) 345-67-89",
      email: "tarasov.m@gmail.com",
      address: "г. Москва, ул. Академика Королева, д. 9",
      discount: 0,
      clientType: "new",
      pets: [
        {
          key: "bonnie",
          alias: "Бонни",
          type: "dog",
          breed: "Шпиц померанский",
          birthday: "2024-08-01",
          sex: "female",
          chipNumber: "643098100990088",
          color: "Оранжевый соболь",
          weight: 2.8,
        },
      ],
    },
    {
      key: "volkov_denis",
      fullName: "Денис Волков",
      firstName: "Денис",
      lastName: "Волков",
      phone: "+7 (999) 456-78-90",
      email: "volkov.d@rambler.ru",
      address: "г. Москва, Рублевское ш., д. 28",
      discount: 10,
      clientType: "vip",
      pets: [
        {
          key: "loki",
          alias: "Локи",
          type: "dog",
          breed: "Хаски сибирский",
          birthday: "2021-12-05",
          sex: "male",
          chipNumber: "643098100880077",
          color: "Серо-белый",
          weight: 26.0,
        },
      ],
    },
  ];

  const clientEntities = {};
  const petEntities = {};

  for (const c of clientsDef) {
    let client = await db.get(
      "SELECT id, full_name, phone FROM clients WHERE clinic_id = ? AND phone = ?",
      [clinicId, c.phone]
    );
    if (c.key === "maria" && client && client.id !== 1) {
      const id1Free = !(await db.get("SELECT id FROM clients WHERE id = 1"));
      if (id1Free) {
        await db.run("UPDATE clients SET id = 1 WHERE id = ?", [client.id]);
        client.id = 1;
      }
    }

    if (!client) {
      try {
        const targetId = (c.key === "maria") ? 1 : null;
        const targetIdFree = targetId ? !(await db.get("SELECT id FROM clients WHERE id = ?", [targetId])) : false;
        if (targetId && targetIdFree) {
          await db.run(
            `INSERT INTO clients (
              id, clinic_id, full_name, first_name, last_name, phone, phone_normalized,
              email, address, discount, client_type, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
            [
              targetId,
              clinicId,
              c.fullName,
              c.firstName,
              c.lastName,
              c.phone,
              c.phone.replace(/\D/g, ""),
              c.email,
              c.address,
              c.discount,
              c.clientType,
            ]
          );
          client = { id: targetId, full_name: c.fullName, ...c };
        } else {
          const res = await db.run(
            `INSERT INTO clients (
              clinic_id, full_name, first_name, last_name, phone, phone_normalized,
              email, address, discount, client_type, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
            [
              clinicId,
              c.fullName,
              c.firstName,
              c.lastName,
              c.phone,
              c.phone.replace(/\D/g, ""),
              c.email,
              c.address,
              c.discount,
              c.clientType,
            ]
          );
          client = { id: res.lastID, full_name: c.fullName, ...c };
        }
      } catch (err) {
        console.error(`[ERROR] Client insert failed for ${c.fullName}: ${err.message}`);
        throw err;
      }
    } else {
      client = { ...client, fullName: client.full_name, ...c };
    }
    clientEntities[c.key] = client;

    // Populate legacy clinic_clients table for backward-compatibility with triggers and FKs
    await db.run(
      `INSERT OR REPLACE INTO clinic_clients (id, subdomain, clinic_id, full_name, pet_name, phone, created_at)
       VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [client.id, subdomain, branches[0].id, c.fullName, c.pets[0]?.alias || "", c.phone]
    );

    for (const p of c.pets) {
      let pet = await db.get(
        "SELECT id, alias FROM pets WHERE clinic_id = ? AND client_id = ? AND alias = ?",
        [clinicId, client.id, p.alias]
      );
      if (p.key === "barsik" && pet && pet.id !== 1) {
        const pet1Free = !(await db.get("SELECT id FROM pets WHERE id = 1"));
        if (pet1Free) {
          await db.run("UPDATE pets SET id = 1 WHERE id = ?", [pet.id]);
          pet.id = 1;
        }
      }

      if (!pet) {
        try {
          const targetPetId = (p.key === "barsik") ? 1 : null;
          const petIdFree = targetPetId ? !(await db.get("SELECT id FROM pets WHERE id = ?", [targetPetId])) : false;
          if (targetPetId && petIdFree) {
            await db.run(
              `INSERT INTO pets (
                id, clinic_id, client_id, alias, type, breed, birthday, sex, status, chip_number, color, weight
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
              [targetPetId, clinicId, client.id, p.alias, p.type, p.breed, p.birthday, p.sex, p.chipNumber, p.color, p.weight]
            );
            pet = { id: targetPetId, alias: p.alias, clientId: client.id, ...p };
          } else {
            const pRes = await db.run(
              `INSERT INTO pets (
                clinic_id, client_id, alias, type, breed, birthday, sex, status, chip_number, color, weight
              ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
              [clinicId, client.id, p.alias, p.type, p.breed, p.birthday, p.sex, p.chipNumber, p.color, p.weight]
            );
            pet = { id: pRes.lastID, alias: p.alias, clientId: client.id, ...p };
          }
        } catch (err) {
          console.error(`[ERROR] Pet insert failed for ${p.alias} (client: ${client.id}): ${err.message}`, {
            clinicId, clientId: client.id, alias: p.alias, p
          });
          throw err;
        }
      } else {
        pet = { ...pet, clientId: client.id, ...p };
      }
      petEntities[p.key] = pet;
    }
  }

  // Client Portal Binding for Maria
  if (members.maria?.membershipId && clientEntities.maria?.id) {
    const existingBinding = await db.get(
      "SELECT id FROM client_portal_bindings WHERE clinic_id = ? AND membership_id = ?",
      [clinicId, members.maria.membershipId]
    );
    if (!existingBinding) {
      await db.run(
        `INSERT INTO client_portal_bindings (clinic_id, client_id, membership_id, role_in_family, status, accepted_at)
         VALUES (?, ?, ?, 'primary', 'active', CURRENT_TIMESTAMP)`,
        [clinicId, clientEntities.maria.id, members.maria.membershipId]
      );
    }
  }

  // =========================================================================
  // 8. APPOINTMENTS (DYNAMIC TIMELINE AROUND TODAY: PAST, CURRENT, UPCOMING)
  // =========================================================================
  console.log("[INFO] Seeding appointments across dynamic timeline...");

  const apptsDef = [
    // --- TODAY (СЕГОДНЯ) ---
    {
      client: clientEntities.maria,
      pet: petEntities.barsik,
      doctor: members.anna,
      branch: branches[0],
      offsetHours: -0.5, // Started 30 mins ago -> IN PROGRESS RIGHT NOW!
      duration: 45,
      status: "in_progress",
      channel: "phone",
      reason: "Периодическая рвота после сухого корма, вялость 2-й день",
      amount: 3300,
      notes: "Идет прием терапевта, проводится пальпация и забор крови",
      serviceCode: "SRV-THERAPY-1",
      hasSoap: true,
      soap: {
        complaint: "Вялость, периодическая рвота желудочным соком после смены корма, сниженный аппетит в течение 48 часов.",
        temperature: 38.8,
        weight: 4.6,
        diagnosis: "Острый гастрит алиментарного генеза (ICD-Vet K29.0)",
        description: "Пальпация в эпигастральной области умеренно болезненна. Обезвоживание 5%. Брюшная стенка мягкая, без признаков перитонита.",
        recommendation: "Дробная диета Royal Canin Gastrointestinal 10 дней. Омепразол 10 мг 1 раз в день за 30 мин до еды. Контрольный осмотр через 3 дня.",
      },
    },
    {
      client: clientEntities.kuznetsova_anna,
      pet: petEntities.buddy,
      doctor: members.kuznetsov,
      branch: branches[0],
      offsetHours: -3.0,
      duration: 30,
      status: "done",
      channel: "site",
      reason: "Плановая комплексная ревакцинация Nobivac DHPPI + Rabies",
      amount: 2400,
      notes: "Вакцинация выполнена успешно, без осложнений",
      serviceCode: "SRV-VAC-DOG",
      hasSoap: true,
      soap: {
        complaint: "Плановая ежегодная ревакцинация. Жалоб нет, аппетит и активность в норме.",
        temperature: 38.5,
        weight: 31.5,
        diagnosis: "Клинически здоров перед вакцинацией (Z02.5)",
        description: "Общее состояние удовлетворительное. Слизистые розовые, влажные. Л/у не увеличены. Аускультация сердца и легких без патологий.",
        recommendation: "Проведена вакцинация Nobivac DHPPI + Rabies. Ограничить активные физические нагрузки и купание на 3 дня.",
      },
    },
    {
      client: clientEntities.smirnova_elena,
      pet: petEntities.archie,
      doctor: members.kuznetsov,
      branch: branches[0],
      offsetHours: 0.5, // 30 mins in future -> PATIENT ARRIVED / IN LOBBY
      duration: 30,
      status: "planned",
      channel: "site",
      reason: "Осмотр швов и перевязка после гастротомии (стационарный пациент)",
      amount: 1500,
      notes: "Пациент находится в стационаре, переведен в смотровую",
      serviceCode: "SRV-THERAPY-2",
    },
    {
      client: clientEntities.lebedev,
      pet: petEntities.zeus,
      doctor: members.vasilieva,
      branch: branches[0],
      offsetHours: 2.0,
      duration: 45,
      status: "planned",
      channel: "phone",
      reason: "Скрининговое УЗИ органов брюшной полости и ЭхоКГ сердца",
      amount: 5000,
      notes: "Голодная диета 8 часов соблюдена",
      serviceCode: "SRV-US-ABDOMEN",
    },
    {
      client: clientEntities.belov_roman,
      pet: petEntities.zhorik,
      doctor: members.sokolova_doc,
      branch: branches[1],
      offsetHours: 4.5,
      duration: 30,
      status: "planned",
      channel: "site",
      reason: "Зуд в области ушей и межпальцевых складок, алопеции",
      amount: 1800,
      notes: "Первичный прием дерматолога",
      serviceCode: "SRV-DERM-EXAM",
    },
    {
      client: clientEntities.sokolova_olga,
      pet: petEntities.roger,
      doctor: members.anna,
      branch: branches[0],
      offsetHours: 6.0,
      duration: 30,
      status: "planned",
      channel: "phone",
      reason: "Осмотр ротовой полости и коррекция резцов кролика",
      amount: 1500,
      notes: "Плановый визит ратолога",
      serviceCode: "SRV-THERAPY-1",
    },

    // --- RECENT DAYS (-1 TO -6 DAYS) COMPLETED WITH RICH SOAP ---
    {
      client: clientEntities.maria,
      pet: petEntities.murka,
      doctor: members.kuznetsov,
      branch: branches[0],
      offsetHours: -26.0,
      duration: 60,
      status: "done",
      channel: "site",
      reason: "Плановая стерилизация (овариогистерэктомия)",
      amount: 5500,
      notes: "Операция выполнена без осложнений, надета попона",
      serviceCode: "SRV-CAT-STERIL",
      hasSoap: true,
      soap: {
        complaint: "Плановая хирургическая стерилизация по желанию владельца. Голодная диета соблюдена.",
        temperature: 38.3,
        weight: 3.4,
        diagnosis: "Клинически здорова. Проведена овариогистерэктомия (Z98.8)",
        description: "Анестезиологический риск I. Доступ по белой линии. Яичники и матка удалены лигатурами ПГА 3/0. Шов внутрикожный рассасывающийся.",
        recommendation: "Ношение защитной попоны 10 дней. Обработка шва хлоргексидином 1 раз в день. Снятие швов не требуется.",
      },
    },
    {
      client: clientEntities.petrov,
      pet: petEntities.rex,
      doctor: members.anna,
      branch: branches[0],
      offsetHours: -50.0,
      duration: 30,
      status: "done",
      channel: "site",
      reason: "Профилактический осмотр и оформление международного паспорта",
      amount: 1500,
      notes: "Выдан паспорт, проверен чип",
      serviceCode: "SRV-THERAPY-1",
      hasSoap: true,
      soap: {
        complaint: "Оформление документов перед поездкой. Жалоб на здоровье нет.",
        temperature: 38.4,
        weight: 34.2,
        diagnosis: "Клинически здоров (Z02.5)",
        description: "Чип 643098100654321 сканируется корректно. Кожные покровы чистые. Проведено клиническое освидетельствование.",
        recommendation: "Выдано ветеринарное свидетельство. Рекомендована обработка Бравекто по графику.",
      },
    },
    {
      client: clientEntities.vasilieva_ekaterina,
      pet: petEntities.milo,
      doctor: members.kuznetsov,
      branch: branches[0],
      offsetHours: -74.0,
      duration: 40,
      status: "done",
      channel: "phone",
      reason: "Хромота на правую тазовую конечность после прыжка с дивана",
      amount: 2200,
      notes: "Проведен ортопедический тест, рентген",
      serviceCode: "SRV-SURGERY-CONSULT",
      hasSoap: true,
      soap: {
        complaint: "Внезапная хромота на правую заднюю лапу со вчерашнего вечера.",
        temperature: 38.6,
        weight: 7.4,
        diagnosis: "Растяжение связок коленного сустава правой тазовой конечности (M23.8)",
        description: "Отек мягких тканей в области колена. Тест «выдвижного ящика» отрицательный (разрыва ПКС нет). Рентген костей без переломов.",
        recommendation: "Мелоксикам 0.1 мг/кг 5 дней с кормом. Ограничение подвижности и прыжков на 10 дней.",
      },
    },
    {
      client: clientEntities.fedorova_yulia,
      pet: petEntities.felix,
      doctor: members.sokolova_doc,
      branch: branches[1],
      offsetHours: -98.0,
      duration: 30,
      status: "done",
      channel: "site",
      reason: "Шелушение кожи и зуд на мордочке",
      amount: 1800,
      notes: "Взят соскоб на микроспорию и дерматофиты",
      serviceCode: "SRV-DERM-EXAM",
      hasSoap: true,
      soap: {
        complaint: "Покраснение в области ушных раковин, расчесывает лапой 3 дня.",
        temperature: 38.7,
        weight: 3.8,
        diagnosis: "Аллергический дерматит алиментарной природы (L27.2)",
        description: "Люминесцентная лампа Вуда свечения не дает. В соскобе кожи клещи Otodectes и Demodex не обнаружены. Эритема ушных раковин.",
        recommendation: "Исключающая гипоаллергенная диета Anallergenic на 6 недель. Местная обработка лосьоном с хлоргексидином 2 раза в день.",
      },
    },
    {
      client: clientEntities.volkov_denis,
      pet: petEntities.loki,
      doctor: members.kuznetsov,
      branch: branches[0],
      offsetHours: -120.0,
      duration: 60,
      status: "done",
      channel: "phone",
      reason: "Ультразвуковая санация зубов и удаление зубного камня",
      amount: 3500,
      notes: "Санация проведена ультразвуком Woodpecker",
      serviceCode: "SRV-DENTAL-CLEAN",
      hasSoap: true,
      soap: {
        complaint: "Неприятный запах из пасти, массивные зубные отложения на молярах.",
        temperature: 38.4,
        weight: 26.0,
        diagnosis: "Зубной камень II степени, гингивит (K05.1)",
        description: "Под легкой седацией проведено снятие минерализованных наддесневых и поддесневых отложений, полировка фторсодержащей пастой.",
        recommendation: "Орошение десен гелем Дентаведин 2 раза в день 7 дней. Включение в рацион дентальных жевательных лакомств.",
      },
    },

    // --- CANCELLED APPOINTMENT ---
    {
      client: clientEntities.tarasov_maxim,
      pet: petEntities.bonnie,
      doctor: members.anna,
      branch: branches[0],
      offsetHours: -18.0,
      duration: 30,
      status: "cancelled",
      channel: "phone",
      reason: "Клиент отменил визит за 2 часа из-за командировки",
      amount: 1500,
      notes: "Перенесено на следующую неделю",
      serviceCode: "SRV-THERAPY-1",
    },

    // --- FUTURE APPOINTMENTS ---
    {
      client: clientEntities.maria,
      pet: petEntities.barsik,
      doctor: members.anna,
      branch: branches[0],
      offsetHours: 72.0,
      duration: 20,
      status: "planned",
      channel: "phone",
      reason: "Повторный терапевтический приём и контроль гастрита",
      amount: 1000,
      notes: "Оценка эффективности курса омепразола",
      serviceCode: "SRV-THERAPY-2",
    },
    {
      client: clientEntities.petrov,
      pet: petEntities.rex,
      doctor: members.anna,
      branch: branches[0],
      offsetHours: 96.0,
      duration: 30,
      status: "planned",
      channel: "site",
      reason: "Плановая вакцинация Nobivac DHPPI + Rabies",
      amount: 2400,
      notes: "Вакцина зарезервирована",
      serviceCode: "SRV-VAC-DOG",
    },
    {
      client: clientEntities.fedorova_yulia,
      pet: petEntities.felix,
      doctor: members.sokolova_doc,
      branch: branches[1],
      offsetHours: 120.0,
      duration: 20,
      status: "planned",
      channel: "site",
      reason: "Контрольный осмотр динамики дерматита",
      amount: 1000,
      notes: "Оценка результатов элиминационной диеты",
      serviceCode: "SRV-THERAPY-2",
    },
  ];

  const apptEntities = [];
  for (let i = 0; i < apptsDef.length; i++) {
    const a = apptsDef[i];
    const apptTimestamp = nowMs + a.offsetHours * hourMs;
    const apptIso = iso(apptTimestamp);
    const clientName = a.client.fullName || a.client.full_name;
    const petAlias = a.pet.alias;

    let apptId;
    const targetApptId = (i === 0 && subdomain === "myclinic") ? 1 : null;
    const appt1Free = targetApptId ? !(await db.get("SELECT id FROM clinic_appointments WHERE id = ?", [targetApptId])) : false;

    if (targetApptId && appt1Free) {
      await db.run(
        `INSERT INTO clinic_appointments (
          id, subdomain, clinic_id, client_id, canonical_client_id, pet_id,
          doctor_membership_id, doctor_name, client_name, pet_name,
          appointment_at, duration_minutes, status, channel, reason, amount, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          targetApptId,
          subdomain,
          clinicId,
          a.client.id,
          a.client.id,
          a.pet.id,
          a.doctor.membershipId,
          a.doctor.name,
          clientName,
          petAlias,
          apptIso,
          a.duration,
          a.status,
          a.channel,
          a.reason,
          a.amount,
          a.notes,
        ]
      );
      apptId = targetApptId;
    } else {
      const res = await db.run(
        `INSERT INTO clinic_appointments (
          subdomain, clinic_id, client_id, canonical_client_id, pet_id,
          doctor_membership_id, doctor_name, client_name, pet_name,
          appointment_at, duration_minutes, status, channel, reason, amount, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          subdomain,
          clinicId,
          a.client.id,
          a.client.id,
          a.pet.id,
          a.doctor.membershipId,
          a.doctor.name,
          clientName,
          petAlias,
          apptIso,
          a.duration,
          a.status,
          a.channel,
          a.reason,
          a.amount,
          a.notes,
        ]
      );
      apptId = res.lastID;
    }
    apptEntities.push({ id: apptId, ...a });

    if (a.hasSoap && a.soap) {
      const ep = await db.get(
        "SELECT id FROM clinical_episodes WHERE clinic_id = ? AND appointment_id = ?",
        [clinicId, apptId]
      );
      const episodeId = ep?.id || crypto.randomUUID();
      if (!ep) {
        await db.run(
          `INSERT INTO clinical_episodes (
            id, clinic_id, branch_id, appointment_id, client_id, pet_id, doctor_membership_id, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            episodeId,
            clinicId,
            a.branch?.id || branches[0].id,
            apptId,
            a.client.id,
            a.pet.id,
            a.doctor.membershipId,
            a.status === "done" ? "completed" : "active",
          ]
        );
      }

      const recStatus = a.status === "done" ? "completed" : "draft";
      const recRes = await db.run(
        `INSERT INTO medical_records (
          clinic_id, client_id, pet_id, doctor_name, complaint, diagnosis, description,
          recommendation, weight, temperature, status, record_type, author_account_id, episode_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'consultation', ?, ?)`,
        [
          clinicId,
          a.client.id,
          a.pet.id,
          a.doctor.name,
          a.soap.complaint,
          a.soap.diagnosis,
          a.soap.description,
          a.soap.recommendation,
          a.soap.weight,
          a.soap.temperature,
          recStatus,
          a.doctor.accountId,
          episodeId,
        ]
      );
      const recId = recRes.lastID;

      if (petAlias === "Барсик") {
        await db.run(
          `INSERT INTO medical_record_items (
            clinic_id, medical_record_id, item_type, name, details, dosage, frequency, duration,
            created_by_account_id, episode_id
          ) VALUES (?, ?, 'prescription', 'Омепразол 10 мг', 'Капсулу вскрыть, дать половину микрогранул с влажным кормом', '5 мг', '1 раз в сутки утром', '10 дней', ?, ?)`,
          [clinicId, recId, a.doctor.accountId, episodeId]
        );
        await db.run(
          `INSERT INTO medical_record_items (
            clinic_id, medical_record_id, item_type, name, details, dosage, frequency, duration,
            created_by_account_id, episode_id
          ) VALUES (?, ?, 'prescription', 'Royal Canin Gastrointestinal', 'Диетический влажный рацион паштет/паучи', '1.5 пауча в день', '3-4 дробных кормления', '14 дней', ?, ?)`,
          [clinicId, recId, a.doctor.accountId, episodeId]
        );
      }
    }
  }

  // =========================================================================
  // 9. INPATIENT (СТАЦИОНАР И ОРИТ)
  // =========================================================================
  console.log("[INFO] Seeding inpatient wards and places...");
  const wardsDef = [
    {
      code: "ward-icu",
      name: "Отделение реанимации и интенсивной терапии (ОРИТ)",
      type: "intensive",
      branchId: branches[0].id,
      boxes: [
        { code: "BOX-ICU-01", name: "Бокс №1 ОРИТ (Кислород, обогрев)", oxygen: 1, heating: 1, maxWeight: 25 },
        { code: "BOX-ICU-02", name: "Бокс №2 ОРИТ (Кислород, монитор)", oxygen: 1, heating: 1, maxWeight: 40 },
        { code: "BOX-ICU-03", name: "Бокс №3 ОРИТ (Инфузомат)", oxygen: 1, heating: 0, maxWeight: 15 },
        { code: "BOX-ICU-04", name: "Бокс №4 ОРИТ (Кошачий бокс)", oxygen: 1, heating: 1, maxWeight: 8 },
      ],
    },
    {
      code: "ward-therapy",
      name: "Терапевтический стационар",
      type: "general",
      branchId: branches[0].id,
      boxes: [
        { code: "BOX-TH-01", name: "Бокс №1 Терапия (Кошки)", oxygen: 0, heating: 1, maxWeight: 10 },
        { code: "BOX-TH-02", name: "Бокс №2 Терапия (Кошки)", oxygen: 0, heating: 0, maxWeight: 10 },
        { code: "BOX-TH-03", name: "Бокс №3 Терапия (Средние собаки)", oxygen: 0, heating: 0, maxWeight: 25 },
        { code: "BOX-TH-04", name: "Бокс №4 Терапия (Крупные собаки)", oxygen: 0, heating: 0, maxWeight: 50 },
      ],
    },
    {
      code: "ward-infectious",
      name: "Инфекционный изолятор",
      type: "infectious",
      branchId: branches[0].id,
      boxes: [
        { code: "BOX-INF-01", name: "Изолятор №1 (Вентиляция)", oxygen: 1, heating: 1, maxWeight: 20 },
        { code: "BOX-INF-02", name: "Изолятор №2 (Вентиляция)", oxygen: 0, heating: 1, maxWeight: 20 },
      ],
    },
  ];

  for (const w of wardsDef) {
    let ward = await db.get("SELECT id FROM inpatient_wards WHERE clinic_id = ? AND code = ?", [clinicId, w.code]);
    if (!ward) {
      const wardId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inpatient_wards (
          id, clinic_id, branch_id, code, name, ward_type, status, operational_status, sort_order, created_by_account_id
        ) VALUES (?, ?, ?, ?, ?, ?, 'active', 'available', 0, ?)`,
        [wardId, clinicId, w.branchId, w.code, w.name, w.type, members.owner.accountId]
      );
      ward = { id: wardId };

      for (const b of w.boxes) {
        const placeId = crypto.randomUUID();
        await db.run(
          `INSERT INTO inpatient_places (
            id, clinic_id, ward_id, code, name, place_type, has_oxygen, has_heating,
            max_weight, status, operational_status, created_by_account_id
          ) VALUES (?, ?, ?, ?, ?, 'cage', ?, ?, ?, 'active', 'available', ?)`,
          [placeId, clinicId, ward.id, b.code, b.name, b.oxygen, b.heating, b.maxWeight, members.owner.accountId]
        );
      }
    }
  }

  // Active admissions (guard against duplicates)
  const existingAdmission = await db.get(
    "SELECT id FROM inpatient_admissions WHERE clinic_id = ? AND pet_id = ? AND status = 'admitted'",
    [clinicId, petEntities.archie.id]
  );
  if (!existingAdmission) {
    const archieAdmissionId = crypto.randomUUID();
    const archieAdmittedAt = dtStr(nowMs - 18 * hourMs);
    await db.run(
      `INSERT INTO inpatient_admissions (
        id, clinic_id, display_number, branch_id, client_id, pet_id, reason,
        diagnosis_summary, care_level, isolation_mode, admission_weight, responsible_membership_id,
        admitted_at, expected_discharge_at, status, billing_mode, unit_price_minor, created_by_membership_id
      ) VALUES (?, ?, 1, ?, ?, ?, 'Постоперационный мониторинг после гастротомии (инородный предмет)',
        'Состояние после извлечения инородного тела, гастродуоденит', 'intensive', 'none',
        11.8, ?, ?, ?, 'admitted', 'rolling_24h', 450000, ?)`,
      [
        archieAdmissionId,
        clinicId,
        branches[0].id,
        clientEntities.smirnova_elena.id,
        petEntities.archie.id,
        members.morozov.membershipId,
        archieAdmittedAt,
        dtStr(nowMs + 24 * hourMs),
        members.morozov.membershipId,
      ]
    );

    const vitalsLog = [
      { offsetH: -16, temp: 37.9, hr: 120, rr: 28, bpSys: 115, bpDia: 75, pain: 3, note: "Выход из наркоза, температура снижена, включен греющий коврик" },
      { offsetH: -12, temp: 38.3, hr: 105, rr: 24, bpSys: 120, bpDia: 80, pain: 2, note: "Стабилен, инфузия Рингера 15 мл/ч, мочеиспускание самостоятельное" },
      { offsetH: -6, temp: 38.6, hr: 95, rr: 22, bpSys: 125, bpDia: 80, pain: 1, note: "Пьет воду небольшими порциями, рвоты нет, шов сухой" },
      { offsetH: -1, temp: 38.5, hr: 90, rr: 20, bpSys: 120, bpDia: 78, pain: 1, note: "Активен, виляет хвостом, съел диетический паштет" },
    ];

    for (const v of vitalsLog) {
      await db.run(
        `INSERT INTO inpatient_observations (
          id, clinic_id, admission_id, observation_type, measured_at, temperature, heart_rate,
          respiratory_rate, systolic_pressure, diastolic_pressure, pain_score, consciousness, note, author_membership_id
        ) VALUES (?, ?, ?, 'vitals', ?, ?, ?, ?, ?, ?, ?, 'alert', ?, ?)`,
        [
          crypto.randomUUID(),
          clinicId,
          archieAdmissionId,
          dtStr(nowMs + v.offsetH * hourMs),
          v.temp,
          v.hr,
          v.rr,
          v.bpSys,
          v.bpDia,
          v.pain,
          v.note,
          members.popova.membershipId,
        ]
      );
    }
  }

  // =========================================================================
  // 10. LABORATORY: TESTS, ANALYTES, RANGES & REPORTS
  // =========================================================================
  console.log("[INFO] Seeding laboratory tests and reports...");

  let cbcTest = await db.get("SELECT id FROM laboratory_tests WHERE clinic_id = ? AND code = 'TEST-CBC'", [clinicId]);
  if (!cbcTest) {
    const cbcTestId = crypto.randomUUID();
    await db.run(
      `INSERT INTO laboratory_tests (
        id, clinic_id, code, name, kind, discipline, specimen_type, container, turnaround_minutes, status, created_by_account_id
      ) VALUES (?, ?, 'TEST-CBC', 'Общий клинический анализ крови (ОАК) с лейкоформулой', 'test', 'hematology', 'Венозная кровь', 'Пробирка с К3-ЭДТА', 60, 'active', ?)`,
      [cbcTestId, clinicId, members.owner.accountId]
    );
    cbcTest = { id: cbcTestId };
  }

  let biochemTest = await db.get("SELECT id FROM laboratory_tests WHERE clinic_id = ? AND code = 'TEST-BIOCHEM-12'", [clinicId]);
  if (!biochemTest) {
    const biochemTestId = crypto.randomUUID();
    await db.run(
      `INSERT INTO laboratory_tests (
        id, clinic_id, code, name, kind, discipline, specimen_type, container, turnaround_minutes, status, created_by_account_id
      ) VALUES (?, ?, 'TEST-BIOCHEM-12', 'Биохимический профиль (12 показателей)', 'test', 'biochemistry', 'Сыворотка крови', 'Пробирка с активатором свертывания', 120, 'active', ?)`,
      [biochemTestId, clinicId, members.owner.accountId]
    );
    biochemTest = { id: biochemTestId };

    const analytes = [
      { code: "ALT", name: "Аланинаминотрансфераза (АЛТ)", unit: "Ед/л", refLowCat: 12, refHighCat: 79, refLowDog: 10, refHighDog: 58 },
      { code: "AST", name: "Аспартатаминотрансфераза (АСТ)", unit: "Ед/л", refLowCat: 9, refHighCat: 45, refLowDog: 8, refHighDog: 42 },
      { code: "CREAT", name: "Креатинин", unit: "мкмоль/л", refLowCat: 70, refHighCat: 165, refLowDog: 44, refHighDog: 128 },
      { code: "UREA", name: "Мочевина", unit: "ммоль/л", refLowCat: 5.4, refHighCat: 12.1, refLowDog: 3.5, refHighDog: 9.2 },
      { code: "GLUC", name: "Глюкоза", unit: "ммоль/л", refLowCat: 3.8, refHighCat: 7.9, refLowDog: 3.8, refHighDog: 6.5 },
      { code: "AMYL", name: "Альфа-амилаза", unit: "Ед/л", refLowCat: 450, refHighCat: 1450, refLowDog: 380, refHighDog: 1300 },
      { code: "TP", name: "Общий белок", unit: "г/л", refLowCat: 58, refHighCat: 78, refLowDog: 55, refHighDog: 75 },
    ];

    for (let i = 0; i < analytes.length; i++) {
      const a = analytes[i];
      const anId = crypto.randomUUID();
      await db.run(
        `INSERT INTO laboratory_test_analytes (
          id, clinic_id, test_id, code, name, value_type, unit, method, position
        ) VALUES (?, ?, ?, ?, ?, 'number', ?, 'Фотометрия', ?)`,
        [anId, clinicId, biochemTest.id, a.code, a.name, a.unit, i + 1]
      );

      await db.run(
        `INSERT INTO laboratory_reference_ranges (
          id, clinic_id, analyte_id, version, species, sex, reference_low, reference_high, qualitative_normal, effective_from, status
        ) VALUES (?, ?, ?, 1, 'cat', 'all', ?, ?, 'normal', CURRENT_TIMESTAMP, 'active')`,
        [crypto.randomUUID(), clinicId, anId, a.refLowCat, a.refHighCat]
      );
    }
  }

  // =========================================================================
  // 11. VACCINE CATALOG, RECORDS AND REMINDERS
  // =========================================================================
  console.log("[INFO] Seeding vaccine catalog...");
  const vaccinesDef = [
    { name: "Nobivac DHPPI", manufacturer: "MSD Animal Health", species: "Собаки", disease: "Чума, гепатит, парвовироз, парагрипп" },
    { name: "Nobivac Rabies", manufacturer: "MSD Animal Health", species: "Собаки и кошки", disease: "Бешенство" },
    { name: "Purevax RCP", manufacturer: "Boehringer Ingelheim", species: "Кошки", disease: "Панлейкопения, калицивироз, ринотрахеит" },
    { name: "Мультифел-4", manufacturer: "НПО Нарвак", species: "Кошки", disease: "Панлейкопения, ринотрахеит, калицивироз, хламидиоз" },
    { name: "Биокан DHPPI+L", manufacturer: "Bioveta", species: "Собаки", disease: "Чума, гепатит, парвовироз, лептоспироз" },
  ];

  const vaccineEntities = [];
  for (const v of vaccinesDef) {
    const res = await db.run(
      `INSERT INTO vaccine_catalog (
        clinic_id, name, manufacturer, species, disease, default_scheme, default_interval_days, status, created_by_account_id
      ) VALUES (?, ?, ?, ?, ?, 'Ежегодно (1 раз в 365 дней)', 365, 'active', ?)`,
      [clinicId, v.name, v.manufacturer, v.species, v.disease, members.owner.accountId]
    );
    vaccineEntities.push({ id: res.lastID, ...v });
  }

  // Vaccination record for Rex
  const rexPet = petEntities.rex;
  if (rexPet && vaccineEntities[0]) {
    const administeredAt = dtStr(nowMs - 30 * dayMs);
    const nextDue = dateStr(nowMs + 335 * dayMs);

    const res = await db.run(
      `INSERT INTO vaccination_records (
        clinic_id, vaccine_id, pet_id, client_id, doctor_membership_id, administered_at,
        batch_number, expires_at, dose, administration_route, scheme, next_due_at, status, created_by_account_id
      ) VALUES (?, ?, ?, ?, ?, ?, 'L510B02', ?, '1 доза', 'подкожно в область холки', 'Ежегодно', ?, 'active', ?)`,
      [
        clinicId,
        vaccineEntities[0].id,
        rexPet.id,
        rexPet.clientId,
        members.anna.membershipId,
        administeredAt,
        dateStr(nowMs + 400 * dayMs),
        nextDue,
        members.anna.accountId,
      ]
    );

    await db.run(
      `INSERT INTO vaccination_reminders (clinic_id, vaccination_id, pet_id, remind_at, status)
       VALUES (?, ?, ?, ?, 'planned')`,
      [clinicId, res.lastID, rexPet.id, dateStr(nowMs + 325 * dayMs)]
    );
  }

  // =========================================================================
  // 12. BILLING, CASH SHIFTS, PAYMENTS, FISCAL RECEIPTS
  // =========================================================================
  console.log("[INFO] Seeding invoices and payments...");

  let openShift = await db.get(
    "SELECT id FROM clinic_cash_shifts WHERE clinic_id = ? AND status = 'open'",
    [clinicId]
  );
  if (!openShift) {
    const shiftRes = await db.run(
      `INSERT INTO clinic_cash_shifts (
        clinic_id, branch_id, status, opening_balance, opened_by_account_id, opened_at
      ) VALUES (?, ?, 'open', 5000.0, ?, CURRENT_TIMESTAMP)`,
      [clinicId, branches[0].id, members.melnikova.accountId]
    );
    openShift = { id: shiftRes.lastID };
  }

  const invoicesDef = [
    {
      client: clientEntities.kuznetsova_anna,
      pet: petEntities.buddy,
      doctor: members.kuznetsov,
      amount: 2400,
      paidAmount: 2400,
      status: "paid",
      method: "sbp",
      dateOffsetH: -3.0,
      items: [{ name: "Комплексная вакцинация собак (Nobivac)", price: 2400, qty: 1 }],
    },
    {
      client: clientEntities.maria,
      pet: petEntities.murka,
      doctor: members.kuznetsov,
      amount: 5500,
      paidAmount: 5500,
      status: "paid",
      method: "card",
      dateOffsetH: -26.0,
      items: [{ name: "Плановая стерилизация кошки (овариогистерэктомия)", price: 5500, qty: 1 }],
    },
    {
      client: clientEntities.petrov,
      pet: petEntities.rex,
      doctor: members.anna,
      amount: 1500,
      paidAmount: 1500,
      status: "paid",
      method: "cash",
      dateOffsetH: -50.0,
      items: [{ name: "Первичный терапевтический прием", price: 1500, qty: 1 }],
    },
    {
      client: clientEntities.maria,
      pet: petEntities.barsik,
      doctor: members.anna,
      amount: 3300,
      paidAmount: 0,
      status: "open",
      method: null,
      dateOffsetH: -0.5,
      items: [
        { name: "Первичный терапевтический прием", price: 1500, qty: 1 },
        { name: "Биохимический профиль (12 показателей)", price: 1800, qty: 1 },
      ],
    },
    {
      client: clientEntities.smirnova_elena,
      pet: petEntities.archie,
      doctor: members.kuznetsov,
      amount: 1500,
      paidAmount: 0,
      status: "draft",
      method: null,
      dateOffsetH: 0.5,
      items: [{ name: "Повторный прием хирурга и перевязка", price: 1500, qty: 1 }],
    },
  ];

  for (const inv of invoicesDef) {
    const invDate = dtStr(nowMs + inv.dateOffsetH * hourMs);
    let existingInv = await db.get(
      "SELECT id FROM clinic_invoices WHERE clinic_id = ? AND client_id = ? AND amount = ? AND status = ?",
      [clinicId, inv.client.id, inv.amount, inv.status]
    );
    if (!existingInv) {
      const res = await db.run(
        `INSERT INTO clinic_invoices (
          subdomain, clinic_id, client_id, canonical_client_id, pet_id, doctor_membership_id,
          invoice_date, due_date, status, amount, paid_amount, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime(?, '+7 days'), ?, ?, ?, 'Счет за ветеринарные услуги')`,
        [
          subdomain,
          clinicId,
          inv.client.id,
          inv.client.id,
          inv.pet.id,
          inv.doctor.membershipId,
          invDate,
          invDate,
          inv.status,
          inv.amount,
          inv.paidAmount,
        ]
      );
      existingInv = { id: res.lastID };

      for (const it of inv.items) {
        await db.run(
          `INSERT INTO clinic_invoice_items (invoice_id, item_type, name, quantity, unit_price, total, tax_code)
           VALUES (?, 'service', ?, ?, ?, ?, 'none')`,
          [existingInv.id, it.name, it.qty, it.price, it.price * it.qty]
        );
      }

      if (inv.paidAmount > 0 && inv.method) {
        const payRes = await db.run(
          `INSERT INTO clinic_payments (
            subdomain, clinic_id, invoice_id, payment_date, amount, method, account_id, cash_shift_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            subdomain,
            clinicId,
            existingInv.id,
            invDate,
            inv.paidAmount,
            inv.method,
            members.melnikova.accountId,
            openShift.id,
          ]
        );

        const opRes = await db.run(
          `INSERT INTO clinic_finance_operations (
            clinic_id, branch_id, invoice_id, payment_id, cash_shift_id, operation_type, amount, method, account_id, created_at
          ) VALUES (?, ?, ?, ?, ?, 'payment', ?, ?, ?, ?)`,
          [
            clinicId,
            branches[0].id,
            existingInv.id,
            payRes.lastID,
            openShift.id,
            inv.paidAmount,
            inv.method,
            members.melnikova.accountId,
            invDate,
          ]
        );

        const fiscalNum = `FP-${Math.floor(100000 + Math.random() * 900000)}`;
        await db.run(
          `INSERT INTO fiscal_receipts (
            id, clinic_id, branch_id, invoice_id, finance_operation_id, receipt_type, status,
            provider_code, fiscal_number, amount_minor, payment_method, payload_json, created_by_account_id, created_at, succeeded_at
          ) VALUES (?, ?, ?, ?, ?, 'sale', 'succeeded', 'atol_online', ?, ?, ?, '{}', ?, ?, ?)`,
          [
            crypto.randomUUID(),
            clinicId,
            branches[0].id,
            existingInv.id,
            opRes.lastID,
            fiscalNum,
            inv.paidAmount * 100,
            inv.method,
            members.melnikova.accountId,
            invDate,
            invDate,
          ]
        );
      }
    }
  }

  // =========================================================================
  // 13. PAYROLL AND HOLIDAYS
  // =========================================================================
  console.log("[INFO] Seeding payroll...");
  await populateRussianHolidays(db, clinicId, members.owner?.membershipId || 1, [2025, 2026, 2027]);

  // =========================================================================
  // 14. CLINIC TASKS
  // =========================================================================
  console.log("[INFO] Seeding tasks...");
  const tasksDef = [
    {
      title: "Контрольный звонок Марии Орловой: самочувствие кота Барсика",
      description: "Уточнить динамику гастрита на фоне приема омепразола, аппетит и отсутствие рвоты",
      priority: "high",
      status: "in_progress",
      assignee: members.anna,
      client: clientEntities.maria,
      pet: petEntities.barsik,
      dueHours: 4,
    },
    {
      title: "Заказ партии шовного материала ПГА 3/0 у поставщика",
      description: "Остаток в хирургическом блоке ниже минимальной нормы (менее 15 уп)",
      priority: "urgent",
      status: "new",
      assignee: members.owner,
      dueHours: 8,
    },
    {
      title: "Подготовить выписной эпикриз из ОРИТ для корги Арчи",
      description: "Составить рекомендации по снятию швов, ограничению диеты и антибиотикотерапии",
      priority: "normal",
      status: "new",
      assignee: members.morozov,
      client: clientEntities.smirnova_elena,
      pet: petEntities.archie,
      dueHours: 12,
    },
  ];

  for (const t of tasksDef) {
    const dueAt = dtStr(nowMs + t.dueHours * hourMs);
    await db.run(
      `INSERT INTO clinic_tasks (
        clinic_id, task_type, title, description, priority, status, assignee_membership_id,
        due_at, client_id, pet_id, created_by_account_id
      ) VALUES (?, 'task', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        clinicId,
        t.title,
        t.description,
        t.priority,
        t.status,
        t.assignee?.membershipId || null,
        dueAt,
        t.client?.id || null,
        t.pet?.id || null,
        members.owner.accountId,
      ]
    );
  }

  // =========================================================================
  // 15. COMMUNICATIONS AND AI AGENTS
  // =========================================================================
  console.log("[INFO] Seeding communications and AI assistants...");
  const commDef = [
    {
      name: "Напоминание о визите",
      channel: "sms",
      body: "Здравствуйте, {client_name}! Напоминаем о записи в ветгоспиталь Айболит: {appointment_date}, пациент {pet_name}. Ждем вас!",
    },
    {
      name: "Готовность анализов",
      channel: "email",
      body: "Уважаемый(ая) {client_name}! Лабораторные анализы для пациента {pet_name} готовы и доступны в вашем личном кабинете.",
    },
    {
      name: "Плановая ревакцинация",
      channel: "sms",
      body: "Здравствуйте! Подходит срок ежегодной вакцинации питомца {pet_name}. Запишитесь онлайн или по тел: +7 (495) 100-20-30.",
    },
  ];

  for (const c of commDef) {
    await db.run(
      `INSERT INTO communication_templates (clinic_id, name, purpose, channel, subject, body, status, created_by_account_id)
       VALUES (?, ?, 'service', ?, ?, ?, 'active', ?)`,
      [clinicId, c.name, c.channel, c.name, c.body, members.owner.accountId]
    );
  }

  const aiAgentsDef = [
    {
      code: "clinical_analyst",
      name: "Клинический ассистент",
      prompt: "Вы — экспертный ассистент ветеринарного врача Heew. Помогаете анализировать протоколы SOAP, проверять совместимость медикаментов, рассчитывать дозировки по весу и интерпретировать отклонения в лабораторных анализах.",
    },
    {
      code: "inventory_assistant",
      name: "Складской консультант FEFO",
      prompt: "Вы — консультант по ветеринарным медикаментам, складским остаткам, срокам годности и партиям по правилу FEFO.",
    },
  ];

  for (const ag of aiAgentsDef) {
    await db.run(
      `INSERT INTO ai_agents (id, clinic_id, code, name, system_prompt, tools_json, data_classes_json, status, created_by_membership_id)
       VALUES (?, ?, ?, ?, ?, '["clinical_records", "inventory_lookup", "drug_dosing"]', '["medical", "operational"]', 'active', ?)`,
      [crypto.randomUUID(), clinicId, ag.code, ag.name, ag.prompt, members.owner.membershipId]
    );
  }

  const convId = crypto.randomUUID();
  await db.run(
    `INSERT INTO ai_conversations (id, clinic_id, membership_id, title, status, context_json, expires_at)
     VALUES (?, ?, ?, 'Коррекция дозировки омепразола и совместимость с Gastrointestinal', 'active', '{"pet":"Барсик", "weight":4.6, "species":"cat"}', datetime('now', '+30 days'))`,
    [convId, clinicId, members.anna.membershipId]
  );

  await db.run(
    `INSERT INTO ai_conversation_messages (id, clinic_id, conversation_id, role, content_redacted)
     VALUES (?, ?, ?, 'user', 'Пациент — кот Барсик (вес 4.6 кг), подозрение на острый алиментарный гастрит. Какова оптимальная схема назначения омепразола и совместим ли он с диетой Royal Canin Gastrointestinal?')`,
    [crypto.randomUUID(), clinicId, convId]
  );

  await db.run(
    `INSERT INTO ai_conversation_messages (id, clinic_id, conversation_id, role, content_redacted)
     VALUES (?, ?, ?, 'assistant', 'Для кошек терапевтическая доза омепразола составляет 0.7 - 1.0 мг/кг каждые 24 часа. Для кота весом 4.6 кг рекомендуемая разовая суточная доза составляет 4.5 - 5.0 мг (половина содержимого капсулы 10 мг). Препарат необходимо давать за 30-45 минут до утреннего кормления. Препарат полностью совместим с диетой Royal Canin Gastrointestinal, способствуя быстрому снижению кислотности и эпителизации слизистой желудка. Рекомендованный курс: 10-14 дней с дробным кормлением 3-4 раза в сутки.')`,
    [crypto.randomUUID(), clinicId, convId]
  );

  // =========================================================================
  // 16. RE-CREATE IMMUTABLE TRIGGERS FOR LIFECYCLE INTEGRITY
  // =========================================================================
  try {
    await db.exec(`
      CREATE TRIGGER IF NOT EXISTS trg_fiscal_receipts_no_update BEFORE UPDATE ON fiscal_receipts BEGIN SELECT RAISE(ABORT,'fiscal receipts are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS trg_fiscal_receipts_no_delete BEFORE DELETE ON fiscal_receipts BEGIN SELECT RAISE(ABORT,'fiscal receipts are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS trg_inpatient_observations_no_update BEFORE UPDATE ON inpatient_observations BEGIN SELECT RAISE(ABORT,'inpatient observations are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS trg_inpatient_observations_no_delete BEFORE DELETE ON inpatient_observations BEGIN SELECT RAISE(ABORT,'inpatient observations are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS trg_custom_records_no_delete BEFORE DELETE ON custom_object_records BEGIN SELECT RAISE(ABORT, 'custom records cannot be physically deleted'); END;
      CREATE TRIGGER IF NOT EXISTS trg_custom_object_definition_lifecycle BEFORE UPDATE OF status ON object_definitions
      WHEN OLD.definition_type = 'custom' AND (
        (OLD.status = 'destroyed' AND NEW.status <> 'destroyed') OR
        (OLD.status = 'active' AND NEW.status NOT IN ('active','deactivated')) OR
        (OLD.status = 'deactivated' AND NEW.status NOT IN ('deactivated','active','destroyed'))
      ) BEGIN SELECT RAISE(ABORT, 'custom object lifecycle transition is invalid'); END;
    `);
  } catch (err) {
    console.warn(`[WARN] Could not re-create triggers: ${err.message}`);
  }

  // =========================================================================
  // 17. SEED CANONICAL CUSTOM OBJECT RECORD (INSURANCE POLICY)
  // =========================================================================
  try {
    const insObj = await db.get(
      "SELECT id FROM object_definitions WHERE clinic_id = ? AND code = 'insurance_policy'",
      [clinicId]
    );
    if (insObj && clientEntities.maria?.id && petEntities.barsik?.id) {
      const insRecId = crypto.randomUUID();
      await db.run(
        `INSERT INTO custom_object_records (id, clinic_id, object_definition_id, status, position, created_by_membership_id)
         VALUES (?, ?, ?, 'active', 0, ?)`,
        [insRecId, clinicId, insObj.id, members.owner.membershipId]
      );

      const insFields = await db.all(
        "SELECT id, code FROM field_definitions WHERE clinic_id = ? AND object_definition_id = ?",
        [clinicId, insObj.id]
      );
      const fMap = Object.fromEntries(insFields.map((f) => [f.code, f.id]));

      if (fMap.policy_number) {
        await db.run(
          `INSERT INTO custom_object_record_values (clinic_id, record_id, field_definition_id, value_text)
           VALUES (?, ?, ?, 'POL-2026-00481')`,
          [clinicId, insRecId, fMap.policy_number]
        );
      }
      if (fMap.insurance_company) {
        await db.run(
          `INSERT INTO custom_object_record_values (clinic_id, record_id, field_definition_id, value_text)
           VALUES (?, ?, ?, 'РЕСО-Гарантия (ВетЗащита)')`,
          [clinicId, insRecId, fMap.insurance_company]
        );
      }
      if (fMap.coverage_limit) {
        await db.run(
          `INSERT INTO custom_object_record_values (clinic_id, record_id, field_definition_id, value_number)
           VALUES (?, ?, ?, 100000)`,
          [clinicId, insRecId, fMap.coverage_limit]
        );
      }
      if (fMap.deductible) {
        await db.run(
          `INSERT INTO custom_object_record_values (clinic_id, record_id, field_definition_id, value_number)
           VALUES (?, ?, ?, 2000)`,
          [clinicId, insRecId, fMap.deductible]
        );
      }
      if (fMap.expires_at) {
        await db.run(
          `INSERT INTO custom_object_record_values (clinic_id, record_id, field_definition_id, value_date)
           VALUES (?, ?, ?, date('now', '+300 days'))`,
          [clinicId, insRecId, fMap.expires_at]
        );
      }

      // Relations to client and pet
      const relClient = await db.get(
        "SELECT id FROM relation_definitions WHERE clinic_id = ? AND code = 'insurance_policy_client_id'",
        [clinicId]
      );
      if (relClient) {
        await db.run(
          `INSERT INTO relation_values (id, clinic_id, relation_definition_id, source_record_id, target_record_id, status, created_by_account_id)
           VALUES (?, ?, ?, ?, ?, 'active', ?)`,
          [crypto.randomUUID(), clinicId, relClient.id, insRecId, String(clientEntities.maria.id), members.owner.accountId]
        );
      }
      const relPet = await db.get(
        "SELECT id FROM relation_definitions WHERE clinic_id = ? AND code = 'insurance_policy_pet_id'",
        [clinicId]
      );
      if (relPet) {
        await db.run(
          `INSERT INTO relation_values (id, clinic_id, relation_definition_id, source_record_id, target_record_id, status, created_by_account_id)
           VALUES (?, ?, ?, ?, ?, 'active', ?)`,
          [crypto.randomUUID(), clinicId, relPet.id, insRecId, String(petEntities.barsik.id), members.owner.accountId]
        );
      }
    }
  } catch (err) {
    console.warn(`[WARN] Could not seed canonical custom object record: ${err.message}`);
  }

  // =========================================================================
  // 18. SEED CANONICAL LABORATORY ORDER (BARSIK BIOCHEMISTRY)
  // =========================================================================
  try {
    const barsikAppt = apptEntities.find((a) => a.pet?.key === "barsik" && a.hasSoap);
    const biochemTest = await db.get(
      "SELECT id, code, name, specimen_type, container, turnaround_minutes FROM laboratory_tests WHERE clinic_id = ? AND code = 'TEST-BIOCHEM-12'",
      [clinicId]
    );
    const internalProv = await db.get(
      "SELECT id FROM laboratory_providers WHERE clinic_id = ? LIMIT 1",
      [clinicId]
    );
    if (barsikAppt && biochemTest && internalProv) {
      const ep = await db.get(
        "SELECT id FROM clinical_episodes WHERE clinic_id = ? AND appointment_id = ?",
        [clinicId, barsikAppt.id]
      );
      const mr = await db.get(
        "SELECT id FROM medical_records WHERE clinic_id = ? AND pet_id = ? ORDER BY id DESC LIMIT 1",
        [clinicId, petEntities.barsik.id]
      );
      const inv = await db.get(
        "SELECT id FROM clinic_invoices WHERE clinic_id = ? AND pet_id = ? AND amount = 3300",
        [clinicId, petEntities.barsik.id]
      );

      if (ep && mr) {
        const orderId = crypto.randomUUID();
        const orderTestId = crypto.randomUUID();
        const sampleId = crypto.randomUUID();
        const reportId = crypto.randomUUID();

        await db.run(
          `INSERT INTO laboratory_orders (
            id, clinic_id, episode_id, appointment_id, medical_record_id, client_id, pet_id,
            provider_id, priority, clinical_question, status, idempotency_key, invoice_id, created_by_membership_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'routine', 'Контроль биохимического профиля при остром гастрите', 'ordered', ?, ?, ?)`,
          [
            orderId,
            clinicId,
            ep.id,
            barsikAppt.id,
            mr.id,
            clientEntities.maria.id,
            petEntities.barsik.id,
            internalProv.id,
            `DEMO-LAB-BARSIK-${clinicId}`,
            inv?.id || null,
            members.anna.membershipId,
          ]
        );

        await db.run(
          `INSERT INTO laboratory_order_tests (
            id, clinic_id, order_id, test_id, test_code_snapshot, test_name_snapshot,
            specimen_type_snapshot, container_snapshot, turnaround_minutes_snapshot, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready')`,
          [
            orderTestId,
            clinicId,
            orderId,
            biochemTest.id,
            biochemTest.code,
            biochemTest.name,
            biochemTest.specimen_type,
            biochemTest.container,
            biochemTest.turnaround_minutes,
          ]
        );

        await db.run(
          `INSERT INTO laboratory_samples (
            id, clinic_id, order_id, barcode, specimen_type, container, status,
            collected_by_membership_id, collected_at
          ) VALUES (?, ?, ?, 'SMP-BARSIK-01', ?, ?, 'received', ?, datetime('now', '-2 hours'))`,
          [
            sampleId,
            clinicId,
            orderId,
            biochemTest.specimen_type,
            biochemTest.container,
            members.popova.membershipId,
          ]
        );

        await db.run(
          `INSERT INTO laboratory_reports (
            id, clinic_id, order_test_id, version, status, source, conclusion,
            created_by_membership_id, verified_by_membership_id, verified_at
          ) VALUES (?, ?, ?, 1, 'final', 'manual', 'Умеренное повышение амилазы, печеночные и почечные маркеры в пределах физиологической нормы.', ?, ?, datetime('now', '-1 hour'))`,
          [
            reportId,
            clinicId,
            orderTestId,
            members.morozov.membershipId,
            members.morozov.membershipId,
          ]
        );

        const altAnalyte = await db.get(
          "SELECT id, code, name, unit FROM laboratory_test_analytes WHERE clinic_id = ? AND test_id = ? AND code = 'ALT'",
          [clinicId, biochemTest.id]
        );
        if (altAnalyte) {
          await db.run(
            `INSERT INTO laboratory_results (
              id, clinic_id, report_id, analyte_id, analyte_code_snapshot, analyte_name_snapshot,
              value_type_snapshot, numeric_value, unit_snapshot, reference_low, reference_high, flag
            ) VALUES (?, ?, ?, ?, ?, ?, 'number', 38.5, ?, 12, 79, 'normal')`,
            [crypto.randomUUID(), clinicId, reportId, altAnalyte.id, altAnalyte.code, altAnalyte.name, altAnalyte.unit]
          );
        }

        const amylAnalyte = await db.get(
          "SELECT id, code, name, unit FROM laboratory_test_analytes WHERE clinic_id = ? AND test_id = ? AND code = 'AMYL'",
          [clinicId, biochemTest.id]
        );
        if (amylAnalyte) {
          await db.run(
            `INSERT INTO laboratory_results (
              id, clinic_id, report_id, analyte_id, analyte_code_snapshot, analyte_name_snapshot,
              value_type_snapshot, numeric_value, unit_snapshot, reference_low, reference_high, flag
            ) VALUES (?, ?, ?, ?, ?, ?, 'number', 1520, ?, 450, 1450, 'abnormal_high')`,
            [crypto.randomUUID(), clinicId, reportId, amylAnalyte.id, amylAnalyte.code, amylAnalyte.name, amylAnalyte.unit]
          );
        }
      }
    }
  } catch (err) {
    console.warn(`[WARN] Could not seed canonical laboratory order: ${err.message}`);
  }

  console.log(`======================================================================`);
  console.log(`[SUCCESS] Rich demo seed completed cleanly for ${clinicName} (ID: ${clinicId})`);
  console.log(`  Branches:     ${branches.length}`);
  console.log(`  Staff:        ${staffDef.length}`);
  console.log(`  Clients:      ${clientsDef.length}`);
  console.log(`  Pets:         ${Object.keys(petEntities).length}`);
  console.log(`  Services:     ${servicesDef.length}`);
  console.log(`  Inventory:    ${itemsDef.length} items`);
  console.log(`  Appointments: ${apptsDef.length}`);
  console.log(`======================================================================`);

  try {
    await db.run(
      `INSERT INTO settings (key, value) VALUES ('demo_last_seeded_at', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [new Date().toISOString()],
    );
  } catch {}

  return {
    clinicId,
    subdomain,
    branchesCount: branches.length,
    clientsCount: clientsDef.length,
    petsCount: Object.keys(petEntities).length,
    appointmentsCount: apptsDef.length,
  };
}

let isSeedingDemo = false;
let activeSeedPromise = null;

async function acquireDemoSeedLease(db, subdomain, observedSeededAt) {
  const key = `demo_seed_lease:${subdomain}`;
  const token = `${new Date().toISOString()}|${crypto.randomUUID()}`;
  for (let attempt = 0; attempt < 600; attempt += 1) {
    await db.run("DELETE FROM settings WHERE key=? AND datetime(substr(value,1,24)) < datetime('now','-10 minutes')", [key]);
    const inserted = await db.run("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO NOTHING", [key, token]);
    if (inserted.changes) return { key, token };
    const refreshed = await db.get("SELECT value FROM settings WHERE key='demo_last_seeded_at'");
    if (refreshed?.value && refreshed.value !== observedSeededAt) return null;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("[CRITICAL] Timed out waiting for the demo seed lease");
}

/**
 * Checks whether the demo clinic data needs refreshing (e.g. not seeded today or forced),
 * and executes a fresh relative seed if necessary.
 *
 * @param {object} options
 * @param {object} options.db - SQLite database client handle
 * @param {string} [options.subdomain='myclinic']
 * @param {boolean} [options.force=false] - Force re-seed even if already seeded today
 * @returns {Promise<{ refreshed: boolean, seededAt: string, summary?: object }>}
 */
export async function ensureFreshDemoData({
  db,
  subdomain = "myclinic",
  force = false,
} = {}) {
  if (!db) throw new Error("[CRITICAL] Database handle is required for ensureFreshDemoData");

  if (isSeedingDemo && activeSeedPromise) {
    console.log(`[INFO] Demo seed already in progress for [${subdomain}], waiting for active run...`);
    return await activeSeedPromise;
  }

  // Safety check: ensure target clinic exists before attempting seed (unless it's the primary demo clinic)
  let clinic = null;
  try {
    clinic = await db.get("SELECT id FROM clinics WHERE subdomain = ?", [subdomain]);
    if (!clinic && subdomain !== "myclinic") {
      return { refreshed: false, reason: "clinic_not_found" };
    }
  } catch (err) {
    return { refreshed: false, error: err.message };
  }

  // Check last seed timestamp in settings table
  let lastSeededAt = null;
  try {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
      )
    `);
    const row = await db.get("SELECT value FROM settings WHERE key = 'demo_last_seeded_at'");
    if (row?.value) lastSeededAt = row.value;
  } catch (err) {
    console.warn(`[WARN] Could not query demo_last_seeded_at from settings: ${err.message}`);
  }

  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const lastDateStr = lastSeededAt ? new Date(lastSeededAt).toISOString().slice(0, 10) : null;
  const elapsedMs = lastSeededAt ? now.getTime() - new Date(lastSeededAt).getTime() : Infinity;

  let ownerNeedsUpdate = false;
  if (subdomain === "myclinic") {
    try {
      const ownerAccount = await db.get(
        "SELECT email, phone FROM accounts WHERE username = 'owner' LIMIT 1"
      );
      if (
        ownerAccount &&
        ownerAccount.email !== "demo@heew.ru"
      ) {
        ownerNeedsUpdate = true;
      }
    } catch {
      // ignore
    }
  }

  // Re-seed if forced, clinic missing, owner needs update, never seeded, different calendar day, or older than 14 hours
  const needsRefresh = Boolean(
    force ||
    !clinic ||
    ownerNeedsUpdate ||
    !lastSeededAt ||
    lastDateStr !== todayStr ||
    elapsedMs > 14 * 3600 * 1000
  );

  if (!needsRefresh) {
    return { refreshed: false, seededAt: lastSeededAt };
  }

  const lease = await acquireDemoSeedLease(db, subdomain, lastSeededAt);
  if (!lease) {
    const refreshed = await db.get("SELECT value FROM settings WHERE key='demo_last_seeded_at'");
    return { refreshed: false, seededAt: refreshed?.value || lastSeededAt, reason: "refreshed_by_another_process" };
  }

  console.log(`[INFO] Refreshing demo clinic data for [${subdomain}] (force=${force}, lastSeededAt=${lastSeededAt}, today=${todayStr})...`);

  isSeedingDemo = true;
  activeSeedPromise = (async () => {
    try {
      const summary = await seedRichDemoData({ db, subdomain });
      const currentIso = new Date().toISOString();
      try {
        await db.run(
          `INSERT INTO settings (key, value) VALUES ('demo_last_seeded_at', ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          [currentIso],
        );
      } catch (e) {
        console.warn(`[WARN] Could not record demo_last_seeded_at in settings: ${e.message}`);
      }
      return { refreshed: true, seededAt: currentIso, summary };
    } finally {
      await db.run("DELETE FROM settings WHERE key=? AND value=?", [lease.key, lease.token]).catch(() => {});
      isSeedingDemo = false;
      activeSeedPromise = null;
    }
  })();

  return await activeSeedPromise;
}
