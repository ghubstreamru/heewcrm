import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { validateExtensionManifest } from "../src-server/extensions/extension-validator.js";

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
  "SELECT a.id AS account_id, a.email, m.id AS membership_id, m.clinic_id, m.role FROM accounts a JOIN memberships m ON m.account_id = a.id WHERE lower(a.email) = 'owner@ibolit.ru'"
);

if (!ownerAccount) {
  await db.close();
  throw new Error("[CRITICAL] Baseline fixture missing owner account owner@ibolit.ru");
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
    body: JSON.stringify({ identifier: "owner@ibolit.ru", password: "owner123" }),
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

} catch (err) {
  console.error("[CRITICAL UNCAUGHT ERROR]:", err);
  failedTests++;
} finally {
  console.log("\n[INFO] Tearing down test server and temporary database...");
  serverProcess.kill("SIGKILL");
  try {
    await rm(temp, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

console.log("\n======================================================================");
console.log(`TOTAL SUITES: 12 | PASSED: ${passedTests} | FAILED: ${failedTests}`);
console.log("======================================================================");

if (failedTests > 0) {
  process.exit(1);
} else {
  console.log("[STATUS] All R1.6 / 10.1 & 10.2 extension declarations and lifecycle checks PASSED.\n");
  process.exit(0);
}

