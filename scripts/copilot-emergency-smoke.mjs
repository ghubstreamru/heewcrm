import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { createCopilot, initializeCopilot } from "../src-server/ai/copilot.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
const actor = {
  clinicId: 1,
  accountId: 11,
  membershipId: 101,
  role: "registrar",
  name: "Алина",
  branchId: 1,
  permissions: [
    "ai.use",
    "clients.view",
    "clients.manage",
    "sensitive_fields.view",
    "pets.view",
    "pets.manage",
    "medical_records.view",
    "medical_records.intake",
    "appointments.view",
    "appointments.create",
  ],
};

try {
  await db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE clinics(id INTEGER PRIMARY KEY,subdomain TEXT);
    CREATE TABLE accounts(id INTEGER PRIMARY KEY,name TEXT,is_banned INTEGER DEFAULT 0);
    CREATE TABLE memberships(id INTEGER PRIMARY KEY,account_id INTEGER,clinic_id INTEGER,role TEXT,is_banned INTEGER DEFAULT 0);
    CREATE TABLE audit_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,account_id INTEGER,membership_id INTEGER,action TEXT,entity_type TEXT,entity_id TEXT,payload TEXT DEFAULT '{}',created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE clients(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,full_name TEXT,phone TEXT DEFAULT '',phone_normalized TEXT DEFAULT '',email TEXT DEFAULT '',city TEXT DEFAULT '',address TEXT DEFAULT '',note TEXT DEFAULT '',status TEXT DEFAULT 'active',updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE pets(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,client_id INTEGER,alias TEXT,type TEXT DEFAULT '',breed TEXT DEFAULT '',sex TEXT DEFAULT 'unknown',birthday DATE,weight REAL,color TEXT DEFAULT '',chip_number TEXT DEFAULT '',note TEXT DEFAULT '',status TEXT DEFAULT 'active',updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE medical_records(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,client_id INTEGER,pet_id INTEGER,doctor_name TEXT DEFAULT '',complaint TEXT DEFAULT '',description TEXT DEFAULT '',diagnosis TEXT DEFAULT '',recommendation TEXT DEFAULT '',status TEXT DEFAULT 'draft',author_account_id INTEGER,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE clinic_branches(id INTEGER PRIMARY KEY,subdomain TEXT,name TEXT,status TEXT DEFAULT 'active');
    CREATE TABLE appointment_reasons(id INTEGER PRIMARY KEY,clinic_id INTEGER,name TEXT,status TEXT DEFAULT 'active',default_duration_minutes INTEGER DEFAULT 30,allowed_doctor_ids TEXT DEFAULT '[]');
    CREATE TABLE doctor_schedule_intervals(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER,branch_id INTEGER,doctor_membership_id INTEGER,starts_at DATETIME,ends_at DATETIME,interval_type TEXT);
    CREATE TABLE clinic_appointments(id INTEGER PRIMARY KEY AUTOINCREMENT,subdomain TEXT,clinic_id INTEGER,canonical_client_id INTEGER,pet_id INTEGER,doctor_membership_id INTEGER,doctor_name TEXT,client_name TEXT,pet_name TEXT,appointment_at DATETIME,duration_minutes INTEGER,reason_id INTEGER,reason TEXT,notes TEXT,cancellation_note TEXT DEFAULT '',status TEXT,channel TEXT,confirmation_status TEXT,repeat_of_appointment_id INTEGER,amount REAL,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO clinics VALUES(1,'demo');
    INSERT INTO accounts VALUES(10,'Дежурный хирург',0),(11,'Алина',0);
    INSERT INTO memberships VALUES(100,10,1,'doctor',0),(101,11,1,'registrar',0);
    INSERT INTO clinic_branches VALUES(1,'demo','Главный филиал','active');
  `);
  await initializeCopilot(db);

  const appointmentAt = new Date(Date.now() + 10 * 60000);
  await db.run(
    "INSERT INTO doctor_schedule_intervals(clinic_id,branch_id,doctor_membership_id,starts_at,ends_at,interval_type) VALUES(1,1,100,?,?, 'on_call')",
    [
      new Date(appointmentAt.getTime() - 60 * 60000).toISOString(),
      new Date(appointmentAt.getTime() + 60 * 60000).toISOString(),
    ],
  );

  const intent = {
    action: "create",
    entities: ["client", "pet", "appointment", "medical_record"],
    owner: {
      fullName: "Смирнова Ольга Викторовна",
      phone: "+7 921 345-67-89",
      email: "o.smirnova@mail.ru",
      address: "улица Кораблестроителей, дом 12, корпус 1, квартира 40",
    },
    pet: {
      alias: "Киса",
      species: "cat",
      breed: "шотландская вислоухая",
      sex: "female",
      weight: 4.5,
    },
    clinical: {
      complaint:
        "Со слов владельца: кошка могла проглотить швейную иглу с ниткой; постоянно сглатывает, слюнотечение, трёт морду лапой и прячется.",
      plan: "Экстренный осмотр дежурного хирурга.",
    },
    reply: "Я уже записал пациента на экстренный приём.",
    planSteps: [
      "Создать клиента",
      "Создать питомца",
      "Создать экстренный приём",
      "Создать черновик медкарты",
    ],
    actions: [
      {
        type: "appointment.create",
        values: {
          appointmentAt: appointmentAt.toISOString(),
          durationMinutes: 30,
          notes:
            "Подозрение на проглатывание иглы с ниткой. Без кормления до осмотра.",
        },
      },
    ],
  };
  const transcript = `
    Меня зовут Смирнова Ольга Викторовна, телефон плюс семь девятьсот двадцать один,
    триста сорок пять, шестьдесят семь, восемьдесят девять. Кошку зовут Киса,
    шотландская вислоухая, три года. Кажется, она проглотила нитку с иголкой.
    Дежурный хирург ждёт, оформите экстренный приём прямо сейчас, будем через десять минут.
  `;
  const copilot = createCopilot(db, { extractIntent: async () => intent });
  const conversation = await copilot.create({ route: "/appointments" }, actor);
  const response = await copilot.message(
    conversation.id,
    { text: transcript, route: "/appointments" },
    actor,
  );
  const commands = response.proposal?.commands || [];
  assert.equal(
    commands.map((command) => command.type).join(","),
    "client.create,pet.create,medical_draft.create,appointment.create",
  );
  const appointmentCommand = commands.find(
    (command) => command.type === "appointment.create",
  );
  assert.equal(appointmentCommand.values.clientRef, "owner");
  assert.equal(appointmentCommand.values.petRef, "pet");
  assert.equal(appointmentCommand.values.branchId, 1);
  assert.equal(appointmentCommand.values.doctorId, 100);
  assert.equal(
    response.message.cards.some((card) => card.kind === "diagnostics"),
    false,
  );
  assert.equal(response.message.content.includes("capability.catalog"), false);
  assert.equal(response.message.content.includes("Я уже записал"), false);

  const confirmed = await copilot.confirm(
    response.proposal.id,
    { idempotencyKey: "smirnova-emergency", commands },
    actor,
  );
  const appointmentResult = confirmed.results.find(
    (result) => result.type === "appointment.create",
  );
  const saved = await db.get(
    `SELECT a.status,a.doctor_membership_id,p.alias,c.full_name
     FROM clinic_appointments a
     JOIN pets p ON p.id=a.pet_id
     JOIN clients c ON c.id=a.canonical_client_id
     WHERE a.id=?`,
    [appointmentResult.id],
  );
  assert.deepEqual(saved, {
    status: "planned",
    doctor_membership_id: 100,
    alias: "Киса",
    full_name: "Смирнова Ольга Викторовна",
  });
  console.log(JSON.stringify({ ok: true, scenarios: 9 }));
} finally {
  await db.close();
}
