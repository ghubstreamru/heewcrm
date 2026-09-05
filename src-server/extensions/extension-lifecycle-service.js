import crypto from "node:crypto";
function problem(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function parseJson(str, fallback = {}) {
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}
import { validateExtensionManifest } from "./extension-validator.js";
import { compareSemver, semverGt, semverGte, semverLt, semverLte } from "./semver-helper.js";
import { executeServerFunction } from "./server-functions-service.js";
import { installExtensionDeclarations } from "./extension-declarations-service.js";
import { installClinicExtension, uninstallClinicExtension } from "./extension-service.js";
import { verifyExtensionSignature } from "./extension-signer.js";

/**
 * Инициализация таблиц версионирования и миграций
 */
export async function initializeExtensionLifecycle(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_extension_versions (
      extension_id TEXT NOT NULL,
      version TEXT NOT NULL,
      manifest_json TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (extension_id, version)
    );

    CREATE TABLE IF NOT EXISTS clinic_extension_migrations (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      extension_id TEXT NOT NULL,
      version TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL CHECK(status IN ('applied', 'failed', 'rolled_back')),
      duration_ms INTEGER,
      error TEXT,
      applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, extension_id, version)
    );

    CREATE INDEX IF NOT EXISTS idx_ext_migrations_lookup
      ON clinic_extension_migrations(clinic_id, extension_id, version);
  `);

  // Добавляем previous_version в clinic_extensions, если отсутствует
  const cols = await db.all("PRAGMA table_info(clinic_extensions)");
  if (!cols.some((c) => c.name === "previous_version")) {
    try {
      await db.run("ALTER TABLE clinic_extensions ADD COLUMN previous_version TEXT");
    } catch {
      // ignore
    }
  }
}

/**
 * Публикация / регистрация новой версии расширения в платформе
 */
export async function publishExtensionVersion(db, manifestOrParams) {
  const manifest = manifestOrParams?.manifest || manifestOrParams;
  const validation = validateExtensionManifest(manifest);
  if (!validation.valid) {
    throw problem(400, "invalid_manifest", `Ошибка валидации манифеста: ${validation.errors.join("; ")}`);
  }

  // Если манифест имеет цифровую подпись, сохраняем оригинальный манифест для сохранения криптографической целостности
  const m = manifest.signature ? manifest : validation.normalizedManifest;

  // 1. Сохраняем в таблицу истории версий
  await db.run(
    `INSERT INTO platform_extension_versions (extension_id, version, manifest_json, created_at)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(extension_id, version) DO UPDATE SET
       manifest_json = excluded.manifest_json`,
    [m.id, m.version, JSON.stringify(m)]
  );

  // 2. Обновляем глобальную запись platform_extensions, если это самая новая версия
  const currentPlatform = await db.get("SELECT version FROM platform_extensions WHERE id = ?", [m.id]);
  const shouldUpdateLatest =
    !currentPlatform ||
    !currentPlatform.version ||
    semverGte(m.version, currentPlatform.version);

  if (shouldUpdateLatest) {
    await db.run(
      `INSERT INTO platform_extensions (id, version, name, description, manifest_json, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(id) DO UPDATE SET
         version = excluded.version,
         name = excluded.name,
         description = excluded.description,
         manifest_json = excluded.manifest_json,
         updated_at = CURRENT_TIMESTAMP`,
      [m.id, m.version, m.name, m.description, JSON.stringify(m)]
    );
  }

  return m;
}

/**
 * Исполнение хука жизненного цикла
 */
async function executeHook(db, { clinicId, extensionId, manifest, hookName, hookContext = {}, actor = null, allowLocalHttp = false }) {
  const hooks = manifest.lifecycleHooks || manifest.declarations?.lifecycleHooks || {};
  const functionName = hooks[hookName];
  if (!functionName) return null;

  try {
    const execution = await executeServerFunction({
      db,
      clinicId,
      extensionId,
      functionName,
      trigger: {
        type: "lifecycle",
        hook: hookName,
        ...hookContext,
      },
      actor,
      allowLocalHttp,
      manifest,
    });

    if (execution.status === "failed" || execution.status === "timed_out") {
      throw new Error(execution.error || `Ошибка исполнения хука ${hookName}`);
    }

    return execution;
  } catch (err) {
    console.error(`[LIFECYCLE_HOOK_ERROR] Hook ${hookName} failed for ${extensionId}:`, err.message);
    throw err;
  }
}

/**
 * Установка расширения с исполнением onInstall хука и фиксацией миграций
 */
export async function installWithLifecycle(db, { clinicId, extensionId, settings = {}, actor = null, allowLocalHttp = false }) {
  // 1. Базовая установка сущностей
  const installResult = await installClinicExtension(db, {
    clinicId,
    extensionId,
    settings,
    actor,
  });

  // Загружаем манифест
  const pkg = await db.get("SELECT manifest_json, version FROM platform_extensions WHERE id = ?", [extensionId]);
  const manifest = parseJson(pkg?.manifest_json, {});

  // Сохраняем версию в platform_extension_versions, если ее там еще нет
  await db.run(
    `INSERT OR IGNORE INTO platform_extension_versions (extension_id, version, manifest_json, created_at)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP)`,
    [extensionId, manifest.version, JSON.stringify(manifest)]
  );

  // 2. Исполняем хук onInstall, если объявлен
  let installHookResult = null;
  const hookDefs = manifest.lifecycleHooks || manifest.declarations?.lifecycleHooks || {};
  if (hookDefs.onInstall) {
    try {
      installHookResult = await executeHook(db, {
        clinicId,
        extensionId,
        manifest,
        hookName: "onInstall",
        hookContext: { event: "install", version: manifest.version },
        actor,
        allowLocalHttp,
      });
    } catch (err) {
      // При сбое onInstall откатываем установку
      await uninstallClinicExtension(db, { clinicId, extensionId, actor });
      throw problem(400, "install_hook_failed", `Сбой хука onInstall: ${err.message}`);
    }
  }

  // 3. Помечаем миграции до текущей версии как примененные (чтобы не повторять при апгрейде)
  const migrations = manifest.migrations || manifest.declarations?.migrations || [];
  for (const m of migrations) {
    if (semverLte(m.version, manifest.version)) {
      await db.run(
        `INSERT INTO clinic_extension_migrations
         (id, clinic_id, extension_id, version, description, status, duration_ms, error, applied_at)
         VALUES (?, ?, ?, ?, ?, 'applied', 0, NULL, CURRENT_TIMESTAMP)
         ON CONFLICT(clinic_id, extension_id, version) DO NOTHING`,
        [crypto.randomUUID(), clinicId, extensionId, m.version, m.description || "Initial install migration"]
      );
    }
  }

  return {
    ...installResult,
    hookResult: installHookResult?.result || null,
  };
}

/**
 * Обновление расширения до целевой версии с исполнением миграций данных
 */
export async function upgradeClinicExtension(db, {
  clinicId,
  extensionId,
  targetVersion = null,
  actor = null,
  allowLocalHttp = false,
}) {
  // 1. Проверяем текущее состояние установки
  const current = await db.get(
    "SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?",
    [clinicId, extensionId]
  );
  if (!current) {
    throw problem(404, "not_installed", "Расширение не установлено в данной клинике");
  }

  // 2. Определяем целевую версию
  let targetPkg;
  if (targetVersion) {
    targetPkg = await db.get(
      "SELECT * FROM platform_extension_versions WHERE extension_id = ? AND version = ?",
      [extensionId, targetVersion]
    );
    if (!targetPkg) {
      // Попробуем из platform_extensions
      const pe = await db.get("SELECT * FROM platform_extensions WHERE id = ? AND version = ?", [extensionId, targetVersion]);
      if (pe) targetPkg = pe;
    }
  } else {
    // Берем последнюю версию из platform_extensions
    targetPkg = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
  }

  if (!targetPkg) {
    throw problem(404, "target_version_not_found", `Целевая версия расширения не найдена`);
  }

  // Проверка статуса модерации целевой версии
  if (targetPkg.review_status && targetPkg.review_status !== "approved") {
    throw problem(
      400,
      "extension_not_approved",
      `Целевая версия расширения не одобрена для установки (текущий статус: ${targetPkg.review_status})`
    );
  }

  const targetManifest = parseJson(targetPkg.manifest_json);

  // Проверка цифровой подписи целевого манифеста
  const sigCheck = await verifyExtensionSignature(targetManifest, db);
  if (!sigCheck.valid) {
    throw problem(
      400,
      "extension_signature_invalid",
      `Целевой пакет расширения поврежден или не подписан доверенным издателем: ${sigCheck.reason}`
    );
  }

  const toVersion = targetManifest.version;
  const fromVersion = current.version;

  if (!semverGt(toVersion, fromVersion)) {
    throw problem(400, "invalid_upgrade_version", `Целевая версия (${toVersion}) должна быть выше текущей (${fromVersion})`);
  }

  // 3. Ищем непримененные миграции между fromVersion и toVersion
  const allMigrations = targetManifest.migrations || targetManifest.declarations?.migrations || [];
  const pendingMigrations = allMigrations.filter((m) =>
    semverGt(m.version, fromVersion) && semverLte(m.version, toVersion)
  ).sort((a, b) => compareSemver(a.version, b.version));

  // 4. Переводим статус в 'updating'
  await db.run(
    "UPDATE clinic_extensions SET status = 'updating', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND extension_id = ?",
    [clinicId, extensionId]
  );

  const appliedMigrationRecords = [];

  // 5. Обновляем декларации расширения (новые объекты, поля, представления, воркфлоу)
  await installExtensionDeclarations(db, {
    clinicId,
    extensionId,
    manifest: targetManifest,
    actor,
  });

  // 6. Последовательно исполняем миграции данных
  for (const m of pendingMigrations) {
    const startTime = Date.now();
    try {
      const execution = await executeServerFunction({
        db,
        clinicId,
        extensionId,
        functionName: m.function,
        trigger: {
          type: "migration",
          version: m.version,
          fromVersion,
          toVersion,
        },
        actor,
        allowLocalHttp,
        manifest: targetManifest,
      });

      const durationMs = Date.now() - startTime;

      if (execution.status === "failed" || execution.status === "timed_out") {
        throw new Error(execution.error || `Ошибка выполнения функции миграции ${m.function}`);
      }

      await db.run(
        `INSERT INTO clinic_extension_migrations
         (id, clinic_id, extension_id, version, description, status, duration_ms, error, applied_at)
         VALUES (?, ?, ?, ?, ?, 'applied', ?, NULL, CURRENT_TIMESTAMP)
         ON CONFLICT(clinic_id, extension_id, version) DO UPDATE SET
           status = 'applied',
           duration_ms = excluded.duration_ms,
           error = NULL,
           applied_at = CURRENT_TIMESTAMP`,
        [crypto.randomUUID(), clinicId, extensionId, m.version, m.description || "", durationMs]
      );

      appliedMigrationRecords.push(m);
    } catch (migErr) {
      const durationMs = Date.now() - startTime;
      console.error(`[MIGRATION_FAILED] Migration to ${m.version} failed:`, migErr.message);

      // Записываем ошибку миграции
      await db.run(
        `INSERT INTO clinic_extension_migrations
         (id, clinic_id, extension_id, version, description, status, duration_ms, error, applied_at)
         VALUES (?, ?, ?, ?, ?, 'failed', ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(clinic_id, extension_id, version) DO UPDATE SET
           status = 'failed',
           duration_ms = excluded.duration_ms,
           error = excluded.error,
           applied_at = CURRENT_TIMESTAMP`,
        [crypto.randomUUID(), clinicId, extensionId, m.version, m.description || "", durationMs, migErr.message]
      );

      // Откат примененных в этом сеансе миграций
      for (const appliedM of [...appliedMigrationRecords].reverse()) {
        if (appliedM.downFunction) {
          try {
            await executeServerFunction({
              db,
              clinicId,
              extensionId,
              functionName: appliedM.downFunction,
              trigger: { type: "migration_rollback", version: appliedM.version },
              actor,
              allowLocalHttp,
              manifest: targetManifest,
            });
          } catch {
            // ignore down error during panic
          }
        }
        await db.run(
          "UPDATE clinic_extension_migrations SET status = 'rolled_back' WHERE clinic_id = ? AND extension_id = ? AND version = ?",
          [clinicId, extensionId, appliedM.version]
        );
      }

      // Восстанавливаем декларации предыдущей версии
      let fromManifest = null;
      const fromPkg = await db.get(
        "SELECT manifest_json FROM platform_extension_versions WHERE extension_id = ? AND version = ?",
        [extensionId, fromVersion]
      );
      if (fromPkg) {
        fromManifest = parseJson(fromPkg.manifest_json);
      } else {
        const pe = await db.get("SELECT manifest_json FROM platform_extensions WHERE id = ?", [extensionId]);
        if (pe) fromManifest = parseJson(pe.manifest_json);
      }
      if (fromManifest) {
        try {
          await installExtensionDeclarations(db, {
            clinicId,
            extensionId,
            manifest: fromManifest,
            actor,
          });
        } catch {
          // ignore
        }
      }

      // Вызываем onRollback хук
      try {
        await executeHook(db, {
          clinicId,
          extensionId,
          manifest: targetManifest,
          hookName: "onRollback",
          hookContext: {
            event: "rollback",
            fromVersion,
            toVersion,
            failedAtVersion: m.version,
            error: migErr.message,
          },
          actor,
          allowLocalHttp,
        });
      } catch {
        // ignore
      }

      // Возвращаем статус в active на исходной версии
      await db.run(
        "UPDATE clinic_extensions SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND extension_id = ?",
        [clinicId, extensionId]
      );

      throw problem(409, "migration_failed", `Сбой миграции данных v${m.version}: ${migErr.message}`);
    }
  }

  // 7. Исполняем хук onUpgrade
  let upgradeHookResult = null;
  try {
    upgradeHookResult = await executeHook(db, {
      clinicId,
      extensionId,
      manifest: targetManifest,
      hookName: "onUpgrade",
      hookContext: { event: "upgrade", fromVersion, toVersion },
      actor,
      allowLocalHttp,
    });
  } catch (hookErr) {
    console.warn(`[WARNING] onUpgrade hook warning: ${hookErr.message}`);
  }

  // 8. Переводим расширение на новую версию
  await db.run(
    `UPDATE clinic_extensions
     SET version = ?, previous_version = ?, status = 'active', updated_at = CURRENT_TIMESTAMP
     WHERE clinic_id = ? AND extension_id = ?`,
    [toVersion, fromVersion, clinicId, extensionId]
  );

  // 9. Фиксация в audit_log
  try {
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'extension_upgrade', 'clinic_extension', ?, ?)`,
      [
        clinicId,
        actor?.accountId || null,
        actor?.membershipId || null,
        extensionId,
        JSON.stringify({ extensionId, fromVersion, toVersion, migrationsApplied: pendingMigrations.length }),
      ]
    );
  } catch {
    // ignore
  }

  return {
    success: true,
    extensionId,
    fromVersion,
    toVersion,
    status: "active",
    migrationsApplied: pendingMigrations.length,
    hookResult: upgradeHookResult?.result || null,
  };
}

