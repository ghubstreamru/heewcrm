import fs from "node:fs/promises";
import path from "node:path";
import { executeServerFunction } from "./server-functions-service.js";

function problem(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function parseJson(str, fallback = null) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

/**
 * Проверка прав пользователя на доступ к ресурсу с permissionsRequired
 */
function hasRequiredPermissions(userPermissions, requiredPermissions) {
  if (!requiredPermissions || !Array.isArray(requiredPermissions) || requiredPermissions.length === 0) {
    return true;
  }
  const userSet = new Set(Array.isArray(userPermissions) ? userPermissions : []);
  // Если у пользователя есть wildcard/admin права
  if (userSet.has("super_admin") || userSet.has("super_admin.access")) {
    return true;
  }
  return requiredPermissions.every((perm) => userSet.has(perm));
}

/**
 * Получение списка активных UI-виджетов, доступных для текущей клиники и пользователя
 */
export async function getClinicExtensionWidgets(db, {
  clinicId,
  target = null,
  targetObject = null,
  userPermissions = [],
}) {
  const installed = await db.all(
    `SELECT ce.extension_id, pe.name AS extension_name, pe.manifest_json
     FROM clinic_extensions ce
     JOIN platform_extensions pe ON pe.id = ce.extension_id
     WHERE ce.clinic_id = ? AND ce.status = 'active'`,
    [clinicId]
  );

  const matchedWidgets = [];

  for (const ext of installed) {
    const manifest = parseJson(ext.manifest_json, {});
    const widgetsDecl = manifest.declarations?.uiWidgets;
    if (!Array.isArray(widgetsDecl)) continue;

    for (const w of widgetsDecl) {
      if (!w.id) continue;

      // Проверка статуса в clinic_extension_resources
      const res = await db.get(
        `SELECT status FROM clinic_extension_resources
         WHERE clinic_id = ? AND extension_id = ?
           AND resource_type IN ('widget', 'ui_widget')
           AND resource_id = ?`,
        [clinicId, ext.extension_id, `widget_${w.id}`]
      );
      if (res && res.status !== "active") {
        continue;
      }

      const widgetTarget = w.target || (w.placement === "tab" ? "record_tab" : w.placement);

      // Фильтрация по target (record_tab, record_card, dashboard, modal)
      if (target && widgetTarget !== target) {
        continue;
      }

      // Фильтрация по targetObject
      if (targetObject && w.targetObject && w.targetObject !== "*" && w.targetObject !== targetObject) {
        continue;
      }

      // Проверка прав пользователя
      if (!hasRequiredPermissions(userPermissions, w.permissionsRequired)) {
        continue;
      }

      matchedWidgets.push({
        id: w.id,
        extensionId: ext.extension_id,
        extensionName: ext.extension_name,
        title: w.title || w.name,
        name: w.title || w.name,
        target: widgetTarget,
        targetObject: w.targetObject || null,
        icon: w.icon || "puzzle",
        minHeight: w.minHeight || 240,
        frameUrl: `/api/extensions/${encodeURIComponent(ext.extension_id)}/widgets/${encodeURIComponent(w.id)}/frame`,
      });
    }
  }

  return matchedWidgets;
}

/**
 * Получение списка активных командных действий, доступных для текущей клиники и пользователя
 */
export async function getClinicExtensionActions(db, {
  clinicId,
  target = null,
  targetObject = null,
  userPermissions = [],
}) {
  const installed = await db.all(
    `SELECT ce.extension_id, pe.name AS extension_name, pe.manifest_json
     FROM clinic_extensions ce
     JOIN platform_extensions pe ON pe.id = ce.extension_id
     WHERE ce.clinic_id = ? AND ce.status = 'active'`,
    [clinicId]
  );

  const matchedActions = [];

  for (const ext of installed) {
    const manifest = parseJson(ext.manifest_json, {});
    const actionsDecl = manifest.declarations?.commandActions;
    if (!Array.isArray(actionsDecl)) continue;

    for (const a of actionsDecl) {
      if (!a.id) continue;

      // Проверка статуса в clinic_extension_resources
      const res = await db.get(
        `SELECT status FROM clinic_extension_resources
         WHERE clinic_id = ? AND extension_id = ?
           AND resource_type = 'command_action'
           AND resource_id = ?`,
        [clinicId, ext.extension_id, `action_${a.id}`]
      );
      if (res && res.status !== "active") {
        continue;
      }

      // Фильтрация по target ('record' | 'global')
      if (target && a.target !== target) {
        continue;
      }

      // Фильтрация по targetObject (если target === 'record')
      if (targetObject && a.target === "record" && a.targetObject !== "*" && a.targetObject !== targetObject) {
        continue;
      }

      // Проверка прав пользователя
      if (!hasRequiredPermissions(userPermissions, a.permissionsRequired)) {
        continue;
      }

      matchedActions.push({
        id: a.id,
        extensionId: ext.extension_id,
        extensionName: ext.extension_name,
        title: a.title || a.name,
        name: a.title || a.name,
        icon: a.icon || "zap",
        target: a.target,
        targetObject: a.targetObject || null,
        actionType: a.actionType,
        handler: a.handler || {},
      });
    }
  }

  return matchedActions;
}

/**
 * Разрешение исходного HTML-содержимого виджета
 */
async function resolveRawWidgetHtml(manifest, widgetDecl) {
  if (widgetDecl.html && typeof widgetDecl.html === "string") {
    return widgetDecl.html;
  }

  if (widgetDecl.entry && typeof widgetDecl.entry === "string") {
    const baseDir = process.env.PROJECT_ROOT || path.resolve(import.meta.dirname, "../..");
    const candidates = [];

    // Приоритет 1: директория с совпадающим manifest.id
    if (manifest.id === "ru.vetunion.lab-integration") {
      candidates.push(path.resolve(baseDir, "extensions/reference-lab", widgetDecl.entry));
    } else if (manifest.id === "ru.vetmed.telecom-sms") {
      candidates.push(path.resolve(baseDir, "extensions/reference-partner-telecom", widgetDecl.entry));
    }

    try {
      const extDir = path.resolve(baseDir, "extensions");
      const entries = await fs.readdir(extDir, { withFileTypes: true });
      for (const ent of entries) {
        if (ent.isDirectory()) {
          try {
            const manRaw = await fs.readFile(path.join(extDir, ent.name, "heew-extension.json"), "utf8");
            const parsed = JSON.parse(manRaw);
            if (parsed.id === manifest.id) {
              candidates.unshift(path.resolve(extDir, ent.name, widgetDecl.entry));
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
      path.resolve(baseDir, widgetDecl.entry),
      path.resolve(baseDir, "extensions", manifest.id || "", widgetDecl.entry),
      path.resolve(baseDir, "extensions/reference-lab", widgetDecl.entry),
      path.resolve(baseDir, "extensions/reference-partner-telecom", widgetDecl.entry)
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

  throw problem(404, "widget_entry_not_found", `Файл виджета ${widgetDecl.id} не найден`);
}

/**
 * Формирование HTML-страницы виджета с инъекцией SDK-моста и токенов темы
 */
export async function renderWidgetHtml(db, {
  clinicId,
  extensionId,
  widgetId,
  userPermissions = [],
  context = {},
}) {
  // 1. Проверяем установку расширения
  const clinicExt = await db.get(
    `SELECT ce.*, pe.manifest_json
     FROM clinic_extensions ce
     JOIN platform_extensions pe ON pe.id = ce.extension_id
     WHERE ce.clinic_id = ? AND ce.extension_id = ? AND ce.status = 'active'`,
    [clinicId, extensionId]
  );
  if (!clinicExt) {
    throw problem(404, "extension_not_installed", `Расширение ${extensionId} не активно в текущей клинике`);
  }

  // 2. Ищем декларацию виджета
  const manifest = parseJson(clinicExt.manifest_json, {});
  const widgetDecl = (manifest.declarations?.uiWidgets || []).find((w) => w.id === widgetId);
  if (!widgetDecl) {
    throw problem(404, "widget_not_found", `Виджет ${widgetId} не найден в расширении ${extensionId}`);
  }

  // 3. Проверяем активность ресурса
  const resource = await db.get(
    `SELECT status FROM clinic_extension_resources
     WHERE clinic_id = ? AND extension_id = ?
       AND resource_type IN ('widget', 'ui_widget')
       AND resource_id = ?`,
    [clinicId, extensionId, `widget_${widgetId}`]
  );
  if (resource && resource.status !== "active") {
    throw problem(403, "widget_deactivated", `Виджет ${widgetId} деактивирован`);
  }

  // 4. Проверяем права пользователя
  if (!hasRequiredPermissions(userPermissions, widgetDecl.permissionsRequired)) {
    throw problem(403, "forbidden", `Недостаточно прав для отображения виджета ${widgetId}`);
  }

  // 5. Загружаем исходный HTML
  const rawHtml = await resolveRawWidgetHtml(manifest, widgetDecl);

  // 6. Скрипт SDK-моста
  const bridgeScript = `
<script>
(function() {
  const _widgetId = ${JSON.stringify(widgetId)};
  const _extensionId = ${JSON.stringify(extensionId)};
  let _initCallback = null;
  let _context = ${JSON.stringify(context)};
  let _settings = {};
  const _pendingCalls = new Map();

  window.addEventListener("message", function(event) {
    const msg = event.data;
    if (!msg || typeof msg !== "object" || !msg.type) return;

    if (msg.type === "heew:widget:init") {
      if (msg.payload?.context) _context = Object.assign({}, _context, msg.payload.context);
      if (msg.payload?.settings) _settings = msg.payload.settings;
      if (typeof _initCallback === "function") {
        _initCallback({ context: _context, settings: _settings });
      }
    } else if (msg.type === "heew:widget:function_result") {
      const { requestId, status, data, error } = msg.payload || {};
      const pending = _pendingCalls.get(requestId);
      if (pending) {
        _pendingCalls.delete(requestId);
        if (status === "success") {
          pending.resolve(data);
        } else {
          pending.reject(new Error(error || "Ошибка вызова функции"));
        }
      }
    }
  });

  window.HeewExtensionBridge = {
    onInit: function(callback) {
      _initCallback = callback;
      if (_context) {
        callback({ context: _context, settings: _settings });
      }
    },
    getContext: function() {
      return _context;
    },
    getSettings: function() {
      return _settings;
    },
    sendResize: function(height) {
      window.parent.postMessage({
        type: "heew:widget:resize",
        widgetId: _widgetId,
        height: height || Math.max(document.body.scrollHeight, document.documentElement.scrollHeight, 200)
      }, "*");
    },
    showToast: function(message, variant) {
      window.parent.postMessage({
        type: "heew:widget:toast",
        widgetId: _widgetId,
        message: String(message),
        variant: variant || "info"
      }, "*");
    },
    callFunction: function(functionName, payload) {
      return new Promise(function(resolve, reject) {
        const requestId = "req_" + Math.random().toString(36).slice(2) + Date.now();
        _pendingCalls.set(requestId, { resolve: resolve, reject: reject });
        window.parent.postMessage({
          type: "heew:widget:call_function",
          widgetId: _widgetId,
          extensionId: _extensionId,
          requestId: requestId,
          functionName: functionName,
          payload: payload || {}
        }, "*");
      });
    },
    navigate: function(route) {
      window.parent.postMessage({
        type: "heew:widget:navigate",
        widgetId: _widgetId,
        route: String(route)
      }, "*");
    },
    refresh: function() {
      window.parent.postMessage({
        type: "heew:widget:refresh",
        widgetId: _widgetId
      }, "*");
    }
  };

  window.parent.postMessage({
    type: "heew:widget:ready",
    widgetId: _widgetId,
    extensionId: _extensionId
  }, "*");

  window.addEventListener("load", function() {
    window.HeewExtensionBridge.sendResize();
  });
})();
</script>
`;

  // Стили дизайн-системы Heew (Zero-Emoji, строгие токены)
  const themeStyles = `
<style>
:root {
  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --bg-background: #ffffff;
  --bg-card: #f8fafc;
  --text-foreground: #0f172a;
  --text-muted: #64748b;
  --border-color: #e2e8f0;
  --primary: #0284c7;
  --primary-hover: #0369a1;
  --primary-foreground: #ffffff;
  --success: #16a34a;
  --warning: #d97706;
  --danger: #dc2626;
  --radius: 8px;
}
* { box-sizing: border-box; }
body {
  font-family: var(--font-sans);
  color: var(--text-foreground);
  background-color: transparent;
  margin: 0;
  padding: 0;
}
</style>
`;

  let processedHtml = rawHtml;
  if (processedHtml.includes("<head>")) {
    processedHtml = processedHtml.replace("<head>", `<head>${themeStyles}`);
  } else {
    processedHtml = themeStyles + processedHtml;
  }

  if (processedHtml.includes("</body>")) {
    processedHtml = processedHtml.replace("</body>", `${bridgeScript}</body>`);
  } else {
    processedHtml = processedHtml + bridgeScript;
  }

  return {
    html: processedHtml,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'self' data: blob: 'unsafe-inline'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'",
      "X-Frame-Options": "SAMEORIGIN",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache, no-store, must-revalidate",
    },
  };
}

/**
 * Исполнение командного действия расширения
 */
export async function executeExtensionCommandAction(db, {
  clinicId,
  extensionId,
  actionId,
  targetRecordId = null,
  context = {},
  actor = null,
  userPermissions = [],
  allowLocalHttp = false,
}) {
  // 1. Проверяем установку расширения
  const clinicExt = await db.get(
    `SELECT ce.*, pe.manifest_json
     FROM clinic_extensions ce
     JOIN platform_extensions pe ON pe.id = ce.extension_id
     WHERE ce.clinic_id = ? AND ce.extension_id = ? AND ce.status = 'active'`,
    [clinicId, extensionId]
  );
  if (!clinicExt) {
    throw problem(404, "extension_not_installed", `Расширение ${extensionId} не активно в клинике`);
  }

  // 2. Ищем декларацию действия
  const manifest = parseJson(clinicExt.manifest_json, {});
  const actionDecl = (manifest.declarations?.commandActions || []).find((a) => a.id === actionId);
  if (!actionDecl) {
    throw problem(404, "action_not_found", `Командное действие ${actionId} не найдено в расширении ${extensionId}`);
  }

  // 3. Проверяем активность ресурса
  const resource = await db.get(
    `SELECT status FROM clinic_extension_resources
     WHERE clinic_id = ? AND extension_id = ?
       AND resource_type = 'command_action'
       AND resource_id = ?`,
    [clinicId, extensionId, `action_${actionId}`]
  );
  if (resource && resource.status !== "active") {
    throw problem(403, "action_deactivated", `Действие ${actionId} деактивировано`);
  }

  // 4. Проверяем права пользователя
  if (!hasRequiredPermissions(userPermissions, actionDecl.permissionsRequired)) {
    throw problem(403, "forbidden", `Недостаточно прав для выполнения действия ${actionId}`);
  }

  // 5. Выполнение в зависимости от actionType
  if (actionDecl.actionType === "server_function") {
    const fnName = actionDecl.handler?.functionName;
    if (!fnName) {
      throw problem(400, "invalid_action_handler", "Не указана целевая серверная функция");
    }

    const run = await executeServerFunction({
      db,
      clinicId,
      extensionId,
      functionName: fnName,
      trigger: {
        type: "action",
        actionId,
        targetRecordId,
        body: { targetRecordId, ...context },
      },
      actor,
      allowLocalHttp,
    });

    return {
      status: run.status === "success" ? "success" : "failed",
      actionType: "server_function",
      result: run.result,
      error: run.error,
      runId: run.runId || run.id,
      logs: run.logs,
    };
  }

  if (actionDecl.actionType === "open_widget") {
    const widgetId = actionDecl.handler?.widgetId;
    if (!widgetId) {
      throw problem(400, "invalid_action_handler", "Не указан целевой виджет");
    }

    return {
      status: "success",
      actionType: "open_widget",
      openWidget: {
        widgetId,
        extensionId,
        title: actionDecl.title || actionDecl.name,
        targetRecordId,
        modalTitle: actionDecl.handler?.modalTitle || actionDecl.title || actionDecl.name,
        size: actionDecl.handler?.size || "md",
      },
    };
  }

  if (actionDecl.actionType === "link") {
    return {
      status: "success",
      actionType: "link",
      route: actionDecl.handler?.route || actionDecl.handler?.url || "/",
    };
  }

  throw problem(400, "unsupported_action_type", `Неподдерживаемый тип действия ${actionDecl.actionType}`);
}

/**
 * Безопасная отдача статических файлов ассетов расширения с защитой от directory traversal
 */
export async function resolveExtensionAsset(db, { clinicId, extensionId, assetSubpath }) {
  const clinicExt = await db.get(
    "SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ? AND status = 'active'",
    [clinicId, extensionId]
  );
  if (!clinicExt) {
    throw problem(404, "extension_not_installed", `Расширение ${extensionId} не активно в текущей клинике`);
  }

  // Защита от directory traversal
  const normalized = path.normalize(assetSubpath).replace(/^(\.\.(\/|\\|$))+/, "");
  const baseDir = process.env.PROJECT_ROOT || path.resolve(import.meta.dirname, "../..");

  const candidates = [
    path.resolve(baseDir, "extensions", extensionId, normalized),
    path.resolve(baseDir, "extensions/reference-lab", normalized),
  ];

  for (const c of candidates) {
    // Проверка, что путь не выходит за baseDir
    const rel = path.relative(baseDir, c);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      continue;
    }

    try {
      const stat = await fs.stat(c);
      if (stat.isFile()) {
        const ext = path.extname(c).toLowerCase();
        const contentTypes = {
          ".js": "application/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8",
          ".json": "application/json; charset=utf-8",
          ".svg": "image/svg+xml",
          ".png": "image/png",
          ".jpg": "image/jpeg",
          ".jpeg": "image/jpeg",
          ".html": "text/html; charset=utf-8",
        };
        const buffer = await fs.readFile(c);
        return {
          buffer,
          contentType: contentTypes[ext] || "application/octet-stream",
        };
      }
    } catch {
      // Continue to next candidate
    }
  }

  throw problem(404, "asset_not_found", `Ассет ${assetSubpath} не найден`);
}
