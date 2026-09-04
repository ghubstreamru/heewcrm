import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-diary-smoke-"));
const port = 5202;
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
    "INSERT INTO pets (clinic_id, client_id, alias, type, status, weight) VALUES (?, ?, 'Барсик', 'cat', 'active', 4.1)",
    [clinicId, clientId],
  );
  const petId = petRecord.lastID;
  const mariaPet = { id: petId, alias: "Барсик" };

  await db.run(
    "INSERT OR REPLACE INTO client_portal_bindings (clinic_id, membership_id, client_id, role_in_family, status, accepted_at) VALUES (?, ?, ?, 'primary', 'active', CURRENT_TIMESTAMP)",
    [clinicId, member.id, clientId],
  );

  console.log("=== 1. Проверка получения пустого дневника владельцем ===");
  const initialDiary = await request(`/api/portal/pets/${mariaPet.id}/diary`, {}, clientCookie);
  if (initialDiary.response.status !== 200) throw new Error(`Expected 200, got ${initialDiary.response.status}: ${JSON.stringify(initialDiary.body)}`);
  if (!Array.isArray(initialDiary.body.entries)) throw new Error("entries should be an array");
  console.log("OK: Дневник получен, записей:", initialDiary.body.entries.length);

  console.log("=== 2. Создание штатной (routine) записи дневника владельцем ===");
  const routineEntry = await request(`/api/portal/pets/${mariaPet.id}/diary`, json({
    overallCondition: "normal",
    appetite: "normal",
    activity: "normal",
    temperature: 38.5,
    weight: 4.35,
    respiratoryRate: 22,
    symptoms: [],
    notes: "Барсик чувствует себя хорошо, играет.",
    medications: [
      {
        name: "Синулокс 50 мг",
        dosage: "1 таб",
        status: "taken",
        timeSlot: "morning",
      },
    ],
  }), clientCookie);

  if (routineEntry.response.status !== 201) throw new Error(`Expected 201, got ${routineEntry.response.status}`);
  if (routineEntry.body.triageLevel !== "routine") throw new Error(`Expected routine, got ${routineEntry.body.triageLevel}`);
  console.log("OK: Штатная запись сохранена с triageLevel = routine, id:", routineEntry.body.entryId);

  console.log("=== 3. Создание тревожной (urgent) записи дневника с симптомами ===");
  const urgentEntry = await request(`/api/portal/pets/${mariaPet.id}/diary`, json({
    overallCondition: "critical",
    appetite: "none",
    activity: "prostrate",
    temperature: 40.2,
    respiratoryRate: 52,
    symptoms: ["severe_dyspnea", "repeated_vomiting"],
    notes: "Тяжело дышит, рвота 3 раза подряд!",
    medications: [
      {
        name: "Синулокс 50 мг",
        dosage: "1 таб",
        status: "adverse_reaction",
        reasonSkipped: "Срыгнул таблетку сразу же",
      },
    ],
  }), clientCookie);

  if (urgentEntry.response.status !== 201) throw new Error(`Expected 201, got ${urgentEntry.response.status}`);
  if (urgentEntry.body.triageLevel !== "urgent") throw new Error(`Expected urgent, got ${urgentEntry.body.triageLevel}`);
  console.log("OK: Тревожная запись классифицирована как urgent, id:", urgentEntry.body.entryId);

  console.log("=== 4. Проверка обновления веса питомца в БД ===");
  const updatedPet = await db.get("SELECT weight FROM pets WHERE id=?", [mariaPet.id]);
  if (Math.abs(updatedPet.weight - 4.35) > 0.01) throw new Error(`Expected pet weight 4.35, got ${updatedPet.weight}`);
  console.log("OK: Вес питомца в БД обновлён на:", updatedPet.weight);

  console.log("=== 5. Быстрая отметка приёма лекарства владельцем ===");
  const medLog = await request(`/api/portal/pets/${mariaPet.id}/diary/medications`, json({
    medicationName: "Омепразол 10 мг",
    dosage: "0.5 капсулы",
    timeSlot: "evening",
    status: "taken",
  }), clientCookie);
  if (medLog.response.status !== 201) throw new Error(`Expected 201, got ${medLog.response.status}`);
  console.log("OK: Быстрая отметка лекарства сохранена, logId:", medLog.body.logId);

  console.log("=== 6. Проверка CRM-эндпоинта сводки дневника для медкарты (врач) ===");
  const summary = await request(`/api/clinical/pets/${mariaPet.id}/diary-summary`, {}, ownerCookie);
  if (summary.response.status !== 200) throw new Error(`Expected 200, got ${summary.response.status}`);
  if (!summary.body.compliance || typeof summary.body.compliance.complianceRate !== "number") {
    throw new Error("Compliance rate missing or invalid");
  }
  if (!Array.isArray(summary.body.recentAlerts) || summary.body.recentAlerts.length === 0) {
    throw new Error("Recent alerts should contain the urgent entry");
  }
  console.log("OK: Сводка для врача получена. Комплаенс:", summary.body.compliance.complianceRate, "%, Алертов:", summary.body.recentAlerts.length);

  console.log("=== 7. Проверка очереди триажа клиники (Triage Queue) ===");
  const triageQueue = await request("/api/triage/queue?status=new", {}, ownerCookie);
  if (triageQueue.response.status !== 200) throw new Error(`Expected 200, got ${triageQueue.response.status}`);
  const foundUrgent = triageQueue.body.items.find((item) => item.id === urgentEntry.body.entryId);
  if (!foundUrgent) throw new Error("Urgent entry not found in triage queue");
  if (foundUrgent.pet.alias !== "Барсик") throw new Error(`Expected pet Барсик, got ${foundUrgent.pet.alias}`);
  console.log("OK: Очередь триажа работает, найдена критическая запись питомца", foundUrgent.pet.alias);

  console.log("=== 8. Обработка триаж-записи врачом (отметка об ответе/звонке) ===");
  const reviewResult = await request(`/api/triage/${urgentEntry.body.entryId}/review`, json({
    status: "contacted",
    clinicalReply: "Связались с владельцем. Рекомендовано срочно подъехать в отделение интенсивной терапии.",
  }), ownerCookie);
  if (reviewResult.response.status !== 200) throw new Error(`Expected 200, got ${reviewResult.response.status}`);
  if (reviewResult.body.status !== "contacted") throw new Error(`Expected contacted, got ${reviewResult.body.status}`);
  console.log("OK: Врач обработал запись триажа со статусом contacted");

  console.log("=== 9. Отрицательные тесты (Negative testing) ===");
  // Чужой клиент пытается записать в чужого питомца
  const hackerEntry = await request(`/api/portal/pets/999999/diary`, json({ overallCondition: "normal" }), clientCookie);
  if (hackerEntry.response.status !== 404) throw new Error(`Expected 404 for inaccessible pet, got ${hackerEntry.response.status}`);

  // Превышение размера вложения
  const hugeDataUrl = "data:image/jpeg;base64," + "A".repeat(3_500_000);
  const oversizedEntry = await request(`/api/portal/pets/${mariaPet.id}/diary`, json({
    overallCondition: "normal",
    attachments: [{ fileName: "huge.jpg", dataUrl: hugeDataUrl }],
  }), clientCookie);
  if (oversizedEntry.response.status !== 400) throw new Error(`Expected 400 for huge file, got ${oversizedEntry.response.status}`);

  console.log("=== ВСЕ 9 E2E ПРОВЕРОК ДНЕВНИКА И ТРИАЖА УСПЕШНО ПРОЙДЕНЫ ===");
} finally {
  server.kill();
  await dbCloseQuietly();
  await rm(temp, { recursive: true, force: true }).catch(() => {});
}

async function dbCloseQuietly() {}