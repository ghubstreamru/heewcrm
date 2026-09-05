import { PERMISSION_GROUPS } from "../permissions/catalog.js";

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

  if (declarations.settingsSchema && typeof declarations.settingsSchema !== "object") {
    errors.push("Поле 'settingsSchema' должно быть объектом JSON Schema");
  }

  return {
    valid: errors.length === 0,
    errors,
    normalizedManifest: errors.length === 0 ? {
      id: manifest.id.trim(),
      version: manifest.version.trim(),
      name: manifest.name.trim(),
      description: manifest.description.trim(),
      author: manifest.author || {},
      minPlatformVersion: manifest.minPlatformVersion || "1.0.0",
      permissions: Array.from(new Set(permissions)),
      declarations: manifest.declarations || {},
    } : null,
  };
}