/**
 * Откат расширения к предшествующей версии
 */
export async function rollbackClinicExtension(db, {
  clinicId,
  extensionId,
  targetVersion = null,
  actor = null,
  allowLocalHttp = false,
}) {
  const current = await db.get(
    "SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?",
    [clinicId, extensionId]
  );
  if (!current) {
    throw problem(404, "not_installed", "Расширение не установлено в данной клинике");
  }

  const toVersion = targetVersion || current.previous_version;
  if (!toVersion) {
    throw problem(400, "no_rollback_version", "Отсутствует предыдущая версия для отката");
  }

  const fromVersion = current.version;
  if (!semverLt(toVersion, fromVersion)) {
    throw problem(400, "invalid_rollback_version", `Версия отката (${toVersion}) должна быть ниже текущей (${fromVersion})`);
  }

  // Загружаем целевой манифест
  let targetPkg = await db.get(
    "SELECT * FROM platform_extension_versions WHERE extension_id = ? AND version = ?",
    [extensionId, toVersion]
  );
  if (!targetPkg) {
    targetPkg = await db.get("SELECT * FROM platform_extensions WHERE id = ? AND version = ?", [extensionId, toVersion]);
  }
  if (!targetPkg) {
    throw problem(404, "target_version_not_found", `Целевая версия v${toVersion} не найдена в платформе`);
  }

  const targetManifest = parseJson(targetPkg.manifest_json);

  // Текущий манифест для получения списка откатываемых миграций
  const currentPkg = await db.get(
    "SELECT * FROM platform_extension_versions WHERE extension_id = ? AND version = ?",
    [extensionId, fromVersion]
  );
  const currentManifest = parseJson(currentPkg?.manifest_json || "{}", {});

  const currentMigrations = currentManifest.migrations || currentManifest.declarations?.migrations || [];
  const rolledBackMigrations = currentMigrations.filter((m) =>
    semverGt(m.version, toVersion) && semverLte(m.version, fromVersion)
  ).sort((a, b) => compareSemver(b.version, a.version)); // Сортируем в обратном порядке

  // Исполняем downFunction для откатываемых миграций
  for (const m of rolledBackMigrations) {
    if (m.downFunction) {
      try {
        await executeServerFunction({
          db,
          clinicId,
          extensionId,
          functionName: m.downFunction,
          trigger: { type: "migration_rollback", version: m.version, toVersion },
          actor,
          allowLocalHttp,
          manifest: currentManifest,
        });
      } catch (downErr) {
        console.warn(`[ROLLBACK_DOWN_ERROR] Error running ${m.downFunction}:`, downErr.message);
      }
    }
    await db.run(
      "UPDATE clinic_extension_migrations SET status = 'rolled_back' WHERE clinic_id = ? AND extension_id = ? AND version = ?",
      [clinicId, extensionId, m.version]
    );
  }

  // Восстанавливаем манифест и декларации целевой версии
  await installExtensionDeclarations(db, {
    clinicId,
    extensionId,
    manifest: targetManifest,
    actor,
  });

  // Вызываем onRollback хук
  let rollbackHookResult = null;
  try {
    rollbackHookResult = await executeHook(db, {
      clinicId,
      extensionId,
      manifest: targetManifest,
      hookName: "onRollback",
      hookContext: { event: "rollback", fromVersion, toVersion },
      actor,
      allowLocalHttp,
    });
  } catch (hookErr) {
    console.warn(`[WARNING] onRollback hook warning: ${hookErr.message}`);
  }

  // Обновляем версию в базе
  await db.run(
    `UPDATE clinic_extensions
     SET version = ?, previous_version = NULL, status = 'active', updated_at = CURRENT_TIMESTAMP
     WHERE clinic_id = ? AND extension_id = ?`,
    [toVersion, clinicId, extensionId]
  );

  try {
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'extension_rollback', 'clinic_extension', ?, ?)`,
      [
        clinicId,
        actor?.accountId || null,
        actor?.membershipId || null,
        extensionId,
        JSON.stringify({ extensionId, fromVersion, toVersion, migrationsRolledBack: rolledBackMigrations.length }),
      ]
    );
  } catch {
    // ignore
  }

  return {
    success: true,
    extensionId,
    fromVersion,
    toVersion,
    status: "active",
    migrationsRolledBack: rolledBackMigrations.length,
    hookResult: rollbackHookResult?.result || null,
  };
}

/**
 * Деинсталляция расширения с исполнением onUninstall хука
 */
export async function uninstallWithLifecycle(db, {
  clinicId,
  extensionId,
  actor = null,
  allowLocalHttp = false,
}) {
  const current = await db.get(
    "SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?",
    [clinicId, extensionId]
  );
  if (!current) {
    throw problem(404, "not_installed", "Расширение не установлено в данной клинике");
  }

  // Загружаем манифест
  const pkg = await db.get("SELECT manifest_json FROM platform_extensions WHERE id = ?", [extensionId]);
  const manifest = parseJson(pkg?.manifest_json, {});

  // 1. Исполняем onUninstall хук перед удалением
  const hookDefs = manifest.lifecycleHooks || manifest.declarations?.lifecycleHooks || {};
  if (hookDefs.onUninstall) {
    try {
      await executeHook(db, {
        clinicId,
        extensionId,
        manifest,
        hookName: "onUninstall",
        hookContext: { event: "uninstall", version: current.version },
        actor,
        allowLocalHttp,
      });
    } catch (err) {
      console.warn(`[WARNING] onUninstall hook error: ${err.message}`);
    }
  }

  // 2. Деактивируем декларации и удаляем запись установки (Zero-Data-Loss)
  return uninstallClinicExtension(db, {
    clinicId,
    extensionId,
    actor,
  });
}

/**
 * Получение списка миграций и версий расширения для клиники
 */
export async function listExtensionMigrations(db, { clinicId, extensionId }) {
  const current = await db.get(
    "SELECT version, previous_version, status, installed_at, updated_at FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?",
    [clinicId, extensionId]
  );

  const appliedRows = await db.all(
    `SELECT version, description, status, duration_ms, error, applied_at
     FROM clinic_extension_migrations
     WHERE clinic_id = ? AND extension_id = ?
     ORDER BY applied_at DESC`,
    [clinicId, extensionId]
  );

  const versionsRows = await db.all(
    `SELECT version, created_at FROM platform_extension_versions WHERE extension_id = ? ORDER BY created_at DESC`,
    [extensionId]
  );

  // Манифест актуальной версии в платформе
  const latestPkg = await db.get("SELECT version, manifest_json FROM platform_extensions WHERE id = ?", [extensionId]);
  const latestManifest = parseJson(latestPkg?.manifest_json, {});
  const declaredMigrations = latestManifest.migrations || latestManifest.declarations?.migrations || [];

  const appliedSet = new Set(appliedRows.filter((r) => r.status === "applied").map((r) => r.version));
  const pending = declaredMigrations.filter((m) => !appliedSet.has(m.version));

  return {
    extensionId,
    currentVersion: current?.version || null,
    previousVersion: current?.previous_version || null,
    status: current?.status || "not_installed",
    applied: appliedRows,
    pending,
    availableVersions: versionsRows.map((r) => r.version),
    latestVersion: latestPkg?.version || null,
  };
}
