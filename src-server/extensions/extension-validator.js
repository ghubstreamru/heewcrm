import { PERMISSION_GROUPS } from "../permissions/catalog.js";
import { isValidSemver } from "./semver-helper.js";

// Множество всех существующих permissions в каталоге
const ALL_CATALOG_PERMISSIONS = new Set(
  PERMISSION_GROUPS.flatMap((group) => group.permissions.map(([code]) => code))
);

// Список запрещенных для расширений системных прав (защита от эскалации привилегий)
export const FORBIDDEN_EXTENSION_PERMISSIONS = new Set([
  "staff.manage",
  "clinic_settings.manage",
  "audit.view",
  "audit.manage",
  "super_admin",
  "super_admin.access",
  "database.manage",
  "api.manage",
]);

/**
 * Валидатор манифеста расширения Heew CRM (v1)
 * @param {object} manifest - JSON-объект манифеста
 * @returns {{ valid: boolean, errors: string[], normalizedManifest?: object }}
 */
export function validateExtensionManifest(manifest) {
  const errors = [];

  if (!manifest || typeof manifest !== "object") {
    return { valid: false, errors: ["Манифест должен быть объектом JSON"] };
  }

  // 1. Проверка идентификатора пакета (Reverse Domain Notation)
  if (!manifest.id || typeof manifest.id !== "string") {
    errors.push("Поле 'id' обязательно и должно быть строкой");
  } else if (!/^[a-z0-9_-]+(\.[a-z0-9_-]+)+$/i.test(manifest.id)) {
    errors.push("Идентификатор 'id' должен быть в формате обратного DNS (например, 'ru.vetunion.lab-integration')");
  }

  // 2. Проверка версии (SemVer)
  if (!manifest.version || typeof manifest.version !== "string") {
    errors.push("Поле 'version' обязательно");
  } else if (!/^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/i.test(manifest.version)) {
    errors.push("Версия 'version' должна соответствовать SemVer (например, '1.0.0')");
  }

  // 3. Базовые метаданные
  if (!manifest.name || typeof manifest.name !== "string" || manifest.name.trim().length < 3) {
    errors.push("Название 'name' обязательно (минимум 3 символа)");
  }
  if (!manifest.description || typeof manifest.description !== "string") {
    errors.push("Описание 'description' обязательно");
  }

  // 4. Проверка запрашиваемых прав доступа (Permissions)
  const permissions = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  for (const perm of permissions) {
    if (typeof perm !== "string") {
      errors.push(`Некорректный формат права доступа: ${perm}`);
      continue;
    }

    // Запрет эскалации привилегий
    if (FORBIDDEN_EXTENSION_PERMISSIONS.has(perm)) {
      errors.push(`Расширение не может запрашивать защищенное административное право '${perm}'`);
    }

    // Проверка наличия в каталоге платформы
    if (!ALL_CATALOG_PERMISSIONS.has(perm)) {
      errors.push(`Запрашиваемое право '${perm}' не существует в каталоге платформы`);
    }
  }

  // 5. Декларации (Custom Objects, Fields, Relations, Views, Layouts, Workflows, Widgets, Settings)
  const declarations = manifest.declarations || {};

  const SUPPORTED_FIELD_TYPES = new Set([
    "text", "string", "long_text", "number", "money", "percent",
    "boolean", "date", "datetime", "select", "enum", "multi_select",
    "phone", "email", "url", "file"
  ]);

  if (declarations.customObjects && Array.isArray(declarations.customObjects)) {
    for (const obj of declarations.customObjects) {
      if (!obj.code || !/^[a-z0-9_]+$/i.test(obj.code)) {
        errors.push(`Некорректный код пользовательского объекта '${obj.code}'`);
      }
      if (!obj.name) {
        errors.push(`Объект '${obj.code}' должен содержать наименование 'name'`);
      }
      if (obj.fields && Array.isArray(obj.fields)) {
        for (const f of obj.fields) {
          if (!f.code || !/^[a-z0-9_]+$/i.test(f.code)) {
            errors.push(`Некорректный код поля '${f.code}' в объекте '${obj.code}'`);
          }
          if (!f.type) {
            errors.push(`Поле '${f.code}' должно иметь тип данных 'type'`);
          } else if (!SUPPORTED_FIELD_TYPES.has(String(f.type).toLowerCase())) {
            errors.push(`Неподдерживаемый тип поля '${f.type}' в объекте '${obj.code}'`);
          }
        }
      }
      if (obj.relations && Array.isArray(obj.relations)) {
        for (const rel of obj.relations) {
          if (!rel.code || !/^[a-z0-9_]+$/i.test(rel.code)) {
            errors.push(`Некорректный код связи '${rel.code}' в объекте '${obj.code}'`);
          }
          if (!rel.targetObject) {
            errors.push(`Связь '${rel.code}' должна указывать целевой объект 'targetObject'`);
          }
        }
      }
    }
  }

  // Валидация представлений (views)
  if (declarations.views && Array.isArray(declarations.views)) {
    for (const view of declarations.views) {
      if (!view.objectCode || !/^[a-z0-9_]+$/i.test(view.objectCode)) {
        errors.push(`Представление должно быть привязано к корректному объекту 'objectCode': '${view.objectCode}'`);
      }
      if (!view.name || typeof view.name !== "string") {
        errors.push("Представление должно иметь название 'name'");
      }
      if (view.type && !["table", "kanban", "calendar"].includes(view.type)) {
        errors.push(`Недопустимый тип представления: '${view.type}'`);
      }
    }
  }

  // Валидация макетов (layouts)
  if (declarations.layouts && Array.isArray(declarations.layouts)) {
    for (const layout of declarations.layouts) {
      if (!layout.objectCode || !/^[a-z0-9_]+$/i.test(layout.objectCode)) {
        errors.push(`Макет должен быть привязан к корректному объекту 'objectCode': '${layout.objectCode}'`);
      }
      if (!layout.name || typeof layout.name !== "string") {
        errors.push("Макет должен иметь название 'name'");
      }
    }
  }

  // Валидация автоматизаций (workflows)
  if (declarations.workflows && Array.isArray(declarations.workflows)) {
    for (const wf of declarations.workflows) {
      if (!wf.code || !/^[a-z0-9_]+$/i.test(wf.code)) {
        errors.push(`Некорректный код workflow: '${wf.code}'`);
      }
      if (!wf.name || typeof wf.name !== "string") {
        errors.push(`Workflow '${wf.code}' должен иметь название 'name'`);
      }
      if (!wf.recipe && !wf.definition) {
        errors.push(`Workflow '${wf.code}' должен содержать recipe или definition`);
      }
      if (wf.recipe && (!wf.recipe.trigger || !wf.recipe.actions || !Array.isArray(wf.recipe.actions))) {
        errors.push(`Рецепт workflow '${wf.code}' должен содержать trigger и массив actions`);
      }
    }
  }

  // Валидация серверных функций (serverFunctions)
  if (declarations.serverFunctions) {
    if (!Array.isArray(declarations.serverFunctions)) {
      errors.push("Секция 'serverFunctions' должна быть массивом");
    } else {
      for (const fn of declarations.serverFunctions) {
        if (!fn.name || !/^[a-z0-9_]+$/i.test(fn.name)) {
          errors.push(`Некорректное имя серверной функции: '${fn?.name}'`);
        }
        if (!fn.entry && !fn.code) {
          errors.push(`Серверная функция '${fn.name}' должна содержать 'entry' или 'code'`);
        }
        if (fn.timeoutMs !== undefined) {
          const t = Number(fn.timeoutMs);
          if (!Number.isFinite(t) || t < 100 || t > 10000) {
            errors.push(`Таймаут функции '${fn.name}' должен быть в диапазоне от 100 до 10000 мс`);
          }
        }
        if (fn.triggers) {
          if (!Array.isArray(fn.triggers)) {
            errors.push(`Триггеры функции '${fn.name}' должны быть массивом`);
          } else {
            for (const t of fn.triggers) {
              if (!t.type || !["http", "schedule", "record"].includes(t.type)) {
                errors.push(`Недопустимый тип триггера '${t?.type}' в функции '${fn.name}'`);
              }
              if (t.type === "http" && t.path && !t.path.startsWith("/")) {
                errors.push(`Путь HTTP-триггера в функции '${fn.name}' должен начинаться с '/'`);
              }
              if (t.type === "schedule" && (!t.cron || typeof t.cron !== "string")) {
                errors.push(`Schedule-триггер в функции '${fn.name}' должен содержать выражение 'cron'`);
              }
              if (t.type === "record" && (!t.objectCode || typeof t.objectCode !== "string")) {
                errors.push(`Record-триггер в функции '${fn.name}' должен указывать 'objectCode'`);
              }
            }
          }
        }
      }
    }
  }

  // Валидация UI-виджетов (uiWidgets)
  if (declarations.uiWidgets) {
    if (!Array.isArray(declarations.uiWidgets)) {
      errors.push("Секция 'uiWidgets' должна быть массивом");
    } else {
      for (const w of declarations.uiWidgets) {
        if (!w.id || !/^[a-z0-9_-]+$/i.test(w.id)) {
          errors.push(`Некорректный идентификатор виджета: '${w?.id}'`);
        }
        const title = w.title || w.name;
        if (!title || typeof title !== "string") {
          errors.push(`Виджет '${w?.id}' должен содержать заголовок 'title' или 'name'`);
        }
        const target = w.target || (w.placement === "tab" ? "record_tab" : w.placement);
        if (!target || !["record_tab", "record_card", "dashboard", "modal"].includes(target)) {
          errors.push(`Недопустимое место размещения виджета '${w?.id}': '${w?.target || w?.placement}'`);
        }
        if (!w.entry && !w.html) {
          errors.push(`Виджет '${w?.id}' должен содержать точку входа 'entry' или 'html'`);
        }
        if (w.minHeight !== undefined) {
          const h = Number(w.minHeight);
          if (!Number.isFinite(h) || h < 50 || h > 2000) {
            errors.push(`Высота minHeight виджета '${w?.id}' должна быть в диапазоне от 50 до 2000 px`);
          }
        }
        if (w.permissionsRequired) {
          if (!Array.isArray(w.permissionsRequired)) {
            errors.push(`Права permissionsRequired виджета '${w?.id}' должны быть массивом`);
          } else {
            for (const p of w.permissionsRequired) {
              if (FORBIDDEN_EXTENSION_PERMISSIONS.has(p)) {
                errors.push(`Виджет '${w?.id}' не может запрашивать защищенное право '${p}'`);
              }
              if (!ALL_CATALOG_PERMISSIONS.has(p)) {
                errors.push(`Запрашиваемое виджетом '${w?.id}' право '${p}' не существует в каталоге платформы`);
              }
            }
          }
        }
      }
    }
  }

  // Валидация командных действий (commandActions)
  if (declarations.commandActions) {
    if (!Array.isArray(declarations.commandActions)) {
      errors.push("Секция 'commandActions' должна быть массивом");
    } else {
      for (const a of declarations.commandActions) {
        if (!a.id || !/^[a-z0-9_-]+$/i.test(a.id)) {
          errors.push(`Некорректный идентификатор командного действия: '${a?.id}'`);
        }
        const title = a.title || a.name;
        if (!title || typeof title !== "string") {
          errors.push(`Действие '${a?.id}' должно содержать наименование 'title' или 'name'`);
        }
        if (!a.target || !["record", "global"].includes(a.target)) {
          errors.push(`Недопустимый target действия '${a?.id}': '${a?.target}' (ожидается 'record' или 'global')`);
        }
        if (a.target === "record" && !a.targetObject) {
          errors.push(`Для контекстного действия записи '${a?.id}' обязательно поле 'targetObject'`);
        }
        if (!a.actionType || !["server_function", "open_widget", "link"].includes(a.actionType)) {
          errors.push(`Недопустимый actionType действия '${a?.id}': '${a?.actionType}'`);
        }
        if (!a.handler || typeof a.handler !== "object") {
          errors.push(`Действие '${a?.id}' должно содержать объект 'handler'`);
        } else {
          if (a.actionType === "server_function" && !a.handler.functionName) {
            errors.push(`Для действия типа server_function '${a?.id}' обязательно указание handler.functionName`);
          }
          if (a.actionType === "open_widget" && !a.handler.widgetId) {
            errors.push(`Для действия типа open_widget '${a?.id}' обязательно указание handler.widgetId`);
          }
        }
        if (a.permissionsRequired) {
          if (!Array.isArray(a.permissionsRequired)) {
            errors.push(`Права permissionsRequired действия '${a?.id}' должны быть массивом`);
          } else {
            for (const p of a.permissionsRequired) {
              if (FORBIDDEN_EXTENSION_PERMISSIONS.has(p)) {
                errors.push(`Действие '${a?.id}' не может запрашивать защищенное право '${p}'`);
              }
              if (!ALL_CATALOG_PERMISSIONS.has(p)) {
                errors.push(`Запрашиваемое действием '${a?.id}' право '${p}' не существует в каталоге платформы`);
              }
            }
          }
        }
      }
    }
  }

  // Валидация защищенных секретов (secrets)
  if (declarations.secrets) {
    if (!Array.isArray(declarations.secrets)) {
      errors.push("Секция 'secrets' должна быть массивом");
    } else {
      for (const s of declarations.secrets) {
        if (!s.key || !/^[A-Z0-9_]{2,64}$/.test(String(s.key))) {
          errors.push(`Некорректный ключ секрета: '${s?.key}' (ожидается от 2 до 64 символов A-Z, 0-9, _)`);
        }
        if (!s.name || typeof s.name !== "string") {
          errors.push(`Секрет '${s?.key}' должен содержать наименование 'name'`);
        }
        if (s.description && typeof s.description !== "string") {
          errors.push(`Описание секрета '${s?.key}' должно быть строкой`);
        }
        if (s.required !== undefined && typeof s.required !== "boolean") {
          errors.push(`Флаг обязательности 'required' секрета '${s?.key}' должен быть boolean`);
        }
      }
    }
  }

  // Валидация OAuth-подключений (oauthConnections)
  if (declarations.oauthConnections) {
    if (!Array.isArray(declarations.oauthConnections)) {
      errors.push("Секция 'oauthConnections' должна быть массивом");
    } else {
      for (const conn of declarations.oauthConnections) {
        if (!conn.id || !/^[a-z0-9_-]+$/i.test(String(conn.id))) {
          errors.push(`Некорректный идентификатор OAuth-подключения: '${conn?.id}'`);
        }
        if (!conn.name || typeof conn.name !== "string") {
          errors.push(`OAuth-подключение '${conn?.id}' должно содержать наименование 'name'`);
        }
        if (conn.authType !== "oauth2") {
          errors.push(`OAuth-подключение '${conn?.id}' должно иметь authType: 'oauth2'`);
        }
        if (!conn.authorizationUrl) {
          errors.push(`OAuth-подключение '${conn?.id}' должно содержать 'authorizationUrl'`);
        } else {
          try {
            new URL(conn.authorizationUrl);
          } catch {
            errors.push(`Некорректный URL авторизации 'authorizationUrl' в подключении '${conn?.id}'`);
          }
        }
        if (!conn.tokenUrl) {
          errors.push(`OAuth-подключение '${conn?.id}' должно содержать 'tokenUrl'`);
        } else {
          try {
            new URL(conn.tokenUrl);
          } catch {
            errors.push(`Некорректный URL токена 'tokenUrl' в подключении '${conn?.id}'`);
          }
        }
        if (conn.scopes && (!Array.isArray(conn.scopes) || conn.scopes.some((sc) => typeof sc !== "string"))) {
          errors.push(`Параметр 'scopes' в подключении '${conn?.id}' должен быть массивом строк`);
        }
        if (conn.pkce !== undefined && typeof conn.pkce !== "boolean") {
          errors.push(`Параметр 'pkce' в подключении '${conn?.id}' должен быть boolean`);
        }
      }
    }
  }

  // Валидация серверных функций (serverFunctions)
  const declaredFunctionNames = new Set(
    Array.isArray(declarations.serverFunctions)
      ? declarations.serverFunctions.map((f) => f?.name).filter(Boolean)
      : []
  );

  if (declarations.serverFunctions) {
    if (!Array.isArray(declarations.serverFunctions)) {
      errors.push("Секция 'serverFunctions' должна быть массивом");
    } else {
      for (const fn of declarations.serverFunctions) {
        if (!fn.name || !/^[a-z0-9_-]+$/i.test(String(fn.name))) {
          errors.push(`Некорректное имя серверной функции: '${fn?.name}'`);
        }
        if (!fn.entry && !fn.code) {
          errors.push(`Серверная функция '${fn?.name}' должна содержать 'entry' или 'code'`);
        }
      }
    }
  }

  // Валидация хуков жизненного цикла (lifecycleHooks)
  const rawHooks = manifest.lifecycleHooks || declarations.lifecycleHooks;
  let normalizedHooks = null;
  if (rawHooks !== undefined) {
    if (typeof rawHooks !== "object" || rawHooks === null || Array.isArray(rawHooks)) {
      errors.push("Секция 'lifecycleHooks' должна быть объектом");
    } else {
      normalizedHooks = {};
      const allowedHookTypes = ["onInstall", "onUpgrade", "onRollback", "onUninstall"];
      for (const [hookType, hookFunc] of Object.entries(rawHooks)) {
        if (!allowedHookTypes.includes(hookType)) {
          errors.push(`Недопустимый тип хука жизненного цикла: '${hookType}'`);
        } else if (typeof hookFunc !== "string" || !hookFunc.trim()) {
          errors.push(`Хук '${hookType}' должен содержать имя функции строкой`);
        } else if (declaredFunctionNames.size > 0 && !declaredFunctionNames.has(hookFunc.trim())) {
          errors.push(`Хук '${hookType}' ссылается на необъявленную функцию '${hookFunc}'`);
        } else {
          normalizedHooks[hookType] = hookFunc.trim();
        }
      }
    }
  }

  // Валидация миграций данных (migrations)
  const rawMigrations = manifest.migrations || declarations.migrations;
  let normalizedMigrations = null;
  if (rawMigrations !== undefined) {
    if (!Array.isArray(rawMigrations)) {
      errors.push("Секция 'migrations' должна быть массивом");
    } else {
      normalizedMigrations = [];
      const seenVersions = new Set();
      for (const m of rawMigrations) {
        if (!m || typeof m !== "object") {
          errors.push("Каждая миграция должна быть объектом");
          continue;
        }
        if (!m.version || !isValidSemver(m.version)) {
          errors.push(`Миграция содержит некорректную версию SemVer: '${m?.version}'`);
        } else if (seenVersions.has(m.version)) {
          errors.push(`Дублирующаяся версия миграции: '${m.version}'`);
        } else {
          seenVersions.add(m.version);
        }

        if (!m.function || typeof m.function !== "string") {
          errors.push(`Миграция версии '${m?.version}' должна содержать имя функции 'function'`);
        } else if (declaredFunctionNames.size > 0 && !declaredFunctionNames.has(m.function)) {
          errors.push(`Миграция версии '${m.version}' ссылается на необъявленную функцию '${m.function}'`);
        }

        if (m.downFunction && typeof m.downFunction !== "string") {
          errors.push(`Обратная функция 'downFunction' в миграции '${m.version}' должна быть строкой`);
        } else if (m.downFunction && declaredFunctionNames.size > 0 && !declaredFunctionNames.has(m.downFunction)) {
          errors.push(`Обратная функция 'downFunction' в миграции '${m.version}' ссылается на необъявленную функцию '${m.downFunction}'`);
        }

        normalizedMigrations.push({
          version: String(m.version).trim(),
          description: typeof m.description === "string" ? m.description.trim() : "",
          function: String(m.function).trim(),
          downFunction: m.downFunction ? String(m.downFunction).trim() : null,
        });
      }
    }
  }

  if (declarations.settingsSchema && typeof declarations.settingsSchema !== "object") {
    errors.push("Поле 'settingsSchema' должно быть объектом JSON Schema");
  }

  return {
    valid: errors.length === 0,
    errors,
    normalizedManifest: errors.length === 0 ? {
      ...manifest,
      id: manifest.id.trim(),
      version: manifest.version.trim(),
      name: manifest.name.trim(),
      description: manifest.description.trim(),
      author: manifest.author || {},
      minPlatformVersion: manifest.minPlatformVersion || "1.0.0",
      permissions: Array.from(new Set(permissions)),
      lifecycleHooks: normalizedHooks || {},
      migrations: normalizedMigrations || [],
      declarations: {
        ...manifest.declarations,
        lifecycleHooks: normalizedHooks || undefined,
        migrations: normalizedMigrations || undefined,
      },
      signature: manifest.signature || undefined,
    } : null,
  };
}
