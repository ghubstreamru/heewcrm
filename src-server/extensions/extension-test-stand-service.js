import path from "node:path";
import { validateExtensionManifest } from "./extension-validator.js";
import { analyzeExtensionManifest } from "./extension-review-service.js";
import { verifyExtensionSignature } from "./extension-signer.js";
import { createTestHarness } from "./sdk/test-harness.js";
import { publishExtensionVersion } from "./extension-lifecycle-service.js";

function problem(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * Прогон комплексной симуляции расширения в изолированном тестовом стенде
 * @param {object} db - Экземпляр БД CRM
 * @param {object} params
 * @param {object} params.manifest - Манифест расширения
 * @param {object} [params.bundle] - Автономный bundle-пакет со встроенными файлами
 * @param {string} [params.clinicId='test_stand_clinic'] - Тестовая клиника
 * @param {object} [params.actor] - Аккаунт инициатора
 */
export async function runTestStandSimulation(db, { manifest, bundle = null, clinicId = "test_stand_clinic", actor: _actor = null }) {
  if (!manifest || typeof manifest !== "object") {
    throw problem(400, "manifest_required", "Манифест расширения обязателен для запуска симуляции");
  }

  const effectiveManifest = bundle?.manifest || manifest;
  const startTime = Date.now();
  const stages = [];

  const recordStage = (id, name, status, durationMs, details = {}, error = null) => {
    stages.push({
      id,
      name,
      status, // 'passed' | 'warning' | 'failed'
      durationMs,
      details,
      error: error ? String(error).slice(0, 1000) : null,
    });
  };

  // ЭТАП 1: Валидация схемы манифеста
  const t1 = Date.now();
  try {
    const schemaRes = validateExtensionManifest(effectiveManifest);
    if (!schemaRes.valid) {
      recordStage("schema_validation", "Валидация схемы манифеста", "failed", Date.now() - t1, { errors: schemaRes.errors });
    } else {
      recordStage("schema_validation", "Валидация схемы манифеста", "passed", Date.now() - t1, {
        id: effectiveManifest.id,
        version: effectiveManifest.version,
      });
    }
  } catch (err) {
    recordStage("schema_validation", "Валидация схемы манифеста", "failed", Date.now() - t1, {}, err.message);
  }

  // ЭТАП 2: Анализ рисков полномочий и безопасность
  const t2 = Date.now();
  try {
    const review = analyzeExtensionManifest(effectiveManifest);
    const hasHighRisk = review.riskLevel === "high";
    recordStage(
      "permissions_audit",
      "Анализ рисков полномочий",
      hasHighRisk ? "warning" : "passed",
      Date.now() - t2,
      {
        riskLevel: review.riskLevel,
        highRiskItems: review.highRiskItems,
        permissionsCount: (review.permissions || []).length,
      }
    );
  } catch (err) {
    recordStage("permissions_audit", "Анализ рисков полномочий", "failed", Date.now() - t2, {}, err.message);
  }

  // ЭТАП 3: Проверка криптографической подписи
  const t3 = Date.now();
  try {
    const sigCheck = await verifyExtensionSignature(effectiveManifest, db);
    if (sigCheck.valid) {
      recordStage("signature_verification", "Криптографическая подпись Ed25519", "passed", Date.now() - t3, {
        keyId: sigCheck.keyId,
        canonicalDigest: sigCheck.canonicalDigest,
      });
    } else {
      // Для режима разработки/тестового стенда неподписанный манифест считается предупреждением, а поврежденная подпись — ошибкой
      const isMissing = !effectiveManifest.signature;
      recordStage(
        "signature_verification",
        "Криптографическая подпись Ed25519",
        isMissing ? "warning" : "failed",
        Date.now() - t3,
        { reason: sigCheck.reason, isDraft: isMissing }
      );
    }
  } catch (err) {
    recordStage("signature_verification", "Криптографическая подпись Ed25519", "failed", Date.now() - t3, {}, err.message);
  }

  // ЭТАП 4: Проверка деклараций метаданных
  const t4 = Date.now();
  try {
    const decls = effectiveManifest.declarations || {};
    const customObjectsCount = (decls.customObjects || []).length;
    const viewsCount = (decls.views || []).length;
    const layoutsCount = (decls.layouts || []).length;
    const workflowsCount = (decls.workflows || []).length;

    recordStage("declarations_check", "Компиляция деклараций метаданных", "passed", Date.now() - t4, {
      customObjectsCount,
      viewsCount,
      layoutsCount,
      workflowsCount,
    });
  } catch (err) {
    recordStage("declarations_check", "Компиляция деклараций метаданных", "failed", Date.now() - t4, {}, err.message);
  }

  // Создаем изолированный Test Harness для функциональных тестов
  const baseDir = process.env.PROJECT_ROOT || path.resolve(import.meta.dirname, "../..");
  const harness = createTestHarness({
    manifest: effectiveManifest,
    bundle,
    packageDir: effectiveManifest.id ? path.resolve(baseDir, "extensions", effectiveManifest.id) : null,
    clinicId,
    allowLocalHttp: true,
  });

  // ЭТАП 5: Симуляция хука установки onInstall
  const t5 = Date.now();
  try {
    const installHookRes = await harness.runLifecycleHook("onInstall");
    if (installHookRes.status === "failed") {
      recordStage("lifecycle_install", "Хук установки (onInstall)", "failed", Date.now() - t5, {}, installHookRes.error);
    } else {
      recordStage("lifecycle_install", "Хук установки (onInstall)", "passed", Date.now() - t5, {
        skipped: installHookRes.status === "skipped",
        durationMs: installHookRes.durationMs || 0,
      });
    }
  } catch (err) {
    recordStage("lifecycle_install", "Хук установки (onInstall)", "failed", Date.now() - t5, {}, err.message);
  }

  // ЭТАП 6: Тестовые запуски серверных функций
  const t6 = Date.now();
  const funcs = effectiveManifest.declarations?.serverFunctions || [];
  const functionTestResults = [];
  let functionsPassed = true;

  for (const f of funcs) {
    if (f.trigger === "lifecycle") continue;
    try {
      const res = await harness.invokeFunction(f.name, {
        trigger: { type: f.trigger || "manual", testStand: true },
        payload: { simulated: true, timestamp: new Date().toISOString() },
      });

      functionTestResults.push({
        name: f.name,
        trigger: f.trigger,
        status: res.status,
        durationMs: res.durationMs,
        error: res.error || null,
      });

      if (res.status === "failed" || res.status === "timed_out") {
        functionsPassed = false;
      }
    } catch (err) {
      functionTestResults.push({
        name: f.name,
        trigger: f.trigger,
        status: "failed",
        durationMs: 0,
        error: err.message,
      });
      functionsPassed = false;
    }
  }

  recordStage(
    "functions_execution",
    "Тестирование серверных функций",
    functionsPassed ? "passed" : "failed",
    Date.now() - t6,
    { testedCount: functionTestResults.length, results: functionTestResults }
  );

  // ЭТАП 7: Симуляция миграций данных
  const t7 = Date.now();
  const migrations = effectiveManifest.migrations || effectiveManifest.declarations?.migrations || [];
  let migrationsPassed = true;
  const migrationResults = [];

  for (const m of migrations) {
    try {
      const upRes = await harness.runMigration(m.version, "up");
      const downRes = m.downFunction ? await harness.runMigration(m.version, "down") : { status: "skipped" };

      migrationResults.push({
        version: m.version,
        upStatus: upRes.status,
        downStatus: downRes.status,
      });

      if (upRes.status === "failed" || downRes.status === "failed") {
        migrationsPassed = false;
      }
    } catch (err) {
      migrationResults.push({
        version: m.version,
        upStatus: "failed",
        error: err.message,
      });
      migrationsPassed = false;
    }
  }

  recordStage(
    "migrations_simulation",
    "Симуляция миграций данных (Up / Down)",
    migrationsPassed ? "passed" : "failed",
    Date.now() - t7,
    { migrationsCount: migrations.length, results: migrationResults }
  );

  // ЭТАП 8: Симуляция хука деинсталляции onUninstall
  const t8 = Date.now();
  try {
    const uninstallHookRes = await harness.runLifecycleHook("onUninstall");
    if (uninstallHookRes.status === "failed") {
      recordStage("lifecycle_uninstall", "Хук деинсталляции (onUninstall)", "failed", Date.now() - t8, {}, uninstallHookRes.error);
    } else {
      recordStage("lifecycle_uninstall", "Хук деинсталляции (onUninstall)", "passed", Date.now() - t8, {
        skipped: uninstallHookRes.status === "skipped",
        durationMs: uninstallHookRes.durationMs || 0,
      });
    }
  } catch (err) {
    recordStage("lifecycle_uninstall", "Хук деинсталляции (onUninstall)", "failed", Date.now() - t8, {}, err.message);
  }

  // Итоговый подсчет
  const passedCount = stages.filter((s) => s.status === "passed").length;
  const warningCount = stages.filter((s) => s.status === "warning").length;
  const failedCount = stages.filter((s) => s.status === "failed").length;
  const overallSuccess = failedCount === 0;

  let recommendation = "Пакет успешно протестирован и готов к модерации и установке";
  if (failedCount > 0) {
    recommendation = `Обнаружено ${failedCount} критических ошибок. Исправьте замечания перед отправкой в каталог.`;
  } else if (warningCount > 0) {
    recommendation = "Тесты пройдены с предупреждениями. Рекомендуется проверить цифровую подпись и риски.";
  }

  return {
    success: overallSuccess,
    durationMs: Date.now() - startTime,
    summary: {
      totalStages: stages.length,
      passed: passedCount,
      warnings: warningCount,
      failed: failedCount,
    },
    recommendation,
    stages,
  };
}

/**
 * Интерактивный вызов конкретной серверной функции в изолированной песочнице
 */
export async function invokeTestStandFunction(db, {
  manifest,
  functionName,
  trigger = { type: "manual" },
  context = {},
  payload = null,
  initialStorage = {},
  initialRecords = {},
  secrets = {},
  connections = {},
  clinicId = "test_stand_clinic",
}) {
  if (!manifest || !functionName) {
    throw problem(400, "invalid_params", "Манифест и имя функции обязательны для выполнения");
  }

  const baseDir = process.env.PROJECT_ROOT || path.resolve(import.meta.dirname, "../..");
  const harness = createTestHarness({
    manifest,
    packageDir: manifest.id ? path.resolve(baseDir, "extensions", manifest.id) : null,
    clinicId,
    initialStorage,
    initialRecords,
    secrets,
    connections,
    allowLocalHttp: true,
  });

  const startTime = Date.now();
  const execution = await harness.invokeFunction(functionName, {
    trigger,
    context,
    payload,
  });

  const finalStorage = harness.getStorage();
  const finalRecords = harness.getAllRecords();

  return {
    status: execution.status,
    result: execution.result,
    error: execution.error || null,
    durationMs: execution.durationMs,
    totalDurationMs: Date.now() - startTime,
    logs: execution.logs || [],
    storage: finalStorage,
    records: finalRecords,
  };
}

/**
 * Публикация автономного bundle-пакета в каталог платформы
 */
export async function publishTestStandPackage(db, { bundle, actor = null }) {
  if (!bundle || typeof bundle !== "object") {
    throw problem(400, "invalid_bundle", "Некорректный формат пакета расширения");
  }

  const manifest = bundle.manifest || bundle;
  return await publishExtensionVersion(db, {
    manifest,
    actor,
  });
}
