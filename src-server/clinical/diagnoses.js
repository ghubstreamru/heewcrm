import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { smartValueMatches } from "../search.js";

const DIAGNOSIS_STATUSES = new Set(["preliminary", "confirmed"]);
const SPECIES = new Set(["all", "cat", "dog", "other"]);

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function route(handler) {
  return async (req, res, next) => {
    try { await handler(req, res); } catch (error) { next(error); }
  };
}

function actor(req) {
  return {
    clinicId: req.currentUser.clinic_id,
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
  };
}

function text(value, label, limit, required = true) {
  const normalized = String(value || "").trim();
  if (required && !normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  return normalized.slice(0, limit);
}

function code(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(normalized))
    throw problem(400, "invalid_diagnosis_code", "Код: 2–64 латинских символа, цифры или подчёркивание; первый символ — буква");
  return normalized;
}

function jsonArray(value) {
  try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
}

function stringArray(value, label, { species = false } = {}) {
  const source = Array.isArray(value) ? value : [];
  const normalized = [...new Set(source.map((item) => String(item || "").trim()).filter(Boolean))];
  if (species) {
    const values = normalized.length ? normalized : ["all"];
    if (values.some((item) => !SPECIES.has(item)) || (values.includes("all") && values.length > 1))
      throw problem(400, "invalid_species_scope", `${label}: выберите all либо cat/dog/other`);
    return values;
  }
  if (normalized.length > 50 || normalized.some((item) => item.length > 120))
    throw problem(400, "invalid_synonyms", `${label}: не более 50 значений по 120 символов`);
  return normalized;
}

function diagnosisDto(row) {
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    synonyms: jsonArray(row.synonyms_json),
    speciesScope: jsonArray(row.species_scope_json),
    status: row.status,
    favorite: Boolean(row.favorite),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deactivatedAt: row.deactivated_at || null,
  };
}

async function audit(db, req, action, entityType, entityId, payload = {}) {
  const current = actor(req);
  await db.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [current.clinicId, current.accountId, current.membershipId, action, entityType, entityId, JSON.stringify(payload)],
  );
}

async function catalogItem(db, clinicId, id) {
  return db.get("SELECT * FROM diagnosis_catalog WHERE clinic_id=? AND id=?", [clinicId, id]);
}

