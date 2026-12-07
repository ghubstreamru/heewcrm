import express from "express";
import crypto from "crypto";
import path from "node:path";
import { createReadStream } from "node:fs";
import { chmod, mkdir, stat, writeFile } from "node:fs/promises";
import bcrypt from "bcryptjs";
import sanitizeHtml from "sanitize-html";
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";
import Fuse from "fuse.js";
import { openDatabase } from "./src-server/db/connection.js";
import { withTransaction } from "./src-server/db/transactions.js";
import { apiErrorHandler } from "./src-server/middleware/errors.js";
import { createRoleGuards } from "./src-server/middleware/permissions.js";
import { createSameOriginMiddleware } from "./src-server/middleware/same-origin.js";
import { initMangoSchema, registerMangoRoutes } from "./src-server/integrations/mango.js";
import { initUnisenderSchema, registerUnisenderRoutes } from "./src-server/integrations/unisender.js";
import {
  createImportJobService,
  initializeImportJobs,
} from "./src-server/imports/import-jobs.js";
import {
  createPublicApiService,
  initializePublicApi,
  registerPublicApiRoutes,
} from "./src-server/public-api/public-api.js";
import {
  initializeMetadataFeatureFlags,
  loadMetadataFeatureFlags,
  validateMetadataFeatureFlagTransition,
} from "./src-server/features/metadata-flags.js";
import {
  initializeObjectDefinitions,
  initializeSystemObjectDefinitions,
  installSystemObjectDefinitions,
} from "./src-server/metadata/object-definitions.js";
import {
  initializeFieldDefinitions,
  initializeSystemFieldDefinitions,
  installSystemFieldDefinitions,
} from "./src-server/metadata/field-definitions.js";
import { initializeMetadataSecurityAudit } from "./src-server/metadata/security-audit.js";
import {
  backfillClientCustomFields,
  createMigratedClientField,
  destroyMigratedClientField,
  getMigratedClientValues,
  initializeClientFieldMigration,
  listMigratedClientFields,
  markClientFieldMigrationSwitched,
  reconcileClientCustomFields,
  updateMigratedClientField,
  validateMigratedClientValues,
  writeMigratedClientValues,
} from "./src-server/metadata/client-field-migration.js";
import {
  createRelationRegistry,
  initializeRelationDefinitions,
  installClientManagerRelation,
} from "./src-server/metadata/relations.js";
import {
  createViewDefinitionRegistry,
  initializeViewDefinitions,
  migrateLegacyViewPreferences,
} from "./src-server/metadata/view-definitions.js";
import {
  createLayoutDefinitionRegistry,
  initializeLayoutDefinitions,
  installSystemLayouts,
} from "./src-server/metadata/layout-definitions.js";
import {
  createCustomObjectService,
  initializeCustomObjects,
} from "./src-server/metadata/custom-objects.js";
import {
  createWorkflowDefinitionService,
  initializeWorkflowDefinitions,
} from "./src-server/workflows/workflow-definitions.js";
import {
  createWorkflowEngine,
  initializeWorkflowEngine,
} from "./src-server/workflows/workflow-engine.js";
import { workflowRecipeCatalog } from "./src-server/workflows/workflow-recipes.js";
import { createAiPlatform, initializeAiPlatform } from "./src-server/ai/platform.js";
import {
  getPlatformOverview,
  listClinics,
  getClinicDetails,
  updateClinic,
  getSystemHealth,
  listAuditLogs,
  listWorkflowRuns,
  retryWorkflowRun,
  listImportJobs,
  listWebhookDeliveries,
  retryWebhookDelivery,
  getClinicAiDetails,
  updateClinicAiSettings,
  topupClinicAiCredits,
  sanitizeForeignKeysInDb,
} from "./src-server/admin/admin-service.js";
import {
  getWorkersStatus,
  runWorker,
  runAllMaintenanceWorkers,
  getWorkerRunsHistory,
  startWorkerScheduler,
} from "./src-server/admin/admin-worker.js";
import {
  recordHttpRequest,
  renderPrometheusMetrics,
  getMetricsSummary,
} from "./src-server/telemetry/metrics.js";
import {
  logger,
  subscribeToLogStream,
  queryLogs,
} from "./src-server/telemetry/logger.js";
import {
  evaluateSystemAlerts,
  initializeAlertConfig,
  saveAlertChannelsConfig,
  sendTestAlert,
} from "./src-server/telemetry/alerts.js";
import {
  initializeWeeekConfig,
  getWeeekConfig,
  saveWeeekConfig,
  testWeeekConnection,
  getWeeekProjects,
  getWeeekBoardColumns,
} from "./src-server/telemetry/weeek.js";
import {
  initializeIncidentTable,
  registerIncident,
  remediateIncident,
  resolveRootCause,
  acknowledgeIncident,
  getIncidentDetails,
  listIncidents,
} from "./src-server/telemetry/incidents.js";
import { getDomainTelemetry } from "./src-server/telemetry/domain-metrics.js";
import {
  initializeRedis,
} from "./src-server/cache/redis.js";
import { createCopilot, initializeCopilot } from "./src-server/ai/copilot.js";
import { renderCopilotWiki } from "./src-server/ai/copilot-wiki.js";
import { validateDomainCommand } from "./src-server/domain/domain-commands.js";
import {
  WORKFLOW_NODE_LABELS,
  WORKFLOW_NODE_TYPES,
  WORKFLOW_TRIGGER_LABELS,
  WORKFLOW_TRIGGER_TYPES,
  workflowVariables,
} from "./src-server/workflows/workflow-graph.js";
import {
  LEGACY_CLIENT_CUSTOM_FIELD_TYPES,
  validateLegacyClientCustomValuesPayload,
  validateLegacyClientFieldDefinitionPayload,
} from "./src-server/legacy/client-custom-fields-contract.js";
import {
  ALL_PERMISSIONS,
  DEFAULT_DOCTOR_PERMISSIONS,
  PERMISSION_GROUPS,
  SYSTEM_ROLE_DEFINITIONS,
} from "./src-server/permissions/catalog.js";
import {
  initializeRoleObjectDefaults,
  normalizeRoleObjectDefaults,
  roleObjectDefaultsFromRow,
  saveRoleObjectDefaults,
} from "./src-server/permissions/role-object-defaults.js";
import {
  PET_ANAMNESIS_CATALOG_TYPES,
  petAnamnesisCatalogItems,
} from "./src-server/catalogs/pet-anamnesis.js";
import {
  createDashboardLayoutService,
  initializeDashboardLayouts,
  registerDashboardLayoutRoutes,
} from "./src-server/dashboard/dashboard-layouts.js";
import {
  createReportBuilderService,
  initializeReportBuilder,
  registerReportBuilderRoutes,
} from "./src-server/reports/report-builder.js";
import {
  initializeClientOperations,
  reconcileFollowUpsForAppointment,
  registerClientOperationsRoutes,
} from "./src-server/engagement/client-operations.js";
import {
  initializeReception,
  registerReceptionRoutes,
} from "./src-server/reception/reception.js";
import {
  initializeClinicalEpisodes,
  registerClinicalEpisodeRoutes,
  syncClinicalEpisodeStatus,
} from "./src-server/clinical/episodes.js";
import {
  initializeEncounterOrders,
  registerEncounterOrderRoutes,
} from "./src-server/clinical/encounter-orders.js";
import {
  initializeDiagnoses,
  registerDiagnosisRoutes,
} from "./src-server/clinical/diagnoses.js";
import {
  initializeTreatmentPlans,
  registerTreatmentPlanRoutes,
} from "./src-server/clinical/treatment-plans.js";
import {
  initializeLaboratory,
  registerLaboratoryRoutes,
} from "./src-server/clinical/laboratory.js";
import {
  buildSearchVariants,
  buildSmartCondition,
  normalizePhonePattern,
  smartValueMatches,
} from "./src-server/search.js";
import {
  initializeSurgery,
  registerSurgeryRoutes,
} from "./src-server/clinical/surgery.js";
import {
  initializeInpatient,
  registerInpatientRoutes,
} from "./src-server/clinical/inpatient.js";
import {
  initializePayroll,
  registerPayrollRoutes,
} from "./src-server/payroll/payroll.js";
import {
  initializeFiscalization,
  processInvoicePayment,
  registerFiscalizationRoutes,
} from "./src-server/billing/fiscalization.js";
import {
  initializeClinicalProtocols,
  registerClinicalProtocolRoutes,
} from "./src-server/clinical/protocols.js";
import {
  initializeClinicalSafety,
  registerClinicalSafetyRoutes,
} from "./src-server/clinical/safety.js";
import {
  backfillDocumentSignatures,
  createDocumentSignatureService,
  initializeDocumentSignatures,
  registerDocumentSignatureRoutes,
} from "./src-server/documents/signatures.js";
import {
  DOCUMENT_VARIABLES,
  RAW_HTML_DOCUMENT_VARIABLES,
  amountToWordsRu,
  buildStampSignatureHtml,
  escapeHtml,
  normalizePaperSize,
  normalizeStylePreset,
  renderPrintDocument,
} from "./src-server/documents/print-brand.js";
import { DEFAULT_SYSTEM_TEMPLATES } from "./src-server/documents/default-templates.js";
import { buildStarterDocx } from "./src-server/documents/docx-starter.js";
import {
  ensureClinicInventoryDefaults,
  initializeInventory,
  registerInventoryRoutes,
} from "./src-server/inventory/inventory.js";
import {
  initializeServiceRecipes,
  registerServiceRecipeRoutes,
} from "./src-server/inventory/service-recipes.js";
import {
  initializeServiceConsumptions,
  postServiceConsumptionInTransaction,
  registerServiceConsumptionRoutes,
  reverseSourceConsumptionsInTransaction,
} from "./src-server/inventory/service-consumptions.js";
import { registerProfileRoutes } from "./src-server/profile/profile.js";
import {
  initSsoDatabase,
  createOidcService,
} from "./src-server/sso/oidc-service.js";
import { registerOidcRoutes } from "./src-server/sso/oidc-routes.js";

const app = express();
const PORT = Number(process.env.PORT || 5000);
const HOST = process.env.HOST || "127.0.0.1";
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const DEMO_MODE =
  process.env.NODE_ENV === "test" ||
  process.env.HEEW_DEMO_MODE === "1" ||
  (!IS_PRODUCTION && process.env.HEEW_DEMO_MODE !== "0");
const METADATA_FEATURES_KILL_SWITCH_ACTIVE =
  process.env.HEEW_METADATA_KILL_SWITCH === "1";
const SESSION_COOKIE = "heew_session";
const SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 14;
const BCRYPT_ROUNDS = 12;
const CLINICAL_MEDIA_DIR = path.resolve(
  process.env.CLINICAL_MEDIA_DIR || "storage/clinical",
);
const IMPORT_STAGING_DIR = path.resolve(
  process.env.IMPORT_STAGING_DIR || "storage/imports",
);
const DIST_DIR = path.resolve("dist");

app.set("trust proxy", 1);
app.use(express.static(DIST_DIR));

// Robots.txt to prevent indexing of administrative and SRE endpoints
app.get("/robots.txt", (_req, res) => {
  res.type("text/plain").send(
    "User-agent: *\nDisallow: /backoffice\nDisallow: /backoffice2\nDisallow: /admin\nDisallow: /api/\nDisallow: /metrics\nDisallow: /telemetry\nDisallow: /login\n"
  );
});

// Security & Crawling Prevention Headers Middleware
app.use((req, res, next) => {
  const path = (req.path || "").toLowerCase();
  if (
    path.startsWith("/backoffice") ||
    path.startsWith("/admin") ||
    path.startsWith("/api/admin") ||
    path.startsWith("/api/oauth") ||
    path.startsWith("/metrics") ||
    path.startsWith("/telemetry") ||
    path === "/login"
  ) {
    res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  }
  next();
});

// Global Telemetry & Request Tracing Middleware
app.use((req, res, next) => {
  req.correlationId = req.headers['x-correlation-id'] || crypto.randomUUID();
  res.setHeader('X-Correlation-ID', req.correlationId);

  const startHrTime = process.hrtime();

  res.on('finish', () => {
    const originalUrl = req.originalUrl || req.url || '';
    if (
      originalUrl.startsWith('/@') ||
      originalUrl.startsWith('/src') ||
      originalUrl.startsWith('/node_modules') ||
      originalUrl === '/metrics'
    ) {
      return;
    }

    const elapsedHrTime = process.hrtime(startHrTime);
    const durationSec = elapsedHrTime[0] + elapsedHrTime[1] / 1e9;
    const durationMs = Math.round(durationSec * 1000);

    const clinicId = req.session?.clinic_id || null;
    const statusCode = res.statusCode;

    recordHttpRequest({
      method: req.method,
      route: req.baseUrl ? `${req.baseUrl}${req.path}` : req.path,
      statusCode,
      durationSec,
      clinicId,
    });

    const isError = statusCode >= 400;
    const logData = {
      service: 'crm-backend',
      clinicId,
      subdomain: req.session?.clinic_subdomain || null,
      accountId: req.session?.account_id || null,
      correlationId: req.correlationId,
      durationMs,
      http: {
        method: req.method,
        path: originalUrl,
        status: statusCode,
        ip: req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress,
      },
    };

    if (statusCode >= 500) {
      logger.error(`HTTP ${req.method} ${originalUrl} -> ${statusCode} (${durationMs}ms)`, logData);
    } else if (isError) {
      logger.warn(`HTTP ${req.method} ${originalUrl} -> ${statusCode} (${durationMs}ms)`, logData);
    } else if (originalUrl.startsWith('/api/')) {
      logger.info(`HTTP ${req.method} ${originalUrl} -> ${statusCode} (${durationMs}ms)`, logData);
    }
  });

  next();
});
app.use(express.json({
  limit: "36mb",
  verify: (req, _res, buffer) => {
    if (req.originalUrl?.startsWith("/api/workflow-hooks/")) req.rawBody = buffer.toString("utf8");
  },
}));
app.use(express.urlencoded({ extended: false, limit: "1mb" }));
app.use(createSameOriginMiddleware({ isProduction: IS_PRODUCTION }));

function sanitizeClinicalHtml(value) {
  return sanitizeHtml(String(value || ""), {
    allowedTags: [
      "p", "br", "strong", "b", "em", "i", "u", "s", "blockquote", "ul", "ol", "li",
      "h2", "h3", "hr", "code", "pre", "a", "img", "video", "source",
    ],
    allowedAttributes: {
      a: ["href", "target", "rel"],
      img: ["src", "alt", "title"],
      video: ["src", "controls", "poster", "preload"],
      source: ["src", "type"],
    },
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer" } }),
      img: (tagName, attribs) => /^\/api\/clinical-media\/\d+$/.test(attribs.src || "") ? { tagName, attribs } : { tagName: "span", attribs: {} },
      video: (tagName, attribs) => !attribs.src || /^\/api\/clinical-media\/\d+$/.test(attribs.src) ? { tagName, attribs: { ...attribs, controls: "" } } : { tagName: "span", attribs: {} },
      source: (tagName, attribs) => /^\/api\/clinical-media\/\d+$/.test(attribs.src || "") ? { tagName, attribs } : { tagName: "span", attribs: {} },
    },
  }).slice(0, 250000);
}
function clinicalPlainText(value) {
  return sanitizeHtml(String(value || ""), { allowedTags: [], allowedAttributes: {} })
    .replace(/\s+/g, " ").trim();
}

function hashLegacyPassword(password) {
  return crypto.createHash("sha256").update(password).digest("hex");
}

async function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

async function verifyPassword(account, password) {
  if (String(account.password_hash || "").startsWith("$2")) {
    return bcrypt.compare(password, account.password_hash);
  }

  const legacyHash = String(account.password_hash || "").replace(
    /^sha256\$/,
    "",
  );
  const actualHash = hashLegacyPassword(password);
  const expected = Buffer.from(legacyHash, "hex");
  const actual = Buffer.from(actualHash, "hex");
  const matches =
    expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual);

  if (matches) {
    await db.run(
      "UPDATE accounts SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [await hashPassword(password), account.id],
    );
  }
  return matches;
}

// Генератор паролей вида UYOK4oEc% (смесь заглавных, строчных, цифр и спецсимвола)
function generatePassword() {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const specials = "%!@#$&*";

  let password = "";
  // Гарантируем наличие хотя бы одного символа каждого типа
  const pick = (characters) => characters[crypto.randomInt(characters.length)];
  password += pick(upper);
  password += pick(upper);
  password += pick(lower);
  password += pick(lower);
  password += pick(digits);
  password += pick(digits);
  password += pick(lower);
  password += pick(upper);
  password += pick(specials);

  const characters = password.split("");
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.randomInt(index + 1);
    [characters[index], characters[swapIndex]] = [
      characters[swapIndex],
      characters[index],
    ];
  }
  return characters.join("");
}

function normalizeIdentifier(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function normalizePhone(value) {
  return String(value || "").replace(/\D/g, "");
}

function getWorkspaceName(user) {
  if (user.role === "super_admin") return "Админ-панель Heew";
  if (user.clinic_name) return user.clinic_name;
  if (user.subdomain) return `Клиника ${user.subdomain}`;
  return "Heew";
}

function toPublicUser(user) {
  return {
    id: user.membership_id ?? user.id,
    username: user.username,
    subdomain: user.subdomain || "",
    role: user.role,
    name: user.account_name || user.name,
    avatarUrl: user.avatar_data_url || "",
    clinic_name: user.clinic_name || "",
    workspace_name: getWorkspaceName(user),
    permissions: user.permissions || [],
  };
}

async function getEffectivePermissions(user) {
  if (user.role === "super_admin" || user.role === "clinic_owner")
    return [...ALL_PERMISSIONS];
  if (!user.membership_id || !user.clinic_id) return [];
  const assignedRole = await db.get(
    `SELECT cr.id FROM membership_role_assignments mra JOIN clinic_roles cr ON cr.id = mra.role_id
     WHERE mra.membership_id = ? AND cr.clinic_id = ? AND cr.status = 'active'`,
    [user.membership_id, user.clinic_id],
  );
  if (!assignedRole)
    return user.role === "doctor" ? [...DEFAULT_DOCTOR_PERMISSIONS] : [];
  const rows = await db.all(
    `SELECT DISTINCT rp.permission
     FROM role_permissions rp WHERE rp.role_id = ?`,
    [assignedRole.id],
  );
  return rows
    .map((row) => row.permission)
    .filter((permission) => ALL_PERMISSIONS.includes(permission));
}

async function withEffectivePermissions(user) {
  if (!user) return null;
  return { ...user, permissions: await getEffectivePermissions(user) };
}

async function ensureClinicAccessRoles(clinicId) {
  const legacyBillingPermissions = {
    "billing.view": [
      "billing.invoices.view",
      "billing.payments.view",
      "billing.cash.view",
      "billing.services.view",
      "billing.reports.view",
    ],
    "billing.manage": [
      "billing.invoices.create",
      "billing.invoices.edit_draft",
      "billing.invoices.issue",
      "billing.invoices.cancel",
      "billing.invoices.adjust",
      "billing.invoices.change_price",
      "billing.invoices.discount",
      "billing.invoices.surcharge",
      "billing.services.manage",
      "billing.services.prices",
      "billing.services.archive",
      "billing.export",
      "billing.settings.manage",
    ],
    "billing.payments": [
      "billing.payments.create",
      "billing.advances.view",
      "billing.advances.manage",
    ],
    "billing.refunds": ["billing.payments.refund", "billing.payments.void"],
    "billing.cash": [
      "billing.cash.open",
      "billing.cash.close",
      "billing.cash.deposit",
      "billing.cash.withdraw",
      "billing.cash.view_all_shifts",
      "billing.cash.resolve_difference",
    ],
  };
  for (const [legacy, replacements] of Object.entries(
    legacyBillingPermissions,
  )) {
    const roles = await db.all(
      `SELECT rp.role_id AS id FROM role_permissions rp JOIN clinic_roles cr ON cr.id=rp.role_id WHERE cr.clinic_id=? AND rp.permission=?`,
      [clinicId, legacy],
    );
    for (const role of roles)
      for (const permission of replacements)
        await db.run(
          "INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)",
          [role.id, permission],
        );
    await db.run(
      `DELETE FROM role_permissions WHERE permission=? AND role_id IN (SELECT id FROM clinic_roles WHERE clinic_id=?)`,
      [legacy, clinicId],
    );
  }
  for (const definition of SYSTEM_ROLE_DEFINITIONS) {
    await db.run(
      `INSERT INTO clinic_roles (clinic_id, name, code, description, is_system)
       VALUES (?, ?, ?, ?, 1)
       ON CONFLICT(clinic_id, code) DO UPDATE SET name = excluded.name, description = excluded.description, is_system = 1`,
      [clinicId, definition.name, definition.code, definition.description],
    );
    const role = await db.get(
      "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = ?",
      [clinicId, definition.code],
    );
    const currentCount = await db.get(
      "SELECT COUNT(*) AS count FROM role_permissions WHERE role_id = ?",
      [role.id],
    );
    if (currentCount.count === 0) {
      for (const permission of definition.permissions)
        await db.run(
          "INSERT OR IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)",
          [role.id, permission],
        );
    }
  }
  await db.run(
    `INSERT OR IGNORE INTO role_permissions (role_id, permission)
     SELECT id, 'dashboard.manage' FROM clinic_roles
     WHERE clinic_id = ? AND code IN ('owner', 'manager')`,
    [clinicId],
  );
  for (const [permission, roleCodes] of [
    ["reports.view", ["owner", "manager", "accountant"]],
    ["reports.manage", ["owner", "manager"]],
  ]) {
    for (const roleCode of roleCodes) await db.run(
      `INSERT OR IGNORE INTO role_permissions (role_id, permission)
       SELECT id, ? FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1`,
      [permission, clinicId, roleCode],
    );
  }
  for (const [permission, legacyPermission] of [
    ["schema.manage", "objects.manage"],
    ["workflow.manage", "objects.manage"],
    ["ai.manage", "objects.manage"],
    ["sensitive_fields.view", "objects.manage"],
  ]) {
    await db.run(`INSERT OR IGNORE INTO role_permissions (role_id, permission)
      SELECT rp.role_id, ? FROM role_permissions rp JOIN clinic_roles cr ON cr.id=rp.role_id
      WHERE cr.clinic_id=? AND rp.permission=?`, [permission, clinicId, legacyPermission]);
  }
  for (const permission of ["objects.manage", "schema.manage", "workflow.manage", "workflow.advanced", "ai.manage", "sensitive_fields.view", "imports.manage", "api.manage"]) {
    await db.run(`INSERT OR IGNORE INTO role_permissions (role_id, permission)
      SELECT id, ? FROM clinic_roles
      WHERE clinic_id=? AND code IN ('owner', 'manager') AND is_system=1`, [permission, clinicId]);
  }
  await db.run(`INSERT OR IGNORE INTO role_permissions (role_id, permission)
    SELECT id, 'workflow.run' FROM clinic_roles
    WHERE clinic_id=? AND code IN ('owner', 'manager') AND is_system=1`, [clinicId]);
  for (const [roleCode, aiPermissions] of [
    ["owner", ["ai.use", "ai.clinical", "ai.builder", "ai.manage"]],
    ["manager", ["ai.use", "ai.builder", "ai.manage"]],
    ["doctor", ["ai.use", "ai.clinical"]],
    ["registrar", ["ai.use"]],
  ]) {
    for (const permission of aiPermissions) await db.run(`INSERT OR IGNORE INTO role_permissions (role_id, permission)
      SELECT id, ? FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1`, [permission, clinicId, roleCode]);
  }
  for (const [code, permissions] of [
    ["owner", ["clients.manager.view", "clients.manager.manage"]],
    ["manager", ["clients.manager.view", "clients.manager.manage"]],
    ["registrar", ["clients.manager.view", "clients.manager.manage"]],
    ["doctor", ["clients.manager.view"]],
  ]) {
    for (const permission of permissions) {
      await db.run(
        `INSERT OR IGNORE INTO role_permissions (role_id, permission)
         SELECT id, ? FROM clinic_roles WHERE clinic_id = ? AND code = ? AND is_system = 1`,
        [permission, clinicId, code],
      );
    }
  }
  const taskPermissionsMigrationKey = `migration:task-permissions:v1:${clinicId}`;
  const taskPermissionsMigration = await db.get(
    "SELECT value FROM settings WHERE key = ?",
    [taskPermissionsMigrationKey],
  );
  if (!taskPermissionsMigration) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const taskPermissions = definition.permissions.filter((permission) =>
        permission.startsWith("tasks."),
      );
      const role = await db.get(
        "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = ? AND is_system = 1",
        [clinicId, definition.code],
      );
      if (role)
        for (const permission of taskPermissions)
          await db.run(
            "INSERT OR IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)",
            [role.id, permission],
          );
    }
    await db.run("INSERT INTO settings (key, value) VALUES (?, 'completed')", [
      taskPermissionsMigrationKey,
    ]);
  }
  const telephonyPermissionsMigrationKey = `migration:telephony-permissions:v1:${clinicId}`;
  const telephonyPermissionsMigration = await db.get(
    "SELECT value FROM settings WHERE key = ?",
    [telephonyPermissionsMigrationKey],
  );
  if (!telephonyPermissionsMigration) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const telephonyPermissions = definition.permissions.filter((permission) =>
        permission.startsWith("telephony."),
      );
      const role = await db.get(
        "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = ? AND is_system = 1",
        [clinicId, definition.code],
      );
      if (role)
        for (const permission of telephonyPermissions)
          await db.run(
            "INSERT OR IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)",
            [role.id, permission],
          );
    }
    await db.run("INSERT INTO settings (key, value) VALUES (?, 'completed')", [
      telephonyPermissionsMigrationKey,
    ]);
  }
  const clinicalEpisodePermissionsMigrationKey = `migration:clinical-episode-permissions:v1:${clinicId}`;
  const clinicalEpisodePermissionsMigration = await db.get(
    "SELECT value FROM settings WHERE key = ?",
    [clinicalEpisodePermissionsMigrationKey],
  );
  if (!clinicalEpisodePermissionsMigration) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const clinicalEpisodePermissions = definition.permissions.filter(
        (permission) => permission.startsWith("clinical_episodes."),
      );
      const role = await db.get(
        "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = ? AND is_system = 1",
        [clinicId, definition.code],
      );
      if (role)
        for (const permission of clinicalEpisodePermissions)
          await db.run(
            "INSERT OR IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)",
            [role.id, permission],
          );
    }
    await db.run("INSERT INTO settings (key, value) VALUES (?, 'completed')", [
      clinicalEpisodePermissionsMigrationKey,
    ]);
  }
  const diagnosisPermissionsMigrationKey = `migration:diagnosis-permissions:v1:${clinicId}`;
  const diagnosisPermissionsMigration = await db.get(
    "SELECT value FROM settings WHERE key = ?",
    [diagnosisPermissionsMigrationKey],
  );
  if (!diagnosisPermissionsMigration) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const diagnosisPermissions = definition.permissions.filter((permission) =>
        permission.startsWith("diagnoses."),
      );
      const role = await db.get(
        "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = ? AND is_system = 1",
        [clinicId, definition.code],
      );
      if (role)
        for (const permission of diagnosisPermissions)
          await db.run(
            "INSERT OR IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)",
            [role.id, permission],
          );
    }
    await db.run("INSERT INTO settings (key, value) VALUES (?, 'completed')", [
      diagnosisPermissionsMigrationKey,
    ]);
  }
  const treatmentPlanPermissionsMigrationKey = `migration:treatment-plan-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [treatmentPlanPermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId,definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("treatment_plans."))) await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id,permission]);
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [treatmentPlanPermissionsMigrationKey]);
  }
  const laboratoryPermissionsMigrationKey = `migration:laboratory-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [laboratoryPermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId, definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("laboratory."))) await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id, permission]);
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [laboratoryPermissionsMigrationKey]);
  }
  const surgeryPermissionsMigrationKey = `migration:surgery-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [surgeryPermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId, definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("surgery."))) {
        await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id, permission]);
      }
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [surgeryPermissionsMigrationKey]);
  }
  const documentSignaturePermissionsMigrationKey = `migration:document-signature-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [documentSignaturePermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId, definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("document_signatures."))) {
        await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id, permission]);
      }
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [documentSignaturePermissionsMigrationKey]);
  }
  const clinicalProtocolPermissionsMigrationKey = `migration:clinical-protocol-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [clinicalProtocolPermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId, definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("clinical_protocols."))) {
        await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id, permission]);
      }
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [clinicalProtocolPermissionsMigrationKey]);
  }
  const clinicalSafetyPermissionsMigrationKey = `migration:clinical-safety-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [clinicalSafetyPermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId, definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("clinical_safety."))) {
        await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id, permission]);
      }
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [clinicalSafetyPermissionsMigrationKey]);
  }
  const inpatientPermissionsMigrationKey = `migration:inpatient-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [inpatientPermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId, definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("hospital."))) {
        await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id, permission]);
      }
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [inpatientPermissionsMigrationKey]);
  }
  const payrollPermissionsMigrationKey = `migration:payroll-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [payrollPermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId, definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("payroll."))) {
        await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id, permission]);
      }
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [payrollPermissionsMigrationKey]);
  }
  const encounterOrderPermissionsMigrationKey = `migration:encounter-order-permissions:v1:${clinicId}`;
  if (!await db.get("SELECT value FROM settings WHERE key=?", [encounterOrderPermissionsMigrationKey])) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const role = await db.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code=? AND is_system=1", [clinicId, definition.code]);
      if (role) for (const permission of definition.permissions.filter((value) => value.startsWith("encounter_orders."))) {
        await db.run("INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,?)", [role.id, permission]);
      }
    }
    await db.run("INSERT INTO settings (key,value) VALUES (?,'completed')", [encounterOrderPermissionsMigrationKey]);
  }
  const petPermissionsMigrationKey = `migration:pet-entity-permissions:v1:${clinicId}`;
  const petPermissionsMigration = await db.get(
    "SELECT value FROM settings WHERE key = ?",
    [petPermissionsMigrationKey],
  );
  if (!petPermissionsMigration) {
    for (const definition of SYSTEM_ROLE_DEFINITIONS) {
      const petPermissions = definition.permissions.filter((permission) =>
        permission.startsWith("pets."),
      );
      const role = await db.get(
        "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = ? AND is_system = 1",
        [clinicId, definition.code],
      );
      if (role)
        for (const permission of petPermissions)
          await db.run(
            "INSERT OR IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)",
            [role.id, permission],
          );
    }
    await db.run("INSERT INTO settings (key, value) VALUES (?, 'completed')", [
      petPermissionsMigrationKey,
    ]);
  }
  const doctorFinanceMigrationKey = `migration:doctor-default-finance:v2:${clinicId}`;
  const doctorFinanceMigration = await db.get(
    "SELECT value FROM settings WHERE key = ?",
    [doctorFinanceMigrationKey],
  );
  if (!doctorFinanceMigration) {
    await db.run(
      `DELETE FROM role_permissions
       WHERE permission LIKE 'billing.%'
         AND role_id IN (
           SELECT id FROM clinic_roles
           WHERE clinic_id = ? AND code = 'doctor' AND is_system = 1
         )`,
      [clinicId],
    );
    await db.run("INSERT INTO settings (key, value) VALUES (?, 'completed')", [
      doctorFinanceMigrationKey,
    ]);
  }
  const ownerRole = await db.get(
    "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = 'owner'",
    [clinicId],
  );
  const doctorRole = await db.get(
    "SELECT id FROM clinic_roles WHERE clinic_id = ? AND code = 'doctor'",
    [clinicId],
  );
  await db.run(
    `INSERT OR IGNORE INTO membership_role_assignments (membership_id, role_id)
     SELECT id, CASE WHEN role = 'clinic_owner' THEN ? ELSE ? END FROM memberships
     WHERE clinic_id = ? AND role IN ('clinic_owner', 'doctor')`,
    [ownerRole.id, doctorRole.id, clinicId],
  );
}

function getIsoDate(offsetDays = 0, hour = 10, minute = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

async function findAccountsByIdentifier(identifier) {
  const normalized = normalizeIdentifier(identifier);
  const phoneDigits = normalizePhone(identifier);
  if (!phoneDigits) {
    return db.all(
      `SELECT * FROM accounts WHERE lower(email) = ? OR lower(username) = ?`,
      [normalized, normalized],
    );
  }
  return db.all(
    `SELECT * FROM accounts
     WHERE lower(email) = ?
        OR lower(username) = ?
        OR replace(replace(replace(replace(replace(phone, '+', ''), ' ', ''), '(', ''), ')', ''), '-', '') = ?`,
    [normalized, normalized, phoneDigits],
  );
}

async function initializeAuthSchema() {
  await db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL,
      email TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      is_banned INTEGER DEFAULT 0,
      migration_key TEXT UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_accounts_email ON accounts(lower(email));
    CREATE INDEX IF NOT EXISTS idx_accounts_username ON accounts(lower(username));
    CREATE INDEX IF NOT EXISTS idx_accounts_phone ON accounts(phone);

    CREATE TABLE IF NOT EXISTS clinics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subdomain TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      city TEXT DEFAULT '',
      address TEXT DEFAULT '',
      staff_size TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS memberships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      clinic_id INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('super_admin', 'clinic_owner', 'doctor', 'client')),
      is_banned INTEGER DEFAULT 0,
      legacy_user_id INTEGER UNIQUE,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_memberships_username_clinic
      ON memberships(username, COALESCE(clinic_id, 0));
    CREATE INDEX IF NOT EXISTS idx_memberships_account ON memberships(account_id);

    CREATE TABLE IF NOT EXISTS clinic_roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      description TEXT DEFAULT '',
      is_system INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, code)
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL REFERENCES clinic_roles(id) ON DELETE CASCADE,
      permission TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(role_id, permission)
    );

    CREATE TABLE IF NOT EXISTS membership_role_assignments (
      membership_id INTEGER PRIMARY KEY REFERENCES memberships(id) ON DELETE CASCADE,
      role_id INTEGER NOT NULL REFERENCES clinic_roles(id) ON DELETE RESTRICT,
      assigned_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      assigned_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      membership_id INTEGER REFERENCES memberships(id) ON DELETE CASCADE,
      pending_membership_ids TEXT,
      impersonator_account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
      impersonator_membership_id INTEGER REFERENCES memberships(id) ON DELETE CASCADE,
      expires_at DATETIME NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
  `);

  const accountColumns = await db.all("PRAGMA table_info(accounts)");
  if (!accountColumns.some((column) => column.name === "avatar_data_url")) {
    await db.exec("ALTER TABLE accounts ADD COLUMN avatar_data_url TEXT NOT NULL DEFAULT ''");
  }

  const sessionColumns = await db.all("PRAGMA table_info(sessions)");
  if (
    !sessionColumns.some((column) => column.name === "pending_membership_ids")
  ) {
    await db.exec(
      "ALTER TABLE sessions ADD COLUMN pending_membership_ids TEXT",
    );
  }

  const attachmentColumns = await db.all(
    "PRAGMA table_info(medical_record_attachments)",
  );
  if (
    attachmentColumns.length > 0 &&
    !attachmentColumns.some((column) => column.name === "caption")
  ) {
    await db.exec(
      "ALTER TABLE medical_record_attachments ADD COLUMN caption TEXT NOT NULL DEFAULT ''",
    );
  }

  const legacyUsers = await db.all("SELECT * FROM users ORDER BY id");
  await db.exec("BEGIN");
  try {
    for (const user of legacyUsers) {
      const identifier =
        normalizeIdentifier(user.email) ||
        normalizePhone(user.phone) ||
        normalizeIdentifier(user.username) ||
        `legacy:${user.id}`;
      const migrationKey = crypto
        .createHash("sha256")
        .update(`${identifier}:${user.password}`)
        .digest("hex");
      let account = await db.get(
        "SELECT * FROM accounts WHERE migration_key = ?",
        [migrationKey],
      );

      if (!account) {
        const result = await db.run(
          `INSERT INTO accounts (username, email, phone, password_hash, name, migration_key, created_at)
           VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
          [
            user.username || user.email || `user-${user.id}`,
            normalizeIdentifier(user.email),
            user.phone || "",
            `sha256$${user.password}`,
            user.name || user.username,
            migrationKey,
            user.created_at,
          ],
        );
        account = await db.get("SELECT * FROM accounts WHERE id = ?", [
          result.lastID,
        ]);
      }

      let clinicId = null;
      if (user.subdomain) {
        await db.run(
          `INSERT INTO clinics (subdomain, name, city, address, staff_size)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(subdomain) DO UPDATE SET
             name = CASE WHEN excluded.name != '' THEN excluded.name ELSE clinics.name END,
             city = CASE WHEN excluded.city != '' THEN excluded.city ELSE clinics.city END,
             address = CASE WHEN excluded.address != '' THEN excluded.address ELSE clinics.address END,
             staff_size = CASE WHEN excluded.staff_size != '' THEN excluded.staff_size ELSE clinics.staff_size END`,
          [
            user.subdomain,
            user.clinic_name || `Клиника ${user.subdomain}`,
            user.city || "",
            user.address || "",
            user.staff_size || "",
          ],
        );
        clinicId = (
          await db.get("SELECT id FROM clinics WHERE subdomain = ?", [
            user.subdomain,
          ])
        ).id;
      }

      await db.run(
        `INSERT OR IGNORE INTO memberships
         (account_id, clinic_id, username, role, is_banned, legacy_user_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
        [
          account.id,
          clinicId,
          user.username || user.email,
          user.role,
          user.is_banned || 0,
          user.id,
          user.created_at,
        ],
      );
    }
    await db.exec("COMMIT");
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }

  const clinics = await db.all("SELECT id FROM clinics");
  for (const clinic of clinics) {
    await ensureClinicAccessRoles(clinic.id);
  }
}

async function ensureColumn(tableName, columnName, definition) {
  const columns = await db.all(`PRAGMA table_info(${tableName})`);
  if (!columns.some((column) => column.name === columnName)) {
    await db.exec(
      `ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`,
    );
  }
}

async function initializeClientSchema() {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      primary_branch_id INTEGER REFERENCES clinic_branches(id),
      legacy_client_id INTEGER UNIQUE,
      full_name TEXT NOT NULL,
      first_name TEXT DEFAULT '',
      last_name TEXT DEFAULT '',
      middle_name TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      phone_normalized TEXT DEFAULT '',
      home_phone TEXT DEFAULT '',
      work_phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      city TEXT DEFAULT '',
      address TEXT DEFAULT '',
      zip TEXT DEFAULT '',
      apartment TEXT DEFAULT '',
      client_type TEXT NOT NULL DEFAULT 'permanent',
      passport_series TEXT DEFAULT '',
      passport_number TEXT DEFAULT '',
      passport_issued_by TEXT DEFAULT '',
      passport_issued_at DATE,
      source TEXT DEFAULT '',
      discount REAL DEFAULT 0,
      note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
      vip INTEGER DEFAULT 0,
      unsubscribe INTEGER DEFAULT 0,
      in_blacklist INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_clients_clinic_name ON clients(clinic_id, full_name);
    CREATE INDEX IF NOT EXISTS idx_clients_clinic_phone ON clients(clinic_id, phone_normalized);
    CREATE INDEX IF NOT EXISTS idx_clients_clinic_email ON clients(clinic_id, lower(email));
    CREATE INDEX IF NOT EXISTS idx_clients_branch ON clients(primary_branch_id);

    CREATE TABLE IF NOT EXISTS client_custom_fields (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      field_type TEXT NOT NULL DEFAULT 'text' CHECK(field_type IN ('text', 'number', 'date', 'boolean', 'select')),
      options_json TEXT NOT NULL DEFAULT '[]',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, name)
    );

    CREATE INDEX IF NOT EXISTS idx_client_custom_fields_clinic
      ON client_custom_fields(clinic_id, id);

    CREATE TABLE IF NOT EXISTS client_custom_field_values (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      field_id INTEGER NOT NULL REFERENCES client_custom_fields(id) ON DELETE CASCADE,
      value_text TEXT NOT NULL DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(client_id, field_id)
    );

    CREATE INDEX IF NOT EXISTS idx_client_custom_field_values_field
      ON client_custom_field_values(clinic_id, field_id, client_id);

    CREATE TABLE IF NOT EXISTS pets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      legacy_client_id INTEGER UNIQUE,
      alias TEXT NOT NULL,
      type TEXT DEFAULT '',
      breed TEXT DEFAULT '',
      sex TEXT DEFAULT 'unknown' CHECK(sex IN ('male', 'female', 'unknown')),
      birthday DATE,
      weight REAL,
      color TEXT DEFAULT '',
      chip_number TEXT DEFAULT '',
      lab_number TEXT DEFAULT '',
      note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'deceased', 'archived')),
      death_date DATE,
      death_note TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_pets_client ON pets(client_id);
    CREATE INDEX IF NOT EXISTS idx_pets_clinic_alias ON pets(clinic_id, alias);

    CREATE TABLE IF NOT EXISTS medical_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      admission_id INTEGER,
      doctor_name TEXT DEFAULT '',
      complaint TEXT DEFAULT '',
      diagnosis TEXT DEFAULT '',
      description TEXT DEFAULT '',
      recommendation TEXT DEFAULT '',
      weight REAL,
      temperature REAL,
      status TEXT DEFAULT 'draft',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_medical_records_client ON medical_records(client_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_medical_records_pet ON medical_records(pet_id, created_at);

    CREATE TABLE IF NOT EXISTS medical_record_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      change_note TEXT DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(medical_record_id, version)
    );

    CREATE TABLE IF NOT EXISTS medical_record_addenda (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE CASCADE,
      content TEXT NOT NULL,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS medical_record_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK(item_type IN ('diagnosis','prescription','procedure','medication')),
      name TEXT NOT NULL,
      details TEXT DEFAULT '',
      dosage TEXT DEFAULT '',
      frequency TEXT DEFAULT '',
      duration TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','cancelled')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS pet_medical_conditions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      condition_type TEXT NOT NULL CHECK(condition_type IN ('allergy','chronic')),
      name TEXT NOT NULL,
      details TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','resolved')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS medical_record_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE CASCADE,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      data_url TEXT NOT NULL,
      caption TEXT NOT NULL DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_medical_versions_record ON medical_record_versions(medical_record_id, version);
    CREATE INDEX IF NOT EXISTS idx_medical_addenda_record ON medical_record_addenda(medical_record_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_medical_items_record ON medical_record_items(medical_record_id, item_type);
    CREATE INDEX IF NOT EXISTS idx_pet_conditions_pet ON pet_medical_conditions(pet_id, condition_type, status);
    CREATE INDEX IF NOT EXISTS idx_medical_attachments_record ON medical_record_attachments(medical_record_id, created_at);

    CREATE TABLE IF NOT EXISTS clinic_services (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL, service_group TEXT DEFAULT '', base_price REAL NOT NULL DEFAULT 0,
      duration_minutes INTEGER NOT NULL DEFAULT 30, specialization TEXT DEFAULT '',
      allowed_doctor_ids TEXT NOT NULL DEFAULT '[]', required_resource_ids TEXT NOT NULL DEFAULT '[]',
      appointment_reason_ids TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_services_clinic_name ON clinic_services(clinic_id, lower(name));
    CREATE TABLE IF NOT EXISTS clinic_service_branch_prices (
      service_id INTEGER NOT NULL REFERENCES clinic_services(id) ON DELETE CASCADE,
      branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE CASCADE, price REAL NOT NULL,
      PRIMARY KEY(service_id, branch_id)
    );
    CREATE TABLE IF NOT EXISTS clinic_invoice_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_id INTEGER NOT NULL REFERENCES clinic_invoices(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL CHECK(item_type IN ('service','product','discount','surcharge','adjustment')),
      reference_id INTEGER, name TEXT NOT NULL, quantity REAL NOT NULL DEFAULT 1, unit_price REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS clinic_cash_shifts (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      branch_id INTEGER NOT NULL REFERENCES clinic_branches(id), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
      opening_balance REAL NOT NULL DEFAULT 0, closing_balance REAL, opened_by_account_id INTEGER REFERENCES accounts(id),
      closed_by_account_id INTEGER REFERENCES accounts(id), opened_at DATETIME DEFAULT CURRENT_TIMESTAMP, closed_at DATETIME
    );
    CREATE TABLE IF NOT EXISTS clinic_finance_operations (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      branch_id INTEGER NOT NULL REFERENCES clinic_branches(id), invoice_id INTEGER REFERENCES clinic_invoices(id),
      payment_id INTEGER REFERENCES clinic_payments(id), cash_shift_id INTEGER REFERENCES clinic_cash_shifts(id),
      operation_type TEXT NOT NULL CHECK(operation_type IN ('payment','advance','refund','cancellation','adjustment')),
      amount REAL NOT NULL, method TEXT NOT NULL, note TEXT DEFAULT '', account_id INTEGER REFERENCES accounts(id),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_finance_operations_invoice ON clinic_finance_operations(invoice_id, created_at);
    CREATE TABLE IF NOT EXISTS vaccine_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL, manufacturer TEXT DEFAULT '', species TEXT DEFAULT '', disease TEXT DEFAULT '',
      default_scheme TEXT DEFAULT '', default_interval_days INTEGER, service_id INTEGER REFERENCES clinic_services(id),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
      created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_vaccine_catalog_name ON vaccine_catalog(clinic_id,lower(name),lower(manufacturer));
    CREATE TABLE IF NOT EXISTS vaccination_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      vaccine_id INTEGER NOT NULL REFERENCES vaccine_catalog(id), pet_id INTEGER NOT NULL REFERENCES pets(id),
      client_id INTEGER NOT NULL REFERENCES clients(id), appointment_id INTEGER REFERENCES clinic_appointments(id),
      medical_record_id INTEGER REFERENCES medical_records(id), doctor_membership_id INTEGER REFERENCES memberships(id),
      administered_at DATETIME NOT NULL, batch_number TEXT DEFAULT '', expires_at DATE, dose TEXT DEFAULT '', administration_route TEXT DEFAULT '',
      scheme TEXT DEFAULT '', next_due_at DATE, contraindications TEXT DEFAULT '', reactions TEXT DEFAULT '', stock_batch_id INTEGER,
      notes TEXT DEFAULT '', created_by_account_id INTEGER REFERENCES accounts(id), created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_vaccinations_pet ON vaccination_records(pet_id,administered_at);
    CREATE TABLE IF NOT EXISTS vaccination_reminders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      vaccination_id INTEGER NOT NULL REFERENCES vaccination_records(id) ON DELETE CASCADE, pet_id INTEGER NOT NULL REFERENCES pets(id),
      remind_at DATE NOT NULL, status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','sent','cancelled')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS food_catalog (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      manufacturer TEXT DEFAULT '',
      country TEXT DEFAULT '',
      category TEXT DEFAULT '',
      species TEXT DEFAULT '',
      segment TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_food_catalog_name ON food_catalog(clinic_id,lower(name));

    CREATE TABLE IF NOT EXISTS client_contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      pet_id INTEGER REFERENCES pets(id) ON DELETE SET NULL,
      type TEXT NOT NULL,
      result TEXT DEFAULT '',
      comment TEXT DEFAULT '',
      responsible_name TEXT DEFAULT '',
      contacted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_client_contacts_client ON client_contacts(client_id, contacted_at);

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER,
      account_id INTEGER,
      membership_id INTEGER,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      payload TEXT DEFAULT '{}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS clinic_print_settings (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      legal_name TEXT DEFAULT '',
      inn TEXT DEFAULT '',
      kpp TEXT DEFAULT '',
      ogrn TEXT DEFAULT '',
      legal_address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      website TEXT DEFAULT '',
      accent_color TEXT DEFAULT '#18181b',
      logo_data_url TEXT DEFAULT '',
      header_text TEXT DEFAULT '',
      footer_text TEXT DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS document_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      form_type TEXT NOT NULL DEFAULT 'client',
      content_html TEXT NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      version INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS document_template_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      template_id INTEGER NOT NULL REFERENCES document_templates(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      content_html TEXT NOT NULL,
      account_id INTEGER REFERENCES accounts(id),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(template_id, version)
    );

    CREATE TABLE IF NOT EXISTS issued_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      template_id INTEGER REFERENCES document_templates(id) ON DELETE SET NULL,
      template_version INTEGER NOT NULL,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      pet_id INTEGER REFERENCES pets(id) ON DELETE SET NULL,
      form_type TEXT NOT NULL,
      title TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'html',
      rendered_html TEXT DEFAULT '',
      rendered_docx_base64 TEXT DEFAULT '',
      variables_json TEXT NOT NULL DEFAULT '{}',
      content_hash TEXT NOT NULL,
      issued_by_account_id INTEGER REFERENCES accounts(id),
      issued_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_issued_documents_client ON issued_documents(clinic_id, client_id, issued_at);
    CREATE INDEX IF NOT EXISTS idx_issued_documents_template ON issued_documents(template_id, template_version);

    CREATE TABLE IF NOT EXISTS user_table_preferences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      clinic_id INTEGER NOT NULL REFERENCES clinics(id),
      page_key TEXT NOT NULL,
      name TEXT NOT NULL,
      filters TEXT NOT NULL DEFAULT '{}',
      columns_list TEXT NOT NULL DEFAULT '[]',
      sort_field TEXT NOT NULL DEFAULT '',
      sort_direction TEXT NOT NULL DEFAULT 'asc',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(account_id, clinic_id, page_key, name)
    );
    CREATE INDEX IF NOT EXISTS idx_table_preferences_user ON user_table_preferences(account_id, clinic_id, page_key);
  `);


  await ensureColumn("clinic_print_settings", "bank_name", "TEXT DEFAULT ''");
  await ensureColumn("clinic_print_settings", "bik", "TEXT DEFAULT ''");
  await ensureColumn("clinic_print_settings", "settlement_account", "TEXT DEFAULT ''");
  await ensureColumn("clinic_print_settings", "correspondent_account", "TEXT DEFAULT ''");
  await ensureColumn("clinic_print_settings", "director_name", "TEXT DEFAULT ''");
  await ensureColumn("clinic_print_settings", "director_title", "TEXT DEFAULT 'Главный врач'");
  await ensureColumn("clinic_print_settings", "stamp_data_url", "TEXT DEFAULT ''");
  await ensureColumn("clinic_print_settings", "signature_data_url", "TEXT DEFAULT ''");
  await ensureColumn("clinic_print_settings", "style_preset", "TEXT DEFAULT 'clinical'");
  await ensureColumn("clinic_print_settings", "paper_size", "TEXT DEFAULT 'A4'");
  await ensureColumn("clinic_print_settings", "show_stamp", "INTEGER DEFAULT 1");
  await ensureColumn("clinic_print_settings", "show_footer_brand", "INTEGER DEFAULT 1");

  await db.run(
    "UPDATE document_templates SET form_type = 'agreement' WHERE is_system = 1 AND name LIKE 'Договор%'",
  );
  await db.run(
    "UPDATE document_templates SET form_type = 'consent' WHERE is_system = 1 AND name LIKE 'Согласие%'",
  );

  for (const tpl of DEFAULT_SYSTEM_TEMPLATES) {
    if (tpl.key === "invoice_act") {
      const existingAct = await db.get(
        "SELECT id, LENGTH(content_html) AS len FROM document_templates WHERE is_system = 1 AND form_type = 'invoice' AND name LIKE 'Акт%' LIMIT 1",
      );
      if (!existingAct) {
        await db.run(
          "INSERT INTO document_templates (clinic_id, name, form_type, content_html, is_system) VALUES (NULL, ?, ?, ?, 1)",
          [tpl.name, tpl.formType, tpl.contentHtml],
        );
      }
      continue;
    }
    const existing = await db.get(
      "SELECT id, LENGTH(content_html) AS len FROM document_templates WHERE is_system = 1 AND form_type = ? AND name NOT LIKE 'Акт%' LIMIT 1",
      [tpl.formType],
    );
    if (!existing) {
      await db.run(
        "INSERT INTO document_templates (clinic_id, name, form_type, content_html, is_system) VALUES (NULL, ?, ?, ?, 1)",
        [tpl.name, tpl.formType, tpl.contentHtml],
      );
    } else if (Number(existing.len || 0) < 500) {
      await db.run(
        "UPDATE document_templates SET name = ?, content_html = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [tpl.name, tpl.contentHtml, existing.id],
      );
    }
  }

  await ensureColumn("clients", "home_phone", "TEXT DEFAULT ''");
  await ensureColumn("clients", "work_phone", "TEXT DEFAULT ''");
  await ensureColumn("clients", "zip", "TEXT DEFAULT ''");
  await ensureColumn("clients", "apartment", "TEXT DEFAULT ''");
  await ensureColumn(
    "clients",
    "client_type",
    "TEXT NOT NULL DEFAULT 'permanent'",
  );
  await ensureColumn("clients", "passport_series", "TEXT DEFAULT ''");
  await ensureColumn("clients", "passport_number", "TEXT DEFAULT ''");
  await ensureColumn("clients", "passport_issued_by", "TEXT DEFAULT ''");
  await ensureColumn("clients", "passport_issued_at", "DATE");
  await ensureColumn("clients", "birth_date", "DATE");
  await ensureColumn("clients", "gender", "TEXT DEFAULT 'unknown'");
  await ensureColumn("clients", "secondary_email", "TEXT DEFAULT ''");
  await ensureColumn("clients", "preferred_contact", "TEXT DEFAULT 'phone'");
  await ensureColumn("clients", "preferred_contact_time", "TEXT DEFAULT ''");
  await ensureColumn("clients", "country", "TEXT DEFAULT 'Россия'");
  await ensureColumn("clients", "region", "TEXT DEFAULT ''");
  await ensureColumn("clients", "district", "TEXT DEFAULT ''");
  await ensureColumn("clients", "building", "TEXT DEFAULT ''");
  await ensureColumn("clients", "entrance", "TEXT DEFAULT ''");
  await ensureColumn("clients", "floor", "TEXT DEFAULT ''");
  await ensureColumn("clients", "emergency_contact_name", "TEXT DEFAULT ''");
  await ensureColumn("clients", "emergency_contact_phone", "TEXT DEFAULT ''");
  await ensureColumn("clients", "emergency_contact_relation", "TEXT DEFAULT ''");
  await ensureColumn("clients", "journal_number", "TEXT DEFAULT ''");
  await ensureColumn("clients", "lab_number", "TEXT DEFAULT ''");
  await ensureColumn("clients", "loyalty_card_number", "TEXT DEFAULT ''");
  await ensureColumn("clients", "occupation", "TEXT DEFAULT ''");
  await ensureColumn("clients", "organization_name", "TEXT DEFAULT ''");
  await ensureColumn("clients", "organization_inn", "TEXT DEFAULT ''");
  await ensureColumn("clients", "consent_personal_data", "INTEGER DEFAULT 0");
  await ensureColumn("clients", "consent_marketing", "INTEGER DEFAULT 0");
  await ensureColumn("pets", "death_note", "TEXT DEFAULT ''");
  await ensureColumn("pets", "photo_data_url", "TEXT DEFAULT ''");
  await ensureColumn("pets", "reproductive_status", "TEXT DEFAULT 'unknown'");
  await ensureColumn("pets", "passport_number", "TEXT DEFAULT ''");
  await ensureColumn("pets", "insurance_policy", "TEXT DEFAULT ''");
  await ensureColumn("pets", "distinguishing_marks", "TEXT DEFAULT ''");
  await ensureColumn("pets", "tattoo_number", "TEXT DEFAULT ''");
  await ensureColumn("pets", "insurance_expires_at", "DATE");
  await ensureColumn("pets", "chip_implanted_at", "DATE");
  await ensureColumn("pets", "chip_implant_location", "TEXT DEFAULT ''");
  await ensureColumn("pets", "blood_type", "TEXT DEFAULT ''");
  await ensureColumn("pets", "coat_type", "TEXT DEFAULT ''");
  await ensureColumn("pets", "size_category", "TEXT DEFAULT ''");
  await ensureColumn("pets", "temperament", "TEXT DEFAULT ''");
  await ensureColumn("pets", "acquired_at", "DATE");
  await ensureColumn("pets", "acquisition_source", "TEXT DEFAULT ''");
  await ensureColumn("pets", "birth_date_estimated", "INTEGER DEFAULT 0");
  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_pets_clinic_chip ON pets(clinic_id, chip_number);
    CREATE TABLE IF NOT EXISTS pet_anamnesis (
      pet_id INTEGER PRIMARY KEY REFERENCES pets(id) ON DELETE CASCADE,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      lifestyle TEXT DEFAULT '', housing TEXT DEFAULT '', nutrition TEXT DEFAULT '',
      parasite_prevention TEXT DEFAULT '', reproductive_history TEXT DEFAULT '',
      past_diseases TEXT DEFAULT '', surgeries TEXT DEFAULT '',
      current_medications TEXT DEFAULT '', travel_history TEXT DEFAULT '',
      infectious_risks TEXT DEFAULT '', family_history TEXT DEFAULT '',
      updated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS pet_anamnesis_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      change_note TEXT DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(pet_id, version)
    );
    CREATE INDEX IF NOT EXISTS idx_pet_anamnesis_versions ON pet_anamnesis_versions(clinic_id, pet_id, version DESC);
    CREATE TABLE IF NOT EXISTS pet_anamnesis_catalog_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      catalog_type TEXT NOT NULL,
      name TEXT NOT NULL,
      group_name TEXT NOT NULL DEFAULT 'Свои варианты',
      species TEXT NOT NULL DEFAULT 'all',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pet_anamnesis_catalog_entry
      ON pet_anamnesis_catalog_entries(clinic_id,catalog_type,lower(name),species);
    CREATE TABLE IF NOT EXISTS pet_owner_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      from_client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      to_client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      reason TEXT DEFAULT '',
      transferred_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      transferred_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_pet_owner_history ON pet_owner_history(clinic_id, pet_id, transferred_at DESC);
    CREATE TABLE IF NOT EXISTS pet_timeline_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      event_id INTEGER NOT NULL,
      comment TEXT NOT NULL,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_pet_timeline_comments_event
      ON pet_timeline_comments(clinic_id,pet_id,event_type,event_id,created_at);
    CREATE TABLE IF NOT EXISTS clinical_media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
      context_type TEXT NOT NULL DEFAULT 'pet_note',
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_clinical_media_pet ON clinical_media(clinic_id,pet_id,created_at);
  `);
  await ensureColumn("pet_anamnesis", "housing_type", "TEXT DEFAULT ''");
  await ensureColumn("pet_anamnesis", "housing_comment", "TEXT DEFAULT ''");
  await ensureColumn("pet_anamnesis", "nutrition_items_json", "TEXT DEFAULT '[]'");
  await ensureColumn("pet_anamnesis", "nutrition_comment", "TEXT DEFAULT ''");
  await ensureColumn("pet_anamnesis", "endoparasite_product", "TEXT DEFAULT ''");
  await ensureColumn("pet_anamnesis", "endoparasite_date", "DATE");
  await ensureColumn("pet_anamnesis", "ectoparasite_product", "TEXT DEFAULT ''");
  await ensureColumn("pet_anamnesis", "ectoparasite_date", "DATE");
  await mkdir(CLINICAL_MEDIA_DIR, { recursive: true });
  await chmod(CLINICAL_MEDIA_DIR, 0o750);
  await ensureColumn("clinical_media", "context_id", "TEXT DEFAULT ''");
  await ensureColumn("clinical_media", "caption", "TEXT DEFAULT ''");
  await ensureColumn("clinical_media", "archived_at", "DATETIME");
  await ensureColumn("clinical_media", "archived_by_account_id", "INTEGER");
  await ensureColumn("clinical_media", "archive_reason", "TEXT DEFAULT ''");

  await ensureColumn(
    "document_templates",
    "format",
    "TEXT NOT NULL DEFAULT 'html'",
  );
  await ensureColumn(
    "document_templates",
    "docx_template_base64",
    "TEXT DEFAULT ''",
  );
  await ensureColumn(
    "document_templates",
    "approval_status",
    "TEXT NOT NULL DEFAULT 'draft'",
  );
  await ensureColumn("document_templates", "approved_version", "INTEGER");
  await ensureColumn("document_templates", "approved_at", "DATETIME");
  await ensureColumn("document_templates", "approved_by_account_id", "INTEGER");
  await ensureColumn("document_templates", "deleted_at", "DATETIME");
  await ensureColumn("document_template_versions", "name", "TEXT DEFAULT ''");
  await ensureColumn(
    "document_template_versions",
    "form_type",
    "TEXT NOT NULL DEFAULT 'client'",
  );
  await ensureColumn(
    "document_template_versions",
    "format",
    "TEXT NOT NULL DEFAULT 'html'",
  );
  await ensureColumn(
    "document_template_versions",
    "docx_template_base64",
    "TEXT DEFAULT ''",
  );
  await ensureColumn(
    "document_template_versions",
    "approval_status",
    "TEXT NOT NULL DEFAULT 'draft'",
  );

  await ensureColumn("clinic_appointments", "canonical_client_id", "INTEGER");
  await ensureColumn("clinic_appointments", "pet_id", "INTEGER");
  await ensureColumn("clinic_appointments", "doctor_membership_id", "INTEGER");
  await ensureColumn(
    "clinic_appointments",
    "duration_minutes",
    "INTEGER NOT NULL DEFAULT 30",
  );
  await ensureColumn("clinic_appointments", "reason", "TEXT DEFAULT ''");
  await ensureColumn("clinic_appointments", "room", "TEXT DEFAULT ''");
  await ensureColumn("clinic_appointments", "notes", "TEXT DEFAULT ''");
  await ensureColumn("clinic_appointments", "escorter_name", "TEXT DEFAULT ''");
  await ensureColumn("clinic_appointments", "referral", "TEXT DEFAULT ''");
  await ensureColumn(
    "clinic_appointments",
    "cancellation_note",
    "TEXT DEFAULT ''",
  );
  await ensureColumn(
    "clinic_appointments",
    "cancellation_reason_code",
    "TEXT DEFAULT ''",
  );
  await ensureColumn(
    "clinic_appointments",
    "visit_result_code",
    "TEXT DEFAULT ''",
  );
  await ensureColumn(
    "clinic_appointments",
    "visit_result_note",
    "TEXT DEFAULT ''",
  );
  await ensureColumn("clinic_appointments", "started_at", "DATETIME");
  await ensureColumn("clinic_appointments", "completed_at", "DATETIME");
  await ensureColumn("clinic_appointments", "updated_at", "DATETIME");
  await ensureColumn("clinic_appointments", "repeat_of_appointment_id", "INTEGER");
  await db.exec(`
    CREATE TABLE IF NOT EXISTS appointment_move_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      appointment_id INTEGER NOT NULL REFERENCES clinic_appointments(id) ON DELETE CASCADE,
      from_appointment_at DATETIME NOT NULL,
      to_appointment_at DATETIME NOT NULL,
      from_branch_id INTEGER REFERENCES clinic_branches(id) ON DELETE SET NULL,
      to_branch_id INTEGER REFERENCES clinic_branches(id) ON DELETE SET NULL,
      from_branch_name TEXT DEFAULT '',
      to_branch_name TEXT DEFAULT '',
      from_doctor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      to_doctor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      from_doctor_name TEXT DEFAULT '',
      to_doctor_name TEXT DEFAULT '',
      from_resource_id INTEGER REFERENCES clinic_resources(id) ON DELETE SET NULL,
      to_resource_id INTEGER REFERENCES clinic_resources(id) ON DELETE SET NULL,
      from_resource_name TEXT DEFAULT '',
      to_resource_name TEXT DEFAULT '',
      from_room TEXT DEFAULT '',
      to_room TEXT DEFAULT '',
      moved_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_appointment_move_history_appointment
      ON appointment_move_history(clinic_id, appointment_id, created_at);
  `);
  for (const column of [
    "from_branch_name",
    "to_branch_name",
    "from_doctor_name",
    "to_doctor_name",
    "from_resource_name",
    "to_resource_name",
  ])
    await ensureColumn(
      "appointment_move_history",
      column,
      "TEXT DEFAULT ''",
    );
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      task_type TEXT NOT NULL DEFAULT 'task' CHECK(task_type IN ('task', 'call')),
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low', 'normal', 'high', 'urgent')),
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'in_progress', 'completed', 'cancelled')),
      assignee_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      due_at DATETIME,
      client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
      pet_id INTEGER REFERENCES pets(id) ON DELETE SET NULL,
      appointment_id INTEGER REFERENCES clinic_appointments(id) ON DELETE SET NULL,
      medical_record_id INTEGER REFERENCES medical_records(id) ON DELETE SET NULL,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      completed_at DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_clinic_tasks_registry
      ON clinic_tasks(clinic_id, status, due_at, assignee_membership_id);
    CREATE TABLE IF NOT EXISTS clinic_task_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      task_id INTEGER NOT NULL REFERENCES clinic_tasks(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      from_status TEXT DEFAULT '',
      to_status TEXT DEFAULT '',
      note TEXT DEFAULT '',
      actor_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_clinic_task_history_task
      ON clinic_task_history(clinic_id, task_id, created_at);
  `);
  await ensureColumn("clinic_invoices", "canonical_client_id", "INTEGER");
  await ensureColumn("clinic_invoices", "pet_id", "INTEGER");

  await db.exec(`
    CREATE TABLE IF NOT EXISTS medical_record_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      target TEXT NOT NULL CHECK(target IN ('complaint', 'description', 'diagnosis', 'recommendation')),
      content TEXT NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_medical_record_templates_clinic
      ON medical_record_templates(clinic_id, target, status);
    CREATE TABLE IF NOT EXISTS doctor_schedule_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      interval_type TEXT NOT NULL DEFAULT 'work',
      is_system INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS appointment_reasons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      default_duration_minutes INTEGER NOT NULL DEFAULT 30,
      color TEXT NOT NULL DEFAULT '#0f766e',
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      allowed_specializations TEXT NOT NULL DEFAULT '[]',
      allowed_doctor_ids TEXT NOT NULL DEFAULT '[]',
      required_resources TEXT NOT NULL DEFAULT '[]',
      patient_preparation TEXT DEFAULT '',
      internal_instructions TEXT DEFAULT '',
      online_booking_enabled INTEGER NOT NULL DEFAULT 0,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_appointment_reasons_clinic ON appointment_reasons(clinic_id, status, sort_order);
    CREATE TABLE IF NOT EXISTS clinic_resources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      resource_type TEXT NOT NULL CHECK(resource_type IN ('room', 'operating_room', 'ultrasound', 'xray', 'laboratory', 'equipment', 'other')),
      description TEXT DEFAULT '',
      capacity INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'archived')),
      operational_status TEXT NOT NULL DEFAULT 'available' CHECK(operational_status IN ('available', 'unavailable', 'maintenance')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_resources_branch_name ON clinic_resources(clinic_id, branch_id, lower(name));
    CREATE TABLE IF NOT EXISTS resource_schedule_intervals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      resource_id INTEGER NOT NULL REFERENCES clinic_resources(id) ON DELETE CASCADE,
      starts_at DATETIME NOT NULL,
      ends_at DATETIME NOT NULL,
      interval_type TEXT NOT NULL CHECK(interval_type IN ('available', 'unavailable', 'maintenance')),
      note TEXT DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_resource_schedule_range ON resource_schedule_intervals(resource_id, starts_at, ends_at);
    CREATE TABLE IF NOT EXISTS doctor_schedule_intervals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE CASCADE,
      doctor_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
      starts_at DATETIME NOT NULL,
      ends_at DATETIME NOT NULL,
      interval_type TEXT NOT NULL DEFAULT 'work',
      note TEXT DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_doctor_schedule_range
      ON doctor_schedule_intervals(clinic_id, branch_id, doctor_membership_id, starts_at, ends_at);
    CREATE INDEX IF NOT EXISTS idx_appointments_tenant_date
      ON clinic_appointments(subdomain, appointment_at);
    CREATE INDEX IF NOT EXISTS idx_appointments_doctor_date
      ON clinic_appointments(doctor_membership_id, appointment_at);
    CREATE INDEX IF NOT EXISTS idx_appointments_pet_date
      ON clinic_appointments(pet_id, appointment_at);
  `);
  await ensureColumn(
    "doctor_schedule_templates",
    "created_by_account_id",
    "INTEGER",
  );
  await ensureColumn("clinic_appointments", "reason_id", "INTEGER");
  await ensureColumn("clinic_appointments", "resource_id", "INTEGER");
  await ensureColumn(
    "medical_records",
    "record_type",
    "TEXT DEFAULT 'consultation'",
  );
  await ensureColumn("medical_records", "author_account_id", "INTEGER");
  await ensureColumn("medical_records", "invoice_id", "INTEGER");
  await ensureColumn("medical_records", "completed_at", "DATETIME");
  await ensureColumn("clinics", "timezone", "TEXT DEFAULT 'Europe/Moscow'");
  await ensureColumn("clinic_invoices", "appointment_id", "INTEGER");
  await ensureColumn("clinic_invoices", "doctor_membership_id", "INTEGER");
  await ensureColumn("clinic_invoices", "notes", "TEXT DEFAULT ''");
  await ensureColumn("clinic_invoices", "cancelled_at", "DATETIME");
  await ensureColumn("clinic_invoices", "updated_at", "DATETIME");
  await ensureColumn(
    "clinic_payments",
    "operation_type",
    "TEXT DEFAULT 'payment'",
  );
  await ensureColumn("clinic_payments", "note", "TEXT DEFAULT ''");
  await ensureColumn("clinic_payments", "account_id", "INTEGER");
  await ensureColumn("clinic_payments", "cash_shift_id", "INTEGER");
  await ensureColumn("clinics", "auto_cancel_on_decline", "INTEGER DEFAULT 0");
  await ensureColumn("clinics", "show_confirmation_indicators", "INTEGER DEFAULT 1");
  await ensureColumn("clinics", "color_by_reason", "INTEGER DEFAULT 0");
  await ensureColumn("clinic_appointments", "confirmation_status", "TEXT DEFAULT 'unconfirmed'");
  const reasonDefaults = [
    ["Первичный прием", "primary", 30, "#0f766e", 10],
    ["Повторный прием", "follow_up", 30, "#2563eb", 20],
    ["Вакцинация", "vaccination", 20, "#7c3aed", 30],
    ["Экстренный прием", "emergency", 60, "#dc2626", 40],
  ];
  const reasonClinics = await db.all("SELECT id FROM clinics");
  for (const clinic of reasonClinics) {
    for (const reason of reasonDefaults) {
      await db.run(
        `INSERT OR IGNORE INTO appointment_reasons
         (clinic_id, name, code, default_duration_minutes, color, sort_order)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [clinic.id, ...reason],
      );
    }
  }
  const legacyRooms = await db.all(
    `SELECT DISTINCT a.clinic_id AS branch_id, c.id AS clinic_id, trim(a.room) AS name
     FROM clinic_appointments a JOIN clinics c ON c.subdomain = a.subdomain
     WHERE trim(COALESCE(a.room, '')) != ''`,
  );
  for (const room of legacyRooms) {
    await db.run(
      `INSERT OR IGNORE INTO clinic_resources (clinic_id, branch_id, name, resource_type, description)
       VALUES (?, ?, ?, 'room', 'Создано из legacy-поля кабинета')`,
      [room.clinic_id, room.branch_id, room.name],
    );
    const resource = await db.get(
      "SELECT id FROM clinic_resources WHERE clinic_id = ? AND branch_id = ? AND lower(name) = lower(?)",
      [room.clinic_id, room.branch_id, room.name],
    );
    await db.run(
      `UPDATE clinic_appointments SET resource_id = ? WHERE clinic_id = ? AND lower(trim(room)) = lower(?) AND resource_id IS NULL`,
      [resource.id, room.branch_id, room.name],
    );
  }
  const scheduleTemplateDefaults = [
    ["Первая смена", "09:00", "15:00", "work"],
    ["Вторая смена", "15:00", "21:00", "work"],
    ["Полный день", "09:00", "18:00", "work"],
    ["Ночное дежурство", "21:00", "09:00", "on_call"],
  ];
  for (const template of scheduleTemplateDefaults) {
    await db.run(
      `INSERT INTO doctor_schedule_templates (clinic_id, name, start_time, end_time, interval_type, is_system)
       SELECT NULL, ?, ?, ?, ?, 1
       WHERE NOT EXISTS (SELECT 1 FROM doctor_schedule_templates WHERE clinic_id IS NULL AND name = ?)`,
      [template[0], template[1], template[2], template[3], template[0]],
    );
  }
  await db.run(
    "UPDATE clinic_appointments SET status = 'completed', completed_at = COALESCE(completed_at, appointment_at) WHERE status = 'done'",
  );
  await db.run(
    "UPDATE clinic_appointments SET duration_minutes = 30 WHERE duration_minutes IS NULL OR duration_minutes < 5",
  );
  await db.run(
    "UPDATE clinic_appointments SET reason = 'Ветеринарный прием' WHERE trim(COALESCE(reason, '')) = ''",
  );
  await db.run(
    "UPDATE clinic_appointments SET updated_at = COALESCE(updated_at, appointment_at, CURRENT_TIMESTAMP)",
  );
  await db.run(`
    UPDATE clinic_appointments
    SET doctor_membership_id = (
      SELECT m.id FROM memberships m
      JOIN accounts a ON a.id = m.account_id
      JOIN clinics c ON c.id = m.clinic_id
      WHERE m.role = 'doctor' AND c.subdomain = clinic_appointments.subdomain
        AND instr(lower(a.name), lower(trim(clinic_appointments.doctor_name))) > 0
      ORDER BY m.id LIMIT 1
    )
    WHERE doctor_membership_id IS NULL AND trim(COALESCE(doctor_name, '')) != ''
  `);

  const medicalTemplateDefaults = [
    [
      "Первичный анамнез",
      "complaint",
      "Причина обращения:\nКогда появились симптомы:\nДинамика состояния:\nАппетит и жажда:\nМочеиспускание и дефекация:\nПредшествующее лечение:\nАллергии и хронические заболевания:",
    ],
    [
      "Повторный прием",
      "complaint",
      "Изменения с прошлого приема:\nВыполнение назначений:\nПереносимость препаратов:\nТекущие жалобы:",
    ],
    [
      "Общий клинический осмотр",
      "description",
      "Общее состояние:\nСознание и поведение:\nСлизистые и CRT:\nЛимфатические узлы:\nДыхательная система:\nСердечно-сосудистая система:\nПищеварительная система:\nМочеполовая система:\nКожа и шерсть:\nОпорно-двигательный аппарат:",
    ],
    [
      "Вакцинация — осмотр",
      "description",
      "Жалоб нет. Перед вакцинацией проведен клинический осмотр. Противопоказаний к вакцинации на момент осмотра не выявлено.",
    ],
    [
      "Базовые рекомендации",
      "recommendation",
      "Режим и уход:\nНазначения:\nКонтроль состояния:\nПовторный прием:\nПоводы для срочного обращения:",
    ],
  ];
  for (const template of medicalTemplateDefaults) {
    await db.run(
      `INSERT INTO medical_record_templates (clinic_id, title, target, content, is_system)
       SELECT NULL, ?, ?, ?, 1
       WHERE NOT EXISTS (SELECT 1 FROM medical_record_templates WHERE clinic_id IS NULL AND title = ? AND target = ?)`,
      [template[0], template[1], template[2], template[0], template[1]],
    );
  }

  const legacyClients = await db.all(
    "SELECT * FROM clinic_clients ORDER BY id",
  );
  await db.exec("BEGIN");
  try {
    for (const legacy of legacyClients) {
      const tenant = await db.get(
        "SELECT id FROM clinics WHERE subdomain = ?",
        [legacy.subdomain],
      );
      if (!tenant) continue;

      let client = await db.get(
        "SELECT id FROM clients WHERE legacy_client_id = ?",
        [legacy.id],
      );
      if (!client) {
        const result = await db.run(
          `INSERT INTO clients
           (clinic_id, primary_branch_id, legacy_client_id, full_name, phone, phone_normalized, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
          [
            tenant.id,
            legacy.clinic_id,
            legacy.id,
            legacy.full_name,
            legacy.phone || "",
            normalizePhone(legacy.phone),
            legacy.created_at,
          ],
        );
        client = { id: result.lastID };
      }

      let pet = await db.get("SELECT id FROM pets WHERE legacy_client_id = ?", [
        legacy.id,
      ]);
      if (!pet && legacy.pet_name) {
        const result = await db.run(
          `INSERT INTO pets (clinic_id, client_id, legacy_client_id, alias, created_at)
           VALUES (?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))`,
          [tenant.id, client.id, legacy.id, legacy.pet_name, legacy.created_at],
        );
        pet = { id: result.lastID };
      }

      await db.run(
        "UPDATE clinic_appointments SET canonical_client_id = ?, pet_id = COALESCE(pet_id, ?) WHERE client_id = ?",
        [client.id, pet?.id || null, legacy.id],
      );
      await db.run(
        "UPDATE clinic_invoices SET canonical_client_id = ?, pet_id = COALESCE(pet_id, ?) WHERE client_id = ?",
        [client.id, pet?.id || null, legacy.id],
      );
    }
    await db.exec("COMMIT");
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }
}

function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function readCookie(req, name) {
  const cookies = String(req.headers.cookie || "").split(";");
  for (const cookie of cookies) {
    const separator = cookie.indexOf("=");
    if (separator === -1) continue;
    if (cookie.slice(0, separator).trim() === name) {
      return decodeURIComponent(cookie.slice(separator + 1).trim());
    }
  }
  return "";
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_MS,
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: "lax",
    path: "/",
  });
}

async function createSession(
  accountId,
  membershipId = null,
  pendingMembershipIds = null,
) {
  await db.run("DELETE FROM sessions WHERE expires_at <= CURRENT_TIMESTAMP");
  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_MS).toISOString();
  await db.run(
    "INSERT INTO sessions (token_hash, account_id, membership_id, pending_membership_ids, expires_at) VALUES (?, ?, ?, ?, ?)",
    [
      hashSessionToken(token),
      accountId,
      membershipId,
      pendingMembershipIds ? JSON.stringify(pendingMembershipIds) : null,
      expiresAt,
    ],
  );
  return token;
}

async function getMembershipById(id) {
  return withEffectivePermissions(
    await db.get(
      `SELECT
       m.id AS membership_id, m.account_id, m.username, m.role, m.is_banned,
       a.name AS account_name, a.email, a.phone, COALESCE(a.avatar_data_url, '') AS avatar_data_url,
       a.is_banned AS account_is_banned,
       c.id AS clinic_id, COALESCE(c.subdomain, '') AS subdomain,
       COALESCE(c.name, '') AS clinic_name
     FROM memberships m
     JOIN accounts a ON a.id = m.account_id
     LEFT JOIN clinics c ON c.id = m.clinic_id
     WHERE m.id = ?`,
      [id],
    ),
  );
}

async function getSessionFromRequest(req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;

  const session = await db.get(
    `SELECT
       s.id AS session_id, s.account_id, s.membership_id, s.pending_membership_ids,
       s.impersonator_account_id, s.impersonator_membership_id, s.expires_at,
       m.username, m.role, m.is_banned,
       a.name AS account_name, a.email, a.phone, COALESCE(a.avatar_data_url, '') AS avatar_data_url,
       a.is_banned AS account_is_banned,
       c.id AS clinic_id, COALESCE(c.subdomain, '') AS subdomain,
       COALESCE(c.name, '') AS clinic_name
     FROM sessions s
     JOIN accounts a ON a.id = s.account_id
     LEFT JOIN memberships m ON m.id = s.membership_id
     LEFT JOIN clinics c ON c.id = m.clinic_id
     WHERE s.token_hash = ? AND s.expires_at > CURRENT_TIMESTAMP`,
    [hashSessionToken(token)],
  );

  if (session) {
    await db.run(
      "UPDATE sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE id = ?",
      [session.session_id],
    );
  }
  return withEffectivePermissions(session || null);
}

// Инициализация БД
let db;
let relationRegistry;
let viewDefinitionRegistry;
let layoutDefinitionRegistry;
let customObjectService;
let importJobService;
let publicApiService;
let workflowDefinitionService;
let documentSignatureService;
// Deprecated tenant registry handlers remain behind HTTP 410 during expand/contract.
let aiModelRegistry = null;
let aiPlatform;
let copilot;
let workflowEngine;
let reportBuilderService;

function workflowAuditContext(run, reason) {
  return {
    clinicId: run.clinic_id,
    accountId: run.actor?.account_id,
    membershipId: run.actor?.membership_id,
    reason,
    correlationId: run.correlation_id,
  };
}

async function resolveWorkflowActor(run) {
  const version = await db.get(
    "SELECT published_by_membership_id FROM workflow_versions WHERE clinic_id = ? AND id = ?",
    [run.clinic_id, run.workflow_version_id],
  );
  const actor = version?.published_by_membership_id
    ? await getMembershipById(version.published_by_membership_id)
    : null;
  if (!actor || actor.clinic_id !== run.clinic_id || actor.is_banned === 1 || actor.account_is_banned === 1) {
    throw Object.assign(new Error("Публикатор workflow больше не имеет активного доступа"), { status: 403 });
  }
  return actor;
}

function workflowActorShape(actor, run) {
  return {
    accountId: actor.account_id,
    membershipId: actor.membership_id,
    role: actor.role,
    branchId: actor.branch_id || null,
    permissions: actor.permissions || [],
    workflowAncestry: parseJsonArray(run.ancestry_json),
    workflowDepth: Number(run.depth || 0),
    correlationId: run.correlation_id,
  };
}

function parseJsonArray(value) {
  try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed : []; }
  catch { return []; }
}

async function publishWorkflowRecordEvent(req, { objectCode, recordId, eventType, record, changedFieldCodes = [] }) {
  const event = {
    clinicId: req.currentUser.clinic_id,
    objectCode,
    recordId,
    eventId: crypto.randomUUID(),
    eventType,
    changedFieldCodes,
    actor: customObjectActor(req),
    record,
    correlationId: req.correlationId || null,
  };
  await Promise.all([publicApiService.enqueueRecordEvent(event), workflowEngine.enqueueRecordEvent(event)]);
}

async function executeWorkflowRecordAction({ clinicId, run, node, actor }) {
  const actionActor = workflowActorShape(actor, run);
  const config = node.config || {};
  if (config.objectCode === "client") {
    const permission = node.type === "search_record" ? "clients.view" : "clients.manage";
    if (!(actor.permissions || []).includes(permission)) throw Object.assign(new Error(`Нет права ${permission}`), { status: 403 });
    if (node.type === "search_record") {
      const query = `%${String(config.search || "").trim()}%`;
      const items = await db.all(
        `SELECT id, full_name, phone, email, status, created_at, updated_at FROM clients
         WHERE clinic_id = ? AND status = ? AND (full_name LIKE ? OR phone LIKE ? OR email LIKE ?)
         ORDER BY full_name LIMIT ?`,
        [clinicId, config.status === "deactivated" ? "archived" : "active", query, query, query, Math.min(100, Number(config.limit) || 20)],
      );
      return { items, total: items.length };
    }
    const rawValues = config.values && typeof config.values === "object" ? config.values : {};
    const values = { ...rawValues, ...(rawValues.notes !== undefined && rawValues.note === undefined ? { note: rawValues.notes } : {}) };
    delete values.notes;
    const allowed = ["full_name", "phone", "email", "note", "source", "discount"];
    const unknown = Object.keys(values).find((key) => !allowed.includes(key));
    if (unknown) throw Object.assign(new Error(`Поле client.${unknown} недоступно workflow`), { status: 400 });
    let recordId;
    if (node.type === "create_record") {
      const normalized = validateDomainCommand({ type: "client.create", values: { fullName: values.full_name, phone: values.phone, email: values.email, note: values.note } }, { permissions: actor.permissions || [] });
      const fullName = normalized.values.fullName;
      const created = await db.run(
        `INSERT INTO clients (clinic_id, full_name, phone, email, note, source, discount, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
        [clinicId, fullName, normalized.values.phone, normalized.values.email, normalized.values.note, values.source || "", Number(values.discount) || 0],
      );
      recordId = created.lastID;
    } else {
      recordId = Number(config.recordId);
      if (!Number.isInteger(recordId) || recordId <= 0) throw Object.assign(new Error("Некорректный client recordId"), { status: 400 });
      const existing = await db.get("SELECT * FROM clients WHERE clinic_id = ? AND id = ? AND status = 'active'", [clinicId, recordId]);
      if (!existing) throw Object.assign(new Error("Клиент не найден"), { status: 404 });
      const next = Object.fromEntries(allowed.map((key) => [key, values[key] === undefined ? existing[key] : values[key]]));
      await db.run(
        `UPDATE clients SET full_name = ?, phone = ?, email = ?, note = ?, source = ?, discount = ?, updated_at = CURRENT_TIMESTAMP
         WHERE clinic_id = ? AND id = ?`,
        [next.full_name, next.phone, next.email, next.note, next.source, Number(next.discount) || 0, clinicId, recordId],
      );
    }
    const record = await db.get("SELECT id, full_name, phone, email, note, source, discount, status, created_at, updated_at FROM clients WHERE clinic_id = ? AND id = ?", [clinicId, recordId]);
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, ?, 'client', ?, ?)`,
      [clinicId, actor.account_id, actor.membership_id, node.type === "create_record" ? "create" : "update", recordId,
        JSON.stringify({ workflowRunId: run.id, changedFieldCodes: Object.keys(values), correlationId: run.correlation_id })],
    );
    const event = {
      clinicId, objectCode: "client", recordId, eventId: crypto.randomUUID(),
      eventType: node.type === "create_record" ? "record.created" : "record.updated",
      changedFieldCodes: Object.keys(values), actor: actionActor, record,
      workflowAncestry: actionActor.workflowAncestry, workflowDepth: actionActor.workflowDepth,
      correlationId: run.correlation_id,
    };
    await Promise.all([publicApiService.enqueueRecordEvent(event), workflowEngine.enqueueRecordEvent(event)]);
    return record;
  }
  if (node.type === "search_record") {
    const result = await customObjectService.listRecords(clinicId, config.objectCode, actionActor, {
      search: config.search || "", status: config.status || "active", limit: config.limit || 20,
    });
    if (!result || result.forbidden) throw Object.assign(new Error("Нет доступа к поиску записей"), { status: 403 });
    return { items: result.items, total: result.items.length };
  }
  const recordId = config.recordId == null ? null : String(config.recordId);
  const result = await customObjectService.saveRecord(
    clinicId,
    config.objectCode,
    node.type === "update_record" ? recordId : null,
    { values: config.values || {}, relations: config.relations || {}, position: config.position },
    actionActor,
    workflowAuditContext({ ...run, actor }, `${node.type} из workflow ${run.workflow_definition_id}`),
  );
  if (!result || result.forbidden) throw Object.assign(new Error("Нет доступа к изменению записи"), { status: 403 });
  return result.record || result;
}

async function executeWorkflowTaskAction({ clinicId, run, config, actor }) {
  if (!(actor.permissions || []).includes("tasks.create")) throw Object.assign(new Error("Нет права tasks.create"), { status: 403 });
  const normalizedCommand = validateDomainCommand({ type: "task.create", values: { title: config.title || "Задача workflow", description: config.description || "", dueAt: config.dueAt || null, priority: config.priority || "normal", clientId: config.clientId || null, petId: config.petId || null } }, { permissions: actor.permissions || [] });
  const assigneeId = config.assigneeMembershipId ? Number(config.assigneeMembershipId) : null;
  if (assigneeId) {
    const assignee = await db.get("SELECT id FROM memberships WHERE clinic_id = ? AND id = ? AND is_banned = 0", [clinicId, assigneeId]);
    if (!assignee) throw Object.assign(new Error("Исполнитель задачи не найден в клинике"), { status: 400 });
  }
  const created = await withTransaction(db, async (tx) => {
    const result = await tx.run(
      `INSERT INTO clinic_tasks
       (clinic_id, task_type, title, description, priority, status, assignee_membership_id, due_at,
        client_id, pet_id, appointment_id, medical_record_id, created_by_account_id)
       VALUES (?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?)`,
      [clinicId, config.taskType === "call" ? "call" : "task", normalizedCommand.values.title,
        normalizedCommand.values.description, normalizedCommand.values.priority, assigneeId,
        normalizedCommand.values.dueAt, normalizedCommand.values.clientId, normalizedCommand.values.petId, config.appointmentId || null,
        config.medicalRecordId || null, actor.account_id],
    );
    await tx.run(
      "INSERT INTO clinic_task_history (clinic_id, task_id, action, to_status, actor_account_id, note) VALUES (?, ?, 'create', 'new', ?, ?)",
      [clinicId, result.lastID, actor.account_id, `Workflow run ${run.id}`],
    );
    return result;
  });
  return { id: created.lastID, status: "new" };
}

async function resolveRelationRecord({ clinicId, objectCode, recordId }) {
  if (objectCode === "client") {
    const row = await db.get(
      "SELECT clinic_id AS clinicId, status FROM clients WHERE clinic_id = ? AND id = ?",
      [clinicId, Number(recordId)],
    );
    return row ? { exists: true, clinicId: row.clinicId,
      status: row.status === "active" ? "active" : "deactivated" } : null;
  }
  if (objectCode === "membership") {
    const row = await db.get(
      "SELECT clinic_id AS clinicId, is_banned AS isBanned FROM memberships WHERE clinic_id = ? AND id = ?",
      [clinicId, Number(recordId)],
    );
    return row ? { exists: true, clinicId: row.clinicId,
      status: row.isBanned === 0 ? "active" : "deactivated" } : null;
  }
  const customObject = await db.get(
    "SELECT id FROM object_definitions WHERE clinic_id = ? AND code = ? AND definition_type = 'custom' AND status = 'active'",
    [clinicId, objectCode],
  );
  if (customObject) {
    const row = await db.get(
      "SELECT clinic_id AS clinicId, status FROM custom_object_records WHERE clinic_id = ? AND object_definition_id = ? AND id = ?",
      [clinicId, customObject.id, String(recordId)],
    );
    return row ? { exists: true, clinicId: row.clinicId, status: row.status } : null;
  }
  throw new TypeError(`relation record adapter is not registered: ${objectCode}`);
}

async function initDb() {
  db = await openDatabase(process.env.DATABASE_PATH || undefined);

  // Проверяем схему старой таблицы (миграция для добавления subdomain)
  const tableInfo = await db.all("PRAGMA table_info(users)");
  const hasSubdomain = tableInfo.some((col) => col.name === "subdomain");
  if (!hasSubdomain && tableInfo.length > 0) {
    console.log(
      "Обнаружена старая схема таблицы users. Пересоздаем таблицу для поддержки поддоменов...",
    );
    await db.exec("DROP TABLE users");
  }

  // Таблица пользователей (с поддержкой поддоменов и полей клиники)
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT,
      subdomain TEXT DEFAULT '',
      password TEXT,
      role TEXT,
      name TEXT,
      phone TEXT,
      email TEXT,
      clinic_name TEXT,
      city TEXT,
      address TEXT,
      staff_size TEXT,
      is_banned INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(username, subdomain)
    )
  `);

  // Таблица настроек
  await db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `);

  // Заполнение базовых пользователей (seed)
  const usersCount = await db.get("SELECT COUNT(*) as count FROM users");
  if (usersCount.count === 0 && DEMO_MODE) {
    const defaultUsers = [
      // Супер админ платформы Heew (поддомен пустой '')
      {
        username: "admin",
        subdomain: "",
        password: hashLegacyPassword("admin123"),
        role: "super_admin",
        name: "Александр (Супер Админ)",
        email: "admin@heew.com",
      },
      // Стандартные пользователи для демонстрационной клиники 'myclinic'
      {
        username: "owner",
        subdomain: "myclinic",
        password: hashLegacyPassword("owner123"),
        role: "clinic_owner",
        name: "Дмитрий (Владелец клиники)",
        clinic_name: 'Ветеринарный Центр "Айболит"',
        city: "Москва",
        address: "ул. Ленина, д. 10",
        staff_size: "6-15",
        email: "owner@ibolit.ru",
      },
      {
        username: "doctor",
        subdomain: "myclinic",
        password: hashLegacyPassword("doctor123"),
        role: "doctor",
        name: "Д-р Анна Смирнова (Врач)",
        email: "anna@ibolit.ru",
      },
      {
        username: "client",
        subdomain: "myclinic",
        password: hashLegacyPassword("client123"),
        role: "client",
        name: "Мария и кот Барсик (Клиент)",
        email: "maria@mail.ru",
      },
    ];

    for (const u of defaultUsers) {
      await db.run(
        `INSERT INTO users (username, subdomain, password, role, name, clinic_name, city, address, staff_size, email) 
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          u.username,
          u.subdomain || "",
          u.password,
          u.role,
          u.name,
          u.clinic_name || "",
          u.city || "",
          u.address || "",
          u.staff_size || "",
          u.email || "",
        ],
      );
    }
    console.log("Базовые пользователи успешно созданы.");
  }

  await initializeLegacyOperationalSchema();
  await initializeBranchSchema();
  await initializeAuthSchema();
  await initializeDashboardLayouts(db);
  await initializeReportBuilder(db);
  await initializeRoleObjectDefaults(db);
  await initializeMetadataFeatureFlags(db);
  await initializeObjectDefinitions(db);
  await initializeFieldDefinitions(db);
  await initializeSystemObjectDefinitions(db);
  await initializeSystemFieldDefinitions(db);

  // Заполнение настроек платформы (идемпотентно, не затирая существующие значения)
  const defaultSettings = [
    { key: "platform_name", value: "Heew" },
    { key: "seo_title", value: "Heew — CRM для ветеринарных клиник" },
    {
      key: "seo_description",
      value:
        "Профессиональная облачная платформа для автоматизации учета, расписаний и медицинских карт в ветклиниках Heew.",
    },
    {
      key: "seo_keywords",
      value: "ветеринарная клиника, crm для ветклиники, Heew",
    },
    { key: "favicon_emoji", value: "" },
    { key: "grafana_url", value: "https://grafana.heew.ru" },
    { key: "allow_owner_registration", value: "true" },
    { key: "maintenance_mode", value: "false" },
    {
      key: "maintenance_message",
      value:
        "Платформа Heew находится на техническом обслуживании. Мы скоро вернемся!",
    },
    { key: "smtp_host", value: "smtp.heew.com" },
    { key: "smtp_port", value: "587" },
    { key: "smtp_user", value: "noreply@heew.com" },
  ];

  for (const s of defaultSettings) {
    await db.run("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", [
      s.key,
      s.value,
    ]);
  }

  if (DEMO_MODE) {
    await seedOwnerDashboardData();
  }
  await initializeClientSchema();
  if (DEMO_MODE) {
    await seedDemoPetDetails();
  }
  await initializeMetadataSecurityAudit(db);
  await initializeClientFieldMigration(db);
  await initializeRelationDefinitions(db);
  await initializeViewDefinitions(db);
  await initializeLayoutDefinitions(db);
  await initializeCustomObjects(db);
  await initializeWorkflowDefinitions(db);
  await initializeWorkflowEngine(db);
  await initializeAiPlatform(db);
  await initializeClientOperations(db);
  await initializeReception(db);
  await initializeCopilot(db);
  await initializeClinicalEpisodes(db);
  await initializeDiagnoses(db);
  await initializeTreatmentPlans(db);
  await initializeLaboratory(db);
  await initializeInventory(db);
  if (DEMO_MODE) {
    await seedDemoInventoryData();
  }
  await initializeEncounterOrders(db);
  await initializeSurgery(db);
  await initializeInpatient(db);
  await initializePayroll(db);
  await initializeFiscalization(db);
  await initializeClinicalProtocols(db);
  await initializeClinicalSafety(db);
  await initializeDocumentSignatures(db);
  documentSignatureService = createDocumentSignatureService(db);
  await backfillDocumentSignatures(db, documentSignatureService);
  await initializeServiceRecipes(db);
  await initializeServiceConsumptions(db);
  await initUnisenderSchema(db);
  await initializeImportJobs(db, IMPORT_STAGING_DIR);
  await initializePublicApi(db);
  for (const clinic of await db.all("SELECT id FROM clinics ORDER BY id")) {
    await backfillClientCustomFields(db, clinic.id);
    await installClientManagerRelation(db, clinic.id);
    await migrateLegacyViewPreferences(db, clinic.id);
    await installSystemLayouts(db, clinic.id);
  }
  relationRegistry = createRelationRegistry(db, { resolveRecord: resolveRelationRecord });
  viewDefinitionRegistry = createViewDefinitionRegistry(db);
  layoutDefinitionRegistry = createLayoutDefinitionRegistry(db);
  customObjectService = createCustomObjectService(db);
  workflowDefinitionService = createWorkflowDefinitionService(db);
  aiPlatform = createAiPlatform(db);
  copilot = createCopilot(db, {
    complete: (input, actor) => aiPlatform.complete(input, actor),
    transcribeAudio: (input, actor) => aiPlatform.transcribeAudio(input, actor),
    businessCatalog: async (actor) => {
      const permissionByObject={client:"clients.view",pet:"pets.view",appointment:"appointments.view",medical_record:"medical_records.view",invoice:"billing.invoices.view",payment:"billing.payments.view",task:"tasks.view",vaccination:"vaccinations.view",inventory:"inventory.view"};
      const systemRows=await db.all(`SELECT o.id,o.code,o.singular_label label,o.description FROM object_definitions o WHERE o.clinic_id=? AND o.definition_type='system' AND o.status='active' ORDER BY o.code`,[actor.clinicId]); const system=[];
      for(const object of systemRows){const permission=permissionByObject[object.code];if(permission&&!actor.permissions.includes(permission))continue;const fields=await db.all("SELECT code,label,data_type dataType FROM field_definitions WHERE clinic_id=? AND object_definition_id=? AND status='active' ORDER BY created_at,code LIMIT 100",[actor.clinicId,object.id]);system.push({code:object.code,label:object.label,description:object.description||"",fields});}
      const operational=[{code:"vaccination",label:"Вакцинация",permission:"vaccinations.view",fields:["pet","client","vaccine","administered_at","next_due_at","batch_number"]},{code:"inventory",label:"Складская позиция",permission:"inventory.view",fields:["title","quantity","min_quantity","unit"]},{code:"invoice",label:"Счёт",permission:"billing.invoices.view",fields:["client","status","amount","paid_amount","invoice_date"]},{code:"payment",label:"Платёж",permission:"billing.payments.view",fields:["invoice","amount","method","payment_date"]}];for(const object of operational)if(actor.permissions.includes(object.permission)&&!system.some(item=>item.code===object.code))system.push({code:object.code,label:object.label,description:"Рабочая сущность CRM",fields:object.fields.map(code=>({code,label:code,dataType:"operational"}))});
      const custom=[];for(const object of await customObjectService.listObjects(actor.clinicId,actor)){const schema=await customObjectService.schema(actor.clinicId,object.code,actor);if(schema&&!schema.forbidden)custom.push({code:object.code,label:object.singularLabel,description:object.description||"",fields:schema.fields.map(field=>({code:field.code,label:field.label,dataType:field.dataType}))});}
      return {scope:"business_only",excluded:["settings","roles","permissions","secrets","schema_administration"],system,custom};
    },
    searchBusinessEntities: async ({query,actor}) => {const items=[];for(const object of await customObjectService.listObjects(actor.clinicId,actor)){const result=await customObjectService.listRecords(actor.clinicId,object.code,actor,{search:query,limit:5});if(!result||result.forbidden)continue;const primary=result.fields.find(field=>["text","phone","email"].includes(field.dataType));for(const record of result.items)items.push({entity:"custom_record",id:record.id,label:String(record.values[primary?.code]||record.id),secondary:object.singularLabel,confidence:0.75,reason:`Совпадение в объекте «${object.singularLabel}»`,href:`/objects/${object.code}/${record.id}`});}return items.slice(0,10);},
    answerWithFacts: async ({text,facts,actor}) => {
      const prompt=`Ответь сотруднику только по фактам CRM. Вопрос: ${JSON.stringify(String(text||"").slice(0,4000))}\n\nФакты, единственный источник цифр и клинических сведений:\n${String(facts||"").slice(0,12000)}\n\nВерни JSON {"reply":"краткий ответ по-русски"}. Не добавляй цифры, имена и диагнозы, которых нет в фактах. Если факта нет, так и скажи.`;
      let run; let lastError;
      for (const dataClasses of [["personal","medical"],["personal"],["general"]]) {
        try { run=await aiPlatform.run({prompt,purpose:"copilot_grounded_answer",structuredOutput:true,dataClasses},actor); lastError=null; break; }
        catch (err) { lastError=err; if (err?.code!=="compatible_model_unavailable") throw err; }
      }
      if (!run) throw lastError;
      const cleaned=String(run.answer||"").replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/i,"").trim();
      const parsed=JSON.parse(cleaned);
      return String(parsed?.reply||"").trim().slice(0,4000);
    },
    extractIntent: async ({text,history,context,catalog,capabilities,actor}) => {
      const wiki=renderCopilotWiki({catalog,commands:capabilities});
      const conversation=JSON.stringify((history||[]).slice(-12));
      const clinic=await db.get("SELECT timezone FROM clinics WHERE id=?",[actor.clinicId]);
      const now=new Date().toISOString();
      const pageBlock=context?.recordMeta?`\n\n## Current open page context\nRoute: ${context.route}. Open record: ${context.recordMeta.entity} "${context.recordMeta.label}" (${context.recordMeta.secondary}). If the user refers to "его/её/этого питомца/клиента/приём" or omits the name, assume they mean this open record.`:context?.route?`\n\n## Current open page context\nRoute: ${context.route}`:"";
      const prompt=`${wiki}\n\n## Clock\nCurrent UTC: ${now}. Clinic timezone: ${clinic?.timezone||"Europe/Moscow"}. Resolve relative dates such as сегодня/завтра into ISO timestamps in that timezone.${pageBlock}\n\n## Conversation history (redacted, oldest first)\n${conversation}\n\n## Current request\n${JSON.stringify(text)}\n\nReturn only JSON without markdown. Do not expose hidden chain-of-thought. If the user asks for any figures, status, results, statistics or a summary, do not invent numbers: set action to question, leave reply empty, put names into searchTerms, and list the data to load in reads. Allowed reads only: clinic_metrics, patient_summary, laboratory, invoices, appointments, tasks, vaccinations. clinic_metrics is the clinic-wide operational snapshot and contains no client names. patient_summary and laboratory need one pet, from searchTerms or the open record. Schema: {"reply":"short natural Russian response that never claims an unconfirmed write already happened","planSteps":["concise observable step"],"questions":["only blocking clarification"],"action":"search|create|update|archive|restore|task|question","reads":["only codes from the allowed list"],"entities":["client|pet|appointment|medical_record|task|invoice|payment|vaccination|inventory|custom_record"],"owner":{"fullName":"","phone":"","email":"","city":"","address":""}|null,"pet":{"alias":"","species":"cat|dog|other","breed":"","sex":"male|female|unknown","birthday":"exact YYYY-MM-DD or empty","weight":null,"color":"","chipNumber":"","note":"only facts with no dedicated safe field"}|null,"clinical":{"complaint":"symptoms, circumstances and relevant owner-reported history","findings":"existing examination and investigation results","plan":"explicit next diagnostics/procedures/treatment; keep conditional owner readiness conditional","diagnosis":"only an explicitly stated diagnosis","facts":{}}|null,"actions":[{"type":"an exact available command code","values":{"only fields listed for that command":"value"}}],"searchTerms":[]}. Parse the entire current message in light of conversation history. Preserve every business and clinical fact in an appropriate available field. For an existing animal, put profile fields into pet.update and housing, nutrition, parasite prevention, past diseases, medications and travel into pet_anamnesis.update. Convert explicitly written Russian calendar dates to exact YYYY-MM-DD; never derive a birth date from an age. For appointment.create use an exact ISO appointmentAt; for task.create use an exact ISO dueAt. A repeat appointment may omit branchId, doctorId, reasonId and durationMinutes when they should be inherited from the latest completed appointment, but never omit appointmentAt. Put a requested short patient report into appointment notes; the server replaces missing notes with a permission-filtered recent medical summary. Map кастрирован to reproductiveStatus=neutered, стерилизована to sterilized, otherwise do not invent status. Keep branded food details in nutritionComment when they are more specific than catalog selections. Put treatment instructions in currentMedications only when the user says they were prescribed. Use empty values instead of inventing facts or dates. Put every requested mutation into actions, using only command codes and fields from Available commands. Never invent settings/schema/permission commands or record IDs. Put owner and pet names needed to resolve target records into searchTerms. A complete new owner + animal + clinical intake should be action=create even without the word create. Ask a question only when missing data blocks a safe action.`;
      let run;
      let lastError;
      for (const dataClasses of [["personal","medical"],["personal"],["general"]]) {
        try {
          run=await aiPlatform.run({prompt,purpose:"copilot_agent_plan",structuredOutput:true,dataClasses},actor);
          lastError=null;
          break;
        } catch (err) {
          lastError=err;
          if (err?.code !== "compatible_model_unavailable") throw err;
        }
      }
      if (!run) throw lastError;
      const cleaned=String(run.answer||"").replace(/^```(?:json)?\s*/i,"").replace(/\s*```$/i,"").trim();
      return JSON.parse(cleaned);
    },
  });
  workflowEngine = createWorkflowEngine(db, {
    resolveActor: resolveWorkflowActor,
    executeRecordAction: executeWorkflowRecordAction,
    executeTaskAction: executeWorkflowTaskAction,
    executeAiAction: async ({ clinicId, run, config, actor }) => {
      if (!actor?.permissions?.includes("ai.use")) throw Object.assign(new Error("У автора workflow нет права ai.use"), { status: 403 });
      return aiPlatform.run({ prompt: config.prompt, modelId: config.modelId || null, purpose: "workflow", correlationId: run.correlation_id }, {
        clinicId, accountId: actor.account_id, membershipId: actor.membership_id, permissions: actor.permissions,
      });
    },
  });
  importJobService = createImportJobService(db, { storageRoot: IMPORT_STAGING_DIR, customObjectService });
  publicApiService = createPublicApiService(db, { customObjectService });
  reportBuilderService = createReportBuilderService(db);
  registerDashboardLayoutRoutes({
    app,
    service: createDashboardLayoutService(db),
    requirePermission,
  });
  registerReportBuilderRoutes({ app, service: reportBuilderService, requirePermission });
  registerClientOperationsRoutes({ app, db, requirePermission });
  registerReceptionRoutes({ app, db, requirePermission });
  registerClinicalEpisodeRoutes({ app, db, requirePermission });
  registerEncounterOrderRoutes({ app, db, requirePermission, publishRecordEvent: publishWorkflowRecordEvent });
  registerDiagnosisRoutes({ app, db, requirePermission });
  registerTreatmentPlanRoutes({ app, db, requirePermission });
  registerLaboratoryRoutes({ app, db, requirePermission });
  registerSurgeryRoutes({ app, db, requirePermission });
  registerInpatientRoutes({ app, db, requirePermission, postServiceConsumptionInTransaction });
  registerPayrollRoutes({ app, db, requirePermission });
  registerFiscalizationRoutes({ app, db, requirePermission });
  registerClinicalProtocolRoutes({ app, db, requirePermission });
  registerClinicalSafetyRoutes({ app, db, requirePermission });
  registerDocumentSignatureRoutes({ app, db, service: documentSignatureService, requirePermission, verifyPassword });
  registerInventoryRoutes({ app, db, requirePermission });
  registerServiceRecipeRoutes({ app, db, requirePermission });
  registerServiceConsumptionRoutes({ app, db, requirePermission });
  registerProfileRoutes({
    app,
    db,
    requireClinicUser,
    verifyPassword,
    hashPassword,
  });
  registerUnisenderRoutes({ app, db, requirePermission, audit: async (req, action, entityType, entityId, payload = {}) => db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [req.currentUser.clinic_id,req.currentUser.account_id,req.currentUser.id,action,entityType,String(entityId),JSON.stringify(payload)]) });
  customObjectService.setRecordEventPublisher(async (event) => {
    await Promise.all([
      publicApiService.enqueueRecordEvent(event),
      workflowEngine.enqueueRecordEvent(event),
    ]);
  });
  registerPublicApiRoutes({ app, customObjectService, publicApiService, requirePermission });
  await initSsoDatabase(db);
  const oidcService = createOidcService({
    db,
    getSessionFromRequest,
    withEffectivePermissions,
    getBaseUrl(req) {
      if (process.env.SSO_ISSUER) return process.env.SSO_ISSUER;
      const host = req?.headers?.["x-forwarded-host"] || req?.headers?.host || "crm.heew.ru";
      const proto = req?.headers?.["x-forwarded-proto"] || (req?.secure ? "https" : "http");
      return `${proto}://${host}`;
    },
  });
  registerOidcRoutes({
    app,
    db,
    oidcService,
    requireSuperAdmin: [requireSession, requireSuperAdmin],
  });
  app.use(apiErrorHandler);
  importJobService.start();
  publicApiService.start();
  workflowEngine.start();
  reportBuilderService.start();
  await initMangoSchema(db);
}

async function initializeLegacyOperationalSchema() {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_branches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subdomain TEXT NOT NULL,
      name TEXT NOT NULL,
      name_normalized TEXT DEFAULT '',
      city TEXT,
      address TEXT,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      status TEXT DEFAULT 'active',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      deactivated_at DATETIME
    );

    CREATE TABLE IF NOT EXISTS clinic_clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subdomain TEXT NOT NULL,
      clinic_id INTEGER NOT NULL,
      full_name TEXT NOT NULL,
      pet_name TEXT NOT NULL,
      phone TEXT,
      created_at DATETIME NOT NULL,
      last_visit_at DATETIME,
      FOREIGN KEY (clinic_id) REFERENCES clinic_branches(id)
    );

    CREATE TABLE IF NOT EXISTS clinic_appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subdomain TEXT NOT NULL,
      clinic_id INTEGER NOT NULL,
      client_id INTEGER,
      doctor_name TEXT NOT NULL,
      client_name TEXT NOT NULL,
      pet_name TEXT NOT NULL,
      appointment_at DATETIME NOT NULL,
      status TEXT NOT NULL,
      channel TEXT,
      amount REAL DEFAULT 0,
      FOREIGN KEY (clinic_id) REFERENCES clinic_branches(id),
      FOREIGN KEY (client_id) REFERENCES clinic_clients(id)
    );

    CREATE TABLE IF NOT EXISTS clinic_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subdomain TEXT NOT NULL,
      clinic_id INTEGER NOT NULL,
      client_id INTEGER,
      invoice_date DATETIME NOT NULL,
      due_date DATETIME,
      status TEXT NOT NULL,
      amount REAL NOT NULL,
      paid_amount REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (clinic_id) REFERENCES clinic_branches(id),
      FOREIGN KEY (client_id) REFERENCES clinic_clients(id)
    );

    CREATE TABLE IF NOT EXISTS clinic_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subdomain TEXT NOT NULL,
      clinic_id INTEGER NOT NULL,
      invoice_id INTEGER,
      payment_date DATETIME NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL,
      FOREIGN KEY (clinic_id) REFERENCES clinic_branches(id),
      FOREIGN KEY (invoice_id) REFERENCES clinic_invoices(id)
    );

    CREATE TABLE IF NOT EXISTS clinic_stock_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subdomain TEXT NOT NULL,
      clinic_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      quantity REAL NOT NULL,
      min_quantity REAL NOT NULL,
      unit TEXT DEFAULT 'шт',
      FOREIGN KEY (clinic_id) REFERENCES clinic_branches(id)
    );
  `);
}

async function initializeBranchSchema() {
  await ensureColumn("clinic_branches", "name_normalized", "TEXT DEFAULT ''");
  await ensureColumn("clinic_branches", "phone", "TEXT DEFAULT ''");
  await ensureColumn("clinic_branches", "email", "TEXT DEFAULT ''");
  await ensureColumn(
    "clinic_branches",
    "updated_at",
    "DATETIME",
  );
  await ensureColumn("clinic_branches", "deactivated_at", "DATETIME");
  await db.run(
    "UPDATE clinic_branches SET updated_at = COALESCE(updated_at, created_at, CURRENT_TIMESTAMP)",
  );
  const branchesWithoutNormalizedName = await db.all(
    "SELECT id, name FROM clinic_branches WHERE name_normalized = '' OR name_normalized IS NULL",
  );
  for (const branch of branchesWithoutNormalizedName) {
    await db.run("UPDATE clinic_branches SET name_normalized = ? WHERE id = ?", [
      String(branch.name || "").trim().toLocaleLowerCase("ru"),
      branch.id,
    ]);
  }
  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_clinic_branches_tenant_status
      ON clinic_branches(subdomain, status, name);
    CREATE INDEX IF NOT EXISTS idx_clinic_branches_tenant_name
      ON clinic_branches(subdomain, name_normalized);
  `);
}

async function seedOwnerDashboardData() {
  await initializeLegacyOperationalSchema();

  const existing = await db.get(
    "SELECT COUNT(*) as count FROM clinic_branches WHERE subdomain = ?",
    ["myclinic"],
  );
  if (existing.count > 0) return;

  const branches = [
    ["myclinic", "Айболит Центр", "Москва", "ул. Ленина, 10"],
    ["myclinic", "Айболит Север", "Москва", "пр-т Мира, 84"],
    ["myclinic", "Айболит Юг", "Москва", "Каширское ш., 18"],
  ];

  const branchIds = [];
  for (const branch of branches) {
    const result = await db.run(
      "INSERT INTO clinic_branches (subdomain, name, name_normalized, city, address, updated_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)",
      [branch[0], branch[1], branch[1].toLocaleLowerCase("ru"), branch[2], branch[3]],
    );
    branchIds.push(result.lastID);
  }

  const clientRows = [
    [branchIds[0], "Мария Орлова", "Барсик", "+7 900 111-22-33", -24, -1],
    [branchIds[0], "Антон Серов", "Ричи", "+7 900 222-33-44", -8, 0],
    [branchIds[0], "Елена Волкова", "Мотя", "+7 900 333-44-55", -2, 1],
    [branchIds[1], "Олег Павлов", "Лаки", "+7 900 444-55-66", -36, -3],
    [branchIds[1], "Ирина Белова", "Ника", "+7 900 555-66-77", -6, 0],
    [branchIds[2], "Сергей Котов", "Буся", "+7 900 666-77-88", -18, -2],
    [branchIds[2], "Наталья Миронова", "Чарли", "+7 900 777-88-99", -4, 2],
  ];

  const clientIds = [];
  for (const client of clientRows) {
    const result = await db.run(
      `INSERT INTO clinic_clients
       (subdomain, clinic_id, full_name, pet_name, phone, created_at, last_visit_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        "myclinic",
        client[0],
        client[1],
        client[2],
        client[3],
        getIsoDate(client[4]),
        getIsoDate(client[5]),
      ],
    );
    clientIds.push(result.lastID);
  }

  const appointments = [
    [
      branchIds[0],
      clientIds[0],
      "Анна Смирнова",
      "Мария Орлова",
      "Барсик",
      -1,
      11,
      "done",
      "phone",
      4800,
    ],
    [
      branchIds[0],
      clientIds[1],
      "Павел Ильин",
      "Антон Серов",
      "Ричи",
      0,
      10,
      "done",
      "site",
      7600,
    ],
    [
      branchIds[0],
      clientIds[2],
      "Анна Смирнова",
      "Елена Волкова",
      "Мотя",
      0,
      16,
      "planned",
      "phone",
      3200,
    ],
    [
      branchIds[1],
      clientIds[3],
      "Ольга Нестерова",
      "Олег Павлов",
      "Лаки",
      -3,
      14,
      "done",
      "walk_in",
      11400,
    ],
    [
      branchIds[1],
      clientIds[4],
      "Ольга Нестерова",
      "Ирина Белова",
      "Ника",
      0,
      12,
      "planned",
      "site",
      4100,
    ],
    [
      branchIds[2],
      clientIds[5],
      "Дмитрий Кузьмин",
      "Сергей Котов",
      "Буся",
      -2,
      13,
      "done",
      "phone",
      5800,
    ],
    [
      branchIds[2],
      clientIds[6],
      "Дмитрий Кузьмин",
      "Наталья Миронова",
      "Чарли",
      2,
      15,
      "planned",
      "site",
      6900,
    ],
    [
      branchIds[0],
      clientIds[0],
      "Павел Ильин",
      "Мария Орлова",
      "Барсик",
      4,
      9,
      "planned",
      "phone",
      3900,
    ],
    [
      branchIds[1],
      clientIds[4],
      "Анна Смирнова",
      "Ирина Белова",
      "Ника",
      5,
      17,
      "planned",
      "site",
      4500,
    ],
  ];

  for (const appointment of appointments) {
    await db.run(
      `INSERT INTO clinic_appointments
       (subdomain, clinic_id, client_id, doctor_name, client_name, pet_name, appointment_at, status, channel, amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "myclinic",
        appointment[0],
        appointment[1],
        appointment[2],
        appointment[3],
        appointment[4],
        getIsoDate(appointment[5], appointment[6]),
        appointment[7],
        appointment[8],
        appointment[9],
      ],
    );
  }

  const invoices = [
    [branchIds[0], clientIds[0], -1, 0, "paid", 4800, 4800],
    [branchIds[0], clientIds[1], 0, 7, "partial", 7600, 3000],
    [branchIds[0], clientIds[2], -5, -1, "overdue", 12500, 0],
    [branchIds[1], clientIds[3], -3, 4, "paid", 11400, 11400],
    [branchIds[1], clientIds[4], 0, 5, "open", 4100, 0],
    [branchIds[2], clientIds[5], -2, 2, "partial", 5800, 2000],
    [branchIds[2], clientIds[6], -12, -4, "overdue", 9400, 0],
    [branchIds[0], clientIds[0], -18, -10, "paid", 3600, 3600],
  ];

  const invoiceIds = [];
  for (const invoice of invoices) {
    const result = await db.run(
      `INSERT INTO clinic_invoices
       (subdomain, clinic_id, client_id, invoice_date, due_date, status, amount, paid_amount)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "myclinic",
        invoice[0],
        invoice[1],
        getIsoDate(invoice[2]),
        getIsoDate(invoice[3]),
        invoice[4],
        invoice[5],
        invoice[6],
      ],
    );
    invoiceIds.push(result.lastID);
  }

  const payments = [
    [branchIds[0], invoiceIds[0], -1, 4800, "card"],
    [branchIds[0], invoiceIds[1], 0, 3000, "cash"],
    [branchIds[1], invoiceIds[3], -3, 11400, "card"],
    [branchIds[2], invoiceIds[5], -2, 2000, "sbp"],
    [branchIds[0], invoiceIds[7], -18, 3600, "card"],
  ];

  for (const payment of payments) {
    await db.run(
      `INSERT INTO clinic_payments
       (subdomain, clinic_id, invoice_id, payment_date, amount, method)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        "myclinic",
        payment[0],
        payment[1],
        getIsoDate(payment[2]),
        payment[3],
        payment[4],
      ],
    );
  }

  const stock = [
    [branchIds[0], "Вакцина Nobivac DHPPI", 4, 8, "доз"],
    [branchIds[0], "Шприцы 5 мл", 240, 120, "шт"],
    [branchIds[1], "Катетер внутривенный 22G", 11, 20, "шт"],
    [branchIds[1], "Корм Recovery", 17, 10, "шт"],
    [branchIds[2], "Перчатки нитриловые M", 45, 80, "пар"],
    [branchIds[2], "Тест-полоски глюкоза", 9, 12, "уп"],
  ];

  for (const item of stock) {
    await db.run(
      `INSERT INTO clinic_stock_items
       (subdomain, clinic_id, title, quantity, min_quantity, unit)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ["myclinic", item[0], item[1], item[2], item[3], item[4]],
    );
  }
}

async function seedDemoPetDetails() {
  const clinic = await db.get("SELECT id FROM clinics WHERE subdomain = 'myclinic'");
  if (!clinic) return;
  const demoPets = [
    ["Барсик", "cat", "Британская короткошерстная", "male"],
    ["Ричи", "dog", "Корги", "male"],
    ["Мотя", "cat", "Шотландская вислоухая", "female"],
    ["Лаки", "dog", "Лабрадор", "male"],
    ["Ника", "dog", "Немецкая овчарка", "female"],
    ["Буся", "cat", "Мейн-кун", "female"],
    ["Чарли", "dog", "Бигль", "male"],
  ];
  for (const [alias, type, breed, sex] of demoPets) {
    await db.run(
      `UPDATE pets
       SET type = ?, breed = CASE WHEN breed = '' THEN ? ELSE breed END, sex = CASE WHEN sex = 'unknown' THEN ? ELSE sex END
       WHERE clinic_id = ? AND alias = ? AND (type IS NULL OR type = '')`,
      [type, breed, sex, clinic.id, alias],
    );
  }
}

async function seedDemoInventoryData() {
  const clinic = await db.get("SELECT id FROM clinics WHERE subdomain = 'myclinic'");
  if (!clinic) return;
  const existing = await db.get(
    "SELECT COUNT(*) AS count FROM inventory_items WHERE clinic_id = ?",
    [clinic.id],
  );
  if (Number(existing?.count || 0) > 0) return;

  const category = await db.get(
    "SELECT id FROM inventory_categories WHERE clinic_id = ? AND code = 'general'",
    [clinic.id],
  );
  const units = await db.all(
    "SELECT id, code FROM inventory_units WHERE clinic_id = ?",
    [clinic.id],
  );
  const warehouses = await db.all(
    "SELECT id, branch_id FROM inventory_warehouses WHERE clinic_id = ? AND status = 'active' ORDER BY branch_id, id",
    [clinic.id],
  );
  if (!category || !units.length || !warehouses.length) return;

  const unitByCode = new Map(units.map((u) => [u.code, u.id]));
  const pieceUnit = unitByCode.get("piece") || units[0].id;
  const doseUnit = unitByCode.get("dose") || pieceUnit;
  const packageUnit = unitByCode.get("package") || pieceUnit;

  const demoStock = [
    { code: "nobivac_dhppi", name: "Вакцина Nobivac DHPPI", batch: "NV-2026-041", unitId: doseUnit, warehouseIdx: 0, qty: 4, minStock: 8, cost: 450, salePrice: 950 },
    { code: "syringe_5ml", name: "Шприцы 5 мл", batch: "SH-2026-108", unitId: pieceUnit, warehouseIdx: 0, qty: 240, minStock: 120, cost: 8, salePrice: 25 },
    { code: "catheter_22g", name: "Катетер внутривенный 22G", batch: "KT-2026-022", unitId: pieceUnit, warehouseIdx: 1, qty: 11, minStock: 20, cost: 45, salePrice: 120 },
    { code: "recovery_food", name: "Корм Recovery", batch: "RC-2026-089", unitId: pieceUnit, warehouseIdx: 1, qty: 17, minStock: 10, cost: 280, salePrice: 460 },
    { code: "gloves_m", name: "Перчатки нитриловые M", batch: "GL-2026-310", unitId: pieceUnit, warehouseIdx: 2, qty: 45, minStock: 80, cost: 12, salePrice: 30 },
    { code: "glucose_strips", name: "Тест-полоски глюкоза", batch: "GS-2026-014", unitId: packageUnit, warehouseIdx: 2, qty: 9, minStock: 12, cost: 620, salePrice: 980 },
  ];

  for (const entry of demoStock) {
    const warehouse = warehouses[entry.warehouseIdx] || warehouses[0];
    const itemId = crypto.randomUUID();
    const batchId = crypto.randomUUID();
    const movementId = crypto.randomUUID();
    await db.run(
      `INSERT INTO inventory_items
       (id, clinic_id, code, name, category_id, storage_unit_id, sale_unit_id, sale_to_storage_factor, sale_price, tax_rate, track_batches, min_stock, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 0, 1, ?, 'active')`,
      [itemId, clinic.id, entry.code, entry.name, category.id, entry.unitId, entry.unitId, entry.salePrice, entry.minStock],
    );
    await db.run(
      `INSERT INTO inventory_batches
       (id, clinic_id, item_id, warehouse_id, batch_number, expires_at, purchase_price)
       VALUES (?, ?, ?, ?, ?, '2028-12-31', ?)`,
      [batchId, clinic.id, itemId, warehouse.id, entry.batch, entry.cost],
    );
    await db.run(
      `INSERT INTO inventory_stock_movements
       (id, clinic_id, item_id, warehouse_id, batch_id, movement_type, quantity_delta, unit_cost, source_type, source_id, note)
       VALUES (?, ?, ?, ?, ?, 'opening', ?, ?, 'opening_balance', ?, 'Начальный остаток')`,
      [movementId, clinic.id, itemId, warehouse.id, batchId, entry.qty, entry.cost, itemId],
    );
  }
}

const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

function isLoginRateLimited(req) {
  const key = req.ip;
  const now = Date.now();
  const state = loginAttempts.get(key);
  if (!state || now - state.startedAt > LOGIN_WINDOW_MS) {
    loginAttempts.set(key, { count: 0, startedAt: now });
    return false;
  }
  return state.count >= LOGIN_MAX_ATTEMPTS;
}

function recordFailedLogin(req) {
  const key = req.ip;
  const state = loginAttempts.get(key) || { count: 0, startedAt: Date.now() };
  state.count += 1;
  loginAttempts.set(key, state);
}

async function requireSession(req, res, next) {
  try {
    const session = await getSessionFromRequest(req);
    if (!session || !session.membership_id) {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Сессия истекла. Войдите снова." });
    }
    if (session.account_is_banned === 1 || session.is_banned === 1) {
      return res.status(403).json({ error: "Ваш аккаунт заблокирован" });
    }
    req.session = session;
    req.currentUser = {
      ...session,
      id: session.membership_id,
      name: session.account_name,
    };
    next();
  } catch (error) {
    next(error);
  }
}

const { requirePermission, requireAnyPermission, requireSuperAdmin, requireClinicUser } =
  createRoleGuards(requireSession);

app.post(
  "/api/import-jobs",
  ...requirePermission("imports.manage"),
  express.raw({ type: () => true, limit: "10mb" }),
  async (req, res, next) => {
    try {
      const job = await importJobService.create(req);
      res.status(202).json({ job });
    } catch (error) {
      next(error);
    }
  },
);

app.get("/api/import-jobs", ...requirePermission("imports.manage"), async (req, res) => {
  res.json({ items: await importJobService.list(req.currentUser.clinic_id, req.query.limit) });
});

app.get("/api/import-jobs/:id", ...requirePermission("imports.manage"), async (req, res) => {
  const job = await importJobService.get(req.currentUser.clinic_id, req.params.id);
  if (!job) return res.status(404).json({ error: "Загрузка не найдена" });
  res.json({ job });
});

app.get("/api/import-schemas", ...requirePermission("imports.manage"), async (req, res, next) => {
  try { res.json({ items: await importJobService.schemas(req) }); } catch (error) { next(error); }
});

app.post("/api/import-jobs/:id/configure", ...requirePermission("imports.manage"), async (req, res, next) => {
  try { res.json({ job: await importJobService.configure(req, req.params.id, req.body) }); } catch (error) { next(error); }
});

app.post("/api/import-jobs/:id/preview", ...requirePermission("imports.manage"), async (req, res, next) => {
  try { res.json(await importJobService.preview(req, req.params.id)); } catch (error) { next(error); }
});

app.post("/api/import-jobs/:id/confirm", ...requirePermission("imports.manage"), async (req, res, next) => {
  try { res.json(await importJobService.confirm(req, req.params.id, req.body.confirmationToken)); } catch (error) { next(error); }
});

app.post("/api/import-batches/:id/rollback", ...requirePermission("imports.manage"), async (req, res, next) => {
  try { res.json(await importJobService.rollbackBatch(req, req.params.id, req.body.confirm)); } catch (error) { next(error); }
});

app.post("/api/bulk-operations/preview", ...requirePermission("imports.manage"), async (req, res, next) => {
  try { res.json(await importJobService.bulkPreview(req, req.body)); } catch (error) { next(error); }
});

app.post("/api/bulk-operations/:id/confirm", ...requirePermission("imports.manage"), async (req, res, next) => {
  try { res.json(await importJobService.bulkConfirm(req, req.params.id, req.body.confirmationToken)); } catch (error) { next(error); }
});

app.post("/api/auth/login", async (req, res) => {
  const { identifier, username, password } = req.body;
  const loginIdentifier = normalizeIdentifier(identifier || username);

  if (!loginIdentifier || !password) {
    return res
      .status(400)
      .json({ error: "Введите email или телефон и пароль" });
  }

  if (isLoginRateLimited(req)) {
    return res.status(429).json({
      error: "Слишком много попыток входа. Повторите через 15 минут.",
    });
  }

  try {
    const candidates = await findAccountsByIdentifier(loginIdentifier);
    const matchedAccounts = [];
    for (const account of candidates) {
      if (await verifyPassword(account, password))
        matchedAccounts.push(account);
    }

    if (matchedAccounts.length === 0) {
      recordFailedLogin(req);
      return res
        .status(401)
        .json({ error: "Неверный email, телефон или пароль" });
    }

    const activeAccounts = matchedAccounts.filter(
      (account) => account.is_banned !== 1,
    );
    if (activeAccounts.length === 0) {
      return res.status(403).json({ error: "Ваш аккаунт заблокирован" });
    }

    const placeholders = activeAccounts.map(() => "?").join(",");
    let memberships = await db.all(
      `SELECT
         m.id AS membership_id, m.account_id, m.username, m.role, m.is_banned,
         a.name AS account_name, COALESCE(a.avatar_data_url, '') AS avatar_data_url,
         a.is_banned AS account_is_banned,
         c.id AS clinic_id, COALESCE(c.subdomain, '') AS subdomain,
         COALESCE(c.name, '') AS clinic_name
       FROM memberships m
       JOIN accounts a ON a.id = m.account_id
       LEFT JOIN clinics c ON c.id = m.clinic_id
       WHERE m.account_id IN (${placeholders}) AND m.is_banned = 0`,
      activeAccounts.map((account) => account.id),
    );

    const maintenanceMode = await db.get(
      'SELECT value FROM settings WHERE key = "maintenance_mode"',
    );
    const isMaintenance = maintenanceMode?.value === "true";
    if (isMaintenance) {
      memberships = memberships.filter(
        (membership) => membership.role === "super_admin",
      );
    }

    if (memberships.length === 0) {
      if (isMaintenance) {
        const maintenanceMessage = await db.get(
          'SELECT value FROM settings WHERE key = "maintenance_message"',
        );
        return res.status(503).json({
          error:
            maintenanceMessage?.value ||
            "Платформа временно находится на обслуживании.",
          is_maintenance: true,
        });
      }
      return res.status(403).json({
        error: "Учетная запись заблокирована или не имеет активных кабинетов",
      });
    }

    memberships = await Promise.all(memberships.map(withEffectivePermissions));

    loginAttempts.delete(req.ip);

    if (memberships.length > 1) {
      const token = await createSession(
        activeAccounts[0].id,
        null,
        memberships.map((membership) => membership.membership_id),
      );
      setSessionCookie(res, token);
      return res.json({
        requiresWorkspaceSelection: true,
        workspaces: memberships.map(toPublicUser),
      });
    }

    const membership = memberships[0];
    const token = await createSession(
      membership.account_id,
      membership.membership_id,
    );
    setSessionCookie(res, token);
    res.json({ user: toPublicUser(membership) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/auth/select-workspace", async (req, res) => {
  try {
    const session = await getSessionFromRequest(req);
    const membershipId = Number(req.body.membershipId);
    const allowedMemberships = JSON.parse(
      session?.pending_membership_ids || "[]",
    );
    if (
      !session ||
      session.membership_id ||
      !allowedMemberships.includes(membershipId)
    ) {
      return res
        .status(403)
        .json({ error: "Выбор кабинета недоступен. Выполните вход повторно." });
    }

    const membership = await getMembershipById(membershipId);
    if (
      !membership ||
      membership.is_banned === 1 ||
      membership.account_is_banned === 1
    ) {
      return res.status(403).json({ error: "Доступ к кабинету запрещен" });
    }

    await db.run(
      "UPDATE sessions SET account_id = ?, membership_id = ?, pending_membership_ids = NULL WHERE id = ?",
      [membership.account_id, membership.membership_id, session.session_id],
    );
    res.json({ user: toPublicUser(membership) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/auth/session", async (req, res) => {
  try {
    const session = await getSessionFromRequest(req);
    if (
      !session ||
      !session.membership_id ||
      session.account_is_banned === 1 ||
      session.is_banned === 1
    ) {
      clearSessionCookie(res);
      return res.status(401).json({ error: "Нет активной сессии" });
    }

    let originalAdminUser = null;
    if (session.impersonator_membership_id) {
      originalAdminUser = toPublicUser(
        await getMembershipById(session.impersonator_membership_id),
      );
    }
    res.json({ user: toPublicUser(session), originalAdminUser });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function safeRelativeRedirect(rawTarget, fallback = "/login") {
  const target = String(rawTarget || "").trim();
  if (
    !target ||
    !target.startsWith("/") ||
    target.startsWith("//") ||
    target.includes("\\") ||
    /[\r\n]/.test(target)
  ) {
    return fallback;
  }
  return target;
}

app.all(["/api/auth/logout", "/logout"], async (req, res) => {
  const token = readCookie(req, SESSION_COOKIE);
  if (token)
    await db.run("DELETE FROM sessions WHERE token_hash = ?", [
      hashSessionToken(token),
    ]);
  clearSessionCookie(res);
  if (req.method === "GET") {
    return res.redirect(safeRelativeRedirect(req.query.return_to, "/login"));
  }
  res.json({ success: true });
});

async function writeAuditEntry(connection, req, action, entityType, entityId, payload = {}) {
  await connection.run(
    `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      req.currentUser.clinic_id || null,
      req.currentUser.account_id || null,
      req.currentUser.id || null,
      action,
      entityType,
      entityId || null,
      JSON.stringify(payload),
    ],
  );
}

async function writeAudit(req, action, entityType, entityId, payload = {}) {
  await writeAuditEntry(db, req, action, entityType, entityId, payload);
}

function metadataAuditContext(req, reason) {
  return {
    clinicId: req.currentUser.clinic_id,
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    reason,
    permissions: req.currentUser.permissions || [],
  };
}

function customObjectActor(req) {
  return {
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    role: req.currentUser.role,
    branchId: req.currentUser.branch_id || null,
    permissions: req.currentUser.permissions || [],
  };
}

async function findFeatureFlagClinic(subdomain) {
  const normalized = String(subdomain || "").trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(normalized)) return null;
  return db.get(
    "SELECT id, subdomain, name FROM clinics WHERE lower(subdomain) = ?",
    [normalized],
  );
}

app.get("/api/feature-flags", requireClinicUser, async (req, res) => {
  const state = await loadMetadataFeatureFlags(db, req.currentUser.clinic_id, {
    globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
  });
  res.json({
    version: 1,
    globallyDisabled: state.globallyDisabled,
    flags: state.flags,
  });
});

function requireViewMutationReason(req, res) {
  const reason = String(req.body?.reason || "").trim();
  if (!reason || reason.length > 500) {
    res.status(400).json({ error: "Укажите причину длиной от 1 до 500 символов" });
    return null;
  }
  return reason;
}

const VIEW_OBJECT_PERMISSIONS = Object.freeze({
  client: "clients.view",
  pet: "pets.view",
  appointment: "appointments.view",
  medical_record: "medical_records.view",
  invoice: "billing.invoices.view",
  payment: "billing.payments.view",
  task: "tasks.view",
});

function canManageViews(req) {
  return req.currentUser.permissions.includes("views.manage");
}

async function viewObjectAccess(req, objectId) {
  const object = await db.get(
    "SELECT id, code FROM object_definitions WHERE clinic_id = ? AND id = ? AND status = 'active'",
    [req.currentUser.clinic_id, objectId],
  );
  if (!object) return { allowed: false, object: null, notFound: true };
  const permission = VIEW_OBJECT_PERMISSIONS[object.code];
  return { allowed: !permission || req.currentUser.permissions.includes(permission), object, permission };
}

async function requireViewObjectAccess(req, res, objectId) {
  const access = await viewObjectAccess(req, objectId);
  if (access.notFound) res.status(404).json({ error: "Объект не найден" });
  else if (!access.allowed) res.status(403).json({ error: "Недостаточно прав для этого действия", permission: access.permission });
  return access.allowed;
}

async function requireEditableView(req, res) {
  const view = await viewDefinitionRegistry.get(
    req.currentUser.clinic_id,
    req.params.id,
  );
  if (!view) {
    res.status(404).json({ error: "Представление не найдено" });
    return null;
  }
  if (!await requireViewObjectAccess(req, res, view.objectId)) return null;
  if (!canManageViews(req) && view.ownerMembershipId !== req.currentUser.id) {
    res.status(403).json({ error: "Недостаточно прав для этого действия", permission: "views.manage" });
    return null;
  }
  if (!canManageViews(req) && (
    view.visibility === "shared" || req.body.visibility === "shared" ||
    (req.body.ownerMembershipId !== undefined && Number(req.body.ownerMembershipId) !== req.currentUser.id)
  )) {
    res.status(403).json({ error: "Общие представления изменяет только администратор", permission: "views.manage" });
    return null;
  }
  return view;
}

app.get(
  "/api/metadata/schema/:objectCode",
  requireClinicUser,
  async (req, res) => {
    const objectCode = String(req.params.objectCode || "").trim().toLowerCase();
    const permission = VIEW_OBJECT_PERMISSIONS[objectCode];
    const hasSystemPermission = Boolean(
      permission && req.currentUser.permissions.includes(permission),
    );
    const customSchema = await customObjectService.schema(
      req.currentUser.clinic_id,
      objectCode,
      customObjectActor(req),
    );
    if (customSchema?.forbidden && !hasSystemPermission) {
      return res.status(403).json({ error: "Недостаточно прав для просмотра объекта" });
    }
    if (customSchema && !customSchema.forbidden) {
      const views = await viewDefinitionRegistry.list(req.currentUser.clinic_id, {
        objectId: customSchema.object.id,
        membershipId: req.currentUser.id,
        includeAll: false,
      });
      return res.json({ ...customSchema, views });
    }
    if (permission && !req.currentUser.permissions.includes(permission)) {
      return res.status(403).json({ error: "Недостаточно прав для этого действия", permission });
    }
    if (!permission && !req.currentUser.permissions.includes("metadata.manage")) {
      return res.status(403).json({ error: "Недостаточно прав для просмотра объекта" });
    }
    const object = await db.get(
      `SELECT id, code, singular_label AS singularLabel, plural_label AS pluralLabel,
              icon, description, status
       FROM object_definitions WHERE clinic_id = ? AND code = ? AND status = 'active'`,
      [req.currentUser.clinic_id, objectCode],
    );
    if (!object) return res.status(404).json({ error: "Объект не найден" });
    const fields = await db.all(
      `SELECT id, code, label, description, data_type AS dataType,
              value_source AS valueSource, cardinality, is_required AS isRequired,
              is_protected AS isProtected, status
       FROM field_definitions
       WHERE clinic_id = ? AND object_definition_id = ? AND status = 'active'
       ORDER BY is_protected DESC, label, code LIMIT 500`,
      [req.currentUser.clinic_id, object.id],
    );
    const views = await viewDefinitionRegistry.list(req.currentUser.clinic_id, {
      objectId: object.id,
      membershipId: req.currentUser.id,
      includeAll: false,
    });
    res.json({ object, fields, views });
  },
);

function customObjectError(res, error) {
  if (error instanceof TypeError) {
    res.status(400).json({ error: error.message });
    return true;
  }
  return false;
}

app.get("/api/custom-objects", requireClinicUser, async (req, res) => {
  const includeInactive = req.query.includeInactive === "true" && (req.currentUser.permissions.includes("schema.manage") || req.currentUser.permissions.includes("objects.manage"));
  res.json({ items: await customObjectService.listObjects(req.currentUser.clinic_id, customObjectActor(req), { includeInactive }) });
});

app.post("/api/custom-objects", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const reason = requireViewMutationReason(req, res);
  if (!reason) return;
  try {
    const object = await customObjectService.createObject(req.currentUser.clinic_id, req.body, customObjectActor(req), metadataAuditContext(req, reason));
    res.status(201).json({ object });
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.post("/api/custom-objects/import", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const reason = requireViewMutationReason(req, res);
  if (!reason) return;
  try {
    const object = await customObjectService.importObject(req.currentUser.clinic_id, req.body.definition, customObjectActor(req), metadataAuditContext(req, reason));
    res.status(201).json({ object });
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.get("/api/custom-objects/:code", requireClinicUser, async (req, res) => {
  const schema = await customObjectService.schema(req.currentUser.clinic_id, req.params.code, customObjectActor(req), { includeInactive: req.currentUser.permissions.includes("schema.manage") || req.currentUser.permissions.includes("objects.manage") });
  if (!schema) return res.status(404).json({ error: "Объект не найден" });
  if (schema.forbidden) return res.status(403).json({ error: "Недостаточно прав для просмотра объекта" });
  res.json(schema);
});

app.post("/api/custom-objects/:code/fields", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  try {
    const field = await customObjectService.addField(req.currentUser.clinic_id, req.params.code, req.body, customObjectActor(req), metadataAuditContext(req, reason));
    if (!field) return res.status(404).json({ error: "Объект не найден" });
    if (field.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
    res.status(201).json({ field });
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.post("/api/custom-objects/:code/relations", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  try {
    const relation = await customObjectService.addRelation(req.currentUser.clinic_id, req.params.code, req.body, customObjectActor(req), metadataAuditContext(req, reason));
    if (!relation) return res.status(404).json({ error: "Объект не найден" });
    if (relation.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
    res.status(201).json({ relation });
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.get("/api/custom-objects/:code/behaviors", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const result = await customObjectService.behaviorConfiguration(req.currentUser.clinic_id, req.params.code, customObjectActor(req));
  if (!result) return res.status(404).json({ error: "Объект не найден" });
  if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
  res.json(result);
});

app.put("/api/custom-objects/:code/fields/:fieldCode/behavior", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  try {
    const result = await customObjectService.saveFieldBehavior(req.currentUser.clinic_id, req.params.code, req.params.fieldCode, req.body, customObjectActor(req), metadataAuditContext(req, reason));
    if (!result) return res.status(404).json({ error: "Объект или поле не найдены" });
    if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
    res.json({ behavior: result });
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.post("/api/custom-objects/:code/fields/:fieldCode/dry-run", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  try {
    const result = await customObjectService.dryRunFieldBehavior(req.currentUser.clinic_id, req.params.code, req.params.fieldCode, req.body, customObjectActor(req));
    if (!result) return res.status(404).json({ error: "Объект или поле не найдены" });
    if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
    res.json(result);
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.post("/api/custom-objects/:code/evaluate", requireClinicUser, async (req, res) => {
  try {
    const result = await customObjectService.evaluateDraft(req.currentUser.clinic_id, req.params.code, req.body, customObjectActor(req));
    if (!result) return res.status(404).json({ error: "Объект не найден" });
    if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
    res.json(result);
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.get("/api/custom-objects/:code/records", requireClinicUser, async (req, res) => {
  const result = await customObjectService.listRecords(req.currentUser.clinic_id, req.params.code, customObjectActor(req), req.query);
  if (!result) return res.status(404).json({ error: "Объект не найден" });
  if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав для просмотра объекта" });
  res.json(result);
});

app.post("/api/custom-objects/:code/records", requireClinicUser, async (req, res) => {
  try {
    const result = await customObjectService.saveRecord(req.currentUser.clinic_id, req.params.code, null, req.body, customObjectActor(req), metadataAuditContext(req, "Создание записи пользовательского объекта"));
    if (!result) return res.status(404).json({ error: "Объект не найден" });
    if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав для создания записи" });
    res.status(201).json(result);
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.get("/api/custom-objects/:code/records/:id", requireClinicUser, async (req, res) => {
  const result = await customObjectService.getRecord(req.currentUser.clinic_id, req.params.code, req.params.id, customObjectActor(req));
  if (!result) return res.status(404).json({ error: "Запись не найдена" });
  if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
  res.json(result);
});

app.put("/api/custom-objects/:code/records/:id", requireClinicUser, async (req, res) => {
  try {
    const result = await customObjectService.saveRecord(req.currentUser.clinic_id, req.params.code, req.params.id, req.body, customObjectActor(req), metadataAuditContext(req, "Изменение записи пользовательского объекта"));
    if (!result) return res.status(404).json({ error: "Запись не найдена" });
    if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав для изменения записи" });
    res.json(result);
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.put("/api/custom-objects/:code/records/:id/status", requireClinicUser, async (req, res) => {
  if (req.body.confirm !== true) return res.status(400).json({ error: "Требуется явное подтверждение" });
  try {
    const result = await customObjectService.setRecordStatus(req.currentUser.clinic_id, req.params.code, req.params.id, req.body.status, customObjectActor(req), metadataAuditContext(req, req.body.status === "active" ? "Восстановление записи" : "Деактивация записи"));
    if (!result) return res.status(404).json({ error: "Запись не найдена" });
    if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
    res.json(result);
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.get("/api/custom-objects/:code/relation-options/:targetCode", requireClinicUser, async (req, res) => {
  res.json({ items: await customObjectService.relationOptions(req.currentUser.clinic_id, req.params.targetCode, customObjectActor(req), req.query.search) });
});

app.post("/api/custom-objects/:code/relation-options/:targetCode", requireClinicUser, async (req, res) => {
  res.json({ items: await customObjectService.relationOptions(req.currentUser.clinic_id, req.params.targetCode, customObjectActor(req), req.body.search, { sourceCode: req.params.code, fieldCode: req.body.fieldCode, values: req.body.values }) });
});

app.get("/api/custom-objects/:code/permissions", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const result = await customObjectService.permissions(req.currentUser.clinic_id, req.params.code, customObjectActor(req));
  if (!result) return res.status(404).json({ error: "Объект не найден" });
  if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
  res.json(result);
});

app.put("/api/custom-objects/:code/permissions", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  const result = await customObjectService.savePermissions(req.currentUser.clinic_id, req.params.code, req.body, customObjectActor(req), metadataAuditContext(req, reason));
  if (!result) return res.status(404).json({ error: "Объект не найден" });
  if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
  res.json(result);
});

app.get("/api/clinic/permission-simulator/:roleId", ...requirePermission("staff.manage"), async (req, res) => {
  const result = await customObjectService.simulatePermissions(req.currentUser.clinic_id, req.params.roleId, customObjectActor(req));
  if (!result) return res.status(404).json({ error: "Роль не найдена в этой клинике" });
  if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
  res.json(result);
});

app.post("/api/custom-objects/:code/lifecycle/:action", ...requireAnyPermission("schema.manage", "objects.manage"), async (req, res) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  if (req.params.action !== "impact" && req.body.confirm !== true) return res.status(400).json({ error: "Требуется явное подтверждение" });
  try {
    const result = await customObjectService.lifecycle(req.currentUser.clinic_id, req.params.code, req.params.action, req.body, customObjectActor(req), metadataAuditContext(req, reason));
    if (!result) return res.status(404).json({ error: "Объект не найден" });
    if (result.forbidden) return res.status(403).json({ error: "Недостаточно прав" });
    res.json(result);
  } catch (error) { if (!customObjectError(res, error)) throw error; }
});

app.get("/api/custom-objects/:code/export", requireClinicUser, async (req, res) => {
  const result = await customObjectService.exportObject(req.currentUser.clinic_id, req.params.code, customObjectActor(req), req.query.includeData === "true");
  if (!result || result.forbidden) return res.status(result ? 403 : 404).json({ error: result ? "Недостаточно прав" : "Объект не найден" });
  res.setHeader("Content-Disposition", `attachment; filename=heew-${req.params.code}.json`);
  res.json(result);
});

function aiRegistryActor(req, reason) {
  return {
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    reason,
  };
}

function aiActor(req) {
  return {
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    clinicId: req.currentUser.clinic_id,
    permissions: req.currentUser.permissions || [],
    role: req.currentUser.role,
    name: req.currentUser.name,
    branchId: req.currentUser.branch_id || null,
  };
}

app.get("/api/admin/ai/catalog", ...requireSuperAdmin, async (_req, res, next) => { try { res.json(await aiPlatform.adminCatalog()); } catch (error) { next(error); } });
app.post("/api/admin/ai/providers", ...requireSuperAdmin, async (req, res, next) => { try { res.status(201).json({ provider: await aiPlatform.saveProvider(req.body, aiActor(req)) }); } catch (error) { next(error); } });
app.patch("/api/admin/ai/providers/:id", ...requireSuperAdmin, async (req, res, next) => { try { res.json({ provider: await aiPlatform.saveProvider({ ...req.body, id: req.params.id }, aiActor(req)) }); } catch (error) { next(error); } });
app.post("/api/admin/ai/providers/:id/sync-models", ...requireSuperAdmin, async (req, res, next) => { try { res.json(await aiPlatform.syncModels(req.params.id, req.body || {}, aiActor(req))); } catch (error) { next(error); } });
app.post("/api/admin/ai/models", ...requireSuperAdmin, async (req, res, next) => { try { res.status(201).json({ model: await aiPlatform.saveModel(req.body, aiActor(req)) }); } catch (error) { next(error); } });
app.patch("/api/admin/ai/models/:id", ...requireSuperAdmin, async (req, res, next) => { try { res.json({ model: await aiPlatform.saveModel({ ...req.body, id: req.params.id }, aiActor(req)) }); } catch (error) { next(error); } });

app.get("/api/ai/catalog", ...requireAnyPermission("ai.use", "ai.builder", "ai.manage"), async (req, res, next) => { try { res.json(await aiPlatform.tenantCatalog(req.currentUser.clinic_id)); } catch (error) { next(error); } });
app.put("/api/ai/settings", ...requirePermission("ai.manage"), async (req, res, next) => { try { res.json(await aiPlatform.saveTenantSettings(req.currentUser.clinic_id, req.body, aiActor(req))); } catch (error) { next(error); } });
app.post("/api/ai/agents", ...requirePermission("ai.manage"), async (req, res, next) => { try { res.status(201).json({ agent: await aiPlatform.saveAgent(req.currentUser.clinic_id, req.body, aiActor(req)) }); } catch (error) { next(error); } });
app.post("/api/ai/chat", ...requirePermission("ai.use"), async (req, res, next) => { try { res.json(await aiPlatform.run(req.body, aiActor(req))); } catch (error) { next(error); } });
app.post("/api/ai/builder/preview", ...requirePermission("ai.builder"), async (req, res, next) => { try { res.status(201).json(await aiPlatform.builderDraft(req.body, aiActor(req))); } catch (error) { next(error); } });
app.post("/api/ai/builder/preview/:id/confirm", ...requirePermission("ai.builder"), async (req, res, next) => { try { res.json(await aiPlatform.confirmBuilderDraft(req.currentUser.clinic_id, req.params.id, aiActor(req))); } catch (error) { next(error); } });
app.post("/api/ai/clinical/drafts", ...requirePermission("ai.clinical"), async (req, res, next) => { try { res.status(201).json(await aiPlatform.clinicalDraft(req.body, aiActor(req))); } catch (error) { next(error); } });
app.post("/api/ai/clinical/drafts/:id/confirm", ...requirePermission("ai.clinical"), async (req, res, next) => { try { res.json(await aiPlatform.confirmClinicalDraft(req.currentUser.clinic_id, req.params.id, aiActor(req))); } catch (error) { next(error); } });
app.post("/api/ai/evaluations", ...requirePermission("ai.manage"), async (req, res, next) => { try { res.status(201).json(await aiPlatform.evaluation(req.currentUser.clinic_id, req.body.modelId)); } catch (error) { next(error); } });

app.get("/api/ai/copilot/catalog", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.json(copilot.catalog(aiActor(req)));}catch(error){next(error);}});
app.get("/api/ai/copilot/context", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.json(await copilot.resolveContext(req.query.route,aiActor(req)));}catch(error){next(error);}});
app.get("/api/ai/copilot/conversations", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.json(await copilot.list(aiActor(req)));}catch(error){next(error);}});
app.post("/api/ai/copilot/conversations", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.status(201).json({conversation:await copilot.create(req.body,aiActor(req))});}catch(error){next(error);}});
app.get("/api/ai/copilot/conversations/:id", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.json({conversation:await copilot.get(req.params.id,aiActor(req))});}catch(error){next(error);}});
app.delete("/api/ai/copilot/conversations/:id", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.json(await copilot.archive(req.params.id,aiActor(req)));}catch(error){next(error);}});
app.post("/api/ai/copilot/conversations/:id/messages", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.status(201).json(await copilot.message(req.params.id,req.body,aiActor(req)));}catch(error){next(error);}});
app.post("/api/ai/copilot/feedback", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.status(201).json(await copilot.feedback(req.body,aiActor(req)));}catch(error){next(error);}});
app.post("/api/ai/copilot/proposals/:id/confirm", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.json(await copilot.confirm(req.params.id,{...req.body,idempotencyKey:req.get("Idempotency-Key")||req.body.idempotencyKey},aiActor(req)));}catch(error){next(error);}});
app.post("/api/ai/copilot/proposals/:id/reject", ...requirePermission("ai.use"), async (req,res,next)=>{try{res.json(await copilot.reject(req.params.id,req.body,aiActor(req)));}catch(error){next(error);}});
app.post("/api/ai/copilot/transcriptions", ...requirePermission("ai.use"), express.json({limit:"15mb"}), async (req,res,next)=>{try{res.status(201).json(await copilot.transcribe(req.body,aiActor(req)));}catch(error){next(error);}});

app.all(["/api/ai/registry", "/api/ai/providers", "/api/ai/providers/:id", "/api/ai/providers/:id/lifecycle/:action", "/api/ai/models", "/api/ai/models/:id", "/api/ai/models/:id/lifecycle/:action"], requireSession, (_req, res) => res.status(410).json({ error: "Tenant credentials отключены. Модели публикует супер-администратор платформы." }));

app.get("/api/ai/registry", ...requirePermission("ai.manage"), async (req, res, next) => {
  try {
    res.json(await aiModelRegistry.list(req.currentUser.clinic_id, req.query));
  } catch (error) { next(error); }
});

app.post("/api/ai/providers", ...requirePermission("ai.manage"), async (req, res, next) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  try {
    const provider = await aiModelRegistry.createProvider(req.currentUser.clinic_id, req.body, aiRegistryActor(req, reason));
    res.status(201).json({ provider });
  } catch (error) { next(error); }
});

app.patch("/api/ai/providers/:id", ...requirePermission("ai.manage"), async (req, res, next) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  try {
    const provider = await aiModelRegistry.updateProvider(req.currentUser.clinic_id, req.params.id, req.body, aiRegistryActor(req, reason));
    res.json({ provider });
  } catch (error) { next(error); }
});

app.post("/api/ai/providers/:id/lifecycle/:action", ...requirePermission("ai.manage"), async (req, res, next) => {
  if (!["deactivate", "restore"].includes(req.params.action)) return res.status(404).json({ error: "Действие не найдено" });
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  if (req.body.confirm !== true) return res.status(400).json({ error: "Требуется явное подтверждение" });
  try {
    const provider = await aiModelRegistry.setProviderStatus(req.currentUser.clinic_id, req.params.id, req.params.action === "restore" ? "active" : "deactivated", aiRegistryActor(req, reason));
    res.json({ provider });
  } catch (error) { next(error); }
});

app.post("/api/ai/models", ...requirePermission("ai.manage"), async (req, res, next) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  try {
    const model = await aiModelRegistry.createModel(req.currentUser.clinic_id, req.body, aiRegistryActor(req, reason));
    res.status(201).json({ model });
  } catch (error) { next(error); }
});

app.patch("/api/ai/models/:id", ...requirePermission("ai.manage"), async (req, res, next) => {
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  try {
    const model = await aiModelRegistry.updateModel(req.currentUser.clinic_id, req.params.id, req.body, aiRegistryActor(req, reason));
    res.json({ model });
  } catch (error) { next(error); }
});

app.post("/api/ai/models/:id/lifecycle/:action", ...requirePermission("ai.manage"), async (req, res, next) => {
  if (!["deactivate", "restore"].includes(req.params.action)) return res.status(404).json({ error: "Действие не найдено" });
  const reason = requireViewMutationReason(req, res); if (!reason) return;
  if (req.body.confirm !== true) return res.status(400).json({ error: "Требуется явное подтверждение" });
  try {
    const model = await aiModelRegistry.setModelStatus(req.currentUser.clinic_id, req.params.id, req.params.action === "restore" ? "active" : "deactivated", aiRegistryActor(req, reason));
    res.json({ model });
  } catch (error) { next(error); }
});

function workflowRouteError(res, error) {
  const status = Number(error?.status || 500);
  if (status >= 400 && status < 500) {
    res.status(status).json({ error: error.message });
    return true;
  }
  return false;
}

app.get(
  "/api/workflows/catalog",
  ...requirePermission("workflow.manage"),
  (req, res) => res.json({
    schemaVersion: 1,
    triggers: WORKFLOW_TRIGGER_TYPES.map((type) => ({ type, label: WORKFLOW_TRIGGER_LABELS[type] })),
    nodes: WORKFLOW_NODE_TYPES.map((type) => ({ type, label: WORKFLOW_NODE_LABELS[type] })),
    recipe: workflowRecipeCatalog(req.currentUser.permissions || []),
    advancedAllowed: (req.currentUser.permissions || []).includes("workflow.advanced"),
  }),
);

app.get(
  "/api/workflows/advanced/catalog",
  ...requirePermission("workflow.advanced"),
  (_req, res) => res.json({
    schemaVersion: 1,
    triggers: WORKFLOW_TRIGGER_TYPES.map((type) => ({ type, label: WORKFLOW_TRIGGER_LABELS[type] })),
    nodes: WORKFLOW_NODE_TYPES.map((type) => ({ type, label: WORKFLOW_NODE_LABELS[type] })),
  }),
);

app.get(
  "/api/workflows",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    try {
      res.json(await workflowDefinitionService.list(req.currentUser.clinic_id, req.query));
    } catch (error) {
      if (!workflowRouteError(res, error)) throw error;
    }
  },
);

app.post(
  "/api/workflows",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const workflow = await workflowDefinitionService.create(
        req.currentUser.clinic_id,
        req.body,
        metadataAuditContext(req, reason),
      );
      res.status(201).json({ workflow });
    } catch (error) {
      if (!workflowRouteError(res, error)) throw error;
    }
  },
);

app.get(
  "/api/workflows/:id",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    try {
      const workflow = await workflowDefinitionService.get(
        req.currentUser.clinic_id,
        req.params.id,
      );
      if (!workflow) return res.status(404).json({ error: "Workflow не найден" });
      res.json({ workflow });
    } catch (error) {
      if (!workflowRouteError(res, error)) throw error;
    }
  },
);

app.put(
  "/api/workflows/:id/draft",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const workflow = await workflowDefinitionService.updateDraft(
        req.currentUser.clinic_id,
        req.params.id,
        req.body,
        metadataAuditContext(req, reason),
      );
      if (!workflow) return res.status(404).json({ error: "Workflow не найден" });
      res.json({ workflow });
    } catch (error) {
      if (!workflowRouteError(res, error)) throw error;
    }
  },
);

app.post(
  "/api/workflows/:id/draft",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const workflow = await workflowDefinitionService.startDraft(
        req.currentUser.clinic_id,
        req.params.id,
        metadataAuditContext(req, reason),
      );
      if (!workflow) return res.status(404).json({ error: "Workflow не найден" });
      res.status(201).json({ workflow });
    } catch (error) {
      if (!workflowRouteError(res, error)) throw error;
    }
  },
);

app.post(
  "/api/workflows/:id/publish",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    if (req.body.confirm !== true) {
      return res.status(400).json({ error: "Требуется явное подтверждение публикации" });
    }
    try {
      const workflow = await workflowDefinitionService.publish(
        req.currentUser.clinic_id,
        req.params.id,
        metadataAuditContext(req, reason),
      );
      if (!workflow) return res.status(404).json({ error: "Workflow не найден" });
      res.json({ workflow });
    } catch (error) {
      if (!workflowRouteError(res, error)) throw error;
    }
  },
);

app.get(
  "/api/workflows/:id/publish-preview",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    try {
      const preview = await workflowDefinitionService.publishPreview(req.currentUser.clinic_id, req.params.id);
      if (!preview) return res.status(404).json({ error: "Workflow не найден" });
      res.json(preview);
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.get(
  "/api/workflows/:id/variables",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    try {
      const workflow = await workflowDefinitionService.get(req.currentUser.clinic_id, req.params.id);
      if (!workflow) return res.status(404).json({ error: "Workflow не найден" });
      const definition = workflow.draftVersion?.definition || workflow.publishedVersion?.definition;
      if (!definition) return res.json({ variables: {} });
      let objectFields = [];
      const objectCode = definition.trigger?.config?.objectCode;
      if (objectCode) {
        const schema = await customObjectService.schema(req.currentUser.clinic_id, objectCode, customObjectActor(req));
        if (schema && !schema.forbidden) objectFields = schema.fields || [];
      }
      res.json({ variables: workflowVariables(definition, { objectFields }) });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.post(
  "/api/workflows/:id/test",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const workflow = await workflowDefinitionService.get(req.currentUser.clinic_id, req.params.id);
      if (!workflow) return res.status(404).json({ error: "Workflow не найден" });
      const result = await workflowEngine.testDraft(req.currentUser.clinic_id, workflow, req.body.sample || {});
      const storedResult = {
        ok: result.ok,
        runId: result.run?.id || null,
        error: result.error || null,
        steps: (result.run?.steps || []).map((step) => ({ nodeId: step.nodeId, nodeType: step.nodeType, status: step.status, error: step.error })),
      };
      await workflowDefinitionService.markTestResult(
        req.currentUser.clinic_id, req.params.id, storedResult, metadataAuditContext(req, reason),
      );
      res.status(result.ok ? 200 : 422).json(result);
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.post(
  "/api/workflows/:id/rollback",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    if (req.body.confirm !== true) return res.status(400).json({ error: "Требуется явное подтверждение rollback" });
    try {
      const workflow = await workflowDefinitionService.rollback(
        req.currentUser.clinic_id, req.params.id, req.body.versionNumber, metadataAuditContext(req, reason),
      );
      if (!workflow) return res.status(404).json({ error: "Workflow не найден" });
      res.json({ workflow });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.post(
  "/api/workflows/:id/run",
  ...requirePermission("workflow.run"),
  async (req, res) => {
    try {
      const run = await workflowEngine.manualRun(
        req.currentUser.clinic_id, req.params.id, req.body,
        { membershipId: req.currentUser.id, correlationId: req.correlationId },
        req.get("Idempotency-Key"),
      );
      if (!run) return res.status(404).json({ error: "Published workflow не найден" });
      await writeAudit(req, "run", "workflow_definition", req.params.id, { runId: run.id, triggerType: "manual" });
      res.status(202).json({ run });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.get(
  "/api/workflow-actions",
  ...requirePermission("workflow.run"),
  async (req, res) => {
    try {
      const result = await workflowDefinitionService.list(req.currentUser.clinic_id, { status: "published", limit: 200 });
      res.json({ items: result.items.filter((workflow) => workflow.publishedVersion?.definition.trigger?.type === "manual").map((workflow) => ({
        id: workflow.id,
        code: workflow.code,
        name: workflow.name,
        description: workflow.description,
        scope: workflow.publishedVersion.definition.trigger.config.scope,
        objectCode: workflow.publishedVersion.definition.trigger.config.objectCode || null,
      })) });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.get(
  "/api/workflow-runs",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    try { res.json(await workflowEngine.listRuns(req.currentUser.clinic_id, req.query)); }
    catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.get(
  "/api/workflow-runs/:id",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    try {
      const run = await workflowEngine.getRun(req.currentUser.clinic_id, req.params.id);
      if (!run) return res.status(404).json({ error: "Workflow run не найден" });
      res.json({ run });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.post(
  "/api/workflow-runs/:id/:action",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    if (req.params.action === "approve") {
      const reason = requireViewMutationReason(req, res); if (!reason) return;
      try {
        const run = await workflowEngine.controlRun(req.currentUser.clinic_id, req.params.id, "approve", req.body);
        if (!run) return res.status(404).json({ error: "Workflow run не найден" });
        await writeAudit(req, "approve", "workflow_run", req.params.id, { reason, humanApproval: true });
        return res.json({ run });
      } catch (error) { if (!workflowRouteError(res, error)) throw error; return; }
    }
    if (!["pause", "resume", "cancel", "rerun"].includes(req.params.action)) return res.status(404).json({ error: "Действие run не найдено" });
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const run = await workflowEngine.controlRun(req.currentUser.clinic_id, req.params.id, req.params.action, req.body);
      if (!run) return res.status(404).json({ error: "Workflow run не найден" });
      await writeAudit(req, req.params.action, "workflow_run", req.params.id, { nodeId: req.body.nodeId || null, reason });
      res.json({ run });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.get(
  "/api/workflow-secrets",
  ...requirePermission("workflow.manage"),
  async (req, res) => res.json({ items: await workflowEngine.listSecrets(req.currentUser.clinic_id) }),
);

app.post(
  "/api/workflow-secrets",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const secret = await workflowEngine.createSecret(req.currentUser.clinic_id, req.body, { membershipId: req.currentUser.id });
      await writeAudit(req, "create", "workflow_secret", secret.id, { name: secret.name, reason });
      res.status(201).json({ secret });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.post(
  "/api/workflow-secrets/:id/deactivate",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    if (req.body.confirm !== true) return res.status(400).json({ error: "Требуется подтверждение" });
    try {
      if (!await workflowEngine.deactivateSecret(req.currentUser.clinic_id, req.params.id)) return res.status(404).json({ error: "Secret не найден" });
      await writeAudit(req, "deactivate", "workflow_secret", req.params.id, { reason });
      res.json({ ok: true });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.post(
  "/api/workflows/:id/webhook-endpoint",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const endpoint = await workflowEngine.ensureWebhookEndpoint(req.currentUser.clinic_id, req.params.id);
      if (!endpoint) return res.status(404).json({ error: "Published workflow не найден" });
      await writeAudit(req, "create", "workflow_webhook_endpoint", endpoint.id, { workflowId: req.params.id, reason });
      res.status(201).json({ endpoint });
    } catch (error) { if (!workflowRouteError(res, error)) throw error; }
  },
);

app.post("/api/workflow-hooks/:id", async (req, res) => {
  try {
    const rawBody = req.rawBody || JSON.stringify(req.body ?? {});
    const run = await workflowEngine.receiveWebhook(req.params.id, rawBody, req.headers);
    res.status(202).json({ accepted: true, runId: run.id });
  } catch (error) { if (!workflowRouteError(res, error)) throw error; }
});

app.post(
  "/api/workflows/:id/lifecycle/:action",
  ...requirePermission("workflow.manage"),
  async (req, res) => {
    if (!["deactivate", "restore"].includes(req.params.action)) {
      return res.status(404).json({ error: "Действие workflow не найдено" });
    }
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    if (req.body.confirm !== true) {
      return res.status(400).json({ error: "Требуется явное подтверждение" });
    }
    try {
      const workflow = await workflowDefinitionService.setActive(
        req.currentUser.clinic_id,
        req.params.id,
        req.params.action === "restore",
        metadataAuditContext(req, reason),
      );
      if (!workflow) return res.status(404).json({ error: "Workflow не найден" });
      res.json({ workflow });
    } catch (error) {
      if (!workflowRouteError(res, error)) throw error;
    }
  },
);

app.get(
  "/api/metadata/views",
  requireSession,
  async (req, res) => {
    try {
      let items = await viewDefinitionRegistry.list(
        req.currentUser.clinic_id,
        {
          objectId: req.query.objectId || undefined,
          status: req.query.status || "active",
          limit: req.query.limit === undefined ? 200 : Number(req.query.limit),
          membershipId: req.currentUser.id,
          includeAll: false,
        },
      );
      if (req.query.objectId) {
        if (!await requireViewObjectAccess(req, res, req.query.objectId)) return;
      } else {
        const accessByObject = new Map();
        for (const objectId of new Set(items.map((view) => view.objectId))) {
          accessByObject.set(objectId, (await viewObjectAccess(req, objectId)).allowed);
        }
        items = items.filter((view) => accessByObject.get(view.objectId));
      }
      res.json({ items });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.post(
  "/api/metadata/views",
  requireSession,
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    if (req.body.visibility === "shared" && !canManageViews(req)) {
      return res.status(403).json({ error: "Общие представления создаёт только администратор", permission: "views.manage" });
    }
    try {
      if (!await requireViewObjectAccess(req, res, req.body.objectId)) return;
      const view = await viewDefinitionRegistry.create(
        req.currentUser.clinic_id,
        {
          ...req.body,
          ownerMembershipId: canManageViews(req) && req.body.ownerMembershipId
            ? Number(req.body.ownerMembershipId) : req.currentUser.id,
          visibility: req.body.visibility || "personal",
        },
        metadataAuditContext(req, reason),
      );
      res.status(201).json({ view });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.put(
  "/api/metadata/views/:id",
  requireSession,
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      if (!await requireEditableView(req, res)) return;
      const view = await viewDefinitionRegistry.update(
        req.currentUser.clinic_id,
        req.params.id,
        req.body,
        metadataAuditContext(req, reason),
      );
      if (!view) return res.status(404).json({ error: "Представление не найдено" });
      res.json({ view });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.put(
  "/api/metadata/views/:id/status",
  requireSession,
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    if (req.body.confirm !== true) {
      return res.status(400).json({ error: "Требуется явное подтверждение" });
    }
    try {
      if (!await requireEditableView(req, res)) return;
      const view = await viewDefinitionRegistry.setStatus(
        req.currentUser.clinic_id,
        req.params.id,
        req.body.status,
        metadataAuditContext(req, reason),
      );
      if (!view) return res.status(404).json({ error: "Представление не найдено" });
      res.json({ view });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.post(
  "/api/metadata/views/migrate-legacy",
  ...requirePermission("views.manage"),
  async (req, res) => {
    const result = await migrateLegacyViewPreferences(db, req.currentUser.clinic_id);
    res.json(result);
  },
);

async function currentClinicRoleId(req) {
  const row = await db.get(
    `SELECT mra.role_id AS roleId FROM membership_role_assignments mra
     JOIN clinic_roles cr ON cr.id = mra.role_id
     WHERE mra.membership_id = ? AND cr.clinic_id = ? AND cr.status = 'active'`,
    [req.currentUser.id, req.currentUser.clinic_id],
  );
  return row?.roleId || null;
}

app.get(
  "/api/metadata/layouts/effective/:objectCode",
  requireClinicUser,
  async (req, res) => {
    const objectCode = String(req.params.objectCode || "").trim().toLowerCase();
    const permission = VIEW_OBJECT_PERMISSIONS[objectCode];
    if (permission) {
      if (!req.currentUser.permissions.includes(permission)) {
        return res.status(403).json({ error: "Недостаточно прав для этого действия", permission });
      }
    } else {
      const customSchema = await customObjectService.schema(
        req.currentUser.clinic_id,
        objectCode,
        customObjectActor(req),
      );
      if (
        customSchema?.forbidden ||
        (!customSchema && !req.currentUser.permissions.includes("layouts.manage"))
      ) {
        return res.status(403).json({ error: "Недостаточно прав для просмотра макета" });
      }
    }
    const branchId = req.query.branchId ? Number(req.query.branchId) : null;
    const layout = await layoutDefinitionRegistry.effective(
      req.currentUser.clinic_id,
      objectCode,
      { roleId: await currentClinicRoleId(req), branchId },
    );
    if (!layout) return res.status(404).json({ error: "Опубликованный макет не найден" });
    res.json({ layout });
  },
);

app.get(
  "/api/metadata/layout-targets",
  ...requirePermission("layouts.manage"),
  async (req, res) => {
    const [roles, branches] = await Promise.all([
      db.all(
        "SELECT id, name, code FROM clinic_roles WHERE clinic_id = ? AND status = 'active' ORDER BY name, id LIMIT 200",
        [req.currentUser.clinic_id],
      ),
      db.all(
        `SELECT b.id, b.name FROM clinic_branches b
         JOIN clinics c ON c.subdomain = b.subdomain
         WHERE c.id = ? AND b.status = 'active' ORDER BY b.name, b.id LIMIT 200`,
        [req.currentUser.clinic_id],
      ),
    ]);
    res.json({ roles, branches });
  },
);

app.get(
  "/api/metadata/layouts",
  ...requirePermission("layouts.manage"),
  async (req, res) => {
    try {
      const items = await layoutDefinitionRegistry.list(req.currentUser.clinic_id, {
        objectId: req.query.objectId || undefined,
        status: req.query.status || undefined,
      });
      res.json({ items });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.post(
  "/api/metadata/layouts",
  ...requirePermission("layouts.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const layout = await layoutDefinitionRegistry.create(
        req.currentUser.clinic_id,
        { ...req.body, ownerMembershipId: req.currentUser.id },
        metadataAuditContext(req, reason),
      );
      res.status(201).json({ layout });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.get(
  "/api/metadata/layouts/:id",
  ...requirePermission("layouts.manage"),
  async (req, res) => {
    try {
      const layout = await layoutDefinitionRegistry.get(req.currentUser.clinic_id, req.params.id);
      if (!layout) return res.status(404).json({ error: "Макет не найден" });
      res.json({ layout });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.put(
  "/api/metadata/layouts/:id",
  ...requirePermission("layouts.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    try {
      const layout = await layoutDefinitionRegistry.update(
        req.currentUser.clinic_id,
        req.params.id,
        req.body,
        metadataAuditContext(req, reason),
      );
      if (!layout) return res.status(404).json({ error: "Макет не найден" });
      res.json({ layout });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.put(
  "/api/metadata/layouts/:id/status",
  ...requirePermission("layouts.manage"),
  async (req, res) => {
    const reason = requireViewMutationReason(req, res);
    if (!reason) return;
    if (req.body.confirm !== true) return res.status(400).json({ error: "Требуется явное подтверждение" });
    try {
      const layout = await layoutDefinitionRegistry.setStatus(
        req.currentUser.clinic_id,
        req.params.id,
        req.body.status,
        metadataAuditContext(req, reason),
      );
      if (!layout) return res.status(404).json({ error: "Макет не найден" });
      res.json({ layout });
    } catch (error) {
      if (error instanceof TypeError) return res.status(400).json({ error: error.message });
      throw error;
    }
  },
);

app.get(
  "/api/admin/clinics/:subdomain/feature-flags",
  requireSuperAdmin,
  async (req, res) => {
    const clinic = await findFeatureFlagClinic(req.params.subdomain);
    if (!clinic) return res.status(404).json({ error: "Клиника не найдена" });
    const state = await loadMetadataFeatureFlags(db, clinic.id, {
      globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
    });
    res.json({ version: 1, clinic, ...state });
  },
);

app.put(
  "/api/admin/clinics/:subdomain/feature-flags/:code",
  requireSuperAdmin,
  async (req, res) => {
    if (typeof req.body.enabled !== "boolean") {
      return res.status(400).json({ error: "enabled должен быть boolean" });
    }
    if (req.body.confirm !== true) {
      return res.status(400).json({ error: "Требуется явное подтверждение" });
    }
    const reason = String(req.body.reason || "").trim().slice(0, 500);
    if (reason.length < 10) {
      return res.status(400).json({ error: "Укажите причину длиной не менее 10 символов" });
    }

    const clinic = await findFeatureFlagClinic(req.params.subdomain);
    if (!clinic) return res.status(404).json({ error: "Клиника не найдена" });
    const current = await loadMetadataFeatureFlags(db, clinic.id);
    const transitionError = validateMetadataFeatureFlagTransition(
      current,
      String(req.params.code),
      req.body.enabled,
    );
    if (transitionError) {
      return res.status(transitionError.status).json({ error: transitionError.error });
    }

    const previous = current.items.find((item) => item.code === req.params.code);
    if (previous.storedEnabled === req.body.enabled) {
      const state = await loadMetadataFeatureFlags(db, clinic.id, {
        globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
      });
      return res.json({ changed: false, clinic, ...state });
    }

    await withTransaction(db, async (tx) => {
      await tx.run(
        `INSERT INTO clinic_feature_flags
         (clinic_id, flag_code, enabled, reason, updated_by_account_id, updated_at)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(clinic_id, flag_code) DO UPDATE SET
           enabled = excluded.enabled,
           reason = excluded.reason,
           updated_by_account_id = excluded.updated_by_account_id,
           updated_at = CURRENT_TIMESTAMP`,
        [
          clinic.id,
          req.params.code,
          Number(req.body.enabled),
          reason,
          req.currentUser.account_id,
        ],
      );
      await tx.run(
        `INSERT INTO audit_log
         (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          clinic.id,
          req.currentUser.account_id,
          req.currentUser.id,
          req.body.enabled ? "enable" : "disable",
          "feature_flag",
          req.params.code,
          JSON.stringify({
            previousEnabled: previous.storedEnabled,
            enabled: req.body.enabled,
            reason,
            globalKillSwitchActive: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
          }),
        ],
      );
    });

    const state = await loadMetadataFeatureFlags(db, clinic.id, {
      globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
    });
    res.json({ changed: true, clinic, ...state });
  },
);

function normalizePermissionList(value) {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .map(String)
        .filter((permission) => ALL_PERMISSIONS.includes(permission)),
    ),
  ];
}

async function getClinicRole(req, roleId) {
  return db.get("SELECT * FROM clinic_roles WHERE id = ? AND clinic_id = ?", [
    Number(roleId),
    req.currentUser.clinic_id,
  ]);
}

function timeZoneParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  );
}

function zonedDateTimeToUtc(parts, timeZone) {
  const target = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour || 0,
    parts.minute || 0,
    parts.second || 0,
  );
  let result = target;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = timeZoneParts(new Date(result), timeZone);
    const actualAsUtc = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
    );
    result -= actualAsUtc - target;
  }
  return new Date(result);
}

function addLocalCalendarDays(parts, offset) {
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function clinicDayRange(timeZone, now = new Date()) {
  const local = timeZoneParts(now, timeZone);
  const start = zonedDateTimeToUtc(
    { year: local.year, month: local.month, day: local.day },
    timeZone,
  );
  const next = addLocalCalendarDays(local, 1);
  const end = zonedDateTimeToUtc(
    { year: next.year, month: next.month, day: next.day },
    timeZone,
  );
  return { start, end };
}

function clinicDashboardPeriod(timeZone, preset, now = new Date()) {
  const days = { today: 1, week: 7, month: 30 }[preset] || 7;
  const local = timeZoneParts(now, timeZone);
  const localDate = (offset) => {
    const parts = addLocalCalendarDays(local, offset);
    return zonedDateTimeToUtc(
      { year: parts.year, month: parts.month, day: parts.day },
      timeZone,
    );
  };
  const start = localDate(-(days - 1));
  const end = localDate(1);
  const previousStart = localDate(-(days * 2 - 1));
  const previousEnd = start;
  return {
    preset: ["today", "week", "month"].includes(preset) ? preset : "week",
    start,
    end,
    previousStart,
    previousEnd,
  };
}

async function calculateTodayDoctorCapacity(clinicId, subdomain, now = new Date()) {
  const clinic = await db.get("SELECT timezone FROM clinics WHERE id = ?", [
    clinicId,
  ]);
  const timeZone = clinic?.timezone || "Europe/Moscow";
  const { start, end } = clinicDayRange(timeZone, now);
  const reason = await db.get(
    `SELECT default_duration_minutes FROM appointment_reasons
     WHERE clinic_id = ? AND status = 'active'
     ORDER BY CASE code WHEN 'primary' THEN 0 ELSE 1 END, sort_order, id LIMIT 1`,
    [clinicId],
  );
  const slotDurationMinutes = Math.max(
    5,
    Number(reason?.default_duration_minutes || 30),
  );
  const [workIntervals, blockingIntervals, appointments] = await Promise.all([
    db.all(
      `SELECT branch_id, doctor_membership_id, starts_at, ends_at
       FROM doctor_schedule_intervals
       WHERE clinic_id = ? AND interval_type IN ('work', 'on_call')
         AND datetime(starts_at) < datetime(?) AND datetime(ends_at) > datetime(?)`,
      [clinicId, end.toISOString(), start.toISOString()],
    ),
    db.all(
      `SELECT doctor_membership_id, starts_at, ends_at
       FROM doctor_schedule_intervals
       WHERE clinic_id = ? AND interval_type NOT IN ('work', 'on_call')
         AND datetime(starts_at) < datetime(?) AND datetime(ends_at) > datetime(?)`,
      [clinicId, end.toISOString(), start.toISOString()],
    ),
    db.all(
      `SELECT clinic_id AS branch_id, doctor_membership_id, appointment_at, duration_minutes
       FROM clinic_appointments
       WHERE subdomain = ? AND doctor_membership_id IS NOT NULL
         AND status NOT IN ('cancelled', 'no_show')
         AND datetime(appointment_at) < datetime(?)
         AND datetime(appointment_at, '+' || COALESCE(duration_minutes, 30) || ' minutes') > datetime(?)`,
      [subdomain, end.toISOString(), start.toISOString()],
    ),
  ]);
  const byBranch = new Map();
  const slotMs = slotDurationMinutes * 60000;
  for (const interval of workIntervals) {
    const intervalStart = Math.max(
      start.getTime(),
      new Date(interval.starts_at).getTime(),
    );
    const intervalEnd = Math.min(
      end.getTime(),
      new Date(interval.ends_at).getTime(),
    );
    const branch = byBranch.get(interval.branch_id) || {
      totalSlots: 0,
      occupiedSlots: 0,
      availableSlots: 0,
    };
    const doctorBlocks = blockingIntervals.filter(
      (item) => item.doctor_membership_id === interval.doctor_membership_id,
    );
    const doctorAppointments = appointments.filter(
      (item) =>
        item.doctor_membership_id === interval.doctor_membership_id &&
        item.branch_id === interval.branch_id,
    );
    for (let slotStart = intervalStart; slotStart + slotMs <= intervalEnd; slotStart += slotMs) {
      const slotEnd = slotStart + slotMs;
      const blockedBySchedule = doctorBlocks.some((item) => {
        const blockStart = new Date(item.starts_at).getTime();
        const blockEnd = new Date(item.ends_at).getTime();
        return blockStart < slotEnd && blockEnd > slotStart;
      });
      if (blockedBySchedule) continue;
      branch.totalSlots += 1;
      const occupied = doctorAppointments.some((item) => {
        const appointmentStart = new Date(item.appointment_at).getTime();
        const appointmentEnd =
          appointmentStart + Number(item.duration_minutes || 30) * 60000;
        return appointmentStart < slotEnd && appointmentEnd > slotStart;
      });
      if (occupied) branch.occupiedSlots += 1;
      else if (slotStart >= now.getTime()) branch.availableSlots += 1;
    }
    byBranch.set(interval.branch_id, branch);
  }
  return {
    timeZone,
    slotDurationMinutes,
    emptySlotsToday: [...byBranch.values()].reduce(
      (sum, branch) => sum + branch.availableSlots,
      0,
    ),
    byBranch,
  };
}

app.get(
  "/api/doctor/workday",
  ...requirePermission("appointments.view"),
  async (req, res) => {
    if (req.currentUser.role !== "doctor")
      return res.status(403).json({ error: "Рабочий день доступен врачу" });
    const clinic = await db.get("SELECT timezone FROM clinics WHERE id = ?", [
      req.currentUser.clinic_id,
    ]);
    const timeZone = clinic?.timezone || "Europe/Moscow";
    const now = new Date();
    const { start, end } = clinicDayRange(timeZone, now);
    const appointments = await db.all(
      `SELECT a.id, a.appointment_at AS appointmentAt,
         COALESCE(a.duration_minutes, 30) AS durationMinutes, a.status,
         COALESCE(c.full_name, a.client_name) AS clientName,
         COALESCE(p.alias, a.pet_name) AS petName, p.type AS petType,
         COALESCE(p.breed, '') AS petBreed, p.birthday AS petBirthday,
         (SELECT mr.weight FROM medical_records mr WHERE mr.pet_id = p.id AND mr.weight IS NOT NULL ORDER BY mr.id DESC LIMIT 1) AS petWeight,
         a.canonical_client_id AS clientId, a.pet_id AS petId,
         a.reason, b.name AS branchName, COALESCE(r.name, a.room, '') AS resourceName
       FROM clinic_appointments a
       JOIN clinic_branches b ON b.id = a.clinic_id
       LEFT JOIN clients c ON c.id = a.canonical_client_id
       LEFT JOIN pets p ON p.id = a.pet_id
       LEFT JOIN clinic_resources r ON r.id = a.resource_id
       WHERE a.subdomain = ? AND a.doctor_membership_id = ?
         AND datetime(a.appointment_at) >= datetime(?)
         AND datetime(a.appointment_at) < datetime(?)
       ORDER BY datetime(a.appointment_at), a.id`,
      [
        req.currentUser.subdomain,
        req.currentUser.membership_id,
        start.toISOString(),
        end.toISOString(),
      ],
    );
    const unfinishedRecords = await db.all(
      `SELECT mr.id, mr.admission_id AS appointmentId, mr.updated_at AS updatedAt,
         COALESCE(c.full_name, '') AS clientName, p.alias AS petName,
         mr.complaint, mr.diagnosis
       FROM medical_records mr
       JOIN pets p ON p.id = mr.pet_id
       LEFT JOIN clients c ON c.id = mr.client_id
       LEFT JOIN clinic_appointments a ON a.id = mr.admission_id
       WHERE mr.clinic_id = ? AND mr.status = 'draft'
         AND (mr.author_account_id = ? OR a.doctor_membership_id = ?)
       ORDER BY datetime(mr.updated_at) DESC LIMIT 12`,
      [
        req.currentUser.clinic_id,
        req.currentUser.account_id,
        req.currentUser.membership_id,
      ],
    );
    const assignedTasks = req.currentUser.permissions.includes("tasks.view")
      ? await db.all(
          `SELECT t.*, assignee.name AS assignee_name, creator.name AS creator_name,
             c.full_name AS client_name, p.alias AS pet_name, ap.appointment_at,
             mr.diagnosis AS medical_record_diagnosis
           FROM clinic_tasks t
           LEFT JOIN memberships am ON am.id = t.assignee_membership_id
           LEFT JOIN accounts assignee ON assignee.id = am.account_id
           LEFT JOIN accounts creator ON creator.id = t.created_by_account_id
           LEFT JOIN clients c ON c.id = t.client_id
           LEFT JOIN pets p ON p.id = t.pet_id
           LEFT JOIN clinic_appointments ap ON ap.id = t.appointment_id
           LEFT JOIN medical_records mr ON mr.id = t.medical_record_id
           WHERE t.clinic_id = ? AND t.assignee_membership_id = ?
             AND t.status IN ('new', 'in_progress')
           ORDER BY CASE WHEN datetime(t.due_at) < datetime(?) THEN 0 ELSE 1 END,
             CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
             datetime(t.due_at), t.id DESC
           LIMIT 8`,
          [req.currentUser.clinic_id, req.currentUser.membership_id, now.toISOString()],
        )
      : [];
    const activeStatuses = new Set(["planned", "confirmed", "arrived"]);
    const currentAppointment =
      appointments.find((item) => item.status === "in_progress") || null;
    const nextAppointment =
      appointments.find(
        (item) =>
          activeStatuses.has(item.status) &&
          new Date(item.appointmentAt).getTime() >= now.getTime(),
      ) ||
      appointments.find((item) => activeStatuses.has(item.status)) ||
      null;
    const lateCount = appointments.filter(
      (item) =>
        ["planned", "confirmed"].includes(item.status) &&
        new Date(item.appointmentAt).getTime() < now.getTime(),
    ).length;
    res.json({
      generatedAt: now.toISOString(),
      timeZone,
      summary: {
        total: appointments.length,
        waiting: appointments.filter((item) => item.status === "arrived").length,
        inProgress: appointments.filter(
          (item) => item.status === "in_progress",
        ).length,
        completed: appointments.filter((item) => item.status === "completed")
          .length,
        late: lateCount,
        unfinishedRecords: unfinishedRecords.length,
        activeTasks: assignedTasks.length,
        overdueTasks: assignedTasks.filter(
          (item) => new Date(item.due_at).getTime() < now.getTime(),
        ).length,
      },
      currentAppointment,
      nextAppointment: nextAppointment || null,
      appointments,
      unfinishedRecords,
      tasks: assignedTasks.map((item) =>
        taskDto(item, req.currentUser.permissions),
      ),
    });
  },
);

app.get(
  "/api/clinic/access",
  requirePermission("staff.manage"),
  async (req, res) => {
    const [roles, rolePermissionRows, members] = await Promise.all([
      db.all(
        `SELECT cr.id, cr.name, cr.code, cr.description, cr.is_system AS isSystem, cr.status,
          d.can_view, d.can_create, d.can_update, d.can_deactivate, d.can_restore, d.can_destroy
       FROM clinic_roles cr
       LEFT JOIN role_object_defaults d ON d.clinic_id = cr.clinic_id AND d.role_id = cr.id
       WHERE cr.clinic_id = ? AND cr.status = 'active' ORDER BY cr.is_system DESC, cr.name`,
        [req.currentUser.clinic_id],
      ),
      db.all(
        `SELECT rp.role_id AS roleId, rp.permission FROM role_permissions rp
       JOIN clinic_roles cr ON cr.id = rp.role_id WHERE cr.clinic_id = ?`,
        [req.currentUser.clinic_id],
      ),
      db.all(
        `SELECT m.id, a.name, a.email, m.role AS legacyRole, m.is_banned AS isBanned,
         cr.id AS roleId, cr.name AS roleName
       FROM memberships m JOIN accounts a ON a.id = m.account_id
       LEFT JOIN membership_role_assignments mra ON mra.membership_id = m.id
       LEFT JOIN clinic_roles cr ON cr.id = mra.role_id
       WHERE m.clinic_id = ? AND m.role IN ('clinic_owner', 'doctor') ORDER BY a.name`,
        [req.currentUser.clinic_id],
      ),
    ]);
    const permissionMap = new Map();
    for (const row of rolePermissionRows) {
      const values = permissionMap.get(row.roleId) || [];
      values.push(row.permission);
      permissionMap.set(row.roleId, values);
    }
    res.json({
      permissionGroups: PERMISSION_GROUPS.map((group) => ({
        ...group,
        permissions: group.permissions.map(([id, label]) => ({ id, label })),
      })),
      roles: roles.map((role) => {
        const {
          can_view,
          can_create,
          can_update,
          can_deactivate,
          can_restore,
          can_destroy,
          ...publicRole
        } = role;
        return {
          ...publicRole,
          permissions: permissionMap.get(role.id) || [],
          editable: role.code !== "owner",
          objectDefaults: roleObjectDefaultsFromRow(
            { can_view, can_create, can_update, can_deactivate, can_restore, can_destroy },
            { owner: role.code === "owner" },
          ),
        };
      }),
      members,
    });
  },
);

app.get(
  "/api/clinic/audit",
  requirePermission("audit.view"),
  async (req, res) => {
    const items = await db.all(
      `SELECT id, account_id AS accountId, membership_id AS membershipId, action, entity_type AS entityType,
       entity_id AS entityId, payload, created_at AS createdAt
     FROM audit_log WHERE clinic_id = ? ORDER BY id DESC LIMIT 200`,
      [req.currentUser.clinic_id],
    );
    res.json({
      items: items.map((item) => ({
        ...item,
        payload: JSON.parse(item.payload || "{}"),
      })),
    });
  },
);

app.post(
  "/api/clinic/roles",
  requirePermission("staff.manage"),
  async (req, res) => {
    const name = String(req.body.name || "")
      .trim()
      .slice(0, 80);
    const description = String(req.body.description || "")
      .trim()
      .slice(0, 500);
    const permissions = normalizePermissionList(req.body.permissions);
    const objectDefaults = normalizeRoleObjectDefaults(req.body.objectDefaults);
    if (!name) return res.status(400).json({ error: "Укажите название роли" });
    const code = `custom_${crypto.randomBytes(8).toString("hex")}`;
    const roleId = await withTransaction(db, async () => {
      const result = await db.run(
        `INSERT INTO clinic_roles (clinic_id, name, code, description, created_by_account_id) VALUES (?, ?, ?, ?, ?)`,
        [
          req.currentUser.clinic_id,
          name,
          code,
          description,
          req.currentUser.account_id,
        ],
      );
      for (const permission of permissions)
        await db.run(
          "INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)",
          [result.lastID, permission],
        );
      await saveRoleObjectDefaults(db, {
        clinicId: req.currentUser.clinic_id,
        roleId: result.lastID,
        defaults: objectDefaults,
        accountId: req.currentUser.account_id,
      });
      return result.lastID;
    });
    await writeAudit(req, "create", "clinic_role", roleId, {
      name,
      permissions,
      objectDefaults,
    });
    res.status(201).json({ id: roleId });
  },
);

app.put(
  "/api/clinic/roles/:id",
  requirePermission("staff.manage"),
  async (req, res) => {
    const role = await getClinicRole(req, req.params.id);
    if (!role || role.status !== "active")
      return res.status(404).json({ error: "Роль не найдена" });
    if (role.code === "owner")
      return res
        .status(403)
        .json({ error: "Полномочия владельца нельзя ограничить" });
    const name = role.is_system
      ? role.name
      : String(req.body.name || "")
          .trim()
          .slice(0, 80);
    const description = String(req.body.description ?? role.description ?? "")
      .trim()
      .slice(0, 500);
    const permissions = normalizePermissionList(req.body.permissions);
    const previousDefaultsRow = await db.get(
      "SELECT * FROM role_object_defaults WHERE clinic_id = ? AND role_id = ?",
      [req.currentUser.clinic_id, role.id],
    );
    const beforeObjectDefaults = roleObjectDefaultsFromRow(previousDefaultsRow);
    const objectDefaults = Object.hasOwn(req.body, "objectDefaults")
      ? normalizeRoleObjectDefaults(req.body.objectDefaults)
      : beforeObjectDefaults;
    if (!name) return res.status(400).json({ error: "Укажите название роли" });
    const beforePermissions = (
      await db.all(
        "SELECT permission FROM role_permissions WHERE role_id = ?",
        [role.id],
      )
    ).map((row) => row.permission);
    await withTransaction(db, async () => {
      await db.run(
        "UPDATE clinic_roles SET name = ?, description = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [name, description, role.id],
      );
      await db.run("DELETE FROM role_permissions WHERE role_id = ?", [role.id]);
      for (const permission of permissions)
        await db.run(
          "INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)",
          [role.id, permission],
        );
      await saveRoleObjectDefaults(db, {
        clinicId: req.currentUser.clinic_id,
        roleId: role.id,
        defaults: objectDefaults,
        accountId: req.currentUser.account_id,
      });
    });
    await writeAudit(req, "update", "clinic_role", role.id, {
      name,
      beforePermissions,
      permissions,
      beforeObjectDefaults,
      objectDefaults,
    });
    res.json({ success: true });
  },
);

app.delete(
  "/api/clinic/roles/:id",
  requirePermission("staff.manage"),
  async (req, res) => {
    const role = await getClinicRole(req, req.params.id);
    if (!role || role.status !== "active")
      return res.status(404).json({ error: "Роль не найдена" });
    if (role.is_system)
      return res
        .status(403)
        .json({ error: "Системную роль нельзя архивировать" });
    const assigned = await db.get(
      "SELECT COUNT(*) AS count FROM membership_role_assignments WHERE role_id = ?",
      [role.id],
    );
    if (assigned.count > 0)
      return res.status(409).json({
        error: "Сначала назначьте сотрудникам другую роль",
        assigned: assigned.count,
      });
    await db.run(
      "UPDATE clinic_roles SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [role.id],
    );
    await writeAudit(req, "archive", "clinic_role", role.id, {
      name: role.name,
    });
    res.json({ success: true });
  },
);

app.put(
  "/api/clinic/members/:id/role",
  requirePermission("staff.manage"),
  async (req, res) => {
    const member = await db.get(
      `SELECT m.*, a.name FROM memberships m JOIN accounts a ON a.id = m.account_id
     WHERE m.id = ? AND m.clinic_id = ? AND m.role IN ('clinic_owner', 'doctor')`,
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!member) return res.status(404).json({ error: "Сотрудник не найден" });
    if (member.role === "clinic_owner")
      return res.status(403).json({ error: "Роль владельца нельзя изменить" });
    const role = await getClinicRole(req, req.body.roleId);
    if (!role || role.status !== "active" || role.code === "owner")
      return res.status(400).json({ error: "Выбранная роль недоступна" });
    const previous = await db.get(
      "SELECT role_id AS roleId FROM membership_role_assignments WHERE membership_id = ?",
      [member.id],
    );
    await db.run(
      `INSERT INTO membership_role_assignments (membership_id, role_id, assigned_by_account_id, assigned_at)
     VALUES (?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(membership_id) DO UPDATE SET role_id = excluded.role_id, assigned_by_account_id = excluded.assigned_by_account_id, assigned_at = CURRENT_TIMESTAMP`,
      [member.id, role.id, req.currentUser.account_id],
    );
    await writeAudit(req, "assign_role", "membership", member.id, {
      memberName: member.name,
      fromRoleId: previous?.roleId || null,
      toRoleId: role.id,
    });
    res.json({ success: true });
  },
);

function parseJsonList(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function appointmentReasonDto(item) {
  return {
    id: item.id,
    name: item.name,
    code: item.code,
    defaultDurationMinutes: Number(item.default_duration_minutes || 30),
    color: item.color,
    description: item.description || "",
    status: item.status,
    sortOrder: Number(item.sort_order || 0),
    allowedSpecializations: parseJsonList(item.allowed_specializations),
    allowedDoctorIds: parseJsonList(item.allowed_doctor_ids).map(Number),
    requiredResources: parseJsonList(item.required_resources),
    patientPreparation: item.patient_preparation || "",
    internalInstructions: item.internal_instructions || "",
    onlineBookingEnabled: item.online_booking_enabled === 1,
  };
}

async function validateAppointmentReasonInput(req, input, existing = null) {
  const name = String(input.name ?? existing?.name ?? "")
    .trim()
    .slice(0, 120);
  const code = String(input.code ?? existing?.code ?? "")
    .trim()
    .toLowerCase()
    .slice(0, 80);
  const defaultDurationMinutes = Number(
    input.defaultDurationMinutes ?? existing?.default_duration_minutes ?? 30,
  );
  const color = String(input.color ?? existing?.color ?? "#0f766e")
    .trim()
    .toLowerCase();
  const description = String(input.description ?? existing?.description ?? "")
    .trim()
    .slice(0, 1000);
  const sortOrder = Number(input.sortOrder ?? existing?.sort_order ?? 0);
  const allowedSpecializations = Array.isArray(input.allowedSpecializations)
    ? input.allowedSpecializations
        .map((value) => String(value).trim().slice(0, 80))
        .filter(Boolean)
    : parseJsonList(existing?.allowed_specializations);
  const allowedDoctorIds = Array.isArray(input.allowedDoctorIds)
    ? [...new Set(input.allowedDoctorIds.map(Number).filter(Number.isInteger))]
    : parseJsonList(existing?.allowed_doctor_ids).map(Number);
  const requiredResources = Array.isArray(input.requiredResources)
    ? input.requiredResources
        .map((value) => String(value).trim().slice(0, 120))
        .filter(Boolean)
    : parseJsonList(existing?.required_resources);
  const patientPreparation = String(
    input.patientPreparation ?? existing?.patient_preparation ?? "",
  )
    .trim()
    .slice(0, 2000);
  const internalInstructions = String(
    input.internalInstructions ?? existing?.internal_instructions ?? "",
  )
    .trim()
    .slice(0, 4000);
  const onlineBookingEnabled = input.onlineBookingEnabled === true;
  if (!name || !/^[a-z0-9][a-z0-9_-]*$/.test(code))
    return { error: "Укажите название и внутренний код латиницей" };
  if (
    !Number.isInteger(defaultDurationMinutes) ||
    defaultDurationMinutes < 5 ||
    defaultDurationMinutes > 480
  )
    return { error: "Стандартная длительность должна быть от 5 до 480 минут" };
  if (!/^#[0-9a-f]{6}$/.test(color))
    return { error: "Цвет должен быть указан в формате #RRGGBB" };
  if (!Number.isInteger(sortOrder) || sortOrder < -10000 || sortOrder > 10000)
    return { error: "Некорректный порядок сортировки" };
  if (allowedDoctorIds.length) {
    const placeholders = allowedDoctorIds.map(() => "?").join(",");
    const row = await db.get(
      `SELECT COUNT(*) AS count FROM memberships m
       WHERE m.clinic_id = ? AND m.is_banned = 0 AND m.id IN (${placeholders})
         AND EXISTS (
           SELECT 1 FROM membership_role_assignments mra
           JOIN clinic_roles cr ON cr.id = mra.role_id
           WHERE mra.membership_id = m.id AND cr.clinic_id = m.clinic_id
             AND cr.code IN ('owner', 'doctor') AND cr.status = 'active'
         )`,
      [req.currentUser.clinic_id, ...allowedDoctorIds],
    );
    if (row.count !== allowedDoctorIds.length)
      return { error: "Один или несколько выбранных врачей недоступны" };
  }
  return {
    value: {
      name,
      code,
      defaultDurationMinutes,
      color,
      description,
      sortOrder,
      allowedSpecializations,
      allowedDoctorIds,
      requiredResources,
      patientPreparation,
      internalInstructions,
      onlineBookingEnabled,
    },
  };
}

app.get(
  "/api/appointment-reasons",
  requirePermission("appointments.view"),
  async (req, res) => {
    const includeArchived =
      req.query.includeArchived === "true" &&
      req.currentUser.permissions.includes("appointment_reasons.manage");
    const items = await db.all(
      `SELECT * FROM appointment_reasons WHERE clinic_id = ? ${includeArchived ? "" : "AND status = 'active'"}
     ORDER BY sort_order, name`,
      [req.currentUser.clinic_id],
    );
    res.json({ items: items.map(appointmentReasonDto) });
  },
);

app.post(
  "/api/appointment-reasons",
  requirePermission("appointment_reasons.manage"),
  async (req, res) => {
    const parsed = await validateAppointmentReasonInput(req, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const value = parsed.value;
    try {
      const result = await db.run(
        `INSERT INTO appointment_reasons
       (clinic_id, name, code, default_duration_minutes, color, description, sort_order, allowed_specializations,
        allowed_doctor_ids, required_resources, patient_preparation, internal_instructions, online_booking_enabled, created_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.currentUser.clinic_id,
          value.name,
          value.code,
          value.defaultDurationMinutes,
          value.color,
          value.description,
          value.sortOrder,
          JSON.stringify(value.allowedSpecializations),
          JSON.stringify(value.allowedDoctorIds),
          JSON.stringify(value.requiredResources),
          value.patientPreparation,
          value.internalInstructions,
          value.onlineBookingEnabled ? 1 : 0,
          req.currentUser.account_id,
        ],
      );
      await writeAudit(
        req,
        "create",
        "appointment_reason",
        result.lastID,
        value,
      );
      res.status(201).json({
        item: appointmentReasonDto(
          await db.get("SELECT * FROM appointment_reasons WHERE id = ?", [
            result.lastID,
          ]),
        ),
      });
    } catch (error) {
      if (String(error.message).includes("UNIQUE"))
        return res
          .status(409)
          .json({ error: "Причина с таким внутренним кодом уже существует" });
      throw error;
    }
  },
);

app.put(
  "/api/appointment-reasons/:id",
  requirePermission("appointment_reasons.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM appointment_reasons WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res.status(404).json({ error: "Причина приема не найдена" });
    const parsed = await validateAppointmentReasonInput(
      req,
      req.body,
      existing,
    );
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const value = parsed.value;
    try {
      await db.run(
        `UPDATE appointment_reasons SET name = ?, code = ?, default_duration_minutes = ?, color = ?, description = ?, sort_order = ?,
       allowed_specializations = ?, allowed_doctor_ids = ?, required_resources = ?, patient_preparation = ?, internal_instructions = ?,
       online_booking_enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ?`,
        [
          value.name,
          value.code,
          value.defaultDurationMinutes,
          value.color,
          value.description,
          value.sortOrder,
          JSON.stringify(value.allowedSpecializations),
          JSON.stringify(value.allowedDoctorIds),
          JSON.stringify(value.requiredResources),
          value.patientPreparation,
          value.internalInstructions,
          value.onlineBookingEnabled ? 1 : 0,
          existing.id,
          req.currentUser.clinic_id,
        ],
      );
      await writeAudit(req, "update", "appointment_reason", existing.id, {
        before: appointmentReasonDto(existing),
        after: value,
      });
      res.json({
        item: appointmentReasonDto(
          await db.get("SELECT * FROM appointment_reasons WHERE id = ?", [
            existing.id,
          ]),
        ),
      });
    } catch (error) {
      if (String(error.message).includes("UNIQUE"))
        return res
          .status(409)
          .json({ error: "Причина с таким внутренним кодом уже существует" });
      throw error;
    }
  },
);

app.delete(
  "/api/appointment-reasons/:id",
  requirePermission("appointment_reasons.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM appointment_reasons WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res.status(404).json({ error: "Причина приема не найдена" });
    await db.run(
      "UPDATE appointment_reasons SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [existing.id],
    );
    await writeAudit(req, "archive", "appointment_reason", existing.id, {
      name: existing.name,
      code: existing.code,
    });
    res.json({ success: true });
  },
);

app.post(
  "/api/appointment-reasons/:id/restore",
  requirePermission("appointment_reasons.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM appointment_reasons WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res.status(404).json({ error: "Причина приема не найдена" });
    await db.run(
      "UPDATE appointment_reasons SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [existing.id],
    );
    await writeAudit(req, "restore", "appointment_reason", existing.id, {
      name: existing.name,
      code: existing.code,
    });
    res.json({ success: true });
  },
);

const RESOURCE_TYPES = new Set([
  "room",
  "operating_room",
  "ultrasound",
  "xray",
  "laboratory",
  "equipment",
  "other",
]);
const RESOURCE_STATUSES = new Set(["available", "unavailable", "maintenance"]);
function resourceDto(item) {
  return {
    id: item.id,
    branchId: item.branch_id,
    name: item.name,
    resourceType: item.resource_type,
    description: item.description || "",
    capacity: Number(item.capacity || 1),
    status: item.status,
    operationalStatus: item.operational_status,
    sortOrder: Number(item.sort_order || 0),
  };
}
async function validateResourceInput(req, input, existing = null) {
  const branchId = Number(input.branchId ?? existing?.branch_id);
  const name = String(input.name ?? existing?.name ?? "")
    .trim()
    .slice(0, 120);
  const resourceType = String(
    input.resourceType ?? existing?.resource_type ?? "room",
  );
  const description = String(input.description ?? existing?.description ?? "")
    .trim()
    .slice(0, 1000);
  const capacity = Number(input.capacity ?? existing?.capacity ?? 1);
  const operationalStatus = String(
    input.operationalStatus ?? existing?.operational_status ?? "available",
  );
  const sortOrder = Number(input.sortOrder ?? existing?.sort_order ?? 0);
  if (
    !branchId ||
    !name ||
    !RESOURCE_TYPES.has(resourceType) ||
    !RESOURCE_STATUSES.has(operationalStatus) ||
    !Number.isInteger(capacity) ||
    capacity < 1 ||
    capacity > 100 ||
    !(await validateBranchAccess(req, branchId))
  )
    return {
      error: "Заполните филиал, название, тип, статус и корректную вместимость",
    };
  return {
    value: {
      branchId,
      name,
      resourceType,
      description,
      capacity,
      operationalStatus,
      sortOrder,
    },
  };
}
app.get(
  "/api/resources",
  requirePermission("resources.view"),
  async (req, res) => {
    const includeArchived =
      req.query.includeArchived === "true" &&
      req.currentUser.permissions.includes("resources.manage");
    const branchId = Number(req.query.branchId);
    const params = [req.currentUser.clinic_id];
    let branch = "";
    if (branchId) {
      branch = "AND branch_id = ?";
      params.push(branchId);
    }
    const items = await db.all(
      `SELECT * FROM clinic_resources WHERE clinic_id = ? ${branch} ${includeArchived ? "" : "AND status = 'active'"} ORDER BY sort_order, name`,
      params,
    );
    res.json({ items: items.map(resourceDto) });
  },
);
app.post(
  "/api/resources",
  requirePermission("resources.manage"),
  async (req, res) => {
    const parsed = await validateResourceInput(req, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const value = parsed.value;
    try {
      const result = await db.run(
        `INSERT INTO clinic_resources (clinic_id, branch_id, name, resource_type, description, capacity, operational_status, sort_order, created_by_account_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.currentUser.clinic_id,
          value.branchId,
          value.name,
          value.resourceType,
          value.description,
          value.capacity,
          value.operationalStatus,
          value.sortOrder,
          req.currentUser.account_id,
        ],
      );
      await writeAudit(req, "create", "resource", result.lastID, value);
      res.status(201).json({
        item: resourceDto(
          await db.get("SELECT * FROM clinic_resources WHERE id = ?", [
            result.lastID,
          ]),
        ),
      });
    } catch (error) {
      if (String(error.message).includes("UNIQUE"))
        return res
          .status(409)
          .json({ error: "Ресурс с таким названием уже существует в филиале" });
      throw error;
    }
  },
);
app.put(
  "/api/resources/:id",
  requirePermission("resources.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM clinic_resources WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing) return res.status(404).json({ error: "Ресурс не найден" });
    const parsed = await validateResourceInput(req, req.body, existing);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const value = parsed.value;
    try {
      await db.run(
        `UPDATE clinic_resources SET branch_id=?, name=?, resource_type=?, description=?, capacity=?, operational_status=?, sort_order=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
        [
          value.branchId,
          value.name,
          value.resourceType,
          value.description,
          value.capacity,
          value.operationalStatus,
          value.sortOrder,
          existing.id,
        ],
      );
    } catch (error) {
      if (String(error.message).includes("UNIQUE"))
        return res
          .status(409)
          .json({ error: "Ресурс с таким названием уже существует в филиале" });
      throw error;
    }
    await writeAudit(req, "update", "resource", existing.id, {
      before: resourceDto(existing),
      after: value,
    });
    res.json({
      item: resourceDto(
        await db.get("SELECT * FROM clinic_resources WHERE id = ?", [
          existing.id,
        ]),
      ),
    });
  },
);
app.delete(
  "/api/resources/:id",
  requirePermission("resources.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM clinic_resources WHERE id=? AND clinic_id=?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing) return res.status(404).json({ error: "Ресурс не найден" });
    await db.run(
      "UPDATE clinic_resources SET status='archived', updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [existing.id],
    );
    await writeAudit(req, "archive", "resource", existing.id, {
      name: existing.name,
    });
    res.json({ success: true });
  },
);
app.post(
  "/api/resources/:id/restore",
  requirePermission("resources.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM clinic_resources WHERE id=? AND clinic_id=?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing) return res.status(404).json({ error: "Ресурс не найден" });
    await db.run(
      "UPDATE clinic_resources SET status='active', updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [existing.id],
    );
    await writeAudit(req, "restore", "resource", existing.id, {
      name: existing.name,
    });
    res.json({
      item: resourceDto(
        await db.get("SELECT * FROM clinic_resources WHERE id = ?", [
          existing.id,
        ]),
      ),
    });
  },
);
app.get(
  "/api/resource-schedules",
  requirePermission("resources.view"),
  async (req, res) => {
    const from = appointmentDate(req.query.from);
    const to = appointmentDate(req.query.to);
    const resourceId = Number(req.query.resourceId);
    if (!from || !to || !Number.isInteger(resourceId) || resourceId <= 0 || to <= from)
      return res.status(400).json({ error: "Некорректный ресурс или период" });
    const resource = await db.get(
      "SELECT id FROM clinic_resources WHERE id=? AND clinic_id=?",
      [resourceId, req.currentUser.clinic_id],
    );
    if (!resource)
      return res.status(400).json({ error: "Некорректный ресурс или период" });
    const items = await db.all(
      "SELECT id, resource_id AS resourceId, starts_at AS startsAt, ends_at AS endsAt, interval_type AS intervalType, note FROM resource_schedule_intervals WHERE clinic_id=? AND resource_id=? AND datetime(starts_at)<datetime(?) AND datetime(ends_at)>datetime(?) ORDER BY starts_at",
      [
        req.currentUser.clinic_id,
        resourceId,
        to.toISOString(),
        from.toISOString(),
      ],
    );
    res.json({ items });
  },
);
app.post(
  "/api/resource-schedules",
  requirePermission("resources.manage"),
  async (req, res) => {
    const resourceId = Number(req.body.resourceId);
    const startsAt = appointmentDate(req.body.startsAt);
    const endsAt = appointmentDate(req.body.endsAt);
    const intervalType = String(req.body.intervalType);
    const note = String(req.body.note || "")
      .trim()
      .slice(0, 500);
    const resource = await db.get(
      "SELECT id FROM clinic_resources WHERE id=? AND clinic_id=?",
      [resourceId, req.currentUser.clinic_id],
    );
    if (
      !resource ||
      !startsAt ||
      !endsAt ||
      endsAt <= startsAt ||
      !RESOURCE_STATUSES.has(intervalType)
    )
      return res.status(400).json({ error: "Некорректный интервал ресурса" });
    const overlap = await db.get(
      "SELECT id FROM resource_schedule_intervals WHERE resource_id=? AND datetime(starts_at)<datetime(?) AND datetime(ends_at)>datetime(?)",
      [resourceId, endsAt.toISOString(), startsAt.toISOString()],
    );
    if (overlap)
      return res
        .status(409)
        .json({ error: "Интервалы ресурса пересекаются", id: overlap.id });
    const result = await db.run(
      "INSERT INTO resource_schedule_intervals (clinic_id,resource_id,starts_at,ends_at,interval_type,note,created_by_account_id) VALUES (?,?,?,?,?,?,?)",
      [
        req.currentUser.clinic_id,
        resourceId,
        startsAt.toISOString(),
        endsAt.toISOString(),
        intervalType,
        note,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(
      req,
      "create",
      "resource_schedule_interval",
      result.lastID,
      {
        resourceId,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        intervalType,
      },
    );
    res.status(201).json({ id: result.lastID });
  },
);
app.delete(
  "/api/resource-schedules/:id",
  requirePermission("resources.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM resource_schedule_intervals WHERE id=? AND clinic_id=?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res.status(404).json({ error: "Интервал ресурса не найден" });
    await db.run("DELETE FROM resource_schedule_intervals WHERE id=?", [
      existing.id,
    ]);
    await writeAudit(req, "delete", "resource_schedule_interval", existing.id, {
      resourceId: existing.resource_id,
    });
    res.json({ success: true });
  },
);

function escapeDocumentValue(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ],
  );
}

function sanitizeDocumentTemplate(html) {
  return String(html || "")
    .replace(/<\/?(?:script|iframe|object|embed|form)[^>]*>/gi, "")
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript\s*:/gi, "");
}

function renderDocumentTemplate(html, variables) {
  return sanitizeDocumentTemplate(html).replace(
    /\{\{\s*([a-z0-9_.]+)\s*\}\}/gi,
    (_match, key) => {
      const value = variables[key] ?? "";
      return RAW_HTML_DOCUMENT_VARIABLES.has(key)
        ? String(value)
        : escapeDocumentValue(value);
    },
  );
}

const DOCUMENT_FORM_TYPES = new Set([
  "client",
  "agreement",
  "consent",
  "invoice",
  "medical_record",
  "vaccination",
]);
const DOCUMENT_FORMATS = new Set(["html", "docx"]);

function normalizeDocumentFormType(value) {
  return DOCUMENT_FORM_TYPES.has(String(value)) ? String(value) : "client";
}

function normalizeDocumentFormat(value) {
  return DOCUMENT_FORMATS.has(String(value)) ? String(value) : "html";
}

function validateDocxTemplate(base64) {
  const value = String(base64 || "").trim();
  if (!value) throw new Error("Загрузите файл DOCX");
  const buffer = Buffer.from(value, "base64");
  if (
    !buffer.length ||
    buffer.length > 6 * 1024 * 1024 ||
    buffer.subarray(0, 2).toString() !== "PK"
  ) {
    throw new Error("Допустим только корректный DOCX-файл размером до 6 МБ");
  }
  new Docxtemplater(new PizZip(buffer), {
    delimiters: { start: "{{", end: "}}" },
    paragraphLoop: true,
    linebreaks: true,
  });
  return value;
}

function renderDocxTemplate(base64, variables) {
  const doc = new Docxtemplater(new PizZip(Buffer.from(base64, "base64")), {
    delimiters: { start: "{{", end: "}}" },
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => "",
  });
  doc.render(variables);
  return doc.getZip().generate({ type: "nodebuffer", compression: "DEFLATE" });
}

function safeDocumentFilename(value, extension) {
  const base =
    String(value || "document")
      .replace(/[\\/:*?"<>|]+/g, " ")
      .replace(/\s+/g, " ")
      .trim() || "document";
  return `${base}.${extension}`;
}

function parsePagination(query) {
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25));
  const offset = Math.max(0, Number(query.offset) || 0);
  return { limit, offset };
}

async function validateBranchAccess(req, branchId) {
  if (!branchId) return null;
  return db.get(
    "SELECT id, name FROM clinic_branches WHERE id = ? AND subdomain = ? AND status = 'active'",
    [Number(branchId), req.currentUser.subdomain],
  );
}

function localIsoDate(date, timeZone) {
  const parts = timeZoneParts(date, timeZone);
  return `${String(parts.year).padStart(4, "0")}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

async function getClientRecord(clinicId, clientId) {
  const client = await db.get(
    `SELECT
       c.id, c.full_name AS fullName, c.first_name AS firstName, c.last_name AS lastName,
       c.middle_name AS middleName, c.phone, c.home_phone AS homePhone, c.work_phone AS workPhone,
       c.email, c.city, c.address, c.zip, c.apartment, c.client_type AS clientType,
       c.passport_series AS passportSeries, c.passport_number AS passportNumber,
       c.passport_issued_by AS passportIssuedBy, c.passport_issued_at AS passportIssuedAt, c.source,
       c.birth_date AS birthDate,c.gender,c.secondary_email AS secondaryEmail,
       c.preferred_contact AS preferredContact,c.preferred_contact_time AS preferredContactTime,
       c.country,c.region,c.district,c.building,c.entrance,c.floor,
       c.emergency_contact_name AS emergencyContactName,c.emergency_contact_phone AS emergencyContactPhone,
       c.emergency_contact_relation AS emergencyContactRelation,c.journal_number AS journalNumber,
       c.lab_number AS labNumber,c.loyalty_card_number AS loyaltyCardNumber,c.occupation,
       c.organization_name AS organizationName,c.organization_inn AS organizationInn,
       c.consent_personal_data AS consentPersonalData,c.consent_marketing AS consentMarketing,
       c.discount, c.note, c.status, c.vip, c.unsubscribe, c.in_blacklist AS inBlacklist,
       c.primary_branch_id AS primaryBranchId, c.created_at AS createdAt, c.updated_at AS updatedAt,
       COALESCE(b.name, '') AS branchName,
       (SELECT COUNT(*) FROM pets p WHERE p.client_id = c.id AND p.status != 'archived') AS petsCount,
       (SELECT MAX(a.appointment_at) FROM clinic_appointments a WHERE a.canonical_client_id = c.id AND a.status = 'completed') AS lastVisitAt,
       (SELECT MIN(a.appointment_at) FROM clinic_appointments a WHERE a.canonical_client_id = c.id AND a.status = 'planned' AND datetime(a.appointment_at) >= datetime('now')) AS nextVisitAt,
       COALESCE((SELECT SUM(i.amount) FROM clinic_invoices i WHERE i.canonical_client_id = c.id), 0) AS invoicedAmount,
       COALESCE((SELECT SUM(p.amount) FROM clinic_payments p JOIN clinic_invoices i ON i.id = p.invoice_id WHERE i.canonical_client_id = c.id), 0) AS paidAmount,
       COALESCE((SELECT SUM(i.amount - i.paid_amount) FROM clinic_invoices i WHERE i.canonical_client_id = c.id), 0) AS debt,
       -COALESCE((SELECT SUM(i.amount - i.paid_amount) FROM clinic_invoices i WHERE i.canonical_client_id = c.id), 0) AS balance
     FROM clients c
     LEFT JOIN clinic_branches b ON b.id = c.primary_branch_id
     WHERE c.id = ? AND c.clinic_id = ?`,
    [Number(clientId), clinicId],
  );
  if (client) client.customValues = await getClientCustomValues(clinicId, client.id);
  return client;
}

async function listActiveClientManagers(clinicId) {
  return db.all(
    `SELECT m.id, a.name, COALESCE(cr.name,
       CASE m.role WHEN 'clinic_owner' THEN 'Владелец клиники'
         WHEN 'doctor' THEN 'Врач' ELSE 'Сотрудник' END) AS roleName,
       COALESCE(cr.code, m.role) AS roleCode, COALESCE(a.avatar_data_url, '') AS avatarUrl
     FROM memberships m
     JOIN accounts a ON a.id = m.account_id
     LEFT JOIN membership_role_assignments mra ON mra.membership_id = m.id
     LEFT JOIN clinic_roles cr ON cr.id = mra.role_id AND cr.clinic_id = m.clinic_id
     WHERE m.clinic_id = ? AND m.is_banned = 0 AND a.is_banned = 0
       AND m.role <> 'client' AND (cr.id IS NULL OR cr.status = 'active')
     ORDER BY a.name, m.id LIMIT 500`,
    [clinicId],
  );
}

async function getClientManager(clinicId, clientId) {
  const link = await relationRegistry.getManyToOne(
    clinicId,
    "client_manager",
    String(clientId),
  );
  if (!link) return null;
  const row = await db.get(
    `SELECT m.id, a.name, COALESCE(cr.name,
       CASE m.role WHEN 'clinic_owner' THEN 'Владелец клиники'
         WHEN 'doctor' THEN 'Врач' ELSE 'Сотрудник' END) AS roleName,
       COALESCE(cr.code, m.role) AS roleCode, COALESCE(a.avatar_data_url, '') AS avatarUrl,
       m.is_banned AS isBanned, a.is_banned AS accountIsBanned
     FROM memberships m JOIN accounts a ON a.id = m.account_id
     LEFT JOIN membership_role_assignments mra ON mra.membership_id = m.id
     LEFT JOIN clinic_roles cr ON cr.id = mra.role_id
     WHERE m.clinic_id = ? AND m.id = ?`,
    [clinicId, Number(link.targetRecordId)],
  );
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    roleName: row.roleName,
    roleCode: row.roleCode,
    avatarUrl: row.avatarUrl,
    status: row.isBanned === 0 && row.accountIsBanned === 0 ? "active" : "deactivated",
  };
}

async function attachClientManager(req, client) {
  if (!client || !req.currentUser.permissions.includes("clients.manager.view")) return client;
  client.manager = await getClientManager(req.currentUser.clinic_id, client.id);
  return client;
}

async function validateClientManagerSelection(clinicId, membershipId) {
  const options = await listActiveClientManagers(clinicId);
  return options.find((item) => item.id === Number(membershipId)) || null;
}

async function resolveClientManagerSelection(req, requestedMembershipId) {
  if (requestedMembershipId !== undefined && requestedMembershipId !== null && requestedMembershipId !== "") {
    if (!req.currentUser.permissions.includes("clients.manager.manage")) {
      throw Object.assign(new Error("Недостаточно прав для назначения менеджера клиента"), { status: 403 });
    }
    const requested = await validateClientManagerSelection(
      req.currentUser.clinic_id,
      requestedMembershipId,
    );
    if (!requested) throw Object.assign(new Error("Менеджер не найден или деактивирован"), { status: 400 });
    return requested;
  }
  const options = await listActiveClientManagers(req.currentUser.clinic_id);
  return options.find((item) => item.id === req.currentUser.id)
    || options.find((item) => item.roleCode === "manager")
    || options.find((item) => item.roleCode === "owner")
    || null;
}

async function updateExtendedClientFields(clinicId, clientId, body) {
  await db.run(
    `UPDATE clients SET birth_date=?,gender=?,secondary_email=?,preferred_contact=?,preferred_contact_time=?,
      country=?,region=?,district=?,building=?,entrance=?,floor=?,emergency_contact_name=?,
      emergency_contact_phone=?,emergency_contact_relation=?,journal_number=?,lab_number=?,
      loyalty_card_number=?,occupation=?,organization_name=?,organization_inn=?,consent_personal_data=?,
      consent_marketing=? WHERE id=? AND clinic_id=?`,
    [
      body.birthDate || null,
      ["male","female","unknown"].includes(body.gender) ? body.gender : "unknown",
      String(body.secondaryEmail || "").trim().toLowerCase(),
      ["phone","email","messenger","any"].includes(body.preferredContact) ? body.preferredContact : "phone",
      String(body.preferredContactTime || "").trim(),String(body.country || "Россия").trim(),
      String(body.region || "").trim(),String(body.district || "").trim(),String(body.building || "").trim(),
      String(body.entrance || "").trim(),String(body.floor || "").trim(),String(body.emergencyContactName || "").trim(),
      String(body.emergencyContactPhone || "").trim(),String(body.emergencyContactRelation || "").trim(),
      String(body.journalNumber || "").trim(),String(body.labNumber || "").trim(),String(body.loyaltyCardNumber || "").trim(),
      String(body.occupation || "").trim(),String(body.organizationName || "").trim(),String(body.organizationInn || "").trim(),
      Number(Boolean(body.consentPersonalData)),Number(Boolean(body.consentMarketing)),Number(clientId),Number(clinicId),
    ],
  );
}

const CLIENT_CUSTOM_FIELD_TYPES = new Set(LEGACY_CLIENT_CUSTOM_FIELD_TYPES);

function parseCustomFieldOptions(value) {
  const source = Array.isArray(value) ? value : [];
  return [...new Set(source.map((item) => String(item || "").trim()).filter(Boolean))].slice(0, 30);
}

function parseCustomFieldJson(value, fallback = []) {
  try {
    const parsed = JSON.parse(String(value || ""));
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function metadataWriteOwnsClientFields(state) {
  return state.items.some(
    (item) => item.code === "metadata_write" && item.storedEnabled,
  );
}

function normalizeCustomFieldValue(field, value) {
  if (value === null || value === undefined || value === "") return "";
  if (field.field_type === "boolean")
    return value === true || value === 1 || value === "1" || value === "true" ? "1" : "0";
  if (field.field_type === "number") {
    const number = Number(value);
    if (!Number.isFinite(number)) throw new Error(`Поле «${field.name}» должно содержать число`);
    return String(number);
  }
  if (field.field_type === "date") {
    const date = String(value).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Поле «${field.name}» должно содержать дату`);
    return date;
  }
  const text = String(value).trim().slice(0, 2000);
  if (field.field_type === "select") {
    const options = parseCustomFieldJson(field.options_json, []);
    if (text && !options.includes(text)) throw new Error(`Недопустимое значение поля «${field.name}»`);
  }
  return text;
}

async function getClientCustomFields(clinicId) {
  const flags = await loadMetadataFeatureFlags(db, clinicId, {
    globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
  });
  if (metadataWriteOwnsClientFields(flags)) {
    await markClientFieldMigrationSwitched(db, clinicId);
    return listMigratedClientFields(db, clinicId);
  }
  const fields = await db.all(
    `SELECT id, name, field_type AS fieldType, options_json AS optionsJson,
       created_at AS createdAt
     FROM client_custom_fields WHERE clinic_id = ? ORDER BY id`,
    [clinicId],
  );
  const result = fields.map((field) => ({
    ...field,
    options: parseCustomFieldJson(field.optionsJson, []),
    optionsJson: undefined,
  }));
  if (flags.flags.metadata_shadow_read) {
    const report = await reconcileClientCustomFields(db, clinicId, { persist: true });
    if (!report.isMatch) throw new Error("Metadata shadow read не прошёл reconciliation");
  }
  return result;
}

async function getClientCustomValues(clinicId, clientId) {
  const flags = await loadMetadataFeatureFlags(db, clinicId, {
    globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
  });
  if (metadataWriteOwnsClientFields(flags)) {
    await markClientFieldMigrationSwitched(db, clinicId);
    return getMigratedClientValues(db, clinicId, clientId);
  }
  const rows = await db.all(
    `SELECT field_id AS fieldId, value_text AS value
     FROM client_custom_field_values WHERE clinic_id = ? AND client_id = ?`,
    [clinicId, Number(clientId)],
  );
  return Object.fromEntries(rows.map((row) => [String(row.fieldId), row.value]));
}

async function validateClientCustomValues(clinicId, customValues) {
  const payloadError = validateLegacyClientCustomValuesPayload(customValues);
  if (payloadError) throw new Error(payloadError);
  if (!customValues || typeof customValues !== "object" || Array.isArray(customValues)) return;
  const flags = await loadMetadataFeatureFlags(db, clinicId, {
    globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
  });
  if (metadataWriteOwnsClientFields(flags)) {
    await markClientFieldMigrationSwitched(db, clinicId);
    return validateMigratedClientValues(db, clinicId, customValues);
  }
  const fields = await db.all(
    "SELECT id, name, field_type, options_json FROM client_custom_fields WHERE clinic_id = ?",
    [clinicId],
  );
  const fieldMap = new Map(fields.map((field) => [String(field.id), field]));
  for (const [fieldId, rawValue] of Object.entries(customValues)) {
    const field = fieldMap.get(String(fieldId));
    if (!field) throw new Error("Пользовательское поле клиента не найдено");
    normalizeCustomFieldValue(field, rawValue);
  }
}

async function updateClientCustomValues(clinicId, clientId, customValues) {
  if (!customValues || typeof customValues !== "object" || Array.isArray(customValues)) return;
  const flags = await loadMetadataFeatureFlags(db, clinicId, {
    globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
  });
  if (metadataWriteOwnsClientFields(flags)) {
    await markClientFieldMigrationSwitched(db, clinicId);
    return writeMigratedClientValues(db, clinicId, clientId, customValues);
  }
  const fields = await db.all(
    "SELECT id, name, field_type, options_json FROM client_custom_fields WHERE clinic_id = ?",
    [clinicId],
  );
  const fieldMap = new Map(fields.map((field) => [String(field.id), field]));
  for (const [fieldId, rawValue] of Object.entries(customValues)) {
    const field = fieldMap.get(String(fieldId));
    if (!field) throw new Error("Пользовательское поле клиента не найдено");
    const value = normalizeCustomFieldValue(field, rawValue);
    if (!value) {
      await db.run(
        "DELETE FROM client_custom_field_values WHERE clinic_id = ? AND client_id = ? AND field_id = ?",
        [clinicId, Number(clientId), field.id],
      );
      continue;
    }
    await db.run(
      `INSERT INTO client_custom_field_values (clinic_id, client_id, field_id, value_text)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(client_id, field_id) DO UPDATE SET value_text = excluded.value_text, updated_at = CURRENT_TIMESTAMP`,
      [clinicId, Number(clientId), field.id, value],
    );
  }
  await backfillClientCustomFields(db, clinicId);
}

async function updateExtendedPetFields(clinicId, petId, body) {
  await db.run(
    `UPDATE pets SET tattoo_number=?,insurance_expires_at=?,chip_implanted_at=?,chip_implant_location=?,
      blood_type=?,coat_type=?,size_category=?,temperament=?,acquired_at=?,acquisition_source=?,
      birth_date_estimated=? WHERE id=? AND clinic_id=?`,
    [String(body.tattooNumber || "").trim(),body.insuranceExpiresAt || null,body.chipImplantedAt || null,
      String(body.chipImplantLocation || "").trim(),String(body.bloodType || "").trim(),
      String(body.coatType || "").trim(),String(body.sizeCategory || "").trim(),String(body.temperament || "").trim(),
      body.acquiredAt || null,String(body.acquisitionSource || "").trim(),Number(Boolean(body.birthDateEstimated)),
      Number(petId),Number(clinicId)],
  );
}

function normalizeBranchPayload(body) {
  const name = String(body?.name || "").trim().slice(0, 160);
  const city = String(body?.city || "").trim().slice(0, 120);
  const address = String(body?.address || "").trim().slice(0, 300);
  const phone = String(body?.phone || "").trim().slice(0, 80);
  const email = String(body?.email || "").trim().toLowerCase().slice(0, 160);
  if (!name) return { error: "Укажите название филиала" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return { error: "Укажите корректный email филиала" };
  return {
    value: {
      name,
      nameNormalized: name.toLocaleLowerCase("ru"),
      city,
      address,
      phone,
      email,
    },
  };
}

function dashboardAsOf(value, fallback = new Date()) {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = new Date(String(value));
  if (!Number.isFinite(parsed.getTime())) return null;
  return parsed;
}

function dashboardPeriodDto(period, timeZone, asOf) {
  return {
    preset: period.preset,
    timeZone,
    asOf: asOf.toISOString(),
    start: period.start.toISOString(),
    end: period.end.toISOString(),
    localStart: localIsoDate(period.start, timeZone),
    localEndInclusive: localIsoDate(new Date(period.end.getTime() - 1), timeZone),
  };
}

const DASHBOARD_METRIC_EXPLANATIONS = Object.freeze({
  overview: {
    sources: [
      { object: "clinic_invoices", fields: ["amount", "paid_amount", "invoice_date"] },
      { object: "clinic_appointments", fields: ["appointment_at", "status"] },
    ],
    metrics: [
      { label: "Выручка", formula: "Общая сумма выставленных счетов (кроме отменённых) за выбранный период" },
      { label: "Оплачено", formula: "Общая сумма поступивших оплат по счетам за выбранный период" },
      { label: "Дебиторская задолженность", formula: "Текущий неоплаченный остаток по всем открытым счетам клиники на текущий момент" },
      { label: "Средний чек", formula: "Средняя сумма одного счёта за выбранный период" },
      { label: "Приёмы", formula: "Общее количество записей на приём за выбранный период" },
      { label: "Неявки", formula: "Количество записей периода со статусом «Неявка»" },
    ],
  },
  clinics: {
    sources: [
      { object: "clinic_branches", fields: ["id", "name"] },
      { object: "clinic_invoices", fields: ["clinic_id", "amount", "paid_amount", "invoice_date"] },
      { object: "clinic_appointments", fields: ["clinic_id", "appointment_at", "status", "doctor_membership_id"] },
      { object: "doctor_schedule_intervals", fields: ["branch_id", "doctor_membership_id", "starts_at", "ends_at", "interval_type"] },
    ],
    metrics: [
      { label: "Финансы филиала", formula: "Суммы выставленных счетов и оплат в разрезе каждого филиала" },
      { label: "Загрузка", formula: "Доля занятых слотов от всех доступных рабочих слотов филиала (%)" },
    ],
  },
  finance: {
    sources: [{ object: "clinic_invoices", fields: ["amount", "paid_amount", "invoice_date"] }],
    metrics: [{ label: "Динамика выручки и оплат", formula: "Суммы выставленных счетов и фактически поступивших оплат по календарным дням выбранного периода" }],
  },
  problems: {
    sources: [
      { object: "clinic_invoices", fields: ["amount", "paid_amount", "due_date"] },
      { object: "clinic_appointments", fields: ["appointment_at", "status", "confirmation_status"] },
      { object: "clinic_tasks", fields: ["due_at", "status"] },
      { object: "clinic_stock_items", fields: ["quantity", "min_quantity"] },
      { object: "doctor_schedule_intervals", fields: ["starts_at", "ends_at", "interval_type"] },
    ],
    metrics: [
      { label: "Очередь руководителя", formula: "Количество просроченных счетов и задач, неподтверждённых записей и складских остатков на уровне минимума или ниже" },
      { label: "Свободные слоты", formula: "Доступные рабочие слоты сегодня за вычетом уже занятых" },
    ],
  },
  schedule: {
    sources: [{ object: "clinic_appointments", fields: ["appointment_at", "status", "confirmation_status", "clinic_id", "doctor_membership_id"] }],
    metrics: [{ label: "Ближайшие приёмы", formula: "Первые 8 предстоящих незавершённых записей от текущего времени" }],
  },
  stock: {
    sources: [{ object: "clinic_stock_items", fields: ["quantity", "min_quantity", "unit", "clinic_id"] }],
    metrics: [{ label: "Низкий остаток", formula: "Позиции склада, текущий остаток которых не превышает минимальный порог (до 8 позиций)" }],
  },
  paid_number: {
    sources: [{ object: "clinic_invoices", fields: ["paid_amount", "invoice_date"] }],
    metrics: [{ label: "Оплачено за период", formula: "Сумма оплат за выбранный период в сравнении с предыдущим периодом такой же длительности" }],
  },
  status_table: {
    sources: [{ object: "clinic_appointments", fields: ["appointment_at", "status"] }],
    metrics: [{ label: "Статусы приёмов", formula: "Количество записей по каждому статусу и их доля в процентах от всех приёмов периода" }],
  },
  revenue_line: {
    sources: [{ object: "clinic_invoices", fields: ["amount", "invoice_date"] }],
    metrics: [{ label: "Тренд выставленных счетов", formula: "Сумма выставленных счетов по календарным дням выбранного периода" }],
  },
  branch_bar: {
    sources: [
      { object: "clinic_branches", fields: ["id", "name"] },
      { object: "clinic_invoices", fields: ["clinic_id", "paid_amount", "invoice_date"] },
    ],
    metrics: [{ label: "Оплата по филиалам", formula: "Сумма поступивших оплат за период в разрезе филиалов" }],
  },
  status_pie: {
    sources: [{ object: "clinic_appointments", fields: ["appointment_at", "status"] }],
    metrics: [{ label: "Структура приёмов", formula: "Доля каждого статуса в общем количестве приёмов за выбранный период (%)" }],
  },
  period_text: {
    sources: [
      { object: "clinic_invoices", fields: ["amount", "paid_amount", "invoice_date", "due_date"] },
      { object: "clinic_appointments", fields: ["appointment_at", "status", "confirmation_status"] },
      { object: "clinic_tasks", fields: ["due_at", "status"] },
      { object: "clinic_stock_items", fields: ["quantity", "min_quantity"] },
    ],
    metrics: [{ label: "Комментарий по периоду", formula: "Краткое текстовое резюме ключевых показателей, динамики к прошлому периоду и оперативных рисков" }],
  },
});

const DASHBOARD_STATUS_LABELS = Object.freeze({
  paid: "Оплачен",
  partial: "Частично оплачен",
  partially_paid: "Частично оплачен",
  unpaid: "Не оплачен",
  overdue: "Просрочен",
  draft: "Черновик",
  open: "Открыт",
  refunded: "Возвращён",
  planned: "Запланирован",
  confirmed: "Подтверждён",
  arrived: "Пациент на месте",
  in_progress: "В работе",
  completed: "Завершён",
  cancelled: "Отменён",
  no_show: "Неявка",
  pending: "Ожидает",
  active: "Активен",
});

const DASHBOARD_CONFIRMATION_LABELS = Object.freeze({
  not_sent: "Не отправлено",
  pending: "Ожидает ответа",
  confirmed: "Подтверждён",
  unconfirmed: "Не подтверждён",
  failed: "Ошибка отправки",
});

const DASHBOARD_PRIORITY_LABELS = Object.freeze({
  low: "Низкий",
  normal: "Обычный",
  medium: "Средний",
  high: "Высокий",
  urgent: "Срочный",
});

const DASHBOARD_INTERVAL_LABELS = Object.freeze({
  work: "Рабочая смена",
  break: "Перерыв",
  vacation: "Отпуск",
  sick: "Больничный",
  blocked: "Заблокировано",
});

const localizeDashboardValue = (dict, value, fallback = "—") => {
  if (value === null || value === undefined || value === "") return fallback;
  const key = String(value).trim().toLowerCase();
  return dict[key] || String(value);
};

const DASHBOARD_SOURCE_RECORDS = Object.freeze({
  clinic_invoices: { label: "Счета", permission: "billing.invoices.view" },
  clinic_appointments: { label: "Приёмы", permission: "appointments.view" },
  clinic_branches: { label: "Филиалы", permission: "dashboard.manage" },
  doctor_schedule_intervals: { label: "Рабочие интервалы", permission: "schedules.view" },
  clinic_tasks: { label: "Задачи", permission: "tasks.view" },
  clinic_stock_items: { label: "Складские позиции", permission: "inventory.view" },
});

function dashboardSourceFilter(widgetId, objectCode, period, timeZone, asOf) {
  let scope = "selected_period";
  if (objectCode === "clinic_branches") scope = "all_records";
  else if (objectCode === "clinic_stock_items") scope = "current_state";
  else if (objectCode === "doctor_schedule_intervals") scope = "clinic_day";
  else if (objectCode === "clinic_appointments" && widgetId === "schedule") scope = "as_of_future";
  else if (
    (objectCode === "clinic_invoices" && widgetId === "problems") ||
    (objectCode === "clinic_tasks" && ["problems", "period_text"].includes(widgetId))
  ) scope = "overdue_as_of";

  let start = period.start;
  let end = period.end;
  if (scope === "clinic_day") ({ start, end } = clinicDayRange(timeZone, asOf));
  if (scope === "as_of_future") {
    start = asOf;
    end = null;
  }
  if (scope === "overdue_as_of") {
    start = null;
    end = asOf;
  }
  if (["current_state", "all_records"].includes(scope)) {
    start = null;
    end = null;
  }
  const labels = {
    selected_period: "Выбранный период",
    clinic_day: "Сегодня по времени клиники",
    as_of_future: "С момента расчёта и далее",
    overdue_as_of: "Просрочено на момент расчёта",
    current_state: "Текущее состояние",
    all_records: "Все записи клиники",
  };
  return {
    scope,
    label: labels[scope],
    timeZone,
    asOf: asOf.toISOString(),
    start: start?.toISOString() || null,
    end: end?.toISOString() || null,
    localStart: start ? localIsoDate(start, timeZone) : null,
    localEndInclusive: end ? localIsoDate(new Date(end.getTime() - 1), timeZone) : null,
  };
}

function dashboardMetricExplanationsFor(req) {
  const permissions = new Set(req.currentUser.permissions || []);
  return Object.fromEntries(Object.entries(DASHBOARD_METRIC_EXPLANATIONS).map(([widgetId, explanation]) => [
    widgetId,
    {
      ...explanation,
      sources: explanation.sources.map((source) => {
        const config = DASHBOARD_SOURCE_RECORDS[source.object];
        return {
          ...source,
          label: config?.label || source.object,
          canOpen: Boolean(config && permissions.has(config.permission)),
        };
      }),
    },
  ]));
}

function dashboardDataQualitySnapshot(raw) {
  const count = (key) => Number(raw?.[key] || 0);
  const issue = (code, label, object, fields, value) => ({
    code,
    label,
    object,
    fields,
    count: Number(value || 0),
  });
  const issues = {
    invoiceDates: issue("invalid_invoice_date", "Счета с некорректной датой не вошли в период", "clinic_invoices", ["invoice_date"], count("invalidInvoiceDates")),
    appointmentDates: issue("invalid_appointment_date", "Приёмы с некорректной датой не вошли в период", "clinic_appointments", ["appointment_at"], count("invalidAppointmentDates")),
    invoiceAmounts: issue("invalid_invoice_amount", "Счета с несогласованной суммой требуют проверки", "clinic_invoices", ["amount", "paid_amount"], count("invalidInvoiceAmounts")),
    invoiceDueDates: issue("missing_invoice_due_date", "По неоплаченным счетам без срока нельзя определить просрочку", "clinic_invoices", ["due_date"], count("missingInvoiceDueDates")),
    taskDueDates: issue("missing_task_due_date", "По активным задачам без срока нельзя определить просрочку", "clinic_tasks", ["due_at"], count("missingTaskDueDates")),
    stockThresholds: issue("missing_stock_threshold", "Позиции без положительного минимального остатка не дают надёжный сигнал", "clinic_stock_items", ["min_quantity"], count("missingStockThresholds")),
  };
  const present = (...items) => items.filter((item) => item.count > 0);
  const make = (records, widgetIssues = [], empty = records === 0) => ({
    state: widgetIssues.length ? "incomplete" : empty ? "empty" : "ready",
    records,
    incompleteRecords: widgetIssues.reduce((sum, item) => sum + item.count, 0),
    issues: widgetIssues,
  });
  const invoiceIssues = present(issues.invoiceDates, issues.invoiceAmounts);
  const appointmentIssues = present(issues.appointmentDates);
  const overviewIssues = present(...invoiceIssues, ...appointmentIssues);
  const problemIssues = present(issues.invoiceDueDates, issues.taskDueDates, issues.stockThresholds, issues.appointmentDates);
  const periodRecords = count("periodInvoices") + count("periodAppointments");

  return {
    overview: make(periodRecords, overviewIssues),
    clinics: make(count("branches"), present(...overviewIssues), count("branches") === 0),
    finance: make(count("periodInvoices"), invoiceIssues),
    problems: make(count("attentionSources"), problemIssues, false),
    schedule: make(count("futureAppointments"), appointmentIssues),
    stock: make(count("stockItems"), present(issues.stockThresholds)),
    paid_number: make(count("periodInvoices"), invoiceIssues),
    status_table: make(count("periodAppointments"), appointmentIssues),
    revenue_line: make(count("periodInvoices"), invoiceIssues),
    branch_bar: make(count("periodInvoices"), invoiceIssues, count("periodInvoices") === 0 || count("paidInvoices") === 0),
    status_pie: make(count("periodAppointments"), appointmentIssues),
    period_text: make(periodRecords + count("attentionSources"), present(...overviewIssues, ...problemIssues)),
  };
}

function dashboardRecord(id, title, subtitle, occurredAt, href, values = []) {
  return {
    id: String(id),
    title: String(title || "Запись"),
    subtitle: String(subtitle || ""),
    occurredAt: occurredAt || null,
    href: href || null,
    values: values.map(([label, value]) => ({ label, value: String(value ?? "") })),
  };
}

async function dashboardSourceRecordList(req, widgetId, objectCode, appliedFilter, limit) {
  const subdomain = req.currentUser.subdomain;
  const tenantId = req.currentUser.clinic_id;
  const range = [appliedFilter.start, appliedFilter.end];
  const now = appliedFilter.asOf;
  if (objectCode === "clinic_invoices") {
    const filters = ["i.subdomain=?"];
    const params = [subdomain];
    if (widgetId === "problems") {
      filters.push("i.amount>i.paid_amount", "i.due_date IS NOT NULL", "datetime(i.due_date)<datetime(?)");
      params.push(now);
    } else {
      filters.push("datetime(i.invoice_date)>=datetime(?)", "datetime(i.invoice_date)<datetime(?)");
      params.push(...range);
    }
    const rows = await db.all(`SELECT i.id,i.invoice_date invoiceDate,i.due_date dueDate,i.status,i.amount,i.paid_amount paidAmount,
      b.name branchName,COALESCE(c.full_name,'Клиент не указан') clientName,COALESCE(p.alias,'') petName
      FROM clinic_invoices i JOIN clinic_branches b ON b.id=i.clinic_id
      LEFT JOIN clients c ON c.id=i.canonical_client_id LEFT JOIN pets p ON p.id=i.pet_id
      WHERE ${filters.join(" AND ")} ORDER BY datetime(COALESCE(i.due_date,i.invoice_date)) DESC,i.id DESC LIMIT ?`, [...params, limit]);
    return rows.map((row) => dashboardRecord(row.id, `Счёт №${row.id}`, [row.clientName, row.petName, row.branchName].filter(Boolean).join(" · "), row.invoiceDate, "/billing", [
      ["Дата счёта", row.invoiceDate ? String(row.invoiceDate).slice(0, 10).split("-").reverse().join(".") : "—"],
      ["Выставлено", `${Number(row.amount || 0).toLocaleString("ru-RU")} ₽`],
      ["Оплачено", `${Number(row.paidAmount || 0).toLocaleString("ru-RU")} ₽`],
      ["Статус", localizeDashboardValue(DASHBOARD_STATUS_LABELS, row.status)],
    ]));
  }
  if (objectCode === "clinic_appointments") {
    const filters = ["a.subdomain=?"];
    const params = [subdomain];
    if (widgetId === "schedule") {
      filters.push("a.status IN ('planned','confirmed','arrived')", "datetime(a.appointment_at)>=datetime(?)");
      params.push(now);
    } else if (widgetId === "problems") {
      filters.push("a.status IN ('planned','confirmed')", "COALESCE(a.confirmation_status,'not_sent') IN ('not_sent','unconfirmed','failed')");
      filters.push("datetime(a.appointment_at)>=datetime(?)", "datetime(a.appointment_at)<datetime(?)");
      params.push(...range);
    } else {
      filters.push("datetime(a.appointment_at)>=datetime(?)", "datetime(a.appointment_at)<datetime(?)");
      params.push(...range);
    }
    const rows = await db.all(`SELECT a.id,a.appointment_at appointmentAt,a.status,a.confirmation_status confirmationStatus,
      a.doctor_name doctorName,COALESCE(c.full_name,a.client_name,'Клиент не указан') clientName,
      COALESCE(p.alias,a.pet_name,'') petName,b.name branchName
      FROM clinic_appointments a JOIN clinic_branches b ON b.id=a.clinic_id
      LEFT JOIN clients c ON c.id=a.canonical_client_id LEFT JOIN pets p ON p.id=a.pet_id
      WHERE ${filters.join(" AND ")} ORDER BY datetime(a.appointment_at) DESC,a.id DESC LIMIT ?`, [...params, limit]);
    return rows.map((row) => dashboardRecord(row.id, [row.clientName, row.petName].filter(Boolean).join(" · "), [row.branchName, row.doctorName].filter(Boolean).join(" · "), row.appointmentAt, `/appointments/${row.id}`, [
      ["Статус", localizeDashboardValue(DASHBOARD_STATUS_LABELS, row.status)],
      ["Подтверждение", localizeDashboardValue(DASHBOARD_CONFIRMATION_LABELS, row.confirmationStatus || "not_sent")],
    ]));
  }
  if (objectCode === "clinic_tasks") {
    const filters = ["t.clinic_id=?"];
    const params = [tenantId];
    if (widgetId === "problems" || widgetId === "period_text") {
      filters.push("t.status NOT IN ('completed','cancelled')", "t.due_at IS NOT NULL", "datetime(t.due_at)<datetime(?)");
      params.push(now);
    } else {
      filters.push("t.due_at IS NOT NULL", "datetime(t.due_at)>=datetime(?)", "datetime(t.due_at)<datetime(?)");
      params.push(...range);
    }
    const rows = await db.all(`SELECT t.id,t.title,t.priority,t.status,t.due_at dueAt,COALESCE(a.name,'Не назначена') assigneeName
      FROM clinic_tasks t LEFT JOIN memberships m ON m.id=t.assignee_membership_id LEFT JOIN accounts a ON a.id=m.account_id
      WHERE ${filters.join(" AND ")} ORDER BY datetime(t.due_at) DESC,t.id DESC LIMIT ?`, [...params, limit]);
    return rows.map((row) => dashboardRecord(row.id, row.title, row.assigneeName, row.dueAt, `/tasks/${row.id}`, [
      ["Приоритет", localizeDashboardValue(DASHBOARD_PRIORITY_LABELS, row.priority)],
      ["Статус", localizeDashboardValue(DASHBOARD_STATUS_LABELS, row.status)],
    ]));
  }
  if (objectCode === "clinic_stock_items") {
    const rows = await db.all(`SELECT s.id,s.title,s.quantity,s.min_quantity minQuantity,s.unit,b.name branchName
      FROM clinic_stock_items s JOIN clinic_branches b ON b.id=s.clinic_id
      WHERE s.subdomain=? AND s.quantity<=s.min_quantity
      ORDER BY CASE WHEN s.min_quantity>0 THEN s.quantity*1.0/s.min_quantity ELSE 0 END,s.id LIMIT ?`, [subdomain, limit]);
    return rows.map((row) => dashboardRecord(row.id, row.title, row.branchName, null, "/inventory", [
      ["Остаток", `${row.quantity} ${row.unit || ""}`.trim()], ["Минимум", `${row.minQuantity} ${row.unit || ""}`.trim()],
    ]));
  }
  if (objectCode === "clinic_branches") {
    const rows = await db.all("SELECT id,name,city,address FROM clinic_branches WHERE subdomain=? ORDER BY name,id LIMIT ?", [subdomain, limit]);
    return rows.map((row) => dashboardRecord(row.id, row.name, [row.city, row.address].filter(Boolean).join(" · "), null, null));
  }
  if (objectCode === "doctor_schedule_intervals") {
    const rows = await db.all(`SELECT s.id,s.starts_at startsAt,s.ends_at endsAt,s.interval_type intervalType,b.name branchName,COALESCE(a.name,m.username,'Сотрудник') doctorName
      FROM doctor_schedule_intervals s JOIN clinic_branches b ON b.id=s.branch_id
      JOIN memberships m ON m.id=s.doctor_membership_id LEFT JOIN accounts a ON a.id=m.account_id
      WHERE s.clinic_id=? AND datetime(s.starts_at)<datetime(?) AND datetime(s.ends_at)>datetime(?)
      ORDER BY datetime(s.starts_at) DESC,s.id DESC LIMIT ?`, [tenantId, range[1], range[0], limit]);
    return rows.map((row) => dashboardRecord(row.id, row.doctorName, row.branchName, row.startsAt, "/appointments", [
      ["Тип", localizeDashboardValue(DASHBOARD_INTERVAL_LABELS, row.intervalType)],
      ["Окончание", row.endsAt ? new Date(row.endsAt).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—"],
    ]));
  }
  return [];
}

function branchDto(row) {
  return {
    id: Number(row.id),
    name: row.name,
    city: row.city || "",
    address: row.address || "",
    phone: row.phone || "",
    email: row.email || "",
    status: row.status === "active" ? "active" : "deactivated",
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

app.get("/api/branches", requireClinicUser, async (req, res) => {
  const includeDeactivated =
    req.query.includeDeactivated === "true" &&
    req.currentUser.permissions?.includes("clinic_settings.manage");
  const branches = await db.all(
    `SELECT id, name, city, address, phone, email, status, created_at, updated_at
     FROM clinic_branches WHERE subdomain = ?
       AND (? = 1 OR status = 'active')
     ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, name`,
    [req.currentUser.subdomain, includeDeactivated ? 1 : 0],
  );
  res.json({ items: branches.map(branchDto) });
});

app.post(
  "/api/branches",
  requirePermission("clinic_settings.manage"),
  async (req, res) => {
    const parsed = normalizeBranchPayload(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const duplicate = await db.get(
      "SELECT id FROM clinic_branches WHERE subdomain = ? AND name_normalized = ?",
      [req.currentUser.subdomain, parsed.value.nameNormalized],
    );
    if (duplicate)
      return res
        .status(409)
        .json({ error: "Филиал с таким названием уже существует" });
    const result = await db.run(
      `INSERT INTO clinic_branches
       (subdomain, name, name_normalized, city, address, phone, email, status, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', CURRENT_TIMESTAMP)`,
      [
        req.currentUser.subdomain,
        parsed.value.name,
        parsed.value.nameNormalized,
        parsed.value.city,
        parsed.value.address,
        parsed.value.phone,
        parsed.value.email,
      ],
    );
    await writeAudit(req, "branch_create", "clinic_branch", result.lastID, {
      fields: ["name", "city", "address", "phone", "email"],
    });
    const branch = await db.get(
      `SELECT id, name, city, address, phone, email, status, created_at, updated_at
       FROM clinic_branches WHERE id = ? AND subdomain = ?`,
      [result.lastID, req.currentUser.subdomain],
    );
    res.status(201).json(branchDto(branch));
  },
);

app.patch(
  "/api/branches/:id",
  requirePermission("clinic_settings.manage"),
  async (req, res) => {
    const branchId = Number(req.params.id);
    if (!Number.isInteger(branchId) || branchId < 1)
      return res.status(400).json({ error: "Некорректный филиал" });
    const existing = await db.get(
      "SELECT * FROM clinic_branches WHERE id = ? AND subdomain = ?",
      [branchId, req.currentUser.subdomain],
    );
    if (!existing) return res.status(404).json({ error: "Филиал не найден" });
    const parsed = normalizeBranchPayload(req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const duplicate = await db.get(
      "SELECT id FROM clinic_branches WHERE subdomain = ? AND name_normalized = ? AND id <> ?",
      [req.currentUser.subdomain, parsed.value.nameNormalized, branchId],
    );
    if (duplicate)
      return res
        .status(409)
        .json({ error: "Филиал с таким названием уже существует" });
    await db.run(
      `UPDATE clinic_branches
       SET name = ?, name_normalized = ?, city = ?, address = ?, phone = ?, email = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND subdomain = ?`,
      [
        parsed.value.name,
        parsed.value.nameNormalized,
        parsed.value.city,
        parsed.value.address,
        parsed.value.phone,
        parsed.value.email,
        branchId,
        req.currentUser.subdomain,
      ],
    );
    await writeAudit(req, "branch_update", "clinic_branch", branchId, {
      fields: ["name", "city", "address", "phone", "email"],
    });
    const updated = await db.get(
      `SELECT id, name, city, address, phone, email, status, created_at, updated_at
       FROM clinic_branches WHERE id = ? AND subdomain = ?`,
      [branchId, req.currentUser.subdomain],
    );
    res.json(branchDto(updated));
  },
);

app.patch(
  "/api/branches/:id/status",
  requirePermission("clinic_settings.manage"),
  async (req, res) => {
    const branchId = Number(req.params.id);
    const status = String(req.body?.status || "");
    const reason = String(req.body?.reason || "").trim().slice(0, 500);
    if (!Number.isInteger(branchId) || branchId < 1)
      return res.status(400).json({ error: "Некорректный филиал" });
    if (!new Set(["active", "deactivated"]).has(status))
      return res.status(400).json({ error: "Выберите допустимый статус филиала" });
    if (status === "deactivated" && !reason)
      return res.status(400).json({ error: "Укажите причину деактивации" });
    const existing = await db.get(
      "SELECT id, status FROM clinic_branches WHERE id = ? AND subdomain = ?",
      [branchId, req.currentUser.subdomain],
    );
    if (!existing) return res.status(404).json({ error: "Филиал не найден" });
    if (existing.status === status)
      return res.json({ id: branchId, status });
    if (status === "deactivated") {
      const activeCount = await db.get(
        "SELECT COUNT(*) count FROM clinic_branches WHERE subdomain = ? AND status = 'active'",
        [req.currentUser.subdomain],
      );
      if (Number(activeCount.count) <= 1)
        return res
          .status(409)
          .json({ error: "В клинике должен остаться хотя бы один активный филиал" });
      const activeUsage = await db.get(
        `SELECT
           (SELECT COUNT(*) FROM inpatient_admissions
             WHERE clinic_id = ? AND branch_id = ? AND status IN ('admitted', 'discharge_ready')) AS inpatients,
           (SELECT COUNT(*) FROM clinic_appointments
             WHERE subdomain = ? AND clinic_id = ?
               AND status IN ('planned', 'confirmed', 'arrived', 'in_progress')) AS appointments`,
        [
          req.currentUser.clinic_id,
          branchId,
          req.currentUser.subdomain,
          branchId,
        ],
      );
      if (Number(activeUsage.inpatients) > 0 || Number(activeUsage.appointments) > 0)
        return res.status(409).json({
          error:
            "Сначала завершите активные госпитализации и записи этого филиала",
        });
    }
    await db.run(
      `UPDATE clinic_branches
       SET status = ?, deactivated_at = CASE WHEN ? = 'deactivated' THEN CURRENT_TIMESTAMP ELSE NULL END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND subdomain = ?`,
      [status, status, branchId, req.currentUser.subdomain],
    );
    await writeAudit(req, "branch_status", "clinic_branch", branchId, {
      fromStatus: existing.status,
      toStatus: status,
      reason: status === "deactivated" ? reason : "",
    });
    res.json({ id: branchId, status });
  },
);

const APPOINTMENT_STATUSES = new Set([
  "planned",
  "confirmed",
  "arrived",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
]);
const APPOINTMENT_CHANNELS = new Set([
  "phone",
  "site",
  "walk_in",
  "messenger",
  "other",
]);
const VISIT_RESULTS = [
  ["recovered", "Выздоровление"],
  ["improved", "Улучшение"],
  ["stable", "Без существенной динамики"],
  ["worsened", "Ухудшение"],
  ["follow_up", "Требуется контрольный визит"],
  ["referred", "Направлен к другому специалисту"],
  ["hospitalized", "Госпитализирован"],
  ["procedure_completed", "Процедура выполнена"],
  ["other", "Другой результат"],
].map(([value, label]) => ({ value, label }));
const CANCELLATION_REASONS = [
  ["client_request", "По просьбе клиента"],
  ["pet_recovered", "Питомцу стало лучше"],
  ["schedule_conflict", "Не подходит время"],
  ["transport", "Проблемы с транспортом"],
  ["financial", "Финансовая причина"],
  ["duplicate", "Дублирующая запись"],
  ["clinic_request", "По инициативе клиники"],
  ["doctor_unavailable", "Врач недоступен"],
  ["other", "Другая причина"],
].map(([value, label]) => ({ value, label }));
const NO_SHOW_REASONS = [
  ["forgot", "Клиент забыл о записи"],
  ["unreachable", "Не удалось связаться"],
  ["late", "Клиент существенно опоздал"],
  ["reason_unknown", "Причина неизвестна"],
  ["other", "Другая причина"],
].map(([value, label]) => ({ value, label }));
const VISIT_RESULT_CODES = new Set(VISIT_RESULTS.map((item) => item.value));
const CANCELLATION_REASON_CODES = new Set(
  CANCELLATION_REASONS.map((item) => item.value),
);
const NO_SHOW_REASON_CODES = new Set(NO_SHOW_REASONS.map((item) => item.value));
const TERMINAL_APPOINTMENT_STATUSES = new Set([
  "completed",
  "cancelled",
  "no_show",
]);
const SCHEDULE_INTERVAL_TYPES = new Set([
  "work",
  "on_call",
  "unavailable",
  "vacation",
  "sick_leave",
]);

function appointmentDate(value) {
  const date = new Date(String(value || ""));
  return Number.isNaN(date.getTime()) ? null : date;
}

async function getAppointment(req, appointmentId) {
  return db.get(
    `SELECT a.*, b.name AS branch_name, c.full_name, c.phone, p.alias AS pet_alias,
       p.type AS pet_type, p.breed AS pet_breed, COALESCE(da.name, a.doctor_name) AS resolved_doctor_name,
       r.name AS resource_name
     FROM clinic_appointments a
     JOIN clinic_branches b ON b.id = a.clinic_id
     LEFT JOIN clients c ON c.id = a.canonical_client_id
     LEFT JOIN pets p ON p.id = a.pet_id
     LEFT JOIN memberships dm ON dm.id = a.doctor_membership_id
     LEFT JOIN accounts da ON da.id = dm.account_id
     LEFT JOIN clinic_resources r ON r.id = a.resource_id
     WHERE a.id = ? AND a.subdomain = ?`,
    [Number(appointmentId), req.currentUser.subdomain],
  );
}

function toAppointmentDto(item) {
  return {
    id: item.id,
    branchId: item.clinic_id,
    branchName: item.branch_name,
    clientId: item.canonical_client_id,
    clientName: item.full_name || item.client_name,
    clientPhone: item.phone || "",
    petId: item.pet_id,
    petName: item.pet_alias || item.pet_name,
    petType: item.pet_type || "",
    petBreed: item.pet_breed || "",
    doctorId: item.doctor_membership_id,
    doctorName: item.resolved_doctor_name || item.doctor_name,
    appointmentAt: item.appointment_at,
    durationMinutes: Number(item.duration_minutes || 30),
    reasonId: item.reason_id || null,
    reason: item.reason || "",
    resourceId: item.resource_id || null,
    resourceName: item.resource_name || item.room || "",
    room: item.room || "",
    escorterName: item.escorter_name || "",
    referral: item.referral || "",
    notes: item.notes || "",
    status: item.status,
    channel: item.channel || "other",
    confirmationStatus: item.confirmation_status || "not_sent",
    cancellationNote: item.cancellation_note || "",
    cancellationReasonCode: item.cancellation_reason_code || "",
    visitResultCode: item.visit_result_code || "",
    visitResultNote: item.visit_result_note || "",
    startedAt: item.started_at,
    completedAt: item.completed_at,
    repeatOfAppointmentId: item.repeat_of_appointment_id || null,
    episodeId: item.episode_id || null,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  };
}

async function recordAppointmentMove(tx, req, existing, value) {
  const toBranch = await tx.get(
    "SELECT name FROM clinic_branches WHERE id = ? AND subdomain = ?",
    [value.branchId, req.currentUser.subdomain],
  );
  const toDoctor = value.doctorId
    ? await tx.get(
        `SELECT a.name FROM memberships m JOIN accounts a ON a.id = m.account_id
         WHERE m.id = ? AND m.clinic_id = ?`,
        [value.doctorId, req.currentUser.clinic_id],
      )
    : null;
  const toResource = value.resourceId
    ? await tx.get(
        "SELECT name FROM clinic_resources WHERE id = ? AND clinic_id = ?",
        [value.resourceId, req.currentUser.clinic_id],
      )
    : null;
  await tx.run(
    `INSERT INTO appointment_move_history
     (clinic_id, appointment_id, from_appointment_at, to_appointment_at,
      from_branch_id, to_branch_id, from_branch_name, to_branch_name,
      from_doctor_membership_id, to_doctor_membership_id, from_doctor_name, to_doctor_name,
      from_resource_id, to_resource_id, from_resource_name, to_resource_name,
      from_room, to_room, moved_by_account_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      req.currentUser.clinic_id,
      existing.id,
      existing.appointment_at,
      value.appointmentAt,
      existing.clinic_id,
      value.branchId,
      existing.branch_name || "",
      toBranch?.name || "",
      existing.doctor_membership_id,
      value.doctorId,
      existing.resolved_doctor_name || existing.doctor_name || "",
      toDoctor?.name || value.doctorName || "",
      existing.resource_id,
      value.resourceId,
      existing.resource_name || existing.room || "",
      toResource?.name || value.room || "",
      existing.room || "",
      value.room || "",
      req.currentUser.account_id,
    ],
  );
}

function appointmentWasMoved(existing, value) {
  return (
    new Date(existing.appointment_at).getTime() !==
      new Date(value.appointmentAt).getTime() ||
    Number(existing.clinic_id) !== Number(value.branchId) ||
    Number(existing.doctor_membership_id || 0) !== Number(value.doctorId || 0) ||
    Number(existing.resource_id || 0) !== Number(value.resourceId || 0) ||
    String(existing.room || "") !== String(value.room || "")
  );
}

async function validateAppointmentPayload(req, input, existing = null) {
  const clientId = Number(input.clientId ?? existing?.canonical_client_id);
  const petId = Number(input.petId ?? existing?.pet_id);
  const branchId = Number(input.branchId ?? existing?.clinic_id);
  const doctorId = Number(input.doctorId ?? existing?.doctor_membership_id);
  const reasonId = Number(input.reasonId ?? existing?.reason_id) || null;
  const resourceId = Number(input.resourceId ?? existing?.resource_id) || null;
  const startsAt = appointmentDate(
    input.appointmentAt ?? existing?.appointment_at,
  );
  let durationMinutes = Number(
    input.durationMinutes ?? existing?.duration_minutes ?? 30,
  );
  const reason = String(input.reason ?? existing?.reason ?? "")
    .trim()
    .slice(0, 240);
  const room = String(input.room ?? existing?.room ?? "")
    .trim()
    .slice(0, 80);
  const escorterName = String(
    input.escorterName ?? existing?.escorter_name ?? "",
  )
    .trim()
    .slice(0, 160);
  const referral = String(input.referral ?? existing?.referral ?? "")
    .trim()
    .slice(0, 500);
  const notes = String(input.notes ?? existing?.notes ?? "")
    .trim()
    .slice(0, 2000);
  const status = String(input.status ?? existing?.status ?? "planned");
  const channel = APPOINTMENT_CHANNELS.has(
    String(input.channel ?? existing?.channel),
  )
    ? String(input.channel ?? existing?.channel)
    : "other";
  const confirmationStatus = String(input.confirmationStatus ?? existing?.confirmation_status ?? "not_sent");

  const canKeepLegacyDoctor = Boolean(
    existing &&
    !doctorId &&
    existing.doctor_name &&
    ["completed", "cancelled", "no_show"].includes(String(existing.status)),
  );
  if (
    !clientId ||
    !petId ||
    !branchId ||
    (!doctorId && !canKeepLegacyDoctor) ||
    !startsAt ||
    !reason
  ) {
    return {
      error:
        "Заполните клиента, питомца, врача, филиал, дату, время и причину приема",
    };
  }
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 5 ||
    durationMinutes > 480
  ) {
    return { error: "Длительность приема должна быть от 5 до 480 минут" };
  }
  if (!APPOINTMENT_STATUSES.has(status))
    return { error: "Некорректный статус приема" };

  const [client, pet, branch, doctor, managedReason, resource] =
    await Promise.all([
      db.get(
        "SELECT id, full_name FROM clients WHERE id = ? AND clinic_id = ? AND status = 'active'",
        [clientId, req.currentUser.clinic_id],
      ),
      db.get(
        "SELECT id, alias, client_id FROM pets WHERE id = ? AND clinic_id = ? AND status = 'active'",
        [petId, req.currentUser.clinic_id],
      ),
      validateBranchAccess(req, branchId),
      canKeepLegacyDoctor
        ? Promise.resolve({ id: null, name: existing.doctor_name })
        : db.get(
            `SELECT m.id, a.name FROM memberships m JOIN accounts a ON a.id = m.account_id
         WHERE m.id = ? AND m.clinic_id = ? AND m.is_banned = 0 AND a.is_banned = 0
           AND EXISTS (
             SELECT 1 FROM membership_role_assignments mra
             JOIN clinic_roles cr ON cr.id = mra.role_id
             WHERE mra.membership_id = m.id AND cr.clinic_id = m.clinic_id
               AND cr.code IN ('owner', 'doctor') AND cr.status = 'active'
           )`,
            [doctorId, req.currentUser.clinic_id],
          ),
      reasonId
        ? db.get(
            "SELECT * FROM appointment_reasons WHERE id = ? AND clinic_id = ?",
            [reasonId, req.currentUser.clinic_id],
          )
        : Promise.resolve(null),
      resourceId
        ? db.get(
            "SELECT * FROM clinic_resources WHERE id = ? AND clinic_id = ? AND branch_id = ? AND status = 'active'",
            [resourceId, req.currentUser.clinic_id, branchId],
          )
        : Promise.resolve(null),
    ]);
  if (!client) return { error: "Клиент не найден или находится в архиве" };
  if (!pet || pet.client_id !== client.id)
    return {
      error: "Питомец не принадлежит выбранному клиенту или недоступен",
    };
  if (!branch) return { error: "Филиал недоступен" };
  if (!doctor) return { error: "Врач недоступен" };
  if (
    reasonId &&
    (!managedReason ||
      (managedReason.status !== "active" &&
        Number(existing?.reason_id) !== reasonId))
  )
    return { error: "Причина приема недоступна или находится в архиве" };
  if (resourceId && !resource)
    return { error: "Ресурс недоступен в выбранном филиале" };
  if (resource && resource.operational_status !== "available")
    return { error: "Выбранный ресурс временно недоступен" };
  if (managedReason) {
    const allowedDoctorIds = JSON.parse(
      managedReason.allowed_doctor_ids || "[]",
    ).map(Number);
    if (allowedDoctorIds.length && !allowedDoctorIds.includes(doctorId))
      return { error: "Выбранный врач недоступен для этой причины приема" };
    if (input.durationMinutes == null && !existing)
      durationMinutes = Number(managedReason.default_duration_minutes || 30);
    if (
      durationMinutes !== Number(managedReason.default_duration_minutes) &&
      !req.currentUser.permissions?.includes("appointments.update")
    ) {
      return {
        error:
          "Недостаточно прав для изменения стандартной длительности причины приема",
      };
    }
  }

  return {
    value: {
      clientId,
      petId,
      branchId,
      doctorId: doctor.id,
      doctorName: doctor.name,
      clientName: client.full_name,
      petName: pet.alias,
      appointmentAt: startsAt.toISOString(),
      durationMinutes,
      reasonId,
      reason: managedReason?.name || reason,
      resourceId,
      resourceName: resource?.name || room,
      room: resource?.name || room,
      escorterName,
      referral,
      notes,
      status,
      channel,
      confirmationStatus,
    },
  };
}

async function findAppointmentConflict(req, value, excludedId = 0) {
  if (["cancelled", "no_show"].includes(value.status)) return null;
  const endAt = new Date(
    new Date(value.appointmentAt).getTime() + value.durationMinutes * 60000,
  ).toISOString();
  const conflicts = await db.all(
    `SELECT id, doctor_membership_id, pet_id, clinic_id, resource_id, room, appointment_at, duration_minutes
     FROM clinic_appointments
     WHERE subdomain = ? AND id != ? AND status NOT IN ('cancelled', 'no_show')
       AND datetime(appointment_at) < datetime(?)
       AND datetime(appointment_at, '+' || COALESCE(duration_minutes, 30) || ' minutes') > datetime(?)
       AND (doctor_membership_id = ? OR pet_id = ? OR (resource_id IS NOT NULL AND resource_id = ?)
         OR (resource_id IS NULL AND clinic_id = ? AND trim(COALESCE(room, '')) != '' AND lower(room) = lower(?)))`,
    [
      req.currentUser.subdomain,
      Number(excludedId) || 0,
      endAt,
      value.appointmentAt,
      value.doctorId,
      value.petId,
      value.resourceId || 0,
      value.branchId,
      value.room,
    ],
  );
  if (!conflicts.length) return null;
  const directConflict = conflicts.find(
    (item) =>
      item.doctor_membership_id === value.doctorId ||
      item.pet_id === value.petId,
  );
  if (!directConflict && value.resourceId) {
    const selectedResource = await db.get(
      "SELECT capacity FROM clinic_resources WHERE id = ? AND clinic_id = ?",
      [value.resourceId, req.currentUser.clinic_id],
    );
    const resourceConflicts = conflicts.filter(
      (item) => item.resource_id === value.resourceId,
    );
    if (resourceConflicts.length < Number(selectedResource?.capacity || 1))
      return null;
  }
  const conflict = directConflict || conflicts[0];
  const resource =
    conflict.doctor_membership_id === value.doctorId
      ? "врача"
      : conflict.pet_id === value.petId
        ? "питомца"
        : "ресурса";
  return {
    id: conflict.id,
    error: `В это время уже есть запись для выбранного ${resource}`,
  };
}

async function findResourceScheduleConflict(req, value) {
  if (!value.resourceId || ["cancelled", "no_show"].includes(value.status))
    return null;
  const endAt = new Date(
    new Date(value.appointmentAt).getTime() + value.durationMinutes * 60000,
  ).toISOString();
  const interval = await db.get(
    `SELECT id, interval_type FROM resource_schedule_intervals
     WHERE clinic_id = ? AND resource_id = ?
       AND datetime(starts_at) < datetime(?) AND datetime(ends_at) > datetime(?)
     ORDER BY CASE interval_type WHEN 'maintenance' THEN 0 WHEN 'unavailable' THEN 1 ELSE 2 END LIMIT 1`,
    [req.currentUser.clinic_id, value.resourceId, endAt, value.appointmentAt],
  );
  if (!interval || interval.interval_type === "available") return null;
  return {
    id: interval.id,
    error:
      interval.interval_type === "maintenance"
        ? "На это время запланировано обслуживание ресурса"
        : "Ресурс недоступен в выбранное время",
  };
}

async function findScheduleConflict(req, value) {
  if (
    !value.doctorId ||
    ["cancelled", "no_show", "completed"].includes(value.status)
  )
    return null;
  const configured = await db.get(
    "SELECT id FROM doctor_schedule_intervals WHERE clinic_id = ? AND doctor_membership_id = ? LIMIT 1",
    [req.currentUser.clinic_id, value.doctorId],
  );
  if (!configured) return null;
  const endAt = new Date(
    new Date(value.appointmentAt).getTime() + value.durationMinutes * 60000,
  ).toISOString();
  const blocking = await db.get(
    `SELECT id, interval_type FROM doctor_schedule_intervals
     WHERE clinic_id = ? AND doctor_membership_id = ?
       AND interval_type NOT IN ('work', 'on_call')
       AND datetime(starts_at) < datetime(?) AND datetime(ends_at) > datetime(?) LIMIT 1`,
    [req.currentUser.clinic_id, value.doctorId, endAt, value.appointmentAt],
  );
  if (blocking)
    return {
      id: blocking.id,
      error: "Врач недоступен в выбранное время по графику",
    };
  const covering = await db.get(
    `SELECT id FROM doctor_schedule_intervals
     WHERE clinic_id = ? AND branch_id = ? AND doctor_membership_id = ?
       AND interval_type IN ('work', 'on_call')
       AND datetime(starts_at) <= datetime(?) AND datetime(ends_at) >= datetime(?) LIMIT 1`,
    [
      req.currentUser.clinic_id,
      value.branchId,
      value.doctorId,
      value.appointmentAt,
      endAt,
    ],
  );
  return covering
    ? null
    : {
        error:
          "Запись находится вне рабочего графика врача в выбранном филиале",
      };
}

async function validateScheduleOverride(req, value, input) {
  const conflict = await findScheduleConflict(req, value);
  if (!conflict) return { conflict: null, overrideReason: "" };
  if (input.overrideSchedule !== true) return { conflict, overrideReason: "" };
  if (!req.currentUser.permissions?.includes("appointments.override_schedule"))
    return {
      conflict: {
        error: "Недостаточно прав для записи вне графика",
        status: 403,
      },
      overrideReason: "",
    };
  const overrideReason = String(input.overrideReason || "")
    .trim()
    .slice(0, 500);
  if (overrideReason.length < 5)
    return {
      conflict: { error: "Укажите причину записи вне графика", status: 400 },
      overrideReason: "",
    };
  return { conflict: null, overrideReason, overriddenConflict: conflict };
}

function scheduleIntervalDto(item) {
  return {
    id: item.id,
    branchId: item.branch_id,
    doctorId: item.doctor_membership_id,
    doctorName: item.doctor_name || "",
    startsAt: item.starts_at,
    endsAt: item.ends_at,
    intervalType: item.interval_type,
    note: item.note || "",
  };
}

async function validateScheduleInterval(req, input) {
  const branchId = Number(input.branchId);
  const doctorId = Number(input.doctorId);
  const startsAt = appointmentDate(input.startsAt);
  const endsAt = appointmentDate(input.endsAt);
  const intervalType = String(input.intervalType || "work");
  const note = String(input.note || "")
    .trim()
    .slice(0, 500);
  if (!SCHEDULE_INTERVAL_TYPES.has(intervalType))
    return { error: "Некорректный тип интервала" };
  const maxDuration = ["vacation", "sick_leave", "unavailable"].includes(
    intervalType,
  )
    ? 370 * 86400000
    : 48 * 3600000;
  if (
    !branchId ||
    !doctorId ||
    !startsAt ||
    !endsAt ||
    endsAt <= startsAt ||
    endsAt.getTime() - startsAt.getTime() > maxDuration
  ) {
    return {
      error: ["vacation", "sick_leave", "unavailable"].includes(intervalType)
        ? "Укажите врача, филиал и корректный период не длиннее 370 дней"
        : "Укажите врача, филиал и корректный интервал не длиннее 48 часов",
    };
  }
  const [branch, doctor] = await Promise.all([
    validateBranchAccess(req, branchId),
    db.get(
      `SELECT m.id, a.name FROM memberships m JOIN accounts a ON a.id = m.account_id
       WHERE m.id = ? AND m.clinic_id = ? AND m.is_banned = 0 AND a.is_banned = 0
         AND EXISTS (
           SELECT 1 FROM membership_role_assignments mra
           JOIN clinic_roles cr ON cr.id = mra.role_id
           WHERE mra.membership_id = m.id AND cr.clinic_id = m.clinic_id
             AND cr.code IN ('owner', 'doctor') AND cr.status = 'active'
         )`,
      [doctorId, req.currentUser.clinic_id],
    ),
  ]);
  if (!branch) return { error: "Филиал недоступен" };
  if (!doctor) return { error: "Врач недоступен" };
  return {
    value: {
      branchId,
      doctorId,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      intervalType,
      note,
      doctorName: doctor.name,
    },
  };
}

async function findScheduleOverlap(req, value, excludedId = 0) {
  return db.get(
    `SELECT id FROM doctor_schedule_intervals WHERE clinic_id = ? AND doctor_membership_id = ? AND id != ?
     AND datetime(starts_at) < datetime(?) AND datetime(ends_at) > datetime(?) LIMIT 1`,
    [
      req.currentUser.clinic_id,
      value.doctorId,
      Number(excludedId) || 0,
      value.endsAt,
      value.startsAt,
    ],
  );
}

async function getImpactedScheduleAppointments(req, interval) {
  return db.all(
    `SELECT id, appointment_at AS appointmentAt, duration_minutes AS durationMinutes, reason
     FROM clinic_appointments
     WHERE subdomain = ? AND doctor_membership_id = ? AND status NOT IN ('completed', 'cancelled', 'no_show')
       AND datetime(appointment_at) >= datetime('now')
       AND datetime(appointment_at) < datetime(?)
       AND datetime(appointment_at, '+' || COALESCE(duration_minutes, 30) || ' minutes') > datetime(?)
     ORDER BY datetime(appointment_at) LIMIT 50`,
    [
      req.currentUser.subdomain,
      interval.doctor_membership_id,
      interval.ends_at,
      interval.starts_at,
    ],
  );
}

app.get(
  "/api/doctor-schedules",
  requirePermission("schedules.view"),
  async (req, res) => {
    const from = appointmentDate(req.query.from);
    const to = appointmentDate(req.query.to);
    const branchId = Number(req.query.branchId);
    if (
      !from ||
      !to ||
      to <= from ||
      to.getTime() - from.getTime() > 32 * 86400000 ||
      !branchId ||
      !(await validateBranchAccess(req, branchId))
    ) {
      return res
        .status(400)
        .json({ error: "Некорректный период или филиал графика" });
    }
    const [items, templates, conflicts] = await Promise.all([
      db.all(
        `SELECT s.*, a.name AS doctor_name FROM doctor_schedule_intervals s
       JOIN memberships m ON m.id = s.doctor_membership_id JOIN accounts a ON a.id = m.account_id
       WHERE s.clinic_id = ? AND s.branch_id = ? AND datetime(s.starts_at) < datetime(?) AND datetime(s.ends_at) > datetime(?)
       ORDER BY datetime(s.starts_at), a.name`,
        [
          req.currentUser.clinic_id,
          branchId,
          to.toISOString(),
          from.toISOString(),
        ],
      ),
      db.all(
        `SELECT id, name, start_time AS startTime, end_time AS endTime, interval_type AS intervalType, is_system AS isSystem
       FROM doctor_schedule_templates WHERE status = 'active' AND (clinic_id IS NULL OR clinic_id = ?) ORDER BY is_system DESC, name`,
        [req.currentUser.clinic_id],
      ),
      db.all(
        `SELECT a.id, a.doctor_membership_id AS doctorId, a.appointment_at AS appointmentAt,
         a.duration_minutes AS durationMinutes, a.reason
       FROM clinic_appointments a
       WHERE a.subdomain = ? AND a.clinic_id = ? AND a.doctor_membership_id IS NOT NULL
         AND a.status NOT IN ('completed', 'cancelled', 'no_show')
         AND datetime(a.appointment_at) >= datetime(?) AND datetime(a.appointment_at) < datetime(?)
         AND EXISTS (SELECT 1 FROM doctor_schedule_intervals configured WHERE configured.clinic_id = ? AND configured.doctor_membership_id = a.doctor_membership_id)
         AND NOT EXISTS (
           SELECT 1 FROM doctor_schedule_intervals covering
           WHERE covering.clinic_id = ? AND covering.branch_id = a.clinic_id
             AND covering.doctor_membership_id = a.doctor_membership_id
             AND covering.interval_type IN ('work', 'on_call')
             AND datetime(covering.starts_at) <= datetime(a.appointment_at)
             AND datetime(covering.ends_at) >= datetime(a.appointment_at, '+' || COALESCE(a.duration_minutes, 30) || ' minutes')
         )
       ORDER BY datetime(a.appointment_at)`,
        [
          req.currentUser.subdomain,
          branchId,
          from.toISOString(),
          to.toISOString(),
          req.currentUser.clinic_id,
          req.currentUser.clinic_id,
        ],
      ),
    ]);
    res.json({ items: items.map(scheduleIntervalDto), templates, conflicts });
  },
);

app.post(
  "/api/doctor-schedules",
  requirePermission("schedules.manage"),
  async (req, res) => {
    const parsed = await validateScheduleInterval(req, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const value = parsed.value;
    const overlap = await findScheduleOverlap(req, value);
    if (overlap)
      return res.status(409).json({
        error: "У врача уже есть интервал графика в это время",
        id: overlap.id,
      });
    const result = await db.run(
      `INSERT INTO doctor_schedule_intervals
     (clinic_id, branch_id, doctor_membership_id, starts_at, ends_at, interval_type, note, created_by_account_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.currentUser.clinic_id,
        value.branchId,
        value.doctorId,
        value.startsAt,
        value.endsAt,
        value.intervalType,
        value.note,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(
      req,
      "create",
      "doctor_schedule_interval",
      result.lastID,
      value,
    );
    res.status(201).json({
      interval: scheduleIntervalDto({
        id: result.lastID,
        branch_id: value.branchId,
        doctor_membership_id: value.doctorId,
        doctor_name: value.doctorName,
        starts_at: value.startsAt,
        ends_at: value.endsAt,
        interval_type: value.intervalType,
        note: value.note,
      }),
    });
  },
);

app.post(
  "/api/doctor-schedules/bulk",
  requirePermission("schedules.manage"),
  async (req, res) => {
    const doctorIds = Array.isArray(req.body.doctorIds)
      ? [...new Set(req.body.doctorIds.map(Number).filter(Number.isInteger))]
      : [];
    if (!doctorIds.length || doctorIds.length > 100)
      return res.status(400).json({ error: "Выберите от 1 до 100 врачей" });
    const values = [];
    for (const doctorId of doctorIds) {
      const parsed = await validateScheduleInterval(req, {
        ...req.body,
        doctorId,
      });
      if (parsed.error)
        return res.status(400).json({ error: parsed.error, doctorId });
      const overlap = await findScheduleOverlap(req, parsed.value);
      if (overlap)
        return res.status(409).json({
          error: `У врача ${parsed.value.doctorName} уже есть интервал графика в это время`,
          id: overlap.id,
          doctorId,
        });
      values.push(parsed.value);
    }
    const ids = await withTransaction(db, async () => {
      const createdIds = [];
      for (const value of values) {
        const result = await db.run(
          `INSERT INTO doctor_schedule_intervals
         (clinic_id, branch_id, doctor_membership_id, starts_at, ends_at, interval_type, note, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            req.currentUser.clinic_id,
            value.branchId,
            value.doctorId,
            value.startsAt,
            value.endsAt,
            value.intervalType,
            value.note,
            req.currentUser.account_id,
          ],
        );
        createdIds.push(result.lastID);
      }
      return createdIds;
    });
    await writeAudit(req, "bulk_create", "doctor_schedule_interval", null, {
      ids,
      doctorIds,
      startsAt: values[0].startsAt,
      endsAt: values[0].endsAt,
      intervalType: values[0].intervalType,
    });
    res.status(201).json({ created: ids.length, ids });
  },
);

app.post(
  "/api/doctor-schedules/pattern",
  requirePermission("schedules.manage"),
  async (req, res) => {
    const doctorIds = Array.isArray(req.body.doctorIds)
      ? [...new Set(req.body.doctorIds.map(Number).filter(Number.isInteger))]
      : [];
    const intervals = Array.isArray(req.body.intervals) ? req.body.intervals : [];
    if (!doctorIds.length || doctorIds.length > 100)
      return res.status(400).json({ error: "Выберите от 1 до 100 врачей" });
    if (!intervals.length || doctorIds.length * intervals.length > 1000)
      return res.status(400).json({
        error: "Цикл должен создать от 1 до 1000 смен за одно применение",
      });

    const values = [];
    for (const doctorId of doctorIds) {
      const requested = [];
      for (const interval of intervals) {
        const parsed = await validateScheduleInterval(req, {
          ...req.body,
          ...interval,
          doctorId,
        });
        if (parsed.error)
          return res.status(400).json({ error: parsed.error, doctorId });
        const overlap = await findScheduleOverlap(req, parsed.value);
        if (overlap)
          return res.status(409).json({
            error: `У врача ${parsed.value.doctorName} уже есть график в выбранном периоде`,
            id: overlap.id,
            doctorId,
          });
        if (
          requested.some(
            (item) =>
              new Date(item.startsAt) < new Date(parsed.value.endsAt) &&
              new Date(item.endsAt) > new Date(parsed.value.startsAt),
          )
        )
          return res.status(400).json({
            error: `Цикл содержит пересекающиеся смены врача ${parsed.value.doctorName}`,
            doctorId,
          });
        requested.push(parsed.value);
        values.push(parsed.value);
      }
    }

    const ids = await withTransaction(db, async () => {
      const createdIds = [];
      for (const value of values) {
        const result = await db.run(
          `INSERT INTO doctor_schedule_intervals
           (clinic_id, branch_id, doctor_membership_id, starts_at, ends_at, interval_type, note, created_by_account_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            req.currentUser.clinic_id,
            value.branchId,
            value.doctorId,
            value.startsAt,
            value.endsAt,
            value.intervalType,
            value.note,
            req.currentUser.account_id,
          ],
        );
        createdIds.push(result.lastID);
      }
      return createdIds;
    });
    await writeAudit(req, "apply_pattern", "doctor_schedule", null, {
      ids,
      doctorIds,
      branchId: values[0].branchId,
      intervalType: values[0].intervalType,
      startsAt: values[0].startsAt,
      endsAt: values.at(-1).endsAt,
      created: ids.length,
    });
    res.status(201).json({ created: ids.length, ids });
  },
);

app.put(
  "/api/doctor-schedules/:id",
  requirePermission("schedules.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM doctor_schedule_intervals WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res.status(404).json({ error: "Интервал графика не найден" });
    const parsed = await validateScheduleInterval(req, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const value = parsed.value;
    const overlap = await findScheduleOverlap(req, value, existing.id);
    if (overlap)
      return res.status(409).json({
        error: "У врача уже есть интервал графика в это время",
        id: overlap.id,
      });
    const materiallyChanged =
      existing.branch_id !== value.branchId ||
      existing.doctor_membership_id !== value.doctorId ||
      existing.starts_at !== value.startsAt ||
      existing.ends_at !== value.endsAt ||
      existing.interval_type !== value.intervalType;
    const impactedAppointments = materiallyChanged
      ? await getImpactedScheduleAppointments(req, existing)
      : [];
    if (impactedAppointments.length && req.body.confirmImpact !== true) {
      return res.status(409).json({
        error: "Изменение затрагивает будущие приемы",
        requiresConfirmation: true,
        impactedAppointments,
      });
    }
    await db.run(
      `UPDATE doctor_schedule_intervals SET branch_id = ?, doctor_membership_id = ?, starts_at = ?, ends_at = ?,
       interval_type = ?, note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ?`,
      [
        value.branchId,
        value.doctorId,
        value.startsAt,
        value.endsAt,
        value.intervalType,
        value.note,
        existing.id,
        req.currentUser.clinic_id,
      ],
    );
    await writeAudit(req, "update", "doctor_schedule_interval", existing.id, {
      before: scheduleIntervalDto(existing),
      after: value,
      impactedAppointmentIds: impactedAppointments.map((item) => item.id),
    });
    res.json({
      interval: scheduleIntervalDto({
        id: existing.id,
        branch_id: value.branchId,
        doctor_membership_id: value.doctorId,
        doctor_name: value.doctorName,
        starts_at: value.startsAt,
        ends_at: value.endsAt,
        interval_type: value.intervalType,
        note: value.note,
      }),
      impactedAppointments: impactedAppointments.length,
    });
  },
);

app.delete(
  "/api/doctor-schedules/:id",
  requirePermission("schedules.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM doctor_schedule_intervals WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res.status(404).json({ error: "Интервал графика не найден" });
    const impactedAppointments = await getImpactedScheduleAppointments(
      req,
      existing,
    );
    if (impactedAppointments.length && req.query.confirmImpact !== "true") {
      return res.status(409).json({
        error: "Удаление затрагивает будущие приемы",
        requiresConfirmation: true,
        impactedAppointments,
      });
    }
    await db.run("DELETE FROM doctor_schedule_intervals WHERE id = ?", [
      existing.id,
    ]);
    await writeAudit(req, "delete", "doctor_schedule_interval", existing.id, {
      doctorId: existing.doctor_membership_id,
      startsAt: existing.starts_at,
      impactedAppointmentIds: impactedAppointments.map((item) => item.id),
    });
    res.json({
      success: true,
      impactedAppointments: impactedAppointments.length,
    });
  },
);

app.post(
  "/api/doctor-schedule-templates",
  requirePermission("schedules.manage"),
  async (req, res) => {
    const name = String(req.body.name || "")
      .trim()
      .slice(0, 120);
    const startTime = String(req.body.startTime || "");
    const endTime = String(req.body.endTime || "");
    const intervalType = String(req.body.intervalType || "work");
    if (
      !name ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) ||
      !SCHEDULE_INTERVAL_TYPES.has(intervalType)
    ) {
      return res
        .status(400)
        .json({ error: "Заполните название, корректное время и тип шаблона" });
    }
    const result = await db.run(
      `INSERT INTO doctor_schedule_templates (clinic_id, name, start_time, end_time, interval_type, created_by_account_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
      [
        req.currentUser.clinic_id,
        name,
        startTime,
        endTime,
        intervalType,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "create", "doctor_schedule_template", result.lastID, {
      name,
      startTime,
      endTime,
      intervalType,
    });
    res.status(201).json({
      template: {
        id: result.lastID,
        name,
        startTime,
        endTime,
        intervalType,
        isSystem: 0,
      },
    });
  },
);

app.put(
  "/api/doctor-schedule-templates/:id",
  requirePermission("schedules.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM doctor_schedule_templates WHERE id = ? AND clinic_id = ? AND is_system = 0",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res
        .status(404)
        .json({ error: "Пользовательский шаблон не найден" });
    const name = String(req.body.name || "")
      .trim()
      .slice(0, 120);
    const startTime = String(req.body.startTime || "");
    const endTime = String(req.body.endTime || "");
    const intervalType = String(req.body.intervalType || "work");
    if (
      !name ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime) ||
      !SCHEDULE_INTERVAL_TYPES.has(intervalType)
    ) {
      return res
        .status(400)
        .json({ error: "Заполните название, корректное время и тип шаблона" });
    }
    await db.run(
      "UPDATE doctor_schedule_templates SET name = ?, start_time = ?, end_time = ?, interval_type = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [name, startTime, endTime, intervalType, existing.id],
    );
    await writeAudit(req, "update", "doctor_schedule_template", existing.id, {
      name,
      startTime,
      endTime,
      intervalType,
    });
    res.json({
      template: {
        id: existing.id,
        name,
        startTime,
        endTime,
        intervalType,
        isSystem: 0,
      },
    });
  },
);

app.delete(
  "/api/doctor-schedule-templates/:id",
  requirePermission("schedules.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM doctor_schedule_templates WHERE id = ? AND clinic_id = ? AND is_system = 0",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res
        .status(404)
        .json({ error: "Пользовательский шаблон не найден" });
    await db.run(
      "UPDATE doctor_schedule_templates SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [existing.id],
    );
    await writeAudit(req, "archive", "doctor_schedule_template", existing.id, {
      name: existing.name,
    });
    res.json({ success: true });
  },
);

async function copySchedulePeriod(req, res, days) {
  const sourceFrom = appointmentDate(req.body.sourceFrom);
  const targetFrom = appointmentDate(req.body.targetFrom);
  const branchId = Number(req.body.branchId);
  const doctorIds = Array.isArray(req.body.doctorIds)
    ? [...new Set(req.body.doctorIds.map(Number).filter(Number.isInteger))]
    : [];
  if (
    !sourceFrom ||
    !targetFrom ||
    !branchId ||
    !(await validateBranchAccess(req, branchId))
  )
    return res.status(400).json({ error: "Некорректный период или филиал" });
  const shift = targetFrom.getTime() - sourceFrom.getTime();
  if (!shift || Math.abs(shift) > 370 * 86400000)
    return res
      .status(400)
      .json({ error: "Периоды для копирования выбраны некорректно" });
  const sourceTo = new Date(sourceFrom.getTime() + days * 86400000);
  const targetTo = new Date(targetFrom.getTime() + days * 86400000);
  const doctorClause = doctorIds.length
    ? ` AND doctor_membership_id IN (${doctorIds.map(() => "?").join(",")})`
    : "";
  const source = await db.all(
    `SELECT * FROM doctor_schedule_intervals WHERE clinic_id = ? AND branch_id = ?
     AND datetime(starts_at) >= datetime(?) AND datetime(starts_at) < datetime(?) ${doctorClause}`,
    [
      req.currentUser.clinic_id,
      branchId,
      sourceFrom.toISOString(),
      sourceTo.toISOString(),
      ...doctorIds,
    ],
  );
  const target = await db.all(
    `SELECT * FROM doctor_schedule_intervals WHERE clinic_id = ? AND branch_id = ?
     AND datetime(starts_at) >= datetime(?) AND datetime(starts_at) < datetime(?) ${doctorClause}`,
    [
      req.currentUser.clinic_id,
      branchId,
      targetFrom.toISOString(),
      targetTo.toISOString(),
      ...doctorIds,
    ],
  );
  if (
    req.body.clearTarget === true &&
    target.length &&
    req.body.confirmClear !== true
  ) {
    const impactedGroups = await Promise.all(
      target.map((item) => getImpactedScheduleAppointments(req, item)),
    );
    const impactedAppointments = [
      ...new Map(impactedGroups.flat().map((item) => [item.id, item])).values(),
    ];
    return res.status(409).json({
      error: "Целевая неделя содержит интервалы",
      requiresClearConfirmation: true,
      targetIntervals: target.length,
      impactedAppointments,
    });
  }
  const created = await withTransaction(db, async () => {
    if (req.body.clearTarget === true && target.length) {
      await db.run(
        `DELETE FROM doctor_schedule_intervals WHERE clinic_id = ? AND branch_id = ?
         AND datetime(starts_at) >= datetime(?) AND datetime(starts_at) < datetime(?) ${doctorClause}`,
        [
          req.currentUser.clinic_id,
          branchId,
          targetFrom.toISOString(),
          targetTo.toISOString(),
          ...doctorIds,
        ],
      );
    }
    let created = 0;
    for (const item of source) {
      const startsAt = new Date(
        new Date(item.starts_at).getTime() + shift,
      ).toISOString();
      const endsAt = new Date(
        new Date(item.ends_at).getTime() + shift,
      ).toISOString();
      const overlap = await db.get(
        `SELECT id FROM doctor_schedule_intervals WHERE clinic_id = ? AND doctor_membership_id = ?
         AND datetime(starts_at) < datetime(?) AND datetime(ends_at) > datetime(?) LIMIT 1`,
        [
          req.currentUser.clinic_id,
          item.doctor_membership_id,
          endsAt,
          startsAt,
        ],
      );
      if (overlap) continue;
      await db.run(
        `INSERT INTO doctor_schedule_intervals
         (clinic_id, branch_id, doctor_membership_id, starts_at, ends_at, interval_type, note, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.currentUser.clinic_id,
          branchId,
          item.doctor_membership_id,
          startsAt,
          endsAt,
          item.interval_type,
          item.note,
          req.currentUser.account_id,
        ],
      );
      created += 1;
    }
    return created;
  });
  const action = days === 1 ? "copy_day" : "copy_week";
  await writeAudit(req, action, "doctor_schedule", branchId, {
    sourceFrom: sourceFrom.toISOString(),
    targetFrom: targetFrom.toISOString(),
    doctorIds,
    clearTarget: req.body.clearTarget === true,
    removed: req.body.clearTarget === true ? target.length : 0,
    created,
  });
  return res.json({
    created,
    removed: req.body.clearTarget === true ? target.length : 0,
  });
}

app.post(
  "/api/doctor-schedules/copy-day",
  requirePermission("schedules.manage"),
  (req, res) => copySchedulePeriod(req, res, 1),
);
app.post(
  "/api/doctor-schedules/copy-week",
  requirePermission("schedules.manage"),
  (req, res) => copySchedulePeriod(req, res, 7),
);

app.get(
  "/api/appointments/options",
  requirePermission("appointments.view"),
  async (req, res) => {
    const [branches, doctors, clients, reasons, resources, clinicPreferences] = await Promise.all([
      db.all(
        "SELECT id, name, city, address FROM clinic_branches WHERE subdomain = ? AND status = 'active' ORDER BY name",
        [req.currentUser.subdomain],
      ),
      db.all(
        `SELECT m.id, a.name FROM memberships m JOIN accounts a ON a.id = m.account_id
       WHERE m.clinic_id = ? AND m.is_banned = 0 AND a.is_banned = 0
         AND EXISTS (
           SELECT 1 FROM membership_role_assignments mra
           JOIN clinic_roles cr ON cr.id = mra.role_id
           WHERE mra.membership_id = m.id AND cr.clinic_id = m.clinic_id
             AND cr.code IN ('owner', 'doctor') AND cr.status = 'active'
         )
       ORDER BY a.name`,
        [req.currentUser.clinic_id],
      ),
      db.all(
        `SELECT c.id, c.full_name AS fullName, c.phone, c.primary_branch_id AS primaryBranchId,
         COALESCE(json_group_array(json_object('id', p.id, 'alias', p.alias, 'type', p.type, 'breed', p.breed)) FILTER (WHERE p.id IS NOT NULL), '[]') AS petsJson
       FROM clients c LEFT JOIN pets p ON p.client_id = c.id AND p.status = 'active'
       WHERE c.clinic_id = ? AND c.status = 'active'
       GROUP BY c.id ORDER BY c.full_name LIMIT 500`,
        [req.currentUser.clinic_id],
      ),
      db.all(
        "SELECT * FROM appointment_reasons WHERE clinic_id = ? AND status = 'active' ORDER BY sort_order, name",
        [req.currentUser.clinic_id],
      ),
      db.all(
        "SELECT id, branch_id AS branchId, name, resource_type AS resourceType, capacity, operational_status AS operationalStatus FROM clinic_resources WHERE clinic_id = ? AND status = 'active' ORDER BY sort_order, name",
        [req.currentUser.clinic_id],
      ),
      db.get(
        "SELECT auto_cancel_on_decline AS autoCancelOnDecline, show_confirmation_indicators AS showConfirmationIndicators, color_by_reason AS colorByReason FROM clinics WHERE id = ?",
        [req.currentUser.clinic_id],
      ),
    ]);
    res.json({
      branches,
      doctors,
      clients: clients.map((client) => ({
        ...client,
        pets: JSON.parse(client.petsJson),
        petsJson: undefined,
      })),
      reasons: reasons.map(appointmentReasonDto),
      resources,
      visitResults: VISIT_RESULTS,
      cancellationReasons: CANCELLATION_REASONS,
      noShowReasons: NO_SHOW_REASONS,
      preferences: clinicPreferences || {
        autoCancelOnDecline: false,
        showConfirmationIndicators: true,
        colorByReason: false,
      },
    });
  },
);

app.get(
  "/api/appointments",
  requirePermission("appointments.view"),
  async (req, res) => {
    const from =
      appointmentDate(req.query.from) ||
      new Date(new Date().setHours(0, 0, 0, 0));
    const to =
      appointmentDate(req.query.to) || new Date(from.getTime() + 31 * 86400000);
    if (to <= from || to.getTime() - from.getTime() > 370 * 86400000)
      return res.status(400).json({ error: "Некорректный диапазон календаря" });
    const where = [
      "a.subdomain = ?",
      "datetime(a.appointment_at) >= datetime(?)",
      "datetime(a.appointment_at) < datetime(?)",
    ];
    const params = [
      req.currentUser.subdomain,
      from.toISOString(),
      to.toISOString(),
    ];
    if (req.query.branchId) {
      where.push("a.clinic_id = ?");
      params.push(Number(req.query.branchId));
    }
    if (req.query.doctorId) {
      where.push("a.doctor_membership_id = ?");
      params.push(Number(req.query.doctorId));
    }
    if (req.query.resourceId) {
      where.push("a.resource_id = ?");
      params.push(Number(req.query.resourceId));
    }
    if (req.query.petId) {
      where.push("a.pet_id = ?");
      params.push(Number(req.query.petId));
    }
    if (req.query.archived === "1") {
      where.push("a.status = 'cancelled'");
    } else if (req.query.hideCancelled === "1") {
      where.push("a.status != 'cancelled'");
    } else if (
      req.query.status &&
      APPOINTMENT_STATUSES.has(String(req.query.status))
    ) {
      where.push("a.status = ?");
      params.push(String(req.query.status));
    }
    if (req.query.query) {
      const smart = buildSmartCondition(
        ["c.full_name", "COALESCE(a.client_name, '')", "p.alias", "COALESCE(a.pet_name, '')", "COALESCE(da.name, '')", "COALESCE(a.doctor_name, '')", "a.reason", "a.room", "CAST(a.id AS TEXT)"],
        String(req.query.query).trim(),
      );
      where.push(`(${smart.sql})`);
      params.push(...smart.params);
    }
    const items = await db.all(
      `SELECT a.*, b.name AS branch_name, c.full_name, c.phone, p.alias AS pet_alias, p.type AS pet_type, p.breed AS pet_breed,
       COALESCE(da.name, a.doctor_name) AS resolved_doctor_name, r.name AS resource_name
     FROM clinic_appointments a JOIN clinic_branches b ON b.id = a.clinic_id
     LEFT JOIN clients c ON c.id = a.canonical_client_id LEFT JOIN pets p ON p.id = a.pet_id
     LEFT JOIN memberships dm ON dm.id = a.doctor_membership_id LEFT JOIN accounts da ON da.id = dm.account_id
     LEFT JOIN clinic_resources r ON r.id = a.resource_id
     WHERE ${where.join(" AND ")} ORDER BY datetime(a.appointment_at), a.id`,
      params,
    );
    res.json({ items: items.map(toAppointmentDto), total: items.length });
  },
);

app.get(
  "/api/appointments/:id",
  requirePermission("appointments.view"),
  async (req, res) => {
    const appointment = await getAppointment(req, req.params.id);
    if (!appointment) return res.status(404).json({ error: "Прием не найден" });
    res.json({ appointment: toAppointmentDto(appointment) });
  },
);

app.post(
  "/api/appointments",
  requirePermission("appointments.create"),
  async (req, res) => {
    const parsed = await validateAppointmentPayload(req, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    if (TERMINAL_APPOINTMENT_STATUSES.has(parsed.value.status))
      return res.status(400).json({
        error: "Новая запись не может быть сразу завершена, отменена или отмечена неявкой",
      });
    const scheduleCheck = await validateScheduleOverride(
      req,
      parsed.value,
      req.body,
    );
    if (scheduleCheck.conflict)
      return res
        .status(scheduleCheck.conflict.status || 409)
        .json(scheduleCheck.conflict);
    const resourceScheduleConflict = await findResourceScheduleConflict(
      req,
      parsed.value,
    );
    if (resourceScheduleConflict)
      return res.status(409).json(resourceScheduleConflict);
    const conflict = await findAppointmentConflict(req, parsed.value);
    if (conflict) return res.status(409).json(conflict);
    const value = parsed.value;
    const result = await db.run(
      `INSERT INTO clinic_appointments
     (subdomain, clinic_id, canonical_client_id, pet_id, doctor_membership_id, doctor_name, client_name, pet_name,
      appointment_at, duration_minutes, reason_id, reason, resource_id, room, escorter_name, referral, notes, status, channel, confirmation_status, amount, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, CURRENT_TIMESTAMP)`,
      [
        req.currentUser.subdomain,
        value.branchId,
        value.clientId,
        value.petId,
        value.doctorId,
        value.doctorName,
        value.clientName,
        value.petName,
        value.appointmentAt,
        value.durationMinutes,
        value.reasonId,
        value.reason,
        value.resourceId,
        value.room,
        value.escorterName,
        value.referral,
        value.notes,
        value.status,
        value.channel,
        value.confirmationStatus,
      ],
    );
    await writeAudit(req, "create", "appointment", result.lastID, {
      clientId: value.clientId,
      petId: value.petId,
      appointmentAt: value.appointmentAt,
    });
    if (scheduleCheck.overrideReason)
      await writeAudit(req, "override_schedule", "appointment", result.lastID, {
        reason: scheduleCheck.overrideReason,
        appointmentAt: value.appointmentAt,
        doctorId: value.doctorId,
        branchId: value.branchId,
        conflict: scheduleCheck.overriddenConflict?.error,
      });
    res.status(201).json({
      appointment: toAppointmentDto(await getAppointment(req, result.lastID)),
    });
  },
);

app.post(
  "/api/appointments/:id/repeat",
  requirePermission("appointments.create"),
  async (req, res) => {
    const source = await getAppointment(req, req.params.id);
    if (!source) return res.status(404).json({ error: "Прием не найден" });
    if (source.status !== "completed")
      return res.status(400).json({
        error: "Повторный визит можно создать только из завершенного приема",
      });
    if (!source.doctor_membership_id)
      return res.status(400).json({
        error: "Для исторической записи без связанного врача создайте прием вручную",
      });

    const repeatReason = await db.get(
      `SELECT id, name, default_duration_minutes FROM appointment_reasons
       WHERE clinic_id = ? AND code = 'follow_up' AND status = 'active'`,
      [req.currentUser.clinic_id],
    );
    if (!repeatReason)
      return res.status(400).json({
        error: "Активируйте нативную причину «Повторный прием» в настройках",
      });

    const parsed = await validateAppointmentPayload(req, {
      clientId: source.canonical_client_id,
      petId: source.pet_id,
      doctorId: source.doctor_membership_id,
      branchId: source.clinic_id,
      appointmentAt: req.body.appointmentAt,
      durationMinutes: Number(repeatReason.default_duration_minutes || 30),
      reasonId: repeatReason.id,
      reason: repeatReason.name,
      resourceId: null,
      room: "",
      escorterName: source.escorter_name || "",
      referral: source.referral || "",
      notes: "",
      status: "planned",
      channel: source.channel || "other",
      confirmationStatus: "not_sent",
    });
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const scheduleCheck = await validateScheduleOverride(
      req,
      parsed.value,
      req.body,
    );
    if (scheduleCheck.conflict)
      return res
        .status(scheduleCheck.conflict.status || 409)
        .json(scheduleCheck.conflict);
    const conflict = await findAppointmentConflict(req, parsed.value);
    if (conflict) return res.status(409).json(conflict);

    const value = parsed.value;
    const result = await db.run(
      `INSERT INTO clinic_appointments
       (subdomain, clinic_id, canonical_client_id, pet_id, doctor_membership_id, doctor_name, client_name, pet_name,
        appointment_at, duration_minutes, reason_id, reason, resource_id, room, escorter_name, referral, notes,
        status, channel, confirmation_status, amount, repeat_of_appointment_id, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, CURRENT_TIMESTAMP)`,
      [
        req.currentUser.subdomain,
        value.branchId,
        value.clientId,
        value.petId,
        value.doctorId,
        value.doctorName,
        value.clientName,
        value.petName,
        value.appointmentAt,
        value.durationMinutes,
        value.reasonId,
        value.reason,
        value.resourceId,
        value.room,
        value.escorterName,
        value.referral,
        value.notes,
        value.status,
        value.channel,
        value.confirmationStatus,
        source.id,
      ],
    );
    await writeAudit(req, "create_repeat", "appointment", result.lastID, {
      sourceAppointmentId: source.id,
      appointmentAt: value.appointmentAt,
      clientId: value.clientId,
      petId: value.petId,
    });
    res.status(201).json({
      appointment: toAppointmentDto(await getAppointment(req, result.lastID)),
    });
  },
);

app.put(
  "/api/appointments/:id",
  requirePermission("appointments.update"),
  async (req, res) => {
    const existing = await getAppointment(req, req.params.id);
    if (!existing) return res.status(404).json({ error: "Прием не найден" });
    if (
      existing.status === "completed" &&
      !req.currentUser.permissions?.includes("appointments.edit_completed")
    ) {
      return res.status(403).json({
        error: "Недостаточно прав для изменения завершенного приема",
        permission: "appointments.edit_completed",
      });
    }
    const parsed = await validateAppointmentPayload(req, req.body, existing);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    if (
      parsed.value.status !== existing.status &&
      TERMINAL_APPOINTMENT_STATUSES.has(parsed.value.status)
    )
      return res.status(400).json({
        error:
          "Завершение, отмена и неявка оформляются через смену статуса с указанием результата или причины",
      });
    const scheduleCheck = await validateScheduleOverride(
      req,
      parsed.value,
      req.body,
    );
    if (scheduleCheck.conflict)
      return res
        .status(scheduleCheck.conflict.status || 409)
        .json(scheduleCheck.conflict);
    const resourceScheduleConflict = await findResourceScheduleConflict(
      req,
      parsed.value,
    );
    if (resourceScheduleConflict)
      return res.status(409).json(resourceScheduleConflict);
    const conflict = await findAppointmentConflict(
      req,
      parsed.value,
      existing.id,
    );
    if (conflict) return res.status(409).json(conflict);
    const value = parsed.value;
    const moved = appointmentWasMoved(existing, value);
    await withTransaction(db, async (tx) => {
      await tx.run(
        `UPDATE clinic_appointments SET clinic_id = ?, canonical_client_id = ?, pet_id = ?, doctor_membership_id = ?, doctor_name = ?,
         client_name = ?, pet_name = ?, appointment_at = ?, duration_minutes = ?, reason_id = ?, reason = ?, resource_id = ?, room = ?, escorter_name = ?, referral = ?, notes = ?, status = ?, channel = ?, confirmation_status = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND subdomain = ?`,
        [
          value.branchId,
          value.clientId,
          value.petId,
          value.doctorId,
          value.doctorName,
          value.clientName,
          value.petName,
          value.appointmentAt,
          value.durationMinutes,
          value.reasonId,
          value.reason,
          value.resourceId,
          value.room,
          value.escorterName,
          value.referral,
          value.notes,
          value.status,
          value.channel,
          value.confirmationStatus,
          existing.id,
          req.currentUser.subdomain,
        ],
      );
      if (moved) await recordAppointmentMove(tx, req, existing, value);
    });
    await writeAudit(req, "update", "appointment", existing.id, {
      appointmentAt: value.appointmentAt,
      status: value.status,
    });
    if (moved)
      await writeAudit(req, "move", "appointment", existing.id, {
        from: existing.appointment_at,
        to: value.appointmentAt,
        fromBranchId: existing.clinic_id,
        toBranchId: value.branchId,
        fromDoctorId: existing.doctor_membership_id,
        toDoctorId: value.doctorId,
      });
    if (scheduleCheck.overrideReason)
      await writeAudit(req, "override_schedule", "appointment", existing.id, {
        reason: scheduleCheck.overrideReason,
        appointmentAt: value.appointmentAt,
        doctorId: value.doctorId,
        branchId: value.branchId,
        conflict: scheduleCheck.overriddenConflict?.error,
      });
    res.json({
      appointment: toAppointmentDto(await getAppointment(req, existing.id)),
    });
  },
);

app.post(
  "/api/appointments/:id/move",
  requirePermission("appointments.move"),
  async (req, res) => {
    const existing = await getAppointment(req, req.params.id);
    if (!existing) return res.status(404).json({ error: "Прием не найден" });
    const parsed = await validateAppointmentPayload(
      req,
      { ...existing, ...req.body },
      existing,
    );
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const scheduleCheck = await validateScheduleOverride(
      req,
      parsed.value,
      req.body,
    );
    if (scheduleCheck.conflict)
      return res
        .status(scheduleCheck.conflict.status || 409)
        .json(scheduleCheck.conflict);
    const resourceScheduleConflict = await findResourceScheduleConflict(
      req,
      parsed.value,
    );
    if (resourceScheduleConflict)
      return res.status(409).json(resourceScheduleConflict);
    const conflict = await findAppointmentConflict(
      req,
      parsed.value,
      existing.id,
    );
    if (conflict) return res.status(409).json(conflict);
    await withTransaction(db, async (tx) => {
      await tx.run(
        `UPDATE clinic_appointments SET appointment_at = ?, duration_minutes = ?, clinic_id = ?, doctor_membership_id = ?, doctor_name = ?, resource_id = ?, room = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND subdomain = ?`,
        [
          parsed.value.appointmentAt,
          parsed.value.durationMinutes,
          parsed.value.branchId,
          parsed.value.doctorId,
          parsed.value.doctorName,
          parsed.value.resourceId,
          parsed.value.room,
          existing.id,
          req.currentUser.subdomain,
        ],
      );
      await recordAppointmentMove(tx, req, existing, parsed.value);
    });
    await writeAudit(req, "move", "appointment", existing.id, {
      from: existing.appointment_at,
      to: parsed.value.appointmentAt,
    });
    if (scheduleCheck.overrideReason)
      await writeAudit(req, "override_schedule", "appointment", existing.id, {
        reason: scheduleCheck.overrideReason,
        appointmentAt: parsed.value.appointmentAt,
        doctorId: parsed.value.doctorId,
        branchId: parsed.value.branchId,
        conflict: scheduleCheck.overriddenConflict?.error,
      });
    res.json({
      appointment: toAppointmentDto(await getAppointment(req, existing.id)),
    });
  },
);

app.get(
  "/api/appointments/:id/moves",
  requirePermission("appointments.view"),
  async (req, res) => {
    const appointment = await getAppointment(req, req.params.id);
    if (!appointment) return res.status(404).json({ error: "Прием не найден" });
    const items = await db.all(
      `SELECT h.id, h.from_appointment_at AS fromAppointmentAt,
         h.to_appointment_at AS toAppointmentAt,
         h.from_branch_id AS fromBranchId, h.to_branch_id AS toBranchId,
         h.from_branch_name AS fromBranchName, h.to_branch_name AS toBranchName,
         h.from_doctor_membership_id AS fromDoctorId,
         h.to_doctor_membership_id AS toDoctorId,
         h.from_doctor_name AS fromDoctorName, h.to_doctor_name AS toDoctorName,
         h.from_resource_id AS fromResourceId, h.to_resource_id AS toResourceId,
         h.from_resource_name AS fromResourceName, h.to_resource_name AS toResourceName,
         h.from_room AS fromRoom, h.to_room AS toRoom,
         h.created_at AS createdAt, a.name AS movedByName
       FROM appointment_move_history h
       LEFT JOIN accounts a ON a.id = h.moved_by_account_id
       WHERE h.clinic_id = ? AND h.appointment_id = ?
       ORDER BY datetime(h.created_at) DESC, h.id DESC`,
      [req.currentUser.clinic_id, appointment.id],
    );
    res.json({ items });
  },
);

app.patch(
  "/api/appointments/:id/confirmation",
  requirePermission("appointments.update"),
  async (req, res) => {
    const appointment = await getAppointment(req, req.params.id);
    if (!appointment) return res.status(404).json({ error: "Прием не найден" });
    
    const confirmationStatus = String(req.body.confirmationStatus || "not_sent");
    const allowedStatuses = ["not_sent", "sent", "delivered", "confirmed", "declined", "failed"];
    if (!allowedStatuses.includes(confirmationStatus)) {
      return res.status(400).json({ error: "Некорректный статус подтверждения" });
    }

    // Auto cancel logic if declined, auto confirm planned visits when confirmed
    let newStatus = appointment.status;
    if (confirmationStatus === "confirmed" && newStatus === "planned") {
      newStatus = "confirmed";
    }
    if (confirmationStatus === "declined" && req.body.autoCancel) {
      if (!req.currentUser.permissions?.includes("appointments.cancel")) {
        return res.status(403).json({ error: "Нет прав на отмену приема" });
      }
      if (newStatus !== "completed" && newStatus !== "cancelled") {
        newStatus = "cancelled";
      }
    }

    await db.run(
      "UPDATE clinic_appointments SET confirmation_status = ?, status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [confirmationStatus, newStatus, appointment.id]
    );

    await writeAudit(
      req,
      "update",
      "appointment",
      appointment.id,
      { confirmationStatus, status: newStatus }
    );

    res.json({
      appointment: toAppointmentDto(await getAppointment(req, appointment.id)),
    });
  },
);

app.post(
  "/api/appointments/:id/status",
  requireClinicUser,
  async (req, res) => {
    const appointment = await getAppointment(req, req.params.id);
    if (!appointment) return res.status(404).json({ error: "Прием не найден" });
    const status = String(req.body.status || "");
    if (!APPOINTMENT_STATUSES.has(status))
      return res.status(400).json({ error: "Некорректный статус приема" });
    const requiredPermission =
      status === "cancelled" || status === "no_show"
        ? "appointments.cancel"
        : status === "in_progress"
          ? "appointments.start"
          : status === "completed"
            ? "appointments.complete"
            : "appointments.update";
    if (!req.currentUser.permissions?.includes(requiredPermission))
      return res.status(403).json({
        error: "Недостаточно прав для изменения статуса приема",
        permission: requiredPermission,
      });
    const cancellationNote = ["cancelled", "no_show"].includes(status)
      ? String(req.body.note || "")
          .trim()
          .slice(0, 500)
      : "";
    const visitResultCode =
      status === "completed" ? String(req.body.resultCode || "") : "";
    const visitResultNote =
      status === "completed"
        ? String(req.body.note || "")
            .trim()
            .slice(0, 1000)
        : "";
    const cancellationReasonCode = ["cancelled", "no_show"].includes(status)
      ? String(req.body.reasonCode || "")
      : "";
    if (status === "completed" && !VISIT_RESULT_CODES.has(visitResultCode))
      return res
        .status(400)
        .json({ error: "Укажите структурированный результат приема" });
    if (
      status === "cancelled" &&
      !CANCELLATION_REASON_CODES.has(cancellationReasonCode)
    )
      return res.status(400).json({ error: "Укажите причину отмены" });
    if (
      status === "no_show" &&
      !NO_SHOW_REASON_CODES.has(cancellationReasonCode)
    )
      return res.status(400).json({ error: "Укажите причину неявки" });
    await db.run(
      `UPDATE clinic_appointments SET status = ?, cancellation_note = ?, cancellation_reason_code = ?,
       visit_result_code = ?, visit_result_note = ?,
       started_at = CASE WHEN ? = 'in_progress' THEN COALESCE(started_at, CURRENT_TIMESTAMP) ELSE started_at END,
       completed_at = CASE WHEN ? = 'completed' THEN COALESCE(completed_at, CURRENT_TIMESTAMP) ELSE completed_at END,
       updated_at = CURRENT_TIMESTAMP WHERE id = ? AND subdomain = ?`,
      [
        status,
        cancellationNote,
        cancellationReasonCode,
        visitResultCode,
        visitResultNote,
        status,
        status,
        appointment.id,
        req.currentUser.subdomain,
      ],
    );
    await reconcileFollowUpsForAppointment(db, {
      clinicId: req.currentUser.clinic_id,
      subdomain: req.currentUser.subdomain,
      appointmentId: appointment.id,
      status,
      actorAccountId: req.currentUser.account_id,
      reason: cancellationNote || visitResultNote,
    });
    await syncClinicalEpisodeStatus(db, appointment.id, status);
    if (status === "completed") {
      const record = await db.get(
        "SELECT * FROM medical_records WHERE admission_id = ? AND clinic_id = ?",
        [appointment.id, req.currentUser.clinic_id],
      );
      if (record && record.status !== "completed") {
        await createMedicalRecordVersion(
          req,
          { ...record, status: "completed" },
          "Завершение медицинской записи",
        );
        await db.run(
          "UPDATE medical_records SET status = 'completed', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [record.id],
        );
        await documentSignatureService.createVersion({
          clinicId: req.currentUser.clinic_id,
          sourceType: "medical_record",
          sourceId: record.id,
          accountId: req.currentUser.account_id,
        });
        await writeAudit(req, "complete", "medical_record", record.id, {
          appointmentId: appointment.id,
        });
      }
    }
    await writeAudit(req, "status", "appointment", appointment.id, {
      episodeId: appointment.episode_id || undefined,
      status,
      resultCode: visitResultCode || undefined,
      reasonCode: cancellationReasonCode || undefined,
      note: visitResultNote || cancellationNote || undefined,
    });
    res.json({
      appointment: toAppointmentDto(await getAppointment(req, appointment.id)),
    });
  },
);

const MEDICAL_TEMPLATE_TARGETS = new Set([
  "complaint",
  "description",
  "diagnosis",
  "recommendation",
]);
const MEDICAL_ITEM_TYPES = new Set([
  "diagnosis",
  "prescription",
  "procedure",
  "medication",
]);
const MEDICAL_RECORD_TYPES = new Set([
  "consultation",
  "procedure",
  "diagnostic",
  "laboratory",
  "surgery",
  "vaccination",
  "other",
]);

async function getPetClinicalSummary(clinicId, petId, permissions = []) {
  const pet = await db.get(
    `SELECT p.id, p.alias, p.type, p.breed, p.sex, p.birthday, p.weight,
       p.chip_number AS chipNumber,
       p.status, p.updated_at AS updatedAt, c.id AS clientId, c.full_name AS clientName
     FROM pets p
     JOIN clients c ON c.id = p.client_id AND c.clinic_id = p.clinic_id
     WHERE p.id = ? AND p.clinic_id = ?`,
    [Number(petId), Number(clinicId)],
  );
  if (!pet) return null;
  const laboratoryReports =
    permissions.includes("laboratory.view") ?
    await db.all(
      `SELECT rp.id, ot.test_name_snapshot testName, rp.verified_at verifiedAt,
         (SELECT COUNT(*) FROM laboratory_results r WHERE r.clinic_id=rp.clinic_id AND r.report_id=rp.id) totalCount,
         (SELECT COUNT(*) FROM laboratory_results r WHERE r.clinic_id=rp.clinic_id AND r.report_id=rp.id AND r.flag LIKE 'critical%') criticalCount,
         (SELECT COUNT(*) FROM laboratory_results r WHERE r.clinic_id=rp.clinic_id AND r.report_id=rp.id AND r.flag LIKE 'abnormal%') abnormalCount
       FROM laboratory_reports rp
       JOIN laboratory_order_tests ot ON ot.id=rp.order_test_id AND ot.clinic_id=rp.clinic_id
       JOIN laboratory_orders o ON o.id=ot.order_id AND o.clinic_id=rp.clinic_id
       WHERE rp.clinic_id=? AND o.pet_id=? AND rp.status='final'
       ORDER BY datetime(rp.verified_at) DESC, datetime(rp.created_at) DESC LIMIT 3`,
      [Number(clinicId), pet.id],
    )
    : [];

  const [recordedWeights, conditions, prescriptions, vaccinations] =
    await Promise.all([
      db.all(
        `SELECT id, weight, created_at AS recordedAt
         FROM medical_records
         WHERE clinic_id = ? AND pet_id = ? AND weight IS NOT NULL AND weight > 0
         ORDER BY datetime(created_at) DESC, id DESC
         LIMIT 12`,
        [clinicId, pet.id],
      ),
      db.all(
        `SELECT id, condition_type AS conditionType, name, details, updated_at AS updatedAt
         FROM pet_medical_conditions
         WHERE clinic_id = ? AND pet_id = ? AND status = 'active'
         ORDER BY condition_type, name`,
        [clinicId, pet.id],
      ),
      db.all(
        `SELECT mi.id, mi.item_type AS itemType, mi.name, mi.details, mi.dosage,
           mi.frequency, mi.duration, mi.created_at AS createdAt,
           mr.id AS medicalRecordId, mr.doctor_name AS doctorName
         FROM medical_record_items mi
         JOIN medical_records mr ON mr.id = mi.medical_record_id
         WHERE mi.clinic_id = ? AND mr.clinic_id = ? AND mr.pet_id = ?
           AND mi.status = 'active' AND mi.item_type IN ('prescription', 'medication')
         ORDER BY datetime(mi.created_at) DESC, mi.id DESC
         LIMIT 12`,
        [clinicId, clinicId, pet.id],
      ),
      db.all(
        `SELECT v.id, vc.name AS vaccineName, vc.disease,
           v.administered_at AS administeredAt, v.next_due_at AS nextDueAt,
           v.scheme, v.reactions
         FROM vaccination_records v
         JOIN vaccine_catalog vc ON vc.id = v.vaccine_id AND vc.clinic_id = v.clinic_id
         WHERE v.clinic_id = ? AND v.pet_id = ? AND COALESCE(v.status, 'active') != 'cancelled'
         ORDER BY datetime(v.administered_at) DESC, v.id DESC
         LIMIT 12`,
        [clinicId, pet.id],
      ),
    ]);

  const weights = recordedWeights.map((item) => ({
    id: item.id,
    weight: Number(item.weight),
    recordedAt: item.recordedAt,
    source: "medical_record",
  }));
  if (!weights.length && pet.weight != null && Number(pet.weight) > 0) {
    weights.push({
      id: null,
      weight: Number(pet.weight),
      recordedAt: pet.updatedAt,
      source: "pet_card",
    });
  }

  const summary = {
    pet: {
      id: pet.id,
      alias: pet.alias,
      type: pet.type,
      breed: pet.breed,
      sex: pet.sex,
      birthday: pet.birthday,
      chipNumber: pet.chipNumber,
      status: pet.status,
      clientId: pet.clientId,
      clientName: pet.clientName,
    },
    weights,
    conditions,
    prescriptions,
    vaccinations,
  };
  if (laboratoryReports.length)
    summary.laboratory = laboratoryReports.map((item) => ({
      id: item.id,
      testName: item.testName,
      verifiedAt: item.verifiedAt,
      totalCount: Number(item.totalCount),
      criticalCount: Number(item.criticalCount),
      abnormalCount: Number(item.abnormalCount),
    }));
  return summary;
}

function medicalRecordSnapshot(record) {
  return JSON.stringify({
    complaint: record.complaint || "",
    diagnosis: record.diagnosis || "",
    description: record.description || "",
    recommendation: record.recommendation || "",
    weight: record.weight ?? null,
    temperature: record.temperature ?? null,
    recordType: record.record_type || "consultation",
    status: record.status || "draft",
  });
}

async function createMedicalRecordVersion(req, record, changeNote = "") {
  const current = await db.get(
    "SELECT COALESCE(MAX(version), 0) AS version FROM medical_record_versions WHERE medical_record_id = ?",
    [record.id],
  );
  await db.run(
    `INSERT INTO medical_record_versions (clinic_id, medical_record_id, version, snapshot_json, change_note, created_by_account_id) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      req.currentUser.clinic_id,
      record.id,
      Number(current?.version || 0) + 1,
      medicalRecordSnapshot(record),
      String(changeNote || "").slice(0, 500),
      req.currentUser.account_id,
    ],
  );
}

app.get(
  "/api/medical-record-templates",
  requirePermission("medical_records.view"),
  async (req, res) => {
    const target = String(req.query.target || "");
    const whereTarget = MEDICAL_TEMPLATE_TARGETS.has(target)
      ? "AND target = ?"
      : "";
    const params = MEDICAL_TEMPLATE_TARGETS.has(target)
      ? [req.currentUser.clinic_id, target]
      : [req.currentUser.clinic_id];
    const items = await db.all(
      `SELECT id, title, target, content, is_system AS isSystem, status, created_at AS createdAt, updated_at AS updatedAt
     FROM medical_record_templates
     WHERE status = 'active' AND (clinic_id IS NULL OR clinic_id = ?) ${whereTarget}
     ORDER BY is_system DESC, target, title`,
      params,
    );
    res.json({ items });
  },
);

app.post(
  "/api/medical-record-templates",
  requirePermission("medical_templates.manage"),
  async (req, res) => {
    const title = String(req.body.title || "")
      .trim()
      .slice(0, 120);
    const target = String(req.body.target || "");
    const content = sanitizeClinicalHtml(req.body.content);
    if (!title || !content || !MEDICAL_TEMPLATE_TARGETS.has(target))
      return res.status(400).json({
        error:
          "\u0417\u0430\u043f\u043e\u043b\u043d\u0438\u0442\u0435 \u043d\u0430\u0437\u0432\u0430\u043d\u0438\u0435, \u0440\u0430\u0437\u0434\u0435\u043b \u0438 \u0442\u0435\u043a\u0441\u0442 \u0448\u0430\u0431\u043b\u043e\u043d\u0430",
      });
    const result = await db.run(
      `INSERT INTO medical_record_templates (clinic_id, title, target, content, created_by_account_id)
     VALUES (?, ?, ?, ?, ?)`,
      [
        req.currentUser.clinic_id,
        title,
        target,
        content,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "create", "medical_record_template", result.lastID, {
      title,
      target,
    });
    res.status(201).json({
      id: result.lastID,
      title,
      target,
      content,
      isSystem: 0,
      status: "active",
    });
  },
);

app.put(
  "/api/medical-record-templates/:id",
  requirePermission("medical_templates.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM medical_record_templates WHERE id = ? AND clinic_id = ? AND is_system = 0 AND status = 'active'",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res.status(404).json({
        error:
          "\u041f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c\u0441\u043a\u0438\u0439 \u0448\u0430\u0431\u043b\u043e\u043d \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d",
      });
    const title = String(req.body.title || "")
      .trim()
      .slice(0, 120);
    const target = String(req.body.target || "");
    const content = String(req.body.content || "")
      .trim()
      .slice(0, 12000);
    if (!title || !content || !MEDICAL_TEMPLATE_TARGETS.has(target))
      return res.status(400).json({
        error:
          "\u0417\u0430\u043f\u043e\u043b\u043d\u0438\u0442\u0435 \u043d\u0430\u0437\u0432\u0430\u043d\u0438\u0435, \u0440\u0430\u0437\u0434\u0435\u043b \u0438 \u0442\u0435\u043a\u0441\u0442 \u0448\u0430\u0431\u043b\u043e\u043d\u0430",
      });
    await db.run(
      "UPDATE medical_record_templates SET title = ?, target = ?, content = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [title, target, content, existing.id],
    );
    await writeAudit(req, "update", "medical_record_template", existing.id, {
      title,
      target,
    });
    res.json({
      id: existing.id,
      title,
      target,
      content,
      isSystem: 0,
      status: "active",
    });
  },
);

app.delete(
  "/api/medical-record-templates/:id",
  requirePermission("medical_templates.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM medical_record_templates WHERE id = ? AND clinic_id = ? AND is_system = 0 AND status = 'active'",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing)
      return res.status(404).json({
        error:
          "\u041f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044c\u0441\u043a\u0438\u0439 \u0448\u0430\u0431\u043b\u043e\u043d \u043d\u0435 \u043d\u0430\u0439\u0434\u0435\u043d",
      });
    await db.run(
      "UPDATE medical_record_templates SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [existing.id],
    );
    await writeAudit(req, "archive", "medical_record_template", existing.id, {
      title: existing.title,
    });
    res.json({ success: true });
  },
);

app.post(
  "/api/appointments/:id/start",
  requirePermission("appointments.start"),
  async (req, res) => {
    const appointment = await getAppointment(req, req.params.id);
    if (!appointment) return res.status(404).json({ error: "Прием не найден" });
    if (["cancelled", "no_show", "completed"].includes(appointment.status))
      return res.status(409).json({ error: "Этот прием нельзя запустить" });
    await db.run(
      "UPDATE clinic_appointments SET status = 'in_progress', started_at = COALESCE(started_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [appointment.id],
    );
    let record = await db.get(
      "SELECT id FROM medical_records WHERE admission_id = ? AND clinic_id = ?",
      [appointment.id, req.currentUser.clinic_id],
    );
    if (!record) {
      const result = await db.run(
        `INSERT INTO medical_records (clinic_id, client_id, pet_id, admission_id, doctor_name, complaint, status, author_account_id)
       VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)`,
        [
          req.currentUser.clinic_id,
          appointment.canonical_client_id,
          appointment.pet_id,
          appointment.id,
          appointment.resolved_doctor_name,
          "",
          req.currentUser.account_id,
        ],
      );
      record = { id: result.lastID };
    }
    await writeAudit(req, "start", "appointment", appointment.id, {
      medicalRecordId: record.id,
      episodeId: appointment.episode_id || undefined,
    });
    res.json({
      appointment: toAppointmentDto(await getAppointment(req, appointment.id)),
      medicalRecordId: record.id,
    });
  },
);

app.get(
  "/api/appointments/:id/workspace",
  requirePermission("medical_records.view"),
  async (req, res) => {
    const appointment = await getAppointment(req, req.params.id);
    if (!appointment) return res.status(404).json({ error: "Прием не найден" });
    const medicalRecord = await db.get(
      `SELECT id, complaint, diagnosis, description, recommendation, weight, temperature, status,
       record_type AS recordType, completed_at AS completedAt, created_at AS createdAt, updated_at AS updatedAt
     FROM medical_records WHERE admission_id = ? AND clinic_id = ?`,
      [appointment.id, req.currentUser.clinic_id],
    );
    const clinicalSummary = await getPetClinicalSummary(
      req.currentUser.clinic_id,
      appointment.pet_id,
      req.currentUser.permissions || [],
    );
    res.json({
      appointment: toAppointmentDto(appointment),
      medicalRecord,
      clinicalSummary,
    });
  },
);

app.put(
  "/api/appointments/:id/workspace",
  requirePermission("medical_records.write"),
  async (req, res) => {
    const appointment = await getAppointment(req, req.params.id);
    if (!appointment) return res.status(404).json({ error: "Прием не найден" });
    const fields = {
      complaint: sanitizeClinicalHtml(req.body.complaint),
      diagnosis: sanitizeClinicalHtml(req.body.diagnosis),
      description: sanitizeClinicalHtml(req.body.description),
      recommendation: sanitizeClinicalHtml(req.body.recommendation),
      weight:
        req.body.weight === "" || req.body.weight == null
          ? null
          : Number(req.body.weight),
      temperature:
        req.body.temperature === "" || req.body.temperature == null
          ? null
          : Number(req.body.temperature),
      recordType: MEDICAL_RECORD_TYPES.has(String(req.body.recordType))
        ? String(req.body.recordType)
        : "consultation",
    };
    if (
      (fields.weight != null &&
        (!Number.isFinite(fields.weight) || fields.weight < 0)) ||
      (fields.temperature != null &&
        (!Number.isFinite(fields.temperature) ||
          fields.temperature < 20 ||
          fields.temperature > 50))
    ) {
      return res.status(400).json({ error: "Проверьте вес и температуру" });
    }
    let existing = await db.get(
      "SELECT * FROM medical_records WHERE admission_id = ? AND clinic_id = ?",
      [appointment.id, req.currentUser.clinic_id],
    );
    if (!existing) {
      const result = await db.run(
        `INSERT INTO medical_records (clinic_id, client_id, pet_id, admission_id, doctor_name, complaint, status, author_account_id)
       VALUES (?, ?, ?, ?, ?, '', 'draft', ?)`,
        [
          req.currentUser.clinic_id,
          appointment.canonical_client_id,
          appointment.pet_id,
          appointment.id,
          appointment.resolved_doctor_name,
          req.currentUser.account_id,
        ],
      );
      existing = { id: result.lastID };
    }
    if (existing.status === "completed")
      return res.status(409).json({
        error:
          "Завершённую медицинскую запись нельзя изменять. Добавьте дополнение.",
      });
    await createMedicalRecordVersion(
      req,
      existing,
      "Автосохранение предыдущей редакции",
    );
    await db.run(
      `UPDATE medical_records SET complaint = ?, diagnosis = ?, description = ?, recommendation = ?, weight = ?, temperature = ?, record_type = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND clinic_id = ?`,
      [
        fields.complaint,
        fields.diagnosis,
        fields.description,
        fields.recommendation,
        fields.weight,
        fields.temperature,
        fields.recordType,
        existing.id,
        req.currentUser.clinic_id,
      ],
    );
    await writeAudit(req, "update", "medical_record", existing.id, {
      appointmentId: appointment.id,
    });
    res.json({ success: true, medicalRecordId: existing.id });
  },
);

const TASK_TYPES = new Set(["task", "call"]);
const TASK_PRIORITIES = new Set(["low", "normal", "high", "urgent"]);
const TASK_STATUSES = new Set(["new", "in_progress", "completed", "cancelled"]);

async function getClinicTask(req, id) {
  return db.get(
    `SELECT t.*, assignee.name AS assignee_name, creator.name AS creator_name,
       c.full_name AS client_name, p.alias AS pet_name, ap.appointment_at,
       mr.diagnosis AS medical_record_diagnosis
     FROM clinic_tasks t
     LEFT JOIN memberships am ON am.id = t.assignee_membership_id
     LEFT JOIN accounts assignee ON assignee.id = am.account_id
     LEFT JOIN accounts creator ON creator.id = t.created_by_account_id
     LEFT JOIN clients c ON c.id = t.client_id
     LEFT JOIN pets p ON p.id = t.pet_id
     LEFT JOIN clinic_appointments ap ON ap.id = t.appointment_id
     LEFT JOIN medical_records mr ON mr.id = t.medical_record_id
     WHERE t.id = ? AND t.clinic_id = ?`,
    [Number(id), req.currentUser.clinic_id],
  );
}

function taskDto(item, permissions = []) {
  const canViewClients = permissions.includes("clients.view");
  const canViewPets = permissions.includes("pets.view");
  const canViewAppointments = permissions.includes("appointments.view");
  const canViewMedicalRecords = permissions.includes("medical_records.view");
  return {
    id: item.id,
    taskType: item.task_type,
    title: item.title,
    description: item.description || "",
    priority: item.priority,
    status: item.status,
    assigneeId: item.assignee_membership_id,
    assigneeName: item.assignee_name || "",
    dueAt: item.due_at,
    clientId: canViewClients ? item.client_id : null,
    clientName: canViewClients ? item.client_name || "" : "",
    petId: canViewPets ? item.pet_id : null,
    petName: canViewPets ? item.pet_name || "" : "",
    appointmentId: canViewAppointments ? item.appointment_id : null,
    appointmentAt: canViewAppointments ? item.appointment_at : null,
    medicalRecordId: canViewMedicalRecords ? item.medical_record_id : null,
    medicalRecordDiagnosis: canViewMedicalRecords
      ? item.medical_record_diagnosis || ""
      : "",
    creatorName: item.creator_name || "",
    completedAt: item.completed_at,
    createdAt: item.created_at,
    updatedAt: item.updated_at,
  };
}

async function validateTaskPayload(req, input, existing = null) {
  const taskType = String(input.taskType ?? existing?.task_type ?? "task");
  const title = String(input.title ?? existing?.title ?? "").trim().slice(0, 240);
  const description = String(input.description ?? existing?.description ?? "")
    .trim()
    .slice(0, 4000);
  const priority = String(input.priority ?? existing?.priority ?? "normal");
  const assigneeId = Number(
    input.assigneeId ?? existing?.assignee_membership_id,
  );
  const dueDate = new Date(String(input.dueAt ?? existing?.due_at ?? ""));
  let clientId = Object.prototype.hasOwnProperty.call(input, "clientId")
    ? Number(input.clientId) || null
    : existing?.client_id || null;
  let petId = Object.prototype.hasOwnProperty.call(input, "petId")
    ? Number(input.petId) || null
    : existing?.pet_id || null;
  const appointmentId = Object.prototype.hasOwnProperty.call(input, "appointmentId")
    ? Number(input.appointmentId) || null
    : existing?.appointment_id || null;
  const medicalRecordId = Object.prototype.hasOwnProperty.call(input, "medicalRecordId")
    ? Number(input.medicalRecordId) || null
    : existing?.medical_record_id || null;

  if (!TASK_TYPES.has(taskType) || !TASK_PRIORITIES.has(priority))
    return { error: "Некорректный тип или приоритет задачи" };
  if (!title || !assigneeId || Number.isNaN(dueDate.getTime()))
    return { error: "Укажите название, ответственного и срок" };
  if (taskType === "call" && !clientId)
    return { error: "Для поручения «Перезвонить» выберите клиента" };

  const [assignee, client, pet, appointment, medicalRecord] = await Promise.all([
    db.get(
      `SELECT m.id FROM memberships m JOIN accounts a ON a.id = m.account_id
       WHERE m.id = ? AND m.clinic_id = ? AND m.is_banned = 0 AND a.is_banned = 0
         AND EXISTS (
           SELECT 1 FROM membership_role_assignments mra
           JOIN clinic_roles cr ON cr.id = mra.role_id
           WHERE mra.membership_id = m.id AND cr.clinic_id = m.clinic_id
             AND cr.status = 'active'
         )`,
      [assigneeId, req.currentUser.clinic_id],
    ),
    clientId
      ? db.get("SELECT id FROM clients WHERE id = ? AND clinic_id = ?", [
          clientId,
          req.currentUser.clinic_id,
        ])
      : null,
    petId
      ? db.get("SELECT id, client_id FROM pets WHERE id = ? AND clinic_id = ?", [
          petId,
          req.currentUser.clinic_id,
        ])
      : null,
    appointmentId
      ? db.get(
          `SELECT id, canonical_client_id AS clientId, pet_id AS petId
           FROM clinic_appointments WHERE id = ? AND subdomain = ?`,
          [appointmentId, req.currentUser.subdomain],
        )
      : null,
    medicalRecordId
      ? db.get(
          `SELECT id, client_id AS clientId, pet_id AS petId, admission_id AS appointmentId
           FROM medical_records WHERE id = ? AND clinic_id = ?`,
          [medicalRecordId, req.currentUser.clinic_id],
        )
      : null,
  ]);
  if (!assignee) return { error: "Ответственный сотрудник недоступен" };
  if (clientId && !client) return { error: "Клиент недоступен" };
  if (petId && (!pet || (clientId && pet.client_id !== clientId)))
    return { error: "Питомец недоступен или не принадлежит клиенту" };
  if (appointmentId && !appointment) return { error: "Прием недоступен" };
  if (medicalRecordId && !medicalRecord)
    return { error: "Медицинская запись недоступна" };

  const context = medicalRecord || appointment;
  if (context) {
    if (clientId && context.clientId !== clientId)
      return { error: "Связанный клиент не соответствует записи" };
    if (petId && context.petId !== petId)
      return { error: "Связанный питомец не соответствует записи" };
    clientId ||= context.clientId;
    petId ||= context.petId;
  }
  if (medicalRecord && appointmentId && medicalRecord.appointmentId !== appointmentId)
    return { error: "Медкарта не относится к выбранному приему" };

  return {
    value: {
      taskType,
      title,
      description,
      priority,
      assigneeId,
      dueAt: dueDate.toISOString(),
      clientId,
      petId,
      appointmentId: appointmentId || medicalRecord?.appointmentId || null,
      medicalRecordId,
    },
  };
}

async function recordTaskHistory(req, taskId, action, fromStatus, toStatus, note = "") {
  await db.run(
    `INSERT INTO clinic_task_history
     (clinic_id, task_id, action, from_status, to_status, note, actor_account_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      req.currentUser.clinic_id,
      taskId,
      action,
      fromStatus || "",
      toStatus || "",
      String(note || "").trim().slice(0, 1000),
      req.currentUser.account_id,
    ],
  );
}

app.get(
  "/api/tasks/options",
  requirePermission("tasks.view"),
  async (req, res) => {
    const assignees = await db.all(
      `SELECT m.id, a.name, m.role FROM memberships m
       JOIN accounts a ON a.id = m.account_id
       WHERE m.clinic_id = ? AND m.is_banned = 0 AND a.is_banned = 0
         AND EXISTS (
           SELECT 1 FROM membership_role_assignments mra
           JOIN clinic_roles cr ON cr.id = mra.role_id
           WHERE mra.membership_id = m.id AND cr.clinic_id = m.clinic_id
             AND cr.status = 'active'
         )
       ORDER BY a.name`,
      [req.currentUser.clinic_id],
    );
    res.json({
      assignees,
      currentMembershipId: req.currentUser.membership_id,
    });
  },
);

app.get(
  "/api/tasks/context-options",
  requirePermission("tasks.view"),
  async (req, res) => {
    const permissions = req.currentUser.permissions || [];
    const canViewClients = permissions.includes("clients.view");
    const canViewPets = permissions.includes("pets.view");
    const canViewAppointments = permissions.includes("appointments.view");
    const query = String(req.query.query || "").trim();
    const clientId = Number(req.query.clientId) || null;

    let clients = [];
    if (canViewClients) {
      if (query) {
        const smart = buildSmartCondition(["c.full_name", "COALESCE(c.phone, '')"], query);
        clients = await db.all(
          `SELECT c.id, c.full_name AS name, COALESCE(c.phone, '') AS phone
           FROM clients c
           WHERE c.clinic_id = ? AND (${smart.sql})
           ORDER BY c.full_name
           LIMIT 20`,
          [req.currentUser.clinic_id, ...smart.params],
        );
      } else {
        clients = await db.all(
          `SELECT c.id, c.full_name AS name, COALESCE(c.phone, '') AS phone
           FROM clients c
           WHERE c.clinic_id = ?
           ORDER BY c.id DESC
           LIMIT 20`,
          [req.currentUser.clinic_id],
        );
      }
    }

    let pets = [];
    if (canViewPets && clientId) {
      pets = await db.all(
        `SELECT p.id, p.alias AS name, COALESCE(p.type, '') AS species, p.client_id AS clientId
         FROM pets p
         WHERE p.clinic_id = ? AND p.client_id = ?
         ORDER BY p.alias`,
        [req.currentUser.clinic_id, clientId],
      );
    }

    let appointments = [];
    if (canViewAppointments && clientId) {
      appointments = await db.all(
        `SELECT ap.id, ap.appointment_at AS appointmentAt, COALESCE(ap.reason, '') AS reason,
                ap.pet_id AS petId, COALESCE(p.alias, '') AS petName, ap.status
         FROM clinic_appointments ap
         LEFT JOIN pets p ON p.id = ap.pet_id
         WHERE ap.subdomain = ? AND ap.canonical_client_id = ?
         ORDER BY datetime(ap.appointment_at) DESC
         LIMIT 15`,
        [req.currentUser.subdomain, clientId],
      );
    }

    res.json({ clients, pets, appointments });
  },
);

app.get(
  "/api/tasks",
  requirePermission("tasks.view"),
  async (req, res) => {
    const baseWhere = ["t.clinic_id = ?"];
    const baseParams = [req.currentUser.clinic_id];
    const scope = String(req.query.scope || "all");
    if (scope === "mine") {
      baseWhere.push("t.assignee_membership_id = ?");
      baseParams.push(req.currentUser.membership_id);
    } else if (scope === "created") {
      baseWhere.push("t.created_by_account_id = ?");
      baseParams.push(req.currentUser.account_id);
    } else if (scope !== "all") {
      return res.status(400).json({ error: "Некорректная область поручений" });
    }
    if (req.query.taskType && TASK_TYPES.has(String(req.query.taskType))) {
      baseWhere.push("t.task_type = ?");
      baseParams.push(String(req.query.taskType));
    }
    if (req.query.priority && TASK_PRIORITIES.has(String(req.query.priority))) {
      baseWhere.push("t.priority = ?");
      baseParams.push(String(req.query.priority));
    }
    if (req.query.assigneeId) {
      baseWhere.push("t.assignee_membership_id = ?");
      baseParams.push(Number(req.query.assigneeId));
    }
    if (req.query.clientId) {
      baseWhere.push("t.client_id = ?");
      baseParams.push(Number(req.query.clientId));
    }
    if (req.query.appointmentId) {
      baseWhere.push("t.appointment_id = ?");
      baseParams.push(Number(req.query.appointmentId));
    }
    if (req.query.medicalRecordId) {
      baseWhere.push("t.medical_record_id = ?");
      baseParams.push(Number(req.query.medicalRecordId));
    }
    if (req.query.query) {
      const smart = buildSmartCondition(
        ["t.title", "t.description", "COALESCE(c.full_name, '')", "COALESCE(p.alias, '')", "CAST(t.id AS TEXT)"],
        String(req.query.query).trim(),
      );
      baseWhere.push(`(${smart.sql})`);
      baseParams.push(...smart.params);
    }
    const where = [...baseWhere];
    const params = [...baseParams];
    const status = String(req.query.status || "active");
    if (status === "active") where.push("t.status IN ('new', 'in_progress')");
    else if (TASK_STATUSES.has(status)) {
      where.push("t.status = ?");
      params.push(status);
    } else if (status !== "all") {
      return res.status(400).json({ error: "Некорректный статус поручений" });
    }
    const clinic = await db.get("SELECT timezone FROM clinics WHERE id = ?", [
      req.currentUser.clinic_id,
    ]);
    const now = new Date();
    const { start, end } = clinicDayRange(clinic?.timezone || "Europe/Moscow", now);
    const due = String(req.query.due || "all");
    if (due === "overdue") {
      where.push("datetime(t.due_at) < datetime(?)");
      params.push(now.toISOString());
    } else if (due === "today") {
      where.push(
        "datetime(t.due_at) >= datetime(?) AND datetime(t.due_at) < datetime(?)",
      );
      params.push(start.toISOString(), end.toISOString());
    } else if (due === "upcoming") {
      where.push("datetime(t.due_at) >= datetime(?)");
      params.push(end.toISOString());
    } else if (due !== "all") {
      return res.status(400).json({ error: "Некорректный период поручений" });
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const offset = (page - 1) * limit;
    const joins = `FROM clinic_tasks t
       LEFT JOIN memberships am ON am.id = t.assignee_membership_id
       LEFT JOIN accounts assignee ON assignee.id = am.account_id
       LEFT JOIN accounts creator ON creator.id = t.created_by_account_id
       LEFT JOIN clients c ON c.id = t.client_id
       LEFT JOIN pets p ON p.id = t.pet_id
       LEFT JOIN clinic_appointments ap ON ap.id = t.appointment_id
       LEFT JOIN medical_records mr ON mr.id = t.medical_record_id`;
    const [items, totalRow, summary] = await Promise.all([
      db.all(
        `SELECT t.*, assignee.name AS assignee_name, creator.name AS creator_name,
           c.full_name AS client_name, p.alias AS pet_name, ap.appointment_at,
           mr.diagnosis AS medical_record_diagnosis
         ${joins}
         WHERE ${where.join(" AND ")}
         ORDER BY CASE t.status WHEN 'new' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
           CASE WHEN datetime(t.due_at) < datetime(?) THEN 0 ELSE 1 END,
           CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
           datetime(t.due_at), t.id DESC
         LIMIT ? OFFSET ?`,
        [...params, now.toISOString(), limit, offset],
      ),
      db.get(
        `SELECT COUNT(*) AS count ${joins} WHERE ${where.join(" AND ")}`,
        params,
      ),
      db.get(
        `SELECT
           SUM(CASE WHEN t.status IN ('new','in_progress') THEN 1 ELSE 0 END) AS active,
           SUM(CASE WHEN t.status = 'in_progress' THEN 1 ELSE 0 END) AS inProgress,
           SUM(CASE WHEN t.status IN ('new','in_progress') AND datetime(t.due_at) < datetime(?) THEN 1 ELSE 0 END) AS overdue,
           SUM(CASE WHEN t.status IN ('new','in_progress') AND datetime(t.due_at) >= datetime(?) AND datetime(t.due_at) < datetime(?) THEN 1 ELSE 0 END) AS today
         ${joins} WHERE ${baseWhere.join(" AND ")}`,
        [now.toISOString(), start.toISOString(), end.toISOString(), ...baseParams],
      ),
    ]);
    res.json({
      items: items.map((item) => taskDto(item, req.currentUser.permissions)),
      total: Number(totalRow?.count || 0),
      page,
      limit,
      summary: {
        active: Number(summary?.active || 0),
        inProgress: Number(summary?.inProgress || 0),
        overdue: Number(summary?.overdue || 0),
        today: Number(summary?.today || 0),
      },
    });
  },
);

app.get(
  "/api/tasks/:id",
  requirePermission("tasks.view"),
  async (req, res) => {
    const task = await getClinicTask(req, req.params.id);
    if (!task) return res.status(404).json({ error: "Задача не найдена" });
    const history = await db.all(
      `SELECT h.id, h.action, h.from_status AS fromStatus, h.to_status AS toStatus,
         h.note, h.created_at AS createdAt, a.name AS actorName
       FROM clinic_task_history h LEFT JOIN accounts a ON a.id = h.actor_account_id
       WHERE h.clinic_id = ? AND h.task_id = ? ORDER BY datetime(h.created_at), h.id`,
      [req.currentUser.clinic_id, task.id],
    );
    res.json({
      task: taskDto(task, req.currentUser.permissions),
      history,
    });
  },
);

app.post(
  "/api/tasks",
  requirePermission("tasks.create"),
  async (req, res) => {
    const parsed = await validateTaskPayload(req, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const value = parsed.value;
    const result = await withTransaction(db, async (tx) => {
      const created = await tx.run(
        `INSERT INTO clinic_tasks
         (clinic_id, task_type, title, description, priority, status, assignee_membership_id, due_at,
          client_id, pet_id, appointment_id, medical_record_id, created_by_account_id)
         VALUES (?, ?, ?, ?, ?, 'new', ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.currentUser.clinic_id,
          value.taskType,
          value.title,
          value.description,
          value.priority,
          value.assigneeId,
          value.dueAt,
          value.clientId,
          value.petId,
          value.appointmentId,
          value.medicalRecordId,
          req.currentUser.account_id,
        ],
      );
      await tx.run(
        `INSERT INTO clinic_task_history
         (clinic_id, task_id, action, to_status, actor_account_id)
         VALUES (?, ?, 'create', 'new', ?)`,
        [req.currentUser.clinic_id, created.lastID, req.currentUser.account_id],
      );
      return created;
    });
    await writeAudit(req, "create", "task", result.lastID, value);
    res.status(201).json({
      task: taskDto(
        await getClinicTask(req, result.lastID),
        req.currentUser.permissions,
      ),
    });
  },
);

app.put(
  "/api/tasks/:id",
  requirePermission("tasks.manage"),
  async (req, res) => {
    const existing = await getClinicTask(req, req.params.id);
    if (!existing) return res.status(404).json({ error: "Задача не найдена" });
    const parsed = await validateTaskPayload(req, req.body, existing);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const value = parsed.value;
    await db.run(
      `UPDATE clinic_tasks SET task_type = ?, title = ?, description = ?, priority = ?,
       assignee_membership_id = ?, due_at = ?, client_id = ?, pet_id = ?, appointment_id = ?,
       medical_record_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ?`,
      [
        value.taskType,
        value.title,
        value.description,
        value.priority,
        value.assigneeId,
        value.dueAt,
        value.clientId,
        value.petId,
        value.appointmentId,
        value.medicalRecordId,
        existing.id,
        req.currentUser.clinic_id,
      ],
    );
    await recordTaskHistory(req, existing.id, "update", existing.status, existing.status);
    await writeAudit(req, "update", "task", existing.id, value);
    res.json({
      task: taskDto(
        await getClinicTask(req, existing.id),
        req.currentUser.permissions,
      ),
    });
  },
);

app.post(
  "/api/tasks/:id/status",
  requireClinicUser,
  async (req, res) => {
    const existing = await getClinicTask(req, req.params.id);
    if (!existing) return res.status(404).json({ error: "Задача не найдена" });
    const status = String(req.body.status || "");
    if (!TASK_STATUSES.has(status))
      return res.status(400).json({ error: "Некорректный статус задачи" });
    const allowedTransitions = {
      new: new Set(["in_progress", "completed", "cancelled"]),
      in_progress: new Set(["new", "completed", "cancelled"]),
      completed: new Set(),
      cancelled: new Set(),
    };
    if (!allowedTransitions[existing.status]?.has(status))
      return res
        .status(409)
        .json({ error: "Недопустимый переход статуса поручения" });
    const note = String(req.body.note || "").trim().slice(0, 1000);
    if (status === "cancelled" && !note)
      return res
        .status(400)
        .json({ error: "Укажите причину отмены поручения" });
    const permission = status === "completed" ? "tasks.complete" : "tasks.manage";
    if (!req.currentUser.permissions?.includes(permission))
      return res.status(403).json({ error: "Недостаточно прав", permission });
    await withTransaction(db, async (tx) => {
      await tx.run(
        `UPDATE clinic_tasks SET status = ?,
         completed_at = CASE WHEN ? = 'completed' THEN CURRENT_TIMESTAMP ELSE NULL END,
         updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ?`,
        [status, status, existing.id, req.currentUser.clinic_id],
      );
      await tx.run(
        `INSERT INTO clinic_task_history
         (clinic_id, task_id, action, from_status, to_status, note, actor_account_id)
         VALUES (?, ?, 'status', ?, ?, ?, ?)`,
        [
          req.currentUser.clinic_id,
          existing.id,
          existing.status,
          status,
          note,
          req.currentUser.account_id,
        ],
      );
    });
    await writeAudit(req, "status", "task", existing.id, {
      from: existing.status,
      to: status,
    });
    res.json({
      task: taskDto(
        await getClinicTask(req, existing.id),
        req.currentUser.permissions,
      ),
    });
  },
);

async function getMedicalRecordForClinic(req, id) {
  return db.get(
    `SELECT m.id, m.clinic_id AS clinicId, m.client_id AS clientId, m.pet_id AS petId,
       m.admission_id AS appointmentId, m.invoice_id AS invoiceId, m.episode_id AS episodeId, m.doctor_name AS doctorName,
       m.complaint, m.diagnosis, m.description, m.recommendation, m.weight, m.temperature,
       m.record_type AS recordType, m.status, m.created_at AS createdAt, m.updated_at AS updatedAt,
       m.completed_at AS completedAt, p.alias AS petName, c.full_name AS clientName, a.name AS authorName
     FROM medical_records m JOIN pets p ON p.id = m.pet_id JOIN clients c ON c.id = m.client_id
     LEFT JOIN accounts a ON a.id = m.author_account_id WHERE m.id = ? AND m.clinic_id = ?`,
    [Number(id), req.currentUser.clinic_id],
  );
}

app.get(
  "/api/medical-records",
  requirePermission("medical_records.view"),
  async (req, res) => {
    const where = ["m.clinic_id = ?"];
    const params = [req.currentUser.clinic_id];
    if (req.query.petId) {
      where.push("m.pet_id = ?");
      params.push(Number(req.query.petId));
    }
    if (req.query.clientId) {
      where.push("m.client_id = ?");
      params.push(Number(req.query.clientId));
    }
    if (
      req.query.status &&
      ["draft", "completed", "archived"].includes(String(req.query.status))
    ) {
      where.push("m.status = ?");
      params.push(String(req.query.status));
    } else {
      where.push("m.status != 'archived'");
    }
    if (
      req.query.recordType &&
      MEDICAL_RECORD_TYPES.has(String(req.query.recordType))
    ) {
      where.push("m.record_type = ?");
      params.push(String(req.query.recordType));
    }
    if (req.query.from) {
      where.push("date(m.created_at) >= date(?)");
      params.push(String(req.query.from));
    }
    if (req.query.to) {
      where.push("date(m.created_at) <= date(?)");
      params.push(String(req.query.to));
    }
    if (req.query.mine === "1") {
      where.push("m.author_account_id = ?");
      params.push(req.currentUser.account_id);
    }
    if (req.query.query) {
      const smart = buildSmartCondition(
        ["p.alias", "c.full_name", "m.doctor_name", "m.diagnosis", "m.complaint", "m.description", "CAST(m.id AS TEXT)"],
        String(req.query.query).trim(),
      );
      where.push(`(${smart.sql})`);
      params.push(...smart.params);
    }
    const limit = Math.min(
      Math.max(Number(req.query.limit) || 50, 1),
      200,
    );
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const [{ total }] = await db.all(
      `SELECT COUNT(*) AS total FROM medical_records m JOIN pets p ON p.id = m.pet_id JOIN clients c ON c.id = m.client_id WHERE ${where.join(" AND ")}`,
      params,
    );
    const [summaryRow] = await db.all(
      `SELECT
        SUM(CASE WHEN m.status != 'archived' THEN 1 ELSE 0 END) AS totalActive,
        SUM(CASE WHEN m.status = 'draft' THEN 1 ELSE 0 END) AS drafts,
        SUM(CASE WHEN m.status = 'draft' AND m.author_account_id = ? THEN 1 ELSE 0 END) AS myDrafts,
        SUM(CASE WHEN m.status = 'completed' AND datetime(COALESCE(m.completed_at, m.created_at)) >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS completed7d,
        SUM(CASE WHEN m.status = 'archived' THEN 1 ELSE 0 END) AS archived
      FROM medical_records m
      WHERE m.clinic_id = ?`,
      [req.currentUser.account_id, req.currentUser.clinic_id],
    );
    const summary = {
      totalActive: Number(summaryRow?.totalActive) || 0,
      drafts: Number(summaryRow?.drafts) || 0,
      myDrafts: Number(summaryRow?.myDrafts) || 0,
      completed7d: Number(summaryRow?.completed7d) || 0,
      archived: Number(summaryRow?.archived) || 0,
    };
    const items = await db.all(
      `SELECT m.id, m.client_id AS clientId, m.pet_id AS petId, m.admission_id AS appointmentId, m.episode_id AS episodeId, m.record_type AS recordType,
       m.doctor_name AS doctorName, m.complaint, m.diagnosis, m.status, m.created_at AS createdAt,
       m.description,m.recommendation,m.weight,m.temperature,m.updated_at AS updatedAt, m.completed_at AS completedAt, p.alias AS petName, p.type AS petType, p.breed AS petBreed, p.birthday AS petBirthday, c.full_name AS clientName,
       a.name AS authorName, (SELECT COUNT(*) FROM medical_record_addenda ma WHERE ma.medical_record_id = m.id) AS addendaCount
       ,(SELECT COUNT(*) FROM medical_record_items mi WHERE mi.medical_record_id=m.id) AS itemsCount
       ,(SELECT COUNT(*) FROM medical_record_attachments mt WHERE mt.medical_record_id=m.id) AS attachmentsCount
     FROM medical_records m JOIN pets p ON p.id = m.pet_id JOIN clients c ON c.id = m.client_id
     LEFT JOIN accounts a ON a.id = m.author_account_id WHERE ${where.join(" AND ")} ORDER BY datetime(m.created_at) DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    res.json({ items, total, limit, offset, summary });
  },
);

app.get(
  "/api/medical-records/:id",
  requirePermission("medical_records.view"),
  async (req, res) => {
    const record = await getMedicalRecordForClinic(req, req.params.id);
    if (!record)
      return res.status(404).json({ error: "Медицинская запись не найдена" });
    const [
      versions,
      addenda,
      items,
      structuredDiagnoses,
      conditions,
      attachments,
      clinicalSummary,
      invoice,
    ] =
      await Promise.all([
        db.all(
          `SELECT v.id, v.version, v.snapshot_json AS snapshotJson, v.change_note AS changeNote, v.created_at AS createdAt, a.name AS authorName FROM medical_record_versions v LEFT JOIN accounts a ON a.id=v.created_by_account_id WHERE v.medical_record_id=? ORDER BY v.version DESC`,
          [record.id],
        ),
        db.all(
          `SELECT ma.id, ma.content, ma.created_at AS createdAt, a.name AS authorName FROM medical_record_addenda ma LEFT JOIN accounts a ON a.id=ma.created_by_account_id WHERE ma.medical_record_id=? ORDER BY datetime(ma.created_at)`,
          [record.id],
        ),
        db.all(
          `SELECT id, item_type AS itemType, name, details, dosage, frequency, duration, status, created_at AS createdAt FROM medical_record_items WHERE medical_record_id=? ORDER BY id`,
          [record.id],
        ),
        db.all(
          `SELECT d.id,d.diagnosis_id AS diagnosisId,d.diagnosis_code_snapshot AS code,
           d.diagnosis_label_snapshot AS label,d.diagnosis_status AS status,d.clinical_note AS clinicalNote,
           d.created_at AS createdAt,d.confirmed_at AS confirmedAt,
           creator.name AS authorName,confirmer.name AS confirmedByName,c.status AS catalogStatus
           FROM medical_record_diagnoses d
           LEFT JOIN diagnosis_catalog c ON c.id=d.diagnosis_id AND c.clinic_id=d.clinic_id
           LEFT JOIN accounts creator ON creator.id=d.created_by_account_id
           LEFT JOIN accounts confirmer ON confirmer.id=d.confirmed_by_account_id
           WHERE d.clinic_id=? AND d.medical_record_id=? ORDER BY datetime(d.created_at),d.id`,
          [req.currentUser.clinic_id, record.id],
        ),
        db.all(
          `SELECT id, condition_type AS conditionType, name, details, status, created_at AS createdAt FROM pet_medical_conditions WHERE pet_id=? ORDER BY status, condition_type, name`,
          [record.petId],
        ),
        db.all(
          `SELECT id, file_name AS fileName, mime_type AS mimeType, size_bytes AS sizeBytes, caption, created_at AS createdAt FROM medical_record_attachments WHERE medical_record_id=? ORDER BY id`,
          [record.id],
        ),
        getPetClinicalSummary(req.currentUser.clinic_id, record.petId, req.currentUser.permissions || []),
        req.currentUser.permissions?.includes("billing.invoices.view") &&
          record.invoiceId
          ? db.get(
              "SELECT id, status, amount, paid_amount AS paidAmount FROM clinic_invoices WHERE id=? AND subdomain=?",
              [record.invoiceId, req.currentUser.subdomain],
            )
          : null,
      ]);
    res.json({
      record,
      versions: versions.map((v) => ({
        ...v,
        snapshot: JSON.parse(v.snapshotJson),
        snapshotJson: undefined,
      })),
      addenda,
      items,
      structuredDiagnoses,
      conditions,
      attachments,
      clinicalSummary,
      invoice: invoice || null,
    });
  },
);

app.post(
  "/api/medical-records/:id/addenda",
  requirePermission("medical_records.addenda"),
  async (req, res) => {
    const record = await getMedicalRecordForClinic(req, req.params.id);
    const content = String(req.body.content || "")
      .trim()
      .slice(0, 12000);
    if (!record)
      return res.status(404).json({ error: "Медицинская запись не найдена" });
    if (record.status !== "completed")
      return res
        .status(409)
        .json({ error: "Дополнения предназначены для завершённых записей" });
    if (!content)
      return res.status(400).json({ error: "Введите текст дополнения" });
    const requestedFiles = Array.isArray(req.body.attachments)
      ? req.body.attachments.slice(0, 10)
      : [];
    if (requestedFiles.length) {
      if (!req.currentUser.permissions?.includes("medical_records.attach"))
        return res.status(403).json({
          error: "Нет прав на прикрепление файлов к медицинским записям",
        });
      for (const file of requestedFiles) {
        const fileName = String(file?.fileName || "").trim();
        const dataUrl = String(file?.dataUrl || "");
        if (
          !fileName ||
          fileName.length > 255 ||
          !dataUrl.startsWith("data:") ||
          dataUrl.length > 7_000_000
        )
          return res
            .status(400)
            .json({ error: "Некорректный файл или превышен размер 5 МБ" });
      }
    }
    const { addendumId, attachmentIds } = await withTransaction(
      db,
      async (tx) => {
        const result = await tx.run(
          "INSERT INTO medical_record_addenda (clinic_id, medical_record_id, content, created_by_account_id) VALUES (?, ?, ?, ?)",
          [
            req.currentUser.clinic_id,
            record.id,
            content,
            req.currentUser.account_id,
          ],
        );
        const attachmentIds = [];
        for (const file of requestedFiles) {
          const fileName = String(file.fileName).trim().slice(0, 255);
          const mimeType = String(
            file.mimeType || "application/octet-stream",
          ).slice(0, 120);
          const dataUrl = String(file.dataUrl);
          const caption = String(file.caption || "").trim().slice(0, 300);
          const sizeBytes = Math.floor(
            (dataUrl.split(",")[1]?.length || 0) * 0.75,
          );
          const inserted = await tx.run(
            "INSERT INTO medical_record_attachments (clinic_id,medical_record_id,file_name,mime_type,size_bytes,data_url,caption,created_by_account_id) VALUES (?,?,?,?,?,?,?,?)",
            [
              req.currentUser.clinic_id,
              record.id,
              fileName,
              mimeType,
              sizeBytes,
              dataUrl,
              caption,
              req.currentUser.account_id,
            ],
          );
          attachmentIds.push(inserted.lastID);
        }
        return { addendumId: result.lastID, attachmentIds };
      },
    );
    const legalVersion = await documentSignatureService.createVersion({
      clinicId: req.currentUser.clinic_id,
      sourceType: "medical_record",
      sourceId: record.id,
      accountId: req.currentUser.account_id,
      correctionReason: `Дополнение #${addendumId}`,
    });
    await writeAudit(req, "addendum", "medical_record", record.id, {
      addendumId,
      attachmentIds,
      legalVersionId: legalVersion.id,
      snapshotHash: legalVersion.snapshotHash,
    });
    res.status(201).json({ id: addendumId, attachmentIds });
  },
);

app.post(
  "/api/medical-records/:id/items",
  requirePermission("medical_records.write"),
  async (req, res) => {
    const record = await getMedicalRecordForClinic(req, req.params.id);
    const itemType = String(req.body.itemType);
    const name = String(req.body.name || "")
      .trim()
      .slice(0, 300);
    if (!record)
      return res.status(404).json({ error: "Медицинская запись не найдена" });
    if (record.status === "completed")
      return res.status(409).json({
        error:
          "Завершённую запись нельзя скрыто изменять. Добавьте дополнение.",
      });
    if (!MEDICAL_ITEM_TYPES.has(itemType) || !name)
      return res.status(400).json({ error: "Укажите тип и название" });
    const values = ["details", "dosage", "frequency", "duration"].map((key) =>
      String(req.body[key] || "")
        .trim()
        .slice(0, 2000),
    );
    const result = await db.run(
      "INSERT INTO medical_record_items (clinic_id,medical_record_id,item_type,name,details,dosage,frequency,duration,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?)",
      [
        req.currentUser.clinic_id,
        record.id,
        itemType,
        name,
        ...values,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "create", "medical_record_item", result.lastID, {
      medicalRecordId: record.id,
      itemType,
      name,
    });
    res.status(201).json({ id: result.lastID });
  },
);

app.post(
  "/api/medical-records/:id/conditions",
  requirePermission("medical_records.write"),
  async (req, res) => {
    const record = await getMedicalRecordForClinic(req, req.params.id);
    const conditionType = String(req.body.conditionType);
    const name = String(req.body.name || "")
      .trim()
      .slice(0, 300);
    const details = String(req.body.details || "")
      .trim()
      .slice(0, 2000);
    if (!record)
      return res.status(404).json({ error: "Медицинская запись не найдена" });
    if (!["allergy", "chronic"].includes(conditionType) || !name)
      return res
        .status(400)
        .json({ error: "Укажите тип и название состояния" });
    const result = await db.run(
      "INSERT INTO pet_medical_conditions (clinic_id,pet_id,condition_type,name,details,created_by_account_id) VALUES (?,?,?,?,?,?)",
      [
        req.currentUser.clinic_id,
        record.petId,
        conditionType,
        name,
        details,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "create", "pet_medical_condition", result.lastID, {
      petId: record.petId,
      conditionType,
      name,
    });
    res.status(201).json({ id: result.lastID });
  },
);

app.post(
  "/api/medical-records/:id/attachments",
  requirePermission("medical_records.attach"),
  async (req, res) => {
    const record = await getMedicalRecordForClinic(req, req.params.id);
    const fileName = String(req.body.fileName || "")
      .trim()
      .slice(0, 255);
    const mimeType = String(
      req.body.mimeType || "application/octet-stream",
    ).slice(0, 120);
    const dataUrl = String(req.body.dataUrl || "");
    const caption = String(req.body.caption || "").trim().slice(0, 300);
    if (!record)
      return res.status(404).json({ error: "Медицинская запись не найдена" });
    if (record.status === "completed")
      return res.status(409).json({
        error: "Файлы завершённой медкарты неизменяемы. Добавьте клиническое дополнение.",
      });
    if (!fileName || !dataUrl.startsWith("data:") || dataUrl.length > 7_000_000)
      return res
        .status(400)
        .json({ error: "Некорректный файл или превышен размер 5 МБ" });
    const sizeBytes = Math.floor((dataUrl.split(",")[1]?.length || 0) * 0.75);
    const result = await db.run(
      "INSERT INTO medical_record_attachments (clinic_id,medical_record_id,file_name,mime_type,size_bytes,data_url,caption,created_by_account_id) VALUES (?,?,?,?,?,?,?,?)",
      [
        req.currentUser.clinic_id,
        record.id,
        fileName,
        mimeType,
        sizeBytes,
        dataUrl,
        caption,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "attach", "medical_record", record.id, {
      attachmentId: result.lastID,
      fileName,
      sizeBytes,
      caption,
    });
    res.status(201).json({ id: result.lastID });
  },
);

app.put(
  "/api/medical-records/:id/invoice",
  requirePermission("medical_records.write"),
  async (req, res) => {
    const record = await getMedicalRecordForClinic(req, req.params.id);
    const invoiceId = Number(req.body.invoiceId) || null;
    if (!record)
      return res.status(404).json({ error: "Медицинская запись не найдена" });
    const invoice = invoiceId
      ? await db.get(
          "SELECT id FROM clinic_invoices WHERE id=? AND canonical_client_id=? AND (pet_id IS NULL OR pet_id=?) AND subdomain=?",
          [invoiceId, record.clientId, record.petId, req.currentUser.subdomain],
        )
      : null;
    if (invoiceId && !invoice)
      return res
        .status(400)
        .json({ error: "Счёт не принадлежит клиенту или питомцу этой записи" });
    await db.run(
      "UPDATE medical_records SET invoice_id=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
      [invoiceId, record.id],
    );
    await writeAudit(req, "link_invoice", "medical_record", record.id, {
      invoiceId,
    });
    res.json({ success: true });
  },
);

app.get(
  "/api/medical-records/:id/attachments/:attachmentId",
  requirePermission("medical_records.view"),
  async (req, res) => {
    const item = await db.get(
      "SELECT file_name AS fileName, mime_type AS mimeType, data_url AS dataUrl FROM medical_record_attachments WHERE id=? AND medical_record_id=? AND clinic_id=?",
      [
        Number(req.params.attachmentId),
        Number(req.params.id),
        req.currentUser.clinic_id,
      ],
    );
    if (!item) return res.status(404).json({ error: "Файл не найден" });
    const encoded = String(item.dataUrl).split(",")[1] || "";
    res.setHeader("Content-Type", item.mimeType);
    res.setHeader(
      "Content-Disposition",
      `inline; filename*=UTF-8''${encodeURIComponent(item.fileName)}`,
    );
    res.send(Buffer.from(encoded, "base64"));
  },
);

const INVOICE_ITEM_TYPES = new Set([
  "service",
  "product",
  "discount",
  "surcharge",
  "adjustment",
]);
function serviceDto(item, prices = []) {
  return {
    id: item.id,
    name: item.name,
    group: item.service_group || "",
    basePrice: Number(item.base_price || 0),
    durationMinutes: Number(item.duration_minutes || 30),
    specialization: item.specialization || "",
    allowedDoctorIds: JSON.parse(item.allowed_doctor_ids || "[]"),
    requiredResourceIds: JSON.parse(item.required_resource_ids || "[]"),
    appointmentReasonIds: JSON.parse(item.appointment_reason_ids || "[]"),
    status: item.status,
    branchPrices: prices
      .filter((price) => price.service_id === item.id)
      .map((price) => ({
        branchId: price.branch_id,
        price: Number(price.price),
      })),
  };
}
async function validateServiceInput(req, input) {
  const name = String(input.name || "")
    .trim()
    .slice(0, 200);
  const group = String(input.group || "")
    .trim()
    .slice(0, 120);
  const basePrice = Number(input.basePrice || 0);
  const durationMinutes = Number(input.durationMinutes || 30);
  if (
    !name ||
    !Number.isFinite(basePrice) ||
    basePrice < 0 ||
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 5 ||
    durationMinutes > 480
  )
    return { error: "Проверьте название, цену и длительность услуги" };
  const ids = (value) =>
    Array.isArray(value)
      ? [...new Set(value.map(Number).filter(Number.isInteger))]
      : [];
  const branchPrices = Array.isArray(input.branchPrices)
    ? input.branchPrices
        .map((item) => ({
          branchId: Number(item.branchId),
          price: Number(item.price),
        }))
        .filter(
          (item) =>
            item.branchId && Number.isFinite(item.price) && item.price >= 0,
        )
    : [];
  for (const price of branchPrices) {
    if (!(await validateBranchAccess(req, price.branchId)))
      return { error: "Недоступный филиал в филиальных ценах" };
  }
  return {
    value: {
      name,
      group,
      basePrice,
      durationMinutes,
      specialization: String(input.specialization || "")
        .trim()
        .slice(0, 120),
      allowedDoctorIds: ids(input.allowedDoctorIds),
      requiredResourceIds: ids(input.requiredResourceIds),
      appointmentReasonIds: ids(input.appointmentReasonIds),
      branchPrices,
    },
  };
}

app.get("/api/billing/options", requireClinicUser, async (req, res) => {
  if (
    !req.currentUser.permissions.some((permission) =>
      permission.startsWith("billing."),
    )
  )
    return res
      .status(403)
      .json({ error: "Недостаточно прав для финансового модуля" });
  const [branches, clients, doctors, reasons, resources, warehouses] = await Promise.all([
    db.all(
      "SELECT id,name FROM clinic_branches WHERE subdomain=? AND status='active' ORDER BY name",
      [req.currentUser.subdomain],
    ),
    db.all(
      `SELECT c.id,c.full_name AS fullName,COALESCE(json_group_array(json_object('id',p.id,'alias',p.alias)) FILTER(WHERE p.id IS NOT NULL),'[]') AS petsJson FROM clients c LEFT JOIN pets p ON p.client_id=c.id AND p.status='active' WHERE c.clinic_id=? AND c.status='active' GROUP BY c.id ORDER BY c.full_name`,
      [req.currentUser.clinic_id],
    ),
    db.all(
      "SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' AND m.is_banned=0",
      [req.currentUser.clinic_id],
    ),
    db.all(
      "SELECT id,name FROM appointment_reasons WHERE clinic_id=? AND status='active' ORDER BY name",
      [req.currentUser.clinic_id],
    ),
    db.all(
      "SELECT id,name FROM clinic_resources WHERE clinic_id=? AND status='active' ORDER BY name",
      [req.currentUser.clinic_id],
    ),
    req.currentUser.permissions.includes("inventory.view")
      ? db.all(
          "SELECT id,name,branch_id AS branchId FROM inventory_warehouses WHERE clinic_id=? AND status='active' ORDER BY name",
          [req.currentUser.clinic_id],
        )
      : Promise.resolve([]),
  ]);
  res.json({
    branches,
    clients: clients.map((client) => ({
      ...client,
      pets: JSON.parse(client.petsJson),
      petsJson: undefined,
    })),
    doctors,
    reasons,
    resources,
    warehouses,
  });
});

app.get(
  "/api/services",
  requirePermission("billing.services.view"),
  async (req, res) => {
    const includeArchived =
      req.query.includeArchived === "true" &&
      req.currentUser.permissions.includes("billing.services.manage");
    const services = await db.all(
      `SELECT * FROM clinic_services WHERE clinic_id=? ${includeArchived ? "" : "AND status='active'"} ORDER BY service_group,name`,
      [req.currentUser.clinic_id],
    );
    const prices = services.length
      ? await db.all(
          `SELECT service_id,branch_id,price FROM clinic_service_branch_prices WHERE service_id IN (${services.map(() => "?").join(",")})`,
          services.map((item) => item.id),
        )
      : [];
    res.json({ items: services.map((item) => serviceDto(item, prices)) });
  },
);
app.post(
  "/api/services",
  requirePermission("billing.services.manage"),
  async (req, res) => {
    const parsed = await validateServiceInput(req, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const v = parsed.value;
    try {
      const id = await withTransaction(db, async (tx) => {
        const result = await tx.run(
          "INSERT INTO clinic_services (clinic_id,name,service_group,base_price,duration_minutes,specialization,allowed_doctor_ids,required_resource_ids,appointment_reason_ids,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
          [
            req.currentUser.clinic_id,
            v.name,
            v.group,
            v.basePrice,
            v.durationMinutes,
            v.specialization,
            JSON.stringify(v.allowedDoctorIds),
            JSON.stringify(v.requiredResourceIds),
            JSON.stringify(v.appointmentReasonIds),
            req.currentUser.account_id,
          ],
        );
        for (const price of v.branchPrices)
          await tx.run(
            "INSERT INTO clinic_service_branch_prices (service_id,branch_id,price) VALUES (?,?,?)",
            [result.lastID, price.branchId, price.price],
          );
        return result.lastID;
      });
      await writeAudit(req, "create", "service", id, v);
      res.status(201).json({ id });
    } catch (error) {
      if (String(error.message).includes("UNIQUE"))
        return res
          .status(409)
          .json({ error: "Услуга с таким названием уже существует" });
      throw error;
    }
  },
);
app.put(
  "/api/services/:id",
  requirePermission("billing.services.manage"),
  async (req, res) => {
    const existing = await db.get(
      "SELECT * FROM clinic_services WHERE id=? AND clinic_id=?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!existing) return res.status(404).json({ error: "Услуга не найдена" });
    const parsed = await validateServiceInput(req, req.body);
    if (parsed.error) return res.status(400).json({ error: parsed.error });
    const v = parsed.value;
    const canEditPrices = req.currentUser.permissions.includes(
      "billing.services.prices",
    );
    const existingBranchPrices = await db.all(
      "SELECT branch_id AS branchId, price FROM clinic_service_branch_prices WHERE service_id=?",
      [existing.id],
    );
    const nextBasePrice = canEditPrices
      ? v.basePrice
      : Number(existing.base_price || 0);
    const nextBranchPrices = canEditPrices
      ? v.branchPrices
      : existingBranchPrices.map((row) => ({
          branchId: Number(row.branchId),
          price: Number(row.price),
        }));
    try {
      await withTransaction(db, async (tx) => {
        await tx.run(
          "UPDATE clinic_services SET name=?,service_group=?,base_price=?,duration_minutes=?,specialization=?,allowed_doctor_ids=?,required_resource_ids=?,appointment_reason_ids=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
          [
            v.name,
            v.group,
            nextBasePrice,
            v.durationMinutes,
            v.specialization,
            JSON.stringify(v.allowedDoctorIds),
            JSON.stringify(v.requiredResourceIds),
            JSON.stringify(v.appointmentReasonIds),
            existing.id,
          ],
        );
        if (canEditPrices) {
          await tx.run(
            "DELETE FROM clinic_service_branch_prices WHERE service_id=?",
            [existing.id],
          );
          for (const price of nextBranchPrices)
            await tx.run(
              "INSERT INTO clinic_service_branch_prices (service_id,branch_id,price) VALUES (?,?,?)",
              [existing.id, price.branchId, price.price],
            );
        }
      });
      await writeAudit(req, "update", "service", existing.id, {
        ...v,
        basePrice: nextBasePrice,
        branchPrices: nextBranchPrices,
      });
      res.json({ success: true });
    } catch (error) {
      if (String(error.message).includes("UNIQUE"))
        return res
          .status(409)
          .json({ error: "Услуга с таким названием уже существует" });
      throw error;
    }
  },
);
app.delete(
  "/api/services/:id",
  requirePermission("billing.services.archive"),
  async (req, res) => {
    const result = await db.run(
      "UPDATE clinic_services SET status='archived',updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!result.changes)
      return res.status(404).json({ error: "Услуга не найдена" });
    await writeAudit(req, "archive", "service", Number(req.params.id), {});
    res.json({ success: true });
  },
);
app.post(
  "/api/services/:id/restore",
  requirePermission("billing.services.archive"),
  async (req, res) => {
    const result = await db.run(
      "UPDATE clinic_services SET status='active',updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='archived'",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!result.changes)
      return res.status(404).json({ error: "Архивная услуга не найдена" });
    await writeAudit(req, "restore", "service", Number(req.params.id), {});
    res.json({ success: true });
  },
);

function normalizeInvoiceItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .slice(0, 100)
    .map((item) => {
      const itemType = INVOICE_ITEM_TYPES.has(String(item.itemType))
        ? String(item.itemType)
        : "service";
      const quantity = Number(item.quantity || 1);
      const unitPrice = Number(item.unitPrice || 0);
      const sign = itemType === "discount" ? -1 : 1;
      return {
        itemType,
        referenceId: Number(item.referenceId) || null,
        name: String(item.name || "")
          .trim()
          .slice(0, 250),
        quantity,
        unitPrice,
        total: Math.round(sign * Math.abs(quantity * unitPrice) * 100) / 100,
        taxCode: new Set(["none", "vat0", "vat10", "vat20"]).has(String(item.taxCode))
          ? String(item.taxCode)
          : "none",
      };
    })
    .filter(
      (item) =>
        item.name &&
        Number.isFinite(item.quantity) &&
        item.quantity > 0 &&
        Number.isFinite(item.unitPrice),
    );
}
async function validateInvoiceItemPermissions(req, items, branchId) {
  if (
    items.some((item) => item.itemType === "discount") &&
    !req.currentUser.permissions.includes("billing.invoices.discount")
  )
    return "Недостаточно прав для применения скидки";
  if (
    items.some((item) => item.itemType === "surcharge") &&
    !req.currentUser.permissions.includes("billing.invoices.surcharge")
  )
    return "Недостаточно прав для применения надбавки";
  if (!req.currentUser.permissions.includes("billing.invoices.change_price")) {
    for (const item of items.filter(
      (entry) => entry.itemType === "service" && entry.referenceId,
    )) {
      const service = await db.get(
        "SELECT base_price FROM clinic_services WHERE id=? AND clinic_id=?",
        [item.referenceId, req.currentUser.clinic_id],
      );
      const branchPrice = await db.get(
        "SELECT price FROM clinic_service_branch_prices WHERE service_id=? AND branch_id=?",
        [item.referenceId, branchId],
      );
      const expected = Number(branchPrice?.price ?? service?.base_price);
      if (
        !Number.isFinite(expected) ||
        Math.abs(expected - item.unitPrice) > 0.001
      )
        return "Недостаточно прав для ручного изменения цены";
    }
  }
  return null;
}
async function getInvoice(req, id) {
  return db.get(
    `SELECT i.*,
       b.name AS branchName,
       c.full_name AS clientName,
       p.alias AS petName,
       a.name AS doctorName,
       i.invoice_date AS invoiceDate,
       i.due_date AS dueDate
     FROM clinic_invoices i
     LEFT JOIN clinic_branches b ON b.id = i.clinic_id
     LEFT JOIN clients c ON c.id = i.canonical_client_id
     LEFT JOIN pets p ON p.id = i.pet_id
     LEFT JOIN memberships m ON m.id = i.doctor_membership_id
     LEFT JOIN accounts a ON a.id = m.account_id
     WHERE i.id=? AND i.subdomain=?`,
    [Number(id), req.currentUser.subdomain],
  );
}
app.get(
  "/api/billing/invoices",
  requirePermission("billing.invoices.view"),
  async (req, res) => {
    const where = ["i.subdomain=?"];
    const params = [req.currentUser.subdomain];
    if (req.query.status) {
      where.push("i.status=?");
      params.push(String(req.query.status));
    }
    if (req.query.branchId) {
      where.push("i.clinic_id=?");
      params.push(Number(req.query.branchId));
    }
    if (req.query.appointmentId) {
      where.push("i.appointment_id=?");
      params.push(Number(req.query.appointmentId));
    }
    if (req.query.query) {
      const smart = buildSmartCondition(
        ["COALESCE(c.full_name, '')", "COALESCE(p.alias, '')", "CAST(i.id AS TEXT)"],
        String(req.query.query).trim(),
      );
      where.push(`(${smart.sql})`);
      params.push(...smart.params);
    }
    const items = await db.all(
      `SELECT i.id,i.clinic_id AS branchId,b.name AS branchName,i.canonical_client_id AS clientId,c.full_name AS clientName,i.pet_id AS petId,p.alias AS petName,i.appointment_id AS appointmentId,i.invoice_date AS invoiceDate,i.due_date AS dueDate,i.status,i.amount,i.paid_amount AS paidAmount,i.notes FROM clinic_invoices i JOIN clinic_branches b ON b.id=i.clinic_id LEFT JOIN clients c ON c.id=i.canonical_client_id LEFT JOIN pets p ON p.id=i.pet_id WHERE ${where.join(" AND ")} ORDER BY datetime(i.invoice_date) DESC LIMIT 500`,
      params,
    );
    res.json({ items });
  },
);
app.get(
  "/api/billing/invoices/:id",
  requirePermission("billing.invoices.view"),
  async (req, res) => {
    const invoice = await getInvoice(req, req.params.id);
    if (!invoice) return res.status(404).json({ error: "Счёт не найден" });
    const canViewInventoryConsumption =
      req.currentUser.permissions.includes("inventory.view");
    const [items, operations, consumptionRows] = await Promise.all([
      db.all(
        "SELECT id,item_type AS itemType,reference_id AS referenceId,name,quantity,unit_price AS unitPrice,total FROM clinic_invoice_items WHERE invoice_id=? ORDER BY id",
        [invoice.id],
      ),
      db.all(
        `SELECT o.id,o.payment_id AS paymentId,o.operation_type AS operationType,o.amount,o.method,o.note,o.created_at AS createdAt,
          CASE WHEN o.operation_type='payment' AND o.payment_id IS NOT NULL THEN CASE WHEN ROUND(o.amount-COALESCE((SELECT SUM(r.amount_minor)/100.0 FROM billing_refunds r WHERE r.clinic_id=? AND r.original_payment_id=o.payment_id),0),2) > 0 THEN ROUND(o.amount-COALESCE((SELECT SUM(r.amount_minor)/100.0 FROM billing_refunds r WHERE r.clinic_id=? AND r.original_payment_id=o.payment_id),0),2) ELSE 0 END ELSE 0 END AS refundableAmount
         FROM clinic_finance_operations o WHERE o.invoice_id=? ORDER BY o.id`,
        [req.currentUser.clinic_id, req.currentUser.clinic_id, invoice.id],
      ),
      canViewInventoryConsumption
        ? db.all(
            `SELECT DISTINCT c.id,c.status,c.total_revenue AS totalRevenue,c.total_cost AS totalCost,
              c.total_margin AS totalMargin,c.created_at AS createdAt,c.reversed_at AS reversedAt,
              w.name AS warehouseName
             FROM inventory_service_consumptions c
             JOIN inventory_warehouses w ON w.id=c.warehouse_id AND w.clinic_id=c.clinic_id
             LEFT JOIN inventory_service_consumption_occurrences o
               ON o.consumption_id=c.id AND o.clinic_id=c.clinic_id
             LEFT JOIN clinic_invoice_items ii ON ii.id=o.invoice_item_id
             WHERE c.clinic_id=? AND (
               (c.source_type='invoice' AND c.source_id=CAST(? AS TEXT))
               OR ii.invoice_id=?
             )
             ORDER BY c.created_at,c.id`,
            [req.currentUser.clinic_id, invoice.id, invoice.id],
          )
        : Promise.resolve([]),
    ]);
    const inventoryConsumption = canViewInventoryConsumption
      ? {
          items: consumptionRows.map((row) => ({
            ...row,
            totalRevenue: Number(row.totalRevenue),
            totalCost: Number(row.totalCost),
            totalMargin: Number(row.totalMargin),
          })),
          totalRevenue: consumptionRows
            .filter((row) => row.status === "posted")
            .reduce((sum, row) => sum + Number(row.totalRevenue), 0),
          totalCost: consumptionRows
            .filter((row) => row.status === "posted")
            .reduce((sum, row) => sum + Number(row.totalCost), 0),
          totalMargin: consumptionRows
            .filter((row) => row.status === "posted")
            .reduce((sum, row) => sum + Number(row.totalMargin), 0),
        }
      : null;
    res.json({
      invoice: {
        ...invoice,
        branchId: invoice.clinic_id,
        clientId: invoice.canonical_client_id,
        petId: invoice.pet_id,
        appointmentId: invoice.appointment_id,
        doctorId: invoice.doctor_membership_id,
        paidAmount: Number(invoice.paid_amount || 0),
      },
      items,
      operations,
      inventoryConsumption,
    });
  },
);

async function prepareInvoicePrintDocument(req) {
  const invoice = await getInvoice(req, req.params.id);
  if (!invoice) {
    throw Object.assign(new Error("Счёт не найден"), { status: 404 });
  }
  const requestedTemplateId = Number(req.body?.templateId) || 0;
  const template = requestedTemplateId
    ? await db.get(
        "SELECT * FROM document_templates WHERE id = ? AND is_active = 1 AND deleted_at IS NULL AND (is_system = 1 OR clinic_id = ?)",
        [requestedTemplateId, req.currentUser.clinic_id],
      )
    : await db.get(
        "SELECT * FROM document_templates WHERE form_type = 'invoice' AND is_active = 1 AND deleted_at IS NULL AND (clinic_id = ? OR is_system = 1) ORDER BY is_system ASC, id ASC LIMIT 1",
        [req.currentUser.clinic_id],
      );
  if (!template) {
    throw Object.assign(new Error("Печатная форма для счёта не найдена"), {
      status: 404,
    });
  }
  const [items, operations, client, pet, clinic] = await Promise.all([
    db.all(
      "SELECT id, item_type AS itemType, name, quantity, unit_price AS unitPrice, total FROM clinic_invoice_items WHERE invoice_id = ? ORDER BY id",
      [invoice.id],
    ),
    db.all(
      "SELECT id, operation_type AS operationType, amount, method, note, created_at AS createdAt FROM clinic_finance_operations WHERE invoice_id = ? AND operation_type IN ('payment','refund') ORDER BY id",
      [invoice.id],
    ),
    invoice.canonical_client_id
      ? getClientRecord(req.currentUser.clinic_id, invoice.canonical_client_id)
      : Promise.resolve(null),
    invoice.pet_id
      ? db.get("SELECT * FROM pets WHERE id = ? AND clinic_id = ?", [
          invoice.pet_id,
          req.currentUser.clinic_id,
        ])
      : Promise.resolve(null),
    db.get(
      `SELECT c.name, c.city, c.address, ps.legal_name, ps.inn, ps.kpp, ps.ogrn, ps.legal_address,
         ps.phone, ps.email, ps.website, ps.accent_color, ps.logo_data_url, ps.header_text, ps.footer_text,
         ps.bank_name, ps.bik, ps.settlement_account, ps.correspondent_account,
         ps.director_name, ps.director_title, ps.stamp_data_url, ps.signature_data_url,
         ps.style_preset, ps.paper_size, ps.show_stamp, ps.show_footer_brand
       FROM clinics c LEFT JOIN clinic_print_settings ps ON ps.clinic_id = c.id WHERE c.id = ?`,
      [req.currentUser.clinic_id],
    ),
  ]);
  const fmtMoney = (v) =>
    new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: "RUB",
      maximumFractionDigits: Number.isInteger(Number(v) || 0) ? 0 : 2,
    }).format(Number(v) || 0);
  const fmtDate = (iso) =>
    iso ? new Intl.DateTimeFormat("ru-RU").format(new Date(iso)) : "—";
  const fmtDateTime = (iso) =>
    iso
      ? new Intl.DateTimeFormat("ru-RU", {
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date(iso))
      : "—";
  const statusLabels = {
    draft: "Черновик",
    open: "Выставлен",
    partial: "Частично оплачен",
    paid: "Оплачен",
    overdue: "Просрочен",
    cancelled: "Отменён",
  };
  const methodNames = {
    cash: "Наличные",
    card: "Карта",
    sbp: "СБП",
    bank: "Банк",
    advance: "Аванс",
    other: "Другое",
  };
  const amount = Number(invoice.amount || 0);
  const paid = Number(invoice.paid_amount || 0);
  const debt = Math.max(0, Math.round((amount - paid) * 100) / 100);
  const legalName = clinic.legal_name || clinic.name;
  const legalAddress =
    clinic.legal_address ||
    [clinic.city, clinic.address].filter(Boolean).join(", ");
  const bankRequisites = [
    clinic.bank_name && `Банк: ${clinic.bank_name}`,
    clinic.bik && `БИК ${clinic.bik}`,
    clinic.settlement_account && `р/с ${clinic.settlement_account}`,
    clinic.correspondent_account && `к/с ${clinic.correspondent_account}`,
  ]
    .filter(Boolean)
    .join(", ");
  const showStamp =
    req.body?.showStamp !== undefined
      ? Boolean(req.body.showStamp)
      : clinic.show_stamp !== 0;

  const itemsTableHtml = items.length
    ? `<table><thead><tr><th style="width:36px">№</th><th>Наименование услуги / позиции</th><th class="num" style="width:70px">Кол-во</th><th class="num" style="width:105px">Цена</th><th class="num" style="width:110px">Сумма</th></tr></thead><tbody>${items
        .map(
          (item, index) =>
            `<tr><td>${index + 1}</td><td>${escapeHtml(item.name)}</td><td class="num">${escapeHtml(item.quantity)}</td><td class="num">${escapeHtml(fmtMoney(item.unitPrice))}</td><td class="num">${escapeHtml(fmtMoney(item.total))}</td></tr>`,
        )
        .join("")}<tr class="heew-total"><td colspan="4" class="num">Итого</td><td class="num">${escapeHtml(fmtMoney(amount))}</td></tr></tbody></table>`
    : `<p>Позиции счёта не детализированы.</p>`;

  const paymentsTableHtml = operations.length
    ? `<h3>История оплат</h3><table><thead><tr><th>Дата</th><th>Операция</th><th>Способ</th><th class="num">Сумма</th></tr></thead><tbody>${operations
        .map(
          (op) =>
            `<tr><td>${escapeHtml(fmtDateTime(op.createdAt))}</td><td>${op.operationType === "refund" ? "Возврат" : "Оплата"}</td><td>${escapeHtml(methodNames[op.method] || op.method)}</td><td class="num">${escapeHtml(fmtMoney(op.amount))}</td></tr>`,
        )
        .join("")}</tbody></table>`
    : "";

  const cleanDoctor = String(invoice.doctorName || "")
    .replace(/^Д-р\s+/i, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();

  const variables = {
    "document.date": fmtDate(new Date().toISOString()),
    "clinic.name": clinic.name,
    "clinic.legal_name": legalName,
    "clinic.inn": clinic.inn || "",
    "clinic.kpp": clinic.kpp || "",
    "clinic.ogrn": clinic.ogrn || "",
    "clinic.address": legalAddress,
    "clinic.phone": clinic.phone || "",
    "clinic.email": clinic.email || "",
    "clinic.website": clinic.website || "",
    "clinic.director_title": clinic.director_title || "Главный врач",
    "clinic.director_name": clinic.director_name || "",
    "clinic.bank_requisites": bankRequisites,
    "clinic.requisites": [
      legalName,
      clinic.inn && `ИНН ${clinic.inn}`,
      clinic.kpp && `КПП ${clinic.kpp}`,
      clinic.ogrn && `ОГРН ${clinic.ogrn}`,
      legalAddress,
    ]
      .filter(Boolean)
      .join(", "),
    "clinic.stamp_signature": buildStampSignatureHtml({
      stampDataUrl: clinic.stamp_data_url,
      signatureDataUrl: clinic.signature_data_url,
      showStamp,
    }),
    "client.id": client?.id || invoice.canonical_client_id || "",
    "client.full_name": client?.fullName || invoice.clientName || "—",
    "client.phone": client?.phone || "—",
    "client.email": client?.email || "",
    "client.address": client
      ? [client.zip, client.city, client.address, client.apartment && `кв. ${client.apartment}`]
          .filter(Boolean)
          .join(", ")
      : "",
    "client.passport": client
      ? [[client.passportSeries, client.passportNumber].filter(Boolean).join(" "), client.passportIssuedBy, client.passportIssuedAt]
          .filter(Boolean)
          .join(", ")
      : "",
    "pet.alias": pet?.alias || invoice.petName || "—",
    "pet.type":
      ({ dog: "Собака", cat: "Кошка", bird: "Птица", rodent: "Грызун", reptile: "Рептилия", other: "Другое" })[
        pet?.type
      ] || "—",
    "pet.breed": pet?.breed || "—",
    "pet.sex":
      ({ male: "Самец", female: "Самка", unknown: "Не указан" })[pet?.sex] || "—",
    "pet.birthday": pet?.birthday ? fmtDate(pet.birthday) : "—",
    "invoice.id": String(invoice.id),
    "invoice.date": fmtDate(invoice.invoiceDate || invoice.invoice_date),
    "invoice.due_date": fmtDate(invoice.dueDate || invoice.due_date),
    "invoice.status": statusLabels[invoice.status] || invoice.status,
    "invoice.branch": invoice.branchName || "Основной филиал",
    "invoice.doctor": cleanDoctor || "—",
    "invoice.amount": fmtMoney(amount),
    "invoice.paid": fmtMoney(paid),
    "invoice.debt": fmtMoney(debt),
    "invoice.amount_words": amountToWordsRu(amount),
    "invoice.notes": invoice.notes || "",
    "invoice.items_table": itemsTableHtml,
    "invoice.payments_table": paymentsTableHtml,
  };

  const title = `${template.name} №${invoice.id}`;
  const body = renderDocumentTemplate(template.content_html, variables);
  const html = renderPrintDocument({
    title,
    content: body,
    branding: {
      accentColor: clinic.accent_color,
      logoDataUrl: clinic.logo_data_url,
      legalName,
      inn: clinic.inn,
      legalAddress,
      headerText: clinic.header_text,
      footerText: clinic.footer_text,
      phone: clinic.phone,
      email: clinic.email,
      website: clinic.website,
      stylePreset: clinic.style_preset,
      paperSize: clinic.paper_size,
      showFooterBrand: clinic.show_footer_brand !== 0,
    },
  });
  return {
    invoice,
    template,
    variables,
    title,
    html,
    fileName: safeDocumentFilename(`${template.name}_${invoice.id}`, "html"),
  };
}

app.get(
  "/api/billing/invoices/:id/print-templates",
  requirePermission("billing.invoices.view"),
  async (req, res) => {
    const invoice = await getInvoice(req, req.params.id);
    if (!invoice) return res.status(404).json({ error: "Счёт не найден" });
    const items = await db.all(
      `SELECT id, name, form_type AS formType, format, is_system AS isSystem, approval_status AS approvalStatus, version
       FROM document_templates
       WHERE form_type = 'invoice' AND format = 'html' AND is_active = 1 AND deleted_at IS NULL AND (is_system = 1 OR clinic_id = ?)
       ORDER BY is_system ASC, id ASC`,
      [req.currentUser.clinic_id],
    );
    const settings = await db.get(
      "SELECT show_stamp AS showStamp, style_preset AS stylePreset, paper_size AS paperSize FROM clinic_print_settings WHERE clinic_id = ?",
      [req.currentUser.clinic_id],
    );
    res.json({
      items,
      defaults: {
        showStamp: settings ? settings.showStamp !== 0 : true,
        stylePreset: normalizeStylePreset(settings?.stylePreset),
        paperSize: normalizePaperSize(settings?.paperSize),
      },
    });
  },
);

app.post(
  "/api/billing/invoices/:id/print-preview",
  requirePermission("billing.invoices.view"),
  async (req, res) => {
    try {
      const doc = await prepareInvoicePrintDocument(req);
      res.json({
        title: doc.title,
        html: doc.html,
        fileName: doc.fileName,
        template: {
          id: doc.template.id,
          name: doc.template.name,
          version: doc.template.version,
        },
      });
    } catch (error) {
      res
        .status(error.status || 400)
        .json({ error: error.message || "Не удалось сформировать печатную форму" });
    }
  },
);

app.post(
  "/api/billing/invoices/:id/print-issue",
  requirePermission("billing.invoices.view"),
  async (req, res) => {
    try {
      const doc = await prepareInvoicePrintDocument(req);
      const contentHash = crypto
        .createHash("sha256")
        .update(Buffer.from(doc.html, "utf8"))
        .digest("hex");
      const result = await db.run(
        `INSERT INTO issued_documents
         (clinic_id, template_id, template_version, client_id, pet_id, form_type, title, format,
          rendered_html, rendered_docx_base64, variables_json, content_hash, issued_by_account_id)
         VALUES (?, ?, ?, ?, ?, 'invoice', ?, 'html', ?, '', ?, ?, ?)`,
        [
          req.currentUser.clinic_id,
          doc.template.id,
          doc.template.version || 1,
          doc.invoice.canonical_client_id || null,
          doc.invoice.pet_id || null,
          doc.title,
          doc.html,
          JSON.stringify(doc.variables),
          contentHash,
          req.currentUser.account_id,
        ],
      );
      const legalVersion = await documentSignatureService.createVersion({
        clinicId: req.currentUser.clinic_id,
        sourceType: "issued_document",
        sourceId: result.lastID,
        accountId: req.currentUser.account_id,
      });
      await writeAudit(req, "issue", "issued_document", result.lastID, {
        invoiceId: doc.invoice.id,
        templateId: doc.template.id,
        contentHash,
        legalVersionId: legalVersion.id,
      });
      res.status(201).json({
        document: {
          id: result.lastID,
          title: doc.title,
          contentHash,
        },
        html: doc.html,
        fileName: doc.fileName,
      });
    } catch (error) {
      res
        .status(error.status || 400)
        .json({ error: error.message || "Не удалось сохранить документ" });
    }
  },
);
app.post(
  "/api/billing/invoices",
  requirePermission("billing.invoices.create"),
  async (req, res) => {
    const branchId = Number(req.body.branchId),
      clientId = Number(req.body.clientId),
      petId = Number(req.body.petId) || null,
      doctorId = Number(req.body.doctorId) || null,
      items = normalizeInvoiceItems(req.body.items);
    const [branch, client, pet, doctor] = await Promise.all([
      validateBranchAccess(req, branchId),
      db.get("SELECT id FROM clients WHERE id=? AND clinic_id=?", [
        clientId,
        req.currentUser.clinic_id,
      ]),
      petId
        ? db.get(
            "SELECT id FROM pets WHERE id=? AND client_id=? AND clinic_id=?",
            [petId, clientId, req.currentUser.clinic_id],
          )
        : Promise.resolve(null),
      doctorId
        ? db.get(
            "SELECT id FROM memberships WHERE id=? AND clinic_id=? AND is_banned=0",
            [doctorId, req.currentUser.clinic_id],
          )
        : Promise.resolve(null),
    ]);
    if (!branch || !client || (petId && !pet) || (doctorId && !doctor) || !items.length)
      return res
        .status(400)
        .json({ error: "Укажите филиал, клиента, питомца и позиции счёта" });
    const permissionError = await validateInvoiceItemPermissions(
      req,
      items,
      branchId,
    );
    if (permissionError)
      return res.status(403).json({ error: permissionError });
    const amount =
      Math.round(items.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
    if (amount < 0)
      return res
        .status(400)
        .json({ error: "Итог счёта не может быть отрицательным" });
    const id = await withTransaction(db, async (tx) => {
      const result = await tx.run(
        "INSERT INTO clinic_invoices (subdomain,clinic_id,canonical_client_id,pet_id,appointment_id,doctor_membership_id,invoice_date,due_date,status,amount,paid_amount,notes,updated_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP,?,'draft',?,0,?,CURRENT_TIMESTAMP)",
        [
          req.currentUser.subdomain,
          branchId,
          clientId,
          petId,
          Number(req.body.appointmentId) || null,
          Number(req.body.doctorId) || null,
          req.body.dueDate || null,
          amount,
          String(req.body.notes || "").slice(0, 2000),
        ],
      );
      for (const item of items)
        await tx.run(
          "INSERT INTO clinic_invoice_items (invoice_id,item_type,reference_id,name,quantity,unit_price,total,tax_code) VALUES (?,?,?,?,?,?,?,?)",
          [
            result.lastID,
            item.itemType,
            item.referenceId,
            item.name,
            item.quantity,
            item.unitPrice,
            item.total,
            item.taxCode,
          ],
        );
      return result.lastID;
    });
    await writeAudit(req, "create", "invoice", id, {
      amount,
      clientId,
      petId,
      branchId,
    });
    res.status(201).json({ id, amount });
  },
);
app.put(
  "/api/billing/invoices/:id",
  requirePermission("billing.invoices.edit_draft"),
  async (req, res) => {
    const invoice = await getInvoice(req, req.params.id);
    if (!invoice) return res.status(404).json({ error: "Счёт не найден" });
    if (invoice.status !== "draft" || Number(invoice.paid_amount) > 0)
      return res
        .status(409)
        .json({ error: "Редактировать можно только неоплаченный черновик" });
    const encounterOrderLine = await db.get(
      "SELECT id FROM encounter_order_lines WHERE invoice_id=? AND status IN ('performed','reversed') LIMIT 1",
      [invoice.id],
    );
    if (encounterOrderLine)
      return res.status(409).json({
        error:
          "Позиции состава приёма изменяются только через приём и не могут быть скрыто заменены в счёте",
      });
    const episodeService = await db.get(
      "SELECT id FROM clinical_episode_services WHERE invoice_id=? AND status='performed' LIMIT 1",
      [invoice.id],
    );
    if (episodeService)
      return res.status(409).json({
        error:
          "Позиции оказанных услуг управляются клиническим эпизодом и не могут быть скрыто заменены в счёте",
      });
    const laboratoryService = await db.get(
      "SELECT id FROM laboratory_order_billing_links WHERE invoice_id=? LIMIT 1",
      [invoice.id],
    );
    if (laboratoryService)
      return res.status(409).json({
        error:
          "Позиции лабораторных исследований управляются заявкой и не могут быть скрыто заменены в счёте",
      });
    const items = normalizeInvoiceItems(req.body.items);
    if (!items.length)
      return res.status(400).json({ error: "Добавьте позиции счёта" });
    const permissionError = await validateInvoiceItemPermissions(
      req,
      items,
      invoice.clinic_id,
    );
    if (permissionError)
      return res.status(403).json({ error: permissionError });
    const amount =
      Math.round(items.reduce((sum, item) => sum + item.total, 0) * 100) / 100;
    if (amount < 0)
      return res
        .status(400)
        .json({ error: "Итог счёта не может быть отрицательным" });
    await withTransaction(db, async (tx) => {
      await tx.run(
        "UPDATE clinic_invoices SET amount=?,notes=?,due_date=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [
          amount,
          String(req.body.notes || "").slice(0, 2000),
          req.body.dueDate || null,
          invoice.id,
        ],
      );
      await tx.run("DELETE FROM clinic_invoice_items WHERE invoice_id=?", [
        invoice.id,
      ]);
      for (const item of items)
        await tx.run(
          "INSERT INTO clinic_invoice_items (invoice_id,item_type,reference_id,name,quantity,unit_price,total,tax_code) VALUES (?,?,?,?,?,?,?,?)",
          [
            invoice.id,
            item.itemType,
            item.referenceId,
            item.name,
            item.quantity,
            item.unitPrice,
            item.total,
            item.taxCode,
          ],
        );
      await tx.run(
        "INSERT INTO clinic_finance_operations (clinic_id,branch_id,invoice_id,operation_type,amount,method,note,account_id) VALUES (?,?,?,'adjustment',?,'other',?,?)",
        [
          req.currentUser.clinic_id,
          invoice.clinic_id,
          invoice.id,
          amount,
          "Редактирование черновика",
          req.currentUser.account_id,
        ],
      );
    });
    await writeAudit(req, "update", "invoice", invoice.id, { amount });
    res.json({ success: true, amount });
  },
);
app.post(
  "/api/billing/invoices/:id/issue",
  requirePermission("billing.invoices.issue"),
  async (req, res) => {
    const invoice = await getInvoice(req, req.params.id);
    if (!invoice) return res.status(404).json({ error: "Счёт не найден" });
    if (invoice.status !== "draft")
      return res.status(409).json({ error: "Выставить можно только черновик" });
    const consumption = await withTransaction(db, async (tx) => {
      const posted = await postServiceConsumptionInTransaction(tx, req, {
        sourceType: "invoice",
        sourceId: invoice.id,
        warehouseId: req.body.warehouseId,
        substitutions: req.body.substitutions,
        idempotencyKey: req.get("Idempotency-Key")
          ? `${req.get("Idempotency-Key")}:inventory`
          : `invoice:${invoice.id}:issue`,
      });
      await tx.run(
        "UPDATE clinic_invoices SET status='open',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='draft'",
        [invoice.id],
      );
      return posted;
    });
    await writeAudit(req, "issue", "invoice", invoice.id, {
      amount: invoice.amount,
      consumptionId: consumption.id,
      inventorySkipped: consumption.status === "skipped",
    });
    res.json({ success: true, consumption });
  },
);
app.post(
  "/api/billing/invoices/:id/payments",
  requirePermission("billing.payments.create"),
  async (req, res) => {
    const invoice = await getInvoice(req, req.params.id);
    if (!invoice) return res.status(404).json({ error: "Счёт не найден" });
    try { res.status(201).json(await processInvoicePayment(db, req, invoice)); }
    catch (error) {
      if (error?.status && error?.code) return res.status(error.status).json({ error: error.message, code: error.code });
      throw error;
    }
  },
);
app.post(
  "/api/billing/invoices/:id/refunds",
  requirePermission("billing.payments.refund"),
  async (req, res) => {
    return res.status(410).json({ error: "Выберите конкретную исходную оплату для возврата", code: "original_payment_required" });
  },
);
app.post(
  "/api/billing/invoices/:id/cancel",
  requirePermission("billing.invoices.cancel"),
  async (req, res) => {
    const invoice = await getInvoice(req, req.params.id);
    if (!invoice) return res.status(404).json({ error: "Счёт не найден" });
    if (Number(invoice.paid_amount) > 0)
      return res
        .status(409)
        .json({ error: "Сначала оформите возврат всех оплат" });
    const reversal = await withTransaction(db, async (tx) => {
      const reversed = await reverseSourceConsumptionsInTransaction(
        tx,
        req,
        "invoice",
        invoice.id,
        String(req.body.note || "Отмена счёта").slice(0, 500),
      );
      await tx.run(
        "UPDATE clinic_invoices SET status='cancelled',cancelled_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=?",
        [invoice.id],
      );
      await tx.run(
        "INSERT INTO clinic_finance_operations (clinic_id,branch_id,invoice_id,operation_type,amount,method,note,account_id) VALUES (?,?,?,'cancellation',0,'other',?,?)",
        [
          req.currentUser.clinic_id,
          invoice.clinic_id,
          invoice.id,
          String(req.body.note || "").slice(0, 500),
          req.currentUser.account_id,
        ],
      );
      return reversed;
    });
    await writeAudit(req, "cancel", "invoice", invoice.id, {
      consumptionIds: reversal.ids,
      reversalMovementIds: reversal.movementIds,
    });
    res.json({ success: true, consumptionReversal: reversal });
  },
);
app.get(
  "/api/billing/payments",
  requirePermission("billing.payments.view"),
  async (req, res) => {
    const where = [
      "o.clinic_id=?",
      "o.operation_type IN ('payment','advance','refund')",
    ];
    const params = [req.currentUser.clinic_id];
    if (req.query.branchId) {
      where.push("o.branch_id=?");
      params.push(Number(req.query.branchId));
    }
    if (req.query.method) {
      where.push("o.method=?");
      params.push(String(req.query.method));
    }
    if (req.query.operationType) {
      where.push("o.operation_type=?");
      params.push(String(req.query.operationType));
    }
    const items = await db.all(
      `SELECT o.id,o.invoice_id AS invoiceId,o.operation_type AS operationType,o.amount,o.method,o.note,o.created_at AS createdAt,b.name AS branchName,COALESCE(c.full_name, ac.full_name, '') AS clientName,COALESCE(p.alias, '') AS petName,a.name AS cashierName
       FROM clinic_finance_operations o
       JOIN clinic_branches b ON b.id=o.branch_id
       LEFT JOIN clinic_invoices i ON i.id=o.invoice_id
       LEFT JOIN clients c ON c.id=i.canonical_client_id
       LEFT JOIN pets p ON p.id=i.pet_id
       LEFT JOIN client_advance_entries ae ON ae.finance_operation_id=o.id AND ae.clinic_id=o.clinic_id
       LEFT JOIN clients ac ON ac.id=ae.client_id
       LEFT JOIN accounts a ON a.id=o.account_id
       WHERE ${where.join(" AND ")}
       ORDER BY o.id DESC LIMIT 500`,
      params,
    );
    res.json({ items });
  },
);
app.get(
  "/api/billing/reports/summary",
  requirePermission("billing.reports.view"),
  async (req, res) => {
    const from = String(
        req.query.from ||
          new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10),
      ),
      to = String(req.query.to || new Date().toISOString().slice(0, 10));
    const branchId = Number(req.query.branchId) || null;
    if (branchId && !(await validateBranchAccess(req, branchId))) {
      return res.status(404).json({ error: "Филиал не найден" });
    }
    const opsWhere = [
      "clinic_id=?",
      "date(created_at) BETWEEN date(?) AND date(?)",
    ];
    const opsParams = [req.currentUser.clinic_id, from, to];
    if (branchId) {
      opsWhere.push("branch_id=?");
      opsParams.push(branchId);
    }
    const summary = await db.get(
      `SELECT
         COALESCE(SUM(CASE WHEN (operation_type='payment' AND method!='advance') OR operation_type='advance' THEN amount ELSE 0 END),0) AS revenue,
         COALESCE(SUM(CASE WHEN operation_type='payment' AND method='advance' THEN amount ELSE 0 END),0) AS advanceApplied,
         COALESCE(SUM(CASE WHEN operation_type='refund' THEN -amount ELSE 0 END),0) AS refunds,
         COUNT(DISTINCT CASE WHEN operation_type='payment' THEN invoice_id END) AS paidInvoices
       FROM clinic_finance_operations
       WHERE ${opsWhere.join(" AND ")}`,
      opsParams,
    );
    const methods = await db.all(
      `SELECT method, ROUND(SUM(amount), 2) AS amount
       FROM clinic_finance_operations
       WHERE ${opsWhere.join(" AND ")}
         AND operation_type IN ('payment','advance','refund')
         AND NOT (operation_type='payment' AND method='advance')
       GROUP BY method
       HAVING ABS(SUM(amount)) > 0.001
       ORDER BY amount DESC`,
      opsParams,
    );
    const debtWhere = [
      "subdomain=?",
      "status IN ('open','partial','overdue')",
    ];
    const debtParams = [req.currentUser.subdomain];
    if (branchId) {
      debtWhere.push("clinic_id=?");
      debtParams.push(branchId);
    }
    const debt = await db.get(
      `SELECT COALESCE(SUM(CASE WHEN amount-paid_amount > 0 THEN amount-paid_amount ELSE 0 END),0) AS debt, COUNT(*) AS debtInvoices
       FROM clinic_invoices
       WHERE ${debtWhere.join(" AND ")}`,
      debtParams,
    );
    const billedWhere = [
      "subdomain=?",
      "status NOT IN ('draft','cancelled')",
      "date(invoice_date) BETWEEN date(?) AND date(?)",
    ];
    const billedParams = [req.currentUser.subdomain, from, to];
    if (branchId) {
      billedWhere.push("clinic_id=?");
      billedParams.push(branchId);
    }
    const billed = await db.get(
      `SELECT COALESCE(SUM(amount),0) AS billedTotal, COUNT(*) AS billedInvoices
       FROM clinic_invoices
       WHERE ${billedWhere.join(" AND ")}`,
      billedParams,
    );
    const revenue = Number(summary?.revenue || 0);
    const refunds = Number(summary?.refunds || 0);
    res.json({
      from,
      to,
      branchId,
      summary: {
        revenue,
        refunds,
        netRevenue: Math.round((revenue - refunds) * 100) / 100,
        advanceApplied: Number(summary?.advanceApplied || 0),
        paidInvoices: Number(summary?.paidInvoices || 0),
        billedTotal: Number(billed?.billedTotal || 0),
        billedInvoices: Number(billed?.billedInvoices || 0),
        debt: Number(debt?.debt || 0),
        debtInvoices: Number(debt?.debtInvoices || 0),
      },
      methods: methods.map((m) => ({ method: m.method, amount: Number(m.amount || 0) })),
    });
  },
);
app.get(
  "/api/billing/cash-shifts",
  requirePermission("billing.cash.view"),
  async (req, res) => {
    const ownOnly = !req.currentUser.permissions.includes(
      "billing.cash.view_all_shifts",
    );
    const items = await db.all(
      `SELECT s.id,s.branch_id AS branchId,b.name AS branchName,s.status,s.opening_balance AS openingBalance,
       s.closing_balance AS closingBalance,s.opened_at AS openedAt,s.closed_at AS closedAt,
       oa.name AS openedBy,ca.name AS closedBy,
       COALESCE((SELECT SUM(o.amount) FROM clinic_finance_operations o WHERE o.cash_shift_id=s.id AND o.method='cash'),0) AS operationsTotal,
       s.opening_balance+COALESCE((SELECT SUM(o.amount) FROM clinic_finance_operations o WHERE o.cash_shift_id=s.id AND o.method='cash'),0) AS expectedBalance
       FROM clinic_cash_shifts s JOIN clinic_branches b ON b.id=s.branch_id
       LEFT JOIN accounts oa ON oa.id=s.opened_by_account_id LEFT JOIN accounts ca ON ca.id=s.closed_by_account_id
       WHERE s.clinic_id=? ${ownOnly ? "AND s.opened_by_account_id=?" : ""} ORDER BY s.id DESC LIMIT 100`,
      ownOnly
        ? [req.currentUser.clinic_id, req.currentUser.account_id]
        : [req.currentUser.clinic_id],
    );
    res.json({ items });
  },
);
app.get(
  "/api/billing/cash-shifts/:id/operations",
  requirePermission("billing.cash.view"),
  async (req, res) => {
    const ownOnly = !req.currentUser.permissions.includes(
      "billing.cash.view_all_shifts",
    );
    const shift = await db.get(
      `SELECT id FROM clinic_cash_shifts WHERE id=? AND clinic_id=? ${ownOnly ? "AND opened_by_account_id=?" : ""}`,
      ownOnly
        ? [Number(req.params.id), req.currentUser.clinic_id, req.currentUser.account_id]
        : [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!shift)
      return res.status(404).json({ error: "Кассовая смена не найдена" });
    const items = await db.all(
      "SELECT id,invoice_id AS invoiceId,operation_type AS operationType,amount,method,note,created_at AS createdAt FROM clinic_finance_operations WHERE cash_shift_id=? ORDER BY id",
      [shift.id],
    );
    res.json({ items });
  },
);
app.post(
  "/api/billing/cash-shifts/open",
  requirePermission("billing.cash.open"),
  async (req, res) => {
    const branchId = Number(req.body.branchId),
      openingBalance = Number(req.body.openingBalance || 0);
    if (
      !(await validateBranchAccess(req, branchId)) ||
      !Number.isFinite(openingBalance)
    )
      return res.status(400).json({ error: "Некорректный филиал или остаток" });
    const open = await db.get(
      "SELECT id FROM clinic_cash_shifts WHERE clinic_id=? AND branch_id=? AND status='open'",
      [req.currentUser.clinic_id, branchId],
    );
    if (open)
      return res
        .status(409)
        .json({ error: "Кассовая смена филиала уже открыта" });
    const result = await db.run(
      "INSERT INTO clinic_cash_shifts (clinic_id,branch_id,opening_balance,opened_by_account_id) VALUES (?,?,?,?)",
      [
        req.currentUser.clinic_id,
        branchId,
        openingBalance,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "open", "cash_shift", result.lastID, {
      branchId,
      openingBalance,
    });
    res.status(201).json({ id: result.lastID });
  },
);
app.post(
  "/api/billing/cash-shifts/:id/close",
  requirePermission("billing.cash.close"),
  async (req, res) => {
    const shift = await db.get(
      "SELECT * FROM clinic_cash_shifts WHERE id=? AND clinic_id=? AND status='open'",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    const closingBalance = Number(req.body.closingBalance);
    if (!shift || !Number.isFinite(closingBalance))
      return res.status(400).json({ error: "Некорректная смена или остаток" });
    const operations = await db.get(
      "SELECT COALESCE(SUM(amount),0) AS total FROM clinic_finance_operations WHERE cash_shift_id=? AND method='cash'",
      [shift.id],
    );
    const expectedBalance =
      Number(shift.opening_balance) + Number(operations.total || 0);
    const difference =
      Math.round((closingBalance - expectedBalance) * 100) / 100;
    const differenceNote = String(req.body.differenceNote || "")
      .trim()
      .slice(0, 500);
    if (
      difference !== 0 &&
      !req.currentUser.permissions.includes("billing.cash.resolve_difference")
    )
      return res
        .status(403)
        .json({ error: "Недостаточно прав для закрытия смены с расхождением" });
    if (difference !== 0 && !differenceNote)
      return res
        .status(400)
        .json({ error: "Укажите причину кассового расхождения" });
    const methods = await db.all(
      "SELECT method,ROUND(SUM(amount),2) amount FROM clinic_finance_operations WHERE cash_shift_id=? GROUP BY method ORDER BY method",
      [shift.id],
    );
    await withTransaction(db, async (tx) => {
      await tx.run(
        "UPDATE clinic_cash_shifts SET status='closed',closing_balance=?,difference_note=?,closed_by_account_id=?,closed_at=CURRENT_TIMESTAMP WHERE id=? AND status='open'",
        [closingBalance, differenceNote, req.currentUser.account_id, shift.id],
      );
      await tx.run(
        "INSERT INTO cash_shift_reconciliations (id,clinic_id,cash_shift_id,opening_minor,expected_cash_minor,counted_cash_minor,difference_minor,methods_json,note,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
        [crypto.randomUUID(), req.currentUser.clinic_id, shift.id, Math.round(Number(shift.opening_balance)*100), Math.round(expectedBalance*100), Math.round(closingBalance*100), Math.round(difference*100), JSON.stringify(methods), differenceNote, req.currentUser.account_id],
      );
    });
    await writeAudit(req, "close", "cash_shift", shift.id, {
      closingBalance,
      expectedBalance,
      difference,
      differenceNote,
    });
    res.json({ success: true });
  },
);

app.get(
  "/api/vaccines",
  requirePermission("vaccinations.view"),
  async (req, res) => {
    const where = ["vc.clinic_id=?"];
    const params = [req.currentUser.clinic_id];
    const statusFilter = String(req.query.status || "").trim();
    if (statusFilter === "active" || statusFilter === "archived") {
      where.push("vc.status=?");
      params.push(statusFilter);
    }
    const q = String(req.query.q || "").trim().toLowerCase();
    if (q) {
      where.push("(lower(vc.name) LIKE ? OR lower(vc.manufacturer) LIKE ? OR lower(vc.disease) LIKE ? OR lower(vc.species) LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    const items = await db.all(
      `SELECT vc.id,vc.name,vc.manufacturer,vc.species,vc.disease,
         vc.default_scheme AS defaultScheme,vc.default_interval_days AS defaultIntervalDays,
         vc.service_id AS serviceId,COALESCE(s.name,'') AS serviceName,vc.status,
         (SELECT COUNT(*) FROM vaccination_records vr WHERE vr.clinic_id=vc.clinic_id AND vr.vaccine_id=vc.id AND COALESCE(vr.status,'active')!='cancelled') AS usageCount
       FROM vaccine_catalog vc
       LEFT JOIN clinic_services s ON s.id=vc.service_id AND s.clinic_id=vc.clinic_id
       WHERE ${where.join(" AND ")}
       ORDER BY vc.status,vc.name`,
      params,
    );
    res.json({ items });
  },
);
app.post(
  "/api/vaccines",
  requirePermission("vaccinations.manage"),
  async (req, res) => {
    const name = String(req.body.name || "")
      .trim()
      .slice(0, 200);
    if (!name)
      return res.status(400).json({ error: "Укажите название вакцины" });
    const manufacturer = String(req.body.manufacturer || "").trim().slice(0, 200);
    const intervalRaw = req.body.defaultIntervalDays;
    let defaultIntervalDays = null;
    if (intervalRaw !== undefined && intervalRaw !== null && String(intervalRaw).trim() !== "") {
      const parsed = Number(intervalRaw);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
        return res.status(400).json({ error: "Интервал ревакцинации должен быть целым числом от 1 до 3650 дней" });
      }
      defaultIntervalDays = parsed;
    }
    const serviceId = Number(req.body.serviceId) || null;
    if (
      serviceId &&
      !(await db.get(
        "SELECT id FROM clinic_services WHERE id=? AND clinic_id=? AND status='active'",
        [serviceId, req.currentUser.clinic_id],
      ))
    )
      return res.status(400).json({ error: "Выберите активную услугу текущей клиники" });
    const duplicate = await db.get(
      "SELECT id FROM vaccine_catalog WHERE clinic_id=? AND lower(name)=lower(?) AND lower(manufacturer)=lower(?)",
      [req.currentUser.clinic_id, name, manufacturer],
    );
    if (duplicate) {
      return res.status(409).json({ error: "Вакцина с таким названием и производителем уже есть в справочнике" });
    }
    const result = await db.run(
      "INSERT INTO vaccine_catalog (clinic_id,name,manufacturer,species,disease,default_scheme,default_interval_days,service_id,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?)",
      [
        req.currentUser.clinic_id,
        name,
        manufacturer,
        String(req.body.species || "").trim().slice(0, 120),
        String(req.body.disease || "").trim().slice(0, 300),
        String(req.body.defaultScheme || "").trim().slice(0, 300),
        defaultIntervalDays,
        serviceId,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "create", "vaccine", result.lastID, { name });
    res.status(201).json({ id: result.lastID });
  },
);
app.patch(
  "/api/vaccines/:id",
  requirePermission("vaccinations.manage"),
  async (req, res) => {
    const id = Number(req.params.id);
    const existing = await db.get(
      "SELECT * FROM vaccine_catalog WHERE id=? AND clinic_id=?",
      [id, req.currentUser.clinic_id],
    );
    if (!existing) return res.status(404).json({ error: "Вакцина не найдена" });
    const name = req.body.name !== undefined
      ? String(req.body.name || "").trim().slice(0, 200)
      : existing.name;
    if (!name) return res.status(400).json({ error: "Укажите название вакцины" });
    const manufacturer = req.body.manufacturer !== undefined
      ? String(req.body.manufacturer || "").trim().slice(0, 200)
      : existing.manufacturer;
    const species = req.body.species !== undefined
      ? String(req.body.species || "").trim().slice(0, 120)
      : existing.species;
    const disease = req.body.disease !== undefined
      ? String(req.body.disease || "").trim().slice(0, 300)
      : existing.disease;
    const defaultScheme = req.body.defaultScheme !== undefined
      ? String(req.body.defaultScheme || "").trim().slice(0, 300)
      : existing.default_scheme;
    let defaultIntervalDays = existing.default_interval_days;
    if (req.body.defaultIntervalDays !== undefined) {
      if (req.body.defaultIntervalDays === null || String(req.body.defaultIntervalDays).trim() === "") {
        defaultIntervalDays = null;
      } else {
        const parsed = Number(req.body.defaultIntervalDays);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 3650) {
          return res.status(400).json({ error: "Интервал ревакцинации должен быть целым числом от 1 до 3650 дней" });
        }
        defaultIntervalDays = parsed;
      }
    }
    let serviceId = existing.service_id;
    if (req.body.serviceId !== undefined) {
      serviceId = Number(req.body.serviceId) || null;
      if (
        serviceId &&
        !(await db.get(
          "SELECT id FROM clinic_services WHERE id=? AND clinic_id=? AND status='active'",
          [serviceId, req.currentUser.clinic_id],
        ))
      ) {
        return res.status(400).json({ error: "Выберите активную услугу текущей клиники" });
      }
    }
    const status = req.body.status !== undefined ? String(req.body.status) : existing.status;
    if (status !== "active" && status !== "archived") {
      return res.status(400).json({ error: "Некорректный статус вакцины" });
    }
    const duplicate = await db.get(
      "SELECT id FROM vaccine_catalog WHERE clinic_id=? AND id<>? AND lower(name)=lower(?) AND lower(manufacturer)=lower(?)",
      [req.currentUser.clinic_id, id, name, manufacturer],
    );
    if (duplicate) {
      return res.status(409).json({ error: "Вакцина с таким названием и производителем уже есть в справочнике" });
    }
    await db.run(
      `UPDATE vaccine_catalog
       SET name=?,manufacturer=?,species=?,disease=?,default_scheme=?,default_interval_days=?,service_id=?,status=?,updated_at=CURRENT_TIMESTAMP
       WHERE id=? AND clinic_id=?`,
      [name, manufacturer, species, disease, defaultScheme, defaultIntervalDays, serviceId, status, id, req.currentUser.clinic_id],
    );
    await writeAudit(req, "update", "vaccine", id, { name, status });
    res.json({ id, status });
  },
);

/* ───── Pet anamnesis reference catalogs ───── */
const PET_SPECIES_KEYS = ["dog", "cat", "bird", "reptile", "other"];
function isForeignPetCatalogName(type, species, name) {
  const normalized = String(name || "").toLocaleLowerCase("ru");
  const currentHas = petAnamnesisCatalogItems(type, species)
    .some((item) => item.name.toLocaleLowerCase("ru") === normalized);
  if (currentHas) return false;
  return PET_SPECIES_KEYS.some((otherSpecies) => otherSpecies !== species &&
    petAnamnesisCatalogItems(type, otherSpecies)
      .some((item) => item.name.toLocaleLowerCase("ru") === normalized));
}

app.get(
  "/api/pet-anamnesis-catalog",
  requirePermission("pets.view"),
  async (req, res) => {
    const type = String(req.query.type || "").trim();
    if (!PET_ANAMNESIS_CATALOG_TYPES.has(type))
      return res.status(400).json({ error: "Неизвестный справочник анамнеза" });
    const allowedSpecies = new Set(["dog", "cat", "bird", "reptile", "other"]);
    const species = String(req.query.species || "").trim();
    if (!allowedSpecies.has(species))
      return res.status(400).json({ error: "Сначала укажите вид животного" });
    const search = String(req.query.search || "").trim().toLocaleLowerCase("ru");
    const builtIn = petAnamnesisCatalogItems(type, species).map((item, index) => ({
      id: `system-${type}-${index}`,
      name: item.name,
      group: item.group,
      species: item.species,
      custom: false,
    }));
    const custom = await db.all(
      `SELECT id,name,group_name AS 'group',species,1 AS custom
       FROM pet_anamnesis_catalog_entries
       WHERE clinic_id=? AND catalog_type=? AND species=?
       ORDER BY group_name,name`,
      [req.currentUser.clinic_id, type, species],
    );
    const items = [...custom, ...builtIn]
      .filter((item) => !search || smartValueMatches(item.name, search))
      .sort((a, b) => a.group.localeCompare(b.group, "ru") || a.name.localeCompare(b.name, "ru"));
    res.json({ items });
  },
);

app.post(
  "/api/pet-anamnesis-catalog",
  requirePermission("medical_records.write"),
  async (req, res) => {
    const type = String(req.body.type || "").trim();
    if (!PET_ANAMNESIS_CATALOG_TYPES.has(type))
      return res.status(400).json({ error: "Неизвестный справочник анамнеза" });
    const name = String(req.body.name || "").trim().slice(0, 200);
    if (!name) return res.status(400).json({ error: "Введите название" });
    const allowedSpecies = new Set(["dog", "cat", "bird", "reptile", "other"]);
    const species = String(req.body.species || "").trim();
    if (!allowedSpecies.has(species))
      return res.status(400).json({ error: "Сначала укажите вид животного" });
    if (isForeignPetCatalogName(type, species, name))
      return res.status(409).json({ error: "Этот вариант относится к другому виду животного" });
    const group = String(req.body.group || "Свои варианты").trim().slice(0, 100) || "Свои варианты";
    const existing = await db.get(
      `SELECT id,name,group_name AS 'group',species,1 AS custom
       FROM pet_anamnesis_catalog_entries
       WHERE clinic_id=? AND catalog_type=? AND lower(name)=lower(?) AND species=?`,
      [req.currentUser.clinic_id, type, name, species],
    );
    if (existing) return res.json({ item: existing });
    const result = await db.run(
      `INSERT INTO pet_anamnesis_catalog_entries
       (clinic_id,catalog_type,name,group_name,species,created_by_account_id) VALUES (?,?,?,?,?,?)`,
      [req.currentUser.clinic_id, type, name, group, species, req.currentUser.account_id],
    );
    await writeAudit(req, "create", "pet_anamnesis_catalog_entry", result.lastID, { type, name });
    res.status(201).json({ item: { id: result.lastID, name, group, species, custom: true } });
  },
);

/* ───── Food Catalog ───── */
app.get(
  "/api/food-catalog",
  requirePermission("pets.view"),
  async (req, res) => {
    const where = ["clinic_id=?"];
    const params = [req.currentUser.clinic_id];
    if (req.query.species) { where.push("species=? OR species='all'"); params.push(req.query.species); }
    if (req.query.category) { where.push("category=?"); params.push(req.query.category); }
    if (req.query.search) {
      const smart = buildSmartCondition(
        ["name", "manufacturer"],
        String(req.query.search).trim(),
      );
      where.push(`(${smart.sql})`);
      params.push(...smart.params);
    }
    const items = await db.all(
      `SELECT id,name,manufacturer,country,category,species,segment,status FROM food_catalog WHERE ${where.join(" AND ")} ORDER BY name`,
      params,
    );
    res.json({ items });
  },
);
app.post(
  "/api/food-catalog",
  requirePermission("pets.manage"),
  async (req, res) => {
    const name = String(req.body.name || "").trim().slice(0, 200);
    if (!name) return res.status(400).json({ error: "Укажите название корма" });
    const existing = await db.get(
      "SELECT id FROM food_catalog WHERE clinic_id=? AND lower(name)=lower(?)",
      [req.currentUser.clinic_id, name],
    );
    if (existing) return res.status(409).json({ error: "Такой корм уже есть в справочнике" });
    const result = await db.run(
      "INSERT INTO food_catalog (clinic_id,name,manufacturer,country,category,species,segment) VALUES (?,?,?,?,?,?,?)",
      [req.currentUser.clinic_id, name, String(req.body.manufacturer || "").trim(), String(req.body.country || "").trim(), String(req.body.category || "").trim(), String(req.body.species || "all").trim(), String(req.body.segment || "").trim()],
    );
    res.status(201).json({ id: result.lastID });
  },
);
app.put(
  "/api/food-catalog/:id",
  requirePermission("pets.manage"),
  async (req, res) => {
    const id = Number(req.params.id);
    const name = String(req.body.name || "").trim().slice(0, 200);
    if (!name) return res.status(400).json({ error: "Укажите название корма" });
    await db.run(
      "UPDATE food_catalog SET name=?,manufacturer=?,country=?,category=?,species=?,segment=? WHERE id=? AND clinic_id=?",
      [name, String(req.body.manufacturer || "").trim(), String(req.body.country || "").trim(), String(req.body.category || "").trim(), String(req.body.species || "all").trim(), String(req.body.segment || "").trim(), id, req.currentUser.clinic_id],
    );
    res.json({ success: true });
  },
);

/* ───── Seed: Vaccines ───── */
app.post(
  "/api/vaccines/seed",
  requirePermission("vaccinations.manage"),
  async (req, res) => {
    const count = await db.get("SELECT COUNT(*) as c FROM vaccine_catalog WHERE clinic_id=?", [req.currentUser.clinic_id]);
    if (count.c > 0) return res.json({ message: "Справочник уже заполнен", created: 0 });
    const vaccines = [
      ["Нобивак DHPPi","Zoetis","Собаки","Чума, гепатит, парвовироз, парагрип, лептоспироз","6-8 нед → 10-12 нед → ежегодно",365],
      ["Нобивак Puppy DP","Zoetis","Собаки","Чума, парвовироз (щенки)","4 нед → 6-8 нед",365],
      ["Нобивак Lepto","Zoetis","Собаки","Лептоспироз (4 серовара)","С 8-10 нед, через 2-3 нед повторно",365],
      ["Нобивак Rabies","Zoetis","Собаки","Бешенство","С 12 нед, ежегодно",365],
      ["Эурикан DHPPi2+L","Boehringer Ingelheim","Собаки","Чума, гепатит, парвовироз, парагрип, лептоспироз","7-8 нед → 12 нед → 16 нед → ежегодно",365],
      ["Эурикан R","Boehringer Ingelheim","Собаки","Бешенство","С 12 нед, ежегодно",365],
      ["Вангард Плюс 5/L4","Zoetis","Собаки","Чума, гепатит, парвовироз, парагрип, лептоспироз","6-8 нед → 9-12 нед → ежегодно",365],
      ["Вангард Плюс 5/L4 RV","Zoetis","Собаки","Чума, гепатит, парвовироз, парагрип, лептоспироз, бешенство","6-8 нед → 9-12 нед → ежегодно",365],
      ["Мультикан-8","БиАгро","Собаки","Чума, парвовироз, аденовироз, лептоспироз, бешенство","8-10 нед → 11-12 нед → ежегодно",365],
      ["Канивак CHPPiL","Virbac","Собаки","Чума, гепатит, парвовироз, парагрип, лептоспироз","7-8 нед → 12 нед → ежегодно",365],
      ["Астерион DHPPi+LR","Zoetis","Собаки","Чума, гепатит, парвовироз, парагрип, лептоспироз, бешенство","8-12 нед → ежегодно",365],
      ["Биовак-DPA","Биоцентр","Собаки","Чума, парвовироз, аденовироз","8-12 нед → ежегодно",365],
      ["Биовак-DPAL","Биоцентр","Собаки","Чума, парвовироз, аденовироз, лептоспироз","8-12 нед → ежегодно",365],
      ["Биовак-P","Биоцентр","Собаки","Парвовироз","8-12 нед → ежегодно",365],
      ["Биовак-L","Биоцентр","Собаки","Лептоспироз","8-12 нед → ежегодно",365],
      ["Рабизин","Merial / Elanco","Собаки","Бешенство","С 12 нед, ежегодно",365],
      ["Гексадог","Merial / Elanco","Собаки","Чума, аденовироз, парвовироз, лептоспироз, бешенство, коронавироз","7-8 нед → 12 нед → ежегодно",365],
      ["Эприкот","ARIES","Собаки","Чума, энцефалит, лептоспироз, бешенство","8-12 нед → ежегодно",365],
      ["Рабикан","ФКП ВНИИЗМ","Собаки","Бешенство (живая)","С 3 мес, ежегодно",365],
      ["Нобивак Tricat Trio","Zoetis","Кошки","Панлейкопения, герпесвирус, калицивироз","8-12 нед → через 3-4 нед → ежегодно",365],
      ["Нобивак Bb","Zoetis","Кошки","Бордетеллез","С 8 нед, ежегодно",365],
      ["Фел-о-цел 4","Boehringer Ingelheim","Кошки","Панлейкопения, герпесвирус, калицивироз, хламидиоз","8-12 нед → через 3-4 нед → ежегодно",365],
      ["Фелоцит-4","Virbac","Кошки","Панлейкопения, герпесвирус, калицивироз, хламидиоз","8-12 нед → через 3-4 нед → ежегодно",365],
      ["Канивак CHF","Virbac","Кошки","Панлейкопения, герпесвирус, калицивироз","8-12 нед → через 3-4 нед → ежегодно",365],
      ["Квадрикат","Merial / Elanco","Кошки","Чума кошек, парвовироз, калицивироз, герпесвирус","8-12 нед → через 3-4 нед → ежегодно",365],
      ["Мультифел-4","БиАгро","Кошки","Панлейкопения, герпесвирус, калицивироз, хламидиоз","8-12 нед → через 3-4 нед → ежегодно",365],
      ["Панливец","Биоцентр","Кошки","Панлейкопения, калицивироз, герпесвирус","8-12 нед → ежегодно",365],
      ["Вакцикал","Ветзвероцентр","Кошки","Калицивироз, герпесвирус, панлейкопения","8-12 нед → ежегодно",365],
      ["Феловакс-4","Elanco","Кошки","Панлейкопения, герпесвирус, калицивироз, хламидиоз","8-12 нед → ежегодно",365],
    ];
    let created = 0;
    for (const v of vaccines) {
      await db.run(
        "INSERT INTO vaccine_catalog (clinic_id,name,manufacturer,species,disease,default_scheme,default_interval_days,created_by_account_id) VALUES (?,?,?,?,?,?,?,?)",
        [req.currentUser.clinic_id, v[0], v[1], v[2], v[3], v[4], v[5], req.currentUser.account_id],
      );
      created++;
    }
    res.json({ message: `Добавлено ${created} вакцин`, created });
  },
);

/* ───── Seed: Food Catalog ───── */
app.post(
  "/api/food-catalog/seed",
  requirePermission("pets.manage"),
  async (req, res) => {
    const count = await db.get("SELECT COUNT(*) as c FROM food_catalog WHERE clinic_id=?", [req.currentUser.clinic_id]);
    if (count.c > 0) return res.json({ message: "Справочник уже заполнен", created: 0 });
    const foods = [
      // === Сухой корм — Премиум ===
      ["Pro Plan","Nestlé / Purina","Франция","dry","dog","premium"],
      ["Pro Plan","Nestlé / Purina","Франция","dry","cat","premium"],
      ["Pro Plan (ветдиет)","Nestlé / Purina","Франция","vet_diet","dog","premium"],
      ["Pro Plan (ветдиет)","Nestlé / Purina","Франция","vet_diet","cat","premium"],
      ["Chappi","Mars","Россия","dry","dog","economy"],
      ["Pedigree","Mars","Россия","dry","dog","economy"],
      ["Whiskas","Mars","Россия","dry","cat","economy"],
      ["Kitekat","Mars","Россия","dry","cat","economy"],
      // === Сухой корм — Супер-премиум ===
      ["Royal Canin","Royal Canin","Франция","dry","dog","super_premium"],
      ["Royal Canin","Royal Canin","Франция","dry","cat","super_premium"],
      ["Royal Canin (ветдиет)","Royal Canin","Франция","vet_diet","dog","super_premium"],
      ["Royal Canin (ветдиет)","Royal Canin","Франция","vet_diet","cat","super_premium"],
      ["Hill's Science Plan","Colgate-Palmolive","США","dry","dog","super_premium"],
      ["Hill's Science Plan","Colgate-Palmolive","США","dry","cat","super_premium"],
      ["Hill's Prescription Diet","Colgate-Palmolive","США","vet_diet","dog","super_premium"],
      ["Hill's Prescription Diet","Colgate-Palmolive","США","vet_diet","cat","super_premium"],
      ["Happy Dog","Interquell","Германия","dry","dog","super_premium"],
      ["Happy Cat","Interquell","Германия","dry","cat","super_premium"],
      ["Josera","Josera","Германия","dry","dog","super_premium"],
      ["Josera","Josera","Германия","dry","cat","super_premium"],
      ["Brit Care","Vafo","Чехия","dry","dog","super_premium"],
      ["Brit Care","Vafo","Чехия","dry","cat","super_premium"],
      ["Fitmin","Vafo","Чехия","dry","dog","super_premium"],
      ["Fitmin","Vafo","Чехия","dry","cat","super_premium"],
      ["Sanabelle","Bewital","Германия","dry","cat","super_premium"],
      ["Sterling","Bewital","Германия","dry","cat","super_premium"],
      ["Dynamics","Россия","Россия","dry","dog","super_premium"],
      ["Dynamics","Россия","Россия","dry","cat","super_premium"],
      ["Dr. Alders","Россия","Россия","dry","dog","super_premium"],
      ["Dr. Alders","Россия","Россия","dry","cat","super_premium"],
      ["Probalance","Россия","Россия","dry","dog","super_premium"],
      ["Probalance","Россия","Россия","dry","cat","super_premium"],
      ["Ночной Охотник","Россия","Россия","dry","dog","super_premium"],
      ["Ночной Охотник","Россия","Россия","dry","cat","super_premium"],
      ["Волька","Россия","Россия","dry","dog","super_premium"],
      ["Клуб 4 Лапы","Россия","Россия","dry","dog","premium"],
      ["Клуб 4 Лапы","Россия","Россия","dry","cat","premium"],
      ["Мнямс","Россия","Россия","dry","dog","premium"],
      ["Мнямс","Россия","Россия","dry","cat","premium"],
      // === Сухой корм — Холистик ===
      ["Acana","Champion Petfoods","Канада","dry","dog","holistic"],
      ["Acana","Champion Petfoods","Канада","dry","cat","holistic"],
      ["Orijen","Champion Petfoods","Канада","dry","dog","holistic"],
      ["Orijen","Champion Petfoods","Канада","dry","cat","holistic"],
      ["Taste of the Wild","Scott Pet","США","dry","dog","holistic"],
      ["Taste of the Wild","Scott Pet","США","dry","cat","holistic"],
      ["Now Fresh","Petcurean","Канада","dry","dog","holistic"],
      ["Now Fresh","Petcurean","Канада","dry","cat","holistic"],
      ["Go!","Petcurean","Канада","dry","dog","holistic"],
      ["Go!","Petcurean","Канада","dry","cat","holistic"],
      ["Canidae","Canidae","США","dry","dog","holistic"],
      ["Canidae","Canidae","США","dry","cat","holistic"],
      ["Tomojo","Tomojo","Франция","dry","dog","holistic"],
      ["Tomojo","Tomojo","Франция","dry","cat","holistic"],
      ["Grandorf","Grandorf","Бельгия/Россия","dry","dog","holistic"],
      ["Grandorf","Grandorf","Бельгия/Россия","dry","cat","holistic"],
      // === Влажный корм ===
      ["Animonda Carny","Animonda","Германия","wet","dog","premium"],
      ["Animonda Carny","Animonda","Германия","wet","cat","premium"],
      ["Schesir","Almo Nature","Италия","wet","cat","super_premium"],
      ["GranataPet","Dehner","Германия","wet","cat","super_premium"],
      ["Catz Finefood","Catz Finefood","Германия","wet","cat","holistic"],
      ["Feringa","Mühlenfleisch","Германия","wet","cat","holistic"],
      ["Rocco","Rocco","Германия","wet","dog","premium"],
      ["Terra Canis","Terra Canis","Германия","wet","dog","super_premium"],
      ["Pro Plan (влажный)","Nestlé / Purina","Франция","wet","dog","super_premium"],
      ["Pro Plan (влажный)","Nestlé / Purina","Франция","wet","cat","super_premium"],
      ["Royal Canin (влажный)","Royal Canin","Франция","wet","dog","super_premium"],
      ["Royal Canin (влажный)","Royal Canin","Франция","wet","cat","super_premium"],
      ["Hill's (влажный)","Colgate-Palmolive","США","wet","dog","super_premium"],
      ["Hill's (влажный)","Colgate-Palmolive","США","wet","cat","super_premium"],
      ["Мнямс (влажный)","Россия","Россия","wet","dog","premium"],
      ["Мнямс (влажный)","Россия","Россия","wet","cat","premium"],
      ["Клуб 4 Лапы (влажный)","Россия","Россия","wet","dog","premium"],
      ["Клуб 4 Лапы (влажный)","Россия","Россия","wet","cat","premium"],
      ["Ночной Охотник (влажный)","Россия","Россия","wet","dog","super_premium"],
      ["Ночной Охотник (влажный)","Россия","Россия","wet","cat","super_premium"],
      // === Лакомства ===
      ["DentaLife","Nestlé / Purina","Франция","treats","dog","treats"],
      ["Dentastix","Mars","Франция","treats","dog","treats"],
      ["Dreamies","Mars","Франция","treats","cat","treats"],
      ["Gimpet","Gimborn","Германия","treats","cat","treats"],
      ["Beaphar","Beaphar","Нидерланды","treats","dog","treats"],
      ["Beaphar","Beaphar","Нидерланды","treats","cat","treats"],
      ["Canvit","Canvit","Чехия","supplement","dog","supplement"],
      ["Canvit","Canvit","Чехия","supplement","cat","supplement"],
      ["8in1","Spectrum Brands","США","treats","dog","treats"],
      ["Бау-Мяу","Россия","Россия","treats","cat","treats"],
      ["Лесной бальзам","Россия","Россия","treats","dog","treats"],
      // === Ветеринарные диеты ===
      ["VetLife","Farmina","Украина","vet_diet","dog","super_premium"],
      ["VetLife","Farmina","Украина","vet_diet","cat","super_premium"],
      ["Fitmin (ветдиет)","Vafo","Чехия","vet_diet","dog","super_premium"],
      ["Fitmin (ветдиет)","Vafo","Чехия","vet_diet","cat","super_premium"],
      // === Сырое / BARF ===
      ["Экомясо","Россия","Россия","raw","dog","raw"],
      ["Экомясо","Россия","Россия","raw","cat","raw"],
      ["Родные корма","Россия","Россия","raw","dog","raw"],
      ["Родные корма","Россия","Россия","raw","cat","raw"],
      ["МЯСОБУМ","Россия","Россия","raw","dog","raw"],
      ["СыроДар","Россия","Россия","raw","dog","raw"],
      ["СыроДар","Россия","Россия","raw","cat","raw"],
    ];
    let created = 0;
    for (const f of foods) {
      await db.run(
        "INSERT INTO food_catalog (clinic_id,name,manufacturer,country,category,species,segment) VALUES (?,?,?,?,?,?,?)",
        [req.currentUser.clinic_id, f[0], f[1], f[2], f[3], f[4], f[5]],
      );
      created++;
    }
    res.json({ message: `Добавлено ${created} кормов`, created });
  },
);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function parseOptionalIsoDate(raw, label) {
  const text = String(raw || "").trim();
  if (!text) return null;
  if (!ISO_DATE_RE.test(text)) {
    const err = new Error(`${label}: укажите дату в формате ГГГГ-ММ-ДД`);
    err.status = 400;
    throw err;
  }
  const d = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== text) {
    const err = new Error(`${label}: некорректная дата`);
    err.status = 400;
    throw err;
  }
  return text;
}

app.get(
  "/api/vaccinations",
  requirePermission("vaccinations.view"),
  async (req, res) => {
    const clinicId = req.currentUser.clinic_id;
    const where = ["v.clinic_id=?"];
    const params = [clinicId];
    const summaryWhere = ["v.clinic_id=?"];
    const summaryParams = [clinicId];
    if (req.query.petId) {
      const petId = Number(req.query.petId);
      where.push("v.pet_id=?");
      params.push(petId);
      summaryWhere.push("v.pet_id=?");
      summaryParams.push(petId);
    }
    const status = String(req.query.status || "all").trim();
    if (status === "active") {
      where.push("COALESCE(v.status,'active')!='cancelled'");
    } else if (status === "cancelled") {
      where.push("COALESCE(v.status,'active')='cancelled'");
    } else if (status === "overdue") {
      where.push("COALESCE(v.status,'active')!='cancelled' AND v.next_due_at IS NOT NULL AND date(v.next_due_at) < date('now','localtime')");
    } else if (status === "due_soon") {
      where.push("COALESCE(v.status,'active')!='cancelled' AND v.next_due_at IS NOT NULL AND date(v.next_due_at) >= date('now','localtime') AND date(v.next_due_at) <= date('now','localtime','+30 days')");
    }
    if (req.query.vaccineId) {
      where.push("v.vaccine_id=?");
      params.push(Number(req.query.vaccineId));
    }
    if (req.query.doctorId) {
      where.push("v.doctor_membership_id=?");
      params.push(Number(req.query.doctorId));
    }
    const fromDate = String(req.query.from || "").trim();
    if (fromDate && ISO_DATE_RE.test(fromDate)) {
      where.push("date(v.administered_at) >= date(?)");
      params.push(fromDate);
    }
    const toDate = String(req.query.to || "").trim();
    if (toDate && ISO_DATE_RE.test(toDate)) {
      where.push("date(v.administered_at) <= date(?)");
      params.push(toDate);
    }
    const q = String(req.query.q || "").trim().toLowerCase();
    if (q) {
      where.push("(lower(p.alias) LIKE ? OR lower(c.full_name) LIKE ? OR lower(vc.name) LIKE ? OR lower(vc.manufacturer) LIKE ? OR lower(v.batch_number) LIKE ? OR lower(COALESCE(a.name,'')) LIKE ?)");
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like);
    }
    const page = Math.max(1, Math.min(10000, Number.parseInt(String(req.query.page || "1"), 10) || 1));
    const limit = Math.max(1, Math.min(200, Number.parseInt(String(req.query.limit || "100"), 10) || 100));
    const offset = (page - 1) * limit;
    const fromClause = `FROM vaccination_records v
      JOIN vaccine_catalog vc ON vc.id=v.vaccine_id
      JOIN pets p ON p.id=v.pet_id
      JOIN clients c ON c.id=v.client_id
      LEFT JOIN memberships m ON m.id=v.doctor_membership_id
      LEFT JOIN accounts a ON a.id=m.account_id`;
    const [items, totalRow, summaryRow, remindersRow] = await Promise.all([
      db.all(
        `SELECT v.id,v.pet_id AS petId,v.client_id AS clientId,v.vaccine_id AS vaccineId,
           v.doctor_membership_id AS doctorId,v.appointment_id AS appointmentId,
           v.medical_record_id AS medicalRecordId,v.stock_batch_id AS stockBatchId,
           p.alias AS petName,p.type AS petSpecies,c.full_name AS clientName,c.phone AS clientPhone,
           vc.name AS vaccineName,vc.manufacturer,vc.disease AS vaccineDisease,vc.species AS vaccineSpecies,
           v.administered_at AS administeredAt,v.batch_number AS batchNumber,v.expires_at AS expiresAt,
           v.dose,v.administration_route AS administrationRoute,v.scheme,v.next_due_at AS nextDueAt,
           v.contraindications,v.reactions,v.notes,COALESCE(v.status,'active') AS status,
           v.cancellation_reason AS cancellationReason,v.cancelled_at AS cancelledAt,a.name AS doctorName
         ${fromClause}
         WHERE ${where.join(" AND ")}
         ORDER BY datetime(v.administered_at) DESC, v.id DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      ),
      db.get(
        `SELECT COUNT(*) AS total ${fromClause} WHERE ${where.join(" AND ")}`,
        params,
      ),
      db.get(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN COALESCE(v.status,'active')!='cancelled' THEN 1 ELSE 0 END) AS active,
           SUM(CASE WHEN COALESCE(v.status,'active')='cancelled' THEN 1 ELSE 0 END) AS cancelled,
           SUM(CASE WHEN COALESCE(v.status,'active')!='cancelled' AND v.next_due_at IS NOT NULL AND date(v.next_due_at) < date('now','localtime') THEN 1 ELSE 0 END) AS overdue,
           SUM(CASE WHEN COALESCE(v.status,'active')!='cancelled' AND v.next_due_at IS NOT NULL AND date(v.next_due_at) >= date('now','localtime') AND date(v.next_due_at) <= date('now','localtime','+30 days') THEN 1 ELSE 0 END) AS dueSoon
         FROM vaccination_records v
         WHERE ${summaryWhere.join(" AND ")}`,
        summaryParams,
      ),
      db.get(
        `SELECT COUNT(*) AS planned
         FROM vaccination_reminders r
         JOIN vaccination_records v ON v.id=r.vaccination_id
         WHERE r.clinic_id=? AND r.status='planned' AND COALESCE(v.status,'active')!='cancelled'`,
        [clinicId],
      ),
    ]);
    res.json({
      items,
      total: Number(totalRow?.total || 0),
      page,
      limit,
      summary: {
        total: Number(summaryRow?.total || 0),
        active: Number(summaryRow?.active || 0),
        cancelled: Number(summaryRow?.cancelled || 0),
        overdue: Number(summaryRow?.overdue || 0),
        dueSoon: Number(summaryRow?.dueSoon || 0),
        plannedReminders: Number(remindersRow?.planned || 0),
      },
    });
  },
);
app.post(
  "/api/vaccinations",
  requirePermission("vaccinations.manage"),
  async (req, res, next) => {
    try {
      const clinicId = req.currentUser.clinic_id;
      const vaccineId = Number(req.body.vaccineId),
        petId = Number(req.body.petId),
        doctorId = Number(req.body.doctorId);
      const administeredAt = appointmentDate(req.body.administeredAt);
      const appointmentId = Number(req.body.appointmentId) || null;
      const medicalRecordId = Number(req.body.medicalRecordId) || null;
      const stockBatchId = String(req.body.stockBatchId || "").trim() || null;

      const [vaccine, pet, doctor, appointment, medicalRecord, stockBatch] = await Promise.all([
        db.get(
          "SELECT * FROM vaccine_catalog WHERE id=? AND clinic_id=? AND status='active'",
          [vaccineId, clinicId],
        ),
        db.get("SELECT * FROM pets WHERE id=? AND clinic_id=?", [
          petId,
          clinicId,
        ]),
        db.get("SELECT id FROM memberships WHERE id=? AND clinic_id=? AND is_banned=0", [
          doctorId,
          clinicId,
        ]),
        appointmentId
          ? db.get("SELECT id FROM clinic_appointments WHERE id=? AND subdomain=?", [
              appointmentId,
              req.currentUser.subdomain,
            ])
          : Promise.resolve(null),
        medicalRecordId
          ? db.get("SELECT id FROM medical_records WHERE id=? AND clinic_id=?", [
              medicalRecordId,
              clinicId,
            ])
          : Promise.resolve(null),
        stockBatchId
          ? db.get("SELECT id,batch_number,expires_at FROM inventory_batches WHERE id=? AND clinic_id=?", [
              stockBatchId,
              clinicId,
            ])
          : Promise.resolve(null),
      ]);
      if (!vaccine || !pet || !doctor || !administeredAt)
        return res
          .status(400)
          .json({ error: "Выберите вакцину, питомца, врача и дату" });
      if (appointmentId && !appointment) {
        return res.status(400).json({ error: "Указанный приём не найден в текущей клинике" });
      }
      if (medicalRecordId && !medicalRecord) {
        return res.status(400).json({ error: "Указанная медкарта не найдена в текущей клинике" });
      }
      if (stockBatchId && !stockBatch) {
        return res.status(400).json({ error: "Выбранная складская партия не найдена в текущей клинике" });
      }
      const expiresAt = parseOptionalIsoDate(req.body.expiresAt || stockBatch?.expires_at || "", "Срок годности");
      const nextDueAt = parseOptionalIsoDate(req.body.nextDueAt || "", "Следующая дата");
      const batchNumber = String(req.body.batchNumber || stockBatch?.batch_number || "").trim().slice(0, 120);

      const created = await withTransaction(db, async (tx) => {
        const result = await tx.run(
          "INSERT INTO vaccination_records (clinic_id,vaccine_id,pet_id,client_id,appointment_id,medical_record_id,doctor_membership_id,administered_at,batch_number,expires_at,dose,administration_route,scheme,next_due_at,contraindications,reactions,stock_batch_id,notes,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
          [
            clinicId,
            vaccineId,
            petId,
            pet.client_id,
            appointmentId,
            medicalRecordId,
            doctorId,
            administeredAt.toISOString(),
            batchNumber,
            expiresAt,
            String(req.body.dose || "").trim().slice(0, 120),
            String(req.body.administrationRoute || "").trim().slice(0, 120),
            String(req.body.scheme || vaccine.default_scheme || "").trim().slice(0, 300),
            nextDueAt,
            String(req.body.contraindications || "").trim().slice(0, 1000),
            String(req.body.reactions || "").trim().slice(0, 1000),
            stockBatchId,
            String(req.body.notes || "").trim().slice(0, 1000),
            req.currentUser.account_id,
          ],
        );
        if (nextDueAt)
          await tx.run(
            "INSERT INTO vaccination_reminders (clinic_id,vaccination_id,pet_id,remind_at) VALUES (?,?,?,?)",
            [clinicId, result.lastID, petId, nextDueAt],
          );
        const consumption = await postServiceConsumptionInTransaction(tx, req, {
          sourceType: "vaccination",
          sourceId: result.lastID,
          warehouseId: req.body.warehouseId,
          substitutions: req.body.substitutions,
          idempotencyKey: req.get("Idempotency-Key")
            ? `${req.get("Idempotency-Key")}:inventory`
            : `vaccination:${result.lastID}:create`,
        });
        return { id: result.lastID, consumption };
      });
      await writeAudit(req, "create", "vaccination", created.id, {
        vaccineId,
        petId,
        nextDueAt,
        stockBatchId,
        consumptionId: created.consumption.id,
      });
      res.status(201).json(created);
    } catch (error) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  },
);
app.post(
  "/api/vaccinations/:id/cancel",
  requirePermission("vaccinations.manage"),
  async (req, res) => {
    const vaccination = await db.get(
      "SELECT id,COALESCE(status,'active') AS status FROM vaccination_records WHERE id=? AND clinic_id=?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!vaccination) return res.status(404).json({ error: "Вакцинация не найдена" });
    if (vaccination.status === "cancelled")
      return res.json({ id: vaccination.id, status: "cancelled", replayed: true });
    const reason = String(req.body.reason || "").trim().slice(0, 500);
    if (!reason) return res.status(400).json({ error: "Укажите причину отмены вакцинации" });
    const reversal = await withTransaction(db, async (tx) => {
      const reversed = await reverseSourceConsumptionsInTransaction(
        tx,
        req,
        "vaccination",
        vaccination.id,
        reason,
      );
      await tx.run(
        `UPDATE vaccination_records
         SET status='cancelled',cancellation_reason=?,cancelled_at=CURRENT_TIMESTAMP
         WHERE id=? AND clinic_id=? AND COALESCE(status,'active')='active'`,
        [reason, vaccination.id, req.currentUser.clinic_id],
      );
      await tx.run(
        "UPDATE vaccination_reminders SET status='cancelled' WHERE clinic_id=? AND vaccination_id=? AND status='planned'",
        [req.currentUser.clinic_id, vaccination.id],
      );
      return reversed;
    });
    await writeAudit(req, "cancel", "vaccination", vaccination.id, {
      reason,
      consumptionIds: reversal.ids,
      reversalMovementIds: reversal.movementIds,
    });
    res.json({ id: vaccination.id, status: "cancelled", reversal });
  },
);
app.get(
  "/api/vaccination-reminders",
  requirePermission("vaccinations.view"),
  async (req, res) => {
    const where = ["r.clinic_id=?"];
    const params = [req.currentUser.clinic_id];
    const status = String(req.query.status || "all").trim();
    if (status === "planned" || status === "sent" || status === "cancelled") {
      where.push("r.status=?");
      params.push(status);
      if (status === "planned") {
        where.push("COALESCE(v.status,'active')!='cancelled'");
      }
    }
    const limit = Math.max(1, Math.min(200, Number.parseInt(String(req.query.limit || "100"), 10) || 100));
    const items = await db.all(
      `SELECT r.id,r.vaccination_id AS vaccinationId,r.pet_id AS petId,r.remind_at AS remindAt,r.status,
         p.alias AS petName,c.id AS clientId,c.full_name AS clientName,c.phone AS clientPhone,
         vc.id AS vaccineId,vc.name AS vaccineName,v.next_due_at AS nextDueAt
       FROM vaccination_reminders r
       JOIN vaccination_records v ON v.id=r.vaccination_id
       JOIN vaccine_catalog vc ON vc.id=v.vaccine_id
       JOIN pets p ON p.id=r.pet_id
       JOIN clients c ON c.id=p.client_id
       WHERE ${where.join(" AND ")}
       ORDER BY date(r.remind_at) ASC, r.id ASC
       LIMIT ?`,
      [...params, limit],
    );
    res.json({ items });
  },
);
app.patch(
  "/api/vaccination-reminders/:id",
  requirePermission("vaccinations.manage"),
  async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const existing = await db.get(
        "SELECT id,status,remind_at AS remindAt FROM vaccination_reminders WHERE id=? AND clinic_id=?",
        [id, req.currentUser.clinic_id],
      );
      if (!existing) return res.status(404).json({ error: "Напоминание не найдено" });
      const status = req.body.status !== undefined ? String(req.body.status) : existing.status;
      if (!["planned", "sent", "cancelled"].includes(status)) {
        return res.status(400).json({ error: "Некорректный статус напоминания" });
      }
      const remindAt = req.body.remindAt !== undefined
        ? parseOptionalIsoDate(req.body.remindAt, "Дата напоминания")
        : existing.remindAt;
      if (!remindAt) return res.status(400).json({ error: "Укажите дату напоминания" });
      await db.run(
        "UPDATE vaccination_reminders SET status=?,remind_at=? WHERE id=? AND clinic_id=?",
        [status, remindAt, id, req.currentUser.clinic_id],
      );
      await writeAudit(req, "update", "vaccination_reminder", id, { status, remindAt });
      res.json({ id, status, remindAt });
    } catch (error) {
      if (error?.status) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  },
);

app.get(
  "/api/vaccinations/options",
  requirePermission("vaccinations.view"),
  async (req, res) => {
    const clinicId = req.currentUser.clinic_id;
    const [vaccines, pets, doctors, warehouses, services] = await Promise.all([
      db.all(
        `SELECT id,name,manufacturer,species,disease,
           default_scheme AS defaultScheme,default_interval_days AS defaultIntervalDays,
           service_id AS serviceId
         FROM vaccine_catalog
         WHERE clinic_id=? AND status='active'
         ORDER BY name`,
        [clinicId],
      ),
      db.all(
        "SELECT p.id,p.alias,p.type AS species,c.full_name AS clientName FROM pets p JOIN clients c ON c.id=p.client_id WHERE p.clinic_id=? AND p.status='active' ORDER BY p.alias",
        [clinicId],
      ),
      db.all(
        `SELECT m.id,a.name
         FROM memberships m
         JOIN accounts a ON a.id=m.account_id
         WHERE m.clinic_id=? AND m.is_banned=0
           AND (
             EXISTS (
               SELECT 1 FROM membership_role_assignments mra
               JOIN clinic_roles r ON r.id=mra.role_id
               WHERE mra.membership_id=m.id AND r.code IN ('doctor','assistant')
             )
             OR (
               m.role='doctor'
               AND NOT EXISTS (SELECT 1 FROM membership_role_assignments mra WHERE mra.membership_id=m.id)
             )
           )
         ORDER BY a.name`,
        [clinicId],
      ),
      req.currentUser.permissions.includes("inventory.view")
        ? db.all(
            "SELECT id,name,branch_id AS branchId FROM inventory_warehouses WHERE clinic_id=? AND status='active' ORDER BY name",
            [clinicId],
          )
        : Promise.resolve([]),
      req.currentUser.permissions.includes("billing.services.view")
        ? db.all(
            "SELECT id,name FROM clinic_services WHERE clinic_id=? AND status='active' ORDER BY name",
            [clinicId],
          )
        : Promise.resolve([]),
    ]);
    res.json({ vaccines, pets, doctors, warehouses, services });
  },
);

app.get(
  "/api/vaccinations/warehouse-batches",
  requirePermission("vaccinations.view"),
  async (req, res) => {
    if (!req.currentUser.permissions.includes("inventory.view")) {
      return res.json({ items: [] });
    }
    const clinicId = req.currentUser.clinic_id;
    const warehouseId = String(req.query.warehouseId || "").trim();
    if (!warehouseId) return res.json({ items: [] });
    const vaccineId = Number(req.query.vaccineId) || null;
    let vaccine = null;
    let recipeItemIds = new Set();
    if (vaccineId) {
      vaccine = await db.get(
        "SELECT id,name,service_id AS serviceId FROM vaccine_catalog WHERE id=? AND clinic_id=?",
        [vaccineId, clinicId],
      );
      if (vaccine?.serviceId) {
        const recipeLines = await db.all(
          `SELECT l.item_id AS itemId
           FROM inventory_service_recipes r
           JOIN inventory_service_recipe_lines l ON l.recipe_id=r.id AND l.clinic_id=r.clinic_id
           WHERE r.clinic_id=? AND r.service_id=? AND r.status='published'`,
          [clinicId, vaccine.serviceId],
        );
        recipeItemIds = new Set(recipeLines.map((row) => String(row.itemId)));
      }
    }
    const rows = await db.all(
      `WITH ledger AS (
         SELECT batch_id, SUM(quantity_delta) AS on_hand
         FROM inventory_stock_movements
         WHERE clinic_id=? AND warehouse_id=?
         GROUP BY batch_id
       ), reserved AS (
         SELECT a.batch_id, SUM(a.quantity) AS reserved_qty
         FROM inventory_reservation_allocations a
         JOIN inventory_reservations r ON r.id=a.reservation_id AND r.clinic_id=a.clinic_id
         WHERE a.clinic_id=? AND r.warehouse_id=? AND r.status='active'
         GROUP BY a.batch_id
       )
       SELECT b.id, b.item_id AS itemId, i.name AS itemName,
         COALESCE(c.name,'') AS categoryName,
         b.batch_number AS batchNumber, b.serial_number AS serialNumber,
         b.expires_at AS expiresAt,
         COALESCE(u.symbol,'шт') AS unit,
         ROUND(l.on_hand - COALESCE(res.reserved_qty,0), 4) AS availableQuantity
       FROM inventory_batches b
       JOIN ledger l ON l.batch_id=b.id
       LEFT JOIN reserved res ON res.batch_id=b.id
       JOIN inventory_items i ON i.id=b.item_id AND i.clinic_id=b.clinic_id
       LEFT JOIN inventory_categories c ON c.id=i.category_id AND c.clinic_id=i.clinic_id
       LEFT JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
       WHERE b.clinic_id=? AND i.status='active'
         AND (b.expires_at IS NULL OR date(b.expires_at) >= date('now','localtime'))
         AND (l.on_hand - COALESCE(res.reserved_qty,0)) > 0.0001
       ORDER BY CASE WHEN b.expires_at IS NULL THEN 1 ELSE 0 END, b.expires_at ASC, i.name ASC`,
      [clinicId, warehouseId, clinicId, warehouseId, clinicId],
    );
    const vacWords = vaccine?.name
      ? vaccine.name.toLowerCase().split(/[\s+/,-]+/).filter((w) => w.length >= 3)
      : [];
    const items = rows.map((row) => {
      const lowerName = `${row.itemName} ${row.categoryName}`.toLowerCase();
      const byRecipe = recipeItemIds.has(String(row.itemId));
      const byName = vacWords.length > 0 && vacWords.some((word) => lowerName.includes(word));
      const isVaccineItem = lowerName.includes("вакцин") || lowerName.includes("nobivac") || lowerName.includes("eurican") || lowerName.includes("tricat") || lowerName.includes("пуревакс");
      return {
        ...row,
        availableQuantity: Number(row.availableQuantity || 0),
        recommended: Boolean(byRecipe || byName || isVaccineItem),
      };
    });
    items.sort((a, b) => Number(b.recommended) - Number(a.recommended));
    res.json({ items });
  },
);

app.get(
  "/api/print-settings",
  ...requireAnyPermission("documents.manage", "clinic_settings.manage"),
  async (req, res) => {
    const clinic = await db.get(
      "SELECT id, name, city, address FROM clinics WHERE id = ?",
      [req.currentUser.clinic_id],
    );
    const settings = await db.get(
      `SELECT legal_name AS legalName, inn, kpp, ogrn, legal_address AS legalAddress, phone, email,
       website, accent_color AS accentColor, logo_data_url AS logoDataUrl, header_text AS headerText, footer_text AS footerText,
       bank_name AS bankName, bik, settlement_account AS settlementAccount, correspondent_account AS correspondentAccount,
       director_name AS directorName, director_title AS directorTitle, stamp_data_url AS stampDataUrl, signature_data_url AS signatureDataUrl,
       style_preset AS stylePreset, paper_size AS paperSize, show_stamp AS showStamp, show_footer_brand AS showFooterBrand
     FROM clinic_print_settings WHERE clinic_id = ?`,
      [req.currentUser.clinic_id],
    );
    res.json({
      settings: settings
        ? {
            ...settings,
            stylePreset: normalizeStylePreset(settings.stylePreset),
            paperSize: normalizePaperSize(settings.paperSize),
            showStamp: settings.showStamp !== 0,
            showFooterBrand: settings.showFooterBrand !== 0,
          }
        : {
            legalName: clinic.name,
            legalAddress: [clinic.city, clinic.address].filter(Boolean).join(", "),
            accentColor: "#111318",
            directorTitle: "Главный врач",
            stylePreset: "clinical",
            paperSize: "A4",
            showStamp: true,
            showFooterBrand: true,
          },
    });
  },
);
const RUSSIAN_TIMEZONES = new Set([
  "Europe/Kaliningrad",
  "Europe/Moscow",
  "Europe/Samara",
  "Asia/Yekaterinburg",
  "Asia/Omsk",
  "Asia/Krasnoyarsk",
  "Asia/Irkutsk",
  "Asia/Yakutsk",
  "Asia/Vladivostok",
  "Asia/Magadan",
  "Asia/Kamchatka",
]);
app.get("/api/clinic/preferences", requireClinicUser, async (req, res) => {
  const clinic = await db.get("SELECT name, timezone, auto_cancel_on_decline, show_confirmation_indicators, color_by_reason FROM clinics WHERE id=?", [
    req.currentUser.clinic_id,
  ]);
  res.json({
    clinic_name: clinic?.name || "",
    timezone: clinic?.timezone || "Europe/Moscow",
    auto_cancel_on_decline: Boolean(clinic?.auto_cancel_on_decline),
    show_confirmation_indicators: clinic?.show_confirmation_indicators !== 0,
    color_by_reason: Boolean(clinic?.color_by_reason),
  });
});
app.put(
  "/api/clinic/preferences",
  requirePermission("clinic_settings.manage"),
  async (req, res) => {
    const timezone = String(req.body.timezone || "");
    const auto_cancel_on_decline = req.body.auto_cancel_on_decline ? 1 : 0;
    const show_confirmation_indicators = req.body.show_confirmation_indicators === false ? 0 : 1;
    const color_by_reason = req.body.color_by_reason ? 1 : 0;
    const hasClinicName = Object.hasOwn(req.body, "clinic_name");
    const clinic_name = hasClinicName
      ? String(req.body.clinic_name || "").trim().slice(0, 120)
      : null;

    if (!RUSSIAN_TIMEZONES.has(timezone))
      return res.status(400).json({ error: "Выберите часовой пояс России" });
    if (hasClinicName && !clinic_name)
      return res.status(400).json({ error: "Укажите название клиники" });

    if (hasClinicName) {
      await db.run(
        "UPDATE clinics SET name=?, timezone=?, auto_cancel_on_decline=?, show_confirmation_indicators=?, color_by_reason=? WHERE id=?",
        [
          clinic_name,
          timezone,
          auto_cancel_on_decline,
          show_confirmation_indicators,
          color_by_reason,
          req.currentUser.clinic_id,
        ],
      );
    } else {
      await db.run(
        "UPDATE clinics SET timezone=?, auto_cancel_on_decline=?, show_confirmation_indicators=?, color_by_reason=? WHERE id=?",
        [
          timezone,
          auto_cancel_on_decline,
          show_confirmation_indicators,
          color_by_reason,
          req.currentUser.clinic_id,
        ],
      );
    }
    const updated = await db.get("SELECT name FROM clinics WHERE id=?", [
      req.currentUser.clinic_id,
    ]);

    await writeAudit(
      req,
      "update",
      "clinic_preferences",
      req.currentUser.clinic_id,
      { clinic_name: updated?.name || "", timezone, auto_cancel_on_decline, show_confirmation_indicators, color_by_reason },
    );
    res.json({
      clinic_name: updated?.name || "",
      timezone,
      auto_cancel_on_decline: Boolean(auto_cancel_on_decline),
      show_confirmation_indicators: Boolean(show_confirmation_indicators),
      color_by_reason: Boolean(color_by_reason),
    });
  },
);

app.put(
  "/api/print-settings",
  ...requireAnyPermission("documents.manage", "clinic_settings.manage"),
  async (req, res) => {
    const color = /^#[0-9a-f]{6}$/i.test(String(req.body.accentColor || ""))
      ? req.body.accentColor
      : "#111318";
    const stylePreset = normalizeStylePreset(req.body.stylePreset);
    const paperSize = normalizePaperSize(req.body.paperSize);
    const showStamp = req.body.showStamp === false ? 0 : 1;
    const showFooterBrand = req.body.showFooterBrand === false ? 0 : 1;
    const values = [
      "legalName",
      "inn",
      "kpp",
      "ogrn",
      "legalAddress",
      "phone",
      "email",
      "website",
      "logoDataUrl",
      "headerText",
      "footerText",
      "bankName",
      "bik",
      "settlementAccount",
      "correspondentAccount",
      "directorName",
      "directorTitle",
      "stampDataUrl",
      "signatureDataUrl",
    ];
    const data = Object.fromEntries(
      values.map((key) => [key, String(req.body[key] || "").trim()]),
    );
    await db.run(
      `INSERT INTO clinic_print_settings
     (clinic_id, legal_name, inn, kpp, ogrn, legal_address, phone, email, website, accent_color, logo_data_url, header_text, footer_text,
      bank_name, bik, settlement_account, correspondent_account, director_name, director_title, stamp_data_url, signature_data_url,
      style_preset, paper_size, show_stamp, show_footer_brand)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(clinic_id) DO UPDATE SET legal_name=excluded.legal_name, inn=excluded.inn, kpp=excluded.kpp,
       ogrn=excluded.ogrn, legal_address=excluded.legal_address, phone=excluded.phone, email=excluded.email,
       website=excluded.website, accent_color=excluded.accent_color, logo_data_url=excluded.logo_data_url,
       header_text=excluded.header_text, footer_text=excluded.footer_text,
       bank_name=excluded.bank_name, bik=excluded.bik, settlement_account=excluded.settlement_account,
       correspondent_account=excluded.correspondent_account, director_name=excluded.director_name,
       director_title=excluded.director_title, stamp_data_url=excluded.stamp_data_url,
       signature_data_url=excluded.signature_data_url, style_preset=excluded.style_preset,
       paper_size=excluded.paper_size, show_stamp=excluded.show_stamp, show_footer_brand=excluded.show_footer_brand,
       updated_at=CURRENT_TIMESTAMP`,
      [
        req.currentUser.clinic_id,
        data.legalName,
        data.inn,
        data.kpp,
        data.ogrn,
        data.legalAddress,
        data.phone,
        data.email,
        data.website,
        color,
        data.logoDataUrl,
        data.headerText,
        data.footerText,
        data.bankName,
        data.bik,
        data.settlementAccount,
        data.correspondentAccount,
        data.directorName,
        data.directorTitle || "Главный врач",
        data.stampDataUrl,
        data.signatureDataUrl,
        stylePreset,
        paperSize,
        showStamp,
        showFooterBrand,
      ],
    );
    await writeAudit(
      req,
      "update",
      "print_settings",
      req.currentUser.clinic_id,
    );
    res.json({ success: true });
  },
);

app.get(
  "/api/document-templates",
  requirePermission("documents.manage"),
  async (req, res) => {
    const items = await db.all(
      `SELECT dt.id, dt.name, dt.form_type AS formType, dt.content_html AS contentHtml, dt.format,
       dt.docx_template_base64 AS docxTemplateBase64, dt.is_system AS isSystem, dt.is_active AS isActive,
       dt.version, dt.approval_status AS approvalStatus, dt.approved_version AS approvedVersion,
       dt.approved_at AS approvedAt, dt.created_at AS createdAt, dt.updated_at AS updatedAt,
       (SELECT COUNT(*) FROM issued_documents d WHERE d.template_id = dt.id) AS issuedCount
     FROM document_templates dt
     WHERE dt.deleted_at IS NULL AND (dt.is_system = 1 OR dt.clinic_id = ?)
     ORDER BY dt.is_system DESC, dt.is_active DESC, dt.name`,
      [req.currentUser.clinic_id],
    );
    res.json({ items });
  },
);

app.get(
  "/api/document-variables",
  requirePermission("documents.manage"),
  async (req, res) => {
    res.json({ items: DOCUMENT_VARIABLES });
  },
);

app.get(
  "/api/document-templates/starter-docx",
  requirePermission("documents.manage"),
  async (req, res) => {
    const clinic = await db.get(
      "SELECT name, city, address FROM clinics WHERE id = ?",
      [req.currentUser.clinic_id],
    );
    const settings = await db.get(
      `SELECT legal_name AS legalName, inn, kpp, ogrn, legal_address AS legalAddress, phone, email,
       website, accent_color AS accentColor FROM clinic_print_settings WHERE clinic_id = ?`,
      [req.currentUser.clinic_id],
    );
    const buffer = buildStarterDocx({
      branding: {
        clinicName: clinic?.name,
        legalName: settings?.legalName || clinic?.name,
        legalAddress:
          settings?.legalAddress ||
          [clinic?.city, clinic?.address].filter(Boolean).join(", "),
        phone: settings?.phone,
        email: settings?.email,
        website: settings?.website,
      },
    });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename*=UTF-8''${encodeURIComponent("Heew-стартовый-шаблон.docx")}`,
    );
    res.send(buffer);
  },
);

app.post(
  "/api/document-templates",
  requirePermission("documents.manage"),
  async (req, res) => {
    const name = String(req.body.name || "").trim();
    if (!name)
      return res.status(400).json({ error: "Укажите название шаблона" });
    const content = sanitizeDocumentTemplate(
      req.body.contentHtml || "<p>Новый документ</p>",
    );
    const formType = normalizeDocumentFormType(req.body.formType);
    const format = normalizeDocumentFormat(req.body.format);
    let docxTemplateBase64 = "";
    try {
      if (format === "docx")
        docxTemplateBase64 = validateDocxTemplate(req.body.docxTemplateBase64);
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    const result = await db.run(
      `INSERT INTO document_templates (clinic_id, name, form_type, content_html, format, docx_template_base64)
     VALUES (?, ?, ?, ?, ?, ?)`,
      [
        req.currentUser.clinic_id,
        name,
        formType,
        content,
        format,
        docxTemplateBase64,
      ],
    );
    await db.run(
      `INSERT INTO document_template_versions
     (template_id, version, name, form_type, content_html, format, docx_template_base64, approval_status, account_id)
     VALUES (?, 1, ?, ?, ?, ?, ?, 'draft', ?)`,
      [
        result.lastID,
        name,
        formType,
        content,
        format,
        docxTemplateBase64,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "create", "document_template", result.lastID, {
      name,
    });
    res.status(201).json({ id: result.lastID });
  },
);

app.put(
  "/api/document-templates/:id",
  requirePermission("documents.manage"),
  async (req, res) => {
    const template = await db.get(
      "SELECT * FROM document_templates WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!template)
      return res.status(404).json({ error: "Шаблон клиники не найден" });
    const name = String(req.body.name || "").trim();
    if (!name)
      return res.status(400).json({ error: "Укажите название шаблона" });
    const content = sanitizeDocumentTemplate(req.body.contentHtml || "");
    const formType = normalizeDocumentFormType(req.body.formType);
    const format = normalizeDocumentFormat(req.body.format);
    let docxTemplateBase64 = "";
    try {
      if (format === "docx")
        docxTemplateBase64 = validateDocxTemplate(
          req.body.docxTemplateBase64 || template.docx_template_base64,
        );
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    const version = Number(template.version) + 1;
    await db.run(
      `UPDATE document_templates SET name = ?, form_type = ?, content_html = ?, format = ?, docx_template_base64 = ?,
       version = ?, approval_status = 'draft', approved_version = NULL, approved_at = NULL,
       approved_by_account_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [
        name,
        formType,
        content,
        format,
        docxTemplateBase64,
        version,
        template.id,
      ],
    );
    await db.run(
      `INSERT INTO document_template_versions
     (template_id, version, name, form_type, content_html, format, docx_template_base64, approval_status, account_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
      [
        template.id,
        version,
        name,
        formType,
        content,
        format,
        docxTemplateBase64,
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "update", "document_template", template.id, {
      name,
      version,
    });
    res.json({ success: true, version });
  },
);

app.post(
  "/api/document-templates/:id/duplicate",
  requirePermission("documents.manage"),
  async (req, res) => {
    const source = await db.get(
      "SELECT * FROM document_templates WHERE id = ? AND deleted_at IS NULL AND (is_system = 1 OR clinic_id = ?)",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!source)
      return res.status(404).json({ error: "Исходный шаблон не найден" });
    const copiedName = `${source.name} — копия`;
    const result = await db.run(
      `INSERT INTO document_templates (clinic_id, name, form_type, content_html, format, docx_template_base64)
     VALUES (?, ?, ?, ?, ?, ?)`,
      [
        req.currentUser.clinic_id,
        copiedName,
        source.form_type,
        source.content_html,
        source.format || "html",
        source.docx_template_base64 || "",
      ],
    );
    await db.run(
      `INSERT INTO document_template_versions
     (template_id, version, name, form_type, content_html, format, docx_template_base64, approval_status, account_id)
     VALUES (?, 1, ?, ?, ?, ?, ?, 'draft', ?)`,
      [
        result.lastID,
        copiedName,
        source.form_type,
        source.content_html,
        source.format || "html",
        source.docx_template_base64 || "",
        req.currentUser.account_id,
      ],
    );
    await writeAudit(req, "duplicate", "document_template", result.lastID, {
      sourceId: source.id,
    });
    res.status(201).json({ id: result.lastID });
  },
);

app.post(
  "/api/document-templates/:id/approve",
  requirePermission("documents.manage"),
  async (req, res) => {
    const template = await db.get(
      "SELECT * FROM document_templates WHERE id = ? AND clinic_id = ? AND deleted_at IS NULL",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!template)
      return res.status(404).json({ error: "Шаблон клиники не найден" });
    if (!template.is_active)
      return res
        .status(400)
        .json({ error: "Сначала восстановите шаблон из архива" });
    await db.run(
      `UPDATE document_templates SET approval_status = 'approved', approved_version = version,
       approved_at = CURRENT_TIMESTAMP, approved_by_account_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [req.currentUser.account_id, template.id],
    );
    await db.run(
      "UPDATE document_template_versions SET approval_status = 'approved' WHERE template_id = ? AND version = ?",
      [template.id, template.version],
    );
    await writeAudit(req, "approve", "document_template", template.id, {
      version: template.version,
    });
    res.json({ success: true, version: template.version });
  },
);

app.post(
  "/api/document-templates/:id/archive",
  requirePermission("documents.manage"),
  async (req, res) => {
    const template = await db.get(
      "SELECT * FROM document_templates WHERE id = ? AND clinic_id = ? AND deleted_at IS NULL",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!template)
      return res.status(404).json({ error: "Шаблон клиники не найден" });
    await db.run(
      "UPDATE document_templates SET is_active = 0, approval_status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [template.id],
    );
    await writeAudit(req, "archive", "document_template", template.id, {
      version: template.version,
    });
    res.json({ success: true });
  },
);

app.post(
  "/api/document-templates/:id/restore",
  requirePermission("documents.manage"),
  async (req, res) => {
    const template = await db.get(
      "SELECT * FROM document_templates WHERE id = ? AND clinic_id = ? AND deleted_at IS NULL",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!template)
      return res.status(404).json({ error: "Шаблон клиники не найден" });
    await db.run(
      "UPDATE document_templates SET is_active = 1, approval_status = 'draft', approved_version = NULL, approved_at = NULL, approved_by_account_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [template.id],
    );
    await writeAudit(req, "restore", "document_template", template.id, {
      version: template.version,
    });
    res.json({ success: true });
  },
);

app.delete(
  "/api/document-templates/:id",
  requirePermission("documents.manage"),
  async (req, res) => {
    const template = await db.get(
      "SELECT * FROM document_templates WHERE id = ? AND clinic_id = ? AND deleted_at IS NULL",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!template)
      return res.status(404).json({ error: "Шаблон клиники не найден" });
    const issued = await db.get(
      "SELECT COUNT(*) AS count FROM issued_documents WHERE template_id = ?",
      [template.id],
    );
    if (issued.count > 0)
      return res.status(409).json({
        error: "Форма уже использовалась. Ее можно только перенести в архив.",
      });
    await db.run("DELETE FROM document_templates WHERE id = ?", [template.id]);
    await writeAudit(req, "delete", "document_template", template.id, {
      name: template.name,
    });
    res.json({ success: true });
  },
);

app.get(
  "/api/document-templates/:id/versions",
  requirePermission("documents.manage"),
  async (req, res) => {
    const template = await db.get(
      "SELECT id FROM document_templates WHERE id = ? AND deleted_at IS NULL AND (is_system = 1 OR clinic_id = ?)",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!template) return res.status(404).json({ error: "Шаблон не найден" });
    const items = await db.all(
      `SELECT version, name, form_type AS formType, format, approval_status AS approvalStatus,
       account_id AS accountId, created_at AS createdAt FROM document_template_versions
     WHERE template_id = ? ORDER BY version DESC`,
      [template.id],
    );
    res.json({ items });
  },
);

app.get(
  "/api/client-fields",
  requirePermission("clients.view"),
  async (req, res) => {
    res.json({ items: await getClientCustomFields(req.currentUser.clinic_id) });
  },
);

app.post(
  "/api/medical-records/:id/archive",
  requirePermission("medical_records.write"),
  async (req, res) => {
    const record = await getMedicalRecordForClinic(req, req.params.id);
    if (!record) return res.status(404).json({ error: "Медицинская запись не найдена" });
    if (record.status !== "draft")
      return res.status(409).json({ error: "Архивировать можно только черновик. Завершённая медкарта сохраняется в истории" });
    const reason = String(req.body.reason || "Удаление черновика пользователем").trim().slice(0, 500);
    await db.run("UPDATE medical_records SET status='archived', updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='draft'", [record.id, req.currentUser.clinic_id]);
    await writeAudit(req, "archive", "medical_record", record.id, { reason });
    res.json({ success: true });
  },
);

app.post(
  "/api/medical-records/:id/restore",
  requirePermission("medical_records.write"),
  async (req, res) => {
    const record = await getMedicalRecordForClinic(req, req.params.id);
    if (!record) return res.status(404).json({ error: "Медицинская запись не найдена" });
    if (record.status !== "archived") return res.status(409).json({ error: "Восстановить можно только архивный черновик" });
    await db.run("UPDATE medical_records SET status='draft', updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='archived'", [record.id, req.currentUser.clinic_id]);
    await writeAudit(req, "restore", "medical_record", record.id);
    res.json({ success: true });
  },
);

app.post(
  "/api/client-fields",
  requirePermission("clients.manage"),
  async (req, res) => {
    const contractError = validateLegacyClientFieldDefinitionPayload(
      req.body,
      "create",
    );
    if (contractError) return res.status(400).json({ error: contractError });
    const name = String(req.body.name || "").trim().slice(0, 80);
    const fieldType = CLIENT_CUSTOM_FIELD_TYPES.has(String(req.body.fieldType))
      ? String(req.body.fieldType)
      : "text";
    const options = parseCustomFieldOptions(req.body.options);
    if (!name) return res.status(400).json({ error: "Укажите название поля" });
    if (fieldType === "select" && options.length < 2)
      return res.status(400).json({ error: "Добавьте минимум два варианта выбора" });
    const duplicate = (await getClientCustomFields(req.currentUser.clinic_id))
      .find((item) => item.name.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru"));
    if (duplicate) return res.status(409).json({ error: "Поле с таким названием уже существует" });
    const flags = await loadMetadataFeatureFlags(db, req.currentUser.clinic_id, {
      globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
    });
    if (metadataWriteOwnsClientFields(flags)) {
      await markClientFieldMigrationSwitched(db, req.currentUser.clinic_id);
      const field = await createMigratedClientField(
        db,
        req.currentUser.clinic_id,
        { name, fieldType, options: fieldType === "select" ? options : [] },
        metadataAuditContext(req, "Создание пользовательского поля клиента"),
      );
      await writeAudit(req, "create", "client_custom_field", field.id, { name, fieldType });
      return res.status(201).json({ field });
    }
    const result = await db.run(
      `INSERT INTO client_custom_fields
       (clinic_id, name, field_type, options_json, created_by_account_id)
       VALUES (?, ?, ?, ?, ?)`,
      [
        req.currentUser.clinic_id,
        name,
        fieldType,
        JSON.stringify(fieldType === "select" ? options : []),
        req.currentUser.account_id,
      ],
    );
    await backfillClientCustomFields(db, req.currentUser.clinic_id, {
      auditContext: metadataAuditContext(req, "Создание пользовательского поля клиента"),
    });
    await writeAudit(req, "create", "client_custom_field", result.lastID, {
      name,
      fieldType,
    });
    const field = (await getClientCustomFields(req.currentUser.clinic_id)).find(
      (item) => item.id === result.lastID,
    );
    res.status(201).json({ field });
  },
);

app.put(
  "/api/client-fields/:id",
  requirePermission("clients.manage"),
  async (req, res) => {
    const contractError = validateLegacyClientFieldDefinitionPayload(
      req.body,
      "update",
    );
    if (contractError) return res.status(400).json({ error: contractError });
    const fields = await getClientCustomFields(req.currentUser.clinic_id);
    const field = fields.find((item) => item.id === Number(req.params.id));
    if (!field) return res.status(404).json({ error: "Поле не найдено" });
    const name = String(req.body.name || "").trim().slice(0, 80);
    const options = parseCustomFieldOptions(req.body.options);
    if (!name) return res.status(400).json({ error: "Укажите название поля" });
    if (field.fieldType === "select" && options.length < 2)
      return res.status(400).json({ error: "Добавьте минимум два варианта выбора" });
    const duplicate = fields.find((item) => item.id !== field.id
      && item.name.toLocaleLowerCase("ru") === name.toLocaleLowerCase("ru"));
    if (duplicate) return res.status(409).json({ error: "Поле с таким названием уже существует" });
    const flags = await loadMetadataFeatureFlags(db, req.currentUser.clinic_id, {
      globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
    });
    if (metadataWriteOwnsClientFields(flags)) {
      await markClientFieldMigrationSwitched(db, req.currentUser.clinic_id);
      const updated = await updateMigratedClientField(
        db,
        req.currentUser.clinic_id,
        field.id,
        { name, options: field.fieldType === "select" ? options : [] },
        metadataAuditContext(req, "Изменение пользовательского поля клиента"),
      );
      await writeAudit(req, "update", "client_custom_field", field.id, { name });
      return res.json({ field: updated });
    }
    await db.run(
      `UPDATE client_custom_fields SET name = ?, options_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [name, JSON.stringify(field.fieldType === "select" ? options : []), field.id],
    );
    await backfillClientCustomFields(db, req.currentUser.clinic_id, {
      auditContext: metadataAuditContext(req, "Изменение пользовательского поля клиента"),
    });
    await writeAudit(req, "update", "client_custom_field", field.id, { name });
    const updated = (await getClientCustomFields(req.currentUser.clinic_id)).find(
      (item) => item.id === field.id,
    );
    res.json({ field: updated });
  },
);

app.delete(
  "/api/client-fields/:id",
  requirePermission("clients.manage"),
  async (req, res) => {
    const field = (await getClientCustomFields(req.currentUser.clinic_id))
      .find((item) => item.id === Number(req.params.id));
    if (!field) return res.status(404).json({ error: "Поле не найдено" });
    const flags = await loadMetadataFeatureFlags(db, req.currentUser.clinic_id, {
      globallyDisabled: METADATA_FEATURES_KILL_SWITCH_ACTIVE,
    });
    if (metadataWriteOwnsClientFields(flags)) {
      await markClientFieldMigrationSwitched(db, req.currentUser.clinic_id);
      const result = await destroyMigratedClientField(
        db,
        req.currentUser.clinic_id,
        field.id,
        metadataAuditContext(req, "Удаление пользовательского поля клиента"),
      );
      await writeAudit(req, "delete", "client_custom_field", field.id, {
        name: field.name,
        valuesRemoved: result.valuesRemoved,
      });
      return res.json({ success: true, valuesRemoved: result.valuesRemoved });
    }
    const values = await db.get(
      "SELECT COUNT(*) AS count FROM client_custom_field_values WHERE clinic_id = ? AND field_id = ?",
      [req.currentUser.clinic_id, field.id],
    );
    await destroyMigratedClientField(
      db,
      req.currentUser.clinic_id,
      field.id,
      metadataAuditContext(req, "Удаление пользовательского поля клиента"),
    );
    await db.run(
      "DELETE FROM client_custom_fields WHERE id = ? AND clinic_id = ?",
      [field.id, req.currentUser.clinic_id],
    );
    await writeAudit(req, "delete", "client_custom_field", field.id, {
      name: field.name,
      valuesRemoved: Number(values.count),
    });
    res.json({ success: true, valuesRemoved: Number(values.count) });
  },
);

app.get("/api/clients", requirePermission("clients.view"), async (req, res) => {
  const canViewFinance = req.currentUser.permissions.includes(
    "billing.invoices.view",
  );
  const { limit, offset } = parsePagination(req.query);
  const search = String(req.query.query || "").trim();
  const branchId = Number(req.query.branchId) || null;
  const status = String(req.query.status || "active");
  const blacklist =
    req.query.blacklist === "true"
      ? 1
      : req.query.blacklist === "false"
        ? 0
        : null;
  const phone = normalizePhone(req.query.phone || "");
  const email = String(req.query.email || "").trim();
  const petName = String(req.query.petName || "").trim();
  const petType = String(req.query.petType || "").trim();
  const breed = String(req.query.breed || "").trim();
  const sex = ["male", "female", "unknown"].includes(String(req.query.sex))
    ? String(req.query.sex)
    : "";
  const vipOnly = req.query.vip === "true";
  const hasDebtOnly = req.query.hasDebt === "true";
  const doctor = String(req.query.doctor || "").trim();
  const diagnosis = String(req.query.diagnosis || "").trim();
  const invoiceDateFrom = String(req.query.invoiceDateFrom || "").trim();
  const invoiceDateTo = String(req.query.invoiceDateTo || "").trim();
  const sort = ["name", "createdAt", "lastVisitAt", "debt"].includes(
    String(req.query.sort),
  )
    ? String(req.query.sort)
    : "name";
  const direction =
    String(req.query.direction).toLowerCase() === "desc" ? "DESC" : "ASC";
  if (
    !canViewFinance &&
    (String(req.query.sort) === "debt" || hasDebtOnly || invoiceDateFrom || invoiceDateTo)
  )
    return res.status(403).json({
      error: "Недостаточно прав для финансовых фильтров клиентов",
      permission: "billing.invoices.view",
    });
  const orderBy = {
    name: "c.full_name",
    createdAt: "c.created_at",
    lastVisitAt: "lastVisitAt",
    debt: "debt",
  }[sort];

  const where = ["c.clinic_id = ?"];
  const params = [req.currentUser.clinic_id];
  if (status !== "all") {
    where.push("c.status = ?");
    params.push(status);
  }
  if (branchId) {
    where.push("c.primary_branch_id = ?");
    params.push(branchId);
  }
  if (blacklist !== null) {
    where.push("c.in_blacklist = ?");
    params.push(blacklist);
  }
  if (vipOnly) {
    where.push("c.vip = 1");
  }
  if (hasDebtOnly && canViewFinance) {
    where.push(
      "COALESCE((SELECT SUM(i.amount - i.paid_amount) FROM clinic_invoices i WHERE i.canonical_client_id = c.id), 0) > 0",
    );
  }
  if (phone) {
    where.push("c.phone_normalized LIKE ?");
    params.push(`%${phone}%`);
  }
  if (email) {
    where.push("c.email LIKE ? COLLATE NOCASE");
    params.push(`%${email}%`);
  }
  if (petName || petType || breed || sex) {
    const petWhere = ["p.client_id = c.id", "p.status != 'archived'"];
    const petParams = [];
    if (petName) {
      petWhere.push("p.alias LIKE ? COLLATE NOCASE");
      petParams.push(`%${petName}%`);
    }
    if (petType) {
      petWhere.push("p.type LIKE ? COLLATE NOCASE");
      petParams.push(`%${petType}%`);
    }
    if (breed) {
      petWhere.push("p.breed LIKE ? COLLATE NOCASE");
      petParams.push(`%${breed}%`);
    }
    if (sex) {
      petWhere.push("p.sex = ?");
      petParams.push(sex);
    }
    where.push(`EXISTS (SELECT 1 FROM pets p WHERE ${petWhere.join(" AND ")})`);
    params.push(...petParams);
  }
  if (doctor) {
    where.push(
      "EXISTS (SELECT 1 FROM clinic_appointments a WHERE a.canonical_client_id = c.id AND a.doctor_name LIKE ? COLLATE NOCASE)",
    );
    params.push(`%${doctor}%`);
  }
  if (diagnosis) {
    where.push(
      "EXISTS (SELECT 1 FROM medical_records m WHERE m.client_id = c.id AND m.diagnosis LIKE ? COLLATE NOCASE)",
    );
    params.push(`%${diagnosis}%`);
  }
  if (invoiceDateFrom || invoiceDateTo) {
    const invoiceWhere = ["i.canonical_client_id = c.id"];
    const invoiceParams = [];
    if (invoiceDateFrom) {
      invoiceWhere.push("date(i.invoice_date) >= date(?)");
      invoiceParams.push(invoiceDateFrom);
    }
    if (invoiceDateTo) {
      invoiceWhere.push("date(i.invoice_date) <= date(?)");
      invoiceParams.push(invoiceDateTo);
    }
    where.push(
      `EXISTS (SELECT 1 FROM clinic_invoices i WHERE ${invoiceWhere.join(" AND ")})`,
    );
    params.push(...invoiceParams);
  }
  if (search) {
    const mainSmart = buildSmartCondition(
      ["c.full_name", "c.email"],
      search,
    );
    const petSmart = buildSmartCondition(
      ["p.alias", "p.lab_number"],
      search,
    );
    const normalizedSearchPhone = normalizePhone(search);
    const phonePattern = normalizedSearchPhone
      ? `%${normalizedSearchPhone}%`
      : "__NO_PHONE_MATCH__";
    const isExactId = /^\d+$/.test(search);
    where.push(`(
      (${mainSmart.sql}) OR c.phone_normalized LIKE ? OR
      ${isExactId ? "CAST(c.id AS TEXT) = ? OR " : ""}
      EXISTS (SELECT 1 FROM pets p WHERE p.client_id = c.id AND (${petSmart.sql}))
    )`);
    params.push(...mainSmart.params, phonePattern, ...(isExactId ? [search] : []), ...petSmart.params);
  }

  const whereSql = where.join(" AND ");
  const total = await db.get(
    `SELECT COUNT(*) AS count FROM clients c WHERE ${whereSql}`,
    params,
  );
  const items = await db.all(
    `SELECT
       c.id, c.full_name AS fullName, c.phone, c.email, c.city, c.source,
       c.client_type AS clientType, c.discount, c.status, c.vip,
       c.in_blacklist AS inBlacklist, c.created_at AS createdAt,
       COALESCE(b.name, '') AS branchName,
       COALESCE((SELECT GROUP_CONCAT(p.alias, ', ') FROM pets p WHERE p.client_id = c.id AND p.status != 'archived'), '') AS petNames,
       (SELECT COUNT(*) FROM pets p WHERE p.client_id = c.id AND p.status != 'archived') AS petsCount,
       (SELECT MAX(a.appointment_at) FROM clinic_appointments a WHERE a.canonical_client_id = c.id AND a.status = 'completed') AS lastVisitAt,
       ${canViewFinance ? "COALESCE((SELECT SUM(i.amount - i.paid_amount) FROM clinic_invoices i WHERE i.canonical_client_id = c.id), 0)" : "0"} AS debt
     FROM clients c
     LEFT JOIN clinic_branches b ON b.id = c.primary_branch_id
     WHERE ${whereSql}
     ORDER BY ${orderBy} ${direction}, c.id ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  if (items.length) {
    const clientIds = items.map((item) => item.id);
    const pets = await db.all(
      `SELECT id, client_id AS clientId, alias,
              COALESCE(NULLIF(TRIM(type), ''), 'other') AS type
       FROM pets
       WHERE clinic_id = ? AND status != 'archived'
         AND client_id IN (${clientIds.map(() => "?").join(", ")})
       ORDER BY alias COLLATE NOCASE, id`,
      [req.currentUser.clinic_id, ...clientIds],
    );
    const petsByClient = new Map();
    for (const pet of pets) {
      const current = petsByClient.get(pet.clientId) || [];
      current.push({ id: pet.id, alias: pet.alias, type: pet.type });
      petsByClient.set(pet.clientId, current);
    }
    for (const item of items) {
      item.pets = petsByClient.get(item.id) || [];
      item.customValues = await getClientCustomValues(
        req.currentUser.clinic_id,
        item.id,
      );
      await attachClientManager(req, item);
    }
  }

  const summaryRow = await db.get(
    `SELECT
       COUNT(*) AS activeCount,
       SUM(CASE WHEN c.vip = 1 THEN 1 ELSE 0 END) AS vipCount,
       SUM(CASE WHEN datetime(c.created_at) >= datetime('now', '-30 days') THEN 1 ELSE 0 END) AS recentCount
     FROM clients c
     WHERE c.clinic_id = ? AND c.status = 'active'`,
    [req.currentUser.clinic_id],
  );
  const debtSummary = canViewFinance
    ? await db.get(
        `SELECT
           COUNT(*) AS debtorCount,
           COALESCE(SUM(client_debt), 0) AS debtTotal
         FROM (
           SELECT c.id, COALESCE((SELECT SUM(i.amount - i.paid_amount) FROM clinic_invoices i WHERE i.canonical_client_id = c.id), 0) AS client_debt
           FROM clients c
           WHERE c.clinic_id = ? AND c.status = 'active'
         ) t
         WHERE t.client_debt > 0`,
        [req.currentUser.clinic_id],
      )
    : { debtorCount: 0, debtTotal: 0 };

  res.json({
    items,
    total: Number(total.count),
    limit,
    offset,
    summary: {
      activeCount: Number(summaryRow?.activeCount || 0),
      vipCount: Number(summaryRow?.vipCount || 0),
      recentCount: Number(summaryRow?.recentCount || 0),
      debtorCount: Number(debtSummary?.debtorCount || 0),
      debtTotal: Number(debtSummary?.debtTotal || 0),
    },
  });
});

app.get(
  "/api/client-options",
  requirePermission("clients.view"),
  async (req, res) => {
    const items = await db.all(
      `SELECT id, full_name AS fullName FROM clients
     WHERE clinic_id = ? AND status = 'active' ORDER BY full_name LIMIT 200`,
      [req.currentUser.clinic_id],
    );
    res.json({ items });
  },
);

app.get(
  "/api/client-managers",
  requirePermission("clients.manager.view"),
  async (req, res) => {
    res.json({ items: await listActiveClientManagers(req.currentUser.clinic_id) });
  },
);

app.put(
  "/api/clients/:id/manager",
  requirePermission("clients.manager.manage"),
  async (req, res) => {
    const client = await db.get(
      "SELECT id FROM clients WHERE clinic_id = ? AND id = ?",
      [req.currentUser.clinic_id, Number(req.params.id)],
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const manager = await validateClientManagerSelection(
      req.currentUser.clinic_id,
      req.body.membershipId,
    );
    if (!manager) {
      return res.status(400).json({ error: "Менеджер не найден или деактивирован" });
    }
    await relationRegistry.setManyToOne(
      req.currentUser.clinic_id,
      "client_manager",
      String(client.id),
      String(manager.id),
      { accountId: req.currentUser.account_id },
    );
    await writeAudit(req, "assign_manager", "client", client.id, {
      managerMembershipId: manager.id,
    });
    res.json({ manager: await getClientManager(req.currentUser.clinic_id, client.id) });
  },
);

app.post("/api/pets/:id/media", requireClinicUser, async (req, res) => {
  if (!req.currentUser.permissions.some((permission) => ["medical_records.write","pets.manage"].includes(permission)))
    return res.status(403).json({ error:"Недостаточно прав для клинического вложения",permission:"medical_records.write" });
  const clinicId = req.currentUser.clinic_id;
  const pet = await db.get("SELECT id FROM pets WHERE id=? AND clinic_id=?", [Number(req.params.id), clinicId]);
  if (!pet) return res.status(404).json({ error: "Питомец не найден" });
  const mimeType = String(req.body.mimeType || "").toLowerCase();
  const allowed = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime", "application/pdf", "application/dicom", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain", "application/octet-stream"]);
  if (!allowed.has(mimeType)) return res.status(400).json({ error: "Формат файла не поддерживается" });
  const match = String(req.body.dataUrl || "").match(/^data:([^;]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match || match[1].toLowerCase() !== mimeType) return res.status(400).json({ error: "Некорректный файл" });
  const buffer = Buffer.from(match[2], "base64");
  const maxBytes = 25 * 1024 * 1024;
  if (!buffer.length || buffer.length > maxBytes) return res.status(400).json({ error: "Файл должен быть не больше 25 МБ" });
  const extensions = { "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp", "image/gif":"gif", "video/mp4":"mp4", "video/webm":"webm", "video/quicktime":"mov", "application/pdf":"pdf", "application/dicom":"dcm", "application/msword":"doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document":"docx", "text/plain":"txt", "application/octet-stream":"bin" };
  const clinicDir = path.join(CLINICAL_MEDIA_DIR, String(clinicId));
  await mkdir(clinicDir, { recursive: true });
  await chmod(clinicDir, 0o750);
  const storageKey = `${clinicId}/${crypto.randomUUID()}.${extensions[mimeType] || "bin"}`;
  await writeFile(path.join(CLINICAL_MEDIA_DIR, storageKey), buffer, { flag: "wx", mode: 0o640 });
  const result = await db.run(`INSERT INTO clinical_media
    (clinic_id,pet_id,context_type,context_id,caption,original_name,mime_type,size_bytes,storage_key,created_by_account_id)
    VALUES (?,?,?,?,?,?,?,?,?,?)`, [clinicId,pet.id,String(req.body.contextType || "pet_file").slice(0,50),String(req.body.contextId || "").slice(0,100),String(req.body.caption || "").trim().slice(0,1000),String(req.body.fileName || "clinical-media").slice(0,255),mimeType,buffer.length,storageKey,req.currentUser.account_id]);
  await writeAudit(req,"attach","clinical_media",result.lastID,{petId:pet.id,mimeType,sizeBytes:buffer.length});
  res.status(201).json({ media: { id:result.lastID,url:`/api/clinical-media/${result.lastID}`,mimeType,sizeBytes:buffer.length,fileName:String(req.body.fileName || "clinical-media") } });
});

app.post("/api/clinical-media/:id/archive", requireClinicUser, async (req,res) => {
  if (!req.currentUser.permissions.some((permission) => ["medical_records.write","pets.manage"].includes(permission)))
    return res.status(403).json({ error:"Недостаточно прав для архивирования файла" });
  const media=await db.get("SELECT id,pet_id FROM clinical_media WHERE id=? AND clinic_id=? AND archived_at IS NULL",[Number(req.params.id),req.currentUser.clinic_id]);
  if(!media)return res.status(404).json({error:"Файл не найден"});
  const reason=String(req.body.reason||"").trim().slice(0,500);
  if(!reason)return res.status(400).json({error:"Укажите причину архивирования"});
  await db.run("UPDATE clinical_media SET archived_at=CURRENT_TIMESTAMP,archived_by_account_id=?,archive_reason=? WHERE id=?",[req.currentUser.account_id,reason,media.id]);
  await writeAudit(req,"archive","clinical_media",media.id,{petId:media.pet_id,reason});
  res.json({success:true});
});

app.get("/api/clinical-media/:id", requirePermission("pets.view"), async (req, res) => {
  const media = await db.get("SELECT * FROM clinical_media WHERE id=? AND clinic_id=? AND archived_at IS NULL", [Number(req.params.id),req.currentUser.clinic_id]);
  if (!media) return res.status(404).json({ error:"Вложение не найдено" });
  try {
    const filePath = path.resolve(CLINICAL_MEDIA_DIR, media.storage_key);
    if (!filePath.startsWith(`${CLINICAL_MEDIA_DIR}${path.sep}`)) throw new Error("Invalid media path");
    const file = await stat(filePath);
    const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
    const headers = {
      "Content-Type": media.mime_type,
      "Cache-Control": "private, max-age=3600",
      "Accept-Ranges": "bytes",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(media.original_name)}`,
    };
    if (range) {
      const start = range[1] ? Number(range[1]) : 0;
      const end = range[2] ? Math.min(Number(range[2]), file.size - 1) : file.size - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= file.size)
        return res.status(416).set("Content-Range", `bytes */${file.size}`).end();
      res.status(206).set({ ...headers, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${file.size}` });
      return createReadStream(filePath, { start, end }).pipe(res);
    }
    res.set({ ...headers, "Content-Length": String(file.size) });
    return createReadStream(filePath).pipe(res);
  } catch { res.status(404).json({ error:"Файл вложения не найден" }); }
});

app.get("/api/pets", requirePermission("pets.view"), async (req, res) => {
  const clinicId = req.currentUser.clinic_id;
  const search = String(req.query.search || "").trim();
  const status = String(req.query.status || "active");
  const type = String(req.query.type || "");
  const risk = String(req.query.risk || "");
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const where = ["p.clinic_id = ?"];
  const params = [clinicId];
  if (["active", "deceased", "archived"].includes(status)) {
    where.push("p.status = ?");
    params.push(status);
  }
  if (type) {
    where.push("p.type = ?");
    params.push(type);
  }
  if (search) {
    const smart = buildSmartCondition(
      ["p.alias", "p.breed", "p.chip_number", "p.lab_number", "COALESCE(c.full_name, '')", "COALESCE(c.phone, '')", "CAST(p.id AS TEXT)"],
      search,
    );
    where.push(`(${smart.sql})`);
    params.push(...smart.params);
  }
  if (risk === "alerts")
    where.push(`EXISTS (SELECT 1 FROM pet_medical_conditions pc
      WHERE pc.pet_id=p.id AND pc.clinic_id=p.clinic_id AND pc.status='active')`);
  if (risk === "vaccine_due")
    where.push(`EXISTS (SELECT 1 FROM vaccination_records vr
      WHERE vr.pet_id=p.id AND vr.clinic_id=p.clinic_id AND COALESCE(vr.status,'active')!='cancelled'
      AND vr.next_due_at IS NOT NULL
      AND date(vr.next_due_at) <= date('now','+30 days'))`);
  const items = await db.all(
    `SELECT p.id,p.alias,p.type,p.breed,p.sex,p.birthday,p.weight,p.color,
       p.chip_number AS chipNumber,p.lab_number AS labNumber,p.status,
       p.photo_data_url AS photoDataUrl,p.reproductive_status AS reproductiveStatus,
       c.id AS clientId,c.full_name AS clientName,c.phone AS clientPhone,
       (SELECT MAX(a.appointment_at) FROM clinic_appointments a WHERE a.pet_id=p.id AND a.status IN ('completed','done')) AS lastVisitAt,
       (SELECT MIN(a.appointment_at) FROM clinic_appointments a WHERE a.pet_id=p.id AND a.status IN ('planned','confirmed','arrived') AND datetime(a.appointment_at)>=datetime('now')) AS nextVisitAt,
       (SELECT COUNT(*) FROM pet_medical_conditions pc WHERE pc.pet_id=p.id AND pc.clinic_id=p.clinic_id AND pc.status='active') AS alertsCount,
       (SELECT MIN(vr.next_due_at) FROM vaccination_records vr WHERE vr.pet_id=p.id AND vr.clinic_id=p.clinic_id AND COALESCE(vr.status,'active')!='cancelled' AND vr.next_due_at IS NOT NULL AND date(vr.next_due_at)>=date('now','-90 days')) AS nextVaccineAt,
       (SELECT mr.weight FROM medical_records mr WHERE mr.pet_id=p.id AND mr.clinic_id=p.clinic_id AND mr.weight>0 ORDER BY datetime(mr.created_at) DESC,mr.id DESC LIMIT 1) AS latestWeight
     FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id
     WHERE ${where.join(" AND ")} ORDER BY p.alias COLLATE NOCASE LIMIT ?`,
    [...params, limit],
  );
  const metrics = await db.get(
    `SELECT COUNT(*) AS total,
      SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN status='deceased' THEN 1 ELSE 0 END) AS deceased,
      SUM(CASE WHEN status='archived' THEN 1 ELSE 0 END) AS archived
     FROM pets WHERE clinic_id=?`,
    [clinicId],
  );
  const types = await db.all(
    "SELECT type,COUNT(*) AS count FROM pets WHERE clinic_id=? AND type!='' GROUP BY type ORDER BY count DESC,type",
    [clinicId],
  );
  res.json({ items, metrics, types });
});

app.get("/api/pets/:id", requirePermission("pets.view"), async (req, res) => {
  const clinicId = req.currentUser.clinic_id;
  const pet = await db.get(
    `SELECT p.id,p.alias,p.type,p.breed,p.sex,p.birthday,p.weight,p.color,
       p.chip_number AS chipNumber,p.lab_number AS labNumber,p.note,p.status,
       p.death_date AS deathDate,p.death_note AS deathNote,p.photo_data_url AS photoDataUrl,
       p.reproductive_status AS reproductiveStatus,p.passport_number AS passportNumber,
       p.insurance_policy AS insurancePolicy,p.distinguishing_marks AS distinguishingMarks,
       p.tattoo_number AS tattooNumber,p.insurance_expires_at AS insuranceExpiresAt,
       p.chip_implanted_at AS chipImplantedAt,p.chip_implant_location AS chipImplantLocation,
       p.blood_type AS bloodType,p.coat_type AS coatType,p.size_category AS sizeCategory,
       p.temperament,p.acquired_at AS acquiredAt,p.acquisition_source AS acquisitionSource,
       p.birth_date_estimated AS birthDateEstimated,
       p.created_at AS createdAt,p.updated_at AS updatedAt,
       (SELECT MAX(a.appointment_at) FROM clinic_appointments a WHERE a.pet_id=p.id AND a.status IN ('completed','done')) AS lastVisitAt,
       c.id AS clientId,c.full_name AS clientName,c.phone AS clientPhone,c.email AS clientEmail
     FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id
     WHERE p.id=? AND p.clinic_id=?`,
    [Number(req.params.id), clinicId],
  );
  if (!pet) return res.status(404).json({ error: "Питомец не найден" });
  const petId = pet.id;
  const [clinicalSummary, anamnesisRow, medicalRecords, appointments, vaccinations, tasks, legacyAttachments, clinicalMedia, ownerHistory] = await Promise.all([
    getPetClinicalSummary(clinicId, petId, req.currentUser.permissions || []),
    db.get(`SELECT lifestyle,housing,nutrition,parasite_prevention AS parasitePrevention,
      housing_type AS housingType,housing_comment AS housingComment,
      nutrition_items_json AS nutritionItemsJson,nutrition_comment AS nutritionComment,
      endoparasite_product AS endoparasiteProduct,endoparasite_date AS endoparasiteDate,
      ectoparasite_product AS ectoparasiteProduct,ectoparasite_date AS ectoparasiteDate,
      reproductive_history AS reproductiveHistory,past_diseases AS pastDiseases,surgeries,
      current_medications AS currentMedications,travel_history AS travelHistory,
      infectious_risks AS infectiousRisks,family_history AS familyHistory,updated_at AS updatedAt
      FROM pet_anamnesis WHERE clinic_id=? AND pet_id=?`, [clinicId, petId]),
    db.all(`SELECT id,admission_id AS admissionId,doctor_name AS doctorName,complaint,diagnosis,
      description,recommendation,weight,temperature,status,record_type AS recordType,
      created_at AS createdAt,updated_at AS updatedAt FROM medical_records
      WHERE clinic_id=? AND pet_id=? ORDER BY datetime(created_at) DESC,id DESC LIMIT 100`, [clinicId, petId]),
    db.all(`SELECT a.id,a.appointment_at AS appointmentAt,a.status,a.channel,a.amount,
      a.doctor_name AS doctorName,a.visit_result_note AS visitResultNote,b.name AS branchName
      FROM clinic_appointments a LEFT JOIN clinic_branches b ON b.id=a.clinic_id AND b.subdomain=a.subdomain
      WHERE a.pet_id=? AND a.subdomain=? ORDER BY datetime(a.appointment_at) DESC LIMIT 100`, [petId, req.currentUser.subdomain]),
    db.all(`SELECT v.id,vc.name AS vaccineName,vc.disease,v.administered_at AS administeredAt,
      v.next_due_at AS nextDueAt,v.batch_number AS batchNumber,v.scheme,v.reactions,v.notes,
      COALESCE(v.status,'active') AS status
      FROM vaccination_records v JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id
      WHERE v.clinic_id=? AND v.pet_id=? ORDER BY datetime(v.administered_at) DESC LIMIT 100`, [clinicId, petId]),
    db.all(`SELECT id,task_type AS taskType,title,description,priority,status,due_at AS dueAt,
      created_at AS createdAt FROM clinic_tasks WHERE clinic_id=? AND pet_id=?
      ORDER BY CASE WHEN status IN ('new','in_progress') THEN 0 ELSE 1 END,datetime(COALESCE(due_at,created_at)) DESC LIMIT 100`, [clinicId, petId]),
    db.all(`SELECT ma.id,ma.file_name AS fileName,ma.mime_type AS mimeType,ma.size_bytes AS sizeBytes,
      ma.caption,ma.created_at AS createdAt,ma.medical_record_id AS medicalRecordId,a.name AS authorName
      FROM medical_record_attachments ma JOIN medical_records mr ON mr.id=ma.medical_record_id
      LEFT JOIN accounts a ON a.id=ma.created_by_account_id
      WHERE ma.clinic_id=? AND mr.pet_id=? ORDER BY datetime(ma.created_at) DESC LIMIT 100`, [clinicId, petId]),
    db.all(`SELECT cm.id,cm.original_name AS fileName,cm.mime_type AS mimeType,cm.size_bytes AS sizeBytes,
      cm.created_at AS createdAt,cm.context_type AS contextType,cm.context_id AS contextId,
      cm.caption,a.name AS authorName
      FROM clinical_media cm LEFT JOIN accounts a ON a.id=cm.created_by_account_id
      WHERE cm.clinic_id=? AND cm.pet_id=? AND cm.archived_at IS NULL
      ORDER BY datetime(cm.created_at) DESC LIMIT 200`,[clinicId,petId]),
    db.all(`SELECT h.id,h.reason,h.transferred_at AS transferredAt,
      fc.full_name AS fromClientName,tc.full_name AS toClientName,a.name AS transferredBy
      FROM pet_owner_history h LEFT JOIN clients fc ON fc.id=h.from_client_id
      LEFT JOIN clients tc ON tc.id=h.to_client_id LEFT JOIN accounts a ON a.id=h.transferred_by_account_id
      WHERE h.clinic_id=? AND h.pet_id=? ORDER BY datetime(h.transferred_at) DESC`, [clinicId, petId]),
  ]);
  const attachments = [
    ...clinicalMedia.map((item)=>({...item,source:"clinical_media",url:`/api/clinical-media/${item.id}`})),
    ...legacyAttachments.map((item)=>({...item,source:"medical_attachment",contextType:"medical_record",contextId:String(item.medicalRecordId),caption:"",url:`/api/medical-records/${item.medicalRecordId}/attachments/${item.id}`})),
  ].sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt));
  let invoices = [];
  if (req.currentUser.permissions.includes("billing.invoices.view"))
    invoices = await db.all(`SELECT id,invoice_date AS invoiceDate,due_date AS dueDate,status,amount,
      paid_amount AS paidAmount FROM clinic_invoices WHERE pet_id=? AND subdomain=? ORDER BY datetime(invoice_date) DESC`, [petId, req.currentUser.subdomain]);
  const timelineComments = await db.all(
    `SELECT pc.id,pc.event_type AS eventType,pc.event_id AS eventId,pc.comment,
      pc.created_at AS createdAt,a.name AS authorName
     FROM pet_timeline_comments pc LEFT JOIN accounts a ON a.id=pc.created_by_account_id
     WHERE pc.clinic_id=? AND pc.pet_id=? ORDER BY datetime(pc.created_at),pc.id`,
    [clinicId,petId],
  );
  const commentsFor = (kind,id) => timelineComments.filter((comment) => comment.eventType===kind && Number(comment.eventId)===Number(id));
  const timeline = [
    ...medicalRecords.map((item) => ({ kind: "medical", at: item.createdAt, title: clinicalPlainText(item.diagnosis || item.complaint) || "Медицинская запись", item, comments:commentsFor("medical",item.id) })),
    ...appointments.map((item) => ({ kind: "appointment", at: item.appointmentAt, title: `Приём · ${item.doctorName || "врач не указан"}`, item:{...item,amount:`${Number(item.amount||0).toLocaleString("ru-RU")} ₽`}, comments:commentsFor("appointment",item.id) })),
    ...vaccinations.map((item) => ({ kind: "vaccination", at: item.administeredAt, title: `Вакцинация · ${item.vaccineName}`, item, comments:commentsFor("vaccination",item.id) })),
    ...tasks.map((item) => ({ kind: "task", at: item.dueAt || item.createdAt, title: item.title, item, comments:commentsFor("task",item.id) })),
    ...ownerHistory.map((item) => ({ kind: "owner", at: item.transferredAt, title: "Смена владельца", item, comments:commentsFor("owner",item.id) })),
    ...attachments.map((item) => ({ kind:"file",at:item.createdAt,title:`Файл · ${item.fileName}`,item,comments:[] })),
  ].filter((item) => item.at).sort((a,b) => new Date(b.at)-new Date(a.at));
  let nutritionItems = [];
  try {
    const parsed = JSON.parse(anamnesisRow?.nutritionItemsJson || "[]");
    if (Array.isArray(parsed)) nutritionItems = parsed.filter((item) => typeof item === "string");
  } catch {}
  const anamnesis = anamnesisRow ? {
    ...anamnesisRow,
    housingComment: anamnesisRow.housingComment || clinicalPlainText(anamnesisRow.housing) || "",
    nutritionItems,
    nutritionComment: anamnesisRow.nutritionComment || clinicalPlainText(anamnesisRow.nutrition) || "",
  } : {};
  delete anamnesis.nutritionItemsJson;
  res.json({ pet, clinicalSummary, anamnesis, medicalRecords, appointments, vaccinations, tasks, attachments, ownerHistory, invoices, timeline });
});

async function petTimelineEventExists(req,petId,kind,eventId) {
  const clinicId=req.currentUser.clinic_id;
  const definitions={
    medical:["medical_records","pet_id","clinic_id"],appointment:["clinic_appointments","pet_id","subdomain"],
    vaccination:["vaccination_records","pet_id","clinic_id"],task:["clinic_tasks","pet_id","clinic_id"],
    owner:["pet_owner_history","pet_id","clinic_id"],
  };
  const definition=definitions[kind]; if(!definition)return false;
  const [table,petColumn,scopeColumn]=definition;
  const scopeValue=scopeColumn==="subdomain"?req.currentUser.subdomain:clinicId;
  return db.get(`SELECT id FROM ${table} WHERE id=? AND ${petColumn}=? AND ${scopeColumn}=?`,[Number(eventId),Number(petId),scopeValue]);
}

app.post("/api/pets/:id/timeline/:kind/:eventId/comments",requirePermission("medical_records.write"),async(req,res)=>{
  const pet=await db.get("SELECT id FROM pets WHERE id=? AND clinic_id=?",[Number(req.params.id),req.currentUser.clinic_id]);
  if(!pet)return res.status(404).json({error:"Питомец не найден"});
  const exists=await petTimelineEventExists(req,pet.id,String(req.params.kind),req.params.eventId);
  if(!exists)return res.status(404).json({error:"Событие истории не найдено"});
  const comment=sanitizeClinicalHtml(req.body.comment);
  if(!comment)return res.status(400).json({error:"Введите комментарий"});
  const result=await db.run(`INSERT INTO pet_timeline_comments
    (clinic_id,pet_id,event_type,event_id,comment,created_by_account_id) VALUES (?,?,?,?,?,?)`,
    [req.currentUser.clinic_id,pet.id,String(req.params.kind),Number(req.params.eventId),comment,req.currentUser.account_id]);
  await writeAudit(req,"comment","pet_timeline_event",pet.id,{kind:req.params.kind,eventId:Number(req.params.eventId),commentId:result.lastID});
  const saved=await db.get(`SELECT pc.id,pc.comment,pc.created_at AS createdAt,a.name AS authorName
    FROM pet_timeline_comments pc LEFT JOIN accounts a ON a.id=pc.created_by_account_id WHERE pc.id=?`,[result.lastID]);
  res.status(201).json({comment:saved});
});

function petSpeciesKey(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (/собак|п[её]с|dog/.test(normalized)) return "dog";
  if (/кош|кот|cat/.test(normalized)) return "cat";
  if (/птиц|попуг|bird/.test(normalized)) return "bird";
  if (/репт|reptile|зме|ящер|snake|lizard/.test(normalized)) return "reptile";
  if (normalized) return "other";
  return "";
}

app.put("/api/pets/:id/anamnesis", requirePermission("medical_records.write"), async (req, res) => {
  const clinicId = req.currentUser.clinic_id;
  const pet = await db.get("SELECT id,type FROM pets WHERE id=? AND clinic_id=?", [Number(req.params.id), clinicId]);
  if (!pet) return res.status(404).json({ error: "Питомец не найден" });
  const richFields = ["reproductiveHistory","pastDiseases","surgeries","currentMedications","travelHistory","infectiousRisks","familyHistory"];
  const value = Object.fromEntries(richFields.map((field) => [field, sanitizeClinicalHtml(req.body[field])]));
  const plain = (input, limit = 200) => String(input || "").trim().slice(0, limit);
  const date = (input) => {
    const candidate = plain(input, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(candidate) && !Number.isNaN(Date.parse(`${candidate}T00:00:00Z`)) ? candidate : "";
  };
  value.housingType = plain(req.body.housingType);
  value.housingComment = plain(req.body.housingComment, 2000);
  value.nutritionItems = Array.from(new Set((Array.isArray(req.body.nutritionItems) ? req.body.nutritionItems : [])
    .map((item) => plain(item)).filter(Boolean))).slice(0, 30);
  value.nutritionComment = plain(req.body.nutritionComment, 4000);
  value.endoparasiteProduct = plain(req.body.endoparasiteProduct);
  value.endoparasiteDate = date(req.body.endoparasiteDate);
  value.ectoparasiteProduct = plain(req.body.ectoparasiteProduct);
  value.ectoparasiteDate = date(req.body.ectoparasiteDate);
  const species = petSpeciesKey(pet.type);
  const speciesValues = [value.housingType, value.housingComment, ...value.nutritionItems, value.nutritionComment,
    value.endoparasiteProduct, value.endoparasiteDate, value.ectoparasiteProduct, value.ectoparasiteDate].filter(Boolean);
  if (!species && speciesValues.length)
    return res.status(400).json({ error: "Сначала укажите вид животного в профиле" });
  if (species) {
    for (const [catalogType, selected] of [
      ["housing", value.housingType ? [value.housingType] : []],
      ["nutrition", value.nutritionItems],
      ["endoparasite", value.endoparasiteProduct ? [value.endoparasiteProduct] : []],
      ["ectoparasite", value.ectoparasiteProduct ? [value.ectoparasiteProduct] : []],
    ]) {
      if (!selected.length) continue;
      const custom = await db.all(
        `SELECT name FROM pet_anamnesis_catalog_entries
         WHERE clinic_id=? AND catalog_type=? AND species=?`,
        [clinicId, catalogType, species],
      );
      const allowed = new Set([
        ...petAnamnesisCatalogItems(catalogType, species).map((item) => item.name.toLocaleLowerCase("ru")),
        ...custom.map((item) => item.name.toLocaleLowerCase("ru")),
      ]);
      if (selected.some((item) => isForeignPetCatalogName(catalogType, species, item) || !allowed.has(item.toLocaleLowerCase("ru"))))
        return res.status(400).json({ error: "Выбранное значение не подходит виду животного" });
    }
  }
  const current = await db.get("SELECT COALESCE(MAX(version),0) AS version FROM pet_anamnesis_versions WHERE clinic_id=? AND pet_id=?", [clinicId, pet.id]);
  await db.run(`INSERT INTO pet_anamnesis_versions (clinic_id,pet_id,version,snapshot_json,change_note,created_by_account_id)
    VALUES (?,?,?,?,?,?)`, [clinicId,pet.id,Number(current.version)+1,JSON.stringify(value),String(req.body.changeNote || "").slice(0,500),req.currentUser.account_id]);
  await db.run(`INSERT INTO pet_anamnesis (clinic_id,pet_id,housing_type,housing_comment,nutrition_items_json,nutrition_comment,
    endoparasite_product,endoparasite_date,ectoparasite_product,ectoparasite_date,reproductive_history,past_diseases,
    surgeries,current_medications,travel_history,infectious_risks,family_history,updated_by_account_id,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(pet_id) DO UPDATE SET housing_type=excluded.housing_type,housing_comment=excluded.housing_comment,
    nutrition_items_json=excluded.nutrition_items_json,nutrition_comment=excluded.nutrition_comment,
    endoparasite_product=excluded.endoparasite_product,endoparasite_date=excluded.endoparasite_date,
    ectoparasite_product=excluded.ectoparasite_product,ectoparasite_date=excluded.ectoparasite_date,
    reproductive_history=excluded.reproductive_history,
    past_diseases=excluded.past_diseases,surgeries=excluded.surgeries,current_medications=excluded.current_medications,
    travel_history=excluded.travel_history,infectious_risks=excluded.infectious_risks,family_history=excluded.family_history,
    updated_by_account_id=excluded.updated_by_account_id,updated_at=CURRENT_TIMESTAMP`,
    [clinicId,pet.id,value.housingType,value.housingComment,JSON.stringify(value.nutritionItems),value.nutritionComment,
      value.endoparasiteProduct,value.endoparasiteDate || null,value.ectoparasiteProduct,value.ectoparasiteDate || null,
      value.reproductiveHistory,value.pastDiseases,value.surgeries,value.currentMedications,value.travelHistory,
      value.infectiousRisks,value.familyHistory,req.currentUser.account_id]);
  await writeAudit(req,"update","pet_anamnesis",pet.id,{ version:Number(current.version)+1 });
  res.json({ anamnesis:value, version:Number(current.version)+1 });
});

app.post(
  "/api/clients",
  requirePermission("clients.manage"),
  async (req, res) => {
    const fullName = String(req.body.fullName || "").trim();
    const phone = String(req.body.phone || "").trim();
    const email = normalizeIdentifier(req.body.email);
    if (!fullName)
      return res.status(400).json({ error: "Укажите ФИО клиента" });
    if (!phone && !email)
      return res
        .status(400)
        .json({ error: "Укажите телефон или email клиента" });

    const branch = await validateBranchAccess(req, req.body.primaryBranchId);
    if (req.body.primaryBranchId && !branch)
      return res.status(400).json({ error: "Филиал не найден" });

    let managerSelection;
    try {
      managerSelection = await resolveClientManagerSelection(
        req,
        req.body.managerMembershipId,
      );
    } catch (error) {
      return res.status(error.status || 400).json({ error: error.message });
    }

    try {
      await validateClientCustomValues(
        req.currentUser.clinic_id,
        req.body.customValues,
      );
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    const phoneNormalized = normalizePhone(phone);
    if (!req.body.allowDuplicate && (phoneNormalized || email)) {
      const duplicate = await db.get(
        `SELECT id, full_name AS fullName FROM clients
       WHERE clinic_id = ? AND status != 'archived'
         AND ((? != '' AND phone_normalized = ?) OR (? != '' AND lower(email) = ?))
       LIMIT 1`,
        [
          req.currentUser.clinic_id,
          phoneNormalized,
          phoneNormalized,
          email,
          email,
        ],
      );
      if (duplicate)
        return res
          .status(409)
          .json({ error: `Возможный дубль: ${duplicate.fullName}`, duplicate });
    }

    const requestedDiscount = Math.max(0, Number(req.body.discount) || 0);
    const loyaltyRule = await db.get("SELECT max_discount_percent FROM loyalty_rules WHERE clinic_id = ?", [req.currentUser.clinic_id]);
    if (requestedDiscount > Number(loyaltyRule?.max_discount_percent ?? 20))
      return res.status(409).json({ error: "Скидка превышает лимит программы лояльности" });
    if (requestedDiscount > 0 && !req.currentUser.permissions.includes("loyalty.manage"))
      return res.status(403).json({ error: "Недостаточно прав для назначения скидки" });

    const result = await db.run(
      `INSERT INTO clients
     (clinic_id, primary_branch_id, full_name, first_name, last_name, middle_name, phone,
      phone_normalized, home_phone, work_phone, email, city, address, zip, apartment, client_type,
      passport_series, passport_number, passport_issued_by, passport_issued_at,
      source, discount, note, vip, unsubscribe, in_blacklist)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.currentUser.clinic_id,
        branch?.id || null,
        fullName,
        String(req.body.firstName || "").trim(),
        String(req.body.lastName || "").trim(),
        String(req.body.middleName || "").trim(),
        phone,
        phoneNormalized,
        String(req.body.homePhone || "").trim(),
        String(req.body.workPhone || "").trim(),
        email,
        String(req.body.city || "").trim(),
        String(req.body.address || "").trim(),
        String(req.body.zip || "").trim(),
        String(req.body.apartment || "").trim(),
        ["permanent", "temporary"].includes(req.body.clientType)
          ? req.body.clientType
          : "permanent",
        String(req.body.passportSeries || "").trim(),
        String(req.body.passportNumber || "").trim(),
        String(req.body.passportIssuedBy || "").trim(),
        req.body.passportIssuedAt || null,
        String(req.body.source || "").trim(),
        requestedDiscount,
        sanitizeClinicalHtml(req.body.note),
        Number(Boolean(req.body.vip)),
        Number(Boolean(req.body.unsubscribe)),
        Number(Boolean(req.body.inBlacklist)),
      ],
    );
    await updateExtendedClientFields(
      req.currentUser.clinic_id,
      result.lastID,
      req.body,
    );
    try {
      await updateClientCustomValues(
        req.currentUser.clinic_id,
        result.lastID,
        req.body.customValues,
      );
    } catch (error) {
      await db.run("DELETE FROM clients WHERE id = ? AND clinic_id = ?", [
        result.lastID,
        req.currentUser.clinic_id,
      ]);
      return res.status(400).json({ error: error.message });
    }
    if (managerSelection) {
      await relationRegistry.setManyToOne(
        req.currentUser.clinic_id,
        "client_manager",
        String(result.lastID),
        String(managerSelection.id),
        { accountId: req.currentUser.account_id },
      );
    }
    await writeAudit(req, "create", "client", result.lastID, { fullName });
    const createdClient = await getClientRecord(
      req.currentUser.clinic_id,
      result.lastID,
    );
    await attachClientManager(req, createdClient);
    await publishWorkflowRecordEvent(req, {
      objectCode: "client",
      recordId: result.lastID,
      eventType: "record.created",
      record: createdClient,
      changedFieldCodes: Object.keys(req.body).map((key) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)),
    });
    res.status(201).json({
      client: createdClient,
    });
  },
);

app.get(
  "/api/clients/:id",
  requirePermission("clients.view"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const pets = await db.all(
      `SELECT id, alias, type, breed, sex, birthday, weight, color, chip_number AS chipNumber,
       lab_number AS labNumber, note, status, death_date AS deathDate, death_note AS deathNote,
       photo_data_url AS photoDataUrl, reproductive_status AS reproductiveStatus,
       passport_number AS passportNumber, insurance_policy AS insurancePolicy,
       distinguishing_marks AS distinguishingMarks,tattoo_number AS tattooNumber,
       insurance_expires_at AS insuranceExpiresAt,chip_implanted_at AS chipImplantedAt,
       chip_implant_location AS chipImplantLocation,blood_type AS bloodType,coat_type AS coatType,
       size_category AS sizeCategory,temperament,acquired_at AS acquiredAt,
       acquisition_source AS acquisitionSource,birth_date_estimated AS birthDateEstimated,
       created_at AS createdAt
     FROM pets WHERE client_id = ? AND clinic_id = ? AND status != 'archived' ORDER BY alias`,
      [client.id, req.currentUser.clinic_id],
    );
    if (!req.currentUser.permissions.includes("billing.invoices.view")) {
      delete client.invoicedAmount;
      delete client.paidAmount;
      delete client.balance;
    }
    await attachClientManager(req, client);
    res.json({ client, pets });
  },
);

async function prepareClientDocument(req, { requireApproved = false } = {}) {
  const client = await getClientRecord(
    req.currentUser.clinic_id,
    req.params.id,
  );
  if (!client)
    throw Object.assign(new Error("Клиент не найден"), { status: 404 });
  const approvalClause = requireApproved
    ? "AND clinic_id = ? AND approval_status = 'approved' AND approved_version = version"
    : "AND (is_system = 1 OR clinic_id = ?)";
  const template = await db.get(
    `SELECT * FROM document_templates WHERE id = ? AND is_active = 1 AND deleted_at IS NULL ${approvalClause}`,
    [Number(req.body.templateId), req.currentUser.clinic_id],
  );
  if (!template)
    throw Object.assign(
      new Error(
        requireApproved
          ? "Сначала утвердите текущую версию формы в настройках"
          : "Печатная форма не найдена",
      ),
      { status: requireApproved ? 409 : 404 },
    );
  const pet = req.body.petId
    ? await db.get(
        "SELECT * FROM pets WHERE id = ? AND client_id = ? AND clinic_id = ?",
        [Number(req.body.petId), client.id, req.currentUser.clinic_id],
      )
    : await db.get(
        "SELECT * FROM pets WHERE client_id = ? AND clinic_id = ? AND status != ? ORDER BY alias LIMIT 1",
        [client.id, req.currentUser.clinic_id, "archived"],
      );
  const clinic = await db.get(
    `SELECT c.name, c.city, c.address, ps.legal_name, ps.inn, ps.kpp, ps.ogrn, ps.legal_address,
       ps.phone, ps.email, ps.website, ps.accent_color, ps.logo_data_url, ps.header_text, ps.footer_text,
       ps.bank_name, ps.bik, ps.settlement_account, ps.correspondent_account,
       ps.director_name, ps.director_title, ps.stamp_data_url, ps.signature_data_url,
       ps.style_preset, ps.paper_size, ps.show_stamp, ps.show_footer_brand
     FROM clinics c LEFT JOIN clinic_print_settings ps ON ps.clinic_id = c.id WHERE c.id = ?`,
    [req.currentUser.clinic_id],
  );
  const legalName = clinic.legal_name || clinic.name;
  const legalAddress =
    clinic.legal_address ||
    [clinic.city, clinic.address].filter(Boolean).join(", ");
  const bankRequisites = [
    clinic.bank_name && `Банк: ${clinic.bank_name}`,
    clinic.bik && `БИК ${clinic.bik}`,
    clinic.settlement_account && `р/с ${clinic.settlement_account}`,
    clinic.correspondent_account && `к/с ${clinic.correspondent_account}`,
  ]
    .filter(Boolean)
    .join(", ");
  const showStamp =
    req.body.showStamp !== undefined
      ? Boolean(req.body.showStamp)
      : clinic.show_stamp !== 0;
  const variables = {
    "document.date": new Intl.DateTimeFormat("ru-RU").format(new Date()),
    "clinic.name": clinic.name,
    "clinic.legal_name": legalName,
    "clinic.inn": clinic.inn || "",
    "clinic.kpp": clinic.kpp || "",
    "clinic.ogrn": clinic.ogrn || "",
    "clinic.address": legalAddress,
    "clinic.phone": clinic.phone,
    "clinic.email": clinic.email,
    "clinic.website": clinic.website,
    "clinic.director_title": clinic.director_title || "Главный врач",
    "clinic.director_name": clinic.director_name || "",
    "clinic.bank_requisites": bankRequisites,
    "clinic.stamp_signature": buildStampSignatureHtml({
      stampDataUrl: clinic.stamp_data_url,
      signatureDataUrl: clinic.signature_data_url,
      showStamp,
    }),
    "clinic.requisites": [
      legalName,
      clinic.inn && `ИНН ${clinic.inn}`,
      clinic.kpp && `КПП ${clinic.kpp}`,
      clinic.ogrn && `ОГРН ${clinic.ogrn}`,
      legalAddress,
    ]
      .filter(Boolean)
      .join(", "),
    "client.id": client.id,
    "client.full_name": client.fullName,
    "client.phone": client.phone,
    "client.email": client.email,
    "client.address": [
      client.zip,
      client.city,
      client.address,
      client.apartment && `кв. ${client.apartment}`,
    ]
      .filter(Boolean)
      .join(", "),
    "client.passport": [
      [client.passportSeries, client.passportNumber].filter(Boolean).join(" "),
      client.passportIssuedBy,
      client.passportIssuedAt,
    ]
      .filter(Boolean)
      .join(", "),
    "pet.alias": pet?.alias,
    "pet.type": ({dog:"Собака",cat:"Кошка",bird:"Птица",rodent:"Грызун",reptile:"Рептилия",other:"Другое"})[pet?.type] || "Не указано",
    "pet.breed": pet?.breed,
    "pet.sex": ({male:"Самец",female:"Самка",unknown:"Пол не указан"})[pet?.sex] || "Пол не указан",
    "pet.birthday": pet?.birthday ? new Intl.DateTimeFormat("ru-RU").format(new Date(pet.birthday)) : "Не указана",
  };
  if ((template.format || "html") === "docx") {
    const buffer = renderDocxTemplate(template.docx_template_base64, variables);
    return {
      client,
      pet,
      template,
      variables,
      format: "docx",
      html: "",
      buffer,
      fileName: safeDocumentFilename(template.name, "docx"),
    };
  }
  const body = renderDocumentTemplate(template.content_html, variables);
  const html = renderPrintDocument({
    title: template.name,
    content: body,
    branding: {
      accentColor: clinic.accent_color,
      logoDataUrl: clinic.logo_data_url,
      legalName,
      inn: clinic.inn,
      legalAddress,
      headerText: clinic.header_text,
      footerText: clinic.footer_text,
      phone: clinic.phone,
      email: clinic.email,
      website: clinic.website,
      stylePreset: clinic.style_preset,
      paperSize: clinic.paper_size,
      showFooterBrand: clinic.show_footer_brand !== 0,
    },
  });
  return {
    client,
    pet,
    template,
    variables,
    format: "html",
    html,
    buffer: null,
    fileName: safeDocumentFilename(template.name, "html"),
  };
}

app.post(
  "/api/clients/:id/document-preview",
  requirePermission("documents.manage"),
  async (req, res) => {
    try {
      const document = await prepareClientDocument(req);
      res.json({
        format: document.format,
        html: document.html,
        fileBase64: document.buffer?.toString("base64") || "",
        fileName: document.fileName,
        template: {
          id: document.template.id,
          name: document.template.name,
          version: document.template.version,
        },
      });
    } catch (error) {
      res
        .status(error.status || 400)
        .json({ error: error.message || "Не удалось сформировать документ" });
    }
  },
);

app.post(
  "/api/clients/:id/documents/issue",
  requirePermission("documents.manage"),
  async (req, res) => {
    try {
      const document = await prepareClientDocument(req, {
        requireApproved: true,
      });
      const payload =
        document.format === "docx"
          ? document.buffer
          : Buffer.from(document.html, "utf8");
      const contentHash = crypto
        .createHash("sha256")
        .update(payload)
        .digest("hex");
      const result = await db.run(
        `INSERT INTO issued_documents
       (clinic_id, template_id, template_version, client_id, pet_id, form_type, title, format,
        rendered_html, rendered_docx_base64, variables_json, content_hash, issued_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          req.currentUser.clinic_id,
          document.template.id,
          document.template.version,
          document.client.id,
          document.pet?.id || null,
          document.template.form_type,
          document.template.name,
          document.format,
          document.html,
          document.buffer?.toString("base64") || "",
          JSON.stringify(document.variables),
          contentHash,
          req.currentUser.account_id,
        ],
      );
      const legalVersion = await documentSignatureService.createVersion({
        clinicId: req.currentUser.clinic_id,
        sourceType: "issued_document",
        sourceId: result.lastID,
        accountId: req.currentUser.account_id,
      });
      await writeAudit(req, "issue", "issued_document", result.lastID, {
        templateId: document.template.id,
        templateVersion: document.template.version,
        contentHash,
        legalVersionId: legalVersion.id,
        snapshotHash: legalVersion.snapshotHash,
      });
      res.status(201).json({
        document: {
          id: result.lastID,
          title: document.template.name,
          format: document.format,
          contentHash,
        },
        html: document.html,
        fileBase64: document.buffer?.toString("base64") || "",
        fileName: document.fileName,
      });
    } catch (error) {
      res
        .status(error.status || 400)
        .json({ error: error.message || "Не удалось выдать документ" });
    }
  },
);

app.get(
  "/api/clients/:id/documents",
  requirePermission("clients.view"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const items = await db.all(
      `SELECT d.id, d.title, d.form_type AS formType, d.format, d.template_version AS templateVersion,
       d.content_hash AS contentHash, d.issued_at AS issuedAt, p.alias AS petAlias, a.name AS issuedBy
     FROM issued_documents d
     LEFT JOIN pets p ON p.id = d.pet_id LEFT JOIN accounts a ON a.id = d.issued_by_account_id
     WHERE d.clinic_id = ? AND d.client_id = ? ORDER BY d.issued_at DESC, d.id DESC`,
      [req.currentUser.clinic_id, client.id],
    );
    res.json({ items });
  },
);

app.get(
  "/api/issued-documents/:id",
  requirePermission("clients.view"),
  async (req, res) => {
    const document = await db.get(
      `SELECT id, title, form_type AS formType, format, rendered_html AS html,
       rendered_docx_base64 AS fileBase64, template_version AS templateVersion,
       content_hash AS contentHash, issued_at AS issuedAt
     FROM issued_documents WHERE id = ? AND clinic_id = ?`,
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!document)
      return res.status(404).json({ error: "Выданный документ не найден" });
    await documentSignatureService.ensureVersion({
      clinicId: req.currentUser.clinic_id,
      sourceType: "issued_document",
      sourceId: document.id,
      accountId: req.currentUser.account_id,
    });
    const envelope = await documentSignatureService.envelope(
      req.currentUser.clinic_id,
      "issued_document",
      document.id,
    );
    const immutableDocument = envelope.versions[0]?.snapshot?.document;
    if (!immutableDocument || envelope.versions[0].integrity !== "valid")
      return res.status(409).json({
        error: "Целостность неизменяемой версии документа нарушена",
        verification: { status: "invalid", algorithm: "SHA-256" },
      });
    res.json({
      document: {
        ...document,
        html: immutableDocument.renderedHtml || "",
        fileBase64: immutableDocument.renderedDocxBase64 || "",
        fileName: safeDocumentFilename(
          document.title,
          document.format === "docx" ? "docx" : "html",
        ),
      },
      verification: {
        status: envelope.integrity,
        algorithm: "SHA-256",
        versionNumber: envelope.versions[0].versionNumber,
        snapshotHash: envelope.versions[0].snapshotHash,
        signatures: envelope.versions[0].signatures,
      },
    });
  },
);

app.put(
  "/api/clients/:id",
  requirePermission("clients.manage"),
  async (req, res) => {
    const existing = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!existing) return res.status(404).json({ error: "Клиент не найден" });
    const fullName = String(req.body.fullName || "").trim();
    const phone = String(req.body.phone || "").trim();
    const email = normalizeIdentifier(req.body.email);
    if (!fullName)
      return res.status(400).json({ error: "Укажите ФИО клиента" });
    if (!phone && !email)
      return res
        .status(400)
        .json({ error: "Укажите телефон или email клиента" });
    const branch = await validateBranchAccess(req, req.body.primaryBranchId);
    if (req.body.primaryBranchId && !branch)
      return res.status(400).json({ error: "Филиал не найден" });

    let managerSelection;
    if (Object.hasOwn(req.body, "managerMembershipId")) {
      try {
        managerSelection = await resolveClientManagerSelection(
          req,
          req.body.managerMembershipId,
        );
      } catch (error) {
        return res.status(error.status || 400).json({ error: error.message });
      }
    }

    try {
      await validateClientCustomValues(
        req.currentUser.clinic_id,
        req.body.customValues,
      );
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }

    const requestedDiscount = Math.max(0, Number(req.body.discount) || 0);
    const loyaltyRule = await db.get("SELECT max_discount_percent FROM loyalty_rules WHERE clinic_id = ?", [req.currentUser.clinic_id]);
    if (requestedDiscount > Number(loyaltyRule?.max_discount_percent ?? 20))
      return res.status(409).json({ error: "Скидка превышает лимит программы лояльности" });
    if (requestedDiscount !== Number(existing.discount || 0) && !req.currentUser.permissions.includes("loyalty.manage"))
      return res.status(403).json({ error: "Недостаточно прав для изменения скидки" });

    await db.run(
      `UPDATE clients SET primary_branch_id = ?, full_name = ?, first_name = ?, last_name = ?, middle_name = ?,
       phone = ?, phone_normalized = ?, home_phone = ?, work_phone = ?, email = ?, city = ?, address = ?,
       zip = ?, apartment = ?, client_type = ?, passport_series = ?, passport_number = ?,
       passport_issued_by = ?, passport_issued_at = ?, source = ?, discount = ?, note = ?,
       vip = ?, unsubscribe = ?, in_blacklist = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND clinic_id = ?`,
      [
        branch?.id || null,
        fullName,
        String(req.body.firstName || "").trim(),
        String(req.body.lastName || "").trim(),
        String(req.body.middleName || "").trim(),
        phone,
        normalizePhone(phone),
        String(req.body.homePhone || "").trim(),
        String(req.body.workPhone || "").trim(),
        email,
        String(req.body.city || "").trim(),
        String(req.body.address || "").trim(),
        String(req.body.zip || "").trim(),
        String(req.body.apartment || "").trim(),
        ["permanent", "temporary"].includes(req.body.clientType)
          ? req.body.clientType
          : "permanent",
        String(req.body.passportSeries || "").trim(),
        String(req.body.passportNumber || "").trim(),
        String(req.body.passportIssuedBy || "").trim(),
        req.body.passportIssuedAt || null,
        String(req.body.source || "").trim(),
        requestedDiscount,
        sanitizeClinicalHtml(req.body.note),
        Number(Boolean(req.body.vip)),
        Number(Boolean(req.body.unsubscribe)),
        Number(Boolean(req.body.inBlacklist)),
        existing.id,
        req.currentUser.clinic_id,
      ],
    );
    await updateExtendedClientFields(
      req.currentUser.clinic_id,
      existing.id,
      req.body,
    );
    try {
      await updateClientCustomValues(
        req.currentUser.clinic_id,
        existing.id,
        req.body.customValues,
      );
    } catch (error) {
      return res.status(400).json({ error: error.message });
    }
    if (managerSelection) {
      await relationRegistry.setManyToOne(
        req.currentUser.clinic_id,
        "client_manager",
        String(existing.id),
        String(managerSelection.id),
        { accountId: req.currentUser.account_id },
      );
    }
    await writeAudit(req, "update", "client", existing.id, { fullName });
    const updatedClient = await getClientRecord(req.currentUser.clinic_id, existing.id);
    await attachClientManager(req, updatedClient);
    await publishWorkflowRecordEvent(req, {
      objectCode: "client",
      recordId: existing.id,
      eventType: "record.updated",
      record: updatedClient,
      changedFieldCodes: Object.keys(req.body).map((key) => key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)),
    });
    res.json({
      client: updatedClient,
    });
  },
);

async function getClientArchiveImpact(connection, req, clientId) {
  const activePets = await connection.all(
    "SELECT id FROM pets WHERE clinic_id = ? AND client_id = ? AND status = 'active' ORDER BY id",
    [req.currentUser.clinic_id, clientId],
  );
  const futureAppointments = await connection.all(
    `SELECT id FROM clinic_appointments
     WHERE subdomain = ? AND canonical_client_id = ?
       AND status IN ('planned', 'confirmed', 'arrived')
       AND datetime(appointment_at) >= datetime('now')
     ORDER BY id`,
    [req.currentUser.subdomain, clientId],
  );
  return {
    petIds: activePets.map((item) => item.id),
    appointmentIds: futureAppointments.map((item) => item.id),
  };
}

app.get(
  "/api/clients/:id/archive-impact",
  requirePermission("clients.manage"),
  requirePermission("pets.manage"),
  requirePermission("appointments.cancel"),
  async (req, res) => {
    const client = await getClientRecord(req.currentUser.clinic_id, req.params.id);
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const impact = await getClientArchiveImpact(db, req, client.id);
    res.json({
      activePets: impact.petIds.length,
      futureAppointments: impact.appointmentIds.length,
    });
  },
);

app.post(
  "/api/clients/:id/archive",
  requirePermission("clients.manage"),
  requirePermission("pets.manage"),
  requirePermission("appointments.cancel"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    if (client.status === "archived")
      return res.status(409).json({ error: "Клиент уже находится в архиве" });
    const reason = String(req.body.reason || "").trim().slice(0, 500);
    if (!reason) return res.status(400).json({ error: "Укажите причину архивации" });
    const cascadeBatchId = crypto.randomUUID();
    const impact = await withTransaction(db, async (tx) => {
      const currentImpact = await getClientArchiveImpact(tx, req, client.id);
      await tx.run(
        "UPDATE clients SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ?",
        [client.id, req.currentUser.clinic_id],
      );
      await tx.run(
        "UPDATE pets SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND client_id = ? AND status = 'active'",
        [req.currentUser.clinic_id, client.id],
      );
      await tx.run(
        `UPDATE clinic_appointments
         SET status = 'cancelled', cancellation_reason_code = 'other',
             cancellation_note = ?, updated_at = CURRENT_TIMESTAMP
         WHERE subdomain = ? AND canonical_client_id = ?
           AND status IN ('planned', 'confirmed', 'arrived')
           AND datetime(appointment_at) >= datetime('now')`,
        [`Клиент помещён в архив: ${reason}`.slice(0, 500), req.currentUser.subdomain, client.id],
      );
      for (const appointmentId of currentImpact.appointmentIds) {
        await tx.run(
          "UPDATE clinical_episodes SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE appointment_id = ?",
          [appointmentId],
        );
        const plans = await tx.all(
          "SELECT id, status FROM follow_up_plans WHERE clinic_id = ? AND booked_appointment_id = ? AND status = 'booked'",
          [req.currentUser.clinic_id, appointmentId],
        );
        for (const plan of plans) {
          await tx.run(
            "UPDATE follow_up_plans SET status = 'pending', booked_appointment_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
            [plan.id],
          );
          await tx.run(
            "INSERT INTO follow_up_plan_history (clinic_id, follow_up_plan_id, from_status, to_status, reason, actor_account_id) VALUES (?, ?, ?, 'pending', ?, ?)",
            [req.currentUser.clinic_id, plan.id, plan.status, `Клиент помещён в архив: ${reason}`.slice(0, 500), req.currentUser.account_id],
          );
        }
        await writeAuditEntry(tx, req, "cancel", "appointment", appointmentId, {
          reason,
          cancellationReasonCode: "other",
          source: "client_archive",
          cascadeBatchId,
        });
      }
      for (const petId of currentImpact.petIds) {
        await writeAuditEntry(tx, req, "archive", "pet", petId, {
          reason,
          source: "client_archive",
          clientId: client.id,
          cascadeBatchId,
        });
      }
      await writeAuditEntry(tx, req, "archive", "client", client.id, {
        reason,
        cascadeBatchId,
        cascade: currentImpact,
      });
      return currentImpact;
    });
    await publishWorkflowRecordEvent(req, {
      objectCode: "client", recordId: client.id, eventType: "record.deactivated",
      record: { ...client, status: "archived" }, changedFieldCodes: ["status"],
    });
    res.json({
      success: true,
      archivedPets: impact.petIds.length,
      cancelledAppointments: impact.appointmentIds.length,
    });
  },
);

app.post(
  "/api/clients/:id/restore",
  requirePermission("clients.manage"),
  requirePermission("pets.manage"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    if (client.status === "active")
      return res.status(409).json({ error: "Клиент уже активен" });
    const reason = String(req.body.reason || "").trim().slice(0, 500);
    if (!reason) return res.status(400).json({ error: "Укажите причину восстановления" });
    const archiveAudit = await db.get(
      `SELECT payload FROM audit_log
       WHERE clinic_id = ? AND entity_type = 'client' AND entity_id = ? AND action = 'archive'
       ORDER BY id DESC LIMIT 1`,
      [req.currentUser.clinic_id, client.id],
    );
    let archivedPetIds = [];
    try {
      const payload = JSON.parse(archiveAudit?.payload || "{}");
      archivedPetIds = Array.isArray(payload?.cascade?.petIds)
        ? payload.cascade.petIds.filter((id) => Number.isInteger(id) && id > 0)
        : [];
    } catch {
      archivedPetIds = [];
    }
    const restoredPetIds = await withTransaction(db, async (tx) => {
      await tx.run(
        "UPDATE clients SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ?",
        [client.id, req.currentUser.clinic_id],
      );
      const restored = [];
      for (const petId of archivedPetIds) {
        const result = await tx.run(
          "UPDATE pets SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ? AND client_id = ? AND status = 'archived'",
          [petId, req.currentUser.clinic_id, client.id],
        );
        if (!result.changes) continue;
        restored.push(petId);
        await writeAuditEntry(tx, req, "restore", "pet", petId, {
          reason,
          source: "client_restore",
          clientId: client.id,
        });
      }
      await writeAuditEntry(tx, req, "restore", "client", client.id, {
        reason,
        restoredPetIds: restored,
        appointmentsRestored: 0,
      });
      return restored;
    });
    await publishWorkflowRecordEvent(req, {
      objectCode: "client", recordId: client.id, eventType: "record.restored",
      record: { ...client, status: "active" }, changedFieldCodes: ["status"],
    });
    res.json({ success: true, restoredPets: restoredPetIds.length, restoredAppointments: 0 });
  },
);

app.post(
  "/api/clients/:id/pets",
  requirePermission("clients.manage"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const alias = String(req.body.alias || "").trim();
    if (!alias)
      return res.status(400).json({ error: "Укажите кличку питомца" });
    const chipNumber = String(req.body.chipNumber || "").trim();
    if (chipNumber) {
      const duplicate = await db.get("SELECT id FROM pets WHERE clinic_id=? AND chip_number=?", [req.currentUser.clinic_id, chipNumber]);
      if (duplicate) return res.status(409).json({ error: "Питомец с таким номером чипа уже существует", duplicatePetId: duplicate.id });
    }
    const photoDataUrl = String(req.body.photoDataUrl || "");
    if (photoDataUrl.length > 2_000_000 || (photoDataUrl && !/^data:image\/(png|jpeg|webp);base64,/i.test(photoDataUrl)))
      return res.status(400).json({ error: "Фотография должна быть PNG, JPEG или WebP размером до 1,5 МБ" });
    const result = await db.run(
      `INSERT INTO pets
     (clinic_id, client_id, alias, type, breed, sex, birthday, weight, color, chip_number, lab_number, note,
      photo_data_url, reproductive_status, passport_number, insurance_policy, distinguishing_marks)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        req.currentUser.clinic_id,
        client.id,
        alias,
        String(req.body.type || "").trim(),
        String(req.body.breed || "").trim(),
        ["male", "female"].includes(req.body.sex) ? req.body.sex : "unknown",
        req.body.birthday || null,
        req.body.weight === "" || req.body.weight == null
          ? null
          : Number(req.body.weight),
        String(req.body.color || "").trim(),
        chipNumber,
        String(req.body.labNumber || "").trim(),
        sanitizeClinicalHtml(req.body.note),
        photoDataUrl,
        ["unknown", "intact", "neutered", "sterilized"].includes(req.body.reproductiveStatus) ? req.body.reproductiveStatus : "unknown",
        String(req.body.passportNumber || "").trim(),
        String(req.body.insurancePolicy || "").trim(),
        String(req.body.distinguishingMarks || "").trim(),
      ],
    );
    await writeAudit(req, "create", "pet", result.lastID, {
      clientId: client.id,
      alias,
    });
    await updateExtendedPetFields(
      req.currentUser.clinic_id,
      result.lastID,
      req.body,
    );
    res.status(201).json({ id: result.lastID });
  },
);

app.put(
  "/api/pets/:id",
  requirePermission("pets.manage"),
  async (req, res) => {
    const pet = await db.get(
      "SELECT * FROM pets WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!pet) return res.status(404).json({ error: "Питомец не найден" });
    const alias = String(req.body.alias || "").trim();
    if (!alias)
      return res.status(400).json({ error: "Укажите кличку питомца" });
    const chipNumber = String(req.body.chipNumber || "").trim();
    if (chipNumber) {
      const duplicate = await db.get("SELECT id FROM pets WHERE clinic_id=? AND chip_number=? AND id<>?", [req.currentUser.clinic_id, chipNumber, pet.id]);
      if (duplicate) return res.status(409).json({ error: "Питомец с таким номером чипа уже существует", duplicatePetId: duplicate.id });
    }
    const photoDataUrl = String(req.body.photoDataUrl ?? pet.photo_data_url ?? "");
    if (photoDataUrl.length > 2_000_000 || (photoDataUrl && !/^data:image\/(png|jpeg|webp);base64,/i.test(photoDataUrl)))
      return res.status(400).json({ error: "Фотография должна быть PNG, JPEG или WebP размером до 1,5 МБ" });
    await db.run(
      `UPDATE pets SET alias = ?, type = ?, breed = ?, sex = ?, birthday = ?, weight = ?, color = ?,
       chip_number = ?, lab_number = ?, note = ?, photo_data_url=?, reproductive_status=?, passport_number=?,
       insurance_policy=?, distinguishing_marks=?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ? AND clinic_id = ?`,
      [
        alias,
        String(req.body.type || "").trim(),
        String(req.body.breed || "").trim(),
        ["male", "female"].includes(req.body.sex) ? req.body.sex : "unknown",
        req.body.birthday || null,
        req.body.weight === "" || req.body.weight == null
          ? null
          : Number(req.body.weight),
        String(req.body.color || "").trim(),
        chipNumber,
        String(req.body.labNumber || "").trim(),
        sanitizeClinicalHtml(req.body.note),
        photoDataUrl,
        ["unknown", "intact", "neutered", "sterilized"].includes(req.body.reproductiveStatus) ? req.body.reproductiveStatus : pet.reproductive_status || "unknown",
        String(req.body.passportNumber ?? pet.passport_number ?? "").trim(),
        String(req.body.insurancePolicy ?? pet.insurance_policy ?? "").trim(),
        String(req.body.distinguishingMarks ?? pet.distinguishing_marks ?? "").trim(),
        pet.id,
        req.currentUser.clinic_id,
      ],
    );
    await updateExtendedPetFields(
      req.currentUser.clinic_id,
      pet.id,
      req.body,
    );
    await writeAudit(req, "update", "pet", pet.id, { alias });
    res.json({ success: true });
  },
);

app.post(
  "/api/pets/:id/status",
  requirePermission("pets.manage"),
  async (req, res) => {
    const pet = await db.get(
      "SELECT * FROM pets WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!pet) return res.status(404).json({ error: "Питомец не найден" });
    const status = ["active", "deceased", "archived"].includes(req.body.status)
      ? req.body.status
      : null;
    if (!status)
      return res.status(400).json({ error: "Некорректный статус питомца" });
    const reason = String(req.body.reason || "").trim().slice(0, 500);
    await db.run(
      "UPDATE pets SET status = ?, death_date = ?, death_note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ?",
      [
        status,
        status === "deceased"
          ? req.body.deathDate || new Date().toISOString().slice(0, 10)
          : null,
        status === "deceased" ? String(req.body.deathNote || "").trim() : "",
        pet.id,
        req.currentUser.clinic_id,
      ],
    );
    await writeAudit(req, "status", "pet", pet.id, { status, reason });
    res.json({ success: true });
  },
);

app.post(
  "/api/pets/:id/transfer",
  requirePermission("pets.transfer"),
  async (req, res) => {
    const pet = await db.get(
      "SELECT * FROM pets WHERE id = ? AND clinic_id = ?",
      [Number(req.params.id), req.currentUser.clinic_id],
    );
    if (!pet) return res.status(404).json({ error: "Питомец не найден" });
    const target = await db.get(
      "SELECT id FROM clients WHERE id = ? AND clinic_id = ? AND status = ?",
      [Number(req.body.clientId), req.currentUser.clinic_id, "active"],
    );
    if (!target)
      return res.status(400).json({ error: "Новый владелец не найден" });
    if (target.id === pet.client_id)
      return res
        .status(400)
        .json({ error: "Этот клиент уже является владельцем" });
    await db.run(
      "UPDATE pets SET client_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND clinic_id = ?",
      [target.id, pet.id, req.currentUser.clinic_id],
    );
    await db.run(
      `INSERT INTO pet_owner_history (clinic_id, pet_id, from_client_id, to_client_id, reason, transferred_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.currentUser.clinic_id, pet.id, pet.client_id, target.id, String(req.body.reason || "").trim().slice(0, 1000), req.currentUser.account_id],
    );
    await writeAudit(req, "transfer", "pet", pet.id, {
      fromClientId: pet.client_id,
      toClientId: target.id,
    });
    res.json({ success: true });
  },
);

app.get(
  "/api/clients/:id/admissions",
  requirePermission("appointments.view"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const items = await db.all(
      `SELECT a.id, a.appointment_at AS appointmentAt, a.status, a.channel, a.amount,
       a.doctor_name AS doctorName, COALESCE(p.alias, a.pet_name) AS petName, b.name AS branchName
     FROM clinic_appointments a
     LEFT JOIN pets p ON p.id = a.pet_id
     JOIN clinic_branches b ON b.id = a.clinic_id
     WHERE a.canonical_client_id = ? AND a.subdomain = ?
     ORDER BY datetime(a.appointment_at) DESC`,
      [client.id, req.currentUser.subdomain],
    );
    res.json({ items });
  },
);

app.get(
  "/api/clients/:id/invoices",
  requirePermission("billing.invoices.view"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const items = await db.all(
      `SELECT i.id, i.invoice_date AS invoiceDate, i.due_date AS dueDate, i.status, i.amount,
       i.paid_amount AS paidAmount, COALESCE(p.alias, '') AS petName, b.name AS branchName
     FROM clinic_invoices i
     LEFT JOIN pets p ON p.id = i.pet_id
     JOIN clinic_branches b ON b.id = i.clinic_id
     WHERE i.canonical_client_id = ? AND i.subdomain = ?
     ORDER BY datetime(i.invoice_date) DESC`,
      [client.id, req.currentUser.subdomain],
    );
    res.json({ items });
  },
);

app.get(
  "/api/clients/:id/payments",
  requirePermission("billing.payments.view"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const items = await db.all(
      `SELECT p.id, p.payment_date AS paymentDate, p.amount, p.method, p.invoice_id AS invoiceId,
       i.invoice_date AS invoiceDate, b.name AS branchName
     FROM clinic_payments p
     JOIN clinic_invoices i ON i.id = p.invoice_id
     JOIN clinic_branches b ON b.id = p.clinic_id
     WHERE i.canonical_client_id = ? AND p.subdomain = ?
     ORDER BY datetime(p.payment_date) DESC`,
      [client.id, req.currentUser.subdomain],
    );
    res.json({ items });
  },
);

app.get(
  "/api/clients/:id/medical-records",
  requirePermission("medical_records.view"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const items = await db.all(
      `SELECT m.*, p.alias AS petName FROM medical_records m
     JOIN pets p ON p.id = m.pet_id
     WHERE m.client_id = ? AND m.clinic_id = ? ORDER BY datetime(m.created_at) DESC`,
      [client.id, req.currentUser.clinic_id],
    );
    res.json({ items });
  },
);

app.get(
  "/api/clients/:id/contacts",
  requirePermission("clients.view"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const items = await db.all(
      `SELECT cc.id, cc.type, cc.result, cc.comment, cc.responsible_name AS responsibleName,
       cc.contacted_at AS contactedAt, p.alias AS petName
     FROM client_contacts cc LEFT JOIN pets p ON p.id = cc.pet_id
     WHERE cc.client_id = ? AND cc.clinic_id = ? ORDER BY datetime(cc.contacted_at) DESC`,
      [client.id, req.currentUser.clinic_id],
    );
    res.json({ items });
  },
);

app.post(
  "/api/clients/:id/contacts",
  requirePermission("clients.manage"),
  async (req, res) => {
    const client = await getClientRecord(
      req.currentUser.clinic_id,
      req.params.id,
    );
    if (!client) return res.status(404).json({ error: "Клиент не найден" });
    const allowedTypes = new Set(["call", "sms", "email", "messenger", "note"]);
    const type = allowedTypes.has(String(req.body?.type || ""))
      ? String(req.body.type)
      : "note";
    const result = String(req.body?.result || "").trim();
    const comment = String(req.body?.comment || "").trim();
    if (!comment && !result) {
      return res.status(400).json({ error: "Введите комментарий или результат контакта" });
    }
    let petId = null;
    if (req.body?.petId) {
      const pet = await db.get(
        "SELECT id FROM pets WHERE id = ? AND client_id = ? AND clinic_id = ?",
        [Number(req.body.petId), client.id, req.currentUser.clinic_id],
      );
      if (!pet) return res.status(404).json({ error: "Питомец клиента не найден" });
      petId = pet.id;
    }
    const inserted = await db.run(
      `INSERT INTO client_contacts
       (clinic_id, client_id, pet_id, type, result, comment, responsible_name, contacted_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [
        req.currentUser.clinic_id,
        client.id,
        petId,
        type,
        result,
        comment,
        req.currentUser.name || "",
      ],
    );
    const created = await db.get(
      `SELECT cc.id, cc.type, cc.result, cc.comment, cc.responsible_name AS responsibleName,
              cc.contacted_at AS contactedAt, p.alias AS petName
       FROM client_contacts cc LEFT JOIN pets p ON p.id = cc.pet_id
       WHERE cc.id = ? AND cc.clinic_id = ?`,
      [inserted.lastID, req.currentUser.clinic_id],
    );
    await writeAudit(req, "create", "client_contact", inserted.lastID, {
      clientId: client.id,
      type,
    });
    res.status(201).json({ contact: created });
  },
);

// Онбординг новой клиники: реальный прогресс по БД и быстрые стартовые пресеты
const STARTER_VET_SERVICES = [
  ["Первичный приём терапевта", "Приёмы", 1800, 30],
  ["Повторный приём терапевта", "Приёмы", 1200, 30],
  ["Вакцинация комплексная", "Вакцинация", 2400, 20],
  ["Чипирование с регистрацией", "Процедуры", 1500, 20],
  ["УЗИ брюшной полости", "Диагностика", 2600, 30],
  ["Общий анализ крови (ОАК)", "Лаборатория", 950, 15],
  ["Биохимический анализ крови", "Лаборатория", 1900, 15],
  ["Инъекция подкожная / внутримышечная", "Процедуры", 350, 10],
  ["Обработка от паразитов", "Профилактика", 700, 15],
  ["Снятие послеоперационных швов", "Хирургия", 800, 15],
];

async function buildOnboardingStatus(req) {
  const clinicId = req.currentUser.clinic_id;
  const subdomain = req.currentUser.subdomain;
  const perms = req.currentUser.permissions || [];
  const [clinic, scheduleRow, servicesRow, clientsRow, petsRow, apptsRow, medRow, invRow] =
    await Promise.all([
      db.get("SELECT name, staff_size, timezone FROM clinics WHERE id = ?", [clinicId]),
      db.get("SELECT COUNT(*) AS count FROM doctor_schedule_intervals WHERE clinic_id = ?", [clinicId]),
      db.get("SELECT COUNT(*) AS count FROM clinic_services WHERE clinic_id = ? AND status = 'active'", [clinicId]),
      db.get("SELECT COUNT(*) AS count FROM clients WHERE clinic_id = ? AND status = 'active'", [clinicId]),
      db.get("SELECT COUNT(*) AS count FROM pets WHERE clinic_id = ? AND status = 'active'", [clinicId]),
      db.get("SELECT COUNT(*) AS count FROM clinic_appointments WHERE subdomain = ? AND status NOT IN ('cancelled','no_show')", [subdomain]),
      db.get("SELECT COUNT(*) AS count FROM medical_records WHERE clinic_id = ?", [clinicId]),
      db.get("SELECT COUNT(*) AS count FROM clinic_invoices WHERE subdomain = ?", [subdomain]),
    ]);

  const counts = {
    schedules: Number(scheduleRow?.count || 0),
    services: Number(servicesRow?.count || 0),
    clients: Number(clientsRow?.count || 0),
    pets: Number(petsRow?.count || 0),
    appointments: Number(apptsRow?.count || 0),
    medicalRecords: Number(medRow?.count || 0),
    invoices: Number(invRow?.count || 0),
  };

  const steps = [
    {
      id: "schedule",
      title: "Врачи и график смен",
      description: "Добавьте смены врача или включите график 5/2 для себя, чтобы в расписании появились свободные окна.",
      done: counts.schedules > 0,
      href: "/appointments",
      actionLabel: "Открыть расписание",
      quickAction:
        counts.schedules === 0 &&
        (perms.includes("appointments.update") || perms.includes("clinic_settings.manage"))
          ? { code: "owner_schedule", label: "Включить мой график 5/2" }
          : null,
    },
    {
      id: "services",
      title: "Прайс-лист услуг",
      description: "Нужен, чтобы добавлять услуги в состав приёма и сразу выставлять счета.",
      done: counts.services > 0,
      href: "/billing",
      actionLabel: "Открыть услуги",
      quickAction:
        counts.services === 0 && perms.includes("billing.services.manage")
          ? { code: "starter_services", label: "Загрузить 10 базовых услуг" }
          : null,
    },
    {
      id: "client_pet",
      title: "Первый клиент и питомец",
      description: "Создайте карточку вручную, импортируйте базу или продиктуйте данные в Heew AI.",
      done: counts.clients > 0 && counts.pets > 0,
      href: "/clients",
      actionLabel: "Открыть клиентов",
      quickAction: null,
    },
    {
      id: "appointment",
      title: "Первая запись на приём",
      description: "Запишите пациента на свободный слот — из приёма открывается рабочее место врача.",
      done: counts.appointments > 0,
      href: "/appointments/new",
      actionLabel: "Новая запись",
      quickAction: null,
    },
    {
      id: "clinical_billing",
      title: "Медкарта и первый счёт",
      description: "Заполните осмотр и оформите счёт, чтобы связать медицину, финансы и дашборд.",
      done: counts.medicalRecords > 0 || counts.invoices > 0,
      href: counts.appointments > 0 ? "/appointments" : "/medical-records",
      actionLabel: counts.appointments > 0 ? "Перейти к приёмам" : "Открыть медкарты",
      quickAction: null,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  return {
    clinicName: clinic?.name || "",
    staffSize: clinic?.staff_size || "1-5",
    completedCount,
    totalCount: steps.length,
    allDone: completedCount === steps.length,
    counts,
    steps,
  };
}

app.get("/api/onboarding/status", requireSession, async (req, res, next) => {
  try {
    res.json(await buildOnboardingStatus(req));
  } catch (error) {
    next(error);
  }
});

app.post("/api/onboarding/quick-setup", requireSession, async (req, res, next) => {
  try {
    const action = String(req.body?.action || "");
    const clinicId = req.currentUser.clinic_id;
    const subdomain = req.currentUser.subdomain;
    const perms = req.currentUser.permissions || [];

    if (action === "starter_services") {
      if (!perms.includes("billing.services.manage")) {
        return res.status(403).json({ error: "Недостаточно прав для добавления услуг" });
      }
      let created = 0;
      for (const [name, group, price, duration] of STARTER_VET_SERVICES) {
        const result = await db.run(
          `INSERT OR IGNORE INTO clinic_services
           (clinic_id, name, service_group, base_price, duration_minutes, status, created_by_account_id)
           VALUES (?, ?, ?, ?, ?, 'active', ?)`,
          [clinicId, name, group, price, duration, req.currentUser.account_id],
        );
        if (result.changes > 0) created += 1;
      }
      await writeAudit(req, "onboarding.starter_services", "clinic", clinicId, { created });
      return res.status(201).json({ created, onboarding: await buildOnboardingStatus(req) });
    }

    if (action === "owner_schedule") {
      if (!perms.includes("appointments.update") && !perms.includes("clinic_settings.manage")) {
        return res.status(403).json({ error: "Недостаточно прав для настройки графика смен" });
      }
      const branch = await db.get(
        "SELECT id FROM clinic_branches WHERE subdomain = ? AND status = 'active' ORDER BY id ASC LIMIT 1",
        [subdomain],
      );
      if (!branch) {
        return res.status(400).json({ error: "Активный филиал клиники не найден" });
      }
      let created = 0;
      const now = new Date();
      for (let offset = 0; offset < 14; offset += 1) {
        const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset));
        const dow = day.getUTCDay();
        if (dow === 0 || dow === 6) continue;
        const startIso = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 6, 0, 0)).toISOString();
        const endIso = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 15, 0, 0)).toISOString();
        const exists = await db.get(
          `SELECT id FROM doctor_schedule_intervals
           WHERE clinic_id = ? AND doctor_membership_id = ? AND datetime(starts_at) < datetime(?) AND datetime(ends_at) > datetime(?)
           LIMIT 1`,
          [clinicId, req.currentUser.id, endIso, startIso],
        );
        if (exists) continue;
        await db.run(
          `INSERT INTO doctor_schedule_intervals
           (clinic_id, branch_id, doctor_membership_id, starts_at, ends_at, interval_type, note, created_by_account_id)
           VALUES (?, ?, ?, ?, ?, 'work', 'Стартовый график 5/2', ?)`,
          [clinicId, branch.id, req.currentUser.id, startIso, endIso, req.currentUser.account_id],
        );
        created += 1;
      }
      await writeAudit(req, "onboarding.owner_schedule", "clinic", clinicId, {
        branchId: branch.id,
        doctorMembershipId: req.currentUser.id,
        created,
      });
      return res.status(201).json({ created, onboarding: await buildOnboardingStatus(req) });
    }

    return res.status(400).json({ error: "Неизвестное действие быстрого старта" });
  } catch (error) {
    next(error);
  }
});

// 2. Регистрация владельца клиники
app.post("/api/auth/register-owner", async (req, res) => {
  const {
    name,
    phone,
    email,
    clinicName,
    city,
    address,
    staffSize,
    subdomain,
    password: requestedPassword,
  } = req.body;

  // Базовая валидация обязательных полей
  if (
    !name ||
    !phone ||
    !email ||
    !clinicName ||
    !city ||
    !address ||
    !staffSize ||
    !subdomain
  ) {
    return res
      .status(400)
      .json({ error: "Пожалуйста, заполните все шаги формы регистрации" });
  }

  const cleanSubdomain = subdomain.trim().toLowerCase();

  // Регулярное выражение для валидации формата поддомена
  if (!/^[a-z0-9-]+$/.test(cleanSubdomain)) {
    return res.status(400).json({
      error:
        "Адрес входа может содержать только латинские буквы, цифры и дефис",
    });
  }

  try {
    // Проверяем, включена ли регистрация глобально
    const allowReg = await db.get(
      'SELECT value FROM settings WHERE key = "allow_owner_registration"',
    );
    if (allowReg?.value !== "true") {
      return res.status(403).json({
        error:
          "Регистрация новых клиник временно отключена администратором платформы",
      });
    }

    // Проверка уникальности поддомена (каждая клиника имеет свой уникальный поддомен)
    const existingSubdomain = await db.get(
      "SELECT id FROM clinics WHERE subdomain = ?",
      [cleanSubdomain],
    );
    if (existingSubdomain) {
      return res.status(400).json({
        error: `Адрес доступа "${cleanSubdomain}" уже занят другой клиникой`,
      });
    }

    // Используем заданный пользователем пароль или генерируем случайный
    const customPassword = typeof requestedPassword === "string" ? requestedPassword.trim() : "";
    if (customPassword && customPassword.length < 8) {
      return res.status(400).json({
        error: "Пароль должен содержать минимум 8 символов",
      });
    }
    const plainPassword = customPassword || generatePassword();
    const hashedPassword = await hashPassword(plainPassword);

    const ownerEmail = email.trim().toLowerCase();

    let registeredClinicId = null;
    await db.exec("BEGIN");
    try {
      const clinicResult = await db.run(
        "INSERT INTO clinics (subdomain, name, city, address, staff_size) VALUES (?, ?, ?, ?, ?)",
        [
          cleanSubdomain,
          clinicName.trim(),
          city.trim(),
          address.trim(),
          staffSize,
        ],
      );
      registeredClinicId = clinicResult.lastID;
      await installSystemObjectDefinitions(db, registeredClinicId);
      await installSystemFieldDefinitions(db, registeredClinicId);
      await installClientManagerRelation(db, registeredClinicId);
      const accountResult = await db.run(
        "INSERT INTO accounts (username, email, phone, password_hash, name) VALUES (?, ?, ?, ?, ?)",
        [ownerEmail, ownerEmail, phone.trim(), hashedPassword, name.trim()],
      );
      await db.run(
        "INSERT INTO memberships (account_id, clinic_id, username, role) VALUES (?, ?, ?, ?)",
        [accountResult.lastID, clinicResult.lastID, ownerEmail, "clinic_owner"],
      );
      await db.run(
        `INSERT INTO clinic_branches (subdomain, name, name_normalized, city, address, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
        [
          cleanSubdomain,
          clinicName.trim(),
          clinicName.trim().toLocaleLowerCase("ru"),
          city.trim(),
          address.trim(),
        ],
      );
      for (const reason of [
        ["Первичный прием", "primary", 30, "#0f766e", 10],
        ["Повторный прием", "follow_up", 30, "#2563eb", 20],
        ["Вакцинация", "vaccination", 20, "#7c3aed", 30],
        ["Экстренный прием", "emergency", 60, "#dc2626", 40],
      ]) {
        await db.run(
          `INSERT OR IGNORE INTO appointment_reasons
           (clinic_id, name, code, default_duration_minutes, color, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [registeredClinicId, ...reason],
        );
      }
      await db.exec("COMMIT");
    } catch (error) {
      await db.exec("ROLLBACK");
      throw error;
    }
    await ensureClinicAccessRoles(registeredClinicId);
    await installSystemLayouts(db, registeredClinicId);
    await ensureClinicInventoryDefaults(db, registeredClinicId, cleanSubdomain);

    // Имитация отправки email (вывод логов в консоль бэкенда)
    console.log(
      "\n================== [SMTP СИМУЛЯЦИЯ ОТПРАВКИ] ==================",
    );
    console.log(`Кому: ${email}`);
    console.log("Тема: Добро пожаловать в Heew! Данные для входа в программу");
    console.log("Текст сообщения:");
    console.log(`Здравствуйте, ${name}!`);
    console.log("Поздравляем с регистрацией вашей клиники в системе Heew.");
    console.log(`Адрес клиники: ${cleanSubdomain}.heew.com`);
    console.log(`Email для входа: ${ownerEmail}`);
    console.log(
      "Одноразовый пароль сформирован и возвращен пользователю по защищенному HTTPS-ответу.",
    );
    console.log(
      "===============================================================\n",
    );

    res.status(201).json({
      success: true,
      email: ownerEmail,
      username: ownerEmail,
      password: plainPassword,
      subdomain: cleanSubdomain,
      name,
      clinicName,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 3. Получение настроек сайта
app.get(
  "/api/owner/dashboard",
  ...requirePermission("dashboard.manage"),
  async (req, res) => {
    const subdomain = req.currentUser.subdomain;
    try {
      const clinic = await db.get("SELECT timezone FROM clinics WHERE id = ?", [req.currentUser.clinic_id]);
      const timeZone = clinic?.timezone || "Europe/Moscow";
      const asOf = new Date();
      const asOfIso = asOf.toISOString();
      const period = clinicDashboardPeriod(timeZone, String(req.query.period || "week"), asOf);
      const range = [period.start.toISOString(), period.end.toISOString()];
      const previousRange = [period.previousStart.toISOString(), period.previousEnd.toISOString()];
      const metricQuery = `SELECT COALESCE(SUM(amount),0) revenueTotal, COALESCE(SUM(paid_amount),0) paidTotal,
        COALESCE(SUM(amount-paid_amount),0) debtTotal, COALESCE(AVG(amount),0) avgCheck, COUNT(*) invoicesCount
        FROM clinic_invoices WHERE subdomain=? AND status!='cancelled' AND datetime(invoice_date)>=datetime(?) AND datetime(invoice_date)<datetime(?)`;
      const activityQuery = `SELECT COUNT(*) appointments, COALESCE(SUM(CASE WHEN status='no_show' THEN 1 ELSE 0 END),0) noShows
        FROM clinic_appointments WHERE subdomain=? AND datetime(appointment_at)>=datetime(?) AND datetime(appointment_at)<datetime(?)`;
      const [summary, previousSummary, openDebt, activity, previousActivity, capacity, statuses, clinics, financeByDay, attentionCounts, debtors, unconfirmedAppointments, overdueTasks, lowStock, qualityCounts] = await Promise.all([
        db.get(metricQuery, [subdomain, ...range]), db.get(metricQuery, [subdomain, ...previousRange]),
        db.get(`SELECT COALESCE(SUM(amount-paid_amount),0) openDebtTotal, COUNT(*) openDebtCount FROM clinic_invoices WHERE subdomain=? AND status NOT IN ('paid','cancelled') AND amount>paid_amount`, [subdomain]),
        db.get(activityQuery, [subdomain, ...range]), db.get(activityQuery, [subdomain, ...previousRange]),
        calculateTodayDoctorCapacity(req.currentUser.clinic_id, subdomain, asOf),
        db.all(`SELECT status,COUNT(*) count FROM clinic_appointments WHERE subdomain=? AND datetime(appointment_at)>=datetime(?) AND datetime(appointment_at)<datetime(?) GROUP BY status ORDER BY count DESC,status`, [subdomain, ...range]),
        db.all(`SELECT b.id,b.name,b.city,b.address,
          COALESCE((SELECT SUM(i.amount) FROM clinic_invoices i WHERE i.clinic_id=b.id AND i.status!='cancelled' AND datetime(i.invoice_date)>=datetime(?) AND datetime(i.invoice_date)<datetime(?)),0) revenue,
          COALESCE((SELECT SUM(i.paid_amount) FROM clinic_invoices i WHERE i.clinic_id=b.id AND i.status!='cancelled' AND datetime(i.invoice_date)>=datetime(?) AND datetime(i.invoice_date)<datetime(?)),0) paid,
          COALESCE((SELECT SUM(i.amount-i.paid_amount) FROM clinic_invoices i WHERE i.clinic_id=b.id AND i.status!='cancelled' AND datetime(i.invoice_date)>=datetime(?) AND datetime(i.invoice_date)<datetime(?)),0) debt,
          COALESCE((SELECT COUNT(*) FROM clinic_appointments a WHERE a.clinic_id=b.id AND datetime(a.appointment_at)>=datetime(?) AND datetime(a.appointment_at)<datetime(?)),0) appointments,
          COALESCE((SELECT SUM(CASE WHEN a.status='no_show' THEN 1 ELSE 0 END) FROM clinic_appointments a WHERE a.clinic_id=b.id AND datetime(a.appointment_at)>=datetime(?) AND datetime(a.appointment_at)<datetime(?)),0) noShows,
          COALESCE((SELECT COUNT(DISTINCT a.doctor_membership_id) FROM clinic_appointments a WHERE a.clinic_id=b.id AND datetime(a.appointment_at)>=datetime(?) AND datetime(a.appointment_at)<datetime(?)),0) activeDoctors
          FROM clinic_branches b WHERE b.subdomain=? ORDER BY b.name`, [...range, ...range, ...range, ...range, ...range, ...range, subdomain]),
        db.all(`SELECT date(invoice_date) date,COALESCE(SUM(amount),0) revenue,COALESCE(SUM(paid_amount),0) paid FROM clinic_invoices WHERE subdomain=? AND status!='cancelled' AND datetime(invoice_date)>=datetime(?) AND datetime(invoice_date)<datetime(?) GROUP BY date(invoice_date) ORDER BY date(invoice_date)`, [subdomain, ...range]),
        db.get(`SELECT
          (SELECT COUNT(*) FROM clinic_invoices WHERE subdomain=? AND status NOT IN ('paid','cancelled') AND amount>paid_amount AND due_date IS NOT NULL AND datetime(due_date)<datetime(?)) overdueInvoices,
          (SELECT COUNT(*) FROM clinic_stock_items WHERE subdomain=? AND quantity<=min_quantity) lowStockItems,
          (SELECT COUNT(*) FROM clinic_appointments WHERE subdomain=? AND status IN ('planned','confirmed') AND datetime(appointment_at)>=datetime(?) AND COALESCE(confirmation_status,'not_sent') IN ('not_sent','unconfirmed','failed')) unconfirmedAppointments,
          (SELECT COUNT(*) FROM clinic_tasks WHERE clinic_id=? AND status NOT IN ('completed','cancelled') AND due_at IS NOT NULL AND datetime(due_at)<datetime(?)) overdueTasks`, [subdomain, asOfIso, subdomain, subdomain, asOfIso, req.currentUser.clinic_id, asOfIso]),
        db.all(`SELECT i.id,b.name clinicName,COALESCE(c.full_name,'Клиент не указан') clientName,COALESCE(p.alias,'') petName,i.amount,i.paid_amount paidAmount,i.due_date dueDate,i.status FROM clinic_invoices i JOIN clinic_branches b ON b.id=i.clinic_id LEFT JOIN clients c ON c.id=i.canonical_client_id LEFT JOIN pets p ON p.id=i.pet_id WHERE i.subdomain=? AND i.status NOT IN ('paid','cancelled') AND i.amount>i.paid_amount ORDER BY CASE WHEN i.due_date IS NOT NULL AND datetime(i.due_date)<datetime(?) THEN 0 ELSE 1 END, datetime(COALESCE(i.due_date,i.invoice_date)), i.id LIMIT 10`, [subdomain, asOfIso]),
        db.all(`SELECT a.id,b.name clinicName,a.doctor_name doctorName,COALESCE(c.full_name,a.client_name) clientName,COALESCE(p.alias,a.pet_name) petName,a.appointment_at appointmentAt,a.status,a.confirmation_status confirmationStatus,a.amount FROM clinic_appointments a JOIN clinic_branches b ON b.id=a.clinic_id LEFT JOIN clients c ON c.id=a.canonical_client_id LEFT JOIN pets p ON p.id=a.pet_id WHERE a.subdomain=? AND a.status IN ('planned','confirmed','arrived') AND datetime(a.appointment_at)>=datetime(?) ORDER BY datetime(a.appointment_at) LIMIT 8`, [subdomain, asOfIso]),
        db.all(`SELECT t.id,t.title,t.priority,t.due_at dueAt,COALESCE(a.name,'Не назначена') assigneeName FROM clinic_tasks t LEFT JOIN memberships m ON m.id=t.assignee_membership_id LEFT JOIN accounts a ON a.id=m.account_id WHERE t.clinic_id=? AND t.status NOT IN ('completed','cancelled') AND t.due_at IS NOT NULL AND datetime(t.due_at)<datetime(?) ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 ELSE 2 END,datetime(t.due_at) LIMIT 5`, [req.currentUser.clinic_id, asOfIso]),
        db.all(`SELECT s.id,b.name clinicName,s.title,s.quantity,s.min_quantity minQuantity,s.unit FROM clinic_stock_items s JOIN clinic_branches b ON b.id=s.clinic_id WHERE s.subdomain=? AND s.quantity<=s.min_quantity ORDER BY CASE WHEN s.min_quantity>0 THEN s.quantity*1.0/s.min_quantity ELSE 0 END,s.id LIMIT 8`, [subdomain]),
        db.get(`SELECT
          (SELECT COUNT(*) FROM clinic_invoices WHERE subdomain=? AND datetime(invoice_date)>=datetime(?) AND datetime(invoice_date)<datetime(?)) periodInvoices,
          (SELECT COUNT(*) FROM clinic_invoices WHERE subdomain=? AND paid_amount>0 AND datetime(invoice_date)>=datetime(?) AND datetime(invoice_date)<datetime(?)) paidInvoices,
          (SELECT COUNT(*) FROM clinic_appointments WHERE subdomain=? AND datetime(appointment_at)>=datetime(?) AND datetime(appointment_at)<datetime(?)) periodAppointments,
          (SELECT COUNT(*) FROM clinic_appointments WHERE subdomain=? AND datetime(appointment_at)>=datetime(?)) futureAppointments,
          (SELECT COUNT(*) FROM clinic_branches WHERE subdomain=?) branches,
          (SELECT COUNT(*) FROM clinic_stock_items WHERE subdomain=?) stockItems,
          (SELECT COUNT(*) FROM clinic_invoices WHERE subdomain=? AND datetime(invoice_date) IS NULL) invalidInvoiceDates,
          (SELECT COUNT(*) FROM clinic_appointments WHERE subdomain=? AND datetime(appointment_at) IS NULL) invalidAppointmentDates,
          (SELECT COUNT(*) FROM clinic_invoices WHERE subdomain=? AND datetime(invoice_date)>=datetime(?) AND datetime(invoice_date)<datetime(?) AND (amount<0 OR paid_amount<0 OR paid_amount>amount)) invalidInvoiceAmounts,
          (SELECT COUNT(*) FROM clinic_invoices WHERE subdomain=? AND amount>paid_amount AND due_date IS NULL) missingInvoiceDueDates,
          (SELECT COUNT(*) FROM clinic_tasks WHERE clinic_id=? AND status NOT IN ('completed','cancelled') AND due_at IS NULL) missingTaskDueDates,
          (SELECT COUNT(*) FROM clinic_stock_items WHERE subdomain=? AND min_quantity<=0) missingStockThresholds,
          (SELECT COUNT(*) FROM clinic_invoices WHERE subdomain=? AND amount>paid_amount) outstandingInvoices,
          (SELECT COUNT(*) FROM clinic_tasks WHERE clinic_id=? AND status NOT IN ('completed','cancelled')) activeTasks`,
          [subdomain, ...range, subdomain, ...range, subdomain, ...range, subdomain, asOfIso, subdomain, subdomain, subdomain, subdomain, subdomain, ...range, subdomain, req.currentUser.clinic_id, subdomain, subdomain, req.currentUser.clinic_id]),
      ]);
      for (const branch of clinics) {
        const branchCapacity = capacity.byBranch.get(branch.id);
        branch.occupancyPercent = branchCapacity?.totalSlots ? Math.round(branchCapacity.occupiedSlots * 100 / branchCapacity.totalSlots) : 0;
      }
      const modernInventoryCountRow = await db.get(
        "SELECT COUNT(*) AS count FROM inventory_items WHERE clinic_id = ? AND status = 'active'",
        [req.currentUser.clinic_id],
      );
      const useModernInventory = Number(modernInventoryCountRow?.count || 0) > 0;
      let resolvedLowStock = lowStock;
      let resolvedLowStockCount = Number(attentionCounts?.lowStockItems || 0);
      if (useModernInventory) {
        const modernLowStock = await db.all(
          `SELECT i.id,
                  COALESCE(
                    (SELECT b.name FROM inventory_stock_movements m
                     JOIN inventory_warehouses w ON w.id = m.warehouse_id
                     LEFT JOIN clinic_branches b ON b.id = w.branch_id
                     WHERE m.clinic_id = i.clinic_id AND m.item_id = i.id
                     ORDER BY m.created_at DESC LIMIT 1),
                    'Основной склад'
                  ) AS clinicName,
                  i.name AS title,
                  COALESCE((SELECT SUM(m.quantity_delta) FROM inventory_stock_movements m WHERE m.clinic_id = i.clinic_id AND m.item_id = i.id), 0) AS quantity,
                  i.min_stock AS minQuantity,
                  u.symbol AS unit
           FROM inventory_items i
           JOIN inventory_units u ON u.id = i.storage_unit_id AND u.clinic_id = i.clinic_id
           WHERE i.clinic_id = ? AND i.status = 'active' AND i.min_stock > 0
             AND COALESCE((SELECT SUM(m.quantity_delta) FROM inventory_stock_movements m WHERE m.clinic_id = i.clinic_id AND m.item_id = i.id), 0) <= i.min_stock
           ORDER BY CASE WHEN i.min_stock > 0 THEN COALESCE((SELECT SUM(m.quantity_delta) FROM inventory_stock_movements m WHERE m.clinic_id = i.clinic_id AND m.item_id = i.id), 0) * 1.0 / i.min_stock ELSE 0 END, i.name
           LIMIT 8`,
          [req.currentUser.clinic_id],
        );
        const modernLowStockCount = await db.get(
          `SELECT COUNT(*) AS count
           FROM inventory_items i
           WHERE i.clinic_id = ? AND i.status = 'active' AND i.min_stock > 0
             AND COALESCE((SELECT SUM(m.quantity_delta) FROM inventory_stock_movements m WHERE m.clinic_id = i.clinic_id AND m.item_id = i.id), 0) <= i.min_stock`,
          [req.currentUser.clinic_id],
        );
        resolvedLowStock = modernLowStock;
        resolvedLowStockCount = Number(modernLowStockCount?.count || 0);
      }
      const value = (row, key) => Number(row?.[key] || 0);
      qualityCounts.attentionSources = value(qualityCounts, "outstandingInvoices") + value(qualityCounts, "activeTasks") + (useModernInventory ? Number(modernInventoryCountRow.count) : value(qualityCounts, "stockItems")) + value(qualityCounts, "periodAppointments");
      res.json({
        generatedAt: asOfIso,
        metricExplanations: dashboardMetricExplanationsFor(req),
        dataQuality: dashboardDataQualitySnapshot(qualityCounts),
        period: dashboardPeriodDto(period, timeZone, asOf),
        summary: { revenueTotal:value(summary,'revenueTotal'), paidTotal:value(summary,'paidTotal'), debtTotal:value(summary,'debtTotal'), openDebtTotal:value(openDebt,'openDebtTotal'), openDebtCount:value(openDebt,'openDebtCount'), invoicesCount:value(summary,'invoicesCount'), avgCheck:value(summary,'avgCheck'), appointments:value(activity,'appointments'), noShows:value(activity,'noShows') },
        comparison: { revenueTotal:value(previousSummary,'revenueTotal'), paidTotal:value(previousSummary,'paidTotal'), debtTotal:value(previousSummary,'debtTotal'), avgCheck:value(previousSummary,'avgCheck'), appointments:value(previousActivity,'appointments'), noShows:value(previousActivity,'noShows') },
        clinics: clinics.map((item) => ({ ...item, revenue:value(item,'revenue'), paid:value(item,'paid'), debt:value(item,'debt'), appointments:value(item,'appointments'), noShows:value(item,'noShows'), activeDoctors:value(item,'activeDoctors') })),
        financeByDay: financeByDay.map((item) => ({ ...item, revenue:value(item,'revenue'), paid:value(item,'paid') })),
        appointmentStatuses: statuses.map((item) => ({ status:item.status, count:value(item,'count') })),
        problems: { overdueInvoices:value(attentionCounts,'overdueInvoices'), lowStockItems:resolvedLowStockCount, unconfirmedAppointments:value(attentionCounts,'unconfirmedAppointments'), overdueTasks:value(attentionCounts,'overdueTasks'), emptySlotsToday:capacity.emptySlotsToday, slotDurationMinutes:capacity.slotDurationMinutes },
        debtors, upcomingAppointments:unconfirmedAppointments, overdueTasks, lowStock: resolvedLowStock,
      });
    } catch (err) { res.status(500).json({ error: err.message }); }
  },
);

app.get(
  "/api/owner/dashboard/source-records",
  ...requirePermission("dashboard.manage"),
  async (req, res) => {
    try {
      const widgetId = String(req.query.widgetId || "");
      const objectCode = String(req.query.object || "");
      const explanation = DASHBOARD_METRIC_EXPLANATIONS[widgetId];
      const source = explanation?.sources.find((item) => item.object === objectCode);
      const config = DASHBOARD_SOURCE_RECORDS[objectCode];
      if (!source || !config) return res.status(400).json({ error: "Источник виджета не поддерживается", code: "invalid_dashboard_source" });
      if (!req.currentUser.permissions.includes(config.permission)) {
        return res.status(403).json({ error: "Недостаточно прав для просмотра исходных записей", permission: config.permission });
      }
      const clinic = await db.get("SELECT timezone FROM clinics WHERE id=?", [req.currentUser.clinic_id]);
      const timeZone = clinic?.timezone || "Europe/Moscow";
      const asOf = dashboardAsOf(req.query.asOf);
      if (!asOf) return res.status(400).json({ error: "Некорректный snapshot времени", code: "invalid_dashboard_as_of" });
      const period = clinicDashboardPeriod(timeZone, String(req.query.period || "week"), asOf);
      const limit = Math.min(50, Math.max(1, Number.parseInt(String(req.query.limit || "25"), 10) || 25));
      const appliedFilter = dashboardSourceFilter(widgetId, objectCode, period, timeZone, asOf);
      const items = await dashboardSourceRecordList(req, widgetId, objectCode, appliedFilter, limit);
      res.json({
        source: { object: objectCode, label: config.label, fields: source.fields },
        period: dashboardPeriodDto(period, timeZone, asOf),
        appliedFilter,
        items,
        limit,
      });
    } catch (err) {
      console.error("Dashboard source records failed", err);
      res.status(500).json({ error: "Не удалось загрузить исходные записи", code: "dashboard_source_failed" });
    }
  },
);

const PUBLIC_SETTING_KEYS = new Set([
  "platform_name",
  "seo_title",
  "seo_description",
  "seo_keywords",
  "favicon_emoji",
  "allow_owner_registration",
  "maintenance_mode",
  "maintenance_message",
]);

const SUPER_ADMIN_SETTING_KEYS = new Set([
  ...PUBLIC_SETTING_KEYS,
  "smtp_host",
  "smtp_port",
  "smtp_user",
]);

app.get("/api/settings", async (req, res, next) => {
  try {
    const session = await getSessionFromRequest(req);
    const isSuperAdmin = Boolean(
      session &&
        session.role === "super_admin" &&
        !session.is_banned &&
        !session.account_is_banned,
    );
    const allowedKeys = isSuperAdmin ? SUPER_ADMIN_SETTING_KEYS : PUBLIC_SETTING_KEYS;
    const settingsList = await db.all("SELECT key, value FROM settings");
    const settingsObj = {};
    settingsList.forEach((s) => {
      if (allowedKeys.has(s.key)) {
        settingsObj[s.key] = s.value;
      }
    });
    res.json(settingsObj);
  } catch (err) {
    next(err);
  }
});

// 4. Обновление настроек сайта (Только Супер Админ)
app.put("/api/settings", requireSuperAdmin, async (req, res) => {
  const settingsData = req.body;
  try {
    for (const [key, value] of Object.entries(settingsData)) {
      await db.run(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        [key, String(value)],
      );
    }
    res.json({ success: true, message: "Настройки успешно обновлены" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Сохранённые фильтры и колонки ───────────────────────────────────────────

app.get("/api/table-preferences", requireSession, async (req, res) => {
  try {
    const page = String(req.query.page || "");
    if (!page) return res.status(400).json({ error: "page обязателен" });
    const rows = await db.all(
      "SELECT id, page_key, name, filters, columns_list, sort_field, sort_direction, is_default FROM user_table_preferences WHERE account_id = ? AND clinic_id = ? AND page_key = ? ORDER BY is_default DESC, name",
      [req.currentUser.account_id, req.currentUser.clinic_id, page],
    );
    res.json({ items: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/table-preferences", requireSession, async (req, res) => {
  try {
    const { page, name, filters, columns, sortField, sortDirection, isDefault } = req.body;
    if (!page || !name) return res.status(400).json({ error: "page и name обязательны" });
    const countRow = await db.get(
      "SELECT COUNT(*) AS cnt FROM user_table_preferences WHERE account_id = ? AND clinic_id = ? AND page_key = ?",
      [req.currentUser.account_id, req.currentUser.clinic_id, page],
    );
    if (countRow.cnt >= 10) return res.status(400).json({ error: "Максимум 10 сохранённых наборов на страницу" });
    if (isDefault) {
      await db.run(
        "UPDATE user_table_preferences SET is_default = 0 WHERE account_id = ? AND clinic_id = ? AND page_key = ?",
        [req.currentUser.account_id, req.currentUser.clinic_id, page],
      );
    }
    const result = await db.run(
      `INSERT INTO user_table_preferences (account_id, clinic_id, page_key, name, filters, columns_list, sort_field, sort_direction, is_default)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.currentUser.account_id, req.currentUser.clinic_id, page, name, JSON.stringify(filters || {}), JSON.stringify(columns || []), sortField || "", sortDirection || "asc", isDefault ? 1 : 0],
    );
    res.json({ id: result.lastID, success: true });
  } catch (err) {
    if (String(err.message || "").includes("UNIQUE")) return res.status(400).json({ error: "Набор с таким именем уже существует" });
    res.status(500).json({ error: err.message });
  }
});

app.put("/api/table-preferences/:id", requireSession, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.get(
      "SELECT id FROM user_table_preferences WHERE id = ? AND account_id = ? AND clinic_id = ?",
      [id, req.currentUser.account_id, req.currentUser.clinic_id],
    );
    if (!existing) return res.status(404).json({ error: "Набор не найден" });
    const { name, filters, columns, sortField, sortDirection, isDefault } = req.body;
    if (isDefault) {
      const pageRow = await db.get("SELECT page_key FROM user_table_preferences WHERE id = ?", [id]);
      await db.run(
        "UPDATE user_table_preferences SET is_default = 0 WHERE account_id = ? AND clinic_id = ? AND page_key = ? AND id != ?",
        [req.currentUser.account_id, req.currentUser.clinic_id, pageRow.page_key, id],
      );
    }
    await db.run(
      `UPDATE user_table_preferences SET name = COALESCE(?, name), filters = COALESCE(?, filters),
       columns_list = COALESCE(?, columns_list), sort_field = COALESCE(?, sort_field),
       sort_direction = COALESCE(?, sort_direction), is_default = COALESCE(?, is_default),
       updated_at = datetime('now') WHERE id = ?`,
      [name || null, filters != null ? JSON.stringify(filters) : null, columns != null ? JSON.stringify(columns) : null, sortField != null ? sortField : null, sortDirection != null ? sortDirection : null, isDefault != null ? (isDefault ? 1 : 0) : null, id],
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/table-preferences/:id", requireSession, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await db.get(
      "SELECT id FROM user_table_preferences WHERE id = ? AND account_id = ? AND clinic_id = ?",
      [id, req.currentUser.account_id, req.currentUser.clinic_id],
    );
    if (!existing) return res.status(404).json({ error: "Набор не найден" });
    await db.run("DELETE FROM user_table_preferences WHERE id = ?", [id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Глобальный поиск ────────────────────────────────────────────────────────

const fuzzyCache = {};

async function getFuzzyIndex(clinicId) {
  const now = Date.now();
  if (fuzzyCache[clinicId] && (now - fuzzyCache[clinicId].timestamp < 60000)) {
    return fuzzyCache[clinicId];
  }
  const [clients, pets] = await Promise.all([
    db.all("SELECT id, full_name AS name, phone, phone_normalized, email, 'client' AS kind FROM clients WHERE clinic_id = ? AND status = 'active'", [clinicId]),
    db.all("SELECT p.id, p.alias AS name, p.chip_number AS chip, p.type, 'pet' AS kind, c.full_name AS owner_name FROM pets p JOIN clients c ON c.id = p.client_id WHERE p.clinic_id = ? AND p.status = 'active'", [clinicId])
  ]);
  const fuseClients = new Fuse(clients, { keys: ['name', 'phone', 'phone_normalized', 'email', 'id'], threshold: 0.3, ignoreLocation: true, includeScore: true });
  const fusePets = new Fuse(pets, { keys: ['name', 'chip', 'owner_name', 'id'], threshold: 0.3, ignoreLocation: true, includeScore: true });
  fuzzyCache[clinicId] = { fuseClients, fusePets, rawClients: clients, rawPets: pets, timestamp: now };
  return fuzzyCache[clinicId];
}

app.get("/api/search", requireClinicUser, async (req, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    if (q.length < 2) return res.json({ items: [] });
    const clinicId = req.currentUser.clinic_id;
    const subdomain = req.currentUser.subdomain;
    const perms = new Set(req.currentUser.permissions || []);
    const canClients = perms.has("clients.view");
    const canPets = perms.has("pets.view");
    const canAppointments = perms.has("appointments.view");
    const canTasks = perms.has("tasks.view");
    const canMedical = perms.has("medical_records.view");
    const canInvoices = perms.has("billing.invoices.view");
    const limit = 8;

    const apptCond = buildSmartCondition(["c.full_name", "p.alias", "a.reason", "CAST(a.id AS TEXT)"], q);
    const taskCond = buildSmartCondition(["t.title", "t.description", "c.full_name", "CAST(t.id AS TEXT)"], q);
    const medCond = buildSmartCondition(["p.alias", "c.full_name", "mr.diagnosis", "mr.complaint", "CAST(mr.id AS TEXT)"], q);
    const invCond = buildSmartCondition(["c.full_name", "CAST(inv.id AS TEXT)"], q);

    const exactMatch = q.replace(/\D/g, "") === q && q.length > 0 ? q : "-1";
    const phoneFull = normalizePhonePattern(q) || "NO_MATCH";
    const phoneFullClean = phoneFull.replace(/%/g, "");

    let clients = [];
    let pets = [];
    if (canClients || canPets) {
      const { fuseClients, fusePets, rawClients, rawPets } = await getFuzzyIndex(clinicId);
      const variants = buildSearchVariants(q);

      const clientResultSet = new Map();
      const petResultSet = new Map();

      for (const variant of variants) {
        if (canClients) {
          fuseClients.search(variant).forEach((r) => {
            if (!clientResultSet.has(r.item.id) || r.score < clientResultSet.get(r.item.id).score) {
              clientResultSet.set(r.item.id, { ...r.item, score: r.score || 0 });
            }
          });
        }
        if (canPets) {
          fusePets.search(variant).forEach((r) => {
            if (!petResultSet.has(r.item.id) || r.score < petResultSet.get(r.item.id).score) {
              petResultSet.set(r.item.id, { ...r.item, score: r.score || 0 });
            }
          });
        }
      }

      if (canClients && (exactMatch !== "-1" || phoneFullClean !== "NO_MATCH")) {
        const cMatch = rawClients.find(
          (d) =>
            String(d.id) === exactMatch ||
            (phoneFullClean !== "NO_MATCH" && d.phone_normalized && d.phone_normalized.includes(phoneFullClean)),
        );
        if (cMatch) clientResultSet.set(cMatch.id, { ...cMatch, score: -1 });
      }
      if (canPets && (exactMatch !== "-1" || q.length > 0)) {
        const pMatch = rawPets.find((d) => String(d.id) === exactMatch || d.chip === q);
        if (pMatch) petResultSet.set(pMatch.id, { ...pMatch, score: -1 });
      }

      clients = canClients
        ? Array.from(clientResultSet.values()).sort((a, b) => a.score - b.score).slice(0, limit)
        : [];
      pets = canPets
        ? Array.from(petResultSet.values()).sort((a, b) => a.score - b.score).slice(0, limit)
        : [];
    }

    const [appointments, tasks, medicalRecords, invoices] = await Promise.all([
      canAppointments
        ? db.all(
            `SELECT a.id, COALESCE(c.full_name, a.client_name, '') || ' · ' || COALESCE(p.alias, a.pet_name, '') AS name, a.status, a.appointment_at, 'appointment' AS kind
             FROM clinic_appointments a
             LEFT JOIN clients c ON c.id = a.canonical_client_id AND c.clinic_id = ?
             LEFT JOIN pets p ON p.id = a.pet_id AND p.clinic_id = ?
             WHERE a.subdomain = ?
             AND ${apptCond.sql}
             ORDER BY CASE WHEN CAST(a.id AS TEXT) = ? THEN 1 ELSE 0 END DESC
             LIMIT ?`,
            [clinicId, clinicId, subdomain, ...apptCond.params, exactMatch, limit],
          )
        : [],
      canTasks
        ? db.all(
            `SELECT t.id, t.title AS name, t.task_type AS type, t.status, 'task' AS kind,
             ${canClients ? "COALESCE(c.full_name,'')" : "''"} AS client_name
             FROM clinic_tasks t
             LEFT JOIN clients c ON c.id = t.client_id AND c.clinic_id = ?
             WHERE t.clinic_id = ?
             AND ${taskCond.sql}
             ORDER BY CASE WHEN CAST(t.id AS TEXT) = ? THEN 1 ELSE 0 END DESC
             LIMIT ?`,
            [clinicId, clinicId, ...taskCond.params, exactMatch, limit],
          )
        : [],
      canMedical
        ? db.all(
            `SELECT mr.id, COALESCE(p.alias,'') || ' · ' || COALESCE(c.full_name,'') AS name, mr.status, mr.created_at, 'medical' AS kind
             FROM medical_records mr
             LEFT JOIN pets p ON p.id = mr.pet_id AND p.clinic_id = ?
             LEFT JOIN clients c ON c.id = mr.client_id AND c.clinic_id = ?
             WHERE mr.clinic_id = ?
             AND ${medCond.sql}
             ORDER BY CASE WHEN CAST(mr.id AS TEXT) = ? THEN 1 ELSE 0 END DESC
             LIMIT ?`,
            [clinicId, clinicId, clinicId, ...medCond.params, exactMatch, limit],
          )
        : [],
      canInvoices
        ? db.all(
            `SELECT inv.id, COALESCE(c.full_name,'') || ' · #' || inv.id AS name, inv.status, inv.amount, 'invoice' AS kind
             FROM clinic_invoices inv
             LEFT JOIN clients c ON c.id = inv.canonical_client_id AND c.clinic_id = ?
             WHERE inv.subdomain = ?
             AND ${invCond.sql}
             ORDER BY CASE WHEN CAST(inv.id AS TEXT) = ? THEN 1 ELSE 0 END DESC
             LIMIT ?`,
            [clinicId, subdomain, ...invCond.params, exactMatch, limit],
          )
        : [],
    ]);

    const items = [
      ...clients.map((c) => ({ ...c, route: `/clients/${c.id}` })),
      ...pets.map((p) => ({ ...p, route: `/pets/${p.id}` })),
      ...appointments.map((a) => ({ ...a, route: `/appointments/${a.id}` })),
      ...tasks.map((t) => ({ ...t, route: `/tasks/${t.id}` })),
      ...medicalRecords.map((m) => ({ ...m, route: `/medical-records/${m.id}` })),
      ...invoices.map((i) => ({ ...i, route: `/billing?invoiceId=${i.id}` })),
    ];

    res.json({ items });
  } catch (err) {
    console.error("SEARCH ERROR:", err);
    next(err);
  }
});

// --- SUPER ADMIN PLATFORM CONTROL PLANE ---
app.get("/api/admin/overview", requireSuperAdmin, async (_req, res, next) => {
  try {
    const overview = await getPlatformOverview(db);
    res.json(overview);
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/clinics", requireSuperAdmin, async (req, res, next) => {
  try {
    const { search, limit, offset } = req.query;
    const result = await listClinics(db, {
      search,
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/clinics/:id", requireSuperAdmin, async (req, res, next) => {
  try {
    const clinic = await getClinicDetails(db, req.params.id);
    if (!clinic) {
      return res.status(404).json({ error: "Клиника не найдена" });
    }
    res.json(clinic);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/clinics", requireSuperAdmin, async (req, res, next) => {
  const { subdomain, name, city, address, ownerName, ownerEmail, ownerPassword } = req.body;
  const targetSubdomain = String(subdomain || "").trim().toLowerCase();
  if (!targetSubdomain || !/^[a-z0-9-]+$/.test(targetSubdomain)) {
    return res.status(400).json({ error: "Поддомен может содержать только строчные латинские буквы, цифры и дефис" });
  }
  const cleanName = String(name || "").trim();
  if (!cleanName) {
    return res.status(400).json({ error: "Укажите название клиники" });
  }
  const cleanOwnerEmail = normalizeIdentifier(ownerEmail || "");
  if (!cleanOwnerEmail || !cleanOwnerEmail.includes("@")) {
    return res.status(400).json({ error: "Укажите корректный email владельца" });
  }
  if (!ownerPassword || String(ownerPassword).length < 8) {
    return res.status(400).json({ error: "Пароль владельца должен быть не менее 8 символов" });
  }
  const cleanOwnerName = String(ownerName || "").trim();
  if (!cleanOwnerName) {
    return res.status(400).json({ error: "Укажите имя владельца" });
  }

  try {
    const existingClinic = await db.get("SELECT id FROM clinics WHERE LOWER(subdomain) = ?", [targetSubdomain]);
    if (existingClinic) {
      return res.status(400).json({ error: `Поддомен "${targetSubdomain}" уже занят` });
    }

    const existingAccount = await db.get("SELECT id FROM accounts WHERE LOWER(email) = ? OR LOWER(username) = ?", [cleanOwnerEmail, cleanOwnerEmail]);
    if (existingAccount) {
      return res.status(400).json({ error: `Email "${cleanOwnerEmail}" уже используется в системе` });
    }

    let createdClinicId;

    await db.exec("BEGIN");
    try {
      const clinicResult = await db.run(
        "INSERT INTO clinics (subdomain, name, city, address) VALUES (?, ?, ?, ?)",
        [targetSubdomain, cleanName, String(city || "").trim(), String(address || "").trim()]
      );
      createdClinicId = clinicResult.lastID;
      await installSystemObjectDefinitions(db, createdClinicId);
      await installSystemFieldDefinitions(db, createdClinicId);
      await installClientManagerRelation(db, createdClinicId);

      const hashedPassword = await hashPassword(ownerPassword);
      const accountResult = await db.run(
        "INSERT INTO accounts (username, email, password_hash, name) VALUES (?, ?, ?, ?)",
        [cleanOwnerEmail, cleanOwnerEmail, hashedPassword, cleanOwnerName]
      );
      await db.run(
        "INSERT INTO memberships (account_id, clinic_id, username, role) VALUES (?, ?, ?, 'clinic_owner')",
        [accountResult.lastID, createdClinicId, cleanOwnerEmail]
      );
      await db.run(
        `INSERT INTO clinic_branches (subdomain, name, name_normalized, city, address, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
        [
          targetSubdomain,
          cleanName,
          cleanName.toLocaleLowerCase("ru"),
          String(city || "").trim(),
          String(address || "").trim(),
        ],
      );
      for (const reason of [
        ["Первичный прием", "primary", 30, "#0f766e", 10],
        ["Повторный прием", "follow_up", 30, "#2563eb", 20],
        ["Вакцинация", "vaccination", 20, "#7c3aed", 30],
        ["Экстренный прием", "emergency", 60, "#dc2626", 40],
      ]) {
        await db.run(
          `INSERT OR IGNORE INTO appointment_reasons
           (clinic_id, name, code, default_duration_minutes, color, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [createdClinicId, ...reason],
        );
      }
      await db.exec("COMMIT");
    } catch (err) {
      await db.exec("ROLLBACK");
      throw err;
    }

    await ensureClinicAccessRoles(createdClinicId);
    await installSystemLayouts(db, createdClinicId);
    await ensureClinicInventoryDefaults(db, createdClinicId, targetSubdomain);

    const clinic = await getClinicDetails(db, createdClinicId);
    res.status(201).json(clinic);
  } catch (error) {
    next(error);
  }
});

app.put("/api/admin/clinics/:id", requireSuperAdmin, async (req, res, next) => {
  try {
    const updated = await updateClinic(db, req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ error: "Клиника не найдена" });
    }
    res.json({ clinic: updated });
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/system/health", requireSuperAdmin, async (_req, res, next) => {
  try {
    const health = await getSystemHealth(db, { dbPath: process.env.DATABASE_PATH || './database.sqlite' });
    res.json(health);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/system/sanitize-fk", requireSuperAdmin, async (_req, res, next) => {
  try {
    const result = await sanitizeForeignKeysInDb(db);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/system/wal-checkpoint", requireSuperAdmin, async (_req, res, next) => {
  try {
    const info = await db.get("PRAGMA wal_checkpoint(TRUNCATE)");
    res.json({ success: true, checkpoint: info || null });
  } catch (err) {
    next(err);
  }
});

// --- Маршруты управления платформенными воркерами (Worker Engine) ---
app.get("/api/admin/workers", requireSuperAdmin, async (_req, res, next) => {
  try {
    const workers = getWorkersStatus();
    res.json({ workers });
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/workers/:id/run", requireSuperAdmin, async (req, res, next) => {
  try {
    const result = await runWorker(req.params.id, db, { triggeredBy: 'manual' });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/workers/run-all", requireSuperAdmin, async (_req, res, next) => {
  try {
    const results = await runAllMaintenanceWorkers(db, { triggeredBy: 'manual' });
    res.json({ success: true, results });
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/workers/history", requireSuperAdmin, async (req, res, next) => {
  try {
    const { limit, workerId } = req.query;
    const history = await getWorkerRunsHistory(db, { limit, workerId });
    res.json({ history });
  } catch (err) {
    next(err);
  }
});

// --- Prometheus Scrape Endpoint (/metrics) ---
app.get("/metrics", async (req, res) => {
  const token = process.env.HEEW_METRICS_TOKEN;
  if (IS_PRODUCTION && !token) {
    return res.status(503).send("Metrics endpoint is not configured");
  }
  if (token) {
    const auth = req.headers.authorization || "";
    const expected = `Bearer ${token}`;
    const provided = Buffer.from(auth);
    const expectedBuf = Buffer.from(expected);
    const ok =
      provided.length === expectedBuf.length &&
      crypto.timingSafeEqual(provided, expectedBuf);
    if (!ok) {
      return res.status(401).send("Unauthorized");
    }
  }
  res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
  res.send(await renderPrometheusMetrics());
});

// --- Маршруты встроенной телеметрии (Observability, Loki Logs, Alerts) ---
app.get("/api/admin/telemetry/metrics", requireSuperAdmin, async (_req, res) => {
  res.json(await getMetricsSummary());
});

app.get("/api/admin/telemetry/domain-metrics", requireSuperAdmin, async (_req, res) => {
  try {
    const data = await getDomainTelemetry(db);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/telemetry/logs", requireSuperAdmin, async (req, res) => {
  const { level, clinicId, search, limit, offset } = req.query;
  const result = queryLogs({ level, clinicId, search, limit, offset });
  res.json(result);
});

app.get("/api/admin/telemetry/logs/stream", requireSuperAdmin, async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  subscribeToLogStream(res);
});

app.get("/api/admin/telemetry/alerts", requireSuperAdmin, async (_req, res) => {
  res.json(await evaluateSystemAlerts());
});

app.post("/api/admin/telemetry/alerts/config", requireSuperAdmin, async (req, res) => {
  try {
    const result = await saveAlertChannelsConfig(db, req.body || {});
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/telemetry/alerts/test", requireSuperAdmin, async (req, res) => {
  try {
    const result = await sendTestAlert(req.body?.channel);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Маршруты интеграции с WEEEK (Задачи и Постмортемы) ---
app.get("/api/admin/integrations/weeek/config", requireSuperAdmin, (req, res) => {
  try {
    res.json(getWeeekConfig());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/integrations/weeek/config", requireSuperAdmin, async (req, res) => {
  try {
    const config = await saveWeeekConfig(db, req.body || {});
    res.json(config);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/admin/integrations/weeek/test", requireSuperAdmin, async (req, res) => {
  try {
    const result = await testWeeekConnection();
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/integrations/weeek/projects", requireSuperAdmin, async (req, res) => {
  try {
    const projects = await getWeeekProjects();
    res.json({ projects });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/integrations/weeek/board-columns", requireSuperAdmin, async (req, res) => {
  try {
    const { boardId } = req.query;
    const columns = await getWeeekBoardColumns(boardId);
    res.json({ columns });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// --- Маршруты Центра Управления Инцидентами и Автохилингом ---
app.get("/api/admin/incidents", requireSuperAdmin, async (req, res) => {
  try {
    const { limit, offset, severity, status, search } = req.query;
    const data = await listIncidents(db, {
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
      severity,
      status,
      search,
    });
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/admin/incidents/:id", requireSuperAdmin, async (req, res, next) => {
  try {
    const data = await getIncidentDetails(db, req.params.id);
    if (!data) return res.status(404).json({ error: "Инцидент не найден" });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/incidents/:id/acknowledge", requireSuperAdmin, async (req, res, next) => {
  try {
    const actorEmail = req.currentUser?.email || req.currentUser?.username || "super_admin";
    const result = await acknowledgeIncident(db, {
      incidentId: req.params.id,
      userEmail: actorEmail,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/incidents/:id/remediate", requireSuperAdmin, async (req, res, next) => {
  try {
    const actorEmail = req.currentUser?.email || req.currentUser?.username || "super_admin";
    const result = await remediateIncident(db, {
      incidentId: req.params.id,
      action: req.body?.action,
      resolvedBy: actorEmail,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/incidents/:id/resolve-root-cause", requireSuperAdmin, async (req, res, next) => {
  try {
    const actorEmail = req.currentUser?.email || req.currentUser?.username || "super_admin";
    const result = await resolveRootCause(db, {
      incidentId: req.params.id,
      resolvedBy: actorEmail,
      postMortemNotes: req.body?.postMortemNotes,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/incidents/simulate", requireSuperAdmin, async (req, res, next) => {
  try {
    const result = await registerIncident(db, req.body || {});
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/audit-logs", requireSuperAdmin, async (req, res, next) => {
  try {
    const { clinicId, action, entityType, search, limit, offset } = req.query;
    const result = await listAuditLogs(db, {
      clinicId,
      action,
      entityType,
      search,
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/jobs/workflows", requireSuperAdmin, async (req, res, next) => {
  try {
    const { clinicId, status, limit, offset } = req.query;
    const result = await listWorkflowRuns(db, {
      clinicId,
      status,
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/jobs/workflows/:id/retry", requireSuperAdmin, async (req, res, next) => {
  try {
    const updated = await retryWorkflowRun(db, req.params.id);
    if (!updated) return res.status(404).json({ error: "Задача автоматизации не найдена" });
    res.json({ success: true, run: updated });
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/jobs/imports", requireSuperAdmin, async (req, res, next) => {
  try {
    const { clinicId, status, limit, offset } = req.query;
    const result = await listImportJobs(db, {
      clinicId,
      status,
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/jobs/webhooks", requireSuperAdmin, async (req, res, next) => {
  try {
    const { clinicId, status, limit, offset } = req.query;
    const result = await listWebhookDeliveries(db, {
      clinicId,
      status,
      limit: limit ? Number(limit) : 50,
      offset: offset ? Number(offset) : 0,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/jobs/webhooks/:id/retry", requireSuperAdmin, async (req, res, next) => {
  try {
    const updated = await retryWebhookDelivery(db, req.params.id);
    if (!updated) return res.status(404).json({ error: "Доставка вебхука не найдена" });
    res.json({ success: true, delivery: updated });
  } catch (err) {
    next(err);
  }
});

app.get("/api/admin/clinics/:id/ai", requireSuperAdmin, async (req, res, next) => {
  try {
    const details = await getClinicAiDetails(db, req.params.id);
    if (!details) return res.status(404).json({ error: "Клиника не найдена" });
    res.json(details);
  } catch (err) {
    next(err);
  }
});

app.put("/api/admin/clinics/:id/ai/settings", requireSuperAdmin, async (req, res, next) => {
  try {
    const updated = await updateClinicAiSettings(db, req.params.id, req.body, {
      accountId: req.currentUser.account_id,
      membershipId: req.currentUser.membership_id,
    });
    if (!updated) return res.status(404).json({ error: "Клиника не найдена" });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

app.post("/api/admin/clinics/:id/ai/credits/topup", requireSuperAdmin, async (req, res, next) => {
  try {
    const updated = await topupClinicAiCredits(db, req.params.id, req.body, {
      accountId: req.currentUser.account_id,
      membershipId: req.currentUser.membership_id,
    });
    if (!updated) return res.status(404).json({ error: "Клиника не найдена" });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// 5. Получение списка пользователей (Только Супер Админ)
app.get(["/api/users", "/api/admin/users"], requireSuperAdmin, async (req, res, next) => {
  try {
    const limit = Math.max(1, Math.min(500, Number(req.query.limit) || 500));
    const offset = Math.max(0, Number(req.query.offset) || 0);
    const users = await db.all(
      `SELECT
         m.id, m.username, m.role, m.is_banned, m.created_at,
         a.name, a.phone, a.email,
         COALESCE(c.subdomain, '') AS subdomain,
         COALESCE(c.name, '') AS clinic_name
       FROM memberships m
       JOIN accounts a ON a.id = m.account_id
       LEFT JOIN clinics c ON c.id = m.clinic_id
       ORDER BY m.id
       LIMIT ? OFFSET ?`,
      [limit, offset],
    );
    res.json(users);
  } catch (err) {
    next(err);
  }
});

// 6. Создание пользователя администратором (Только Супер Админ)
app.post(["/api/users", "/api/admin/users"], requireSuperAdmin, async (req, res, next) => {
  const { username, subdomain, password, role, name, email } = req.body;
  const targetSubdomain = (subdomain || "").trim().toLowerCase();

  if (!username || !password || !role || !name) {
    return res.status(400).json({ error: "Заполните все обязательные поля" });
  }
  if (String(password).length < 8) {
    return res
      .status(400)
      .json({ error: "Пароль должен содержать не менее 8 символов" });
  }

  try {
    let clinicId = null;
    if (role !== "super_admin") {
      if (!targetSubdomain)
        return res
          .status(400)
          .json({ error: "Для пользователя клиники укажите поддомен" });
      let clinic = await db.get("SELECT id FROM clinics WHERE subdomain = ?", [
        targetSubdomain,
      ]);
      if (!clinic) {
        const result = await db.run(
          "INSERT INTO clinics (subdomain, name) VALUES (?, ?)",
          [targetSubdomain, `Клиника ${targetSubdomain}`],
        );
        clinic = { id: result.lastID };
        await installSystemObjectDefinitions(db, clinic.id);
        await installSystemFieldDefinitions(db, clinic.id);
        await installClientManagerRelation(db, clinic.id);
      }
      clinicId = clinic.id;
    }

    const existing = await db.get(
      "SELECT id FROM memberships WHERE username = ? AND COALESCE(clinic_id, 0) = COALESCE(?, 0)",
      [username, clinicId],
    );
    if (existing) {
      return res.status(400).json({
        error: `Логин "${username}" уже занят в поддомене "${targetSubdomain}"`,
      });
    }

    await db.exec("BEGIN");
    let membershipId;
    try {
      const accountResult = await db.run(
        "INSERT INTO accounts (username, email, password_hash, name) VALUES (?, ?, ?, ?)",
        [
          username,
          normalizeIdentifier(
            email || (username.includes("@") ? username : ""),
          ),
          await hashPassword(password),
          name,
        ],
      );
      const membershipResult = await db.run(
        "INSERT INTO memberships (account_id, clinic_id, username, role) VALUES (?, ?, ?, ?)",
        [accountResult.lastID, clinicId, username, role],
      );
      membershipId = membershipResult.lastID;
      await db.exec("COMMIT");
    } catch (error) {
      await db.exec("ROLLBACK");
      throw error;
    }

    if (clinicId) await installSystemLayouts(db, clinicId);

    res.status(201).json({
      id: membershipId,
      username,
      subdomain: targetSubdomain,
      role,
      name,
      is_banned: 0,
    });
  } catch (err) {
    next(err);
  }
});

// 7. Редактирование пользователя (Только Супер Админ)
app.put(["/api/users/:id", "/api/admin/users/:id"], requireSuperAdmin, async (req, res, next) => {
  const { username, subdomain, password, role, name, email } = req.body;
  const { id } = req.params;
  const targetSubdomain = (subdomain || "").trim().toLowerCase();

  if (!username || !role || !name) {
    return res.status(400).json({ error: "Логин, роль и имя обязательны" });
  }
  if (password && String(password).length < 8) {
    return res
      .status(400)
      .json({ error: "Пароль должен содержать не менее 8 символов" });
  }

  try {
    const user = await getMembershipById(id);
    if (!user) {
      return res.status(404).json({ error: "Пользователь не найден" });
    }

    if (user.membership_id === req.currentUser.id && role !== "super_admin") {
      return res
        .status(400)
        .json({ error: "Вы не можете изменить свою собственную роль" });
    }

    let clinicId = null;
    if (role !== "super_admin") {
      if (!targetSubdomain)
        return res
          .status(400)
          .json({ error: "Для пользователя клиники укажите поддомен" });
      let clinic = await db.get("SELECT id FROM clinics WHERE subdomain = ?", [
        targetSubdomain,
      ]);
      if (!clinic) {
        const result = await db.run(
          "INSERT INTO clinics (subdomain, name) VALUES (?, ?)",
          [targetSubdomain, `Клиника ${targetSubdomain}`],
        );
        clinic = { id: result.lastID };
        await installSystemObjectDefinitions(db, clinic.id);
        await installSystemFieldDefinitions(db, clinic.id);
        await installClientManagerRelation(db, clinic.id);
      }
      clinicId = clinic.id;
    }

    const existing = await db.get(
      "SELECT id FROM memberships WHERE username = ? AND COALESCE(clinic_id, 0) = COALESCE(?, 0) AND id != ?",
      [username, clinicId, id],
    );
    if (existing)
      return res.status(400).json({
        error: `Логин "${username}" уже занят в поддомене "${targetSubdomain}"`,
      });

    const nextEmail = normalizeIdentifier(
      email || (username.includes("@") ? username : user.email),
    );
    const nextPasswordHash = password ? await hashPassword(password) : null;

    await withTransaction(db, async (tx) => {
      await tx.run(
        "UPDATE memberships SET username = ?, clinic_id = ?, role = ? WHERE id = ?",
        [username, clinicId, role, id],
      );
      await tx.run(
        "UPDATE accounts SET username = ?, email = ?, name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [username, nextEmail, name, user.account_id],
      );
      if (nextPasswordHash) {
        await tx.run(
          "UPDATE accounts SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [nextPasswordHash, user.account_id],
        );
        await tx.run("DELETE FROM sessions WHERE account_id = ? AND id != ?", [
          user.account_id,
          req.session.session_id,
        ]);
      }
    });

    res.json({
      id: Number(id),
      username,
      subdomain: targetSubdomain,
      role,
      name,
    });
  } catch (err) {
    next(err);
  }
});

// 8. Удаление пользователя (Только Супер Админ)
app.delete(["/api/users/:id", "/api/admin/users/:id"], requireSuperAdmin, async (req, res, next) => {
  const { id } = req.params;

  try {
    const user = await getMembershipById(id);
    if (!user) {
      return res.status(404).json({ error: "Пользователь не найден" });
    }

    if (user.membership_id === req.currentUser.id) {
      return res
        .status(400)
        .json({ error: "Вы не можете удалить самого себя" });
    }

    await withTransaction(db, async (tx) => {
      await tx.run(
        "DELETE FROM sessions WHERE membership_id = ? OR impersonator_membership_id = ?",
        [id, id],
      );
      await tx.run("DELETE FROM memberships WHERE id = ?", [id]);
      const membershipsLeft = await tx.get(
        "SELECT COUNT(*) AS count FROM memberships WHERE account_id = ?",
        [user.account_id],
      );
      if (membershipsLeft.count === 0) {
        await tx.run("DELETE FROM accounts WHERE id = ?", [user.account_id]);
      }
    });
    res.json({ success: true, message: "Пользователь удален" });
  } catch (err) {
    next(err);
  }
});

// 9. Бан пользователя (Только Супер Админ)
app.post(["/api/users/:id/ban", "/api/admin/users/:id/ban"], requireSuperAdmin, async (req, res, next) => {
  const { id } = req.params;

  try {
    const user = await getMembershipById(id);
    if (!user) {
      return res.status(404).json({ error: "Пользователь не найден" });
    }

    if (user.membership_id === req.currentUser.id) {
      return res
        .status(400)
        .json({ error: "Вы не можете заблокировать самого себя" });
    }

    const newBanStatus = user.is_banned === 1 ? 0 : 1;
    await db.run("UPDATE memberships SET is_banned = ? WHERE id = ?", [
      newBanStatus,
      id,
    ]);
    if (newBanStatus === 1)
      await db.run("DELETE FROM sessions WHERE membership_id = ?", [id]);

    res.json({
      success: true,
      is_banned: newBanStatus,
      message:
        newBanStatus === 1
          ? "Пользователь заблокирован"
          : "Пользователь разблокирован",
    });
  } catch (err) {
    next(err);
  }
});

// 10. Имперсонация
app.post("/api/auth/impersonate/:id", requireSuperAdmin, async (req, res, next) => {
  const { id } = req.params;

  try {
    const targetUser = await getMembershipById(id);
    if (!targetUser) {
      return res.status(404).json({ error: "Пользователь не найден" });
    }

    if (targetUser.is_banned === 1) {
      return res.status(400).json({
        error: "Невозможно войти от имени заблокированного пользователя",
      });
    }

    await db.run(
      `UPDATE sessions SET
         impersonator_account_id = account_id,
         impersonator_membership_id = membership_id,
         account_id = ?, membership_id = ?
       WHERE id = ?`,
      [targetUser.account_id, targetUser.membership_id, req.session.session_id],
    );

    res.json({
      impersonated: true,
      user: toPublicUser(targetUser),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/impersonate-clinic/:clinicId", requireSuperAdmin, async (req, res, next) => {
  const { clinicId } = req.params;
  try {
    let ownerMembership = await db.get(
      `SELECT m.id as membership_id FROM memberships m
       WHERE m.clinic_id = ? AND m.is_banned = 0 AND m.role IN ('clinic_owner', 'doctor')
       ORDER BY CASE WHEN m.role = 'clinic_owner' THEN 0 ELSE 1 END LIMIT 1`,
      [clinicId]
    );

    if (!ownerMembership) {
      // Fallback: любой активный сотрудник клиники (не клиент портала)
      const anyStaff = await db.get(
        `SELECT id as membership_id FROM memberships WHERE clinic_id = ? AND is_banned = 0 AND role != 'client' LIMIT 1`,
        [clinicId]
      );
      if (!anyStaff) {
        return res.status(404).json({ error: "В клинике нет активных сотрудников для входа" });
      }
      ownerMembership = anyStaff;
    }

    const targetUser = await getMembershipById(ownerMembership.membership_id);
    if (!targetUser) return res.status(404).json({ error: "Пользователь не найден" });

    await db.run(
      `UPDATE sessions SET
         impersonator_account_id = account_id,
         impersonator_membership_id = membership_id,
         account_id = ?, membership_id = ?
       WHERE id = ?`,
      [targetUser.account_id, targetUser.membership_id, req.session.session_id]
    );

    res.json({
      impersonated: true,
      user: toPublicUser(targetUser),
    });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/stop-impersonation", requireSession, async (req, res) => {
  if (
    !req.session.impersonator_account_id ||
    !req.session.impersonator_membership_id
  ) {
    return res.status(400).json({ error: "Режим имперсонации не активен" });
  }

  const originalAdmin = await getMembershipById(
    req.session.impersonator_membership_id,
  );
  if (!originalAdmin || originalAdmin.role !== "super_admin") {
    return res
      .status(403)
      .json({ error: "Не удалось восстановить сессию администратора" });
  }

  await db.run(
    `UPDATE sessions SET account_id = impersonator_account_id,
       membership_id = impersonator_membership_id,
       impersonator_account_id = NULL,
       impersonator_membership_id = NULL
     WHERE id = ?`,
    [req.session.session_id],
  );
  res.json({ user: toPublicUser(originalAdmin) });
});

app.get("/api/client-portal/overview", requireSession, async (req, res, next) => {
  try {
    if (req.currentUser.role !== "client") {
      return res.status(403).json({ error: "Доступно только клиентам клиники" });
    }
    const clinicId = req.currentUser.clinic_id;
    const subdomain = req.currentUser.subdomain;
    const account = await db.get("SELECT email, phone, name FROM accounts WHERE id = ?", [
      req.currentUser.account_id,
    ]);
    const email = String(account?.email || "").trim().toLowerCase();
    const phoneNorm = normalizePhone(account?.phone || "");

    let clientRow = null;
    if (email) {
      clientRow = await db.get(
        "SELECT id, full_name AS fullName, phone, email FROM clients WHERE clinic_id = ? AND lower(email) = ? AND status = 'active' LIMIT 1",
        [clinicId, email],
      );
    }
    if (!clientRow && phoneNorm) {
      clientRow = await db.get(
        "SELECT id, full_name AS fullName, phone, email FROM clients WHERE clinic_id = ? AND phone_normalized = ? AND status = 'active' LIMIT 1",
        [clinicId, phoneNorm],
      );
    }

    const clinic = await db.get(
      "SELECT id, name, city, address, subdomain FROM clinics WHERE id = ?",
      [clinicId],
    );
    if (!clientRow) {
      return res.json({
        clinic,
        client: null,
        pets: [],
        appointments: [],
        vaccinations: [],
        invoices: [],
      });
    }

    const [pets, appointments, vaccinations, invoices] = await Promise.all([
      db.all(
        `SELECT id, alias, type, breed, sex, birthday, weight, color, chip_number AS chipNumber
         FROM pets WHERE clinic_id = ? AND client_id = ? AND status = 'active' ORDER BY alias`,
        [clinicId, clientRow.id],
      ),
      db.all(
        `SELECT a.id, a.appointment_at AS appointmentAt, a.status, a.reason, a.doctor_name AS doctorName,
                COALESCE(p.alias, a.pet_name) AS petName, COALESCE(b.name, '') AS branchName
         FROM clinic_appointments a
         LEFT JOIN pets p ON p.id = a.pet_id
         LEFT JOIN clinic_branches b ON b.id = a.clinic_id
         WHERE a.subdomain = ? AND a.canonical_client_id = ?
         ORDER BY datetime(a.appointment_at) DESC LIMIT 30`,
        [subdomain, clientRow.id],
      ),
      db.all(
        `SELECT vr.id, p.alias AS petName, COALESCE(vc.name, 'Вакцинация') AS vaccineName,
                vr.administered_at AS administeredAt, vr.next_due_at AS nextDueAt, 'completed' AS status
         FROM vaccination_records vr
         JOIN pets p ON p.id = vr.pet_id
         LEFT JOIN vaccine_catalog vc ON vc.id = vr.vaccine_id
         WHERE vr.clinic_id = ? AND p.client_id = ? AND COALESCE(vr.status, 'active') != 'cancelled'
         ORDER BY datetime(vr.administered_at) DESC LIMIT 30`,
        [clinicId, clientRow.id],
      ),
      db.all(
        `SELECT i.id, i.invoice_date AS invoiceDate, i.amount, i.paid_amount AS paidAmount, i.status,
                COALESCE(p.alias, '') AS petName
         FROM clinic_invoices i
         LEFT JOIN pets p ON p.id = i.pet_id
         WHERE i.subdomain = ? AND i.canonical_client_id = ?
         ORDER BY datetime(i.invoice_date) DESC LIMIT 30`,
        [subdomain, clientRow.id],
      ),
    ]);

    res.json({ clinic, client: clientRow, pets, appointments, vaccinations, invoices });
  } catch (err) {
    next(err);
  }
});

registerMangoRoutes({ app, getDb: () => db, requirePermission, clinicDayRange });

app.use((req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/api/") || req.path.startsWith("/.well-known/")) {
    return next();
  }
  const indexHtml = path.join(DIST_DIR, "index.html");
  res.sendFile(indexHtml, (err) => {
    if (err) next();
  });
});

app.use(apiErrorHandler);

// Инициализация БД и запуск сервера
initDb()
  .then(() => {
    // Инициализация Redis кэша и шины событий
    try {
      initializeRedis();
    } catch (err) {
      console.warn("Не удалось инициализировать Redis:", err.message);
    }

    // Инициализация конфигурации алертов и интеграции WEEEK из БД
    try {
      initializeAlertConfig(db);
      initializeWeeekConfig(db);
      initializeIncidentTable(db);
    } catch (err) {
      console.warn("Не удалось инициализировать алерты, WEEEK и инциденты:", err.message);
    }

    // Запуск фонового планировщика воркеров платформы
    try {
      startWorkerScheduler(db);
    } catch (err) {
      console.warn("Не удалось запустить планировщик воркеров:", err.message);
    }

    app.listen(PORT, HOST, () => {
      console.log(`Сервер запущен на http://${HOST}:${PORT}`);
    });
  })
  .catch((err) => {
    console.error("Ошибка инициализации БД:", err);
  });
