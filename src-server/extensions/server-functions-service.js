import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { runSandboxedServerFunction } from "./server-functions-runtime.js";
import { decryptExtensionSettings } from "./extension-service.js";
import { parseCronExpression } from "../jobs/job-scheduler.js";
import {
  getExtensionSecretValue,
  getValidOAuthConnection,
} from "./extension-secrets-service.js";

function parseJson(str, fallback = null) {
  try {
    return str ? JSON.parse(str) : fallback;
  } catch {
    return fallback;
  }
}

function problem(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * Инициализация схем журнала запусков серверных функций и изолированного KV-хранилища
 */
export async function initializeServerFunctions(db) {
  const tableSql = await db.get(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'clinic_extension_function_runs'"
  );

  if (tableSql && (!tableSql.sql.includes("'lifecycle'") || !tableSql.sql.includes("'migration'"))) {
    await db.exec(`
      CREATE TABLE clinic_extension_function_runs_new (
        id TEXT PRIMARY KEY,
        clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE CASCADE,
        function_name TEXT NOT NULL,
        trigger_type TEXT NOT NULL CHECK(trigger_type IN ('http', 'schedule', 'record', 'action', 'lifecycle', 'migration', 'migration_rollback')),
        trigger_payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL CHECK(status IN ('success', 'failed', 'timed_out')),
        duration_ms INTEGER NOT NULL DEFAULT 0,
        result_json TEXT,
        error_message TEXT,
        logs_json TEXT NOT NULL DEFAULT '[]',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO clinic_extension_function_runs_new (
        id, clinic_id, extension_id, function_name, trigger_type, trigger_payload_json,
        status, duration_ms, result_json, error_message, logs_json, created_at
      )
      SELECT id, clinic_id, extension_id, function_name, trigger_type, trigger_payload_json,
        status, duration_ms, result_json, error_message, logs_json, created_at
      FROM clinic_extension_function_runs;

      DROP TABLE clinic_extension_function_runs;
      ALTER TABLE clinic_extension_function_runs_new RENAME TO clinic_extension_function_runs;

      CREATE INDEX IF NOT EXISTS idx_extension_function_runs_lookup
        ON clinic_extension_function_runs(clinic_id, extension_id, function_name, created_at DESC);
    `);
  } else if (!tableSql) {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS clinic_extension_function_runs (
        id TEXT PRIMARY KEY,
        clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
        extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE CASCADE,
        function_name TEXT NOT NULL,
        trigger_type TEXT NOT NULL CHECK(trigger_type IN ('http', 'schedule', 'record', 'action', 'lifecycle', 'migration', 'migration_rollback')),
        trigger_payload_json TEXT NOT NULL DEFAULT '{}',
        status TEXT NOT NULL CHECK(status IN ('success', 'failed', 'timed_out')),
        duration_ms INTEGER NOT NULL DEFAULT 0,
        result_json TEXT,
        error_message TEXT,
        logs_json TEXT NOT NULL DEFAULT '[]',
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_extension_function_runs_lookup
        ON clinic_extension_function_runs(clinic_id, extension_id, function_name, created_at DESC);
    `);
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_extension_storage (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      value_json TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(clinic_id, extension_id, key)
    );

    CREATE INDEX IF NOT EXISTS idx_extension_storage_lookup
      ON clinic_extension_storage(clinic_id, extension_id);
  `);
}

/**
 * Создает изолированный SDK для доступа к KV-хранилищу расширения в конкретной клинике
 */
export function createExtensionStorageSdk(db, clinicId, extensionId) {
  return {
    get: async (key) => {
      const row = await db.get(
        "SELECT value_json FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = ? AND key = ?",
        [clinicId, extensionId, String(key)]
      );
      return row ? parseJson(row.value_json, null) : null;
    },
    set: async (key, value) => {
      const serialized = JSON.stringify(value ?? null);
      await db.run(
        `INSERT INTO clinic_extension_storage (clinic_id, extension_id, key, value_json, updated_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(clinic_id, extension_id, key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = CURRENT_TIMESTAMP`,
        [clinicId, extensionId, String(key), serialized]
      );
      return true;
    },
    delete: async (key) => {
      await db.run(
        "DELETE FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = ? AND key = ?",
        [clinicId, extensionId, String(key)]
      );
      return true;
    },
    list: async () => {
      const rows = await db.all(
        "SELECT key, value_json, updated_at FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = ? ORDER BY key ASC",
        [clinicId, extensionId]
      );
      return rows.map((r) => ({
        key: r.key,
        value: parseJson(r.value_json, null),
        updatedAt: r.updated_at,
      }));
    },
  };
}

/**
 * Создает безопасный SDK для взаимодействия с CRM записями
 */
export function createExtensionCrmSdk({ db, clinicId, permissions: _permissions = [], customObjectService: _customObjectService = null, actor: _actor = null }) {
  return {
    records: {
      find: async ({ objectCode, limit = 50, search: _search = "" }) => {
        const objDef = await db.get(
          "SELECT id, code FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'",
          [clinicId, String(objectCode)]
        );
        if (!objDef) return [];

        const records = await db.all(
          `SELECT r.id, r.status, r.created_at, r.updated_at
           FROM custom_object_records r
           WHERE r.clinic_id = ? AND r.object_definition_id = ? AND r.status = 'active'
           ORDER BY r.created_at DESC LIMIT ?`,
          [clinicId, objDef.id, Math.min(Math.max(Number(limit) || 50, 1), 200)]
        );

        const results = [];
        for (const rec of records) {
          const vals = await db.all(
            `SELECT fd.code, v.value_text, v.value_number, v.value_boolean, v.value_date, v.value_datetime, v.value_json
             FROM custom_object_record_values v
             JOIN field_definitions fd ON fd.id = v.field_definition_id
             WHERE v.clinic_id = ? AND v.record_id = ?`,
            [clinicId, rec.id]
          );

          const valuesObj = {};
          for (const val of vals) {
            valuesObj[val.code] =
              val.value_text ??
              val.value_number ??
              (val.value_boolean !== null ? Boolean(val.value_boolean) : null) ??
              val.value_date ??
              val.value_datetime ??
              parseJson(val.value_json, null);
          }

          // Реляционные связи
          const relations = await db.all(
            `SELECT rd.code, rv.target_record_id
             FROM relation_values rv
             JOIN relation_definitions rd ON rd.id = rv.relation_definition_id
             WHERE rv.clinic_id = ? AND rv.source_record_id = ? AND rv.status = 'active'`,
            [clinicId, rec.id]
          );
          const relsObj = {};
          for (const rel of relations) {
            relsObj[rel.code] = rel.target_record_id;
          }

          results.push({
            id: rec.id,
            status: rec.status,
            values: valuesObj,
            relations: relsObj,
            createdAt: rec.created_at,
            updatedAt: rec.updated_at,
          });
        }

        return results;
      },

      get: async ({ objectCode, id }) => {
        const objDef = await db.get(
          "SELECT id, code FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'",
          [clinicId, String(objectCode)]
        );
        if (!objDef) return null;

        const rec = await db.get(
          "SELECT id, status, created_at, updated_at FROM custom_object_records WHERE clinic_id = ? AND object_definition_id = ? AND id = ?",
          [clinicId, objDef.id, String(id)]
        );
        if (!rec) return null;

        const vals = await db.all(
          `SELECT fd.code, v.value_text, v.value_number, v.value_boolean, v.value_date, v.value_datetime, v.value_json
           FROM custom_object_record_values v
           JOIN field_definitions fd ON fd.id = v.field_definition_id
           WHERE v.clinic_id = ? AND v.record_id = ?`,
          [clinicId, rec.id]
        );

        const valuesObj = {};
        for (const val of vals) {
          valuesObj[val.code] =
            val.value_text ??
            val.value_number ??
            (val.value_boolean !== null ? Boolean(val.value_boolean) : null) ??
            val.value_date ??
            val.value_datetime ??
            parseJson(val.value_json, null);
        }

        return {
          id: rec.id,
          status: rec.status,
          values: valuesObj,
          createdAt: rec.created_at,
          updatedAt: rec.updated_at,
        };
      },

      update: async ({ objectCode, id, data = {}, relations: _relations = {} }) => {
        const objDef = await db.get(
          "SELECT id, code FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'",
          [clinicId, String(objectCode)]
        );
        if (!objDef) throw problem(404, "object_not_found", `Объект ${objectCode} не найден`);

        // Прямое безопасное обновление полей записи через SQLite
        const fields = await db.all(
          "SELECT id, code, data_type FROM field_definitions WHERE clinic_id = ? AND object_definition_id = ?",
          [clinicId, objDef.id]
        );
        const fieldByCode = new Map(fields.map((f) => [f.code, f]));

        for (const [key, val] of Object.entries(data)) {
          const field = fieldByCode.get(key);
          if (!field) continue;

          let valText = null;
          let valNum = null;
          let valBool = null;
          let valDate = null;
          let valDatetime = null;
          let valJson = null;

          if (typeof val === "number") valNum = val;
          else if (typeof val === "boolean") valBool = val ? 1 : 0;
          else if (typeof val === "object" && val !== null) valJson = JSON.stringify(val);
          else valText = val !== null && val !== undefined ? String(val) : null;

          await db.run(
            `INSERT INTO custom_object_record_values
             (clinic_id, record_id, field_definition_id, value_text, value_number, value_boolean, value_date, value_datetime, value_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(record_id, field_definition_id) DO UPDATE SET
               value_text = excluded.value_text,
               value_number = excluded.value_number,
               value_boolean = excluded.value_boolean,
               value_date = excluded.value_date,
               value_datetime = excluded.value_datetime,
               value_json = excluded.value_json,
               updated_at = CURRENT_TIMESTAMP`,
            [clinicId, String(id), field.id, valText, valNum, valBool, valDate, valDatetime, valJson]
          );
        }

        await db.run(
          "UPDATE custom_object_records SET updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
          [clinicId, String(id)]
        );

        return { id, updated: true };
      },
    },
  };
}

/**
 * Загрузка исходного кода функции из файла или манифеста
 */
async function resolveFunctionCode(manifest, funcDecl) {
  if (funcDecl.code && typeof funcDecl.code === "string") {
    return funcDecl.code;
  }

  if (funcDecl.entry && typeof funcDecl.entry === "string") {
    const baseDir = process.env.PROJECT_ROOT || path.resolve(import.meta.dirname, "../..");
    const candidates = [];

    // Приоритет 1: директория с совпадающим manifest.id
    if (manifest.id === "ru.vetunion.lab-integration") {
      candidates.push(path.resolve(baseDir, "extensions/reference-lab", funcDecl.entry));
    } else if (manifest.id === "ru.vetmed.telecom-sms") {
      candidates.push(path.resolve(baseDir, "extensions/reference-partner-telecom", funcDecl.entry));
    }

    // Динамический поиск по extensions/* с проверкой manifest.id
    try {
      const extDir = path.resolve(baseDir, "extensions");
      const entries = await fs.readdir(extDir, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.isDirectory()) {
          try {
            const manRaw = await fs.readFile(path.join(extDir, ent.name, "heew-extension.json"), "utf8");
            const parsed = JSON.parse(manRaw);
            if (parsed.id === manifest.id) {
              candidates.unshift(path.resolve(extDir, ent.name, funcDecl.entry));
            }
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore
    }

    candidates.push(
      path.resolve(baseDir, funcDecl.entry),
      path.resolve(baseDir, "extensions", manifest.id || "", funcDecl.entry),
      path.resolve(baseDir, "extensions/reference-lab", funcDecl.entry),
      path.resolve(baseDir, "extensions/reference-partner-telecom", funcDecl.entry)
    );

    for (const c of candidates) {
      try {
        const content = await fs.readFile(c, "utf8");
        return content;
      } catch {
        // Continue to next candidate
      }
    }
  }

  throw problem(404, "function_code_not_found", `Исходный код для функции ${funcDecl.name} не найден`);
}

/**
 * Исполнение изолированной серверной функции
 */
export async function executeServerFunction({
  db,
  clinicId,
  extensionId,
  functionName,
  trigger,
  customObjectService = null,
  actor = null,
  allowLocalHttp = false,
  manifest: explicitManifest = null,
}) {
  // 1. Проверяем, что расширение установлено и активно в целевой клинике
  const clinicExt = await db.get(
    "SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ? AND status IN ('active', 'updating')",
    [clinicId, extensionId]
  );
  if (!clinicExt) {
    throw problem(404, "extension_not_active", `Расширение «${extensionId}» не установлено или не активно в клинике`);
  }

  // 2. Загружаем манифест
  let manifest = explicitManifest;
  if (!manifest) {
    let pkg = null;
    if (clinicExt.version) {
      try {
        pkg = await db.get(
          "SELECT manifest_json FROM platform_extension_versions WHERE extension_id = ? AND version = ?",
          [extensionId, clinicExt.version]
        );
      } catch {
        // ignore
      }
    }
    if (!pkg) {
      pkg = await db.get("SELECT manifest_json FROM platform_extensions WHERE id = ?", [extensionId]);
    }
    if (!pkg) {
      throw problem(404, "extension_not_found", `Расширение «${extensionId}» не найдено в каталоге платформы`);
    }
    manifest = parseJson(pkg.manifest_json, {});
  }
  const serverFunctions = manifest.declarations?.serverFunctions || [];
  const funcDecl = serverFunctions.find((f) => f.name === functionName);

  if (!funcDecl) {
    throw problem(404, "function_not_found", `Серверная функция «${functionName}» не объявлена в расширении`);
  }

  // 3. Расшифровываем настройки клиники
  const decryptedSettings = decryptExtensionSettings(clinicExt.settings_encrypted);

  // 4. Подготавливаем изолированный контекст и SDK
  const context = {
    clinicId,
    extensionId,
    settings: decryptedSettings,
    trigger: trigger || { type: "http" },
  };

  const storageSdk = createExtensionStorageSdk(db, clinicId, extensionId);
  const crmSdk = createExtensionCrmSdk({
    db,
    clinicId,
    permissions: manifest.permissions || [],
    customObjectService,
    actor,
  });
  const secretsSdk = {
    get: async (key) => getExtensionSecretValue(db, clinicId, extensionId, key),
    has: async (key) => Boolean(await getExtensionSecretValue(db, clinicId, extensionId, key)),
  };
  const connectionsSdk = {
    get: async (connId) => getValidOAuthConnection(db, clinicId, extensionId, connId, { allowLocalHttp }),
  };

  // 5. Загружаем код функции
  const code = await resolveFunctionCode(manifest, funcDecl);

  // 6. Выполняем в песочнице
  const execution = await runSandboxedServerFunction({
    code,
    context,
    sdk: {
      storage: storageSdk,
      crm: crmSdk,
      secrets: secretsSdk,
      connections: connectionsSdk,
    },
    timeoutMs: funcDecl.timeoutMs || 3000,
    allowLocalHttp,
  });

  // 7. Сохраняем результат выполнения в журнал
  const runId = crypto.randomUUID();
  await db.run(
    `INSERT INTO clinic_extension_function_runs (
       id, clinic_id, extension_id, function_name, trigger_type, trigger_payload_json,
       status, duration_ms, result_json, error_message, logs_json, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
    [
      runId,
      clinicId,
      extensionId,
      functionName,
      trigger?.type || "http",
      JSON.stringify(trigger || {}),
      execution.status,
      execution.durationMs,
      execution.result !== null && execution.result !== undefined ? JSON.stringify(execution.result) : null,
      execution.error || null,
      JSON.stringify(execution.logs || []),
    ]
  );

  return {
    runId,
    status: execution.status,
    durationMs: execution.durationMs,
    result: execution.result,
    logs: execution.logs,
    error: execution.error || null,
  };
}

/**
 * Обработка входящего HTTP-вызова серверной функции
 */
export async function invokeHttpFunction(
  db,
  { clinicId, extensionId, functionName, method = "POST", path = "/", query = {}, headers = {}, body = {}, customObjectService = null, actor = null, allowLocalHttp = false }
) {
  const trigger = {
    type: "http",
    method: String(method).toUpperCase(),
    path: String(path),
    query,
    headers,
    body,
  };

  return executeServerFunction({
    db,
    clinicId,
    extensionId,
    functionName,
    trigger,
    customObjectService,
    actor,
    allowLocalHttp,
  });
}

/**
 * Диспетчеризация событий жизненного цикла записей CRM на серверные функции расширений
 */
export async function dispatchExtensionRecordEvent(db, {
  clinicId,
  eventType,
  objectCode,
  recordId,
  record = null,
  previousRecord = null,
  changedFieldCodes = [],
  customObjectService = null,
}) {
  if (!clinicId || !objectCode) return [];

  // Находим активные расширения в клинике
  const activeExtensions = await db.all(
    `SELECT ce.extension_id, pe.manifest_json
     FROM clinic_extensions ce
     JOIN platform_extensions pe ON pe.id = ce.extension_id
     WHERE ce.clinic_id = ? AND ce.status = 'active'`,
    [clinicId]
  );

  const results = [];

  for (const row of activeExtensions) {
    const manifest = parseJson(row.manifest_json, {});
    const serverFunctions = manifest.declarations?.serverFunctions || [];

    for (const fn of serverFunctions) {
      const triggers = fn.triggers || [];
      const matchingRecordTrigger = triggers.find((t) => {
        if (t.type !== "record") return false;
        if (t.objectCode !== objectCode) return false;
        if (!t.events || !Array.isArray(t.events)) return true;
        return t.events.includes(eventType);
      });

      if (matchingRecordTrigger) {
        try {
          const runRes = await executeServerFunction({
            db,
            clinicId,
            extensionId: row.extension_id,
            functionName: fn.name,
            trigger: {
              type: "record",
              event: eventType,
              objectCode,
              recordId,
              record,
              previousRecord,
              changedFieldCodes,
            },
            customObjectService,
          });
          results.push(runRes);
        } catch (err) {
          // Не роняем основной write-path CRM
          console.error(`[WARNING] Failed to execute record trigger for extension ${row.extension_id}:`, err.message);
        }
      }
    }
  }

  return results;
}

/**
 * Проверка и запуск функций по cron-расписанию
 */
export async function dispatchScheduledExtensionFunctions(db, { clinicId = null, now = new Date(), customObjectService = null }) {
  const query = clinicId
    ? "SELECT ce.clinic_id, ce.extension_id, pe.manifest_json FROM clinic_extensions ce JOIN platform_extensions pe ON pe.id = ce.extension_id WHERE ce.clinic_id = ? AND ce.status = 'active'"
    : "SELECT ce.clinic_id, ce.extension_id, pe.manifest_json FROM clinic_extensions ce JOIN platform_extensions pe ON pe.id = ce.extension_id WHERE ce.status = 'active'";

  const params = clinicId ? [clinicId] : [];
  const activeExtensions = await db.all(query, params);

  const currentMinute = now.getUTCMinutes();
  const currentHour = now.getUTCHours();
  const currentDay = now.getUTCDate();
  const currentMonth = now.getUTCMonth() + 1;
  const currentDayOfWeek = now.getUTCDay();

  const results = [];

  for (const row of activeExtensions) {
    const manifest = parseJson(row.manifest_json, {});
    const serverFunctions = manifest.declarations?.serverFunctions || [];

    for (const fn of serverFunctions) {
      const triggers = fn.triggers || [];
      for (const t of triggers) {
        if (t.type !== "schedule" || !t.cron) continue;

        try {
          const parsedCron = parseCronExpression(t.cron);
          const matches =
            parsedCron.minutes.has(currentMinute) &&
            parsedCron.hours.has(currentHour) &&
            parsedCron.daysOfMonth.has(currentDay) &&
            parsedCron.months.has(currentMonth) &&
            parsedCron.daysOfWeek.has(currentDayOfWeek);

          if (matches) {
            const runRes = await executeServerFunction({
              db,
              clinicId: row.clinic_id,
              extensionId: row.extension_id,
              functionName: fn.name,
              trigger: {
                type: "schedule",
                cron: t.cron,
                scheduledAt: now.toISOString(),
              },
              customObjectService,
            });
            results.push(runRes);
          }
        } catch {
          // Игнорируем ошибки парсинга невалидного крона
        }
      }
    }
  }

  return results;
}

/**
 * Журнал запусков функций конкретной клиники
 */
export async function getClinicFunctionRuns(db, { clinicId, extensionId = null, functionName = null, limit = 50, offset = 0 }) {
  const conditions = ["clinic_id = ?"];
  const params = [clinicId];

  if (extensionId) {
    conditions.push("extension_id = ?");
    params.push(extensionId);
  }
  if (functionName) {
    conditions.push("function_name = ?");
    params.push(functionName);
  }

  const whereClause = conditions.join(" AND ");
  const rows = await db.all(
    `SELECT id, clinic_id, extension_id, function_name, trigger_type, status, duration_ms, result_json, error_message, created_at
     FROM clinic_extension_function_runs
     WHERE ${whereClause}
     ORDER BY created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, Math.min(Math.max(Number(limit) || 50, 1), 100), Math.max(Number(offset) || 0, 0)]
  );

  return rows.map((r) => ({
    id: r.id,
    clinicId: r.clinic_id,
    extensionId: r.extension_id,
    functionName: r.function_name,
    triggerType: r.trigger_type,
    status: r.status,
    durationMs: r.duration_ms,
    result: parseJson(r.result_json, null),
    errorMessage: r.error_message,
    createdAt: r.created_at,
  }));
}

/**
 * Детали одного запуска с полными логами
 */
export async function getClinicFunctionRunById(db, { clinicId, runId }) {
  const row = await db.get(
    "SELECT * FROM clinic_extension_function_runs WHERE clinic_id = ? AND id = ?",
    [clinicId, runId]
  );
  if (!row) return null;

  return {
    id: row.id,
    clinicId: row.clinic_id,
    extensionId: row.extension_id,
    functionName: row.function_name,
    triggerType: row.trigger_type,
    triggerPayload: parseJson(row.trigger_payload_json, {}),
    status: row.status,
    durationMs: row.duration_ms,
    result: parseJson(row.result_json, null),
    errorMessage: row.error_message,
    logs: parseJson(row.logs_json, []),
    createdAt: row.created_at,
  };
}
