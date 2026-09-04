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

  console.log("=== 10. Загрузка валидного фото (JPEG magic bytes) и сохранение вложений (D4.6.4) ===");
  // Валидный JPEG заголовок FF D8 FF E0 ...
  const validJpegBuffer = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
    Buffer.alloc(128, 0xaa),
    Buffer.from([0xff, 0xd9]),
  ]);
  const jpegBase64 = "data:image/jpeg;base64," + validJpegBuffer.toString("base64");

  const entryWithPhoto = await request(`/api/portal/pets/${mariaPet.id}/diary`, json({
    overallCondition: "normal",
    appetite: "normal",
    activity: "normal",
    notes: "Сфотографировали шов после обработки.",
    attachments: [
      {
        fileName: "wound_check.jpg",
        dataUrl: jpegBase64,
        caption: "Чистый шов, покраснений нет",
      },
    ],
  }), clientCookie);

  if (entryWithPhoto.response.status !== 201) {
    throw new Error(`Expected 201, got ${entryWithPhoto.response.status}: ${JSON.stringify(entryWithPhoto.body)}`);
  }
  const photoEntryId = entryWithPhoto.body.entryId;

  // Проверяем запись в таблице pet_diary_attachments
  const savedAtt = await db.get(
    "SELECT id, file_name, mime_type, size_bytes, media_type, scan_status, sha256 FROM pet_diary_attachments WHERE diary_entry_id=?",
    [photoEntryId],
  );
  if (!savedAtt) throw new Error("Attachment not found in DB");
  if (savedAtt.file_name !== "wound_check.jpg") throw new Error(`Unexpected file_name: ${savedAtt.file_name}`);
  if (savedAtt.media_type !== "image") throw new Error(`Expected image media_type, got ${savedAtt.media_type}`);
  if (savedAtt.scan_status !== "clean") throw new Error(`Expected clean scan_status, got ${savedAtt.scan_status}`);
  if (!savedAtt.sha256) throw new Error("sha256 missing in attachment");
  console.log("OK: Фото успешно сохранено и проверено антивирусным сканером, id:", savedAtt.id);

  console.log("=== 11. Загрузка валидного видео (MP4 magic bytes ftyp) (D4.6.4) ===");
  // Валидный заголовок MP4: 00 00 00 18 ftyp mp42 ...
  const validMp4Buffer = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]),
    Buffer.alloc(256, 0x11),
  ]);
  const mp4Base64 = "data:video/mp4;base64," + validMp4Buffer.toString("base64");

  const entryWithVideo = await request(`/api/portal/pets/${mariaPet.id}/diary`, json({
    overallCondition: "sluggish",
    appetite: "low",
    activity: "low",
    symptoms: ["limping"],
    notes: "Сняли на видео, как прихрамывает на левую лапу.",
    attachments: [
      {
        fileName: "limping_walk.mp4",
        dataUrl: mp4Base64,
        caption: "Хромота после сна",
      },
    ],
  }), clientCookie);

  if (entryWithVideo.response.status !== 201) {
    throw new Error(`Expected 201, got ${entryWithVideo.response.status}`);
  }
  const videoEntryId = entryWithVideo.body.entryId;
  const savedVideoAtt = await db.get(
    "SELECT id, file_name, media_type, mime_type, scan_status FROM pet_diary_attachments WHERE diary_entry_id=?",
    [videoEntryId],
  );
  if (!savedVideoAtt || savedVideoAtt.media_type !== "video" || savedVideoAtt.mime_type !== "video/mp4") {
    throw new Error(`Invalid video attachment saved: ${JSON.stringify(savedVideoAtt)}`);
  }
  console.log("OK: Видео успешно сохранено с media_type = video, id:", savedVideoAtt.id);

  console.log("=== 12. Защита от подмены расширения / повреждённых magic bytes ===");
  const fakeJpg = "data:image/jpeg;base64," + Buffer.from("<html><script>alert(1)</script></html>").toString("base64");
  const fakeRes = await request(`/api/portal/pets/${mariaPet.id}/diary`, json({
    overallCondition: "normal",
    attachments: [{ fileName: "evil.jpg", dataUrl: fakeJpg }],
  }), clientCookie);
  if (fakeRes.response.status !== 400) {
    throw new Error(`Expected 400 for fake JPG, got ${fakeRes.response.status}`);
  }
  console.log("OK: Поддельный файл отклонён со статусом 400");

  console.log("=== 13. Защита от вредоносного файла (EICAR signature) ===");
  const eicarSig = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
  const eicarBuffer = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from(eicarSig),
    Buffer.from([0xff, 0xd9]),
  ]);
  const eicarBase64 = "data:image/jpeg;base64," + eicarBuffer.toString("base64");
  const eicarRes = await request(`/api/portal/pets/${mariaPet.id}/diary`, json({
    overallCondition: "normal",
    attachments: [{ fileName: "eicar.jpg", dataUrl: eicarBase64 }],
  }), clientCookie);
  if (eicarRes.response.status !== 400) {
    throw new Error(`Expected 400 for EICAR malware, got ${eicarRes.response.status}`);
  }
  console.log("OK: Антивирусный сканер заблокировал вредоносный файл со статусом 400");

  console.log("=== 14. Лимит количества вложений (максимум 3) ===");
  const fourAttachments = Array.from({ length: 4 }).map((_, idx) => ({
    fileName: `photo_${idx}.jpg`,
    dataUrl: jpegBase64,
  }));
  const excessRes = await request(`/api/portal/pets/${mariaPet.id}/diary`, json({
    overallCondition: "normal",
    attachments: fourAttachments,
  }), clientCookie);
  if (excessRes.response.status !== 400) {
    throw new Error(`Expected 400 for 4 attachments, got ${excessRes.response.status}`);
  }
  console.log("OK: Превышение лимита вложений заблокировано со статусом 400");

  console.log("=== 15. Стриминг файла для владельца (/api/portal/pets/:id/diary/attachments/:attId) ===");
  const ownerStreamRes = await fetch(`${base}/api/portal/pets/${mariaPet.id}/diary/attachments/${savedAtt.id}`, {
    headers: { Cookie: clientCookie },
  });
  if (ownerStreamRes.status !== 200) {
    throw new Error(`Expected 200 for owner attachment stream, got ${ownerStreamRes.status}`);
  }
  if (ownerStreamRes.headers.get("content-type") !== "image/jpeg") {
    throw new Error(`Expected content-type image/jpeg, got ${ownerStreamRes.headers.get("content-type")}`);
  }
  const streamedBuffer = Buffer.from(await ownerStreamRes.arrayBuffer());
  if (streamedBuffer.length !== savedAtt.size_bytes) {
    throw new Error(`Streamed length ${streamedBuffer.length} !== saved size ${savedAtt.size_bytes}`);
  }
  console.log("OK: Стриминг файла владельцу успешен, получено байт:", streamedBuffer.length);

  console.log("=== 16. Стриминг файла для врача (/api/clinical/pets/:id/diary/attachments/:attId) ===");
  const docStreamRes = await fetch(`${base}/api/clinical/pets/${mariaPet.id}/diary/attachments/${savedAtt.id}`, {
    headers: { Cookie: ownerCookie },
  });
  if (docStreamRes.status !== 200) {
    throw new Error(`Expected 200 for doctor attachment stream, got ${docStreamRes.status}`);
  }
  console.log("OK: Стриминг файла врачу в CRM успешен");

  console.log("=== 17. Tenant & Pet Isolation для медиа-вложений ===");
  const foreignStreamRes = await fetch(`${base}/api/portal/pets/999999/diary/attachments/${savedAtt.id}`, {
    headers: { Cookie: clientCookie },
  });
  if (foreignStreamRes.status !== 404 && foreignStreamRes.status !== 403) {
    throw new Error(`Expected 403/404 for foreign pet attachment access, got ${foreignStreamRes.status}`);
  }
  console.log("OK: Изоляция tenant и прав доступа к медиа подтверждена");

  console.log("=== 18. Отображение медиа в триаж-очереди CRM ===");
  const triageWithMedia = await request("/api/triage/queue?status=all", {}, ownerCookie);
  if (triageWithMedia.response.status !== 200) throw new Error(`Expected 200, got ${triageWithMedia.response.status}`);
  const itemWithVideo = triageWithMedia.body.items.find((it) => it.id === videoEntryId);
  if (!itemWithVideo) throw new Error("Video entry not found in triage queue");
  if (!Array.isArray(itemWithVideo.attachments) || itemWithVideo.attachments.length === 0) {
    throw new Error("Triage item missing attachments");
  }
  if (itemWithVideo.attachments[0].mediaType !== "video") {
    throw new Error(`Expected video mediaType in triage item, got ${itemWithVideo.attachments[0].mediaType}`);
  }
  console.log("OK: Триаж-очередь содержит видео-вложение с mediaType = video");

  console.log("=== 19. Удаление медиа-вложения владельцем ===");
  const delRes = await request(`/api/portal/pets/${mariaPet.id}/diary/attachments/${savedAtt.id}`, { method: "DELETE" }, clientCookie);
  if (delRes.response.status !== 200) throw new Error(`Expected 200, got ${delRes.response.status}`);
  const deletedCheck = await db.get("SELECT id FROM pet_diary_attachments WHERE id=?", [savedAtt.id]);
  if (deletedCheck) throw new Error("Attachment still exists after delete");
  console.log("OK: Вложение успешно удалено владельцем");

  console.log("=== ВСЕ 19 E2E ПРОВЕРОК ДНЕВНИКА, МЕДИА И ТРИАЖА УСПЕШНО ПРОЙДЕНЫ ===");
} finally {
  server.kill();
  await dbCloseQuietly();
  await rm(temp, { recursive: true, force: true }).catch(() => {});
}

async function dbCloseQuietly() {}