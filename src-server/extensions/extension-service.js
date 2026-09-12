import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  initializeExtensionResources,
  installExtensionDeclarations,
  uninstallExtensionDeclarations,
  getClinicExtensionResources,
} from "./extension-declarations-service.js";
import {
  initializeServerFunctions,
  invokeHttpFunction,
  executeServerFunction,
  dispatchExtensionRecordEvent,
  dispatchScheduledExtensionFunctions,
  getClinicFunctionRuns,
  getClinicFunctionRunById,
} from "./server-functions-service.js";
import {
  initializeExtensionSecretsVault,
  setExtensionSecret,
  getExtensionSecretValue,
  listExtensionSecrets,
  deleteExtensionSecret,
  initiateOAuthAuthorization,
  handleOAuthCallback,
  getValidOAuthConnection,
  refreshOAuthConnection,
  disconnectOAuthConnection,
  listOAuthConnections,
} from "./extension-secrets-service.js";
import {
  initializeExtensionLifecycle,
  installWithLifecycle,
  upgradeClinicExtension,
  rollbackClinicExtension,
  uninstallWithLifecycle,
  listExtensionMigrations,
  publishExtensionVersion,
} from "./extension-lifecycle-service.js";
import {
  initializeSigningKeysTable,
  signExtensionManifest,
  verifyExtensionSignature,
  registerSigningKey,
  revokeSigningKey,
  listSigningKeys,
} from "./extension-signer.js";
import {
  initializeExtensionCatalog,
  submitExtensionForReview,
  approveExtensionReview,
  rejectExtensionReview,
  deprecateExtension,
  signCatalogExtension,
  listCatalogExtensions,
} from "./extension-catalog-service.js";
import { analyzeExtensionManifest } from "./extension-review-service.js";

export {
  initializeExtensionLifecycle,
  installWithLifecycle,
  upgradeClinicExtension,
  rollbackClinicExtension,
  uninstallWithLifecycle,
  listExtensionMigrations,
  publishExtensionVersion,
  initializeSigningKeysTable,
  signExtensionManifest,
  verifyExtensionSignature,
  registerSigningKey,
  revokeSigningKey,
  listSigningKeys,
  initializeExtensionCatalog,
  submitExtensionForReview,
  approveExtensionReview,
  rejectExtensionReview,
  deprecateExtension,
  signCatalogExtension,
  listCatalogExtensions,
  analyzeExtensionManifest,
};

