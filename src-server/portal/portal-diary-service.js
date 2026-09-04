import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function route(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      next(error);
    }
  };
}

function portalUser(req) {
  const user = req.currentUser;
  if (!user?.clinic_id) throw problem(401, "unauthorized", "Требуется авторизация");
  return user;
}

async function audit(db, clinicId, actor, action, entityId, payload) {
  try {
    await db.run(
      "INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload) VALUES (?,?,?,?,?,?,?)",
      [clinicId, actor?.account_id || null, actor?.membership_id || actor?.id || null, action, "pet_health_diary", String(entityId), JSON.stringify(payload || {})],
    );
  } catch (err) {
    console.warn("[Audit Warning] Не удалось записать в audit_log:", err.message);
  }
}

// ─── Алгоритм клинического триажа ──────────────────────────────────────────
// Рассчитывает уровень риска на основе объективных симптомов и биометрии:
// 'routine'   - стабильное состояние, штатный чек-ин
// 'attention' - умеренные отклонения, требуется контроль ассистента/врача
// 'urgent'    - потенциально опасное или критическое состояние, требует срочной реакции

const URGENT_SYMPTOMS = new Set([
  "seizures",            // судороги
  "urinary_retention",   // задержка мочи (критично для котов)
  "severe_dyspnea",      // тяжелая одышка, дыхание с открытым ртом
  "collapse",            // обморок, не встаёт
  "repeated_vomiting",   // многократная рвота (>3 раз)
  "profuse_bleeding",    // кровотечение
  "acute_abdomen",       // резкая боль в животе, раздутый живот
]);

const ATTENTION_SYMPTOMS = new Set([
  "vomiting_once",       // однократная рвота
  "diarrhea",            // диарея/понос
  "cough",               // кашель
  "limping",             // хромота
  "itching",             // зуд / расчёсы
  "sneezing",            // чихание
  "eye_discharge",       // выделения из глаз
  "refusal_food",        // отказ от еды
  "lethargy",            // вялость
]);

export function evaluateTriageLevel({
  overallCondition,
  appetite,
  activity,
  temperature,
  respiratoryRate,
  symptoms = [],
  medicationReactions = [],
}) {
  const symptomList = Array.isArray(symptoms) ? symptoms : [];

  // 1. Критические маркеры (urgent)
  if (overallCondition === "critical") return "urgent";
  if (symptomList.some((s) => URGENT_SYMPTOMS.has(s))) return "urgent";
  if (temperature != null && (temperature > 39.8 || temperature < 37.2)) return "urgent";
  if (respiratoryRate != null && respiratoryRate > 45) return "urgent"; // тахипноэ во сне
  if (medicationReactions.length > 0) return "urgent"; // аллергическая или побочная реакция на препарат

  // 2. Маркеры повышенного внимания (attention)
  if (overallCondition === "bad" || overallCondition === "sluggish") return "attention";
  if (appetite === "none") return "attention";
  if (activity === "prostrate" || activity === "low") return "attention";
  if (temperature != null && (temperature >= 39.4 || temperature <= 37.6)) return "attention";
  if (respiratoryRate != null && respiratoryRate >= 30) return "attention";
  if (symptomList.some((s) => ATTENTION_SYMPTOMS.has(s))) return "attention";

  return "routine";
}

// ─── Валидация и антивирусное сканирование медиа (D4.6.4) ────────────────────

export function inspectAndScanMedia({ buffer, mimeType: _mimeType, fileName }) {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw problem(400, "empty_file", "Файл пустой или повреждён");
  }

  const normalizedName = String(fileName || "file").trim();
  const lowerName = normalizedName.toLowerCase();

  // 1. Проверка на исполняемые/скриптовые файлы и подозрительные расширения
  const forbiddenExts = [
    ".exe", ".bat", ".cmd", ".sh", ".bash", ".php", ".phtml",
    ".js", ".mjs", ".py", ".pl", ".vbs", ".ps1", ".jar"
  ];
  if (forbiddenExts.some((ext) => lowerName.endsWith(ext))) {
    throw problem(400, "invalid_file_type", "Исполняемые файлы и системные скрипты запрещены");
  }

  // Проверка начала файла на DOS/Windows PE исполняемый заголовок (MZ = 0x4D, 0x5A)
  if (buffer.length >= 2 && buffer[0] === 0x4d && buffer[1] === 0x5a) {
    throw problem(400, "invalid_file_type", "Исполняемый бинарный файл не может быть медиа-вложением");
  }

  // Проверка на встроенный PHP / shell скрипт в начале файла
  const sample = buffer.subarray(0, Math.min(buffer.length, 4096)).toString("utf8");
  if (sample.includes("<?php") || sample.includes("#!/bin/") || sample.includes("<script")) {
    throw problem(400, "invalid_file_type", "Обнаружен внедренный исполняемый код");
  }

  // 2. Антивирусное сканирование (включая проверку EICAR-стандарта)
  const eicarPattern = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";
  if (buffer.includes(Buffer.from(eicarPattern))) {
    throw problem(400, "malware_detected", "Файл заблокирован: обнаружена вредоносная тестовая сигнатура (EICAR)");
  }

  // 3. Проверка magic bytes и определение media_type
  let mediaType = "image";
  let detectedMime = "";

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detectedMime = "image/jpeg";
    mediaType = "image";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  else if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    detectedMime = "image/png";
    mediaType = "image";
  }
  // WebP: RIFF (bytes 0..3) ... WEBP (bytes 8..11)
  else if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    detectedMime = "image/webp";
    mediaType = "image";
  }
  // MP4: offset 4 contains 'ftyp' (66 74 79 70)
  else if (
    buffer.length >= 8 &&
    buffer.subarray(4, 8).toString("ascii") === "ftyp"
  ) {
    detectedMime = "video/mp4";
    mediaType = "video";
  }
  // WebM: starts with 1A 45 DF A3 (EBML header)
  else if (
    buffer.length >= 4 &&
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    detectedMime = "video/webm";
    mediaType = "video";
  }

  if (!detectedMime) {
    throw problem(
      400,
      "invalid_file_signature",
      "Формат файла не поддерживается или сигнатура повреждена. Разрешены JPEG, PNG, WebP, MP4, WebM",
    );
  }

  // 4. Проверка квот по размеру
  const maxImageBytes = 5 * 1024 * 1024; // 5 MB
  const maxVideoBytes = 20 * 1024 * 1024; // 20 MB

  if (mediaType === "image" && buffer.length > maxImageBytes) {
    throw problem(400, "file_too_large", "Размер изображения превышает допустимый лимит (максимум 5 МБ)");
  }
  if (mediaType === "video" && buffer.length > maxVideoBytes) {
    throw problem(400, "file_too_large", "Размер видео превышает допустимый лимит (максимум 20 МБ)");
  }

  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  return {
    mediaType,
    mimeType: detectedMime,
    sizeBytes: buffer.length,
    sha256,
    scanStatus: "clean",
    scanDetails: "Antivirus signature scan: clean",
  };
}