export async function initializeDiagnoses(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS diagnosis_catalog (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL,
      label TEXT NOT NULL,
      synonyms_json TEXT NOT NULL DEFAULT '[]',
      species_scope_json TEXT NOT NULL DEFAULT '["all"]',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      updated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deactivated_at DATETIME,
      UNIQUE(clinic_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_diagnosis_catalog_lookup
      ON diagnosis_catalog(clinic_id,status,label,code);

    CREATE TABLE IF NOT EXISTS diagnosis_favorites (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      diagnosis_id TEXT NOT NULL REFERENCES diagnosis_catalog(id) ON DELETE CASCADE,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(clinic_id,account_id,diagnosis_id)
    );
    CREATE INDEX IF NOT EXISTS idx_diagnosis_favorites_account
      ON diagnosis_favorites(clinic_id,account_id,created_at DESC);

    CREATE TABLE IF NOT EXISTS medical_record_diagnoses (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE RESTRICT,
      episode_id TEXT REFERENCES clinical_episodes(id) ON DELETE RESTRICT,
      diagnosis_id TEXT NOT NULL REFERENCES diagnosis_catalog(id) ON DELETE RESTRICT,
      diagnosis_code_snapshot TEXT NOT NULL,
      diagnosis_label_snapshot TEXT NOT NULL,
      diagnosis_status TEXT NOT NULL CHECK(diagnosis_status IN ('preliminary','confirmed')),
      clinical_note TEXT NOT NULL DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      confirmed_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      confirmed_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,medical_record_id,diagnosis_id)
    );
    CREATE INDEX IF NOT EXISTS idx_record_diagnoses_record
      ON medical_record_diagnoses(clinic_id,medical_record_id,created_at);
    CREATE INDEX IF NOT EXISTS idx_record_diagnoses_episode
      ON medical_record_diagnoses(clinic_id,episode_id,created_at);

    CREATE TABLE IF NOT EXISTS medical_record_diagnosis_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      medical_record_diagnosis_id TEXT NOT NULL REFERENCES medical_record_diagnoses(id) ON DELETE RESTRICT,
      from_status TEXT NOT NULL DEFAULT '',
      to_status TEXT NOT NULL CHECK(to_status IN ('preliminary','confirmed')),
      actor_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_record_diagnosis_history
      ON medical_record_diagnosis_history(clinic_id,medical_record_diagnosis_id,created_at);
  `);
}

export function registerDiagnosisRoutes({ app, db, requirePermission }) {
  app.get("/api/diagnoses", ...requirePermission("diagnoses.view"), route(async (req, res) => {
    const current = actor(req);
    const includeDeactivated = String(req.query.includeDeactivated || "") === "true";
    if (includeDeactivated && !req.currentUser.permissions.includes("diagnoses.manage"))
      throw problem(403, "permission_denied", "Нет права просматривать деактивированный каталог");
    const query = String(req.query.query || "").trim().toLocaleLowerCase("ru-RU");
    const species = String(req.query.species || "").trim();
    if (species && !SPECIES.has(species)) throw problem(400, "invalid_species", "Некорректный вид животного");
    const rows = await db.all(
      `SELECT d.*,CASE WHEN f.diagnosis_id IS NULL THEN 0 ELSE 1 END favorite
       FROM diagnosis_catalog d
       LEFT JOIN diagnosis_favorites f ON f.clinic_id=d.clinic_id AND f.diagnosis_id=d.id AND f.account_id=?
       WHERE d.clinic_id=? ${includeDeactivated ? "" : "AND d.status='active'"}
       ORDER BY favorite DESC,d.label COLLATE NOCASE,d.code LIMIT 500`,
      [current.accountId, current.clinicId],
    );
    const items = rows.map(diagnosisDto).filter((item) => {
      const matchesQuery = !query || [item.code, item.label, ...item.synonyms]
        .some((value) => smartValueMatches(value, query));
      const matchesSpecies = !species || species === "all" || item.speciesScope.includes("all") || item.speciesScope.includes(species);
      return matchesQuery && matchesSpecies;
    }).slice(0, 100);
    res.json({ items, total: items.length, capabilities: { canUse: req.currentUser.permissions.includes("diagnoses.use"), canManage: req.currentUser.permissions.includes("diagnoses.manage") } });
  }));

  app.post("/api/diagnoses", ...requirePermission("diagnoses.manage"), route(async (req, res) => {
    const current = actor(req);
    const normalizedCode = code(req.body.code);
    const label = text(req.body.label, "Название", 300);
    const synonyms = stringArray(req.body.synonyms, "Синонимы");
    const speciesScope = stringArray(req.body.speciesScope, "Виды", { species: true });
    if (await db.get("SELECT id FROM diagnosis_catalog WHERE clinic_id=? AND code=?", [current.clinicId, normalizedCode]))
      throw problem(409, "diagnosis_code_exists", "Диагноз с таким кодом уже существует");
    const id = crypto.randomUUID();
    await db.run(
      `INSERT INTO diagnosis_catalog
       (id,clinic_id,code,label,synonyms_json,species_scope_json,created_by_account_id,updated_by_account_id)
       VALUES (?,?,?,?,?,?,?,?)`,
      [id, current.clinicId, normalizedCode, label, JSON.stringify(synonyms), JSON.stringify(speciesScope), current.accountId, current.accountId],
    );
    await audit(db, req, "create", "diagnosis_catalog", id, { code: normalizedCode, label, speciesScope });
    res.status(201).json({ diagnosis: diagnosisDto(await catalogItem(db, current.clinicId, id)) });
  }));

  app.put("/api/diagnoses/:id", ...requirePermission("diagnoses.manage"), route(async (req, res) => {
    const current = actor(req);
    const existing = await catalogItem(db, current.clinicId, req.params.id);
    if (!existing) throw problem(404, "diagnosis_not_found", "Диагноз не найден");
    if (req.body.code !== undefined && code(req.body.code) !== existing.code)
      throw problem(409, "diagnosis_code_immutable", "Внутренний код диагноза нельзя изменить после создания");
    const label = text(req.body.label === undefined ? existing.label : req.body.label, "Название", 300);
    const synonyms = req.body.synonyms === undefined ? jsonArray(existing.synonyms_json) : stringArray(req.body.synonyms, "Синонимы");
    const speciesScope = req.body.speciesScope === undefined ? jsonArray(existing.species_scope_json) : stringArray(req.body.speciesScope, "Виды", { species: true });
    await db.run("UPDATE diagnosis_catalog SET label=?,synonyms_json=?,species_scope_json=?,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [label, JSON.stringify(synonyms), JSON.stringify(speciesScope), current.accountId, current.clinicId, existing.id]);
    await audit(db, req, "update", "diagnosis_catalog", existing.id, { code: existing.code, label, speciesScope });
    res.json({ diagnosis: diagnosisDto(await catalogItem(db, current.clinicId, existing.id)) });
  }));

  app.post("/api/diagnoses/:id/deactivate", ...requirePermission("diagnoses.manage"), route(async (req, res) => {
    const current = actor(req);
    const existing = await catalogItem(db, current.clinicId, req.params.id);
    if (!existing) throw problem(404, "diagnosis_not_found", "Диагноз не найден");
    if (existing.status === "deactivated") return res.json({ diagnosis: diagnosisDto(existing), replayed: true });
    await db.run("UPDATE diagnosis_catalog SET status='deactivated',deactivated_at=CURRENT_TIMESTAMP,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [current.accountId, current.clinicId, existing.id]);
    await audit(db, req, "deactivate", "diagnosis_catalog", existing.id, { code: existing.code, historicalRecordsPreserved: true });
    res.json({ diagnosis: diagnosisDto(await catalogItem(db, current.clinicId, existing.id)) });
  }));

  app.post("/api/diagnoses/:id/restore", ...requirePermission("diagnoses.manage"), route(async (req, res) => {
    const current = actor(req);
    const existing = await catalogItem(db, current.clinicId, req.params.id);
    if (!existing) throw problem(404, "diagnosis_not_found", "Диагноз не найден");
    if (existing.status === "active") return res.json({ diagnosis: diagnosisDto(existing), replayed: true });
    await db.run("UPDATE diagnosis_catalog SET status='active',deactivated_at=NULL,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [current.accountId, current.clinicId, existing.id]);
    await audit(db, req, "restore", "diagnosis_catalog", existing.id, { code: existing.code });
    res.json({ diagnosis: diagnosisDto(await catalogItem(db, current.clinicId, existing.id)) });
  }));

  app.post("/api/diagnoses/:id/favorite", ...requirePermission("diagnoses.use"), route(async (req, res) => {
    const current = actor(req);
    const item = await catalogItem(db, current.clinicId, req.params.id);
    if (!item || item.status !== "active") throw problem(404, "diagnosis_not_found", "Активный диагноз не найден");
    await db.run("INSERT OR IGNORE INTO diagnosis_favorites (clinic_id,account_id,diagnosis_id) VALUES (?,?,?)", [current.clinicId, current.accountId, item.id]);
    res.json({ favorite: true });
  }));

  app.delete("/api/diagnoses/:id/favorite", ...requirePermission("diagnoses.use"), route(async (req, res) => {
    const current = actor(req);
    await db.run("DELETE FROM diagnosis_favorites WHERE clinic_id=? AND account_id=? AND diagnosis_id=?", [current.clinicId, current.accountId, req.params.id]);
    res.json({ favorite: false });
  }));

  app.post(
    "/api/medical-records/:id/diagnoses",
    ...requirePermission("diagnoses.use"),
    ...requirePermission("medical_records.write"),
    route(async (req, res) => {
      const current = actor(req);
      const record = await db.get(
        `SELECT m.id,m.status,m.episode_id,p.type pet_type
         FROM medical_records m JOIN pets p ON p.id=m.pet_id AND p.clinic_id=m.clinic_id
         WHERE m.clinic_id=? AND m.id=?`,
        [current.clinicId, Number(req.params.id)],
      );
      if (!record) throw problem(404, "medical_record_not_found", "Медицинская запись не найдена");
      if (record.status !== "draft") throw problem(409, "medical_record_locked", "Структурированный диагноз можно менять только в черновике медкарты");
      const item = await catalogItem(db, current.clinicId, req.body.diagnosisId);
      if (!item || item.status !== "active") throw problem(404, "diagnosis_not_found", "Активный диагноз не найден");
      const scope = jsonArray(item.species_scope_json);
      if (!scope.includes("all") && !scope.includes(record.pet_type || "other"))
        throw problem(409, "diagnosis_species_mismatch", "Диагноз не применяется к виду этого питомца");
      const diagnosisStatus = String(req.body.status || "preliminary");
      if (!DIAGNOSIS_STATUSES.has(diagnosisStatus)) throw problem(400, "invalid_diagnosis_status", "Выберите предварительный или подтверждённый диагноз");
      const clinicalNote = text(req.body.clinicalNote, "Клиническое примечание", 2000, false);
      if (await db.get("SELECT id FROM medical_record_diagnoses WHERE clinic_id=? AND medical_record_id=? AND diagnosis_id=?", [current.clinicId, record.id, item.id]))
        throw problem(409, "record_diagnosis_exists", "Этот диагноз уже добавлен в медкарту");
      const id = crypto.randomUUID();
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO medical_record_diagnoses
           (id,clinic_id,medical_record_id,episode_id,diagnosis_id,diagnosis_code_snapshot,diagnosis_label_snapshot,diagnosis_status,clinical_note,created_by_account_id,confirmed_by_account_id,confirmed_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
          [id, current.clinicId, record.id, record.episode_id || null, item.id, item.code, item.label, diagnosisStatus, clinicalNote, current.accountId, diagnosisStatus === "confirmed" ? current.accountId : null, diagnosisStatus === "confirmed" ? new Date().toISOString() : null],
        );
        await tx.run("INSERT INTO medical_record_diagnosis_history (clinic_id,medical_record_diagnosis_id,from_status,to_status,actor_account_id) VALUES (?,?,?, ?,?)", [current.clinicId, id, "", diagnosisStatus, current.accountId]);
      });
      await audit(db, req, "diagnosis_add", "medical_record_diagnosis", id, { medicalRecordId: record.id, episodeId: record.episode_id || null, diagnosisId: item.id, code: item.code, status: diagnosisStatus });
      res.status(201).json({ id, status: diagnosisStatus, code: item.code, label: item.label });
    }),
  );

  app.post(
    "/api/medical-record-diagnoses/:id/confirm",
    ...requirePermission("diagnoses.use"),
    ...requirePermission("medical_records.write"),
    route(async (req, res) => {
      const current = actor(req);
      const diagnosis = await db.get(
        `SELECT d.*,m.status medical_record_status FROM medical_record_diagnoses d
         JOIN medical_records m ON m.id=d.medical_record_id AND m.clinic_id=d.clinic_id
         WHERE d.clinic_id=? AND d.id=?`,
        [current.clinicId, req.params.id],
      );
      if (!diagnosis) throw problem(404, "record_diagnosis_not_found", "Диагноз медкарты не найден");
      if (diagnosis.medical_record_status !== "draft") throw problem(409, "medical_record_locked", "Завершённую медкарту нельзя скрыто изменить");
      if (diagnosis.diagnosis_status === "confirmed") return res.json({ id: diagnosis.id, status: "confirmed", replayed: true });
      await withTransaction(db, async (tx) => {
        await tx.run("UPDATE medical_record_diagnoses SET diagnosis_status='confirmed',confirmed_by_account_id=?,confirmed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [current.accountId, current.clinicId, diagnosis.id]);
        await tx.run("INSERT INTO medical_record_diagnosis_history (clinic_id,medical_record_diagnosis_id,from_status,to_status,actor_account_id) VALUES (?,?,'preliminary','confirmed',?)", [current.clinicId, diagnosis.id, current.accountId]);
      });
      await audit(db, req, "diagnosis_confirm", "medical_record_diagnosis", diagnosis.id, { medicalRecordId: diagnosis.medical_record_id, episodeId: diagnosis.episode_id || null, code: diagnosis.diagnosis_code_snapshot });
      res.json({ id: diagnosis.id, status: "confirmed" });
    }),
  );
}