function parseJson(str, fallback = {}) {
  try {
    return JSON.parse(str);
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

// Ключ шифрования секретов настроек расширений (AES-256-GCM)
function getMasterSecret() {
  const secret = process.env.HEEW_EXTENSION_SECRET || process.env.COOKIE_SECRET || "heew_master_default_extension_encryption_key_32";
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptExtensionSettings(settingsObj) {
  if (!settingsObj || typeof settingsObj !== "object") return "";
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getMasterSecret(), iv);
  const jsonStr = JSON.stringify(settingsObj);
  const encrypted = Buffer.concat([cipher.update(jsonStr, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptExtensionSettings(encryptedStr) {
  if (!encryptedStr || typeof encryptedStr !== "string") return {};
  const [version, ivStr, tagStr, payloadStr] = encryptedStr.split(".");
  if (version !== "v1" || !payloadStr) return {};
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", getMasterSecret(), Buffer.from(ivStr, "base64url"));
    decipher.setAuthTag(Buffer.from(tagStr, "base64url"));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(payloadStr, "base64url")), decipher.final()]);
    return JSON.parse(decrypted.toString("utf8"));
  } catch {
    return {};
  }
}

/**
 * Маскирует секретные поля в настройках (например, api_key -> "••••••••abcd")
 */
export function maskSettings(settingsObj, schemaProperties = {}) {
  if (!settingsObj) return {};
  const masked = { ...settingsObj };
  for (const [key, val] of Object.entries(masked)) {
    const propSchema = schemaProperties[key];
    const isSecret = propSchema?.secret === true || /key|secret|token|password/i.test(key);
    if (isSecret && typeof val === "string" && val.length > 0) {
      masked[key] = val.length > 4 ? "•".repeat(val.length - 4) + val.slice(-4) : "••••";
    }
  }
  return masked;
}

/**
 * Инициализация схемы БД платформы расширений
 */
export async function initializeExtensionPlatform(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_extensions (
      id TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      manifest_json TEXT NOT NULL,
      is_official INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS clinic_extensions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      extension_id TEXT NOT NULL REFERENCES platform_extensions(id) ON DELETE RESTRICT,
      version TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('active', 'disabled', 'updating')) DEFAULT 'active',
      settings_encrypted TEXT NOT NULL DEFAULT '',
      installed_by_account_id INTEGER,
      installed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, extension_id)
    );

    CREATE INDEX IF NOT EXISTS idx_clinic_extensions_lookup ON clinic_extensions(clinic_id, status);
  `);

  await initializeExtensionResources(db);
  await initializeServerFunctions(db);
  await initializeExtensionSecretsVault(db);
  await initializeExtensionLifecycle(db);
  await initializeExtensionCatalog(db);

  // Автоматическая регистрация эталонного манифеста лаборатории только по явному флагу.
  // По умолчанию выключено, чтобы удаленные тестовые пакеты не возвращались при рестарте.
  // Тестовый стенд включает флаг HEEW_SEED_REFERENCE_EXTENSIONS=1 (см. scripts/r1-extension-audit.mjs).
  if (process.env.HEEW_SEED_REFERENCE_EXTENSIONS === "1") {
    try {
      const baseDir = process.env.PROJECT_ROOT || path.resolve(import.meta.dirname, "../..");
      const referenceManifestPath = path.resolve(baseDir, "extensions/reference-lab/heew-extension.json");
      const rawContent = await fs.readFile(referenceManifestPath, "utf8");
      const parsed = JSON.parse(rawContent);
      await registerPlatformExtension(db, parsed);
    } catch (err) {
      console.error("[WARNING] Could not load reference manifest:", err.message);
    }
  }
}

/**
 * Регистрация пакета расширения в глобальном каталоге платформы
 */
export async function registerPlatformExtension(db, manifest) {
  return publishExtensionVersion(db, manifest);
}

/**
 * Список доступных в платформе расширений со статусом установки для конкретной клиники (только одобренные)
 */
export async function listAvailableExtensions(db, clinicId) {
  const allPlatform = await db.all(
    "SELECT * FROM platform_extensions WHERE review_status = 'approved' OR review_status IS NULL ORDER BY is_official DESC, name ASC"
  );
  const installed = await db.all("SELECT extension_id, version, status, installed_at FROM clinic_extensions WHERE clinic_id = ?", [clinicId]);
  const installedMap = new Map(installed.map((item) => [item.extension_id, item]));

  return allPlatform.map((pkg) => {
    const inst = installedMap.get(pkg.id);
    const manifest = parseJson(pkg.manifest_json);
    return {
      id: pkg.id,
      version: pkg.version,
      name: pkg.name,
      description: pkg.description,
      isOfficial: Boolean(pkg.is_official),
      reviewStatus: pkg.review_status || "approved",
      isVerifiedPublisher: Boolean(pkg.is_verified_publisher),
      signature: manifest.signature || null,
      manifest,
      isInstalled: Boolean(inst),
      installedStatus: inst?.status || null,
      installedVersion: inst?.version || null,
      installedAt: inst?.installed_at || null,
    };
  });
}

/**
 * Список установленных в клинике расширений с маскированными настройками
 */
export async function getClinicInstalledExtensions(db, clinicId) {
  const rows = await db.all(
    `SELECT ce.*, pe.name AS extension_name, pe.description AS extension_description, pe.manifest_json
     FROM clinic_extensions ce
     JOIN platform_extensions pe ON pe.id = ce.extension_id
     WHERE ce.clinic_id = ?
     ORDER BY ce.installed_at DESC`,
    [clinicId]
  );

  return rows.map((r) => {
    const manifest = parseJson(r.manifest_json);
    const decrypted = decryptExtensionSettings(r.settings_encrypted);
    const schemaProps = manifest.declarations?.settingsSchema?.properties || {};
    const masked = maskSettings(decrypted, schemaProps);

    return {
      id: r.id,
      clinicId: r.clinic_id,
      extensionId: r.extension_id,
      extensionName: r.extension_name,
      extensionDescription: r.extension_description,
      version: r.version,
      status: r.status,
      settings: masked,
      manifest,
      installedAt: r.installed_at,
      updatedAt: r.updated_at,
    };
  });
}

/**
 * Установка расширения в тенант клиники
 */
export async function installClinicExtension(db, { clinicId, extensionId, settings = {}, actor = null }) {
  const pkg = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
  if (!pkg) {
    throw problem(404, "extension_not_found", `Расширение «${extensionId}» не найдено в каталоге платформы`);
  }

  // Проверка статуса модерации (только approved)
  if (pkg.review_status && pkg.review_status !== "approved") {
    throw problem(
      400,
      "extension_not_approved",
      `Расширение «${pkg.name || extensionId}» не одобрено для установки (текущий статус: ${pkg.review_status})`
    );
  }

  // Проверка криптографической подписи пакета
  const manifest = parseJson(pkg.manifest_json);
  const sigCheck = await verifyExtensionSignature(manifest, db);
  if (!sigCheck.valid) {
    throw problem(
      400,
      "extension_signature_invalid",
      `Пакет расширения поврежден или не подписан доверенным издателем: ${sigCheck.reason}`
    );
  }

  const encrypted = encryptExtensionSettings(settings);
  const installId = `inst_${crypto.randomUUID()}`;

  await db.run(
    `INSERT INTO clinic_extensions (
       id, clinic_id, extension_id, version, status, settings_encrypted, installed_by_account_id, installed_at, updated_at
     ) VALUES (?, ?, ?, ?, 'active', ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT(clinic_id, extension_id) DO UPDATE SET
       status = 'active',
       version = excluded.version,
       settings_encrypted = excluded.settings_encrypted,
       updated_at = CURRENT_TIMESTAMP`,
    [installId, clinicId, extensionId, pkg.version, encrypted, actor?.accountId || null]
  );

  // Установка и регистрация метаданных/деклараций расширения
  const installedResources = await installExtensionDeclarations(db, {
    clinicId,
    extensionId,
    manifest,
    actor,
  });

  // Фиксация в audit_log
  try {
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'extension_install', 'clinic_extension', ?, ?)`,
      [
        clinicId,
        actor?.accountId || null,
        actor?.membershipId || null,
        extensionId,
        JSON.stringify({ extensionId, version: pkg.version, resourcesCount: installedResources.length }),
      ]
    );
  } catch {
    // Игнорируем аудит при отсутствии таблицы
  }

  return {
    success: true,
    extensionId,
    version: pkg.version,
    status: "active",
    resources: installedResources,
  };
}

