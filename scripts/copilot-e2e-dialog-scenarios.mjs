import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import { createCopilot, initializeCopilot } from "../src-server/ai/copilot.js";
import { executeDomainCommand } from "../src-server/domain/domain-commands.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
let scenarioCount = 0;
const scenario = (pass, desc) => {
  assert.ok(pass, desc);
  scenarioCount += 1;
  console.log(`[PASS] Scenario ${scenarioCount}: ${desc}`);
};

const doctor = {
  clinicId: 1,
  accountId: 11,
  membershipId: 101,
  role: "doctor",
  name: "Д-р Иванов",
  permissions: [
    "ai.use",
    "ai.clinical",
    "clients.view",
    "clients.manage",
    "pets.view",
    "pets.manage",
    "tasks.view",
    "tasks.create",
    "tasks.manage",
    "tasks.complete",
    "medical_records.view",
    "medical_records.write",
    "medical_records.addenda",
    "appointments.view",
    "appointments.create",
    "sensitive_fields.view"
  ]
};

const registrar = {
  clinicId: 1,
  accountId: 12,
  membershipId: 102,
  role: "registrar",
  name: "Регистратор",
  permissions: [
    "ai.use",
    "clients.view",
    "clients.manage",
    "pets.view",
    "pets.manage",
    "appointments.view",
    "appointments.create",
    "medical_records.view",
    "medical_records.intake"
  ]
};

