import { ALL_PERMISSIONS, PERMISSION_GROUPS } from "../permissions/catalog.js";
import { verifyExtensionSignature } from "./extension-signer.js";

// Словарь русских наименований полномочий из каталога
const PERMISSION_LABELS_MAP = new Map(
  PERMISSION_GROUPS.flatMap((g) => g.permissions.map(([code, label]) => [code, label]))
);

// Полномочия критического уровня риска
const HIGH_RISK_PERMISSIONS = new Set([
  "staff.manage",
  "audit.view",
  "billing.payments.refund",
  "billing.advances.manage",
  "schema.manage",
  "clinic_settings.manage",
  "retention.manage",
  "legal_hold.manage",
  "clinic_export.run",
  "workflow.advanced",
  "ai.manage",
  "sensitive_fields.view",
]);

// Полномочия среднего уровня риска
const MEDIUM_RISK_PERMISSIONS = new Set([
  "medical_records.write",
  "medical_records.addenda",
  "medical_templates.manage",
  "appointments.create",
  "appointments.update",
  "appointments.move",
  "appointments.cancel",
  "appointments.edit_completed",
  "appointments.override_schedule",
  "billing.invoices.create",
  "billing.invoices.edit_draft",
  "billing.invoices.issue",
  "billing.invoices.discount",
  "billing.invoices.cancel",
  "billing.payments.create",
  "billing.cash.open",
  "billing.cash.close",
  "clients.manage",
  "clients.merge",
  "pets.manage",
  "pets.transfer",
  "laboratory.order",
  "laboratory.result",
  "laboratory.verify",
  "surgery.manage",
  "surgery.materials",
  "surgery.complete",
  "hospital.admissions.manage",
  "hospital.orders.manage",
  "hospital.execute",
  "hospital.discharge",
  "workflow.manage",
  "api.manage",
  "imports.manage",
]);

/**
 * Комплексный аудит манифеста расширения: проверка прав, деклараций и риска
 */
export async function analyzeExtensionManifest(manifest, db = null) {
  if (!manifest || typeof manifest !== "object") {
    throw Object.assign(new Error("Манифест расширения не передан"), { status: 400, code: "invalid_manifest" });
  }

  // 1. Проверка цифровой подписи
  const sigCheck = await verifyExtensionSignature(manifest, db);

  // 2. Анализ запрашиваемых полномочий
  const requestedPermissions = Array.isArray(manifest.permissions) ? manifest.permissions : [];
  const highRiskItems = [];

  const permissions = requestedPermissions.map((permCode) => {
    const isKnown = ALL_PERMISSIONS.includes(permCode);
    let risk = "low";

    if (!isKnown) {
      risk = "high";
      highRiskItems.push(`Запрос неизвестного или нестандартного полномочия: «${permCode}»`);
    } else if (HIGH_RISK_PERMISSIONS.has(permCode)) {
      risk = "high";
      highRiskItems.push(
        `Запрос административного полномочия высокого уровня риска: «${permCode}» (${PERMISSION_LABELS_MAP.get(permCode) || ""})`
      );
    } else if (MEDIUM_RISK_PERMISSIONS.has(permCode)) {
      risk = "medium";
    }

    return {
      code: permCode,
      label: PERMISSION_LABELS_MAP.get(permCode) || permCode,
      risk,
      isKnown,
    };
  });

  // 3. Анализ деклараций
  const declarations = manifest.declarations || {};
  const customObjects = Array.isArray(declarations.customObjects) ? declarations.customObjects : [];
  const views = Array.isArray(declarations.views) ? declarations.views : [];
  const layouts = Array.isArray(declarations.layouts) ? declarations.layouts : [];
  const serverFunctions = Array.isArray(declarations.serverFunctions) ? declarations.serverFunctions : [];

  const networkAccess = [];
  if (Array.isArray(manifest.networkAccess)) {
    networkAccess.push(...manifest.networkAccess);
  }
  for (const fn of serverFunctions) {
    if (Array.isArray(fn.networkAccess)) {
      networkAccess.push(...fn.networkAccess);
    }
  }
  const uniqueNetworkAccess = Array.from(new Set(networkAccess));

  // Опасные декларации
  if (uniqueNetworkAccess.length > 0 && permissions.some((p) => p.code === "medical_records.write")) {
    highRiskItems.push(
      `Пакет запрашивает запись медицинских карт и доступ к внешним хостам сети: ${uniqueNetworkAccess.join(", ")}`
    );
  }

  const hooks = manifest.lifecycleHooks || declarations.lifecycleHooks || {};
  const hasHooks = Object.keys(hooks).length > 0;
  if (hooks.onUninstall) {
    highRiskItems.push("Пакет объявляет хук деинсталляции onUninstall");
  }

  // 4. Определение итогового уровня риска пакета
  let riskLevel = "low";
  if (highRiskItems.length > 0 || permissions.some((p) => p.risk === "high")) {
    riskLevel = "high";
  } else if (
    permissions.some((p) => p.risk === "medium") ||
    serverFunctions.length > 0 ||
    uniqueNetworkAccess.length > 0
  ) {
    riskLevel = "medium";
  }

  const declarationsSummary = {
    customObjectsCount: customObjects.length,
    viewsCount: views.length,
    layoutsCount: layouts.length,
    serverFunctionsCount: serverFunctions.length,
    hasHooks,
    networkAccess: uniqueNetworkAccess,
  };

  return {
    extensionId: manifest.id,
    version: manifest.version,
    name: manifest.name,
    description: manifest.description,
    riskLevel,
    signature: sigCheck,
    permissions,
    highRiskItems,
    declarationsSummary,
  };
}
