import crypto from "node:crypto";
import path from "node:path";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import PizZip from "pizzip";
import { normalizeBasicFieldValue } from "../metadata/field-types.js";
import {
  getMigratedClientValues,
  validateMigratedClientValues,
  writeMigratedClientValues,
} from "../metadata/client-field-migration.js";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const JOB_RETENTION_DAYS = 7;
const MAX_ROWS = 100_000;
const MAX_COLUMNS = 256;
const ALLOWED_CSV_TYPES = new Set(["text/csv", "application/csv", "application/vnd.ms-excel", "application/octet-stream"]);
const ALLOWED_XLSX_TYPES = new Set(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/octet-stream"]);

function httpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function safeOriginalName(value) {
  let decoded = String(value || "");
  try { decoded = decodeURIComponent(decoded); } catch { /* keep raw header */ }
  const name = [...path.basename(decoded)]
    .filter((character) => character.codePointAt(0) > 31 && character.codePointAt(0) !== 127)
    .join("")
    .trim();
  if (!name || name.length > 180) throw httpError(422, "Некорректное имя файла", "invalid_file_name");
  return name;
}

function validateUpload(fileName, mediaType, body) {
  if (!Buffer.isBuffer(body) || body.length === 0) throw httpError(422, "Файл пуст", "empty_file");
  if (body.length > MAX_UPLOAD_BYTES) throw httpError(413, "Файл должен быть не больше 10 МБ", "file_too_large");
  const extension = path.extname(fileName).toLowerCase();
  const normalizedType = String(mediaType || "application/octet-stream").split(";")[0].trim().toLowerCase();
  if (extension === ".csv") {
    if (!ALLOWED_CSV_TYPES.has(normalizedType) || body.includes(0)) throw httpError(415, "Разрешены только CSV и XLSX", "unsupported_file_type");
    try { new TextDecoder("utf-8", { fatal: true }).decode(body); } catch { throw httpError(422, "CSV должен быть в кодировке UTF-8", "invalid_csv_encoding"); }
    return { format: "csv", mediaType: normalizedType };
  }
  if (extension === ".xlsx") {
    const isZip = body.length >= 4 && body[0] === 0x50 && body[1] === 0x4b
      && [[0x03, 0x04], [0x05, 0x06], [0x07, 0x08]].some(([third, fourth]) => body[2] === third && body[3] === fourth);
    if (!ALLOWED_XLSX_TYPES.has(normalizedType) || !isZip) throw httpError(415, "Файл не является корректным XLSX", "invalid_xlsx_signature");
    return { format: "xlsx", mediaType: normalizedType };
  }
  throw httpError(415, "Разрешены только файлы .csv и .xlsx", "unsupported_file_type");
}

function detectDelimiter(text) {
  let quoted = false;
  const counts = new Map([[",", 0], [";", 0], ["\t", 0]]);
  for (let index = 0; index < Math.min(text.length, 16_384); index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') index += 1;
      else quoted = !quoted;
    } else if (!quoted && (char === "\r" || char === "\n")) break;
    else if (!quoted && counts.has(char)) counts.set(char, counts.get(char) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

function parseCsv(text) {
  const input = text.replace(/^\uFEFF/, "");
  const delimiter = detectDelimiter(input);
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') { field += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else field += char;
      continue;
    }
    if (char === '"' && field.length === 0) quoted = true;
    else if (char === delimiter) { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(field); field = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
      if (rows.length > MAX_ROWS + 1) throw httpError(422, `Файл содержит больше ${MAX_ROWS.toLocaleString("ru-RU")} строк`, "row_limit_exceeded");
    } else field += char;
  }
  if (quoted) throw httpError(422, "В CSV не закрыта кавычка", "malformed_csv");
  row.push(field);
  if (row.some((value) => value.trim() !== "")) rows.push(row);
  if (rows.length === 0) throw httpError(422, "В файле нет строк", "empty_dataset");
  const columnCount = Math.max(...rows.map((item) => item.length));
  if (columnCount > MAX_COLUMNS) throw httpError(422, `Поддерживается не больше ${MAX_COLUMNS} колонок`, "column_limit_exceeded");
  return { sheets: [{ name: "CSV", rowCount: Math.max(0, rows.length - 1), columnCount, headers: rows[0].map((value) => value.trim()), rows }], delimiter };
}

function decodeXml(value) {
  return String(value || "")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

function xmlTexts(fragment) {
  return [...String(fragment || "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1])).join("");
}

function columnNumber(reference) {
  const letters = String(reference || "").match(/^([A-Z]+)/i)?.[1]?.toUpperCase() || "";
  return [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0);
}

function parseXlsx(buffer) {
  let zip;
  try { zip = new PizZip(buffer); } catch { throw httpError(422, "Не удалось открыть XLSX", "malformed_xlsx"); }
  const workbookXml = zip.file("xl/workbook.xml")?.asText();
  const relationshipsXml = zip.file("xl/_rels/workbook.xml.rels")?.asText();
  if (!workbookXml || !relationshipsXml || !zip.file("[Content_Types].xml")) throw httpError(422, "В XLSX отсутствует структура книги", "malformed_xlsx");
  const relationships = new Map(
    [...relationshipsXml.matchAll(/<Relationship\b([^>]+)\/?\s*>/g)].map((match) => {
      const id = match[1].match(/\bId="([^"]+)"/)?.[1];
      const target = match[1].match(/\bTarget="([^"]+)"/)?.[1];
      return [id, target];
    }).filter(([id, target]) => id && target),
  );
  const sharedStrings = [...(zip.file("xl/sharedStrings.xml")?.asText() || "").matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((match) => xmlTexts(match[1]));
  const sheetDefinitions = [...workbookXml.matchAll(/<sheet\b([^>]+)\/?\s*>/g)].map((match) => ({
    name: decodeXml(match[1].match(/\bname="([^"]*)"/)?.[1] || "Лист"),
    relationId: match[1].match(/\br:id="([^"]+)"/)?.[1],
  }));
  if (sheetDefinitions.length === 0) throw httpError(422, "В книге нет листов", "empty_workbook");
  const sheets = sheetDefinitions.map((definition) => {
    const target = relationships.get(definition.relationId);
    const normalizedTarget = target?.startsWith("/") ? target.slice(1) : `xl/${String(target || "").replace(/^\.\//, "")}`;
    const worksheetXml = zip.file(normalizedTarget)?.asText();
    if (!worksheetXml) throw httpError(422, `Не удалось прочитать лист «${definition.name}»`, "malformed_xlsx");
    const rows = [...worksheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((rowMatch) => {
      const values = [];
      for (const cellMatch of rowMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const column = columnNumber(cellMatch[1].match(/\br="([^"]+)"/)?.[1]);
        if (!column) continue;
        const type = cellMatch[1].match(/\bt="([^"]+)"/)?.[1] || "n";
        const raw = decodeXml(cellMatch[2].match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] || "");
        values[column - 1] = type === "s" ? String(sharedStrings[Number(raw)] || "").trim() : type === "inlineStr" ? xmlTexts(cellMatch[2]).trim() : raw.trim();
      }
      return values;
    }).filter((row) => row.some((value) => String(value || "").trim() !== ""));
    if (rows.length > MAX_ROWS + 1) throw httpError(422, `Лист «${definition.name}» содержит больше ${MAX_ROWS.toLocaleString("ru-RU")} строк`, "row_limit_exceeded");
    const columnCount = rows.length ? Math.max(...rows.map((row) => row.length)) : 0;
    if (columnCount > MAX_COLUMNS) throw httpError(422, `Лист «${definition.name}» содержит больше ${MAX_COLUMNS} колонок`, "column_limit_exceeded");
    return { name: definition.name, rowCount: Math.max(0, rows.length - 1), columnCount, headers: rows.length ? Array.from({ length: columnCount }, (_, index) => String(rows[0][index] || "").trim()) : [], rows };
  });
  return { sheets };
}

function toJob(row) {
  if (!row) return null;
  return {
    id: row.id,
    status: row.status,
    progress: row.progress,
    fileName: row.file_name,
    mediaType: row.media_type,
    sizeBytes: row.size_bytes,
    checksumSha256: row.checksum_sha256,
    format: row.format,
    result: row.result_json ? JSON.parse(row.result_json) : null,
    phase: row.phase || "uploaded",
    targetObjectCode: row.target_object_code || null,
    selectedSheet: row.selected_sheet || null,
    mode: row.import_mode || null,
    matchFieldCode: row.match_field_code || null,
    mapping: row.mapping_json ? JSON.parse(row.mapping_json) : null,
    preview: row.preview_json ? JSON.parse(row.preview_json) : null,
    batchId: row.batch_id || null,
    error: row.error_code ? { code: row.error_code, message: row.error_message } : null,
    createdAt: row.created_at,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    expiresAt: row.expires_at,
  };
}

const CLIENT_SYSTEM_FIELDS = Object.freeze([
  { code: "full_name", label: "ФИО", dataType: "text", isRequired: true, isUnique: false },
  { code: "phone", label: "Телефон", dataType: "phone", isRequired: false, isUnique: true },
  { code: "email", label: "Email", dataType: "email", isRequired: false, isUnique: true },
  { code: "city", label: "Город", dataType: "text", isRequired: false, isUnique: false },
  { code: "address", label: "Адрес", dataType: "text", isRequired: false, isUnique: false },
  { code: "client_type", label: "Тип клиента", dataType: "select", isRequired: false, isUnique: false, validation: { options: [{ code: "permanent", label: "Постоянный" }, { code: "temporary", label: "Временный" }] } },
  { code: "source", label: "Источник", dataType: "text", isRequired: false, isUnique: false },
  { code: "discount", label: "Скидка", dataType: "percent", isRequired: false, isUnique: false, validation: { scale: 2, minimum: "0", maximum: "100" } },
]);

const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");
const normalizePhone = (value) => String(value || "").replace(/\D/g, "");

function actorFromRequest(req) {
  return {
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    role: req.currentUser.role,
    roleId: null,
    branchId: req.currentUser.branch_id || null,
    permissions: req.currentUser.permissions || [],
  };
}

function auditContext(req, reason) {
  return { clinicId: req.currentUser.clinic_id, accountId: req.currentUser.account_id, membershipId: req.currentUser.id, reason };
}

function normalizeImportValue(field, rawValue) {
  const raw = String(rawValue ?? "").trim();
  if (!raw) return null;
  if (field.dataType === "boolean") {
    const normalized = raw.toLocaleLowerCase("ru");
    if (["1", "true", "да", "yes"].includes(normalized)) return true;
    if (["0", "false", "нет", "no"].includes(normalized)) return false;
    throw new TypeError(`Поле «${field.label}» ожидает да/нет`);
  }
  if (field.dataType === "select") {
    const options = field.validation?.options || [];
    const matched = options.find((opt) =>
      String(opt.code).toLowerCase() === raw.toLowerCase() ||
      String(opt.label).toLowerCase() === raw.toLowerCase()
    );
    if (matched) return matched.code;
  }
  if (field.dataType === "multi_select") return raw.split(/[;,]/).map((value) => value.trim()).filter(Boolean);
  if (["phone", "email", "url"].includes(field.dataType)) return raw;
  if (["text", "long_text", "number", "money", "percent", "date", "datetime", "select", "multi_select"].includes(field.dataType)) {
    return normalizeBasicFieldValue(field.dataType, raw, field.validation || {}, { allowNull: true });
  }
  return raw;
}

function stripDataset(parsed) {
  return {
    ...parsed,
    sheets: parsed.sheets.map((sheet) => ({
      name: sheet.name,
      rowCount: sheet.rowCount,
      columnCount: sheet.columnCount,
      headers: sheet.headers,
      sampleRows: (sheet.rows || []).slice(1, 4),
    })),
  };
}

export async function initializeImportJobs(db, storageRoot) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS import_jobs (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK(status IN ('queued','processing','completed','failed')),
      progress INTEGER NOT NULL DEFAULT 0 CHECK(progress BETWEEN 0 AND 100),
      file_name TEXT NOT NULL,
      stored_path TEXT NOT NULL,
      media_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      format TEXT NOT NULL CHECK(format IN ('csv','xlsx')),
      result_json TEXT,
      error_code TEXT,
      error_message TEXT,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      started_at DATETIME,
      finished_at DATETIME,
      expires_at DATETIME NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_import_jobs_tenant_created ON import_jobs(clinic_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_import_jobs_queue ON import_jobs(status, created_at);

    CREATE TABLE IF NOT EXISTS import_batches (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      import_job_id TEXT REFERENCES import_jobs(id) ON DELETE SET NULL,
      target_object_code TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('completed','rolled_back')),
      created_count INTEGER NOT NULL DEFAULT 0,
      updated_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      rolled_back_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS idx_import_batches_tenant ON import_batches(clinic_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS import_batch_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      batch_id TEXT NOT NULL REFERENCES import_batches(id) ON DELETE RESTRICT,
      row_number INTEGER NOT NULL,
      record_id TEXT NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('create','update')),
      before_json TEXT,
      after_json TEXT NOT NULL,
      UNIQUE(batch_id, row_number)
    );
    CREATE INDEX IF NOT EXISTS idx_import_batch_items_batch ON import_batch_items(clinic_id, batch_id, row_number);

    CREATE TABLE IF NOT EXISTS bulk_operations (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      target_object_code TEXT NOT NULL,
      record_ids_json TEXT NOT NULL CHECK(json_valid(record_ids_json)),
      changes_json TEXT NOT NULL CHECK(json_valid(changes_json)),
      preview_json TEXT NOT NULL CHECK(json_valid(preview_json)),
      confirmation_token_hash TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('previewed','completed','rolled_back')),
      batch_id TEXT REFERENCES import_batches(id) ON DELETE RESTRICT,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME,
      rolled_back_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS idx_bulk_operations_tenant ON bulk_operations(clinic_id, created_at DESC);
  `);
  const columns = new Set((await db.all("PRAGMA table_info(import_jobs)")).map((column) => column.name));
  for (const [name, definition] of [
    ["phase", "TEXT NOT NULL DEFAULT 'uploaded'"],
    ["target_object_code", "TEXT"],
    ["selected_sheet", "TEXT"],
    ["import_mode", "TEXT"],
    ["match_field_code", "TEXT"],
    ["mapping_json", "TEXT"],
    ["preview_json", "TEXT"],
    ["config_hash", "TEXT"],
    ["confirmation_token_hash", "TEXT"],
    ["batch_id", "TEXT"],
  ]) if (!columns.has(name)) await db.exec(`ALTER TABLE import_jobs ADD COLUMN ${name} ${definition}`);
  await mkdir(storageRoot, { recursive: true });
  await db.run("UPDATE import_jobs SET status='queued', progress=0, started_at=NULL WHERE status='processing'");
  const expired = await db.all("SELECT id, stored_path FROM import_jobs WHERE expires_at <= CURRENT_TIMESTAMP");
  for (const item of expired) await rm(item.stored_path, { force: true }).catch(() => {});
  await db.run("UPDATE import_batches SET import_job_id = NULL WHERE import_job_id IN (SELECT id FROM import_jobs WHERE expires_at <= CURRENT_TIMESTAMP)");
  await db.run("DELETE FROM import_jobs WHERE expires_at <= CURRENT_TIMESTAMP");
}

export function createImportJobService(db, { storageRoot, customObjectService }) {
  let workerScheduled = false;
  let workerRunning = false;

  async function loadJob(clinicId, id) {
    const row = await db.get("SELECT * FROM import_jobs WHERE id=? AND clinic_id=?", [id, clinicId]);
    if (!row) throw httpError(404, "Загрузка не найдена", "import_job_not_found");
    return row;
  }

  async function readDataset(job) {
    const buffer = await readFile(job.stored_path);
    return job.format === "csv" ? parseCsv(new TextDecoder("utf-8", { fatal: true }).decode(buffer)) : parseXlsx(buffer);
  }

  async function clientFields(clinicId) {
    const custom = await db.all(`SELECT m.legacy_field_id AS legacyFieldId,f.code,f.label,f.data_type AS dataType,
      f.validation_json AS validationJson,f.is_required AS isRequired,f.is_unique AS isUnique
      FROM client_field_definition_mappings m JOIN field_definitions f ON f.id=m.field_definition_id AND f.clinic_id=m.clinic_id
      WHERE m.clinic_id=? AND f.status='active' ORDER BY f.label`, [clinicId]);
    return [...CLIENT_SYSTEM_FIELDS, ...custom.map((field) => ({ ...field, validation: JSON.parse(field.validationJson || "{}"), isRequired: Boolean(field.isRequired), isUnique: Boolean(field.isUnique), isCustom: true }))];
  }

  async function importSchemas(req) {
    const actor = actorFromRequest(req);
    const items = [];
    if (actor.role === "clinic_owner" || actor.permissions.includes("clients.manage")) {
      items.push({ code: "client", label: "Клиенты", fields: await clientFields(req.currentUser.clinic_id), relations: [], modes: ["create", "update", "upsert"] });
    }
    for (const object of await customObjectService.listObjects(req.currentUser.clinic_id, actor)) {
      const schema = await customObjectService.writableSchema(req.currentUser.clinic_id, object.code, actor);
      if (!schema || schema.forbidden || (!schema.permissions.create && !schema.permissions.update)) continue;
      items.push({ code: object.code, label: object.pluralLabel, fields: schema.fields.filter((field) => !field.isProtected && !["relation", "formula", "rollup"].includes(field.valueSource)), relations: schema.relations, modes: ["create", "update", "upsert"] });
    }
    return items;
  }

  async function schemaForTarget(req, code) {
    const schemas = await importSchemas(req);
    const schema = schemas.find((item) => item.code === String(code || ""));
    if (!schema) throw httpError(403, "Объект недоступен для импорта", "import_target_forbidden");
    return schema;
  }

  function validateMapping(input, sheet, schema) {
    const mode = ["create", "update", "upsert"].includes(input.mode) ? input.mode : "create";
    const mapping = Array.isArray(input.mapping) ? input.mapping : [];
    if (!mapping.length) throw httpError(400, "Сопоставьте хотя бы одну колонку", "mapping_required");
    const seenColumns = new Set();
    const seenTargets = new Set();
    const normalized = mapping.map((item) => {
      const columnIndex = Number(item.columnIndex);
      if (!Number.isInteger(columnIndex) || columnIndex < 0 || columnIndex >= sheet.columnCount || seenColumns.has(columnIndex)) throw httpError(400, "Колонки mapping должны быть уникальны", "invalid_mapping_column");
      seenColumns.add(columnIndex);
      const kind = item.kind === "relation" ? "relation" : "field";
      const code = String(kind === "relation" ? item.relationCode : item.fieldCode || "").trim();
      const target = `${kind}:${code}`;
      if (seenTargets.has(target)) throw httpError(400, "Поле или relation сопоставлено повторно", "duplicate_mapping_target");
      seenTargets.add(target);
      if (kind === "field" && !schema.fields.some((field) => field.code === code)) throw httpError(400, `Поле ${code} недоступно`, "invalid_mapping_field");
      const relation = schema.relations.find((candidate) => candidate.code === code);
      if (kind === "relation" && !relation) throw httpError(400, `Relation ${code} недоступна`, "invalid_mapping_relation");
      return { columnIndex, kind, fieldCode: kind === "field" ? code : undefined, relationCode: kind === "relation" ? code : undefined, targetMatchField: kind === "relation" ? String(item.targetMatchField || "id") : undefined };
    });
    const matchFieldCode = String(input.matchFieldCode || "").trim() || null;
    if (mode !== "create") {
      const field = schema.fields.find((candidate) => candidate.code === matchFieldCode);
      if (!field || !field.isUnique) throw httpError(400, "Для update/upsert выберите unique field", "unique_match_required");
      if (!normalized.some((item) => item.kind === "field" && item.fieldCode === matchFieldCode)) throw httpError(400, "Unique match field должен быть сопоставлен с колонкой", "match_field_not_mapped");
    }
    return { mode, mapping: normalized, matchFieldCode };
  }

  async function configure(req, id, input) {
    const job = await loadJob(req.currentUser.clinic_id, id);
    if (job.status !== "completed") throw httpError(409, "Сначала дождитесь разбора файла", "job_not_ready");
    const dataset = await readDataset(job);
    const selectedSheet = String(input.selectedSheet || dataset.sheets[0]?.name || "");
    const sheet = dataset.sheets.find((item) => item.name === selectedSheet);
    if (!sheet) throw httpError(400, "Лист не найден", "sheet_not_found");
    const schema = await schemaForTarget(req, input.targetObjectCode);
    const config = validateMapping(input, sheet, schema);
    const stored = { targetObjectCode: schema.code, selectedSheet, ...config };
    const configHash = sha256(JSON.stringify({ checksum: job.checksum_sha256, ...stored }));
    await db.run(`UPDATE import_jobs SET phase='configured',target_object_code=?,selected_sheet=?,import_mode=?,match_field_code=?,mapping_json=?,preview_json=NULL,
      config_hash=?,confirmation_token_hash=NULL,batch_id=NULL WHERE id=? AND clinic_id=?`, [schema.code, selectedSheet, config.mode, config.matchFieldCode, JSON.stringify(config.mapping), configHash, job.id, req.currentUser.clinic_id]);
    return toJob(await loadJob(req.currentUser.clinic_id, id));
  }

  async function findCustomRecord(clinicId, objectCode, fieldCode, value, actor) {
    if (!fieldCode || value === null || value === undefined || value === "") return null;
    const result = await customObjectService.listRecords(clinicId, objectCode, actor, { limit: 200, status: "active" });
    const matches = result?.items?.filter((item) => String(item.values?.[fieldCode] ?? "") === String(value)) || [];
    if (matches.length > 1) throw new TypeError(`Unique match ${fieldCode} неоднозначен`);
    return matches[0] || null;
  }

  async function findClient(clinicId, fieldCode, value) {
    if (!value) return null;
    if (fieldCode === "email") return db.get("SELECT * FROM clients WHERE clinic_id=? AND lower(email)=lower(?) AND status='active' LIMIT 1", [clinicId, String(value)]);
    if (fieldCode === "phone") return db.get("SELECT * FROM clients WHERE clinic_id=? AND phone_normalized=? AND status='active' LIMIT 1", [clinicId, normalizePhone(value)]);
    return null;
  }

  async function resolveRelation(clinicId, relation, raw, targetMatchField, actor) {
    if (!raw) return null;
    if (targetMatchField === "id") return String(raw);
    if (relation.targetObjectCode === "client") {
      const client = await findClient(clinicId, targetMatchField, raw);
      if (!client) throw new TypeError(`Связанный клиент не найден: ${raw}`);
      return String(client.id);
    }
    if (relation.targetObjectCode === "pet") {
      const pet = await db.get(`SELECT id FROM pets WHERE clinic_id=? AND status='active' AND ${targetMatchField === "alias" ? "alias" : "id"}=? LIMIT 1`, [clinicId, targetMatchField === "alias" ? String(raw) : Number(raw)]);
      if (!pet) throw new TypeError(`Связанный питомец не найден: ${raw}`);
      return String(pet.id);
    }
    const targetSchema = await customObjectService.schema(clinicId, relation.targetObjectCode, actor);
    const matchField = targetSchema?.fields?.find((field) => field.code === targetMatchField && field.isUnique);
    if (!matchField) throw new TypeError(`Relation ${relation.code}: target match field не является unique`);
    const record = await findCustomRecord(clinicId, relation.targetObjectCode, targetMatchField, normalizeImportValue(matchField, raw), actor);
    if (!record) throw new TypeError(`Связанная запись не найдена: ${raw}`);
    return record.id;
  }

  async function buildRow(req, schema, config, row, rowNumber) {
    const values = {};
    const relations = {};
    const customValues = {};
    for (const item of config.mapping) {
      const raw = row[item.columnIndex];
      if (item.kind === "field") {
        const field = schema.fields.find((candidate) => candidate.code === item.fieldCode);
        let value = normalizeImportValue(field, raw);
        if (field.dataType === "select" && value) {
          const option = field.validation?.options?.find((candidate) => candidate.code === value || candidate.label.toLocaleLowerCase("ru") === String(value).toLocaleLowerCase("ru"));
          value = option?.code || value;
        }
        if (field.isCustom && field.legacyFieldId) customValues[String(field.legacyFieldId)] = value === null ? "" : String(value);
        else values[field.code] = value;
      } else {
        const relation = schema.relations.find((candidate) => candidate.code === item.relationCode);
        relations[relation.code] = await resolveRelation(req.currentUser.clinic_id, relation, String(raw || "").trim(), item.targetMatchField, actorFromRequest(req));
      }
    }
    for (const field of schema.fields) if (field.isRequired && !field.isCustom && (values[field.code] === null || values[field.code] === undefined || values[field.code] === "")) throw new TypeError(`Поле «${field.label}» обязательно`);
    if (schema.code === "client") {
      if (!values.full_name && config.mode === "create") throw new TypeError("ФИО обязательно");
      if (config.mode === "create" && !values.phone && !values.email) throw new TypeError("Укажите телефон или email");
      await validateMigratedClientValues(db, req.currentUser.clinic_id, customValues);
    }
    const matchValue = config.matchFieldCode ? values[config.matchFieldCode] : null;
    const existing = schema.code === "client"
      ? await findClient(req.currentUser.clinic_id, config.matchFieldCode, matchValue)
      : await findCustomRecord(req.currentUser.clinic_id, schema.code, config.matchFieldCode, matchValue, actorFromRequest(req));
    if (config.mode === "create" && existing) throw new TypeError("Запись с таким unique значением уже существует");
    if (config.mode === "update" && !existing) throw new TypeError("Запись для обновления не найдена");
    return { rowNumber, values, relations, customValues, existing, action: existing ? "update" : "create" };
  }

  async function preview(req, id) {
    const job = await loadJob(req.currentUser.clinic_id, id);
    if (job.phase !== "configured") throw httpError(409, "Сначала настройте mapping", "job_not_configured");
    const schema = await schemaForTarget(req, job.target_object_code);
    const config = { mode: job.import_mode, mapping: JSON.parse(job.mapping_json), matchFieldCode: job.match_field_code };
    const dataset = await readDataset(job);
    const sheet = dataset.sheets.find((item) => item.name === job.selected_sheet);
    const rows = sheet.rows.slice(1);
    const errors = [];
    let createCount = 0;
    let updateCount = 0;
    for (let index = 0; index < rows.length; index += 1) {
      try {
        const built = await buildRow(req, schema, config, rows[index], index + 2);
        if (built.action === "create") createCount += 1; else updateCount += 1;
      } catch (error) {
        errors.push({ rowNumber: index + 2, code: error.code || "validation_error", message: String(error.message || "Ошибка строки").slice(0, 300) });
      }
    }
    const summary = { totalRows: rows.length, validRows: rows.length - errors.length, createCount, updateCount, errorCount: errors.length, errors: errors.slice(0, 200) };
    const confirmationToken = crypto.randomBytes(32).toString("base64url");
    await db.run("UPDATE import_jobs SET phase='previewed',preview_json=?,confirmation_token_hash=? WHERE id=? AND clinic_id=?", [JSON.stringify(summary), sha256(`${confirmationToken}.${job.config_hash}`), job.id, req.currentUser.clinic_id]);
    return { job: toJob(await loadJob(req.currentUser.clinic_id, id)), confirmationToken };
  }

  async function clientSnapshot(clinicId, clientId) {
    const row = await db.get("SELECT * FROM clients WHERE clinic_id=? AND id=?", [clinicId, Number(clientId)]);
    return row ? { values: row, customValues: await getMigratedClientValues(db, clinicId, clientId) } : null;
  }

  async function saveClient(req, built) {
    const clinicId = req.currentUser.clinic_id;
    const values = built.values;
    let id = built.existing?.id;
    if (!id) {
      const result = await db.run(`INSERT INTO clients (clinic_id,full_name,phone,phone_normalized,email,city,address,client_type,source,discount,status)
        VALUES (?,?,?,?,?,?,?,?,?,?,'active')`, [clinicId, values.full_name, values.phone || "", normalizePhone(values.phone), String(values.email || "").toLowerCase(), values.city || "", values.address || "", values.client_type || "permanent", values.source || "", Number(values.discount) || 0]);
      id = result.lastID;
    } else {
      const allowed = ["full_name", "phone", "email", "city", "address", "client_type", "source", "discount"];
      const entries = Object.entries(values).filter(([code]) => allowed.includes(code));
      if (entries.length) {
        const assignments = entries.map(([code]) => `${code}=?`);
        const parameters = entries.map(([, value]) => value ?? "");
        if ("phone" in values) { assignments.push("phone_normalized=?"); parameters.push(normalizePhone(values.phone)); }
        assignments.push("updated_at=CURRENT_TIMESTAMP");
        await db.run(`UPDATE clients SET ${assignments.join(",")} WHERE clinic_id=? AND id=? AND status='active'`, [...parameters, clinicId, id]);
      }
    }
    await writeMigratedClientValues(db, clinicId, id, built.customValues);
    return String(id);
  }

  async function confirm(req, id, token) {
    const job = await loadJob(req.currentUser.clinic_id, id);
    if (job.phase !== "previewed") throw httpError(409, "Сначала выполните dry-run", "preview_required");
    if (!safeToken(job.confirmation_token_hash, `${token}.${job.config_hash}`)) throw httpError(409, "Preview устарел или confirmation token неверен", "invalid_confirmation");
    const schema = await schemaForTarget(req, job.target_object_code);
    const config = { mode: job.import_mode, mapping: JSON.parse(job.mapping_json), matchFieldCode: job.match_field_code };
    const dataset = await readDataset(job);
    const sheet = dataset.sheets.find((item) => item.name === job.selected_sheet);
    const batchId = crypto.randomUUID();
    await db.run(`INSERT INTO import_batches (id,clinic_id,import_job_id,target_object_code,status,created_by_account_id,created_by_membership_id)
      VALUES (?,?,?,?,'completed',?,?)`, [batchId, req.currentUser.clinic_id, job.id, schema.code, req.currentUser.account_id, req.currentUser.id]);
    let created = 0;
    let updated = 0;
    let failed = 0;
    const errors = [];
    for (let index = 0; index < sheet.rows.slice(1).length; index += 1) {
      try {
        const built = await buildRow(req, schema, config, sheet.rows[index + 1], index + 2);
        const before = schema.code === "client"
          ? (built.existing ? await clientSnapshot(req.currentUser.clinic_id, built.existing.id) : null)
          : (built.existing ? {
            values: Object.fromEntries(Object.keys(built.values).map((code) => [code, built.existing.values?.[code] ?? null])),
            relations: Object.fromEntries(Object.keys(built.relations).map((code) => [code, built.existing.relations?.[code] ?? null])),
            position: built.existing.position,
          } : null);
        let recordId;
        let after;
        if (schema.code === "client") {
          recordId = await saveClient(req, built);
          after = await clientSnapshot(req.currentUser.clinic_id, recordId);
        } else {
          const saved = await customObjectService.saveRecord(req.currentUser.clinic_id, schema.code, built.existing?.id || null, { values: built.values, relations: built.relations, position: built.existing?.position || 0 }, actorFromRequest(req), auditContext(req, `Import batch ${batchId}, row ${index + 2}`));
          if (!saved || saved.forbidden) throw new TypeError("Запись недоступна для импорта");
          recordId = saved.record.id;
          after = {
            values: Object.fromEntries(Object.keys(built.values).map((code) => [code, saved.record.values?.[code] ?? null])),
            relations: Object.fromEntries(Object.keys(built.relations).map((code) => [code, saved.record.relations?.[code] ?? null])),
            position: saved.record.position,
          };
        }
        await db.run(`INSERT INTO import_batch_items (clinic_id,batch_id,row_number,record_id,action,before_json,after_json) VALUES (?,?,?,?,?,?,?)`, [req.currentUser.clinic_id, batchId, index + 2, String(recordId), built.action, before ? JSON.stringify(before) : null, JSON.stringify(after)]);
        if (built.action === "create") created += 1; else updated += 1;
      } catch (error) {
        failed += 1;
        errors.push({ rowNumber: index + 2, message: String(error.message || "Ошибка строки").slice(0, 300) });
      }
    }
    await db.run("UPDATE import_batches SET created_count=?,updated_count=?,failed_count=? WHERE id=? AND clinic_id=?", [created, updated, failed, batchId, req.currentUser.clinic_id]);
    await db.run("UPDATE import_jobs SET phase='completed',batch_id=?,preview_json=?,confirmation_token_hash=NULL WHERE id=? AND clinic_id=?", [batchId, JSON.stringify({ totalRows: sheet.rows.length - 1, validRows: created + updated, createCount: created, updateCount: updated, errorCount: failed, errors: errors.slice(0, 200) }), job.id, req.currentUser.clinic_id]);
    await db.run(`INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,'import.confirm','import_batch',?,?)`, [req.currentUser.clinic_id, req.currentUser.account_id, req.currentUser.id, batchId, JSON.stringify({ jobId: job.id, objectCode: schema.code, created, updated, failed })]);
    return { batchId, created, updated, failed, errors };
  }

  function safeToken(expectedHash, raw) {
    const left = Buffer.from(String(expectedHash || ""));
    const right = Buffer.from(sha256(String(raw || "")));
    return left.length === right.length && crypto.timingSafeEqual(left, right);
  }

  async function rollbackBatch(req, batchId, confirmed) {
    if (confirmed !== true) throw httpError(400, "Подтвердите откат batch", "rollback_confirmation_required");
    const batch = await db.get("SELECT * FROM import_batches WHERE id=? AND clinic_id=?", [batchId, req.currentUser.clinic_id]);
    if (!batch) throw httpError(404, "Batch не найден", "batch_not_found");
    if (batch.status !== "completed") throw httpError(409, "Batch уже откачен", "batch_already_rolled_back");
    const items = await db.all("SELECT * FROM import_batch_items WHERE clinic_id=? AND batch_id=? ORDER BY row_number DESC", [req.currentUser.clinic_id, batch.id]);
    for (const item of items) {
      const before = item.before_json ? JSON.parse(item.before_json) : null;
      const after = JSON.parse(item.after_json);
      if (batch.target_object_code === "client") {
        if (item.action === "create") await db.run("UPDATE clients SET status='archived',updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=? AND status='active'", [req.currentUser.clinic_id, Number(item.record_id)]);
        else {
          const values = before.values;
          await db.run(`UPDATE clients SET full_name=?,phone=?,phone_normalized=?,email=?,city=?,address=?,client_type=?,source=?,discount=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?`, [values.full_name, values.phone, values.phone_normalized, values.email, values.city, values.address, values.client_type, values.source, values.discount, values.status, req.currentUser.clinic_id, Number(item.record_id)]);
          const cleared = Object.fromEntries(Object.keys(after.customValues || {}).map((key) => [key, ""]));
          await writeMigratedClientValues(db, req.currentUser.clinic_id, item.record_id, { ...cleared, ...before.customValues });
        }
      } else if (item.action === "create") {
        await customObjectService.setRecordStatus(req.currentUser.clinic_id, batch.target_object_code, item.record_id, "deactivated", actorFromRequest(req), auditContext(req, `Rollback batch ${batch.id}`));
      } else {
        const values = { ...Object.fromEntries(Object.keys(after.values || {}).filter((code) => !(code in (before.values || {}))).map((code) => [code, null])), ...(before.values || {}) };
        const relations = { ...Object.fromEntries(Object.keys(after.relations || {}).filter((code) => !(code in (before.relations || {}))).map((code) => [code, null])), ...(before.relations || {}) };
        await customObjectService.saveRecord(req.currentUser.clinic_id, batch.target_object_code, item.record_id, { values, relations, position: before.position || 0 }, actorFromRequest(req), auditContext(req, `Rollback batch ${batch.id}`));
      }
    }
    await db.run("UPDATE import_batches SET status='rolled_back',rolled_back_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?", [batch.id, req.currentUser.clinic_id]);
    if (batch.import_job_id) await db.run("UPDATE import_jobs SET phase='rolled_back' WHERE id=? AND clinic_id=?", [batch.import_job_id, req.currentUser.clinic_id]);
    await db.run(`INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,'import.rollback','import_batch',?,?)`, [req.currentUser.clinic_id, req.currentUser.account_id, req.currentUser.id, batch.id, JSON.stringify({ itemCount: items.length, objectCode: batch.target_object_code })]);
    return { batchId: batch.id, rolledBack: items.length };
  }

  async function bulkPreview(req, input) {
    const objectCode = String(input.objectCode || "");
    if (objectCode === "client") throw httpError(400, "Массовое изменение клиентов будет доступно через metadata adapter", "unsupported_bulk_target");
    const schema = await customObjectService.writableSchema(req.currentUser.clinic_id, objectCode, actorFromRequest(req));
    if (!schema || schema.forbidden || !schema.permissions.update) throw httpError(403, "Нет права массового изменения", "bulk_forbidden");
    const recordIds = [...new Set(Array.isArray(input.recordIds) ? input.recordIds.map(String) : [])];
    if (!recordIds.length || recordIds.length > 200) throw httpError(400, "Выберите от 1 до 200 записей", "invalid_bulk_size");
    const changes = input.changes && typeof input.changes === "object" && !Array.isArray(input.changes) ? input.changes : {};
    if (!Object.keys(changes).length) throw httpError(400, "Укажите изменения", "bulk_changes_required");
    for (const [code, value] of Object.entries(changes)) {
      const field = schema.fields.find((candidate) => candidate.code === code && !candidate.isProtected && !["formula", "rollup", "relation"].includes(candidate.valueSource));
      if (!field) throw httpError(400, `Поле ${code} недоступно`, "bulk_field_forbidden");
      changes[code] = value === null ? null : normalizeImportValue(field, value);
    }
    const missing = [];
    for (const id of recordIds) if (!(await customObjectService.getRecord(req.currentUser.clinic_id, objectCode, id, actorFromRequest(req)))?.record) missing.push(id);
    if (missing.length) throw httpError(400, `Не найдены записи: ${missing.slice(0, 5).join(", ")}`, "bulk_records_missing");
    const operationId = crypto.randomUUID();
    const confirmationToken = crypto.randomBytes(32).toString("base64url");
    const previewResult = { recordCount: recordIds.length, changedFields: Object.keys(changes), objectCode };
    await db.run(`INSERT INTO bulk_operations (id,clinic_id,target_object_code,record_ids_json,changes_json,preview_json,confirmation_token_hash,status,created_by_account_id,created_by_membership_id)
      VALUES (?,?,?,?,?,?,?,'previewed',?,?)`, [operationId, req.currentUser.clinic_id, objectCode, JSON.stringify(recordIds), JSON.stringify(changes), JSON.stringify(previewResult), sha256(confirmationToken), req.currentUser.account_id, req.currentUser.id]);
    return { operationId, confirmationToken, preview: previewResult };
  }

  async function bulkConfirm(req, operationId, token) {
    const operation = await db.get("SELECT * FROM bulk_operations WHERE id=? AND clinic_id=?", [operationId, req.currentUser.clinic_id]);
    if (!operation || operation.status !== "previewed") throw httpError(409, "Bulk preview не найден или уже применён", "bulk_preview_invalid");
    if (!safeToken(operation.confirmation_token_hash, token)) throw httpError(409, "Confirmation token неверен", "invalid_confirmation");
    const ids = JSON.parse(operation.record_ids_json);
    const changes = JSON.parse(operation.changes_json);
    const batchId = crypto.randomUUID();
    await db.run(`INSERT INTO import_batches (id,clinic_id,target_object_code,status,created_by_account_id,created_by_membership_id) VALUES (?,?,?,'completed',?,?)`, [batchId, req.currentUser.clinic_id, operation.target_object_code, req.currentUser.account_id, req.currentUser.id]);
    let updated = 0;
    for (let index = 0; index < ids.length; index += 1) {
      const current = await customObjectService.getRecord(req.currentUser.clinic_id, operation.target_object_code, ids[index], actorFromRequest(req));
      const before = { values: Object.fromEntries(Object.keys(changes).map((code) => [code, current.record.values?.[code] ?? null])), relations: {}, position: current.record.position };
      const saved = await customObjectService.saveRecord(req.currentUser.clinic_id, operation.target_object_code, ids[index], { values: changes, position: current.record.position }, actorFromRequest(req), auditContext(req, `Bulk operation ${operation.id}`));
      const after = { values: Object.fromEntries(Object.keys(changes).map((code) => [code, saved.record.values?.[code] ?? null])), relations: {}, position: saved.record.position };
      await db.run(`INSERT INTO import_batch_items (clinic_id,batch_id,row_number,record_id,action,before_json,after_json) VALUES (?,?,?,?, 'update',?,?)`, [req.currentUser.clinic_id, batchId, index + 1, ids[index], JSON.stringify(before), JSON.stringify(after)]);
      updated += 1;
    }
    await db.run("UPDATE import_batches SET updated_count=? WHERE id=?", [updated, batchId]);
    await db.run("UPDATE bulk_operations SET status='completed',batch_id=?,completed_at=CURRENT_TIMESTAMP,confirmation_token_hash='' WHERE id=? AND clinic_id=?", [batchId, operation.id, req.currentUser.clinic_id]);
    await db.run(`INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,'bulk.update','import_batch',?,?)`, [req.currentUser.clinic_id, req.currentUser.account_id, req.currentUser.id, batchId, JSON.stringify({ operationId: operation.id, objectCode: operation.target_object_code, recordCount: updated, fields: Object.keys(changes) })]);
    return { operationId: operation.id, batchId, updated };
  }

  async function processQueue() {
    if (workerRunning) return;
    workerRunning = true;
    try {
      while (true) {
        const row = await db.get("SELECT * FROM import_jobs WHERE status='queued' ORDER BY created_at, id LIMIT 1");
        if (!row) break;
        const claim = await db.run("UPDATE import_jobs SET status='processing', progress=10, started_at=CURRENT_TIMESTAMP WHERE id=? AND status='queued'", [row.id]);
        if (!claim.changes) continue;
        try {
          await stat(row.stored_path);
          await db.run("UPDATE import_jobs SET progress=35 WHERE id=?", [row.id]);
          const parsedWithRows = row.format === "csv"
            ? parseCsv(new TextDecoder("utf-8", { fatal: true }).decode(await readFile(row.stored_path)))
            : parseXlsx(await readFile(row.stored_path));
          const parsed = stripDataset(parsedWithRows);
          await db.run("UPDATE import_jobs SET status='completed', progress=100, result_json=?, finished_at=CURRENT_TIMESTAMP WHERE id=?", [JSON.stringify(parsed), row.id]);
        } catch (error) {
          const code = String(error.code || "parse_failed").slice(0, 80);
          const message = error.status && error.status < 500 ? error.message : "Не удалось прочитать структуру файла";
          await db.run("UPDATE import_jobs SET status='failed', progress=100, error_code=?, error_message=?, finished_at=CURRENT_TIMESTAMP WHERE id=?", [code, message, row.id]);
        }
      }
    } finally {
      workerRunning = false;
    }
  }

  function scheduleWorker() {
    if (workerScheduled) return;
    workerScheduled = true;
    setImmediate(() => { workerScheduled = false; processQueue().catch((error) => console.error("Ошибка import worker:", error)); });
  }

  async function create(req) {
    const fileName = safeOriginalName(req.get("x-file-name"));
    const validated = validateUpload(fileName, req.get("content-type"), req.body);
    const id = crypto.randomUUID();
    const clinicDir = path.join(storageRoot, String(req.currentUser.clinic_id));
    const finalPath = path.join(clinicDir, `${id}.${validated.format}`);
    const temporaryPath = `${finalPath}.uploading`;
    await mkdir(clinicDir, { recursive: true });
    await writeFile(temporaryPath, req.body, { flag: "wx", mode: 0o600 });
    await rename(temporaryPath, finalPath);
    try {
      await db.run(
        `INSERT INTO import_jobs (id, clinic_id, status, file_name, stored_path, media_type, size_bytes, checksum_sha256, format, created_by_account_id, created_by_membership_id, expires_at)
         VALUES (?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?))`,
        [id, req.currentUser.clinic_id, fileName, finalPath, validated.mediaType, req.body.length, crypto.createHash("sha256").update(req.body).digest("hex"), validated.format, req.currentUser.account_id, req.currentUser.id, `+${JOB_RETENTION_DAYS} days`],
      );
      await db.run(
        `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
         VALUES (?, ?, ?, 'import.uploaded', 'import_job', ?, ?)`,
        [req.currentUser.clinic_id, req.currentUser.account_id, req.currentUser.id, id, JSON.stringify({ fileName, format: validated.format, sizeBytes: req.body.length })],
      );
    } catch (error) {
      await rm(finalPath, { force: true }).catch(() => {});
      throw error;
    }
    scheduleWorker();
    return toJob(await db.get("SELECT * FROM import_jobs WHERE id=? AND clinic_id=?", [id, req.currentUser.clinic_id]));
  }

  async function get(clinicId, id) {
    return toJob(await db.get("SELECT * FROM import_jobs WHERE id=? AND clinic_id=?", [id, clinicId]));
  }

  async function list(clinicId, limit = 20) {
    const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
    return (await db.all("SELECT * FROM import_jobs WHERE clinic_id=? ORDER BY created_at DESC, id DESC LIMIT ?", [clinicId, safeLimit])).map(toJob);
  }

  return {
    create,
    get,
    list,
    schemas: importSchemas,
    configure,
    preview,
    confirm,
    rollbackBatch,
    bulkPreview,
    bulkConfirm,
    start: scheduleWorker,
    maxUploadBytes: MAX_UPLOAD_BYTES,
  };
}
