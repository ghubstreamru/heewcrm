import { spawn } from "node:child_process";
import http from "node:http";
import { copyFile, mkdtemp, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { validateExtensionManifest } from "../src-server/extensions/extension-validator.js";
import { runSandboxedServerFunction } from "../src-server/extensions/server-functions-runtime.js";
import {
  getClinicExtensionWidgets,
  getClinicExtensionActions,
  renderWidgetHtml,
} from "../src-server/extensions/extension-ui-service.js";
import {
  signExtensionManifest,
  canonicalizeManifest,
  computeManifestDigest,
  generateSigningKeyPair,
  verifyExtensionSignature,
  HEEW_ROOT_PRIVATE_KEY_PEM,
} from "../src-server/extensions/extension-signer.js";
import { analyzeExtensionManifest } from "../src-server/extensions/extension-review-service.js";
import {
  initPackage,
  validatePackage,
  signPackage,
  verifyPackage,
  buildPackageBundle,
  createTestHarness,
} from "../src-server/extensions/sdk/extension-sdk.js";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-r1-extension-"));
const databasePath = path.join(temp, "database.sqlite");
process.env.COOKIE_SECRET = "r1_extension_test_secret_for_cookies_key";

console.log("======================================================================");
console.log("R1.6 / 10.1 AUDIT: REFERENCE EXTENSION USE CASE & MANIFEST VALIDATION");
console.log("======================================================================\n");
console.log(`[INFO] Setting up isolated SQLite sandbox: ${temp}`);

// 1. Copy fixture database
await copyFile(process.env.R1_EXTENSION_DATABASE || path.join(root, "database.sqlite"), databasePath);

// 2. Pre-startup database verification
const db = await open({ filename: databasePath, driver: sqlite3.Database });

const ownerAccount = await db.get(
  "SELECT a.id AS account_id, a.email, m.id AS membership_id, m.clinic_id, m.role FROM accounts a JOIN memberships m ON m.account_id = a.id WHERE lower(a.email) IN ('owner@ibolit.ru', 'demo@heew.ru') OR m.role IN ('owner', 'clinic_owner') ORDER BY m.id ASC LIMIT 1"
);

if (!ownerAccount) {
  await db.close();
  throw new Error("[CRITICAL] Baseline fixture missing owner account (owner@ibolit.ru or demo@heew.ru)");
}

console.log(`[INFO] Fixture verified: Clinic ${ownerAccount.clinic_id}, Owner Account ID ${ownerAccount.account_id}`);
await db.close();

let passedTests = 0;
let failedTests = 0;

function assert(condition, testName, details = "") {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    passedTests++;
  } else {
    console.error(`[FAIL] ${testName} ${details ? "- " + details : ""}`);
    failedTests++;
  }
}

// -------------------------------------------------------------
// SUITE 1: Manifest Validator & Permission Boundary Checks
// -------------------------------------------------------------
console.log("--- SUITE 1: Manifest Validator & Permission Boundary Checks ---");

const referenceManifest = {
  id: "ru.vetunion.lab-integration",
  version: "1.0.0",
  name: "Интеграция с лабораторией ВетЮнион",
  description: "Электронные направления и загрузка результатов анализов в медкарту.",
  permissions: ["medical_records.view", "medical_records.write", "pets.view"],
  declarations: {
    customObjects: [
      {
        code: "lab_referral",
        name: "Направление в лабораторию",
        fields: [{ code: "barcode", label: "Штрихкод", type: "string" }],
      },
    ],
  },
};

const validResult = validateExtensionManifest(referenceManifest);
assert(validResult.valid === true, "Reference VetUnion manifest passes validation");
assert(validResult.errors.length === 0, "No errors reported for valid manifest");

// Negative 1: Bad ID format
const badIdResult = validateExtensionManifest({ ...referenceManifest, id: "bad_id_no_dots" });
assert(badIdResult.valid === false, "Manifest with non-DNS id rejected");
assert(badIdResult.errors.some((e) => e.includes("обратного DNS")), "Explains reverse DNS requirement");

// Negative 2: Privilege escalation prevention (attempting to request staff.manage or super_admin)
const escalateResult = validateExtensionManifest({
  ...referenceManifest,
  permissions: ["medical_records.view", "staff.manage", "super_admin"],
});
assert(escalateResult.valid === false, "Privilege escalation request rejected");
assert(escalateResult.errors.some((e) => e.includes("защищенное административное право 'staff.manage'")), "Explains forbidden staff.manage privilege");

// Negative 3: Arbitrary non-existent permission
const fakePermResult = validateExtensionManifest({
  ...referenceManifest,
  permissions: ["medical_records.view", "arbitrary_fake_permission"],
});
assert(fakePermResult.valid === false, "Non-existent permission rejected");
assert(fakePermResult.errors.some((e) => e.includes("не существует в каталоге")), "Explains permission does not exist in catalog");

// -------------------------------------------------------------
// Live Server E2E Tests
// -------------------------------------------------------------
const port = 5597;
const origin = `http://127.0.0.1:${port}`;