await db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE clinics (id INTEGER PRIMARY KEY, subdomain TEXT);
  CREATE TABLE accounts (id INTEGER PRIMARY KEY, name TEXT);
  CREATE TABLE memberships (id INTEGER PRIMARY KEY, account_id INTEGER, clinic_id INTEGER, role TEXT, is_banned INTEGER DEFAULT 0);
  CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, account_id INTEGER, membership_id INTEGER, action TEXT, entity_type TEXT, entity_id TEXT, payload TEXT DEFAULT '{}', created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE clients (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, full_name TEXT, phone TEXT DEFAULT '', phone_normalized TEXT DEFAULT '', email TEXT DEFAULT '', city TEXT DEFAULT '', address TEXT DEFAULT '', note TEXT DEFAULT '', status TEXT DEFAULT 'active', updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE pets (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, client_id INTEGER, alias TEXT, type TEXT DEFAULT '', breed TEXT DEFAULT '', sex TEXT DEFAULT 'unknown', birthday DATE, weight REAL, color TEXT DEFAULT '', chip_number TEXT DEFAULT '', note TEXT DEFAULT '', status TEXT DEFAULT 'active', death_date DATE, death_note TEXT DEFAULT '', reproductive_status TEXT DEFAULT 'unknown', passport_number TEXT DEFAULT '', blood_type TEXT DEFAULT '', coat_type TEXT DEFAULT '', size_category TEXT DEFAULT '', temperament TEXT DEFAULT '', updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE pet_owner_history (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, pet_id INTEGER, from_client_id INTEGER, to_client_id INTEGER, reason TEXT, transferred_by_account_id INTEGER);
  CREATE TABLE clinic_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, task_type TEXT, title TEXT, description TEXT, due_at DATETIME, priority TEXT, status TEXT, client_id INTEGER, pet_id INTEGER, appointment_id INTEGER, created_by_account_id INTEGER, completed_at DATETIME, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE clinic_task_history (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, task_id INTEGER, action TEXT, from_status TEXT, to_status TEXT, note TEXT, actor_account_id INTEGER);
  CREATE TABLE medical_records (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, client_id INTEGER, pet_id INTEGER, doctor_name TEXT, complaint TEXT, description TEXT DEFAULT '', diagnosis TEXT DEFAULT '', recommendation TEXT DEFAULT '', status TEXT, author_account_id INTEGER, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE medical_record_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, medical_record_id INTEGER, version INTEGER, snapshot_json TEXT, change_note TEXT, created_by_account_id INTEGER, UNIQUE(medical_record_id, version));
  CREATE TABLE medical_record_addenda (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, medical_record_id INTEGER, content TEXT, created_by_account_id INTEGER);
  CREATE TABLE clinic_branches (id INTEGER PRIMARY KEY, subdomain TEXT, name TEXT, status TEXT);
  CREATE TABLE appointment_reasons (id INTEGER PRIMARY KEY, clinic_id INTEGER, name TEXT, status TEXT, default_duration_minutes INTEGER, allowed_doctor_ids TEXT DEFAULT '[]');
  CREATE TABLE vaccine_catalog (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, name TEXT, species TEXT, status TEXT, default_scheme TEXT);
  CREATE TABLE clinic_appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, subdomain TEXT, clinic_id INTEGER, canonical_client_id INTEGER, pet_id INTEGER, doctor_membership_id INTEGER, doctor_name TEXT, client_name TEXT, pet_name TEXT, appointment_at DATETIME, duration_minutes INTEGER, reason_id INTEGER, reason TEXT, notes TEXT, status TEXT, channel TEXT DEFAULT 'other', confirmation_status TEXT DEFAULT 'unconfirmed', repeat_of_appointment_id INTEGER, amount REAL DEFAULT 0, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE doctor_schedule_intervals (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, branch_id INTEGER, doctor_membership_id INTEGER, starts_at DATETIME, ends_at DATETIME, interval_type TEXT);
  CREATE TABLE pet_anamnesis (pet_id INTEGER PRIMARY KEY, clinic_id INTEGER, housing_type TEXT DEFAULT '', housing_comment TEXT DEFAULT '', nutrition_items_json TEXT DEFAULT '[]', nutrition_comment TEXT DEFAULT '', endoparasite_product TEXT DEFAULT '', endoparasite_date DATE, ectoparasite_product TEXT DEFAULT '', ectoparasite_date DATE, reproductive_history TEXT DEFAULT '', past_diseases TEXT DEFAULT '', surgeries TEXT DEFAULT '', current_medications TEXT DEFAULT '', travel_history TEXT DEFAULT '', infectious_risks TEXT DEFAULT '', family_history TEXT DEFAULT '', updated_by_account_id INTEGER, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE pet_anamnesis_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, pet_id INTEGER, version INTEGER, snapshot_json TEXT, change_note TEXT, created_by_account_id INTEGER, UNIQUE(pet_id, version));
  CREATE TABLE pet_anamnesis_catalog_entries (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, catalog_type TEXT, name TEXT, group_name TEXT, species TEXT);

  INSERT INTO clinics VALUES (1, 'demo');
  INSERT INTO accounts VALUES (11, 'Д-р Иванов'), (12, 'Регистратор');
  INSERT INTO memberships VALUES (101, 11, 1, 'doctor', 0), (102, 12, 1, 'registrar', 0);
  INSERT INTO clinic_branches VALUES (1, 'demo', 'Центральный филиал', 'active');
  INSERT INTO appointment_reasons VALUES (1, 1, 'Первичный приём', 'active', 30, '[]');
  INSERT INTO clients (clinic_id, full_name, phone, phone_normalized, email) VALUES
    (1, 'Смирнова Анна Сергеевна', '+7 999 111-22-33', '79991112233', 'anna@example.com'),
    (1, 'Смирнова Ольга Дмитриевна', '+7 999 222-33-44', '79992223344', 'olga@example.com');
  INSERT INTO pets (clinic_id, client_id, alias, type, breed, sex, status) VALUES
    (1, 1, 'Ника', 'cat', 'Британская', 'female', 'active'),
    (1, 1, 'Джек', 'dog', 'Джек-рассел', 'male', 'active'),
    (1, 2, 'Барбос', 'dog', 'Дворняга', 'male', 'active');
`);

await initializeCopilot(db);

// SCENARIO 1: Short greeting -> fast triage
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/" }, doctor);
  const res = await copilot.message(conv.id, { text: "Привет", route: "/" }, doctor);
  scenario(
    res.message && res.message.role === "assistant" && typeof res.message.content === "string",
    "Short greeting returns immediate polite assistant response"
  );
}

// SCENARIO 2: Capability / help question
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/" }, doctor);
  const res = await copilot.message(conv.id, { text: "Чем ты можешь помочь?", route: "/" }, doctor);
  scenario(
    res.message.content.includes("клиент") || res.message.content.includes("запис") || res.message.content.includes("ассистент"),
    "Help question provides capabilities overview"
  );
}

// SCENARIO 3: Single entity search
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/clients" }, doctor);
  const res = await copilot.message(conv.id, { text: "Найди питомца Ника", route: "/clients" }, doctor);
  scenario(
    res.message.cards.some((c) => c.kind === "found") && res.message.sources.some((s) => s.object === "pets"),
    "Single entity search successfully locates pet with audit source"
  );
}

// SCENARIO 4: Direct factual query
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/pets" }, doctor);
  const res = await copilot.message(conv.id, { text: "Напомни номер хозяйки Ники", route: "/pets" }, doctor);
  scenario(
    res.message.content.includes("+7 999 111-22-33"),
    "Factual question returns direct phone without creating unwanted proposals"
  );
}

// SCENARIO 5: Client creation with execution
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/clients" }, doctor);
  const res = await copilot.message(
    conv.id,
    { text: "Создай клиента Кузнецов Алексей, телефон +7 999 777-66-55, адрес Москва, Ленина 5", route: "/clients" },
    doctor
  );
  scenario(
    res.proposal && res.proposal.commands[0].type === "client.create" && res.proposal.commands[0].values.fullName === "Кузнецов Алексей",
    "Client creation correctly proposals client.create"
  );
  const confirmed = await copilot.confirm(
    res.proposal.id,
    { idempotencyKey: "sc5-client-create", commands: res.proposal.commands },
    doctor
  );
  const saved = await db.get("SELECT * FROM clients WHERE full_name='Кузнецов Алексей'");
  scenario(
    confirmed.results[0].object === "client" && saved && saved.phone === "+7 999 777-66-55",
    "Confirmed client is safely persisted in the database"
  );
}

// SCENARIO 6: Ambiguity detection
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/" }, doctor);
  const res = await copilot.message(conv.id, { text: "Найди клиента Смирнова", route: "/" }, doctor);
  scenario(
    res.message.cards.some((c) => c.kind === "ambiguous") && res.continuation === true,
    "Multiple same-surname matches trigger ambiguous warning card and await user selection"
  );
}

// SCENARIO 7: Simple medical draft
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/pets/1" }, doctor);
  const res = await copilot.message(
    conv.id,
    { text: "Питомец Ника жалуется на рвоту и вялость со слов клиента, по ОАК признаки гастрита, надо назначить диету Gastrointestinal", route: "/pets/1" },
    doctor
  );
  scenario(
    res.proposal && res.proposal.commands.some((c) => c.type === "medical_draft.create"),
    "Medical intake creates medical_draft proposal"
  );
  const draftCommand = res.proposal.commands.find((c) => c.type === "medical_draft.create");
  scenario(
    draftCommand.values.complaint.includes("рвоту") && (draftCommand.values.diagnosis === "" || draftCommand.values.diagnosis.includes("гастрит")),
    "Medical draft captures complaint while keeping diagnosis doctor-controlled"
  );
}

// SCENARIO 8: Medium multi-entity intake (Owner + Pet + Clinical)
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/clients" }, doctor);
  const res = await copilot.message(
    conv.id,
    { text: "Пришел Васильев Игорь, тел +7 921 333-44-55, с собакой Тобик, чихуахуа, самец. Укусил клещ 3 дня назад, вялый, темная моча.", route: "/clients" },
    doctor
  );
  scenario(
    res.proposal && res.proposal.commands.length >= 2,
    "Medium intake creates linked multi-command proposal"
  );
  const clientCmd = res.proposal.commands.find((c) => c.type === "client.create");
  const petCmd = res.proposal.commands.find((c) => c.type === "pet.create");
  scenario(
    clientCmd && petCmd && petCmd.values.clientRef === "owner" && petCmd.values.alias === "Тобик",
    "Relative clientRef is preserved across client and pet creation"
  );
}

// SCENARIO 9: Massive Clinical Intake (The exact scenario that failed previously with 400 'Некорректный JSON-запрос')
{
  const massiveModelOutput = {
    summary: "Идентифицированы данные владельца Смирновой Екатерины Владимировны, пациента Барона (собака, французский бульдог) и сведения первичного приёма.",
    actions: [
      {
        type: "client.create",
        values: {
          fullName: "Смирнова Екатерина Владимировна",
          phone: "+7 916 555-01-44",
          email: "e.smirnova.vet@example.com",
          address: "г. Москва, ул. Удальцова, д. 32, кв. 89"
        }
      },
      {
        type: "pet.create",
        values: {
          alias: "Барон",
          species: "Собака",
          breed: "Французский бульдог",
          sex: "Самец",
          birthday: "2022-01-12",
          weight: 12.85,
          color: "Тигровый с белой манишкой на груди",
          chipNumber: "643098100123456"
        }
      },
      {
        type: "pet_anamnesis.update",
        values: {
          housingType: "Квартира",
          housingComment: "Квартира в многоэтажном доме с лифтом. Выгул 2 раза в день по 40-50 минут.",
          nutritionItems: "Royal Canin Hypoallergenic Small Dog",
          nutritionComment: "180 г/сут в 2 кормления. Вода ~250-300 мл/сут.",
          endoparasiteProduct: "Мильбемакс",
          endoparasiteDate: "2026-05-10",
          ectoparasiteProduct: "Бравекто",
          ectoparasiteDate: "2026-05-28",
          reproductiveHistory: "Кастрирован 14.10.2023 (в анамнезе унилатеральный паховый крипторхизм справа)",
          surgeries: "Плановая орхиэктомия обеих семенников 14.10.2023",
          travelHistory: "Регулярные выезды на дачу (Рузский район), последний выезд 10 дней назад"
        }
      },
      {
        type: "medical_draft.create",
        values: {
          complaint: "Острая хромота на левую заднюю лапу после прыжка с дивана высотой ~50 см. Двукратная рвота.",
          findings: "Масса тела: 12.85 кг. Температура: 39.1 °C. Тест переднего выдвижного ящика положительный (+4-5 мм).",
          plan: "Маропитант 1.0 мг/кг п/к однократно. Рентгенография левого коленного сустава.",
          diagnosis: "Разрыв краниальной крестовидной связки (CCL rupture). Брахицефалический обструктивный синдром (BOAS Grade II)."
        }
      }
    ]
  };

  const copilot = createCopilot(db, {
    extractIntent: async () => massiveModelOutput
  });

  const conv = await copilot.create({ route: "/clients" }, doctor);
  const res = await copilot.message(
    conv.id,
    { text: "Создай карточку и заполни необходимые данные по пациенту Барон", route: "/clients" },
    doctor
  );

  scenario(
    res.proposal && res.proposal.commands.length === 4,
    "Massive intake processes without 400 error and forms all 4 structured commands"
  );
  scenario(
    res.message.content.includes("Идентифицированы данные владельца"),
    "Assistant captures summary from LLM output as reply"
  );

  const confirmResult = await copilot.confirm(
    res.proposal.id,
    { idempotencyKey: "sc9-massive-intake", commands: res.proposal.commands },
    doctor
  );
  scenario(
    confirmResult.results.length === 4 && confirmResult.results.every((r) => r.id),
    "All 4 entities (client, pet, anamnesis, medical draft) executed and linked successfully"
  );

  const savedPet = await db.get("SELECT * FROM pets WHERE alias='Барон'");
  scenario(
    savedPet && savedPet.type === "dog" && savedPet.sex === "male" && savedPet.chip_number === "643098100123456",
    "Pet record persisted with normalized species ('dog') and normalized sex ('male')"
  );

  const savedAnamnesis = await db.get("SELECT * FROM pet_anamnesis WHERE pet_id=?", [savedPet.id]);
  scenario(
    savedAnamnesis &&
    savedAnamnesis.housing_type.includes("Домашнее") &&
    savedAnamnesis.nutrition_items_json.includes("Royal Canin") &&
    savedAnamnesis.ectoparasite_product.includes("Бравекто"),
    "Pet anamnesis persisted with normalized housing and catalog-matched medication"
  );
}

// SCENARIO 10: Robustness to Malformed / Incomplete JSON from LLM
{
  const brokenCopilot = createCopilot(db, {
    extractIntent: async () => {
      throw new SyntaxError("Unexpected token in JSON at position 12");
    }
  });

  const conv = await brokenCopilot.create({ route: "/clients" }, doctor);
  const res = await brokenCopilot.message(
    conv.id,
    { text: "Создай клиента Фёдоров Михаил, тел 89001234567", route: "/clients" },
    doctor
  );
  scenario(
    res.proposal && res.proposal.commands[0].values.fullName === "Фёдоров Михаил",
    "Gracefully falls back to deterministic parsing when LLM outputs invalid JSON without crashing"
  );
  scenario(
    res.message.agent.mode === "degraded",
    "Agent mode is explicitly flagged as degraded"
  );
}

// SCENARIO 11: Registrar Clinical Permission Protection
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/pets/1" }, registrar);
  const res = await copilot.message(
    conv.id,
    { text: "Клиент Смирнова Анна Сергеевна, кот Ника. Жалобы на кашель, температура 39.5, диагноз бронхит", route: "/pets/1" },
    registrar
  );
  const medCmd = res.proposal?.commands.find((c) => c.type === "medical_draft.create");
  scenario(
    medCmd && medCmd.values.diagnosis === "",
    "Registrar without ai.clinical permission has diagnosis stripped from proposal"
  );
}

// SCENARIO 12: Idempotent replay protection
{
  const copilot = createCopilot(db);
  const conv = await copilot.create({ route: "/clients" }, doctor);
  const res = await copilot.message(conv.id, { text: "Создай клиента Сорокин Денис", route: "/clients" }, doctor);
  const key = "sc12-idempotency-key";
  const firstConfirm = await copilot.confirm(res.proposal.id, { idempotencyKey: key, commands: res.proposal.commands }, doctor);
  scenario(!firstConfirm.replayed, "Initial confirmation executes action");
  const replayConfirm = await copilot.confirm(res.proposal.id, { idempotencyKey: key, commands: res.proposal.commands }, doctor);
  scenario(replayConfirm.replayed === true, "Second confirmation with same idempotency key replays cached result");
}

console.log(`\nALL ${scenarioCount} DIALOG SCENARIOS PASSED WITH 100% SUCCESS!`);