/**
 * Обновление настроек установленного расширения
 */
export async function updateClinicExtensionSettings(db, { clinicId, extensionId, settings = {}, actor = null }) {
  const current = await db.get("SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?", [clinicId, extensionId]);
  if (!current) {
    throw problem(404, "not_installed", "Расширение не установлено в данной клинике");
  }

  // Слияние существующих расшифрованных настроек с новыми значениями
  const existingDecrypted = decryptExtensionSettings(current.settings_encrypted);
  const mergedSettings = { ...existingDecrypted };

  for (const [key, val] of Object.entries(settings)) {
    // Если секрет не был изменен (передан маскированным), оставляем прежнее значение
    if (typeof val === "string" && val.startsWith("••••")) continue;
    mergedSettings[key] = val;
  }

  const encrypted = encryptExtensionSettings(mergedSettings);

  await db.run(
    "UPDATE clinic_extensions SET settings_encrypted = ?, updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND extension_id = ?",
    [encrypted, clinicId, extensionId]
  );

  try {
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'extension_settings_update', 'clinic_extension', ?, ?)`,
      [clinicId, actor?.accountId || null, actor?.membershipId || null, extensionId, JSON.stringify({ extensionId })]
    );
  } catch {
    // ignore
  }

  return { success: true, extensionId };
}

/**
 * Удаление / отзыв расширения из клиники
 */
export async function uninstallClinicExtension(db, { clinicId, extensionId, actor = null }) {
  const current = await db.get("SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?", [clinicId, extensionId]);
  if (!current) {
    throw problem(404, "not_installed", "Расширение не установлено в данной клинике");
  }

  // Безопасная деактивация созданных деклараций (Zero-Data-Loss: данные не удаляются)
  await uninstallExtensionDeclarations(db, {
    clinicId,
    extensionId,
    actor,
  });

  await db.run("DELETE FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?", [clinicId, extensionId]);

  try {
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'extension_uninstall', 'clinic_extension', ?, ?)`,
      [clinicId, actor?.accountId || null, actor?.membershipId || null, extensionId, JSON.stringify({ extensionId })]
    );
  } catch {
    // ignore
  }

  return { success: true, extensionId, uninstalled: true };
}

export {
  getClinicExtensionResources,
  invokeHttpFunction,
  executeServerFunction,
  dispatchExtensionRecordEvent,
  dispatchScheduledExtensionFunctions,
  getClinicFunctionRuns,
  getClinicFunctionRunById,
  initializeExtensionSecretsVault,
  setExtensionSecret,
  getExtensionSecretValue,
  listExtensionSecrets,
  deleteExtensionSecret,
  initiateOAuthAuthorization,
  handleOAuthCallback,
  getValidOAuthConnection,
  refreshOAuthConnection,
  disconnectOAuthConnection,
  listOAuthConnections,
};
