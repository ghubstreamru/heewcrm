import fs from "node:fs/promises";
import path from "node:path";
import { runSandboxedServerFunction } from "../server-functions-runtime.js";

/**
 * Создает изолированный программный тестовый стенд для локальной отладки партнерских функций
 * @param {object} options
 * @param {object} options.manifest - Манифест расширения
 * @param {string} [options.packageDir] - Корневая директория пакета для разрешения путей entry
 * @param {string} [options.clinicId='test_clinic_default'] - Идентификатор тестовой клиники
 * @param {object} [options.initialStorage={}] - Начальное состояние хранилища key-value
 * @param {object} [options.initialRecords={}] - Начальное состояние CRM-записей ({ [objectCode]: [record1, ...] })
 * @param {object} [options.secrets={}] - Мок секретов ({ [key]: value })
 * @param {object} [options.connections={}] - Мок OAuth подключений ({ [id]: { token, ... } })
 * @param {boolean} [options.allowLocalHttp=true] - Разрешать ли локальные HTTP вызовы в тестах
 */
export function createTestHarness({
  manifest: explicitManifest = null,
  bundle = null,
  packageDir = null,
  clinicId = "test_clinic_default",
  initialStorage = {},
  initialRecords = {},
  secrets = {},
  connections = {},
  allowLocalHttp = true,
} = {}) {
  const manifest = bundle?.manifest || explicitManifest;
  if (!manifest || typeof manifest !== "object") {
    throw new Error("Манифест расширения обязателен для создания тестового стенда");
  }

  // 1. Изолированное хранилище Key-Value
  const storageMap = new Map(Object.entries(initialStorage));

  const storageSdk = {
    get: async (key) => (storageMap.has(key) ? JSON.parse(JSON.stringify(storageMap.get(key))) : null),
    set: async (key, val) => {
      storageMap.set(key, JSON.parse(JSON.stringify(val)));
      return true;
    },
    delete: async (key) => storageMap.delete(key),
    list: async (prefix = "") => {
      const result = [];
      for (const [k, v] of storageMap.entries()) {
        if (!prefix || k.startsWith(prefix)) {
          result.push({ key: k, value: JSON.parse(JSON.stringify(v)) });
        }
      }
      return result;
    },
  };

  // 2. Изолированный репозиторий записей CRM
  const recordsDb = new Map();
  for (const [objCode, recs] of Object.entries(initialRecords)) {
    recordsDb.set(objCode, (Array.isArray(recs) ? recs : []).map((r) => ({ ...r })));
  }

  const crmSdk = {
    records: {
      find: async (objectCode, filter = {}) => {
        const list = recordsDb.get(objectCode) || [];
        return list
          .filter((item) => {
            for (const [k, v] of Object.entries(filter)) {
              if (item[k] !== v) return false;
            }
            return true;
          })
          .map((r) => JSON.parse(JSON.stringify(r)));
      },
      get: async (objectCode, recordId) => {
        const list = recordsDb.get(objectCode) || [];
        const found = list.find((item) => String(item.id) === String(recordId));
        return found ? JSON.parse(JSON.stringify(found)) : null;
      },
      create: async (objectCode, data = {}) => {
        if (!recordsDb.has(objectCode)) {
          recordsDb.set(objectCode, []);
        }
        const record = {
          id: data.id || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          clinic_id: clinicId,
          ...JSON.parse(JSON.stringify(data)),
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        recordsDb.get(objectCode).push(record);
        return JSON.parse(JSON.stringify(record));
      },
      update: async (objectCode, recordId, updates = {}) => {
        const list = recordsDb.get(objectCode) || [];
        const index = list.findIndex((item) => String(item.id) === String(recordId));
        if (index === -1) {
          throw new Error(`Запись «${recordId}» объекта «${objectCode}» не найдена`);
        }
        const updated = {
          ...list[index],
          ...JSON.parse(JSON.stringify(updates)),
          updated_at: new Date().toISOString(),
        };
        list[index] = updated;
        return JSON.parse(JSON.stringify(updated));
      },
      delete: async (objectCode, recordId) => {
        const list = recordsDb.get(objectCode) || [];
        const index = list.findIndex((item) => String(item.id) === String(recordId));
        if (index === -1) return false;
        list.splice(index, 1);
        return true;
      },
    },
  };

  // 3. Мок секретов
  const secretsMap = new Map(Object.entries(secrets));
  const secretsSdk = {
    get: async (k) => (secretsMap.has(k) ? secretsMap.get(k) : null),
    has: async (k) => secretsMap.has(k),
  };

  // 4. Мок OAuth подключений
  const connectionsMap = new Map(Object.entries(connections));
  const connectionsSdk = {
    get: async (id) => connectionsMap.get(id) || null,
  };

  // 5. Перехватчик исходящих HTTP вызовов
  const httpCalls = [];
  const httpSdk = {
    fetch: async (url, opts = {}) => {
      const record = {
        url,
        method: opts.method || "GET",
        headers: opts.headers || {},
        body: opts.body,
        timestamp: new Date().toISOString(),
      };
      httpCalls.push(record);

      if (opts.__mockResponse) {
        return {
          status: opts.__mockResponse.status || 200,
          ok: (opts.__mockResponse.status || 200) < 400,
          headers: opts.__mockResponse.headers || {},
          data: opts.__mockResponse.data || null,
          text: JSON.stringify(opts.__mockResponse.data || {}),
        };
      }

      // Если нет мока, возвращаем симулированный ответ
      return {
        status: 200,
        ok: true,
        headers: { "content-type": "application/json" },
        data: { simulated: true, url },
        text: JSON.stringify({ simulated: true, url }),
      };
    },
  };

  // Разрешение кода функции
  async function resolveFunctionCode(functionName) {
    const funcs = manifest.declarations?.serverFunctions || [];
    const decl = funcs.find((f) => f.name === functionName);
    if (!decl) {
      throw new Error(`Серверная функция «${functionName}» не объявлена в манифесте`);
    }

    if (decl.code) return decl.code;

    if (bundle?.files && bundle.files[decl.entry]) {
      return bundle.files[decl.entry];
    }

    if (decl.entry) {
      const baseDir = process.env.PROJECT_ROOT || path.resolve(import.meta.dirname, "../../..");
      const candidates = [];
      if (packageDir) {
        candidates.push(path.resolve(packageDir, decl.entry));
      }
      candidates.push(path.resolve(process.cwd(), decl.entry));
      candidates.push(path.resolve(baseDir, decl.entry));
      candidates.push(path.resolve(baseDir, "extensions", manifest.id || "", decl.entry));
      candidates.push(path.resolve(baseDir, "extensions/reference-partner-telecom", decl.entry));
      candidates.push(path.resolve(baseDir, "extensions/reference-lab", decl.entry));

      try {
        const extDir = path.resolve(baseDir, "extensions");
        const entries = await fs.readdir(extDir, { withFileTypes: true });
        for (const ent of entries) {
          if (ent.isDirectory()) {
            candidates.push(path.resolve(extDir, ent.name, decl.entry));
          }
        }
      } catch {
        // ignore
      }

      for (const c of candidates) {
        try {
          return await fs.readFile(c, "utf8");
        } catch {
          // пробуем следующий
        }
      }
      throw new Error(`Файл точки входа «${decl.entry}» для функции «${functionName}» не найден`);
    }

    throw new Error(`Для функции «${functionName}» не указан код (code) или точка входа (entry)`);
  }

  return {
    manifest,
    clinicId,

    /**
     * Вызов произвольной серверной функции
     */
    async invokeFunction(functionName, { trigger = { type: "manual" }, context = {}, payload = null, timeoutMs = 3000 } = {}) {
      const code = await resolveFunctionCode(functionName);
      const executionContext = {
        clinicId,
        extensionId: manifest.id,
        extensionVersion: manifest.version,
        trigger,
        payload,
        ...context,
      };

      return await runSandboxedServerFunction({
        code,
        context: executionContext,
        sdk: {
          crm: crmSdk,
          storage: storageSdk,
          secrets: secretsSdk,
          connections: connectionsSdk,
          http: httpSdk,
        },
        timeoutMs,
        allowLocalHttp,
      });
    },

    /**
     * Вызов хука жизненного цикла
     */
    async runLifecycleHook(hookName, { context = {} } = {}) {
      const hooks = manifest.lifecycleHooks || manifest.declarations?.lifecycleHooks || {};
      const functionName = hooks[hookName];
      if (!functionName) {
        return { status: "skipped", reason: `Хук ${hookName} не объявлен в манифесте` };
      }
      return await this.invokeFunction(functionName, {
        trigger: { type: "lifecycle", hook: hookName },
        context,
      });
    },

    /**
     * Исполнение миграции данных
     */
    async runMigration(version, direction = "up") {
      const migrations = manifest.migrations || manifest.declarations?.migrations || [];
      const m = migrations.find((item) => item.version === version);
      if (!m) {
        throw new Error(`Миграция для версии ${version} не найдена`);
      }

      const functionName = direction === "down" ? m.downFunction : m.function;
      if (!functionName) {
        return { status: "skipped", reason: `Функция ${direction} для миграции ${version} не задана` };
      }

      return await this.invokeFunction(functionName, {
        trigger: { type: "migration", version, direction },
      });
    },

    // Инспекция состояния стенда
    getStorage: () => Object.fromEntries(storageMap.entries()),
    getRecords: (objCode) => (recordsDb.get(objCode) || []).map((r) => JSON.parse(JSON.stringify(r))),
    getAllRecords: () => Object.fromEntries(Array.from(recordsDb.entries()).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))])),
    getHttpCalls: () => [...httpCalls],
    clearHttpCalls: () => {
      httpCalls.length = 0;
    },
  };
}
