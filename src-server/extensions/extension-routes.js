import {
  listAvailableExtensions,
  getClinicInstalledExtensions,
  installClinicExtension,
  updateClinicExtensionSettings,
  uninstallClinicExtension,
  getClinicExtensionResources,
  invokeHttpFunction,
  executeServerFunction,
  getClinicFunctionRuns,
  getClinicFunctionRunById,
} from "./extension-service.js";
import {
  getClinicExtensionWidgets,
  getClinicExtensionActions,
  renderWidgetHtml,
  executeExtensionCommandAction,
  resolveExtensionAsset,
} from "./extension-ui-service.js";

function route(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (error?.status && error?.code) {
        return res.status(error.status).json({ error: error.message, code: error.code });
      }
      next(error);
    }
  };
}

export function registerExtensionRoutes({ app, db, requireClinicUser, requirePermission }) {
  // 1. Каталог доступных для установки расширений
  app.get(
    "/api/extensions/available",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensions = await listAvailableExtensions(db, clinicId);
      res.json({ extensions });
    })
  );

  // 2. Список установленных в текущей клинике расширений
  app.get(
    "/api/extensions/installed",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const installed = await getClinicInstalledExtensions(db, clinicId);
      res.json({ installed });
    })
  );

  // 3. Установка расширения в клинику
  app.post(
    "/api/extensions/:id/install",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const { settings } = req.body || {};

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await installClinicExtension(db, {
        clinicId,
        extensionId,
        settings,
        actor,
      });

      res.status(201).json(result);
    })
  );

  // 4. Обновление параметров и ключей установленного расширения
  app.put(
    "/api/extensions/:id/settings",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const { settings } = req.body || {};

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await updateClinicExtensionSettings(db, {
        clinicId,
        extensionId,
        settings,
        actor,
      });

      res.json(result);
    })
  );

  // 5. Отзыв / деинсталляция расширения
  app.post(
    "/api/extensions/:id/uninstall",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await uninstallClinicExtension(db, {
        clinicId,
        extensionId,
        actor,
      });

      res.json(result);
    })
  );

  // 6. Список зарегистрированных ресурсов расширения в клинике
  app.get(
    "/api/extensions/:id/resources",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const resources = await getClinicExtensionResources(db, clinicId, extensionId);
      res.json({ resources });
    })
  );

  // 7. Вызов серверной функции расширения по HTTP-триггеру
  app.post(
    "/api/extensions/:id/functions/:functionName/invoke",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const functionName = req.params.functionName;

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const run = await invokeHttpFunction(db, {
        clinicId,
        extensionId,
        functionName,
        method: "POST",
        path: req.path,
        query: req.query,
        headers: req.headers,
        body: req.body || {},
        actor,
        allowLocalHttp: process.env.NODE_ENV === "test",
      });

      res.status(run.status === "success" ? 200 : 400).json(run);
    })
  );

  // 8. Ручной триггер регламентной функции (Schedule Trigger)
  app.post(
    "/api/extensions/:id/functions/:functionName/trigger-schedule",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const functionName = req.params.functionName;

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const run = await executeServerFunction({
        db,
        clinicId,
        extensionId,
        functionName,
        trigger: {
          type: "schedule",
          cron: "manual",
          scheduledAt: new Date().toISOString(),
        },
        actor,
        allowLocalHttp: process.env.NODE_ENV === "test",
      });

      res.status(run.status === "success" ? 200 : 400).json(run);
    })
  );

  // 9. Входящий публичный вебхук для партнерских сервисов (например, внешней лаборатории)
  app.post(
    "/api/extensions/webhooks/:id/:functionName",
    route(async (req, res) => {
      const extensionId = req.params.id;
      const functionName = req.params.functionName;

      // Определение целевой клиники из query, заголовка или тела
      const rawClinicId = req.query.clinicId || req.headers["x-clinic-id"] || req.body?.clinicId;
      const clinicId = Number(rawClinicId);
      if (!clinicId || isNaN(clinicId)) {
        return res.status(400).json({ error: "Параметр clinicId обязателен для обработки вебхука", code: "missing_clinic_id" });
      }

      const run = await invokeHttpFunction(db, {
        clinicId,
        extensionId,
        functionName,
        method: "POST",
        path: req.path,
        query: req.query,
        headers: req.headers,
        body: req.body || {},
        allowLocalHttp: process.env.NODE_ENV === "test",
      });

      res.status(run.status === "success" ? 200 : 400).json(run);
    })
  );

  // 10. Журнал запусков серверных функций расширения
  app.get(
    "/api/extensions/:id/functions/runs",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const functionName = req.query.functionName || null;
      const limit = Number(req.query.limit) || 50;
      const offset = Number(req.query.offset) || 0;

      const runs = await getClinicFunctionRuns(db, {
        clinicId,
        extensionId,
        functionName,
        limit,
        offset,
      });

      res.json({ runs });
    })
  );

  // 11. Детали конкретного запуска функции с логами
  app.get(
    "/api/extensions/:id/functions/runs/:runId",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const runId = req.params.runId;

      const run = await getClinicFunctionRunById(db, {
        clinicId,
        runId,
      });

      if (!run) {
        return res.status(404).json({ error: "Запуск функции не найден", code: "run_not_found" });
      }

      res.json({ run });
    })
  );

  // 12. Список доступных UI-виджетов расширений
  app.get(
    "/api/extensions/widgets",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const { target, targetObject } = req.query;
      const userPermissions = req.currentUser.permissions || [];

      const widgets = await getClinicExtensionWidgets(db, {
        clinicId,
        target: target || null,
        targetObject: targetObject || null,
        userPermissions,
      });

      res.json({ widgets });
    })
  );

  // 13. Список доступных командных действий расширений
  app.get(
    "/api/extensions/actions",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const { target, targetObject } = req.query;
      const userPermissions = req.currentUser.permissions || [];

      const actions = await getClinicExtensionActions(db, {
        clinicId,
        target: target || null,
        targetObject: targetObject || null,
        userPermissions,
      });

      res.json({ actions });
    })
  );

  // 14. Отрендеренный изолированный sandboxed iframe фрейм виджета
  app.get(
    "/api/extensions/:id/widgets/:widgetId/frame",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const widgetId = req.params.widgetId;
      const userPermissions = req.currentUser.permissions || [];
      const context = {
        clinicId,
        recordId: req.query.recordId || null,
        objectCode: req.query.objectCode || null,
        userId: req.currentUser.id,
        userRole: req.currentUser.role,
      };

      const result = await renderWidgetHtml(db, {
        clinicId,
        extensionId,
        widgetId,
        userPermissions,
        context,
      });

      for (const [header, val] of Object.entries(result.headers)) {
        res.setHeader(header, val);
      }
      res.send(result.html);
    })
  );

  // 15. Выполнение командного действия расширения
  app.post(
    "/api/extensions/:id/actions/:actionId/execute",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const actionId = req.params.actionId;
      const { targetRecordId, context } = req.body || {};
      const userPermissions = req.currentUser.permissions || [];

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await executeExtensionCommandAction(db, {
        clinicId,
        extensionId,
        actionId,
        targetRecordId: targetRecordId || null,
        context: context || {},
        actor,
        userPermissions,
        allowLocalHttp: process.env.NODE_ENV === "test",
      });

      res.status(result.status === "success" ? 200 : 400).json(result);
    })
  );

  // 16. Безопасная раздача статических файлов ассетов расширения
  app.get(
    "/api/extensions/:id/assets/*assetPath",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const assetSubpath = req.params.assetPath || req.params[0];

      const asset = await resolveExtensionAsset(db, {
        clinicId,
        extensionId,
        assetSubpath,
      });

      res.setHeader("Content-Type", asset.contentType);
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.send(asset.buffer);
    })
  );
}