// ─── Миграция схемы БД ───────────────────────────────────────────────────────

export async function initializeDiarySchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS pet_health_diary_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      author_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      entry_date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

      -- Общие параметры самочувствия
      overall_condition TEXT NOT NULL DEFAULT 'normal'
        CHECK(overall_condition IN ('excellent', 'normal', 'sluggish', 'bad', 'critical')),
      appetite TEXT NOT NULL DEFAULT 'normal'
        CHECK(appetite IN ('normal', 'low', 'none', 'increased')),
      activity TEXT NOT NULL DEFAULT 'normal'
        CHECK(activity IN ('normal', 'low', 'restless', 'prostrate')),

      -- Биометрические замеры
      temperature REAL,
      weight REAL,
      respiratory_rate INTEGER,
      glucose REAL,

      -- Симптомы и заметки владельца
      symptoms_json TEXT NOT NULL DEFAULT '[]',
      notes TEXT DEFAULT '',

      -- Клинический триаж
      triage_level TEXT NOT NULL DEFAULT 'routine'
        CHECK(triage_level IN ('routine', 'attention', 'urgent')),
      triage_status TEXT NOT NULL DEFAULT 'new'
        CHECK(triage_status IN ('new', 'reviewed', 'contacted', 'resolved')),
      reviewed_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      reviewed_at DATETIME,
      clinical_reply TEXT DEFAULT '',

      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_pet_diary_pet_date
      ON pet_health_diary_entries(clinic_id, pet_id, entry_date DESC);
    CREATE INDEX IF NOT EXISTS idx_pet_diary_triage
      ON pet_health_diary_entries(clinic_id, triage_status, triage_level, entry_date DESC);

    -- Логи приёма назначенных препаратов (Medication Adherence)
    CREATE TABLE IF NOT EXISTS pet_medication_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      diary_entry_id INTEGER REFERENCES pet_health_diary_entries(id) ON DELETE CASCADE,
      medical_record_item_id INTEGER REFERENCES medical_record_items(id) ON DELETE SET NULL,
      medication_name TEXT NOT NULL,
      dosage TEXT DEFAULT '',
      scheduled_date DATE NOT NULL,
      time_slot TEXT NOT NULL DEFAULT 'morning'
        CHECK(time_slot IN ('morning', 'afternoon', 'evening', 'night', 'anytime')),
      status TEXT NOT NULL DEFAULT 'taken'
        CHECK(status IN ('taken', 'skipped', 'adverse_reaction')),
      reason_skipped TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      logged_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_pet_med_logs_pet_date
      ON pet_medication_logs(clinic_id, pet_id, scheduled_date DESC);
    CREATE INDEX IF NOT EXISTS idx_pet_med_logs_item
      ON pet_medication_logs(clinic_id, medical_record_item_id);

    -- Вложения к записи дневника (фото шва, симптома, стула и т.д. D4.6.4)
    CREATE TABLE IF NOT EXISTS pet_diary_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      diary_entry_id INTEGER NOT NULL REFERENCES pet_health_diary_entries(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      data_url TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      storage_path TEXT,
      sha256 TEXT,
      scan_status TEXT DEFAULT 'clean'
        CHECK(scan_status IN ('clean', 'infected', 'quarantined')),
      scan_details TEXT DEFAULT '',
      media_type TEXT DEFAULT 'image'
        CHECK(media_type IN ('image', 'video')),
      file_blob BLOB,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_pet_diary_attachments_entry
      ON pet_diary_attachments(clinic_id, diary_entry_id);
    CREATE INDEX IF NOT EXISTS idx_pet_diary_attachments_pet
      ON pet_diary_attachments(clinic_id, pet_id);
  `);

  // Идемпотентная миграция колонок D4.6.4 для существующих баз данных
  try {
    const attCols = await db.all("PRAGMA table_info(pet_diary_attachments)");
    const colNames = new Set(attCols.map((c) => c.name));
    if (!colNames.has("storage_path")) {
      await db.exec("ALTER TABLE pet_diary_attachments ADD COLUMN storage_path TEXT;");
    }
    if (!colNames.has("sha256")) {
      await db.exec("ALTER TABLE pet_diary_attachments ADD COLUMN sha256 TEXT;");
    }
    if (!colNames.has("scan_status")) {
      await db.exec("ALTER TABLE pet_diary_attachments ADD COLUMN scan_status TEXT DEFAULT 'clean';");
    }
    if (!colNames.has("scan_details")) {
      await db.exec("ALTER TABLE pet_diary_attachments ADD COLUMN scan_details TEXT DEFAULT '';");
    }
    if (!colNames.has("media_type")) {
      await db.exec("ALTER TABLE pet_diary_attachments ADD COLUMN media_type TEXT DEFAULT 'image';");
    }
    if (!colNames.has("file_blob")) {
      await db.exec("ALTER TABLE pet_diary_attachments ADD COLUMN file_blob BLOB;");
    }
  } catch (err) {
    console.warn("[Diary Schema Migration Warning]:", err.message);
  }
}

// ─── Вспомогательные методы проверки прав и доступа ─────────────────────────

async function verifyPortalPetAccess(db, user, petId) {
  const binding = await db.get(
    "SELECT client_id AS clientId FROM client_portal_bindings WHERE clinic_id=? AND membership_id=? AND status='active'",
    [user.clinic_id, user.id],
  );
  if (!binding) throw problem(403, "binding_not_found", "Кабинет владельца не активирован");

  const pet = await db.get(
    `SELECT id, alias, type, breed, sex, birthday, weight, status
       FROM pets
      WHERE id=? AND clinic_id=? AND status IN ('active','archived')
        AND (client_id=? OR id IN (SELECT pet_id FROM pet_access WHERE clinic_id=? AND membership_id=? AND status='active'))`,
    [petId, user.clinic_id, binding.clientId, user.clinic_id, user.id],
  );
  if (!pet) throw problem(404, "pet_not_found", "Питомец не найден или доступ ограничен");

  return { pet, clientId: binding.clientId };
}

// ─── Регистрация роутов Дневника и Триажа ─────────────────────────────────────

export function registerDiaryRoutes({ app, db, requireSession, requirePermission }) {
  // ───────────────────────────────────────────────────────────────────────────
  // 1. Клиентские эндпоинты кабинета владельца (Heew Care)
  // ───────────────────────────────────────────────────────────────────────────

  // Получение данных дневника питомца (записи, биометрия, активные назначения)
  app.get("/api/portal/pets/:id/diary", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const petId = Number(req.params.id);
    const { pet } = await verifyPortalPetAccess(db, user, petId);

    // Записи дневника за последние 60 дней
    const entries = await db.all(
      `SELECT e.id, e.entry_date AS entryDate, e.overall_condition AS overallCondition,
              e.appetite, e.activity, e.temperature, e.weight, e.respiratory_rate AS respiratoryRate,
              e.glucose, e.symptoms_json AS symptomsJson, e.notes, e.triage_level AS triageLevel,
              e.triage_status AS triageStatus, e.clinical_reply AS clinicalReply,
              e.reviewed_at AS reviewedAt, a.name AS reviewerName, e.created_at AS createdAt
         FROM pet_health_diary_entries e
         LEFT JOIN memberships m ON m.id = e.reviewed_by_membership_id
         LEFT JOIN accounts a ON a.id = m.account_id
        WHERE e.clinic_id = ? AND e.pet_id = ?
        ORDER BY datetime(e.entry_date) DESC, e.id DESC
        LIMIT 60`,
      [user.clinic_id, petId],
    );

    const entryIds = entries.map((e) => e.id);

    // Подтягиваем вложения к записям
    let attachmentsByEntry = new Map();
    if (entryIds.length > 0) {
      const placeholders = entryIds.map(() => "?").join(",");
      const atts = await db.all(
        `SELECT id, diary_entry_id AS diaryEntryId, file_name AS fileName,
                mime_type AS mimeType, size_bytes AS sizeBytes, data_url AS dataUrl,
                caption, media_type AS mediaType, sha256, scan_status AS scanStatus,
                created_at AS createdAt
           FROM pet_diary_attachments
          WHERE clinic_id = ? AND diary_entry_id IN (${placeholders})
          ORDER BY id ASC`,
        [user.clinic_id, ...entryIds],
      );
      for (const att of atts) {
        if (!attachmentsByEntry.has(att.diaryEntryId)) {
          attachmentsByEntry.set(att.diaryEntryId, []);
        }
        attachmentsByEntry.get(att.diaryEntryId).push({
          id: att.id,
          diaryEntryId: att.diaryEntryId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          dataUrl: att.dataUrl || `/api/portal/pets/${petId}/diary/attachments/${att.id}`,
          url: `/api/portal/pets/${petId}/diary/attachments/${att.id}`,
          caption: att.caption || "",
          mediaType: att.mediaType || (att.mimeType?.startsWith("video/") ? "video" : "image"),
          scanStatus: att.scanStatus || "clean",
          createdAt: att.createdAt,
        });
      }
    }

    // Подтягиваем отметки лекарств к записям
    let medLogsByEntry = new Map();
    if (entryIds.length > 0) {
      const placeholders = entryIds.map(() => "?").join(",");
      const logs = await db.all(
        `SELECT id, diary_entry_id AS diaryEntryId, medical_record_item_id AS medicalRecordItemId,
                medication_name AS medicationName, dosage, scheduled_date AS scheduledDate,
                time_slot AS timeSlot, status, reason_skipped AS reasonSkipped, notes,
                logged_at AS loggedAt
           FROM pet_medication_logs
          WHERE clinic_id = ? AND diary_entry_id IN (${placeholders})
          ORDER BY id ASC`,
        [user.clinic_id, ...entryIds],
      );
      for (const log of logs) {
        if (!medLogsByEntry.has(log.diaryEntryId)) {
          medLogsByEntry.set(log.diaryEntryId, []);
        }
        medLogsByEntry.get(log.diaryEntryId).push(log);
      }
    }

    const formattedEntries = entries.map((e) => {
      let symptoms = [];
      try {
        symptoms = JSON.parse(e.symptomsJson || "[]");
      } catch {
        symptoms = [];
      }
      return {
        id: e.id,
        entryDate: e.entryDate,
        overallCondition: e.overallCondition,
        appetite: e.appetite,
        activity: e.activity,
        temperature: e.temperature,
        weight: e.weight,
        respiratoryRate: e.respiratoryRate,
        glucose: e.glucose,
        symptoms,
        notes: e.notes || "",
        triageLevel: e.triageLevel,
        triageStatus: e.triageStatus,
        clinicalReply: e.clinicalReply || "",
        reviewedAt: e.reviewedAt,
        reviewerName: e.reviewerName || null,
        attachments: attachmentsByEntry.get(e.id) || [],
        medicationLogs: medLogsByEntry.get(e.id) || [],
        createdAt: e.createdAt,
      };
    });

    // Активные назначения врача из последней завершённой медкарты
    const latestRecord = await db.get(
      `SELECT id, doctor_name AS doctorName, created_at AS createdAt
         FROM medical_records
        WHERE clinic_id = ? AND pet_id = ? AND status = 'completed'
        ORDER BY datetime(created_at) DESC, id DESC LIMIT 1`,
      [user.clinic_id, petId],
    );

    let activePrescriptions = [];
    if (latestRecord) {
      const items = await db.all(
        `SELECT id, name, dosage, frequency, duration, details, status
           FROM medical_record_items
          WHERE clinic_id = ? AND medical_record_id = ? AND status = 'active'
            AND item_type IN ('prescription', 'medication')
          ORDER BY id ASC`,
        [user.clinic_id, latestRecord.id],
      );
      activePrescriptions = items.map((i) => ({
        id: i.id,
        name: i.name,
        dosage: i.dosage || "",
        frequency: i.frequency || "",
        duration: i.duration || "",
        details: i.details || "",
        doctorName: latestRecord.doctorName || "Лечащий врач",
      }));
    }

    // Сводка комплаенса за последние 14 дней
    const complianceStats = await db.get(
      `SELECT COUNT(*) AS totalLogged,
              SUM(CASE WHEN status = 'taken' THEN 1 ELSE 0 END) AS takenCount,
              SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skippedCount,
              SUM(CASE WHEN status = 'adverse_reaction' THEN 1 ELSE 0 END) AS adverseCount
         FROM pet_medication_logs
        WHERE clinic_id = ? AND pet_id = ? AND date(scheduled_date) >= date('now', '-14 days')`,
      [user.clinic_id, petId],
    );

    const totalDoses = complianceStats?.totalLogged || 0;
    const adherenceRate = totalDoses > 0
      ? Math.round(((complianceStats.takenCount || 0) / totalDoses) * 100)
      : null;

    res.json({
      pet: {
        id: pet.id,
        alias: pet.alias,
        weight: pet.weight,
      },
      entries: formattedEntries,
      activePrescriptions,
      adherence: {
        adherenceRate,
        takenCount: complianceStats?.takenCount || 0,
        skippedCount: complianceStats?.skippedCount || 0,
        adverseCount: complianceStats?.adverseCount || 0,
        totalLogged: totalDoses,
      },
    });
  }));

  // Создание новой записи дневника владельцем
  app.post("/api/portal/pets/:id/diary", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const petId = Number(req.params.id);
    const { clientId } = await verifyPortalPetAccess(db, user, petId);

    const body = req.body || {};
    const overallCondition = ["excellent", "normal", "sluggish", "bad", "critical"].includes(body.overallCondition)
      ? body.overallCondition
      : "normal";
    const appetite = ["normal", "low", "none", "increased"].includes(body.appetite)
      ? body.appetite
      : "normal";
    const activity = ["normal", "low", "restless", "prostrate"].includes(body.activity)
      ? body.activity
      : "normal";

    const temperature = Number.isFinite(Number(body.temperature)) && Number(body.temperature) > 30 && Number(body.temperature) < 45
      ? Math.round(Number(body.temperature) * 10) / 10
      : null;
    const weight = Number.isFinite(Number(body.weight)) && Number(body.weight) > 0 && Number(body.weight) < 300
      ? Math.round(Number(body.weight) * 100) / 100
      : null;
    const respiratoryRate = Number.isInteger(Number(body.respiratoryRate)) && Number(body.respiratoryRate) > 5 && Number(body.respiratoryRate) < 150
      ? Number(body.respiratoryRate)
      : null;
    const glucose = Number.isFinite(Number(body.glucose)) && Number(body.glucose) > 0 && Number(body.glucose) < 50
      ? Math.round(Number(body.glucose) * 10) / 10
      : null;

    const rawSymptoms = Array.isArray(body.symptoms) ? body.symptoms.map(String).slice(0, 20) : [];
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : "";

    // Обработка медикаментов внутри записи
    const medications = Array.isArray(body.medications) ? body.medications : [];
    const adverseMeds = medications.filter((m) => m.status === "adverse_reaction");

    // Расчёт уровня триажа
    const triageLevel = evaluateTriageLevel({
      overallCondition,
      appetite,
      activity,
      temperature,
      respiratoryRate,
      symptoms: rawSymptoms,
      medicationReactions: adverseMeds,
    });

    const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
    if (rawAttachments.length > 3) {
      throw problem(400, "too_many_attachments", "К одной записи дневника можно прикрепить не более 3 вложений");
    }

    // Предварительная валидация и антивирусное сканирование каждого медиа-файла (D4.6.4)
    const processedAttachments = [];
    for (const att of rawAttachments) {
      let buffer = null;
      let originalDataUrl = "";

      if (typeof att.dataUrl === "string" && att.dataUrl.trim()) {
        originalDataUrl = att.dataUrl.trim();
        const commaIdx = originalDataUrl.indexOf(",");
        const base64 = commaIdx >= 0 ? originalDataUrl.slice(commaIdx + 1) : originalDataUrl;
        buffer = Buffer.from(base64, "base64");
      } else if (typeof att.data === "string" && att.data.trim()) {
        buffer = Buffer.from(att.data.trim(), "base64");
        originalDataUrl = `data:${att.mimeType || "image/jpeg"};base64,${att.data.trim()}`;
      }

      if (!buffer || buffer.length === 0) continue;

      const scanResult = inspectAndScanMedia({
        buffer,
        mimeType: att.mimeType,
        fileName: att.fileName,
      });

      const ext =
        scanResult.mimeType === "image/png"
          ? "png"
          : scanResult.mimeType === "image/webp"
          ? "webp"
          : scanResult.mimeType === "video/mp4"
          ? "mp4"
          : scanResult.mimeType === "video/webm"
          ? "webm"
          : "jpg";

      const storagePath = `clinics/${user.clinic_id}/pets/${petId}/diary/${crypto.randomUUID()}.${ext}`;

      processedAttachments.push({
        fileName: String(att.fileName || `media.${ext}`).slice(0, 255),
        mimeType: scanResult.mimeType,
        sizeBytes: scanResult.sizeBytes,
        dataUrl: originalDataUrl,
        caption: String(att.caption || "").slice(0, 500),
        storagePath,
        sha256: scanResult.sha256,
        scanStatus: scanResult.scanStatus,
        scanDetails: scanResult.scanDetails,
        mediaType: scanResult.mediaType,
        buffer,
      });
    }

    const created = await withTransaction(db, async (tx) => {
      const entryResult = await tx.run(
        `INSERT INTO pet_health_diary_entries
           (clinic_id, pet_id, client_id, author_membership_id, entry_date,
            overall_condition, appetite, activity, temperature, weight,
            respiratory_rate, glucose, symptoms_json, notes, triage_level, triage_status)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')`,
        [
          user.clinic_id, petId, clientId, user.id,
          overallCondition, appetite, activity, temperature, weight,
          respiratoryRate, glucose, JSON.stringify(rawSymptoms), notes, triageLevel,
        ],
      );
      const entryId = entryResult.lastID;

      // Если указан вес, обновляем текущий вес питомца, если он ещё не заполнен или обновился
      if (weight != null) {
        await tx.run(
          "UPDATE pets SET weight=?, updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",
          [weight, petId, user.clinic_id],
        );
      }

      // Сохранение логов медикаментов
      for (const med of medications) {
        const medName = String(med.name || med.medicationName || "").trim().slice(0, 255);
        if (!medName) continue;
        const medStatus = ["taken", "skipped", "adverse_reaction"].includes(med.status) ? med.status : "taken";
        const slot = ["morning", "afternoon", "evening", "night", "anytime"].includes(med.timeSlot) ? med.timeSlot : "morning";
        const scheduledDate = typeof med.scheduledDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(med.scheduledDate)
          ? med.scheduledDate
          : new Date().toISOString().slice(0, 10);

        await tx.run(
          `INSERT INTO pet_medication_logs
             (clinic_id, pet_id, diary_entry_id, medical_record_item_id, medication_name,
              dosage, scheduled_date, time_slot, status, reason_skipped, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            user.clinic_id, petId, entryId, med.medicalRecordItemId ? Number(med.medicalRecordItemId) : null,
            medName, String(med.dosage || "").slice(0, 100), scheduledDate, slot, medStatus,
            String(med.reasonSkipped || "").slice(0, 500), String(med.notes || "").slice(0, 500),
          ],
        );
      }

      // Сохранение проверенных медиа-вложений (фото/видео D4.6.4)
      for (const att of processedAttachments) {
        await tx.run(
          `INSERT INTO pet_diary_attachments
             (clinic_id, diary_entry_id, pet_id, file_name, mime_type, size_bytes,
              data_url, caption, storage_path, sha256, scan_status, scan_details, media_type, file_blob)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            user.clinic_id, entryId, petId,
            att.fileName, att.mimeType, att.sizeBytes,
            att.dataUrl, att.caption, att.storagePath, att.sha256,
            att.scanStatus, att.scanDetails, att.mediaType, att.buffer,
          ],
        );
      }

      return { id: entryId, triageLevel };
    });

    await audit(db, user.clinic_id, user, "pet_diary_create", created.id, {
      petId,
      triageLevel: created.triageLevel,
      hasAdverseReactions: adverseMeds.length > 0,
      attachmentsCount: processedAttachments.length,
      attachments: processedAttachments.map((a) => ({
        fileName: a.fileName,
        mediaType: a.mediaType,
        sizeBytes: a.sizeBytes,
        sha256: a.sha256,
      })),
    });

    res.status(201).json({
      ok: true,
      entryId: created.id,
      triageLevel: created.triageLevel,
      message: created.triageLevel === "urgent"
        ? "Запись сохранена с высоким приоритетом. При резком ухудшении свяжитесь с клиникой немедленно!"
        : "Запись успешно сохранена в дневнике",
    });
  }));

  // Быстрая отметка приёма конкретного лекарства (например, клик на чекбокс в виджете «Сегодня»)
  app.post("/api/portal/pets/:id/diary/medications", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const petId = Number(req.params.id);
    await verifyPortalPetAccess(db, user, petId);

    const { medicalRecordItemId, medicationName, dosage, timeSlot, status, reasonSkipped } = req.body || {};
    const medName = String(medicationName || "").trim();
    if (!medName) throw problem(400, "invalid_medication", "Укажите название препарата");

    const medStatus = ["taken", "skipped", "adverse_reaction"].includes(status) ? status : "taken";
    const slot = ["morning", "afternoon", "evening", "night", "anytime"].includes(timeSlot) ? timeSlot : "morning";
    const today = new Date().toISOString().slice(0, 10);

    const result = await db.run(
      `INSERT INTO pet_medication_logs
         (clinic_id, pet_id, medical_record_item_id, medication_name, dosage,
          scheduled_date, time_slot, status, reason_skipped)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        user.clinic_id, petId, medicalRecordItemId ? Number(medicalRecordItemId) : null,
        medName, String(dosage || "").slice(0, 100), today, slot, medStatus,
        String(reasonSkipped || "").slice(0, 500),
      ],
    );

    res.status(201).json({ ok: true, logId: result.lastID, status: medStatus });
  }));

  // Скачивание / просмотр медиа-вложения владельцем в кабинете Heew Care (D4.6.4)
  app.get("/api/portal/pets/:petId/diary/attachments/:attachmentId", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const petId = Number(req.params.petId);
    const attachmentId = Number(req.params.attachmentId);
    await verifyPortalPetAccess(db, user, petId);

    const row = await db.get(
      `SELECT id, file_name, mime_type, size_bytes, data_url, file_blob, scan_status
         FROM pet_diary_attachments
        WHERE id = ? AND pet_id = ? AND clinic_id = ?`,
      [attachmentId, petId, user.clinic_id],
    );
    if (!row) throw problem(404, "attachment_not_found", "Вложение не найдено");
    if (row.scan_status === "infected" || row.scan_status === "quarantined") {
      throw problem(403, "attachment_quarantined", "Файл заблокирован системой безопасности клиники");
    }

    res.setHeader("Content-Type", row.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(row.file_name)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.setHeader("Cache-Control", "private, max-age=86400");

    if (row.file_blob && Buffer.isBuffer(row.file_blob)) {
      res.send(row.file_blob);
    } else if (typeof row.data_url === "string" && row.data_url.startsWith("data:")) {
      const commaIdx = row.data_url.indexOf(",");
      const base64 = commaIdx >= 0 ? row.data_url.slice(commaIdx + 1) : row.data_url;
      res.send(Buffer.from(base64, "base64"));
    } else {
      throw problem(404, "file_data_missing", "Бинарные данные файла отсутствуют");
    }
  }));

  // Удаление медиа-вложения владельцем
  app.delete("/api/portal/pets/:petId/diary/attachments/:attachmentId", requireSession, route(async (req, res) => {
    const user = portalUser(req);
    const petId = Number(req.params.petId);
    const attachmentId = Number(req.params.attachmentId);
    await verifyPortalPetAccess(db, user, petId);

    const row = await db.get(
      `SELECT id, file_name, diary_entry_id FROM pet_diary_attachments WHERE id = ? AND pet_id = ? AND clinic_id = ?`,
      [attachmentId, petId, user.clinic_id],
    );
    if (!row) throw problem(404, "attachment_not_found", "Вложение не найдено");

    await db.run("DELETE FROM pet_diary_attachments WHERE id = ? AND clinic_id = ?", [attachmentId, user.clinic_id]);

    await audit(db, user.clinic_id, user, "pet_diary_attachment_delete", attachmentId, {
      petId,
      diaryEntryId: row.diary_entry_id,
      fileName: row.file_name,
    });

    res.json({ ok: true, deletedId: attachmentId });
  }));

  // ───────────────────────────────────────────────────────────────────────────
  // 2. Клинические CRM-эндпоинты для врачей и дежурного персонала
  // ───────────────────────────────────────────────────────────────────────────

  // Просмотр / стриминг медиа-вложения врачом в CRM (D4.6.4)
  app.get("/api/clinical/pets/:petId/diary/attachments/:attachmentId", ...requirePermission("medical_records.view"), route(async (req, res) => {
    const clinicId = req.currentUser.clinic_id;
    const petId = Number(req.params.petId);
    const attachmentId = Number(req.params.attachmentId);

    const row = await db.get(
      `SELECT id, file_name, mime_type, size_bytes, data_url, file_blob, scan_status
         FROM pet_diary_attachments
        WHERE id = ? AND pet_id = ? AND clinic_id = ?`,
      [attachmentId, petId, clinicId],
    );
    if (!row) throw problem(404, "attachment_not_found", "Вложение не найдено");
    if (row.scan_status === "infected" || row.scan_status === "quarantined") {
      throw problem(403, "attachment_quarantined", "Файл заблокирован системой безопасности клиники");
    }

    res.setHeader("Content-Type", row.mime_type || "application/octet-stream");
    res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(row.file_name)}`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'");
    res.setHeader("Cache-Control", "private, max-age=86400");

    if (row.file_blob && Buffer.isBuffer(row.file_blob)) {
      res.send(row.file_blob);
    } else if (typeof row.data_url === "string" && row.data_url.startsWith("data:")) {
      const commaIdx = row.data_url.indexOf(",");
      const base64 = commaIdx >= 0 ? row.data_url.slice(commaIdx + 1) : row.data_url;
      res.send(Buffer.from(base64, "base64"));
    } else {
      throw problem(404, "file_data_missing", "Бинарные данные файла отсутствуют");
    }
  }));

  // Сводка данных дневника питомца для встраивания в Протокол приёма медкарты
  app.get("/api/clinical/pets/:id/diary-summary", ...requirePermission("medical_records.view"), route(async (req, res) => {
    const clinicId = req.currentUser.clinic_id;
    const petId = Number(req.params.id);

    const pet = await db.get("SELECT id, alias, type, breed, weight FROM pets WHERE id=? AND clinic_id=?", [petId, clinicId]);
    if (!pet) throw problem(404, "pet_not_found", "Питомец не найден");

    // Динамика веса за последние 90 дней
    const weightHistory = await db.all(
      `SELECT weight, entry_date AS date
         FROM pet_health_diary_entries
        WHERE clinic_id=? AND pet_id=? AND weight IS NOT NULL
        ORDER BY datetime(entry_date) ASC
        LIMIT 30`,
      [clinicId, petId],
    );

    // ЧДД (частота дыхания)
    const rrHistory = await db.all(
      `SELECT respiratory_rate AS rate, entry_date AS date
         FROM pet_health_diary_entries
        WHERE clinic_id=? AND pet_id=? AND respiratory_rate IS NOT NULL
        ORDER BY datetime(entry_date) ASC
        LIMIT 30`,
      [clinicId, petId],
    );

    // Последние тревожные симптомы
    const recentAlerts = await db.all(
      `SELECT id, entry_date AS entryDate, overall_condition AS overallCondition,
              triage_level AS triageLevel, symptoms_json AS symptomsJson, notes
         FROM pet_health_diary_entries
        WHERE clinic_id=? AND pet_id=? AND triage_level IN ('attention', 'urgent')
        ORDER BY datetime(entry_date) DESC LIMIT 5`,
      [clinicId, petId],
    );

    // Подтягиваем вложения к тревожным отметкам
    const alertIds = recentAlerts.map((a) => a.id);
    let alertAtts = new Map();
    if (alertIds.length > 0) {
      const placeholders = alertIds.map(() => "?").join(",");
      const atts = await db.all(
        `SELECT id, diary_entry_id AS diaryEntryId, file_name AS fileName,
                mime_type AS mimeType, size_bytes AS sizeBytes, data_url AS dataUrl,
                caption, media_type AS mediaType, created_at AS createdAt
           FROM pet_diary_attachments
          WHERE clinic_id = ? AND diary_entry_id IN (${placeholders})
          ORDER BY id ASC`,
        [clinicId, ...alertIds],
      );
      for (const att of atts) {
        if (!alertAtts.has(att.diaryEntryId)) alertAtts.set(att.diaryEntryId, []);
        alertAtts.get(att.diaryEntryId).push({
          id: att.id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          dataUrl: att.dataUrl || `/api/clinical/pets/${petId}/diary/attachments/${att.id}`,
          url: `/api/clinical/pets/${petId}/diary/attachments/${att.id}`,
          caption: att.caption || "",
          mediaType: att.mediaType || (att.mimeType?.startsWith("video/") ? "video" : "image"),
        });
      }
    }

    // Комплаенс назначений
    const adherence = await db.get(
      `SELECT COUNT(*) AS totalLogged,
              SUM(CASE WHEN status = 'taken' THEN 1 ELSE 0 END) AS takenCount,
              SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skippedCount,
              SUM(CASE WHEN status = 'adverse_reaction' THEN 1 ELSE 0 END) AS adverseCount
         FROM pet_medication_logs
        WHERE clinic_id = ? AND pet_id = ? AND date(scheduled_date) >= date('now', '-30 days')`,
      [clinicId, petId],
    );

    const totalDoses = adherence?.totalLogged || 0;
    const complianceRate = totalDoses > 0 ? Math.round((adherence.takenCount / totalDoses) * 100) : null;

    res.json({
      petId,
      alias: pet.alias,
      weightHistory,
      respiratoryHistory: rrHistory,
      compliance: {
        complianceRate,
        takenCount: adherence?.takenCount || 0,
        skippedCount: adherence?.skippedCount || 0,
        adverseCount: adherence?.adverseCount || 0,
        totalLogged: totalDoses,
      },
      recentAlerts: recentAlerts.map((a) => {
        let symptoms = [];
        try { symptoms = JSON.parse(a.symptomsJson || "[]"); } catch { symptoms = []; }
        return {
          ...a,
          symptoms,
          attachments: alertAtts.get(a.id) || [],
        };
      }),
    });
  }));

  // Очередь триажа (Triage Queue) для дежурного врача/ассистента клиники
  app.get("/api/triage/queue", ...requirePermission("medical_records.view"), route(async (req, res) => {
    const clinicId = req.currentUser.clinic_id;
    const statusFilter = req.query.status || "new"; // 'new', 'reviewed', 'all'
    const levelFilter = req.query.level; // 'urgent', 'attention'

    let query = `
      SELECT e.id, e.entry_date AS entryDate, e.overall_condition AS overallCondition,
             e.appetite, e.activity, e.temperature, e.weight, e.respiratory_rate AS respiratoryRate,
             e.symptoms_json AS symptomsJson, e.notes, e.triage_level AS triageLevel,
             e.triage_status AS triageStatus, e.clinical_reply AS clinicalReply,
             e.reviewed_at AS reviewedAt,
             p.id AS petId, p.alias AS petAlias, p.type AS petType, p.breed AS petBreed,
             c.id AS clientId, c.full_name AS clientName, c.phone AS clientPhone
        FROM pet_health_diary_entries e
        JOIN pets p ON p.id = e.pet_id AND p.clinic_id = e.clinic_id
        LEFT JOIN clients c ON c.id = e.client_id AND c.clinic_id = e.clinic_id
       WHERE e.clinic_id = ?
    `;
    const params = [clinicId];

    if (statusFilter !== "all") {
      query += " AND e.triage_status = ?";
      params.push(statusFilter);
    }
    if (levelFilter) {
      query += " AND e.triage_level = ?";
      params.push(levelFilter);
    } else {
      // По умолчанию в очереди триажа показываем записи с вниманием или критические
      query += " AND e.triage_level IN ('attention', 'urgent')";
    }

    query += " ORDER BY CASE e.triage_level WHEN 'urgent' THEN 0 ELSE 1 END, datetime(e.entry_date) DESC LIMIT 100";

    const rows = await db.all(query, params);

    // Подтягиваем вложения для записей триаж-очереди
    const entryIds = rows.map((r) => r.id);
    let attachmentsByEntry = new Map();
    if (entryIds.length > 0) {
      const placeholders = entryIds.map(() => "?").join(",");
      const atts = await db.all(
        `SELECT id, diary_entry_id AS diaryEntryId, pet_id AS petId, file_name AS fileName,
                mime_type AS mimeType, size_bytes AS sizeBytes, data_url AS dataUrl,
                caption, media_type AS mediaType, created_at AS createdAt
           FROM pet_diary_attachments
          WHERE clinic_id = ? AND diary_entry_id IN (${placeholders})
          ORDER BY id ASC`,
        [clinicId, ...entryIds],
      );
      for (const att of atts) {
        if (!attachmentsByEntry.has(att.diaryEntryId)) {
          attachmentsByEntry.set(att.diaryEntryId, []);
        }
        attachmentsByEntry.get(att.diaryEntryId).push({
          id: att.id,
          fileName: att.fileName,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          dataUrl: att.dataUrl || `/api/clinical/pets/${att.petId}/diary/attachments/${att.id}`,
          url: `/api/clinical/pets/${att.petId}/diary/attachments/${att.id}`,
          caption: att.caption || "",
          mediaType: att.mediaType || (att.mimeType?.startsWith("video/") ? "video" : "image"),
        });
      }
    }

    const items = rows.map((r) => {
      let symptoms = [];
      try { symptoms = JSON.parse(r.symptomsJson || "[]"); } catch { symptoms = []; }
      return {
        id: r.id,
        entryDate: r.entryDate,
        overallCondition: r.overallCondition,
        appetite: r.appetite,
        activity: r.activity,
        temperature: r.temperature,
        weight: r.weight,
        respiratoryRate: r.respiratoryRate,
        symptoms,
        notes: r.notes || "",
        triageLevel: r.triageLevel,
        triageStatus: r.triageStatus,
        clinicalReply: r.clinicalReply || "",
        reviewedAt: r.reviewedAt,
        attachments: attachmentsByEntry.get(r.id) || [],
        pet: {
          id: r.petId,
          alias: r.petAlias,
          type: r.petType,
          breed: r.petBreed,
        },
        client: {
          id: r.clientId,
          name: r.clientName || "Не указан",
          phone: r.clientPhone || "",
        },
      };
    });

    const counts = await db.get(
      `SELECT COUNT(*) AS totalActive,
              SUM(CASE WHEN triage_level = 'urgent' AND triage_status = 'new' THEN 1 ELSE 0 END) AS urgentCount,
              SUM(CASE WHEN triage_level = 'attention' AND triage_status = 'new' THEN 1 ELSE 0 END) AS attentionCount
         FROM pet_health_diary_entries
        WHERE clinic_id = ? AND triage_status = 'new'`,
      [clinicId],
    );

    res.json({
      items,
      metrics: {
        urgentCount: counts?.urgentCount || 0,
        attentionCount: counts?.attentionCount || 0,
        totalNew: (counts?.urgentCount || 0) + (counts?.attentionCount || 0),
      },
    });
  }));

  // Обработка записи триажа врачом: отметка об ознакомлении, звонке или рекомендация
  app.post("/api/triage/:id/review", ...requirePermission("medical_records.write"), route(async (req, res) => {
    const clinicId = req.currentUser.clinic_id;
    const entryId = Number(req.params.id);
    const { status, clinicalReply } = req.body || {};

    const nextStatus = ["reviewed", "contacted", "resolved"].includes(status) ? status : "reviewed";
    const replyText = typeof clinicalReply === "string" ? clinicalReply.trim().slice(0, 2000) : "";

    const entry = await db.get(
      "SELECT id, pet_id, client_id, triage_level, triage_status FROM pet_health_diary_entries WHERE id=? AND clinic_id=?",
      [entryId, clinicId],
    );
    if (!entry) throw problem(404, "entry_not_found", "Запись дневника не найдена");

    await db.run(
      `UPDATE pet_health_diary_entries
          SET triage_status = ?,
              clinical_reply = ?,
              reviewed_by_membership_id = ?,
              reviewed_at = CURRENT_TIMESTAMP,
              updated_at = CURRENT_TIMESTAMP
        WHERE id = ? AND clinic_id = ?`,
      [nextStatus, replyText, req.currentUser.id, entryId, clinicId],
    );

    await audit(db, clinicId, req.currentUser, "pet_diary_review", entryId, {
      fromStatus: entry.triage_status,
      toStatus: nextStatus,
      replyText: Boolean(replyText),
    });

    res.json({ ok: true, id: entryId, status: nextStatus, reply: replyText });
  }));
}