const serverProcess = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: {
    ...process.env,
    PROJECT_ROOT: root,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "test",
    COOKIE_SECRET: "r1_extension_test_secret_for_cookies_key",
    HEEW_SEED_REFERENCE_EXTENSIONS: "1",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

let serverStderr = "";
let serverStdout = "";
serverProcess.stderr.on("data", (chunk) => {
  serverStderr += chunk.toString();
});
serverProcess.stdout.on("data", (chunk) => {
  serverStdout += chunk.toString();
});

// Wait for server to be responsive
let ready = false;
for (let i = 0; i < 60; i++) {
  try {
    const res = await fetch(`${origin}/api/platform/plans`);
    if (res.ok) {
      ready = true;
      break;
    }
  } catch {
    // waiting
  }
  await new Promise((r) => setTimeout(r, 200));
}

if (!ready) {
  serverProcess.kill("SIGKILL");
  throw new Error(`[CRITICAL] Server failed to start on port ${port}. Error log:\n${serverStderr}\n${serverStdout}`);
}

console.log(`\n[INFO] Test server ready on ${origin}\n`);

try {
  // Login as owner to get session cookie
  const loginRes = await fetch(`${origin}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier: ownerAccount.email || "demo@heew.ru", password: "owner123" }),
  });
  const cookieHeader = (loginRes.headers.get("set-cookie") || "").split(";")[0];
  assert(loginRes.status === 200, "Owner successfully authenticated");

  // -------------------------------------------------------------
  // SUITE 2: Extension Catalog
  // -------------------------------------------------------------
  console.log("\n--- SUITE 2: Extension Catalog ---");
  const catRes = await fetch(`${origin}/api/extensions/available`, {
    headers: { Cookie: cookieHeader },
  });
  const catData = await catRes.json();

  assert(catRes.status === 200, "GET /api/extensions/available returns HTTP 200");
  assert(Array.isArray(catData.extensions), "Extensions list is an array");
  assert(catData.extensions.length >= 1, "Catalog contains at least 1 extension");

  const vetUnion = catData.extensions.find((e) => e.id === "ru.vetunion.lab-integration");
  assert(Boolean(vetUnion), "Reference extension ru.vetunion.lab-integration is present in catalog");
  assert(vetUnion?.isInstalled === false, "Extension is initially not installed in clinic");

  // -------------------------------------------------------------
  // SUITE 3: Tenant-Scoped Extension Installation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 3: Tenant-Scoped Extension Installation ---");
  const installRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/install`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      settings: {
        api_key: "secret_vetunion_api_token_xyz999",
        clinic_lab_id: "LAB-CONTRACT-12345",
        auto_download_pdf: true,
      },
    }),
  });
  const installData = await installRes.json();
  assert(installRes.status === 201, "POST /api/extensions/:id/install returns HTTP 201 Created");
  assert(installData.success === true, "Installation reports success: true");
  assert(installData.status === "active", "Installation status is active");

  // Verify in installed list
  const installedRes = await fetch(`${origin}/api/extensions/installed`, {
    headers: { Cookie: cookieHeader },
  });
  const installedData = await installedRes.json();
  assert(installedRes.status === 200, "GET /api/extensions/installed returns HTTP 200");
  assert(installedData.installed?.length === 1, "Clinic 1 has exactly 1 installed extension");

  // -------------------------------------------------------------
  // SUITE 4: AES-256-GCM Secret Encryption & Masking
  // -------------------------------------------------------------
  console.log("\n--- SUITE 4: AES-256-GCM Secret Encryption & Masking ---");
  const testDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const dbRow = await testDb.get(
    "SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = 'ru.vetunion.lab-integration'",
    [ownerAccount.clinic_id]
  );
  await testDb.close();

  assert(Boolean(dbRow), "Database row present in clinic_extensions");
  assert(dbRow.settings_encrypted.startsWith("v1."), "Settings encrypted with v1 prefix");
  assert(!dbRow.settings_encrypted.includes("secret_vetunion_api_token_xyz999"), "Raw secret API token is NOT stored in plaintext");

  // Verify API masks the secret in response
  const returnedItem = installedData.installed[0];
  assert(
    returnedItem.settings?.api_key && returnedItem.settings.api_key.startsWith("•"),
    `Secret API key is masked with asterisks in API output (${returnedItem.settings?.api_key})`
  );
  assert(
    returnedItem.settings?.clinic_lab_id === "LAB-CONTRACT-12345",
    "Non-secret setting clinic_lab_id is preserved"
  );

  // -------------------------------------------------------------
  // SUITE 5: Tenant Isolation Gate
  // -------------------------------------------------------------
  console.log("\n--- SUITE 5: Tenant Isolation Gate ---");
  // Inspect Clinic 2 in database
  const isoDb = await open({ filename: databasePath, driver: sqlite3.Database });
  let clinic2 = await isoDb.get("SELECT id FROM clinics WHERE id != ? LIMIT 1", [ownerAccount.clinic_id]);
  if (!clinic2) {
    const res = await isoDb.run(
      "INSERT INTO clinics (name, subdomain) VALUES ('Вторая клиника', 'clinic2-test')"
    );
    clinic2 = { id: res.lastID };
  }
  const clinic2Ext = await isoDb.get(
    "SELECT * FROM clinic_extensions WHERE clinic_id = ?",
    [clinic2.id]
  );
  await isoDb.close();

  assert(!clinic2Ext, "Clinic 2 has zero installed extensions (100% tenant isolation)");

  // -------------------------------------------------------------
  // SUITE 6: Settings Update with Masked Secret Preservation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 6: Settings Update with Masked Secret Preservation ---");
  const updateRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/settings`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      settings: {
        api_key: returnedItem.settings.api_key, // sending back masked value
        clinic_lab_id: "LAB-CONTRACT-UPDATED-777",
      },
    }),
  });
  const updateData = await updateRes.json();
  assert(updateRes.status === 200, "PUT /api/extensions/:id/settings returns HTTP 200");
  assert(updateData.success === true, "Update reports success: true");

  // Verify decrypted secret in DB was NOT corrupted by asterisks
  const { decryptExtensionSettings } = await import("../src-server/extensions/extension-service.js");
  const verifyDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const updatedRow = await verifyDb.get(
    "SELECT settings_encrypted FROM clinic_extensions WHERE clinic_id = ? AND extension_id = 'ru.vetunion.lab-integration'",
    [ownerAccount.clinic_id]
  );
  await verifyDb.close();

  const decrypted = decryptExtensionSettings(updatedRow.settings_encrypted);
  assert(
    decrypted.api_key === "secret_vetunion_api_token_xyz999",
    "Original secret preserved intact when updating with masked value"
  );
  assert(
    decrypted.clinic_lab_id === "LAB-CONTRACT-UPDATED-777",
    "Non-secret parameter updated successfully"
  );

  // -------------------------------------------------------------
  // SUITE 7: Declarations Verification (Objects, Fields, Relations, Views, Layouts, Workflows)
  // -------------------------------------------------------------
  console.log("\n--- SUITE 7: Declarations Verification (DB Entities) ---");
  const declDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const customObj = await declDb.get(
    "SELECT * FROM object_definitions WHERE clinic_id = ? AND code = 'lab_referral'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(customObj), "Custom object 'lab_referral' created in object_definitions");
  assert(customObj?.status === "active", "Custom object status is active");
  assert(customObj?.definition_type === "custom", "Custom object definition_type is 'custom'");

  const fields = await declDb.all(
    "SELECT code FROM field_definitions WHERE clinic_id = ? AND object_definition_id = ?",
    [ownerAccount.clinic_id, customObj.id]
  );
  const fieldCodes = new Set(fields.map((f) => f.code));
  assert(fieldCodes.has("barcode"), "Declared field 'barcode' created in field_definitions");
  assert(fieldCodes.has("test_profile"), "Declared field 'test_profile' created in field_definitions");
  assert(fieldCodes.has("referral_status"), "Declared field 'referral_status' created in field_definitions");
  assert(fieldCodes.has("result_summary"), "Declared field 'result_summary' created in field_definitions");
  assert(fieldCodes.has("result_file_id"), "Declared field 'result_file_id' created in field_definitions");

  const relations = await declDb.all(
    "SELECT code, target_object_definition_id FROM relation_definitions WHERE clinic_id = ? AND source_object_definition_id = ?",
    [ownerAccount.clinic_id, customObj.id]
  );
  assert(relations.some((r) => r.code.includes("pet")), "Declared relation to 'pet' created in relation_definitions");
  assert(relations.some((r) => r.code.includes("appointment")), "Declared relation to 'appointment' created in relation_definitions");

  const view = await declDb.get(
    "SELECT * FROM view_definitions WHERE clinic_id = ? AND object_definition_id = ? AND name = 'Все направления'",
    [ownerAccount.clinic_id, customObj.id]
  );
  assert(Boolean(view), "Declared view 'Все направления' created in view_definitions");
  assert(view?.status === "active", "Declared view status is active");

  const layout = await declDb.get(
    "SELECT * FROM layout_definitions WHERE clinic_id = ? AND object_definition_id = ? AND name = 'Карточка направления'",
    [ownerAccount.clinic_id, customObj.id]
  );
  assert(Boolean(layout), "Declared layout 'Карточка направления' created in layout_definitions");
  assert(layout?.status === "published", "Declared layout status is published");

  const workflow = await declDb.get(
    "SELECT * FROM workflow_definitions WHERE clinic_id = ? AND code = 'on_lab_result_completed'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(workflow), "Declared workflow 'on_lab_result_completed' created in workflow_definitions");
  assert(workflow?.status === "published", "Declared workflow status is published");

  const trackedResources = await declDb.all(
    "SELECT * FROM clinic_extension_resources WHERE clinic_id = ? AND extension_id = 'ru.vetunion.lab-integration' AND status = 'active'",
    [ownerAccount.clinic_id]
  );
  assert(trackedResources.length >= 4, `clinic_extension_resources tracks ${trackedResources.length} active resources`);
  await declDb.close();

  // -------------------------------------------------------------
  // SUITE 8: Extension Resources API
  // -------------------------------------------------------------
  console.log("\n--- SUITE 8: Extension Resources API ---");
  const resListRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/resources`, {
    headers: { Cookie: cookieHeader },
  });
  const resListData = await resListRes.json();
  assert(resListRes.status === 200, "GET /api/extensions/:id/resources returns HTTP 200");
  assert(Array.isArray(resListData.resources), "resources is an array");
  assert(
    resListData.resources.some((r) => r.resourceType === "object" && r.resourceCode === "lab_referral"),
    "Resources list includes custom object 'lab_referral'"
  );
  assert(
    resListData.resources.some((r) => r.resourceType === "workflow" && r.resourceCode === "on_lab_result_completed"),
    "Resources list includes workflow 'on_lab_result_completed'"
  );

  // -------------------------------------------------------------
  // SUITE 9: Clinical Record Lifecycle with Extension Relations
  // -------------------------------------------------------------
  console.log("\n--- SUITE 9: Clinical Record Lifecycle with Extension Relations ---");
  const createRecordRes = await fetch(`${origin}/api/custom-objects/lab_referral/records`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      values: {
        barcode: "SAMPLE-LAB-998877",
        test_profile: "Биохимия расширенная (24 показателя)",
        referral_status: "registered",
        result_summary: "Проба поступила в пункт приёма",
      },
      relations: {
        pet: "1",
        appointment: "1",
      },
    }),
  });
  const createRecordData = await createRecordRes.json();
  assert(createRecordRes.status === 201, "POST /api/custom-objects/lab_referral/records returns HTTP 201 Created");
  const createdRecordId = createRecordData?.record?.id;
  assert(Boolean(createdRecordId), `Record created with UUID: ${createdRecordId}`);

  // Read back the created record
  const getRecordRes = await fetch(`${origin}/api/custom-objects/lab_referral/records/${createdRecordId}`, {
    headers: { Cookie: cookieHeader },
  });
  const getRecordData = await getRecordRes.json();
  assert(getRecordRes.status === 200, "GET /api/custom-objects/lab_referral/records/:id returns HTTP 200");
  assert(getRecordData?.record?.values?.barcode === "SAMPLE-LAB-998877", "Record barcode preserved");
  assert(getRecordData?.record?.relations?.pet === "1", "Relation to pet '1' resolved");
  assert(getRecordData?.record?.relations?.appointment === "1", "Relation to appointment '1' resolved");

  // -------------------------------------------------------------
  // SUITE 10: Uninstallation & Zero-Data-Loss Guarantee
  // -------------------------------------------------------------
  console.log("\n--- SUITE 10: Uninstallation & Zero-Data-Loss Guarantee ---");
  const uninstallRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/uninstall`, {
    method: "POST",
    headers: { Cookie: cookieHeader },
  });
  const uninstallData = await uninstallRes.json();

  assert(uninstallRes.status === 200, "POST /api/extensions/:id/uninstall returns HTTP 200");
  assert(uninstallData.uninstalled === true, "Uninstallation reports uninstalled: true");

  // Verify resources deactivated in DB
  const uninstDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const checkRemoved = await uninstDb.get(
    "SELECT * FROM clinic_extensions WHERE clinic_id = ? AND extension_id = 'ru.vetunion.lab-integration'",
    [ownerAccount.clinic_id]
  );
  assert(!checkRemoved, "Extension record cleanly removed from clinic_extensions");

  const deactObj = await uninstDb.get(
    "SELECT status FROM object_definitions WHERE clinic_id = ? AND code = 'lab_referral'",
    [ownerAccount.clinic_id]
  );
  assert(deactObj?.status === "deactivated", "Custom object transitioned to 'deactivated'");

  const deactWf = await uninstDb.get(
    "SELECT status FROM workflow_definitions WHERE clinic_id = ? AND code = 'on_lab_result_completed'",
    [ownerAccount.clinic_id]
  );
  assert(deactWf?.status === "deactivated", "Workflow transitioned to 'deactivated'");

  const deactResCount = await uninstDb.get(
    "SELECT COUNT(*) as count FROM clinic_extension_resources WHERE clinic_id = ? AND extension_id = 'ru.vetunion.lab-integration' AND status = 'deactivated'",
    [ownerAccount.clinic_id]
  );
  assert(deactResCount?.count >= 4, "All tracked resources marked 'deactivated' in clinic_extension_resources");

  // ZERO-DATA-LOSS: Clinical records MUST NOT be deleted
  const preservedRecord = await uninstDb.get(
    "SELECT id, status FROM custom_object_records WHERE id = ?",
    [createdRecordId]
  );
  assert(Boolean(preservedRecord), "Zero-Data-Loss: clinical record is preserved in custom_object_records");

  const auditRecord = await uninstDb.get(
    "SELECT * FROM audit_log WHERE clinic_id = ? AND action = 'extension_uninstall'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(auditRecord), "Uninstallation logged in audit_log");
  await uninstDb.close();

  // -------------------------------------------------------------
  // SUITE 11: Re-installation & Seamless Restoration
  // -------------------------------------------------------------
  console.log("\n--- SUITE 11: Re-installation & Seamless Restoration ---");
  const reinstallRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/install`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      settings: {
        api_key: "reinstalled_token_abc123",
        clinic_lab_id: "LAB-CONTRACT-12345",
      },
    }),
  });
  const reinstallData = await reinstallRes.json();
  assert(reinstallRes.status === 201, "POST /api/extensions/:id/install (reinstall) returns HTTP 201");
  assert(reinstallData.status === "active", "Reinstallation status is active");

  const restoreDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const restoredObj = await restoreDb.get(
    "SELECT status FROM object_definitions WHERE clinic_id = ? AND code = 'lab_referral'",
    [ownerAccount.clinic_id]
  );
  assert(restoredObj?.status === "active", "Custom object seamlessly restored to 'active'");

  const restoredWf = await restoreDb.get(
    "SELECT status FROM workflow_definitions WHERE clinic_id = ? AND code = 'on_lab_result_completed'",
    [ownerAccount.clinic_id]
  );
  assert(restoredWf?.status === "published", "Workflow seamlessly restored to 'published'");
  await restoreDb.close();

  // Verify previously created clinical record is accessible again
  const verifyPreservedRes = await fetch(`${origin}/api/custom-objects/lab_referral/records/${createdRecordId}`, {
    headers: { Cookie: cookieHeader },
  });
  const verifyPreservedData = await verifyPreservedRes.json();
  assert(verifyPreservedRes.status === 200, "Historical clinical record is immediately readable after reinstallation");
  assert(verifyPreservedData?.record?.values?.barcode === "SAMPLE-LAB-998877", "Preserved record barcode intact");

  // -------------------------------------------------------------
  // SUITE 12: Inter-Tenant Declarations Isolation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 12: Inter-Tenant Declarations Isolation ---");
  const isoDeclDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const clinic2Obj = await isoDeclDb.get(
    "SELECT * FROM object_definitions WHERE clinic_id = ? AND code = 'lab_referral'",
    [clinic2.id]
  );
  assert(!clinic2Obj, "Clinic 2 has 0 custom objects for 'lab_referral' (100% metadata isolation)");

  const clinic2Wf = await isoDeclDb.get(
    "SELECT * FROM workflow_definitions WHERE clinic_id = ? AND code = 'on_lab_result_completed'",
    [clinic2.id]
  );
  assert(!clinic2Wf, "Clinic 2 has 0 workflows for 'on_lab_result_completed' (100% workflow isolation)");

  const clinic2Res = await isoDeclDb.get(
    "SELECT COUNT(*) as count FROM clinic_extension_resources WHERE clinic_id = ?",
    [clinic2.id]
  );
  assert(clinic2Res?.count === 0, "Clinic 2 has 0 extension resources");
  await isoDeclDb.close();

  // -------------------------------------------------------------
  // SUITE 13: Server Functions Manifest Validation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 13: Server Functions Manifest Validation ---");
  const validFnManifest = {
    ...referenceManifest,
    declarations: {
      serverFunctions: [
        {
          name: "testFunction",
          code: "module.exports = async () => ({ ok: true });",
          timeoutMs: 2000,
          triggers: [{ type: "http", method: "POST", path: "/test" }],
        },
      ],
    },
  };
  const valFnRes = validateExtensionManifest(validFnManifest);
  assert(valFnRes.valid === true, "Valid serverFunctions declaration accepted");

  const invalidFnName = validateExtensionManifest({
    ...referenceManifest,
    declarations: {
      serverFunctions: [{ name: "bad name with spaces!", code: "..." }],
    },
  });
  assert(invalidFnName.valid === false, "Invalid function name rejected");
  assert(invalidFnName.errors.some((e) => e.includes("Некорректное имя серверной функции")), "Explains invalid function name");

  const excessiveTimeout = validateExtensionManifest({
    ...referenceManifest,
    declarations: {
      serverFunctions: [{ name: "longFn", code: "...", timeoutMs: 20000 }],
    },
  });
  assert(excessiveTimeout.valid === false, "Timeout > 10000ms rejected");
  assert(excessiveTimeout.errors.some((e) => e.includes("Таймаут функции")), "Explains timeout limit");

  const invalidTriggerType = validateExtensionManifest({
    ...referenceManifest,
    declarations: {
      serverFunctions: [{ name: "fn", code: "...", triggers: [{ type: "unsupported_trigger" }] }],
    },
  });
  assert(invalidTriggerType.valid === false, "Unsupported trigger type rejected");

  // -------------------------------------------------------------
  // SUITE 14: Isolated Sandbox Security & Timeout Enforcement
  // -------------------------------------------------------------
  console.log("\n--- SUITE 14: Isolated Sandbox Security & Timeout Enforcement ---");
  const escapeAttemptCode = `
    module.exports = async function() {
      return {
        hasProcess: typeof process !== 'undefined',
        hasRequire: typeof require !== 'undefined',
        hasGlobal: typeof global !== 'undefined',
        hasBuffer: typeof Buffer !== 'undefined'
      };
    };
  `;
  const escapeExec = await runSandboxedServerFunction({
    code: escapeAttemptCode,
    context: { clinicId: 1 },
    timeoutMs: 1000,
  });
  assert(escapeExec.status === "success", "Sandbox executes security inspection");
  assert(escapeExec.result?.hasProcess === false, "process is undefined inside sandbox (no host process access)");
  assert(escapeExec.result?.hasRequire === false, "require is undefined inside sandbox (no arbitrary module loading)");
  assert(escapeExec.result?.hasGlobal === false, "global is undefined inside sandbox (no host global leak)");
  assert(escapeExec.result?.hasBuffer === false, "Buffer is undefined inside sandbox");

  const infiniteLoopCode = `
    module.exports = async function() {
      while (true) {
        // infinite loop
      }
    };
  `;
  const loopExec = await runSandboxedServerFunction({
    code: infiniteLoopCode,
    context: { clinicId: 1 },
    timeoutMs: 250,
  });
  assert(loopExec.status === "timed_out", "Infinite loop is forcefully terminated with status 'timed_out'");
  assert(loopExec.error?.includes("Превышено максимальное время выполнения"), "Explains timeout termination");
  assert(loopExec.durationMs >= 200, "Execution timed out after configured duration");

  // -------------------------------------------------------------
  // SUITE 15: HTTP Trigger Invocation & DB Run Tracking
  // -------------------------------------------------------------
  console.log("\n--- SUITE 15: HTTP Trigger Invocation & DB Run Tracking ---");
  const invokeRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/functions/receiveLabResults/invoke`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      barcode: "SAMPLE-LAB-998877",
      result_summary: "Клинический анализ крови: Лейкоциты 8.5 (норма), Эритроциты 6.2 (норма).",
    }),
  });
  const invokeData = await invokeRes.json();
  assert(invokeRes.status === 200, "POST /api/extensions/:id/functions/:functionName/invoke returns HTTP 200");
  assert(invokeData.status === "success", "Server function executed with status: success");
  assert(invokeData.result?.success === true, "Function returned success: true");
  assert(invokeData.result?.status === "completed", "Function returned status: completed");

  const fnDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const updatedReferral = await fnDb.get(
    `SELECT fd.code, v.value_text
     FROM custom_object_record_values v
     JOIN field_definitions fd ON fd.id = v.field_definition_id
     WHERE v.record_id = ? AND fd.code = 'referral_status'`,
    [createdRecordId]
  );
  assert(updatedReferral?.value_text === "completed", "Clinical referral_status updated to 'completed' by server function");

  const runRow = await fnDb.get(
    "SELECT * FROM clinic_extension_function_runs WHERE clinic_id = ? AND function_name = 'receiveLabResults'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(runRow), "Function execution recorded in clinic_extension_function_runs");
  assert(runRow.status === "success", "Logged run status is success");
  assert(runRow.trigger_type === "http", "Logged trigger_type is http");
  await fnDb.close();

  // -------------------------------------------------------------
  // SUITE 16: Isolated KV Storage SDK
  // -------------------------------------------------------------
  console.log("\n--- SUITE 16: Isolated KV Storage SDK ---");
  const storageDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const storageRow = await storageDb.get(
    "SELECT * FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = 'ru.vetunion.lab-integration' AND key = 'last_result_SAMPLE-LAB-998877'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(storageRow), "KV storage contains key written by server function");
  const parsedStorageVal = JSON.parse(storageRow.value_json);
  assert(parsedStorageVal.status === "completed", "Storage value preserves object data");
  assert(parsedStorageVal.referralId === createdRecordId, "Storage value references referral ID");

  const clinic2Storage = await storageDb.get(
    "SELECT COUNT(*) as count FROM clinic_extension_storage WHERE clinic_id = ?",
    [clinic2.id]
  );
  assert(clinic2Storage?.count === 0, "Clinic 2 has 0 storage entries (100% KV storage isolation)");
  await storageDb.close();

  // -------------------------------------------------------------
  // SUITE 17: Public Inbound Webhook Trigger
  // -------------------------------------------------------------
  console.log("\n--- SUITE 17: Public Inbound Webhook Trigger ---");
  const webhookRes = await fetch(`${origin}/api/extensions/webhooks/ru.vetunion.lab-integration/receiveLabResults?clinicId=${ownerAccount.clinic_id}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      barcode: "SAMPLE-LAB-998877",
      result_summary: "Обновленные результаты биохимии от центральной лаборатории ВетЮнион",
    }),
  });
  const webhookData = await webhookRes.json();
  assert(webhookRes.status === 200, "POST /api/extensions/webhooks/:id/:functionName returns HTTP 200 without session cookie");
  assert(webhookData.status === "success", "Webhook execution succeeded");

  const missingClinicRes = await fetch(`${origin}/api/extensions/webhooks/ru.vetunion.lab-integration/receiveLabResults`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ barcode: "SAMPLE" }),
  });
  assert(missingClinicRes.status === 400, "Webhook without clinicId returns HTTP 400");

  // -------------------------------------------------------------
  // SUITE 18: Schedule Trigger Execution
  // -------------------------------------------------------------
  console.log("\n--- SUITE 18: Schedule Trigger Execution ---");
  const schedRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/functions/syncPendingReferrals/trigger-schedule`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
  });
  const schedData = await schedRes.json();
  assert(schedRes.status === 200, "POST /api/extensions/:id/functions/:functionName/trigger-schedule returns HTTP 200");
  assert(schedData.status === "success", "Scheduled function executed successfully");
  assert(schedData.result?.success === true, "Function returned stats");

  const schedDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const schedStorage = await schedDb.get(
    "SELECT * FROM clinic_extension_storage WHERE clinic_id = ? AND key = 'last_schedule_sync'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(schedStorage), "Schedule function updated 'last_schedule_sync' in storage");
  await schedDb.close();

  // -------------------------------------------------------------
  // SUITE 19: Record Trigger Dispatch on CRM Record Lifecycle
  // -------------------------------------------------------------
  console.log("\n--- SUITE 19: Record Trigger Dispatch on CRM Record Lifecycle ---");
  const newRecRes = await fetch(`${origin}/api/custom-objects/lab_referral/records`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      values: {
        barcode: "EVENT-DISPATCH-112233",
        test_profile: "Общий анализ мочи",
        referral_status: "registered",
      },
      relations: {
        pet: "1",
      },
    }),
  });
  const newRecData = await newRecRes.json();
  assert(newRecRes.status === 201, "POST /api/custom-objects/lab_referral/records returns HTTP 201");
  const newRecId = newRecData?.record?.id;

  // Wait 150ms for record event dispatch
  await new Promise((resolve) => setTimeout(resolve, 150));

  const recTriggerDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const recTriggerRun = await recTriggerDb.get(
    "SELECT * FROM clinic_extension_function_runs WHERE clinic_id = ? AND function_name = 'onReferralCreated' ORDER BY created_at DESC LIMIT 1",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(recTriggerRun), "Record trigger automatically dispatched onReferralCreated function");
  assert(recTriggerRun.trigger_type === "record", "Trigger type is record");
  assert(recTriggerRun.status === "success", "Record trigger run status is success");

  const regStorage = await recTriggerDb.get(
    "SELECT * FROM clinic_extension_storage WHERE clinic_id = ? AND key = ?",
    [ownerAccount.clinic_id, `registered_${newRecId}`]
  );
  assert(Boolean(regStorage), "Record trigger stored registration entry in KV storage");
  await recTriggerDb.close();

  // -------------------------------------------------------------
  // SUITE 20: Function Runs Inspection API & Logs
  // -------------------------------------------------------------
  console.log("\n--- SUITE 20: Function Runs Inspection API & Logs ---");
  const runsRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/functions/runs`, {
    headers: { Cookie: cookieHeader },
  });
  const runsData = await runsRes.json();
  assert(runsRes.status === 200, "GET /api/extensions/:id/functions/runs returns HTTP 200");
  assert(Array.isArray(runsData.runs), "runs is an array");
  assert(runsData.runs.length >= 3, "List contains all executed runs (HTTP, schedule, record)");

  const firstRun = runsData.runs[0];
  const singleRunRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/functions/runs/${firstRun.id}`, {
    headers: { Cookie: cookieHeader },
  });
  const singleRunData = await singleRunRes.json();
  assert(singleRunRes.status === 200, "GET /api/extensions/:id/functions/runs/:runId returns HTTP 200");
  assert(singleRunData.run?.id === firstRun.id, "Single run ID matches requested");
  assert(Array.isArray(singleRunData.run?.logs), "Run details include captured logs array");
  assert(singleRunData.run?.logs.length > 0, "Logs contains captured console entries");

  // -------------------------------------------------------------
  // SUITE 21: Server Functions Lifecycle & Uninstallation Gate
  // -------------------------------------------------------------
  console.log("\n--- SUITE 21: Server Functions Lifecycle & Uninstallation Gate ---");
  const uninst2Res = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/uninstall`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
  });
  assert(uninst2Res.status === 200, "POST /api/extensions/:id/uninstall returns HTTP 200");

  const blockedInvokeRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/functions/receiveLabResults/invoke`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ barcode: "SAMPLE" }),
  });
  assert(blockedInvokeRes.status === 404, "Invoking function on uninstalled extension returns HTTP 404");

  const uninstDb2 = await open({ filename: databasePath, driver: sqlite3.Database });
  const deactivatedFns = await uninstDb2.all(
    "SELECT status FROM clinic_extension_resources WHERE clinic_id = ? AND resource_type = 'server_function'",
    [ownerAccount.clinic_id]
  );
  assert(deactivatedFns.length >= 3, "Tracks server functions");
  assert(deactivatedFns.every((f) => f.status === "deactivated"), "All server functions transitioned to 'deactivated'");

  await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/install`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      settings: {
        api_key: "final_reinstall_token",
        clinic_lab_id: "LAB-FINAL",
      },
    }),
  });

  const reinstalledFnRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/functions/receiveLabResults/invoke`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ barcode: "SAMPLE-LAB-998877" }),
  });
  assert(reinstalledFnRes.status === 200, "Invoking server function succeeds immediately after reinstallation");
  await uninstDb2.close();

  // -------------------------------------------------------------
  // SUITE 22: UI Widgets & Command Actions Manifest Validation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 22: UI Widgets & Command Actions Manifest Validation ---");
  const validWidgetsManifest = {
    ...referenceManifest,
    declarations: {
      uiWidgets: [
        {
          id: "custom_panel",
          title: "Панель анализов",
          target: "record_tab",
          targetObject: "appointment",
          entry: "widgets/lab-panel.html",
          minHeight: 300,
          permissionsRequired: ["medical_records.view"],
        },
      ],
      commandActions: [
        {
          id: "custom_action",
          title: "Отправить пробу",
          target: "record",
          targetObject: "appointment",
          actionType: "server_function",
          handler: { functionName: "receiveLabResults" },
          permissionsRequired: ["medical_records.write"],
        },
      ],
    },
  };
  const valWidgetRes = validateExtensionManifest(validWidgetsManifest);
  assert(valWidgetRes.valid === true, "Valid uiWidgets and commandActions declarations pass validation");

  // Negative: invalid target for widget
  const invalidWidgetTarget = validateExtensionManifest({
    ...referenceManifest,
    declarations: {
      uiWidgets: [{ id: "w1", title: "W", target: "unsupported_placement", entry: "w.html" }],
    },
  });
  assert(invalidWidgetTarget.valid === false, "Widget with invalid target rejected");
  assert(invalidWidgetTarget.errors.some((e) => e.includes("Недопустимое место размещения")), "Explains invalid widget target");

  // Negative: missing entry or html
  const noEntryWidget = validateExtensionManifest({
    ...referenceManifest,
    declarations: {
      uiWidgets: [{ id: "w1", title: "W", target: "record_tab" }],
    },
  });
  assert(noEntryWidget.valid === false, "Widget without entry or html rejected");

  // Negative: invalid command action target
  const badActionTarget = validateExtensionManifest({
    ...referenceManifest,
    declarations: {
      commandActions: [{ id: "a1", title: "A", target: "unknown_target", actionType: "link", handler: { route: "/" } }],
    },
  });
  assert(badActionTarget.valid === false, "Command action with invalid target rejected");

  // Negative: record action without targetObject
  const missingTargetObject = validateExtensionManifest({
    ...referenceManifest,
    declarations: {
      commandActions: [{ id: "a1", title: "A", target: "record", actionType: "link", handler: { route: "/" } }],
    },
  });
  assert(missingTargetObject.valid === false, "Record command action without targetObject rejected");

  // Negative: privilege escalation in widget permissionsRequired
  const escalateWidgetPerm = validateExtensionManifest({
    ...referenceManifest,
    declarations: {
      uiWidgets: [{ id: "w1", title: "W", target: "modal", entry: "w.html", permissionsRequired: ["staff.manage"] }],
    },
  });
  assert(escalateWidgetPerm.valid === false, "Widget with forbidden permission rejected");

  // -------------------------------------------------------------
  // SUITE 23: Declarations Registration of Widgets & Command Actions in DB
  // -------------------------------------------------------------
  console.log("\n--- SUITE 23: Declarations Registration of Widgets & Command Actions in DB ---");
  const uiDeclDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const registeredWidget = await uiDeclDb.get(
    "SELECT * FROM clinic_extension_resources WHERE clinic_id = ? AND extension_id = 'ru.vetunion.lab-integration' AND resource_type = 'widget' AND resource_code = 'appointment_lab_panel'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(registeredWidget), "UI widget appointment_lab_panel registered in clinic_extension_resources");
  assert(registeredWidget.status === "active", "Registered widget is in status active");

  const registeredActions = await uiDeclDb.all(
    "SELECT * FROM clinic_extension_resources WHERE clinic_id = ? AND extension_id = 'ru.vetunion.lab-integration' AND resource_type = 'command_action' ORDER BY resource_code",
    [ownerAccount.clinic_id]
  );
  assert(registeredActions.length === 2, "Tracks 2 command actions for reference lab");
  assert(registeredActions.some((a) => a.resource_code === "send_sample_to_lab" && a.status === "active"), "Tracks active send_sample_to_lab action");
  assert(registeredActions.some((a) => a.resource_code === "open_lab_quick_order" && a.status === "active"), "Tracks active open_lab_quick_order action");
  await uiDeclDb.close();

  // -------------------------------------------------------------
  // SUITE 24: Widgets & Actions Discovery API
  // -------------------------------------------------------------
  console.log("\n--- SUITE 24: Widgets & Actions Discovery API ---");
  const widgetsApiRes = await fetch(`${origin}/api/extensions/widgets?target=record_tab&targetObject=appointment`, {
    headers: { Cookie: cookieHeader },
  });
  const widgetsApiData = await widgetsApiRes.json();
  assert(widgetsApiRes.status === 200, "GET /api/extensions/widgets returns HTTP 200");
  assert(Array.isArray(widgetsApiData.widgets), "widgets is an array");
  assert(widgetsApiData.widgets.some((w) => w.id === "appointment_lab_panel"), "appointment_lab_panel widget returned");
  assert(widgetsApiData.widgets[0]?.frameUrl?.includes("/api/extensions/ru.vetunion.lab-integration/widgets/appointment_lab_panel/frame"), "Contains correct frameUrl");

  const actionsApiRes = await fetch(`${origin}/api/extensions/actions?target=record&targetObject=appointment`, {
    headers: { Cookie: cookieHeader },
  });
  const actionsApiData = await actionsApiRes.json();
  assert(actionsApiRes.status === 200, "GET /api/extensions/actions returns HTTP 200");
  assert(Array.isArray(actionsApiData.actions), "actions is an array");
  assert(actionsApiData.actions.some((a) => a.id === "send_sample_to_lab"), "Returns send_sample_to_lab action");
  assert(actionsApiData.actions.some((a) => a.id === "open_lab_quick_order"), "Returns open_lab_quick_order action");

  // Inter-tenant check: Clinic 2 has no installed extension
  const uiDeclDb2 = await open({ filename: databasePath, driver: sqlite3.Database });
  const clinic2Widgets = await getClinicExtensionWidgets(uiDeclDb2, { clinicId: clinic2.id });
  assert(clinic2Widgets.length === 0, "Clinic 2 gets 0 widgets (inter-tenant isolation)");
  const clinic2Actions = await getClinicExtensionActions(uiDeclDb2, { clinicId: clinic2.id });
  assert(clinic2Actions.length === 0, "Clinic 2 gets 0 actions (inter-tenant isolation)");
  await uiDeclDb2.close();

  // -------------------------------------------------------------
  // SUITE 25: Sandboxed Widget Frame Delivery & CSP Security
  // -------------------------------------------------------------
  console.log("\n--- SUITE 25: Sandboxed Widget Frame Delivery & CSP Security ---");
  const frameRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/widgets/appointment_lab_panel/frame?recordId=1&objectCode=appointment`, {
    headers: { Cookie: cookieHeader },
  });
  assert(frameRes.status === 200, "GET /widgets/:widgetId/frame returns HTTP 200");
  const frameContentType = frameRes.headers.get("content-type");
  assert(frameContentType?.includes("text/html"), "Frame served as text/html");

  const cspHeader = frameRes.headers.get("content-security-policy");
  assert(Boolean(cspHeader) && cspHeader.includes("default-src 'self'"), "Strict CSP header present on widget frame");
  assert(frameRes.headers.get("x-frame-options") === "SAMEORIGIN", "X-Frame-Options set to SAMEORIGIN");
  assert(frameRes.headers.get("x-content-type-options") === "nosniff", "X-Content-Type-Options nosniff set");

  const frameHtml = await frameRes.text();
  assert(frameHtml.includes("window.HeewExtensionBridge"), "Injected sandboxed HeewExtensionBridge SDK into frame");
  assert(frameHtml.includes("--primary:"), "Injected Heew CRM theme CSS custom properties");
  assert(frameHtml.includes("ВетЮнион"), "Renders widget template content");

  // Inter-tenant check: Clinic 2 requesting widget frame
  let clinic2FrameError = null;
  try {
    const isoFrameDb = await open({ filename: databasePath, driver: sqlite3.Database });
    await renderWidgetHtml(isoFrameDb, {
      clinicId: clinic2.id,
      extensionId: "ru.vetunion.lab-integration",
      widgetId: "appointment_lab_panel",
    });
    await isoFrameDb.close();
  } catch (err) {
    clinic2FrameError = err;
  }
  assert(clinic2FrameError?.status === 404, "Clinic 2 renderWidgetHtml throws 404 (inter-tenant isolation)");

  // Anonymous check
  const anonFrameRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/widgets/appointment_lab_panel/frame`);
  assert(anonFrameRes.status === 401, "Anonymous request for widget frame returns HTTP 401");

  // -------------------------------------------------------------
  // SUITE 26: Command Action Execution API
  // -------------------------------------------------------------
  console.log("\n--- SUITE 26: Command Action Execution API ---");
  // Execute server_function action
  const execFnRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/actions/send_sample_to_lab/execute`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      targetRecordId: "rec_123",
      context: { barcode: "SAMPLE-CMD-ACTION-1" },
    }),
  });
  const execFnData = await execFnRes.json();
  assert(execFnRes.status === 200, "POST /actions/send_sample_to_lab/execute returns HTTP 200");
  assert(execFnData.status === "success", "Action execution status is success");
  assert(execFnData.actionType === "server_function", "Action type is server_function");
  assert(Boolean(execFnData.runId), "Server function runId returned in execution result");

  // Execute open_widget action
  const execModalRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/actions/open_lab_quick_order/execute`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ targetRecordId: "rec_123" }),
  });
  const execModalData = await execModalRes.json();
  assert(execModalRes.status === 200, "POST /actions/open_lab_quick_order/execute returns HTTP 200");
  assert(execModalData.actionType === "open_widget", "Action type is open_widget");
  assert(execModalData.openWidget?.widgetId === "appointment_lab_panel", "Returns target widgetId appointment_lab_panel");

  // Nonexistent action returns 404
  const badActionRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/actions/nonexistent_action/execute`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({}),
  });
  assert(badActionRes.status === 404, "Executing nonexistent action returns HTTP 404");

  // -------------------------------------------------------------
  // SUITE 27: UI Widgets & Actions Lifecycle Deactivation & Reactivation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 27: UI Widgets & Actions Lifecycle Deactivation & Reactivation ---");
  // Uninstall extension
  const uninst3Res = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/uninstall`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
  });
  assert(uninst3Res.status === 200, "POST /uninstall returns HTTP 200");

  // Verify discovery returns empty
  const uninstWidgetsRes = await fetch(`${origin}/api/extensions/widgets?target=record_tab`, {
    headers: { Cookie: cookieHeader },
  });
  const uninstWidgetsData = await uninstWidgetsRes.json();
  assert(uninstWidgetsData.widgets?.length === 0, "No widgets returned after uninstallation");

  const uninstActionsRes = await fetch(`${origin}/api/extensions/actions?target=record`, {
    headers: { Cookie: cookieHeader },
  });
  const uninstActionsData = await uninstActionsRes.json();
  assert(uninstActionsData.actions?.length === 0, "No actions returned after uninstallation");

  // Verify frame access rejected
  const blockedFrameRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/widgets/appointment_lab_panel/frame`, {
    headers: { Cookie: cookieHeader },
  });
  assert(blockedFrameRes.status === 404, "Frame endpoint returns HTTP 404 after uninstallation");

  // Verify action execution rejected
  const blockedActionRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/actions/send_sample_to_lab/execute`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ targetRecordId: 1 }),
  });
  assert(blockedActionRes.status === 404, "Action execution returns HTTP 404 after uninstallation");

  // Reinstall
  await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/install`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      settings: {
        api_key: "reactivated_token",
        clinic_lab_id: "LAB-REACTIVATED",
      },
    }),
  });

  const reactivatedWidgetsRes = await fetch(`${origin}/api/extensions/widgets?target=record_tab`, {
    headers: { Cookie: cookieHeader },
  });
  const reactivatedWidgetsData = await reactivatedWidgetsRes.json();
  assert(reactivatedWidgetsData.widgets?.length > 0, "Widgets restored to active status after reinstall");

  const reactivatedFrameRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/widgets/appointment_lab_panel/frame`, {
    headers: { Cookie: cookieHeader },
  });
  assert(reactivatedFrameRes.status === 200, "Widget frame accessible again after reinstall");

  // -------------------------------------------------------------
  // SUITE 28: Secrets & OAuth Manifest Validation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 28: Secrets & OAuth Manifest Validation ---");
  const validSecManifest = {
    id: "ru.test.secrets-pkg",
    version: "1.0.0",
    name: "Secrets Test Pkg",
    description: "Testing secrets and oauth manifest validation",
    declarations: {
      secrets: [
        {
          key: "API_SECRET_KEY",
          name: "API Secret Key",
          description: "Primary secret",
          required: true,
        },
      ],
      oauthConnections: [
        {
          id: "partner_oauth",
          name: "Partner OAuth Service",
          authType: "oauth2",
          authorizationUrl: "https://auth.example.com/oauth/authorize",
          tokenUrl: "https://auth.example.com/oauth/token",
          scopes: ["read", "write"],
          clientId: "client_123",
          pkce: true,
        },
      ],
    },
  };
  const validSecRes = validateExtensionManifest(validSecManifest);
  assert(validSecRes.valid === true, "Valid secrets and oauth declarations pass manifest validation");

  const invalidKeyManifest = {
    ...validSecManifest,
    declarations: {
      ...validSecManifest.declarations,
      secrets: [{ key: "invalid-key-lowercase", name: "Bad Key" }],
    },
  };
  const invalidKeyRes = validateExtensionManifest(invalidKeyManifest);
  assert(invalidKeyRes.valid === false, "Invalid secret key format rejected");
  assert(invalidKeyRes.errors.some((e) => e.includes("Некорректный ключ секрета")), "Explains invalid secret key");

  const invalidOAuthUrlManifest = {
    ...validSecManifest,
    declarations: {
      ...validSecManifest.declarations,
      oauthConnections: [{ id: "bad_conn", name: "Bad", authType: "oauth2", authorizationUrl: "not-a-url", tokenUrl: "not-a-url" }],
    },
  };
  const invalidOAuthRes = validateExtensionManifest(invalidOAuthUrlManifest);
  assert(invalidOAuthRes.valid === false, "Invalid OAuth URL rejected");
  assert(invalidOAuthRes.errors.some((e) => e.includes("Некорректный URL")), "Explains invalid OAuth URL");

  // -------------------------------------------------------------
  // SUITE 29: Declarations Registration of Secrets & OAuth in DB
  // -------------------------------------------------------------
  console.log("\n--- SUITE 29: Declarations Registration of Secrets & OAuth in DB ---");
  const secResDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const registeredSecretResource = await secResDb.get(
    "SELECT * FROM clinic_extension_resources WHERE clinic_id = ? AND extension_id = ? AND resource_type = 'secret'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(Boolean(registeredSecretResource), "Declared secret VETUNION_API_KEY registered in clinic_extension_resources");
  assert(registeredSecretResource?.resource_code === "VETUNION_API_KEY", "Tracked secret code matches");

  const registeredOAuthResource = await secResDb.get(
    "SELECT * FROM clinic_extension_resources WHERE clinic_id = ? AND extension_id = ? AND resource_type = 'oauth_connection'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(Boolean(registeredOAuthResource), "Declared OAuth connection vetunion_oauth registered in clinic_extension_resources");
  assert(registeredOAuthResource?.resource_code === "vetunion_oauth", "Tracked oauth connection code matches");
  await secResDb.close();

  // -------------------------------------------------------------
  // SUITE 30: Secure Secrets Vault Storage & AES-256-GCM Encryption
  // -------------------------------------------------------------
  console.log("\n--- SUITE 30: Secure Secrets Vault Storage & AES-256-GCM Encryption ---");
  const secretPlaintext = "vetunion_super_secret_token_12345";
  const putSecRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/secrets/VETUNION_API_KEY`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      value: secretPlaintext,
      name: "API-ключ лаборатории ВетЮнион",
    }),
  });
  const putSecData = await putSecRes.json();
  assert(putSecRes.status === 200, "PUT /api/extensions/:id/secrets/:key returns HTTP 200");
  assert(putSecData.isSet === true, "Secret saved with isSet = true");
  assert(putSecData.maskedValue?.endsWith("2345"), "Masked fingerprint preserved");

  // Verify in SQLite that plaintext is NOT present and value is encrypted with AES-256-GCM
  const vaultDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const rawSecretRow = await vaultDb.get(
    "SELECT * FROM clinic_extension_secrets WHERE clinic_id = ? AND extension_id = ? AND secret_key = 'VETUNION_API_KEY'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(Boolean(rawSecretRow), "Secret row exists in clinic_extension_secrets");
  assert(rawSecretRow.encrypted_value.length > 20, "encrypted_value is populated");
  assert(rawSecretRow.iv.length > 5, "iv is populated");
  assert(rawSecretRow.auth_tag.length > 5, "auth_tag is populated");
  assert(!rawSecretRow.encrypted_value.includes(secretPlaintext), "Plaintext is NOT stored in encrypted_value column");

  // Verify GET secrets endpoint returns masked data, never plaintext
  const getSecsRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/secrets`, {
    headers: { Cookie: cookieHeader },
  });
  const getSecsData = await getSecsRes.json();
  assert(getSecsRes.status === 200, "GET /api/extensions/:id/secrets returns HTTP 200");
  assert(Array.isArray(getSecsData.secrets), "secrets is an array");
  const fetchedSec = getSecsData.secrets.find((s) => s.key === "VETUNION_API_KEY");
  assert(fetchedSec?.isSet === true, "VETUNION_API_KEY isSet is true");
  assert(fetchedSec?.maskedValue === putSecData.maskedValue, "Returned masked value matches");
  assert(JSON.stringify(getSecsData).indexOf(secretPlaintext) === -1, "Zero leakage: plaintext secret absent from JSON response");

  // Inter-tenant isolation check: Clinic 2 does not have Clinic 1 secret
  const clinic2Secret = await vaultDb.get(
    "SELECT * FROM clinic_extension_secrets WHERE clinic_id = ? AND extension_id = ? AND secret_key = 'VETUNION_API_KEY'",
    [clinic2.id, "ru.vetunion.lab-integration"]
  );
  assert(!clinic2Secret, "Clinic 2 has 0 secrets for VETUNION_API_KEY (100% inter-tenant secrets vault isolation)");
  await vaultDb.close();

  // -------------------------------------------------------------
  // SUITE 31: OAuth 2.0 PKCE Authorization & State Nonce Protection
  // -------------------------------------------------------------
  console.log("\n--- SUITE 31: OAuth 2.0 PKCE Authorization & State Nonce Protection ---");
  const mockRedirectUri = `${origin}/api/extensions/oauth/callback`;
  const authInitRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/oauth/vetunion_oauth/authorize`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ redirectUri: mockRedirectUri }),
  });
  const authInitData = await authInitRes.json();
  assert(authInitRes.status === 200, "POST /oauth/:connectionId/authorize returns HTTP 200");
  assert(Boolean(authInitData.authorizationUrl), "Returns authorizationUrl");
  assert(Boolean(authInitData.stateToken), "Returns stateToken");

  const parsedAuthUrl = new URL(authInitData.authorizationUrl);
  assert(parsedAuthUrl.searchParams.get("response_type") === "code", "response_type is code");
  assert(parsedAuthUrl.searchParams.get("client_id") === "heew_crm_partner_client", "client_id present");
  assert(parsedAuthUrl.searchParams.get("state") === authInitData.stateToken, "state parameter matches stateToken");
  assert(Boolean(parsedAuthUrl.searchParams.get("code_challenge")), "code_challenge present in authorizationUrl");
  assert(parsedAuthUrl.searchParams.get("code_challenge_method") === "S256", "code_challenge_method is S256 (RFC 7636 PKCE)");

  const oauthDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const storedState = await oauthDb.get(
    "SELECT * FROM clinic_extension_oauth_states WHERE state_token = ?",
    [authInitData.stateToken]
  );
  assert(Boolean(storedState), "State nonce recorded in clinic_extension_oauth_states");
  assert(Boolean(storedState?.code_verifier), "PKCE code_verifier saved in state table");
  await oauthDb.close();

  // Invalid or unknown state token callback rejected
  const badStateRes = await fetch(`${origin}/api/extensions/oauth/callback?state=invalid_nonce_abc&code=test_code_123`);
  assert(badStateRes.status === 400, "OAuth callback with unknown state returns HTTP 400");

  // -------------------------------------------------------------
  // SUITE 32: OAuth 2.0 Callback, Token Exchange & Encrypted Storage
  // -------------------------------------------------------------
  console.log("\n--- SUITE 32: OAuth 2.0 Callback, Token Exchange & Encrypted Storage ---");
  // Start lightweight local mock OAuth provider
  let mockServerRequests = [];
  const mockOAuthServer = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => { body += chunk; });
    req.on("end", () => {
      mockServerRequests.push({ url: req.url, method: req.method, body });
      const params = new URLSearchParams(body);
      const grantType = params.get("grant_type");
      if (grantType === "authorization_code") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          access_token: "mock_oauth_access_token_super_secret_9988",
          refresh_token: "mock_oauth_refresh_token_xyz123",
          expires_in: 3600,
          token_type: "Bearer",
          scope: "referrals.read referrals.write results.read",
          account_email: "lab_partner@vetunion.ru",
        }));
      } else if (grantType === "refresh_token") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          access_token: "mock_oauth_refreshed_access_token_7766",
          refresh_token: "mock_oauth_refresh_token_xyz123",
          expires_in: 3600,
          token_type: "Bearer",
        }));
      } else {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "unsupported_grant" }));
      }
    });
  });

  const mockPort = 5599;
  await new Promise((resolve) => mockOAuthServer.listen(mockPort, "127.0.0.1", resolve));

  try {
    // Update reference extension tokenUrl in database to point to mock OAuth server
    const patchDb = await open({ filename: databasePath, driver: sqlite3.Database });
    const extRow = await patchDb.get("SELECT manifest_json FROM platform_extensions WHERE id = 'ru.vetunion.lab-integration'");
    const parsedManifest = JSON.parse(extRow.manifest_json);
    const conn = parsedManifest.declarations.oauthConnections.find((c) => c.id === "vetunion_oauth");
    conn.tokenUrl = `http://127.0.0.1:${mockPort}/oauth/token`;
    const signedPatched = signExtensionManifest(parsedManifest);
    await patchDb.run(
      "UPDATE platform_extensions SET manifest_json = ? WHERE id = 'ru.vetunion.lab-integration'",
      [JSON.stringify(signedPatched)]
    );
    await patchDb.close();

    // Re-initiate authorization to generate fresh state
    const authInit2Res = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/oauth/vetunion_oauth/authorize`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: cookieHeader,
      },
      body: JSON.stringify({ redirectUri: mockRedirectUri }),
    });
    const authInit2Data = await authInit2Res.json();

    // Process OAuth callback via GET
    const cbRes = await fetch(`${origin}/api/extensions/oauth/callback?state=${authInit2Data.stateToken}&code=auth_code_good_12345`);
    assert(cbRes.status === 200, "GET /api/extensions/oauth/callback returns HTTP 200 HTML bridge page");
    const cbHtml = await cbRes.text();
    assert(cbHtml.includes("heew:oauth:success"), "Callback HTML contains postMessage completion signal");

    // Verify token stored in clinic_extension_oauth_connections
    const connDb = await open({ filename: databasePath, driver: sqlite3.Database });
    const storedConn = await connDb.get(
      "SELECT * FROM clinic_extension_oauth_connections WHERE clinic_id = ? AND extension_id = ? AND connection_id = 'vetunion_oauth'",
      [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
    );
    assert(Boolean(storedConn), "OAuth connection stored in clinic_extension_oauth_connections");
    assert(storedConn?.status === "connected", "Connection status is 'connected'");
    assert(storedConn?.account_identifier === "lab_partner@vetunion.ru", "Account identifier recorded");
    assert(storedConn?.encrypted_access_token.length > 20, "encrypted_access_token populated");
    assert(storedConn?.encrypted_refresh_token.length > 20, "encrypted_refresh_token populated");
    assert(!storedConn?.encrypted_access_token.includes("mock_oauth_access_token"), "Plaintext access token NOT in DB");

    // Verify connections list endpoint
    const listConnsRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/oauth/connections`, {
      headers: { Cookie: cookieHeader },
    });
    const listConnsData = await listConnsRes.json();
    assert(listConnsRes.status === 200, "GET /api/extensions/:id/oauth/connections returns HTTP 200");
    assert(Array.isArray(listConnsData.connections), "connections is an array");
    const connItem = listConnsData.connections.find((c) => c.id === "vetunion_oauth");
    assert(connItem?.status === "connected", "Listed connection status is connected");
    assert(connItem?.accountIdentifier === "lab_partner@vetunion.ru", "Listed account identifier matches");

    // -------------------------------------------------------------
    // SUITE 33: Automatic Transparent Token Refresh
    // -------------------------------------------------------------
    console.log("\n--- SUITE 33: Automatic Transparent Token Refresh ---");
    // Force token to be expired (expires_at 10 minutes ago)
    await connDb.run(
      "UPDATE clinic_extension_oauth_connections SET expires_at = datetime('now', '-10 minutes') WHERE id = ?",
      [storedConn.id]
    );

    // Call manual refresh endpoint
    const refreshRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/oauth/vetunion_oauth/refresh`, {
      method: "POST",
      headers: { Cookie: cookieHeader },
    });
    const refreshData = await refreshRes.json();
    assert(refreshRes.status === 200, "POST /oauth/:connectionId/refresh returns HTTP 200");
    assert(refreshData.status === "connected", "Refreshed connection status is connected");
    assert(Boolean(refreshData.expiresAt), "Refreshed connection has new expiresAt");
    assert(new Date(refreshData.expiresAt) > new Date(), "New expiresAt is in the future");
    await connDb.close();

  } finally {
    mockOAuthServer.close();
  }

  // -------------------------------------------------------------
  // SUITE 34: Server Function SDK Integration (secrets & connections)
  // -------------------------------------------------------------
  console.log("\n--- SUITE 34: Server Function SDK Integration (secrets & connections) ---");
  const funcExecRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/functions/syncPendingReferrals/trigger-schedule`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
  });
  const funcExecData = await funcExecRes.json();
  assert(funcExecRes.status === 200, "POST /functions/syncPendingReferrals/trigger-schedule returns HTTP 200");
  assert(funcExecData.status === "success", "Server function executed with status: success");
  assert(funcExecData.result?.stats?.hasAuth === true, "Server function accessed secrets & connections SDK (hasAuth = true)");

  // Inspect run logs
  const runsRes34 = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/functions/runs/${funcExecData.runId}`, {
    headers: { Cookie: cookieHeader },
  });
  const runDetails34 = await runsRes34.json();
  assert(runsRes34.status === 200, "GET function run details returns HTTP 200");
  const logMessages = (runDetails34.run?.logs || []).map((l) => l.message).join(" ");
  assert(logMessages.includes("auth: configured"), "Server function logs confirm auth: configured via secrets SDK");

  // -------------------------------------------------------------
  // SUITE 35: Disconnect, Revocation & Lifecycle
  // -------------------------------------------------------------
  console.log("\n--- SUITE 35: Disconnect, Revocation & Lifecycle ---");
  const discRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/oauth/vetunion_oauth/disconnect`, {
    method: "POST",
    headers: { Cookie: cookieHeader },
  });
  const discData = await discRes.json();
  assert(discRes.status === 200, "POST /oauth/:connectionId/disconnect returns HTTP 200");
  assert(discData.status === "not_connected", "Status transitioned to not_connected");

  const delSecRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/secrets/VETUNION_API_KEY`, {
    method: "DELETE",
    headers: { Cookie: cookieHeader },
  });
  const delSecData = await delSecRes.json();
  assert(delSecRes.status === 200, "DELETE /secrets/:key returns HTTP 200");
  assert(delSecData.deleted === true, "Secret deleted successfully");

  // Check audit log entries
  const auditDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const secretAudit = await auditDb.all(
    "SELECT * FROM audit_log WHERE clinic_id = ? AND action LIKE 'extension_%'",
    [ownerAccount.clinic_id]
  );
  assert(secretAudit.length >= 3, "Audit log tracks extension secret and oauth lifecycle actions");
  await auditDb.close();

  // -------------------------------------------------------------
  // SUITE 36: Lifecycle Hooks & Migrations Manifest Validation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 36: Lifecycle Hooks & Migrations Manifest Validation ---");
  const validManifestWithHooks = {
    id: "ru.vetunion.lab-integration",
    version: "1.0.0",
    name: "Лаборатория ВетЮнион",
    description: "Интеграция с лабораторией",
    permissions: ["medical_records.view"],
    declarations: {
      serverFunctions: [
        { name: "onInstall", entry: "functions/on-install.js" },
        { name: "onUpgrade", entry: "functions/on-upgrade.js" },
        { name: "onRollback", entry: "functions/on-rollback.js" },
        { name: "onUninstall", entry: "functions/on-uninstall.js" },
        { name: "migrateToV110", entry: "functions/migrate-v110.js" },
        { name: "rollbackV110", entry: "functions/rollback-v110.js" },
      ],
      lifecycleHooks: {
        onInstall: "onInstall",
        onUpgrade: "onUpgrade",
        onRollback: "onRollback",
        onUninstall: "onUninstall",
      },
      migrations: [
        {
          version: "1.1.0",
          description: "Миграция к v1.1.0",
          function: "migrateToV110",
          downFunction: "rollbackV110",
        },
      ],
    },
  };
  const valResult = validateExtensionManifest(validManifestWithHooks);
  assert(valResult.valid === true, "Valid lifecycle hooks and migrations pass validation");
  assert(valResult.normalizedManifest.lifecycleHooks.onInstall === "onInstall", "Normalized manifest preserves lifecycle hooks");
  assert(valResult.normalizedManifest.migrations.length === 1, "Normalized manifest preserves migrations array");

  // Invalid hook type
  const badHookManifest = JSON.parse(JSON.stringify(validManifestWithHooks));
  badHookManifest.declarations.lifecycleHooks.onDelete = "onInstall";
  const badHookRes = validateExtensionManifest(badHookManifest);
  assert(badHookRes.valid === false, "Invalid hook name is rejected");
  assert(badHookRes.errors.some((e) => e.includes("Недопустимый тип хука")), "Explains invalid hook name");

  // Hook referencing non-existent server function
  const missingHookFuncManifest = JSON.parse(JSON.stringify(validManifestWithHooks));
  missingHookFuncManifest.declarations.lifecycleHooks.onInstall = "nonExistentFunc";
  const missingHookRes = validateExtensionManifest(missingHookFuncManifest);
  assert(missingHookRes.valid === false, "Hook referencing non-existent function is rejected");
  assert(missingHookRes.errors.some((e) => e.includes("ссылается на необъявленную функцию")), "Explains non-existent hook function");

  // Migration with invalid SemVer version
  const badMigSemverManifest = JSON.parse(JSON.stringify(validManifestWithHooks));
  badMigSemverManifest.declarations.migrations[0].version = "1.x.beta";
  const badMigSemverRes = validateExtensionManifest(badMigSemverManifest);
  assert(badMigSemverRes.valid === false, "Migration with invalid SemVer is rejected");

  // Migration referencing non-existent function
  const badMigFuncManifest = JSON.parse(JSON.stringify(validManifestWithHooks));
  badMigFuncManifest.declarations.migrations[0].function = "nonExistentMigrationFunc";
  const badMigFuncRes = validateExtensionManifest(badMigFuncManifest);
  assert(badMigFuncRes.valid === false, "Migration referencing non-existent function is rejected");

  // -------------------------------------------------------------
  // SUITE 37: Extension Installation with onInstall Lifecycle Hook
  // -------------------------------------------------------------
  console.log("\n--- SUITE 37: Extension Installation with onInstall Lifecycle Hook ---");
  // Clean install
  await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/uninstall`, {
    method: "POST",
    headers: { Cookie: cookieHeader },
  });

  const installWithHookRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/install`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      settings: {
        api_key: "vet_live_secret_key_999",
        clinic_lab_id: "LAB-CLINIC-01",
      },
    }),
  });
  const installWithHookData = await installWithHookRes.json();
  assert(installWithHookRes.status === 201, "POST /install returns HTTP 201");
  assert(installWithHookData.status === "active", "Extension status is active");
  assert(installWithHookData.hookResult?.installed === true, "onInstall hook executed and returned success");

  // Verify KV storage has install_state
  const lcDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const installStateRow = await lcDb.get(
    "SELECT value_json FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = ? AND key = 'install_state'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(Boolean(installStateRow), "install_state key created in KV storage by onInstall hook");
  const installState = JSON.parse(installStateRow?.value_json || "{}");
  assert(installState.status === "initialized", "Install state status is initialized");
  await lcDb.close();

  // -------------------------------------------------------------
  // SUITE 38: Publishing Version 1.1.0 to Platform Catalog
  // -------------------------------------------------------------
  console.log("\n--- SUITE 38: Publishing Version 1.1.0 to Platform Catalog ---");
  // Load base reference manifest
  const baseManifestPath = path.resolve(root, "extensions/reference-lab/heew-extension.json");
  const rawManifestContent = await readFile(baseManifestPath, "utf8");
  const manifestV110 = JSON.parse(rawManifestContent);
  manifestV110.version = "1.1.0";
  manifestV110.description = "Обновленная интеграция ВетЮнион с поддержкой приоритетов";
  // Add priority field to lab_referral
  const refObj = manifestV110.declarations.customObjects.find((o) => o.code === "lab_referral");
  if (refObj && !refObj.fields.some((f) => f.code === "priority")) {
    refObj.fields.push({
      code: "priority",
      name: "Приоритет",
      type: "select",
      options: ["standard", "urgent", "cito"],
    });
  }

  // Sign v1.1.0 manifest with platform root key and publish
  const signedV110 = signExtensionManifest(manifestV110);
  const pubDb = await open({ filename: databasePath, driver: sqlite3.Database });
  await pubDb.run(
    `INSERT INTO platform_extension_versions (extension_id, version, manifest_json, review_status, created_at)
     VALUES (?, ?, ?, 'approved', CURRENT_TIMESTAMP)
     ON CONFLICT(extension_id, version) DO UPDATE SET manifest_json = excluded.manifest_json, review_status = 'approved'`,
    [signedV110.id, signedV110.version, JSON.stringify(signedV110)]
  );
  await pubDb.run(
    `UPDATE platform_extensions SET version = ?, description = ?, manifest_json = ?, review_status = 'approved', updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    [signedV110.version, signedV110.description, JSON.stringify(signedV110), signedV110.id]
  );
  await pubDb.close();

  // Inspect /migrations endpoint
  const migListRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/migrations`, {
    headers: { Cookie: cookieHeader },
  });
  const migListData = await migListRes.json();
  assert(migListRes.status === 200, "GET /api/extensions/:id/migrations returns HTTP 200");
  assert(migListData.currentVersion === "1.0.0", "Current installed version is 1.0.0");
  assert(migListData.latestVersion === "1.1.0", "Latest catalog version is 1.1.0");
  assert(migListData.pending.length >= 1, "Shows at least 1 pending migration for v1.1.0");
  assert(migListData.pending[0].version === "1.1.0", "Pending migration version matches 1.1.0");

  // -------------------------------------------------------------
  // SUITE 39: Extension Upgrade with Data Migration Execution & onUpgrade Hook
  // -------------------------------------------------------------
  console.log("\n--- SUITE 39: Extension Upgrade with Data Migration Execution & onUpgrade Hook ---");
  // Create sample referral without priority
  const createRefRes = await fetch(`${origin}/api/custom-objects/lab_referral/records`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({
      values: {
        barcode: "MIGRATE-001",
        test_profile: "Общий анализ крови",
        referral_status: "registered",
      },
      relations: {
        pet: "1",
      },
    }),
  });
  const createRefData = await createRefRes.json();
  assert(createRefRes.status === 201, "POST /custom-objects/lab_referral/records returns HTTP 201");
  const testRefId = createRefData.record?.id || createRefData.id;

  // Trigger upgrade to v1.1.0
  const upgradeRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/upgrade`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ targetVersion: "1.1.0" }),
  });
  const upgradeData = await upgradeRes.json();
  assert(upgradeRes.status === 200, "POST /api/extensions/:id/upgrade returns HTTP 200");
  assert(upgradeData.success === true, "Upgrade succeeded");
  assert(upgradeData.toVersion === "1.1.0", "Target version is 1.1.0");
  assert(upgradeData.fromVersion === "1.0.0", "Previous version was 1.0.0");
  assert(upgradeData.migrationsApplied >= 1, "At least 1 migration was executed");
  assert(upgradeData.hookResult?.upgraded === true, "onUpgrade hook executed and returned success");

  // Verify DB state
  const upDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const upExtRow = await upDb.get(
    "SELECT version, previous_version, status FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(upExtRow.version === "1.1.0", "Extension row version updated to 1.1.0");
  assert(upExtRow.previous_version === "1.0.0", "previous_version recorded as 1.0.0");
  assert(upExtRow.status === "active", "Extension status returned to active");

  // Verify clinic_extension_migrations
  const migRow = await upDb.get(
    "SELECT version, status, duration_ms FROM clinic_extension_migrations WHERE clinic_id = ? AND extension_id = ? AND version = '1.1.0'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(Boolean(migRow), "Migration row recorded in clinic_extension_migrations");
  assert(migRow.status === "applied", "Migration status is applied");
  assert(migRow.duration_ms >= 0, "Migration duration recorded");

  // Verify referral was backfilled with priority = standard by migrateToV110
  const updatedRefRes = await fetch(`${origin}/api/custom-objects/lab_referral/records/${testRefId}`, {
    headers: { Cookie: cookieHeader },
  });
  const updatedRefData = await updatedRefRes.json();
  assert(updatedRefData.record?.values?.priority === "standard", "migrateToV110 successfully backfilled priority: standard");

  // Verify onUpgrade hook wrote upgrade_history into KV storage
  const upHistRow = await upDb.get(
    "SELECT value_json FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = ? AND key = 'upgrade_history'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(Boolean(upHistRow), "upgrade_history written to storage by onUpgrade hook");
  await upDb.close();

  // -------------------------------------------------------------
  // SUITE 40: Migration Failure Handling, Auto-Rollback & onRollback Hook
  // -------------------------------------------------------------
  console.log("\n--- SUITE 40: Migration Failure Handling, Auto-Rollback & onRollback Hook ---");
  // Publish v1.2.0 with a failing migration
  const manifestV120 = JSON.parse(JSON.stringify(manifestV110));
  manifestV120.version = "1.2.0";
  manifestV120.declarations.serverFunctions.push({
    name: "failingMigration",
    code: "module.exports = async function() { throw new Error('SIMULATED_MIGRATION_CRASH'); };",
  });
  manifestV120.declarations.migrations.push({
    version: "1.2.0",
    description: "Ломающаяся миграция v1.2.0",
    function: "failingMigration",
  });

  const signedV120 = signExtensionManifest(manifestV120);
  const failDb = await open({ filename: databasePath, driver: sqlite3.Database });
  await failDb.run(
    `INSERT INTO platform_extension_versions (extension_id, version, manifest_json, review_status, created_at)
     VALUES (?, ?, ?, 'approved', CURRENT_TIMESTAMP)
     ON CONFLICT(extension_id, version) DO UPDATE SET manifest_json = excluded.manifest_json, review_status = 'approved'`,
    [signedV120.id, signedV120.version, JSON.stringify(signedV120)]
  );
  await failDb.close();

  // Attempt upgrade to v1.2.0
  const failUpRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/upgrade`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ targetVersion: "1.2.0" }),
  });
  const failUpData = await failUpRes.json();
  assert(failUpRes.status === 409, "POST /upgrade with failing migration returns HTTP 409 Conflict");
  assert(failUpData.code === "migration_failed", "Error code is migration_failed");
  assert(failUpData.error.includes("SIMULATED_MIGRATION_CRASH"), "Error message contains simulated crash detail");

  // Verify status remained active at 1.1.0
  const postFailDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const postFailExt = await postFailDb.get(
    "SELECT version, status FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(postFailExt.version === "1.1.0", "Extension version preserved at 1.1.0 after failed upgrade");
  assert(postFailExt.status === "active", "Extension status restored to active");

  // Verify failed migration record
  const failedMigRow = await postFailDb.get(
    "SELECT status, error FROM clinic_extension_migrations WHERE clinic_id = ? AND extension_id = ? AND version = '1.2.0'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(failedMigRow?.status === "failed", "Failed migration marked as failed in clinic_extension_migrations");
  assert(failedMigRow?.error.includes("SIMULATED_MIGRATION_CRASH"), "Error details saved in migration table");

  // Verify onRollback hook wrote rollback_history into KV storage
  const rbHistRow = await postFailDb.get(
    "SELECT value_json FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = ? AND key = 'rollback_history'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(Boolean(rbHistRow), "rollback_history written to storage by onRollback hook");
  await postFailDb.close();

  // -------------------------------------------------------------
  // SUITE 41: Manual Version Rollback & Down-Migration
  // -------------------------------------------------------------
  console.log("\n--- SUITE 41: Manual Version Rollback & Down-Migration ---");
  const rollbackRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/rollback`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Cookie: cookieHeader,
    },
    body: JSON.stringify({ targetVersion: "1.0.0" }),
  });
  const rollbackData = await rollbackRes.json();
  assert(rollbackRes.status === 200, "POST /api/extensions/:id/rollback returns HTTP 200");
  assert(rollbackData.success === true, "Rollback succeeded");
  assert(rollbackData.toVersion === "1.0.0", "Target version reverted to 1.0.0");
  assert(rollbackData.fromVersion === "1.1.0", "Previous version was 1.1.0");
  assert(rollbackData.migrationsRolledBack >= 1, "At least 1 migration was rolled back");
  assert(rollbackData.hookResult?.rolledBack === true, "onRollback hook returned success");

  // Verify DB state after rollback
  const rbDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const rbExt = await rbDb.get(
    "SELECT version, previous_version, status FROM clinic_extensions WHERE clinic_id = ? AND extension_id = ?",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(rbExt.version === "1.0.0", "Extension version reverted to 1.0.0");
  assert(rbExt.previous_version === null, "previous_version cleared after rollback");

  const rbMigRow = await rbDb.get(
    "SELECT status FROM clinic_extension_migrations WHERE clinic_id = ? AND extension_id = ? AND version = '1.1.0'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(rbMigRow?.status === "rolled_back", "Migration 1.1.0 marked as rolled_back");

  // Verify downFunction deleted migration_v110_stats
  const deletedStats = await rbDb.get(
    "SELECT * FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = ? AND key = 'migration_v110_stats'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(!deletedStats, "downFunction rollbackV110 executed and deleted migration stats from storage");
  await rbDb.close();

  // -------------------------------------------------------------
  // SUITE 42: Uninstallation with onUninstall Hook Cleanup & Audit Trail
  // -------------------------------------------------------------
  console.log("\n--- SUITE 42: Uninstallation with onUninstall Hook Cleanup & Audit Trail ---");
  const finalUninstRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/uninstall`, {
    method: "POST",
    headers: { Cookie: cookieHeader },
  });
  assert(finalUninstRes.status === 200, "POST /uninstall returns HTTP 200");

  const uninstDb42 = await open({ filename: databasePath, driver: sqlite3.Database });
  const uninstStateRow = await uninstDb42.get(
    "SELECT value_json FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = ? AND key = 'uninstall_state'",
    [ownerAccount.clinic_id, "ru.vetunion.lab-integration"]
  );
  assert(Boolean(uninstStateRow), "uninstall_state created in KV storage by onUninstall hook");

  // Verify audit log has lifecycle events
  const lifecycleAudits = await uninstDb42.all(
    "SELECT action FROM audit_log WHERE clinic_id = ? AND action IN ('extension_install', 'extension_upgrade', 'extension_rollback', 'extension_uninstall')",
    [ownerAccount.clinic_id]
  );
  const actionTypes = new Set(lifecycleAudits.map((a) => a.action));
  assert(actionTypes.has("extension_install"), "Audit log recorded extension_install");
  assert(actionTypes.has("extension_upgrade"), "Audit log recorded extension_upgrade");
  assert(actionTypes.has("extension_rollback"), "Audit log recorded extension_rollback");
  assert(actionTypes.has("extension_uninstall"), "Audit log recorded extension_uninstall");
  await uninstDb42.close();

  // -------------------------------------------------------------
  // SUITE 43: Cryptographic Canonicalization & SHA-256 Digesting
  // -------------------------------------------------------------
  console.log("\n--- SUITE 43: Cryptographic Canonicalization & SHA-256 Digesting ---");
  const objA = { version: "1.0.0", id: "test.pkg", name: "Тестовый пакет", author: { name: "Author", email: "a@b.com" } };
  const objB = { id: "test.pkg", name: "Тестовый пакет", version: "1.0.0", author: { email: "a@b.com", name: "Author" } };
  const canonicalA = canonicalizeManifest(objA);
  const canonicalB = canonicalizeManifest(objB);
  assert(canonicalA === canonicalB, "Different key order produces identical canonical string");
  assert(computeManifestDigest(objA) === computeManifestDigest(objB), "Different key order produces identical SHA-256 digest");

  // Signature field excluded from canonical string
  const withSig = { ...objA, signature: { algorithm: "ed25519", value: "sig_val" } };
  assert(canonicalizeManifest(withSig) === canonicalA, "Signature envelope excluded from canonicalization");

  // Tampering changes digest
  const tamperedObj = { ...objA, name: "Измененный пакет" };
  assert(computeManifestDigest(tamperedObj) !== computeManifestDigest(objA), "Tampering with content changes canonical digest");

  // -------------------------------------------------------------
  // SUITE 44: Ed25519 Package Signing & Verification
  // -------------------------------------------------------------
  console.log("\n--- SUITE 44: Ed25519 Package Signing & Verification ---");
  const pair = generateSigningKeyPair();
  assert(pair.publicKeyPem.includes("BEGIN PUBLIC KEY"), "Generated valid Ed25519 public key PEM");
  assert(pair.privateKeyPem.includes("BEGIN PRIVATE KEY"), "Generated valid Ed25519 private key PEM");

  const sampleManifest = {
    id: "org.custom.integration",
    version: "1.0.0",
    name: "Пользовательский модуль",
    description: "Тестовое расширение",
    minPlatformVersion: "1.0.0",
  };

  const customKeyId = "partner-key-2026";
  const signedManifest = signExtensionManifest(sampleManifest, pair.privateKeyPem, customKeyId);
  assert(Boolean(signedManifest.signature), "Manifest envelope contains signature");
  assert(signedManifest.signature.algorithm === "ed25519", "Signature algorithm is ed25519");
  assert(signedManifest.signature.keyId === customKeyId, "KeyId matches signing key");
  assert(Boolean(signedManifest.signature.canonicalDigest), "Canonical digest is populated");

  // Verification against keys array
  const keyRegistry = [{ key_id: customKeyId, name: "Partner Org", public_key_pem: pair.publicKeyPem, algorithm: "ed25519", status: "active" }];
  const validCheck = await verifyExtensionSignature(signedManifest, keyRegistry);
  assert(validCheck.valid === true, "Valid Ed25519 signature passes verification");
  assert(validCheck.keyId === customKeyId, "Verification returns matching keyId");

  // Tampering with manifest content
  const tamperedManifest = { ...signedManifest, name: "Взломанное наименование" };
  const tamperedCheck = await verifyExtensionSignature(tamperedManifest, keyRegistry);
  assert(tamperedCheck.valid === false, "Tampered manifest fails verification");
  assert(tamperedCheck.reason.includes("манифест был модифицирован"), "Explains digest mismatch on tampered package");

  // Unknown keyId rejected
  const unknownKeyCheck = await verifyExtensionSignature(signedManifest, []);
  assert(unknownKeyCheck.valid === false, "Unregistered keyId rejected during verification");
  assert(unknownKeyCheck.reason.includes("не зарегистрирован"), "Explains key is not registered");

  // -------------------------------------------------------------
  // SUITE 45: Trusted Signing Keys Registry Lifecycle & Revocation
  // -------------------------------------------------------------
  console.log("\n--- SUITE 45: Trusted Signing Keys Registry Lifecycle & Revocation ---");
  // 1. List keys
  const keysListRes = await fetch(`${origin}/api/admin/extensions/signing-keys`, {
    headers: { Cookie: cookieHeader },
  });
  const keysListData = await keysListRes.json();
  assert(keysListRes.status === 200, "GET /api/admin/extensions/signing-keys returns HTTP 200");
  assert(Array.isArray(keysListData.keys), "Keys list is an array");
  assert(keysListData.keys.some((k) => k.keyId === "heew-root-key-2026"), "Platform root key heew-root-key-2026 is present");

  // 2. Register new partner key
  const regKeyRes = await fetch(`${origin}/api/admin/extensions/signing-keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({
      keyId: customKeyId,
      name: "Партнерская лаборатория Инвитро",
      publicKeyPem: pair.publicKeyPem,
    }),
  });
  const regKeyData = await regKeyRes.json();
  assert(regKeyRes.status === 201, "POST /api/admin/extensions/signing-keys returns HTTP 201 Created");
  assert(regKeyData.key?.keyId === customKeyId, "Registered keyId matches");

  // 3. Duplicate key registration returns 409 Conflict
  const dupKeyRes = await fetch(`${origin}/api/admin/extensions/signing-keys`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({
      keyId: customKeyId,
      name: "Повторная регистрация",
      publicKeyPem: pair.publicKeyPem,
    }),
  });
  assert(dupKeyRes.status === 409, "Duplicate keyId returns HTTP 409 Conflict");

  // 4. Now signed package verifies against DB
  const dbVerifyCheck = await verifyExtensionSignature(signedManifest, await open({ filename: databasePath, driver: sqlite3.Database }));
  assert(dbVerifyCheck.valid === true, "Signed package verifies successfully against database key registry");

  // 5. Revoke key
  const revokeKeyRes = await fetch(`${origin}/api/admin/extensions/signing-keys/${customKeyId}`, {
    method: "DELETE",
    headers: { Cookie: cookieHeader },
  });
  const revokeKeyData = await revokeKeyRes.json();
  assert(revokeKeyRes.status === 200, "DELETE /api/admin/extensions/signing-keys/:keyId returns HTTP 200");
  assert(revokeKeyData.status === "revoked", "Key status set to revoked");

  // 6. Packages signed by revoked key fail verification
  const revokedDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const revokedVerifyCheck = await verifyExtensionSignature(signedManifest, revokedDb);
  assert(revokedVerifyCheck.valid === false, "Package signed by revoked key fails verification");
  assert(revokedVerifyCheck.reason.includes("был отозван"), "Explains key has been revoked");
  await revokedDb.close();

  // -------------------------------------------------------------
  // SUITE 46: Capability & Permission Audit Matrix (Review API)
  // -------------------------------------------------------------
  console.log("\n--- SUITE 46: Capability & Permission Audit Matrix (Review API) ---");
  const reviewRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/review-permissions`, {
    headers: { Cookie: cookieHeader },
  });
  const reviewData = await reviewRes.json();
  assert(reviewRes.status === 200, "GET /api/extensions/:id/review-permissions returns HTTP 200");
  assert(reviewData.extensionId === "ru.vetunion.lab-integration", "Returns correct extensionId");
  assert(reviewData.signature?.valid === true, "Reports valid digital signature");
  assert(reviewData.signature?.keyId === "heew-root-key-2026", "Identifies official root key");
  assert(Array.isArray(reviewData.permissions), "Permissions breakdown is an array");
  assert(reviewData.permissions.some((p) => p.code === "medical_records.view"), "Contains medical_records.view");
  assert(reviewData.permissions.some((p) => p.code === "medical_records.write" && p.risk === "medium"), "medical_records.write marked as medium risk");
  assert(reviewData.declarationsSummary?.customObjectsCount === 1, "Correct customObjects count");
  assert(reviewData.declarationsSummary?.hasHooks === true, "Reports lifecycle hooks present");

  // Audit nonexistent extension returns 404
  const nonExistentReviewRes = await fetch(`${origin}/api/extensions/non.existent.extension/review-permissions`, {
    headers: { Cookie: cookieHeader },
  });
  assert(nonExistentReviewRes.status === 404, "Reviewing non-existent extension returns HTTP 404");

  // High risk test manifest
  const highRiskManifest = {
    id: "org.risky.module",
    version: "1.0.0",
    name: "Рискованный модуль",
    description: "Запрос опасных прав",
    permissions: ["staff.manage", "billing.payments.refund"],
  };
  const highRiskAudit = await analyzeExtensionManifest(highRiskManifest);
  assert(highRiskAudit.riskLevel === "high", "Module requesting staff.manage classified as high risk");
  assert(highRiskAudit.highRiskItems.length >= 2, "High risk factors enumerated");

  // -------------------------------------------------------------
  // SUITE 47: Extension Catalog Moderation Lifecycle
  // -------------------------------------------------------------
  console.log("\n--- SUITE 47: Extension Catalog Moderation Lifecycle ---");
  // 1. Publish a new signed test package directly to catalog in 'draft' status
  const modManifest = {
    id: "org.moderation.test",
    version: "1.0.0",
    name: "Модуль для модерации",
    description: "Проверка статусов ревью",
    minPlatformVersion: "1.0.0",
    permissions: ["appointments.view"],
  };
  const signedMod = signExtensionManifest(modManifest);
  const modDb = await open({ filename: databasePath, driver: sqlite3.Database });
  await modDb.run(
    `INSERT INTO platform_extensions (id, version, name, description, manifest_json, review_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'draft', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [signedMod.id, signedMod.version, signedMod.name, signedMod.description, JSON.stringify(signedMod)]
  );
  await modDb.run(
    `INSERT INTO platform_extension_versions (extension_id, version, manifest_json, review_status, created_at)
     VALUES (?, ?, ?, 'draft', CURRENT_TIMESTAMP)`,
    [signedMod.id, signedMod.version, JSON.stringify(signedMod)]
  );
  await modDb.close();

  // 2. Submit for review
  const submitRes = await fetch(`${origin}/api/admin/extensions/org.moderation.test/submit-review`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ notes: "Готов к публикации в каталог" }),
  });
  const submitData = await submitRes.json();
  assert(submitRes.status === 200, "POST /api/admin/extensions/:id/submit-review returns HTTP 200");
  assert(submitData.reviewStatus === "in_review", "Status transitioned to in_review");

  // 3. Reject with reason
  const rejectRes = await fetch(`${origin}/api/admin/extensions/org.moderation.test/reject`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ rejectionReason: "Требуется уточнить политику конфиденциальности" }),
  });
  const rejectData = await rejectRes.json();
  assert(rejectRes.status === 200, "POST /api/admin/extensions/:id/reject returns HTTP 200");
  assert(rejectData.reviewStatus === "rejected", "Status transitioned to rejected");
  assert(rejectData.rejectionReason.includes("политику конфиденциальности"), "Rejection reason saved");

  // Reject without reason returns 400
  const badRejectRes = await fetch(`${origin}/api/admin/extensions/org.moderation.test/reject`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ rejectionReason: "" }),
  });
  assert(badRejectRes.status === 400, "Rejecting without reason returns HTTP 400 Bad Request");

  // 4. Submit again and approve
  await fetch(`${origin}/api/admin/extensions/org.moderation.test/submit-review`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ notes: "Замечания устранены" }),
  });
  const approveRes = await fetch(`${origin}/api/admin/extensions/org.moderation.test/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ notes: "Пакет успешно прошел верификацию" }),
  });
  const approveData = await approveRes.json();
  assert(approveRes.status === 200, "POST /api/admin/extensions/:id/approve returns HTTP 200");
  assert(approveData.reviewStatus === "approved", "Status transitioned to approved");
  assert(approveData.isVerifiedPublisher === true, "Verified publisher flag set to true");

  // 5. Deprecate extension
  const deprecateRes = await fetch(`${origin}/api/admin/extensions/org.moderation.test/deprecate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ reason: "Заменено новой версией" }),
  });
  const deprecateData = await deprecateRes.json();
  assert(deprecateRes.status === 200, "POST /api/admin/extensions/:id/deprecate returns HTTP 200");
  assert(deprecateData.reviewStatus === "deprecated", "Status transitioned to deprecated");

  // -------------------------------------------------------------
  // SUITE 48: Filtered Available Catalog & Installation Security Gate
  // -------------------------------------------------------------
  console.log("\n--- SUITE 48: Filtered Available Catalog & Installation Security Gate ---");
  // 1. In standard catalog /available, deprecated or unapproved extension is hidden
  const availRes = await fetch(`${origin}/api/extensions/available`, {
    headers: { Cookie: cookieHeader },
  });
  const availData = await availRes.json();
  assert(!availData.extensions.some((e) => e.id === "org.moderation.test"), "Deprecated/unapproved extension hidden from standard available catalog");

  // 2. Admin catalog lists all extensions with reviewStatus
  const adminCatRes = await fetch(`${origin}/api/admin/extensions/catalog`, {
    headers: { Cookie: cookieHeader },
  });
  const adminCatData = await adminCatRes.json();
  assert(adminCatData.extensions.some((e) => e.id === "org.moderation.test" && e.reviewStatus === "deprecated"), "Admin catalog lists deprecated extension");

  // 3. Attempt to install unapproved/deprecated extension fails
  const installDepRes = await fetch(`${origin}/api/extensions/org.moderation.test/install`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({}),
  });
  assert(installDepRes.status === 400, "Installing deprecated/unapproved extension returns HTTP 400 Bad Request");
  const installDepData = await installDepRes.json();
  assert(installDepData.code === "extension_not_approved", "Error code is extension_not_approved");

  // 4. Attempt to install extension with broken/invalid signature fails
  const brokenPkgDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const brokenManifest = {
    id: "org.broken.signature",
    version: "1.0.0",
    name: "Поврежденный пакет",
    description: "Неверная подпись",
    minPlatformVersion: "1.0.0",
    signature: {
      algorithm: "ed25519",
      keyId: "heew-root-key-2026",
      value: "INVALID_BASE64_SIGNATURE_BYTES_1234567890==",
      canonicalDigest: "1234567890abcdef",
    },
  };
  await brokenPkgDb.run(
    `INSERT INTO platform_extensions (id, version, name, description, manifest_json, review_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'approved', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [brokenManifest.id, brokenManifest.version, brokenManifest.name, brokenManifest.description, JSON.stringify(brokenManifest)]
  );
  await brokenPkgDb.close();

  const brokenInstallRes = await fetch(`${origin}/api/extensions/org.broken.signature/install`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({}),
  });
  assert(brokenInstallRes.status === 400, "Installing package with invalid signature returns HTTP 400 Bad Request");
  const brokenInstallData = await brokenInstallRes.json();
  assert(brokenInstallData.code === "extension_signature_invalid", "Error code is extension_signature_invalid");

  // -------------------------------------------------------------
  // SUITE 49: Upgrade Security Gate with Signature & Approval Verification
  // -------------------------------------------------------------
  console.log("\n--- SUITE 49: Upgrade Security Gate with Signature & Approval Verification ---");
  // Install valid reference extension first
  await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/install`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({}),
  });

  // Attempt upgrade to an unapproved version
  const unapprovedVerDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const manifestV130 = JSON.parse(JSON.stringify(manifestV110));
  manifestV130.version = "1.3.0";
  const signedV130 = signExtensionManifest(manifestV130);
  await unapprovedVerDb.run(
    `INSERT INTO platform_extension_versions (extension_id, version, manifest_json, review_status, created_at)
     VALUES (?, ?, ?, 'draft', CURRENT_TIMESTAMP)`,
    [signedV130.id, signedV130.version, JSON.stringify(signedV130)]
  );
  await unapprovedVerDb.close();

  const unapprovedUpRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/upgrade`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ targetVersion: "1.3.0" }),
  });
  assert(unapprovedUpRes.status === 400, "Upgrading to unapproved draft version returns HTTP 400 Bad Request");
  const unapprovedUpData = await unapprovedUpRes.json();
  assert(unapprovedUpData.code === "extension_not_approved", "Error code is extension_not_approved on upgrade");

  // Attempt upgrade to version with invalid signature
  const brokenVerDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const manifestV140 = JSON.parse(JSON.stringify(manifestV110));
  manifestV140.version = "1.4.0";
  manifestV140.signature = {
    algorithm: "ed25519",
    keyId: "heew-root-key-2026",
    value: "CORRUPTED_SIGNATURE_BYTES==",
    canonicalDigest: "bad_digest",
  };
  await brokenVerDb.run(
    `INSERT INTO platform_extension_versions (extension_id, version, manifest_json, review_status, created_at)
     VALUES (?, ?, ?, 'approved', CURRENT_TIMESTAMP)`,
    [manifestV140.id, manifestV140.version, JSON.stringify(manifestV140)]
  );
  await brokenVerDb.close();

  const brokenUpRes = await fetch(`${origin}/api/extensions/ru.vetunion.lab-integration/upgrade`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ targetVersion: "1.4.0" }),
  });
  assert(brokenUpRes.status === 400, "Upgrading to corrupted signature version returns HTTP 400 Bad Request");
  const brokenUpData = await brokenUpRes.json();
  assert(brokenUpData.code === "extension_signature_invalid", "Error code is extension_signature_invalid on upgrade");

  // --- SUITE 50: Partner SDK Scaffolding & Manifest Initializer (initPackage) ---
  console.log("\n--- SUITE 50: Partner SDK Scaffolding & Project Structure (initPackage) ---");
  const scaffoldDir = path.join(temp, "sdk-scaffold-test");
  const initResult = await initPackage({
    targetDir: scaffoldDir,
    id: "ru.vetpartner.sample",
    name: "Sample Partner Extension",
    description: "Тестовое расширение для SDK",
    author: "Test Author",
  });
  assert(initResult.success === true, "initPackage returned success: true");
  assert(initResult.files.includes("heew-extension.json"), "heew-extension.json generated");
  assert(initResult.files.includes("functions/main.js"), "functions/main.js generated");
  assert(initResult.files.includes("widgets/index.html"), "widgets/index.html generated");

  const scaffoldManifestRaw = await readFile(path.join(scaffoldDir, "heew-extension.json"), "utf8");
  const scaffoldManifest = JSON.parse(scaffoldManifestRaw);
  assert(scaffoldManifest.id === "ru.vetpartner.sample", "Scaffolded manifest id matches");
  assert(scaffoldManifest.version === "1.0.0", "Scaffolded manifest version is 1.0.0");
  assert(Array.isArray(scaffoldManifest.declarations.serverFunctions), "Declarations contains serverFunctions array");

  // --- SUITE 51: Partner SDK Deep Package & Manifest Validation (validatePackage) ---
  console.log("\n--- SUITE 51: Partner SDK Deep Package & Manifest Validation (validatePackage) ---");
  const telecomDir = path.join(root, "extensions/reference-partner-telecom");
  const valPkgResult = await validatePackage(telecomDir);
  assert(valPkgResult.valid === true, "Valid partner extension passes validatePackage");
  assert(valPkgResult.errors.length === 0, "Zero errors on valid extension");
  assert(valPkgResult.manifest.id === "ru.vetmed.telecom-sms", "Manifest id matches ru.vetmed.telecom-sms");

  // Проверка ошибки при отсутствующем файле точки входа
  const brokenEntryManifest = JSON.parse(JSON.stringify(scaffoldManifest));
  brokenEntryManifest.declarations.serverFunctions.push({
    name: "missingFunc",
    entry: "functions/missing-entry-file.js",
    trigger: "http",
  });
  const brokenValPkgResult = await validatePackage(brokenEntryManifest, { baseDir: scaffoldDir });
  assert(brokenValPkgResult.valid === false, "Missing entry file is rejected by validatePackage");
  assert(brokenValPkgResult.errors.some((e) => e.includes("не найден")), "Explains missing entry file");

  // --- SUITE 52: Partner SDK Cryptographic Signing & Verification ---
  console.log("\n--- SUITE 52: Partner SDK Cryptographic Signing & Verification ---");
  const devKeyPair = generateSigningKeyPair();
  const testToSign = JSON.parse(JSON.stringify(scaffoldManifest));
  const signResult = await signPackage(testToSign, devKeyPair.privateKeyPem, "partner-dev-key-1");
  assert(signResult.signature.algorithm === "ed25519", "Signature algorithm is ed25519");
  assert(signResult.signature.keyId === "partner-dev-key-1", "Signature keyId matches");
  assert(typeof signResult.signature.canonicalDigest === "string", "Digest populated");

  const verifyRes = await verifyPackage(signResult.manifest, [
    { key_id: "partner-dev-key-1", public_key_pem: devKeyPair.publicKeyPem, status: "active" },
  ]);
  assert(verifyRes.valid === true, "verifyPackage succeeds with matching public key");

  // Изменение манифеста ломает подпись
  const tamperedCopy = JSON.parse(JSON.stringify(signResult.manifest));
  tamperedCopy.description = "Tampered description";
  const tamperedVerify = await verifyPackage(tamperedCopy, [
    { key_id: "partner-dev-key-1", public_key_pem: devKeyPair.publicKeyPem, status: "active" },
  ]);
  assert(tamperedVerify.valid === false, "Tampered package fails verification");

  // --- SUITE 53: Partner SDK Local In-Memory Test Harness (createTestHarness) ---
  console.log("\n--- SUITE 53: Partner SDK Local In-Memory Test Harness (createTestHarness) ---");
  const telecomManifestRaw = await readFile(path.join(telecomDir, "heew-extension.json"), "utf8");
  const telecomManifest = JSON.parse(telecomManifestRaw);

  const testHarness = createTestHarness({
    manifest: telecomManifest,
    packageDir: telecomDir,
    clinicId: "telecom_sandbox_clinic",
    initialStorage: { seed_key: "initial_val" },
    initialRecords: { client: [{ id: "cli_1", full_name: "Анна Смирнова" }] },
  });

  // 1. Хук onInstall
  const hInstall = await testHarness.runLifecycleHook("onInstall");
  assert(hInstall.status === "success", "Harness runLifecycleHook(onInstall) succeeds");
  const hStorageAfterInstall = testHarness.getStorage();
  assert(hStorageAfterInstall.telecom_state?.status === "initialized", "onInstall initialized telecom_state");

  // 2. Вызов функции sendSmsNotification
  const hSms = await testHarness.invokeFunction("sendSmsNotification", {
    payload: { phone: "+79997778899", message: "Тестовое SMS из стенда" },
  });
  assert(hSms.status === "success", "invokeFunction(sendSmsNotification) returns success");
  assert(hSms.result.recipient === "+79997778899", "SMS recipient matches");
  const hRecords = testHarness.getRecords("telecom_sms_log");
  assert(hRecords.length === 1, "telecom_sms_log record created in mock CRM");
  assert(hRecords[0].recipient_phone === "+79997778899", "Record recipient matches");

  // 3. Вызов функции processOutboxQueue
  const hQueue = await testHarness.invokeFunction("processOutboxQueue");
  assert(hQueue.status === "success", "invokeFunction(processOutboxQueue) returns success");

  // 4. Миграция Up / Down
  const hMigrateUp = await testHarness.runMigration("1.1.0", "up");
  assert(hMigrateUp.status === "success", "runMigration(1.1.0, up) returns success");
  assert(testHarness.getStorage().sms_stats?.schemaVersion === "1.1.0", "Migration 1.1.0 applied schemaVersion");

  const hMigrateDown = await testHarness.runMigration("1.1.0", "down");
  assert(hMigrateDown.status === "success", "runMigration(1.1.0, down) returns success");
  assert(!testHarness.getStorage().sms_stats?.schemaVersion, "Down-migration cleared schemaVersion");

  // 5. Хук onUninstall
  const hUninstall = await testHarness.runLifecycleHook("onUninstall");
  assert(hUninstall.status === "success", "runLifecycleHook(onUninstall) returns success");
  assert(testHarness.getStorage().telecom_state?.status === "uninstalled", "onUninstall updated status to uninstalled");

  // --- SUITE 54: Standalone Package Bundling (buildPackageBundle) ---
  console.log("\n--- SUITE 54: Standalone Package Bundling (buildPackageBundle) ---");
  const bundle = await buildPackageBundle(telecomDir);
  assert(bundle.bundleFormat === "heew-extension-bundle-v1", "Bundle format is heew-extension-bundle-v1");
  assert(bundle.id === "ru.vetmed.telecom-sms", "Bundle id matches");
  assert(typeof bundle.files["functions/send-sms.js"] === "string", "Function entry code embedded into bundle");
  assert(typeof bundle.files["widgets/sms-panel.html"] === "string", "Widget entry html embedded into bundle");
  assert(Object.keys(bundle.files).length >= 10, "Bundle contains all referenced files");

  // --- SUITE 55: Server-Side Test Stand Sandbox Simulator API ---
  console.log("\n--- SUITE 55: Server-Side Test Stand Sandbox Simulator API ---");
  const simRes = await fetch(`${origin}/api/admin/extensions/test-stand/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ manifest: telecomManifest }),
  });
  assert(simRes.status === 200, "POST /test-stand/simulate returns HTTP 200");
  const simData = await simRes.json();
  assert(simData.success === true, "Test stand simulation succeeded");
  assert(simData.summary.totalStages === 8, "Simulation ran all 8 verification stages");
  assert(simData.summary.passed === 8, "All 8 stages passed successfully");
  assert(simData.stages.find((s) => s.id === "schema_validation")?.status === "passed", "Stage schema_validation passed");
  assert(simData.stages.find((s) => s.id === "signature_verification")?.status === "passed", "Stage signature_verification passed");
  assert(simData.stages.find((s) => s.id === "functions_execution")?.status === "passed", "Stage functions_execution passed");
  assert(simData.stages.find((s) => s.id === "migrations_simulation")?.status === "passed", "Stage migrations_simulation passed");

  // Проверка симуляции с ошибкой валидации
  const brokenSimRes = await fetch(`${origin}/api/admin/extensions/test-stand/simulate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ manifest: { id: "bad-manifest" } }),
  });
  assert(brokenSimRes.status === 200, "POST /test-stand/simulate with broken manifest returns HTTP 200 report");
  const brokenSimData = await brokenSimRes.json();
  assert(brokenSimData.success === false, "Broken manifest reports success: false");
  assert(brokenSimData.summary.failed > 0, "Reports failed stages");

  // --- SUITE 56: Server-Side Test Stand Ad-Hoc Function Execution API ---
  console.log("\n--- SUITE 56: Server-Side Test Stand Ad-Hoc Function Execution API ---");
  const invokeApiRes = await fetch(`${origin}/api/admin/extensions/test-stand/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({
      manifest: telecomManifest,
      functionName: "sendSmsNotification",
      payload: { phone: "+79990001122", message: "API Test Message" },
    }),
  });
  assert(invokeApiRes.status === 200, "POST /test-stand/invoke returns HTTP 200");
  const invokeApiData = await invokeApiRes.json();
  assert(invokeApiData.status === "success", "Interactive invoke status is success");
  assert(invokeApiData.result?.recipient === "+79990001122", "Interactive invoke recipient matches");
  assert(Array.isArray(invokeApiData.logs), "Interactive invoke returned console logs");
  assert(invokeApiData.storage?.sms_stats?.totalSent === 1, "Storage updated in test stand run");

  // --- SUITE 57: Zero-Core-Modification Proof: End-to-End Installation, Upgrade, Function & Rollback ---
  console.log("\n--- SUITE 57: Zero-Core-Modification Proof: End-to-End Lifecycle of New Extension ---");
  // 1. Публикация в каталог платформы через Test Stand Bundle API
  const pubTelecomRes = await fetch(`${origin}/api/admin/extensions/test-stand/publish-package`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ bundle }),
  });
  assert(pubTelecomRes.status === 201, "Publishing bundle returns HTTP 201 Created");
  const pubTelecomData = await pubTelecomRes.json();
  assert(pubTelecomData.id === "ru.vetmed.telecom-sms", "Published extension id matches");

  // 2. Одобрение публикации модератором
  const approveTelecomRes = await fetch(`${origin}/api/admin/extensions/ru.vetmed.telecom-sms/approve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
  });
  assert(approveTelecomRes.status === 200, "Approving extension returns HTTP 200");

  // 3. Установка нового расширения в клинику (без изменения единой строчки ядра CRM)
  const installTelecomRes = await fetch(`${origin}/api/extensions/ru.vetmed.telecom-sms/install`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ settings: { defaultSender: "HeewVet" } }),
  });
  assert(installTelecomRes.status === 201, "POST /install for new extension returns HTTP 201 Created");
  const installTelecomData = await installTelecomRes.json();
  assert(installTelecomData.status === "active", "New extension status is active");
  assert(installTelecomData.version === "1.0.0", "New extension installed version is 1.0.0");

  // 4. Проверка динамического создания кастомного объекта telecom_sms_log в БД
  const verifyObjDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const customObjRow = await verifyObjDb.get(
    "SELECT * FROM object_definitions WHERE clinic_id = ? AND code = 'telecom_sms_log'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(customObjRow), "Custom object telecom_sms_log dynamically created in database");
  assert(customObjRow.singular_label === "Журнал SMS", "Custom object singular_label matches manifest declaration");

  // Проверка инициализации KV хранилища хуком onInstall
  const storageInitRow = await verifyObjDb.get(
    "SELECT * FROM clinic_extension_storage WHERE clinic_id = ? AND extension_id = 'ru.vetmed.telecom-sms' AND key = 'telecom_state'",
    [ownerAccount.clinic_id]
  );
  assert(Boolean(storageInitRow), "telecom_state written to storage by onInstall hook");
  await verifyObjDb.close();

  // 5. Исполнение серверной функции через стандартный HTTP вызов
  const fnInvokeRes = await fetch(`${origin}/api/extensions/ru.vetmed.telecom-sms/functions/sendSmsNotification/invoke`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ phone: "+79001112233", message: "Ваш питомец записан на прием" }),
  });
  assert(fnInvokeRes.status === 200, "Invoking sendSmsNotification returns HTTP 200");
  const fnInvokeData = await fnInvokeRes.json();
  assert(fnInvokeData.status === "success", "Function execution status is success");
  assert(fnInvokeData.result?.status === "delivered", "SMS returned delivered status");

  // 6. Обновление пакета до версии 1.1.0 с выполнением миграции данных
  const telecomV110 = JSON.parse(JSON.stringify(telecomManifest));
  telecomV110.version = "1.1.0";
  const signedTelecomV110 = signExtensionManifest(telecomV110, HEEW_ROOT_PRIVATE_KEY_PEM, "heew-root-key-2026");

  const pubV110Db = await open({ filename: databasePath, driver: sqlite3.Database });
  await pubV110Db.run(
    `INSERT INTO platform_extension_versions (extension_id, version, manifest_json, review_status, created_at)
     VALUES (?, ?, ?, 'approved', CURRENT_TIMESTAMP)`,
    [signedTelecomV110.id, signedTelecomV110.version, JSON.stringify(signedTelecomV110)]
  );
  await pubV110Db.run(
    `UPDATE platform_extensions SET version = ?, manifest_json = ? WHERE id = ?`,
    [signedTelecomV110.version, JSON.stringify(signedTelecomV110), signedTelecomV110.id]
  );
  await pubV110Db.close();

  const upTelecomRes = await fetch(`${origin}/api/extensions/ru.vetmed.telecom-sms/upgrade`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
    body: JSON.stringify({ targetVersion: "1.1.0" }),
  });
  assert(upTelecomRes.status === 200, "POST /upgrade returns HTTP 200 for new extension");
  const upTelecomData = await upTelecomRes.json();
  assert(upTelecomData.toVersion === "1.1.0", "Upgraded toVersion is 1.1.0");
  assert(upTelecomData.migrationsApplied >= 1, "At least 1 migration executed on upgrade");

  // 7. Ручной откат пакета до версии 1.0.0
  const rollbackTelecomRes = await fetch(`${origin}/api/extensions/ru.vetmed.telecom-sms/rollback`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
  });
  assert(rollbackTelecomRes.status === 200, "POST /rollback returns HTTP 200 for new extension");
  const rollbackTelecomData = await rollbackTelecomRes.json();
  assert(rollbackTelecomData.toVersion === "1.0.0", "Rollback reverted toVersion to 1.0.0");

  // 8. Деинсталляция расширения
  const unTelecomRes = await fetch(`${origin}/api/extensions/ru.vetmed.telecom-sms/uninstall`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: cookieHeader },
  });
  if (unTelecomRes.status !== 200) {
    console.error("UNINSTALL ERROR:", unTelecomRes.status, await unTelecomRes.text());
  }
  assert(unTelecomRes.status === 200, "POST /uninstall returns HTTP 200");

} catch (err) {
  console.error("[CRITICAL UNCAUGHT ERROR]:", err);
  failedTests++;
} finally {
  console.log("\n[INFO] Tearing down test server and temporary database...");
  if (failedTests > 0) {
    if (serverStderr) {
      console.error("\n[SERVER STDERR OUTPUT]:\n" + serverStderr);
    }
    if (serverStdout) {
      console.log("\n[SERVER STDOUT OUTPUT]:\n" + serverStdout);
    }
  }
  serverProcess.kill("SIGKILL");
  try {
    await rm(temp, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

console.log("\n======================================================================");
console.log(`TOTAL SUITES: 57 | PASSED: ${passedTests} | FAILED: ${failedTests}`);
console.log("======================================================================");

if (failedTests > 0) {
  process.exit(1);
} else {
  console.log("[STATUS] All R1.6 / 10.1 - 10.8 extension platform checks PASSED.\n");
  process.exit(0);
}


