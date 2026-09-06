import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { copyFile, unlink } from "node:fs/promises";
import { spawn } from "node:child_process";

import { seedRichDemoData, ensureFreshDemoData } from "./rich-demo-seed-service.js";

export { seedRichDemoData, ensureFreshDemoData };

// Deterministic bcrypt password hashes for standard dev users
// Passwords: admin123, owner123, doctor123, client123
export const DEMO_PASSWORD_HASHES = Object.freeze({
  admin: "$2b$12$1wGmLO9ZY7l0JNgv8dOt0OrzSTyv.BTkF9l4.v2c3ChQjlWfVFfI6",
  owner: "$2b$12$F3Vy7s2XgOX5ZngtGyxlp.jRTcmmMR2CjOT7x5G8.FZPQz8YHP/Ni",
  doctor: "$2b$12$pCHCfQkMYRi43Lg7ew5a4ex5isJvZc9jawkL.VPt3BySewttnCN7.",
  client: "$2b$12$Ru6fgof9cVGpwJIh2cc8HuaoEXHwpYZ5oWbVPZU5TRGnTQ5qljhTy",
});

/**
 * Ensures deterministic, idempotent demo data across all CRM domains
 * for a specified clinic.
 *
 * @param {object} options
 * @param {object} options.db - SQLite or database client handle
 * @param {string} [options.subdomain='myclinic'] - Target clinic subdomain
 * @param {string} [options.clinicName='Ветеринарный госпиталь "Айболит"']
 * @returns {Promise<object>} Summary of seeded entities
 */
export async function seedDemoData({
  db,
  subdomain = "myclinic",
  clinicName = 'Ветеринарный госпиталь "Айболит"',
} = {}) {
  return await seedRichDemoData({ db, subdomain, clinicName });
}

