import {
  listAvailableExtensions,
  getClinicInstalledExtensions,
  installClinicExtension,
  updateClinicExtensionSettings,
  uninstallClinicExtension,
  getClinicExtensionResources,
} from "./extension-service.js";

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
}

