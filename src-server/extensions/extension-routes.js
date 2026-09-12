import {
  listAvailableExtensions,
  getClinicInstalledExtensions,
  updateClinicExtensionSettings,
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
import {
  setExtensionSecret,
  listExtensionSecrets,
  deleteExtensionSecret,
  initiateOAuthAuthorization,
  handleOAuthCallback,
  refreshOAuthConnection,
  disconnectOAuthConnection,
  listOAuthConnections,
} from "./extension-secrets-service.js";
import {
  installWithLifecycle,
  upgradeClinicExtension,
  rollbackClinicExtension,
  uninstallWithLifecycle,
  listExtensionMigrations,
} from "./extension-lifecycle-service.js";
import {
  submitExtensionForReview,
  approveExtensionReview,
  rejectExtensionReview,
  deprecateExtension,
  signCatalogExtension,
  listCatalogExtensions,
} from "./extension-catalog-service.js";
import {
  registerSigningKey,
  revokeSigningKey,
  listSigningKeys,
} from "./extension-signer.js";
import { analyzeExtensionManifest } from "./extension-review-service.js";
import {
  runTestStandSimulation,
  invokeTestStandFunction,
  publishTestStandPackage,
} from "./extension-test-stand-service.js";
import {
  getExtensionPurgeImpact,
  purgePlatformExtension,
} from "./extension-purge-service.js";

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

export function registerExtensionRoutes({ app, db, requireClinicUser, requirePermission, requireSession }) {
  const authGuard = requireSession || requireClinicUser;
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

      const result = await installWithLifecycle(db, {
        clinicId,
        extensionId,
        settings,
        actor,
        allowLocalHttp: process.env.NODE_ENV === "test",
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

      const result = await uninstallWithLifecycle(db, {
        clinicId,
        extensionId,
        actor,
        allowLocalHttp: process.env.NODE_ENV === "test",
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

  // 17. Получение списка секретов расширения (маскированные значения)
  app.get(
    "/api/extensions/:id/secrets",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const secrets = await listExtensionSecrets(db, clinicId, extensionId);
      res.json({ secrets });
    })
  );

  // 18. Установка или обновление значения секрета расширения
  app.put(
    "/api/extensions/:id/secrets/:key",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const secretKey = req.params.key;
      const { value, name, description, isRequired } = req.body || {};

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await setExtensionSecret(db, {
        clinicId,
        extensionId,
        secretKey,
        value,
        name,
        description,
        isRequired,
        actor,
      });

      res.json(result);
    })
  );

  // 19. Удаление значения секрета расширения
  app.delete(
    "/api/extensions/:id/secrets/:key",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const secretKey = req.params.key;

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await deleteExtensionSecret(db, {
        clinicId,
        extensionId,
        secretKey,
        actor,
      });

      res.json(result);
    })
  );

  // 20. Список OAuth-подключений расширения со статусами
  app.get(
    "/api/extensions/:id/oauth/connections",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const connections = await listOAuthConnections(db, clinicId, extensionId);
      res.json({ connections });
    })
  );

  // 21. Инициация авторизации OAuth 2.0 (генерация URL с PKCE и state)
  app.post(
    "/api/extensions/:id/oauth/:connectionId/authorize",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const connectionId = req.params.connectionId;
      const { redirectUri } = req.body || {};

      if (!redirectUri) {
        return res.status(400).json({ error: "Параметр redirectUri обязателен", code: "missing_redirect_uri" });
      }

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await initiateOAuthAuthorization(db, {
        clinicId,
        extensionId,
        connectionId,
        redirectUri,
        actor,
      });

      res.json(result);
    })
  );

  // 22. Обратный вызов (Callback) OAuth 2.0 от внешнего провайдера
  const handleOAuthCallbackRoute = route(async (req, res) => {
    const state = req.query.state || req.body?.state;
    const code = req.query.code || req.body?.code;
    const error = req.query.error || req.body?.error;

    const result = await handleOAuthCallback(db, {
      stateToken: state,
      code,
      error,
      allowLocalHttp: process.env.NODE_ENV === "test",
    });

    // Если запрос пришел из браузера через редирект (GET), отдаем закрывающий скрипт окна/сообщение
    if (req.method === "GET") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.send(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
            <title>Авторизация завершена</title>
            <style>
              body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; background: #fafafa; color: #18181b; }
              .card { background: white; padding: 2rem; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); text-align: center; max-width: 400px; }
              h2 { margin-top: 0; color: #10b981; font-size: 1.25rem; }
              p { color: #71717a; font-size: 0.875rem; margin-bottom: 1.5rem; }
            </style>
          </head>
          <body>
            <div class="card">
              <h2>Авторизация успешно пройдена</h2>
              <p>Подключение активировано. Это окно можно закрыть.</p>
            </div>
            <script>
              if (window.opener) {
                window.opener.postMessage({ type: "heew:oauth:success", connectionId: "${result.connectionId}" }, "*");
                setTimeout(() => window.close(), 1000);
              }
            </script>
          </body>
        </html>
      `);
    }

    res.json(result);
  });

  app.get("/api/extensions/oauth/callback", handleOAuthCallbackRoute);
  app.post("/api/extensions/oauth/callback", handleOAuthCallbackRoute);

  // 23. Отключение и отзыв OAuth-подключения
  app.post(
    "/api/extensions/:id/oauth/:connectionId/disconnect",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const connectionId = req.params.connectionId;

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await disconnectOAuthConnection(db, {
        clinicId,
        extensionId,
        connectionId,
        actor,
      });

      res.json(result);
    })
  );

  // 24. Ручное обновление OAuth-токена
  app.post(
    "/api/extensions/:id/oauth/:connectionId/refresh",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const connectionId = req.params.connectionId;

      const result = await refreshOAuthConnection(db, {
        clinicId,
        extensionId,
        connectionId,
        allowLocalHttp: process.env.NODE_ENV === "test",
      });

      res.json(result);
    })
  );

  // 25. Обновление расширения до новой версии с миграциями
  app.post(
    "/api/extensions/:id/upgrade",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const { targetVersion } = req.body || {};

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await upgradeClinicExtension(db, {
        clinicId,
        extensionId,
        targetVersion,
        actor,
        allowLocalHttp: process.env.NODE_ENV === "test",
      });

      res.json(result);
    })
  );

  // 26. Откат расширения до предшествующей версии
  app.post(
    "/api/extensions/:id/rollback",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;
      const { targetVersion } = req.body || {};

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await rollbackClinicExtension(db, {
        clinicId,
        extensionId,
        targetVersion,
        actor,
        allowLocalHttp: process.env.NODE_ENV === "test",
      });

      res.json(result);
    })
  );

  // 27. Список миграций данных и доступных версий расширения
  app.get(
    "/api/extensions/:id/migrations",
    requireClinicUser,
    requirePermission("clinic_settings.manage"),
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const extensionId = req.params.id;

      const result = await listExtensionMigrations(db, {
        clinicId,
        extensionId,
      });

      res.json(result);
    })
  );

  function requireReviewer(req, res, next) {
    const user = req.currentUser;
    const isAuthorized =
      user?.role === "super_admin" ||
      user?.role === "owner" ||
      user?.role === "clinic_owner" ||
      user?.permissions?.includes("extensions.review") ||
      user?.permissions?.includes("staff.manage");

    if (!isAuthorized) {
      return res.status(403).json({
        error: "Недостаточно прав для модерации и управления каталогом расширений",
        code: "forbidden",
        requiredPermission: "extensions.review",
      });
    }
    next();
  }

  function requireSuperAdmin(req, res, next) {
    if (req.currentUser?.role !== "super_admin") {
      return res.status(403).json({
        error: "Полное удаление расширения доступно только суперадминистратору платформы",
        code: "forbidden",
        requiredRole: "super_admin",
      });
    }
    next();
  }

  function requireExtensionViewer(req, res, next) {
    const user = req.currentUser;
    const isAuthorized =
      user?.role === "super_admin" ||
      user?.role === "owner" ||
      user?.role === "clinic_owner" ||
      user?.permissions?.includes("extensions.view") ||
      user?.permissions?.includes("clinic_settings.manage") ||
      user?.permissions?.includes("extensions.manage") ||
      user?.permissions?.includes("extensions.review");

    if (!isAuthorized) {
      return res.status(403).json({
        error: "Недостаточно прав для просмотра сведений о расширении",
        code: "forbidden",
        requiredPermission: "extensions.view",
      });
    }
    next();
  }

  // 28. Аудит полномочий, деклараций и цифровой подписи расширения
  app.get(
    "/api/extensions/:id/review-permissions",
    authGuard,
    requireExtensionViewer,
    route(async (req, res) => {
      const extensionId = req.params.id;
      const pkg = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
      if (!pkg) {
        return res.status(404).json({
          error: `Расширение «${extensionId}» не найдено в каталоге платформы`,
          code: "extension_not_found",
        });
      }

      let manifest = {};
      try {
        manifest = JSON.parse(pkg.manifest_json);
      } catch {
        manifest = {};
      }

      const analysis = await analyzeExtensionManifest(manifest, db);
      res.json({
        ...analysis,
        reviewStatus: pkg.review_status || "approved",
        isVerifiedPublisher: Boolean(pkg.is_verified_publisher),
      });
    })
  );

  // 29. Глобальный каталог расширений со всеми статусами модерации
  app.get(
    "/api/admin/extensions/catalog",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const { status, search } = req.query;
      const extensions = await listCatalogExtensions(db, { status, search });
      res.json({ extensions });
    })
  );

  // 30. Отправка версии расширения на модерацию
  app.post(
    "/api/admin/extensions/:id/submit-review",
    authGuard,
    route(async (req, res) => {
      const user = req.currentUser;
      const canSubmit =
        user?.role === "super_admin" ||
        user?.role === "owner" ||
        user?.role === "clinic_owner" ||
        user?.permissions?.includes("extensions.manage") ||
        user?.permissions?.includes("clinic_settings.manage") ||
        user?.permissions?.includes("extensions.review");

      if (!canSubmit) {
        return res.status(403).json({
          error: "Недостаточно прав для отправки расширения на ревью",
          code: "forbidden",
        });
      }

      const result = await submitExtensionForReview(db, {
        extensionId: req.params.id,
        version: req.body?.version,
        accountId: user.account_id,
        notes: req.body?.notes || "",
      });

      res.json(result);
    })
  );

  // 31. Одобрение публикации расширения модератором
  app.post(
    "/api/admin/extensions/:id/approve",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const result = await approveExtensionReview(db, {
        extensionId: req.params.id,
        version: req.body?.version,
        accountId: req.currentUser.account_id,
        notes: req.body?.notes || "",
      });

      res.json(result);
    })
  );

  // 32. Отклонение публикации расширения с указанием причины
  app.post(
    "/api/admin/extensions/:id/reject",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const result = await rejectExtensionReview(db, {
        extensionId: req.params.id,
        version: req.body?.version,
        accountId: req.currentUser.account_id,
        rejectionReason: req.body?.rejectionReason,
      });

      res.json(result);
    })
  );

  // 33. Перевод расширения в статус устаревшего (deprecated)
  app.post(
    "/api/admin/extensions/:id/deprecate",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const result = await deprecateExtension(db, {
        extensionId: req.params.id,
        accountId: req.currentUser.account_id,
        reason: req.body?.reason || "",
      });

      res.json(result);
    })
  );

  // 34. Подписание пакета расширения ключом платформы
  app.post(
    "/api/admin/extensions/:id/sign",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const result = await signCatalogExtension(db, {
        extensionId: req.params.id,
        version: req.body?.version,
        privateKeyPem: req.body?.privateKeyPem,
        keyId: req.body?.keyId,
      });

      res.json(result);
    })
  );

  // 35. Список доверенных публичных ключей подписи
  app.get(
    "/api/admin/extensions/signing-keys",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const keys = await listSigningKeys(db);
      res.json({ keys });
    })
  );

  // 36. Регистрация нового доверенного ключа подписи
  app.post(
    "/api/admin/extensions/signing-keys",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const key = await registerSigningKey(db, req.body || {});
      res.status(201).json({ key });
    })
  );

  // 37. Отзыв доверенного ключа подписи
  app.delete(
    "/api/admin/extensions/signing-keys/:keyId",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const result = await revokeSigningKey(db, req.params.keyId);
      res.json(result);
    })
  );

  function requireTestStandUser(req, res, next) {
    const user = req.currentUser;
    const isAuthorized =
      user?.role === "super_admin" ||
      user?.role === "owner" ||
      user?.role === "clinic_owner" ||
      user?.permissions?.includes("extensions.manage") ||
      user?.permissions?.includes("clinic_settings.manage") ||
      user?.permissions?.includes("extensions.review");

    if (!isAuthorized) {
      return res.status(403).json({
        error: "Недостаточно прав для работы с тестовым стендом расширений",
        code: "forbidden",
        requiredPermission: "extensions.manage",
      });
    }
    next();
  }

  // 38. Запуск симуляции расширения в тестовом стенде
  app.post(
    "/api/admin/extensions/test-stand/simulate",
    authGuard,
    requireTestStandUser,
    route(async (req, res) => {
      const { manifest, bundle } = req.body || {};
      const clinicId = req.currentUser.clinic_id || 1;
      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await runTestStandSimulation(db, {
        manifest,
        bundle,
        clinicId,
        actor,
      });

      res.json(result);
    })
  );

  // 39. Интерактивный вызов серверной функции в изолированной песочнице
  app.post(
    "/api/admin/extensions/test-stand/invoke",
    authGuard,
    requireTestStandUser,
    route(async (req, res) => {
      const {
        manifest,
        functionName,
        trigger,
        context,
        payload,
        initialStorage,
        initialRecords,
        secrets,
        connections,
      } = req.body || {};
      const clinicId = req.currentUser.clinic_id || 1;

      const result = await invokeTestStandFunction(db, {
        manifest,
        functionName,
        trigger,
        context,
        payload,
        initialStorage,
        initialRecords,
        secrets,
        connections,
        clinicId,
      });

      res.json(result);
    })
  );

  // 40. Публикация автономного bundle-пакета в каталог платформы
  app.post(
    "/api/admin/extensions/test-stand/publish-package",
    authGuard,
    requireReviewer,
    route(async (req, res) => {
      const { bundle, manifest } = req.body || {};
      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await publishTestStandPackage(db, {
        bundle: bundle || manifest,
        actor,
      });

      res.status(201).json(result);
    })
  );

  // 41. Отчет о последствиях полного удаления пакета (без изменений)
  app.get(
    "/api/admin/extensions/:id/purge-impact",
    authGuard,
    requireSuperAdmin,
    route(async (req, res) => {
      const result = await getExtensionPurgeImpact(db, req.params.id);
      res.json(result);
    })
  );

  // 42. Полное удаление пакета из каталога платформы (только super_admin, с confirm:true)
  app.delete(
    "/api/admin/extensions/:id/purge",
    authGuard,
    requireSuperAdmin,
    route(async (req, res) => {
      const result = await purgePlatformExtension(db, {
        extensionId: req.params.id,
        confirm: req.body?.confirm,
        deleteData: req.body?.deleteData !== false,
        actor: {
          accountId: req.currentUser.account_id,
          membershipId: req.currentUser.id,
        },
      });

      res.json(result);
    })
  );
}