export async function legacySeedDemoData({
  db,
  subdomain = "myclinic",
  clinicName = 'Ветеринарный Центр "Айболит"',
} = {}) {

  if (!db) throw new Error("[CRITICAL] Database handle is required for seedDemoData");

  console.log(`[INFO] Starting deterministic demo seed for subdomain: ${subdomain}`);

  // 1. Clinic
  let clinic = await db.get("SELECT id, subdomain, name FROM clinics WHERE subdomain = ?", [subdomain]);
  if (!clinic) {
    const res = await db.run(
      `INSERT INTO clinics (subdomain, name, city, address, staff_size, timezone)
       VALUES (?, ?, ?, ?, ?, 'Europe/Moscow')`,
      [subdomain, clinicName, "Москва", "ул. Ленина, д. 10", "6-15"]
    );
    clinic = { id: res.lastID, subdomain, name: clinicName };
  }
  const clinicId = clinic.id;

  // 2. Branches (clinic_branches has subdomain, name, city, address, status, name_normalized, phone)
  const branchesDef = [
    { name: "Айболит Центр", address: "ул. Ленина, д. 10", phone: "+7 495 100-20-30" },
    { name: "Айболит Север", address: "пр-т Мира, д. 84", phone: "+7 495 200-30-40" },
  ];
  const branches = [];
  for (const b of branchesDef) {
    let branch = await db.get(
      "SELECT id, name FROM clinic_branches WHERE subdomain = ? AND name = ?",
      [subdomain, b.name]
    );
    if (!branch) {
      const res = await db.run(
        `INSERT INTO clinic_branches (subdomain, name, name_normalized, city, address, phone, status)
         VALUES (?, ?, ?, 'Москва', ?, ?, 'active')`,
        [subdomain, b.name, b.name.toLowerCase(), b.address, b.phone]
      );
      branch = { id: res.lastID, name: b.name };
    }
    branches.push(branch);
  }

  // 3. Accounts and Memberships
  const accountsDef = [
    { username: "admin", email: "admin@heew.com", role: "super_admin", name: "Александр Руководитель", pw: DEMO_PASSWORD_HASHES.admin, clinicId: null },
    { username: "owner", email: "owner@ibolit.ru", role: "clinic_owner", name: "Дмитрий Алексеев", pw: DEMO_PASSWORD_HASHES.owner, clinicId },
    { username: "anna", email: "anna@ibolit.ru", role: "doctor", name: "Д-р Анна Смирнова", pw: DEMO_PASSWORD_HASHES.doctor, clinicId },
    { username: "kuznetsov", email: "kuznetsov@ibolit.ru", role: "doctor", name: "Д-р Алексей Кузнецов", pw: DEMO_PASSWORD_HASHES.doctor, clinicId },
    { username: "vasilieva", email: "vasilieva@ibolit.ru", role: "doctor", name: "Д-р Елена Васильева", pw: DEMO_PASSWORD_HASHES.doctor, clinicId },
    { username: "maria", email: "maria@mail.ru", role: "client", name: "Мария Орлова", pw: DEMO_PASSWORD_HASHES.client, clinicId },
    { username: "petrov", email: "petrov@example.test", role: "client", name: "Иван Петров", pw: DEMO_PASSWORD_HASHES.client, clinicId },
  ];

  const members = {};
  for (const a of accountsDef) {
    let acc = await db.get("SELECT id FROM accounts WHERE lower(email) = lower(?)", [a.email]);
    if (!acc) {
      const res = await db.run(
        `INSERT INTO accounts (name, email, username, phone, password_hash, is_banned)
         VALUES (?, ?, ?, ?, ?, 0)`,
        [a.name, a.email, a.username, "+7 999 000-00-00", a.pw]
      );
      acc = { id: res.lastID };
    }
    if (a.clinicId) {
      let mem = await db.get("SELECT id, role FROM memberships WHERE account_id = ? AND clinic_id = ?", [acc.id, a.clinicId]);
      if (!mem) {
        const res = await db.run(
          `INSERT INTO memberships (account_id, clinic_id, username, role, is_banned)
           VALUES (?, ?, ?, ?, 0)`,
          [acc.id, a.clinicId, a.username, a.role]
        );
        mem = { id: res.lastID, role: a.role };
      }
      members[a.username] = { accountId: acc.id, membershipId: mem.id, role: mem.role, name: a.name };
    } else {
      let mem = await db.get("SELECT id, role FROM memberships WHERE account_id = ? AND clinic_id IS NULL", [acc.id]);
      if (!mem) {
        const res = await db.run(
          `INSERT INTO memberships (account_id, clinic_id, username, role, is_banned)
           VALUES (?, NULL, ?, ?, 0)`,
          [acc.id, a.username, a.role]
        );
        mem = { id: res.lastID, role: a.role };
      }
      members[a.username] = { accountId: acc.id, membershipId: mem.id, role: mem.role, name: a.name };
    }
  }

  // 4. Clients and Pets
  const clientsDef = [
    {
      fullName: "Мария Орлова",
      firstName: "Мария",
      lastName: "Орлова",
      phone: "+7 999 111-22-33",
      email: "maria@mail.ru",
      address: "г. Москва, ул. Тверская, д. 15, кв. 4",
      discount: 5,
      type: "vip",
      pets: [
        { alias: "Барсик", type: "cat", breed: "Британская короткошерстная", birthday: "2021-04-10", sex: "male", chip: "643098100123456", color: "Серый" },
        { alias: "Мурка", type: "cat", breed: "Шотландская вислоухая", birthday: "2023-01-15", sex: "female", chip: "643098100123457", color: "Черепаховый" },
      ],
    },
    {
      fullName: "Иван Петров",
      firstName: "Иван",
      lastName: "Петров",
      phone: "+7 999 222-33-44",
      email: "petrov@example.test",
      address: "г. Москва, пр-т Вернадского, д. 88",
      discount: 0,
      type: "permanent",
      pets: [
        { alias: "Рекс", type: "dog", breed: "Немецкая овчарка", birthday: "2020-08-20", sex: "male", chip: "643098100654321", color: "Чепрачный" },
      ],
    },
    {
      fullName: "Ольга Соколова",
      firstName: "Ольга",
      lastName: "Соколова",
      phone: "+7 999 333-44-55",
      email: "sokolova@example.test",
      address: "г. Москва, ул. Профсоюзная, д. 42",
      discount: 0,
      type: "permanent",
      pets: [
        { alias: "Роджер", type: "other", breed: "Кролик Вислоухий баран", birthday: "2024-02-01", sex: "male", chip: "", color: "Белый" },
      ],
    },
    {
      fullName: "Сергей Новиков",
      firstName: "Сергей",
      lastName: "Новиков",
      phone: "+7 999 444-55-66",
      email: "novikov@example.test",
      address: "г. Москва, Ленинградский пр-т, д. 36",
      discount: 0,
      type: "permanent",
      pets: [
        { alias: "Белла", type: "dog", breed: "Джек-рассел-терьер", birthday: "2022-11-05", sex: "female", chip: "643098100987654", color: "Бело-рыжий" },
      ],
    },
  ];

  const clientEntities = [];
  const petEntities = [];

  for (const c of clientsDef) {
    let client = await db.get("SELECT id, full_name FROM clients WHERE clinic_id = ? AND phone = ?", [clinicId, c.phone]);
    if (!client) {
      const res = await db.run(
        `INSERT INTO clients (clinic_id, full_name, first_name, last_name, phone, phone_normalized, email, address, discount, client_type, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        [clinicId, c.fullName, c.firstName, c.lastName, c.phone, c.phone.replace(/\D/g, ""), c.email, c.address, c.discount, c.type]
      );
      client = { id: res.lastID, fullName: c.fullName };
    }
    clientEntities.push(client);

    for (const p of c.pets) {
      let pet = await db.get("SELECT id, alias FROM pets WHERE clinic_id = ? AND client_id = ? AND alias = ?", [clinicId, client.id, p.alias]);
      if (!pet) {
        const res = await db.run(
          `INSERT INTO pets (clinic_id, client_id, alias, type, breed, birthday, sex, status, chip_number, color)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
          [clinicId, client.id, p.alias, p.type, p.breed, p.birthday, p.sex, p.chip, p.color]
        );
        pet = { id: res.lastID, alias: p.alias, clientId: client.id };
      }
      petEntities.push(pet);
    }
  }

  // Client portal binding for Maria (client_portal_bindings: membership_id, client_id, clinic_id)
  const mariaMembership = members.maria?.membershipId;
  const mariaClient = clientEntities[0]?.id;
  if (mariaMembership && mariaClient) {
    const existingBinding = await db.get(
      "SELECT id FROM client_portal_bindings WHERE clinic_id = ? AND membership_id = ?",
      [clinicId, mariaMembership]
    );
    if (!existingBinding) {
      await db.run(
        `INSERT INTO client_portal_bindings (id, clinic_id, client_id, membership_id, role_in_family, status)
         VALUES (?, ?, ?, ?, 'Владелец', 'accepted')`,
        [crypto.randomUUID(), clinicId, mariaClient, mariaMembership]
      );
    }
  }

  // 5. Doctor Schedule and Intervals (doctor_schedule_intervals: doctor_membership_id, starts_at, ends_at)
  const now = Date.now();
  const dayMs = 86400000;
  const doctorMemberships = [members.anna?.membershipId, members.kuznetsov?.membershipId, members.vasilieva?.membershipId].filter(Boolean);

  for (const docMemId of doctorMemberships) {
    const startIso = new Date(now - dayMs).toISOString();
    const endIso = new Date(now + 7 * dayMs).toISOString();
    const existingInterval = await db.get(
      "SELECT id FROM doctor_schedule_intervals WHERE clinic_id = ? AND doctor_membership_id = ? LIMIT 1",
      [clinicId, docMemId]
    );
    if (!existingInterval) {
      await db.run(
        `INSERT INTO doctor_schedule_intervals (clinic_id, branch_id, doctor_membership_id, interval_type, starts_at, ends_at)
         VALUES (?, ?, ?, 'working_shift', ?, ?)`,
        [clinicId, branches[0].id, docMemId, startIso, endIso]
      );
    }
  }

  // 6. Clinic Services (clinic_services: status text 'active')
  const servicesDef = [
    { name: "Первичный терапевтический прием", group: "Терапия", price: 1500, dur: 30 },
    { name: "Повторный прием терапевта", group: "Терапия", price: 1000, dur: 20 },
    { name: "Комплексная вакцинация", group: "Вакцинация", price: 2000, dur: 30 },
    { name: "Консультация хирурга", group: "Хирургия", price: 2200, dur: 40 },
    { name: "Ультразвуковое исследование брюшной полости", group: "Диагностика", price: 2500, dur: 45 },
  ];
  const services = [];
  for (const s of servicesDef) {
    let srv = await db.get("SELECT id, name FROM clinic_services WHERE clinic_id = ? AND name = ?", [clinicId, s.name]);
    if (!srv) {
      const res = await db.run(
        `INSERT INTO clinic_services (clinic_id, name, service_group, base_price, duration_minutes, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
        [clinicId, s.name, s.group, s.price, s.dur]
      );
      srv = { id: res.lastID, name: s.name, price: s.price };
    }
    services.push(srv);
  }

  // 7. Appointments, Clinical Episodes and Medical Records
  // (clinic_appointments: doctor_membership_id, canonical_client_id, client_id, pet_id)
  const apptsDef = [
    {
      client: clientEntities[0],
      pet: petEntities[0], // Барсик
      doctor: members.anna,
      branch: branches[0],
      offsetDays: -1,
      hour: 11,
      status: "done",
      channel: "phone",
      reason: "Первичный осмотр и терапия гастрита",
      amount: 2500,
    },
    {
      client: clientEntities[1],
      pet: petEntities[2], // Рекс
      doctor: members.kuznetsov,
      branch: branches[0],
      offsetDays: -1,
      hour: 14,
      status: "done",
      channel: "site",
      reason: "Плановая комплексная вакцинация",
      amount: 2000,
    },
    {
      client: clientEntities[0],
      pet: petEntities[1], // Мурка
      doctor: members.anna,
      branch: branches[0],
      offsetDays: 0,
      hour: 12,
      status: "in_progress",
      channel: "phone",
      reason: "Консультация дерматолога и соскоб",
      amount: 1500,
    },
    {
      client: clientEntities[2],
      pet: petEntities[3], // Роджер
      doctor: members.vasilieva,
      branch: branches[1],
      offsetDays: 1,
      hour: 16,
      status: "planned",
      channel: "site",
      reason: "Профилактический осмотр и коррекция рациона",
      amount: 1200,
    },
    {
      client: clientEntities[3],
      pet: petEntities[4], // Белла
      doctor: members.anna,
      branch: branches[0],
      offsetDays: 2,
      hour: 10,
      status: "cancelled",
      channel: "phone",
      reason: "Клиент отменил запись по телефону",
      amount: 1500,
    },
  ];

  const apptEntities = [];
  for (const a of apptsDef) {
    if (!a.client || !a.pet || !a.doctor) continue;
    const apptDate = new Date(now + a.offsetDays * dayMs);
    apptDate.setHours(a.hour, 0, 0, 0);
    const apptIso = apptDate.toISOString();

    let appt = await db.get(
      "SELECT id FROM clinic_appointments WHERE clinic_id = ? AND pet_id = ? AND appointment_at = ?",
      [clinicId, a.pet.id, apptIso]
    );
    if (!appt) {
      const res = await db.run(
        `INSERT INTO clinic_appointments (
          subdomain, clinic_id, client_id, canonical_client_id, pet_id,
          doctor_membership_id, doctor_name, client_name, pet_name,
          appointment_at, duration_minutes, status, channel, reason, amount, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 30, ?, ?, ?, ?, 'Плановый прием')`,
        [
          subdomain,
          clinicId,
          a.client.id,
          a.client.id,
          a.pet.id,
          a.doctor.membershipId,
          a.doctor.name,
          a.client.fullName,
          a.pet.alias,
          apptIso,
          a.status,
          a.channel,
          a.reason,
          a.amount,
        ]
      );
      appt = { id: res.lastID };
    }
    apptEntities.push(appt);

    // If done or in_progress, create Clinical Episode and Medical Record
    if (a.status === "done" || a.status === "in_progress") {
      let ep = await db.get("SELECT id FROM clinical_episodes WHERE clinic_id = ? AND appointment_id = ?", [clinicId, appt.id]);
      if (!ep) {
        const epRes = await db.run(
          `INSERT INTO clinical_episodes (clinic_id, branch_id, appointment_id, client_id, pet_id, doctor_membership_id, status)
           VALUES (?, ?, ?, ?, ?, ?, 'active')`,
          [clinicId, a.branch.id, appt.id, a.client.id, a.pet.id, a.doctor.membershipId]
        );
        ep = { id: epRes.lastID };
      }

      let rec = await db.get("SELECT id FROM medical_records WHERE clinic_id = ? AND episode_id = ?", [clinicId, ep.id]);
      if (!rec) {
        const isBarsik = a.pet.alias === "Барсик";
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
            isBarsik ? "Вялость, периодическая рвота после сухого корма" : "Плановый осмотр перед вакцинацией",
            isBarsik ? "Острый гастрит алиментарного генеза" : "Клинически здоров",
            isBarsik ? "Пальпация эпигастрия слабо болезненна, дегидратация отсутствует" : "Слизистые оболочки розовые, л/у не увеличены",
            isBarsik ? "Дробная диета Gastrointestinal 10 дней, омепразол 10 мг" : "Проведена вакцинация Nobivac DHPPI",
            isBarsik ? 4.6 : 32.0,
            isBarsik ? 38.7 : 38.4,
            a.status === "done" ? "completed" : "draft",
            a.doctor.accountId,
            ep.id,
          ]
        );
        rec = { id: recRes.lastID };

        if (isBarsik) {
          await db.run(
            `INSERT INTO medical_record_items (clinic_id, medical_record_id, item_type, name, details, created_by_account_id, episode_id)
             VALUES (?, ?, 'prescription', 'Омепразол 10 мг', '1 капсула внутрь 1 раз в день за 30 мин до кормления', ?, ?)`,
            [clinicId, rec.id, a.doctor.accountId, ep.id]
          );
        }
      }
    }
  }

  // 8. Vaccine Catalog and Records
  const vaccinesDef = [
    { name: "Nobivac DHPPI", manufacturer: "MSD Animal Health", species: "Собаки", disease: "Чума плотоядных, гепатит, парвовирус, парагрипп" },
    { name: "Nobivac Rabies", manufacturer: "MSD Animal Health", species: "Собаки и кошки", disease: "Бешенство" },
    { name: "Purevax RCP", manufacturer: "Boehringer Ingelheim", species: "Кошки", disease: "Панлейкопения, калицивироз, ринотрахеит" },
    { name: "Мультифел-4", manufacturer: "НПО Нарвак", species: "Кошки", disease: "Панлейкопения, ринотрахеит, калицивироз, хламидиоз" },
  ];

  const vaccineEntities = [];
  for (const v of vaccinesDef) {
    let vac = await db.get("SELECT id FROM vaccine_catalog WHERE clinic_id = ? AND name = ?", [clinicId, v.name]);
    if (!vac) {
      const res = await db.run(
        `INSERT INTO vaccine_catalog (clinic_id, name, manufacturer, species, disease, default_scheme, default_interval_days, status, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, 'Ежегодно', 365, 'active', ?)`,
        [clinicId, v.name, v.manufacturer, v.species, v.disease, members.owner?.accountId || 1]
      );
      vac = { id: res.lastID };
    }
    vaccineEntities.push(vac);
  }

  // Vaccination record for Rex
  const rexPet = petEntities[2];
  if (rexPet && vaccineEntities[0]) {
    let vacRec = await db.get("SELECT id FROM vaccination_records WHERE clinic_id = ? AND pet_id = ?", [clinicId, rexPet.id]);
    if (!vacRec) {
      const nextDue = new Date(now + 365 * dayMs).toISOString().slice(0, 10);
      const res = await db.run(
        `INSERT INTO vaccination_records (
          clinic_id, vaccine_id, pet_id, client_id, doctor_membership_id,
          administered_at, batch_number, expires_at, dose, administration_route,
          next_due_at, status, created_by_account_id
        ) VALUES (?, ?, ?, ?, ?, datetime('now', '-1 day'), 'B104A01', datetime('now', '+365 days'), '1 мл', 'подкожно', ?, 'active', ?)`,
        [clinicId, vaccineEntities[0].id, rexPet.id, rexPet.clientId, members.kuznetsov?.membershipId, nextDue, members.kuznetsov?.accountId]
      );
      vacRec = { id: res.lastID };

      await db.run(
        `INSERT INTO vaccination_reminders (clinic_id, vaccination_id, pet_id, remind_at, status)
         VALUES (?, ?, ?, datetime('now', '+350 days'), 'planned')`,
        [clinicId, vacRec.id, rexPet.id]
      );
    }
  }

  // 9. Inventory Warehouses, Categories, Items and Batches
  const whDef = [
    { code: "WH-CENTRAL", name: "Основной склад (Центр)", branchId: branches[0].id },
    { code: "WH-PROCEDURE", name: "Процедурный кабинет", branchId: branches[0].id },
  ];
  const warehouses = [];
  for (const w of whDef) {
    let wh = await db.get("SELECT id, name FROM inventory_warehouses WHERE clinic_id = ? AND code = ?", [clinicId, w.code]);
    if (!wh) {
      const whId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_warehouses (id, clinic_id, branch_id, code, name, status, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, 'active', ?)`,
        [whId, clinicId, w.branchId, w.code, w.name, members.owner?.accountId || 1]
      );
      wh = { id: whId, name: w.name };
    }
    warehouses.push(wh);
  }

  // Ensure default units exist
  for (const [uCode, uName, uSymbol, uPrec] of [
    ["piece", "Штука", "шт", 0],
    ["milliliter", "Миллилитр", "мл", 3],
    ["gram", "Грамм", "г", 3],
    ["package", "Упаковка", "уп", 0],
  ]) {
    const existingUnit = await db.get("SELECT id FROM inventory_units WHERE clinic_id = ? AND code = ?", [clinicId, uCode]);
    if (!existingUnit) {
      await db.run(
        `INSERT INTO inventory_units (id, clinic_id, code, name, symbol, precision, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), clinicId, uCode, uName, uSymbol, uPrec, members.owner?.accountId || 1]
      );
    }
  }
  const defaultUnit = await db.get("SELECT id FROM inventory_units WHERE clinic_id = ? AND code = 'piece'", [clinicId]);

  const catDef = [
    { code: "CAT-BIO", name: "Биопрепараты и вакцины" },
    { code: "CAT-PHARM", name: "Фармакология и терапия" },
    { code: "CAT-CONSUMABLES", name: "Расходные материалы" },
  ];
  const categories = [];
  for (const c of catDef) {
    let cat = await db.get("SELECT id FROM inventory_categories WHERE clinic_id = ? AND code = ?", [clinicId, c.code]);
    if (!cat) {
      const catId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_categories (id, clinic_id, code, name, status, created_by_account_id)
         VALUES (?, ?, ?, ?, 'active', ?)`,
        [catId, clinicId, c.code, c.name, members.owner?.accountId || 1]
      );
      cat = { id: catId };
    }
    categories.push(cat);
  }

  const itemsDef = [
    { code: "ITEM-NOBIVAC", name: "Вакцина Nobivac DHPPI (доза)", category: categories[0], price: 1200, minStock: 10 },
    { code: "ITEM-AMOXICILLIN", name: "Амоксициллин 15% 100 мл", category: categories[1], price: 850, minStock: 5 },
    { code: "ITEM-SYRINGE-2", name: "Шприц одноразовый 2 мл", category: categories[2], price: 25, minStock: 100 },
    { code: "ITEM-CATHETER-22G", name: "Катетер в/в 22G", category: categories[2], price: 70, minStock: 30 },
  ];

  for (const item of itemsDef) {
    let dbItem = await db.get("SELECT id FROM inventory_items WHERE clinic_id = ? AND code = ?", [clinicId, item.code]);
    if (!dbItem) {
      const itemId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_items (
          id, clinic_id, code, name, category_id, storage_unit_id, sale_unit_id, sale_price, min_stock, status, created_by_account_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        [itemId, clinicId, item.code, item.name, item.category.id, defaultUnit.id, defaultUnit.id, item.price, item.minStock, members.owner?.accountId || 1]
      );
      dbItem = { id: itemId };

      // Add batch and initial stock
      const batchId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_batches (id, clinic_id, item_id, warehouse_id, batch_number, expires_at, purchase_price, created_by_account_id)
         VALUES (?, ?, ?, ?, 'BATCH-DEMO-01', datetime('now', '+300 days'), ?, ?)`,
        [batchId, clinicId, dbItem.id, warehouses[0].id, Math.round(item.price * 0.5), members.owner?.accountId || 1]
      );

      const movementId = crypto.randomUUID();
      await db.run(
        `INSERT INTO inventory_stock_movements (
          id, clinic_id, item_id, warehouse_id, batch_id, movement_type, quantity_delta, unit_cost, source_type, source_id, note, actor_account_id
        ) VALUES (?, ?, ?, ?, ?, 'opening', 50, ?, 'opening_balance', ?, 'Начальный ввод демо-остатков', ?)`,
        [movementId, clinicId, dbItem.id, warehouses[0].id, batchId, Math.round(item.price * 0.5), crypto.randomUUID(), members.owner?.accountId || 1]
      );
    }
  }

  // 10. Cash Shift, Invoices, Payments and Finance Operations
  let shift = await db.get("SELECT id, status FROM clinic_cash_shifts WHERE clinic_id = ? AND status = 'open' LIMIT 1", [clinicId]);
  if (!shift) {
    const res = await db.run(
      `INSERT INTO clinic_cash_shifts (clinic_id, branch_id, status, opening_balance, opened_by_account_id, opened_at)
       VALUES (?, ?, 'open', 5000.0, ?, CURRENT_TIMESTAMP)`,
      [clinicId, branches[0].id, members.owner?.accountId || 1]
    );
    shift = { id: res.lastID, status: "open" };
  }

  const invoicesDef = [
    {
      client: clientEntities[0],
      pet: petEntities[0],
      doctor: members.anna,
      amount: 2500,
      paidAmount: 2500,
      status: "paid",
      method: "card",
      items: [
        { name: "Первичный терапевтический прием", price: 1500, qty: 1 },
        { name: "Препарат Омепразол и расходные материалы", price: 1000, qty: 1 },
      ],
    },
    {
      client: clientEntities[1],
      pet: petEntities[2],
      doctor: members.kuznetsov,
      amount: 2000,
      paidAmount: 2000,
      status: "paid",
      method: "cash",
      items: [
        { name: "Комплексная вакцинация", price: 2000, qty: 1 },
      ],
    },
    {
      client: clientEntities[0],
      pet: petEntities[1],
      doctor: members.anna,
      amount: 1500,
      paidAmount: 0,
      status: "open",
      method: null,
      items: [
        { name: "Консультация дерматолога и соскоб", price: 1500, qty: 1 },
      ],
    },
    {
      client: clientEntities[2],
      pet: petEntities[3],
      doctor: members.vasilieva,
      amount: 1200,
      paidAmount: 0,
      status: "draft",
      method: null,
      items: [
        { name: "Профилактический осмотр кролика", price: 1200, qty: 1 },
      ],
    },
  ];

  for (const inv of invoicesDef) {
    if (!inv.client || !inv.pet) continue;
    let dbInv = await db.get(
      "SELECT id FROM clinic_invoices WHERE clinic_id = ? AND client_id = ? AND amount = ? AND status = ?",
      [clinicId, inv.client.id, inv.amount, inv.status]
    );
    if (!dbInv) {
      const res = await db.run(
        `INSERT INTO clinic_invoices (
          subdomain, clinic_id, client_id, canonical_client_id, pet_id,
          invoice_date, due_date, status, amount, paid_amount, notes
        ) VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now', '+7 days'), ?, ?, ?, 'Демонстрационный счет')`,
        [subdomain, clinicId, inv.client.id, inv.client.id, inv.pet.id, inv.status, inv.amount, inv.paidAmount]
      );
      dbInv = { id: res.lastID };

      for (const it of inv.items) {
        await db.run(
          `INSERT INTO clinic_invoice_items (invoice_id, item_type, name, quantity, unit_price, total, tax_code)
           VALUES (?, 'service', ?, ?, ?, ?, 'vat20')`,
          [dbInv.id, it.name, it.qty, it.price, it.price * it.qty]
        );
      }

      if (inv.paidAmount > 0 && inv.method) {
        const payRes = await db.run(
          `INSERT INTO clinic_payments (
            subdomain, clinic_id, invoice_id, payment_date, amount, method
          ) VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?, ?)`,
          [subdomain, branches[0].id, dbInv.id, inv.paidAmount, inv.method]
        );

        const opRes = await db.run(
          `INSERT INTO clinic_finance_operations (
            clinic_id, branch_id, invoice_id, payment_id, cash_shift_id, operation_type, amount, method, account_id
          ) VALUES (?, ?, ?, ?, ?, 'payment', ?, ?, ?)`,
          [clinicId, branches[0].id, dbInv.id, payRes.lastID, shift.id, inv.paidAmount, inv.method, members.owner?.accountId || 1]
        );

        // Fiscal receipt entry (fiscal_receipts: finance_operation_id)
        await db.run(
          `INSERT INTO fiscal_receipts (
            id, clinic_id, branch_id, invoice_id, finance_operation_id, receipt_type, status,
            provider_code, fiscal_number, amount_minor, payment_method, payload_json
          ) VALUES (?, ?, ?, ?, ?, 'sale', 'succeeded', 'demo_kkt', ?, ?, ?, '{}')`,
          [crypto.randomUUID(), clinicId, branches[0].id, dbInv.id, opRes.lastID, `FP-${Date.now().toString().slice(-6)}`, inv.paidAmount * 100, inv.method]
        );
      }
    }
  }

  // 11. Communication Templates and Deliveries
  const commDef = [
    { name: "Напоминание о приеме", channel: "sms", body: "Здравствуйте, {client_name}! Напоминаем о записи в ветклинику Айболит: {appointment_date}." },
    { name: "Готовность анализов", channel: "email", body: "Уважаемый(ая) {client_name}, результаты лабораторных анализов для питомца {pet_name} готовы." },
    { name: "Плановая ревакцинация", channel: "sms", body: "Здравствуйте! Подходит срок плановой ревакцинации питомца {pet_name}. Ждем вас в клинике Айболит!" },
  ];

  for (const c of commDef) {
    const exists = await db.get("SELECT id FROM communication_templates WHERE clinic_id = ? AND name = ?", [clinicId, c.name]);
    if (!exists) {
      await db.run(
        `INSERT INTO communication_templates (clinic_id, name, purpose, channel, subject, body, status, created_by_account_id)
         VALUES (?, ?, 'service', ?, ?, ?, 'active', ?)`,
        [clinicId, c.name, c.channel, c.name, c.body, members.owner?.accountId || 1]
      );
    }
  }

  // 12. AI Agents and Sample Conversations (ai_conversations: context_json)
  const agentsDef = [
    {
      code: "clinical_analyst",
      name: "Клинический ассистент",
      prompt: "Вы — ассистент ветеринарного врача. Помогаете структурировать анамнез, анализировать совместимость препаратов и формировать рекомендации.",
    },
    {
      code: "inventory_assistant",
      name: "Складской консультант",
      prompt: "Вы — консультант по ветеринарным медикаментам, остаткам на складах и аналогам препаратов.",
    },
  ];

  for (const ag of agentsDef) {
    const exists = await db.get("SELECT id FROM ai_agents WHERE clinic_id = ? AND code = ?", [clinicId, ag.code]);
    if (!exists) {
      await db.run(
        `INSERT INTO ai_agents (id, clinic_id, code, name, system_prompt, tools_json, data_classes_json, status, created_by_membership_id)
         VALUES (?, ?, ?, ?, ?, '["clinical_records", "inventory_lookup"]', '["medical", "operational"]', 'active', ?)`,
        [crypto.randomUUID(), clinicId, ag.code, ag.name, ag.prompt, members.owner?.membershipId || 1]
      );
    }
  }

  // Sample AI conversation
  const existingConv = await db.get("SELECT id FROM ai_conversations WHERE clinic_id = ? LIMIT 1", [clinicId]);
  if (!existingConv) {
    const convId = crypto.randomUUID();
    await db.run(
      `INSERT INTO ai_conversations (id, clinic_id, membership_id, title, status, context_json, expires_at)
       VALUES (?, ?, ?, 'Консультация по дозировке омепразола', 'active', '{"domain":"clinical"}', datetime('now', '+30 days'))`,
      [convId, clinicId, members.anna?.membershipId || 1]
    );

    await db.run(
      `INSERT INTO ai_conversation_messages (id, clinic_id, conversation_id, role, content_redacted)
       VALUES (?, ?, ?, 'user', 'Какова безопасная дозировка омепразола для кота весом 4.5 кг при остром гастрите?')`,
      [crypto.randomUUID(), clinicId, convId]
    );

    await db.run(
      `INSERT INTO ai_conversation_messages (id, clinic_id, conversation_id, role, content_redacted)
       VALUES (?, ?, ?, 'assistant', 'Стандартная дозировка омепразола для кошек составляет 0.5 - 1.0 мг/кг перорально каждые 24 часа. Для кота весом 4.5 кг рекомендованная разовая доза составляет 4.5 - 5 мг (половина капсулы 10 мг в кишечнорастворимой оболочке или суспензия). Курс 7-14 дней за 30 минут до еды.')`,
      [crypto.randomUUID(), clinicId, convId]
    );
  }

  // 13. Payroll Holidays and Rates
  const holidaysDef = [
    { date: "2026-05-01", name: "Праздник Весны и Труда" },
    { date: "2026-05-09", name: "День Победы" },
    { date: "2026-06-12", name: "День России" },
    { date: "2026-08-15", name: "День ветеринарного врача" },
  ];
  for (const h of holidaysDef) {
    const exists = await db.get("SELECT id FROM payroll_holidays WHERE clinic_id = ? AND holiday_date = ?", [clinicId, h.date]);
    if (!exists) {
      await db.run(
        `INSERT INTO payroll_holidays (id, clinic_id, holiday_date, name, created_by_membership_id)
         VALUES (?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), clinicId, h.date, h.name, members.owner?.membershipId || 1]
      );
    }
  }

  console.log(`[INFO] Demo seed completed successfully for clinic ID ${clinicId} (${subdomain})`);

  return {
    clinicId,
    subdomain,
    branchesCount: branches.length,
    clientsCount: clientEntities.length,
    petsCount: petEntities.length,
    appointmentsCount: apptEntities.length,
  };
}

/**
 * Safely resets database in development or test environments.
 * Strictly forbidden in production environments.
 *
 * @param {object} options
 * @param {string} options.dbPath - Path to database.sqlite
 * @param {boolean} [options.allowReset=false] - Explicit override authorization flag
 * @returns {Promise<void>}
 */
export async function resetDemoDatabase({ dbPath, allowReset = false } = {}) {
  const root = path.resolve(import.meta.dirname, "../..");
  const targetDbPath = dbPath || path.join(root, "database.sqlite");

  // Production Safety Gate
  if (process.env.NODE_ENV === "production") {
    throw new Error("[CRITICAL] Demo database reset is strictly forbidden in production environment!");
  }

  const isExplicitlyAllowed = allowReset || process.env.HEEW_ALLOW_DEMO_RESET === "true" || process.env.DEMO_RESET === "true";
  if (!isExplicitlyAllowed) {
    throw new Error(
      "[FORBIDDEN] Database reset requires explicit authorization (allowReset: true or HEEW_ALLOW_DEMO_RESET=true)"
    );
  }

  console.log(`[INFO] Safe demo reset requested for: ${targetDbPath}`);

  // Create automatic local backup before wiping
  if (fs.existsSync(targetDbPath)) {
    const bakPath = `${targetDbPath}.bak`;
    await copyFile(targetDbPath, bakPath);
    console.log(`[INFO] Backup copy preserved in: ${bakPath}`);

    try { await unlink(targetDbPath); } catch {}
    try { await unlink(`${targetDbPath}-wal`); } catch {}
    try { await unlink(`${targetDbPath}-shm`); } catch {}
  }

  // Spawn isolated backend process to execute all migrations and create schema
  console.log("[INFO] Initializing fresh database schema via server.js runtime...");
  const tempPort = 5595;
  const proc = spawn(process.execPath, [path.join(root, "server.js")], {
    cwd: path.dirname(targetDbPath),
    env: {
      ...process.env,
      PORT: String(tempPort),
      HOST: "127.0.0.1",
      NODE_ENV: "test",
      DEMO_MODE: "true",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  let stdout = "", stderr = "";
  proc.stdout.on("data", (d) => { stdout += d.toString(); });
  proc.stderr.on("data", (d) => { stderr += d.toString(); });

  try {
    for (let i = 0; i < 200; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        const res = await fetch(`http://127.0.0.1:${tempPort}/api/settings`);
        if (res.ok) break;
      } catch {}
    }
  } finally {
    proc.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => proc.once("exit", resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
  }

  if (!fs.existsSync(targetDbPath)) {
    throw new Error(`[CRITICAL] Database file was not created after reset: ${stderr} ${stdout}`);
  }

  console.log("[INFO] Fresh database initialized. Seeding deterministic demo data...");

  // Open the fresh database and apply deterministic seed
  const sqlite3 = (await import("sqlite3")).default;
  const { open } = await import("sqlite");
  const db = await open({ filename: targetDbPath, driver: sqlite3.Database });
  try {
    await seedDemoData({ db });
  } finally {
    await db.close();
  }

  console.log("[INFO] Demo database reset and deterministic seed completed successfully.");
}
