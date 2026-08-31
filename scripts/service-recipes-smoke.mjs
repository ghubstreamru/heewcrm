import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-service-recipes-smoke-"));
const databasePath = path.join(tempDir, "database.sqlite");
await copyFile(process.env.SERVICE_RECIPES_SMOKE_DATABASE || path.join(projectRoot, "database.sqlite"), databasePath);
const port = 5125;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

async function waitForServer() {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/api/settings`);
      if (response.ok) return;
    } catch {
      // Startup is still in progress.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Service recipe test server did not start. ${stderr}`);
}

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

const json = (body, method = "POST") => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function login(identifier, password) {
  const result = await request("/api/auth/login", json({ identifier, password }));
  if (!result.response.ok || result.body.requiresWorkspaceSelection) {
    throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  }
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}

let checks = 0;
let testFailure = null;
function check(condition, message) {
  checks += 1;
  if (!condition) throw new Error(message);
}

try {
  await waitForServer();
  const anonymous = await request("/api/inventory/service-recipes");
  check(anonymous.response.status === 401, "Anonymous recipe read was not rejected");

  const ownerCookie = await login("owner", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");
  const doctorWithoutBilling = await request("/api/inventory/service-recipes", {}, doctorCookie);
  check(doctorWithoutBilling.response.status === 403, "Recipe read did not require billing.services.view");

  const setupDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const doctorRole = await setupDb.get(
    `SELECT cr.id FROM clinic_roles cr
     JOIN membership_role_assignments a ON a.role_id=cr.id
     JOIN memberships m ON m.id=a.membership_id
     JOIN accounts ac ON ac.id=m.account_id
     WHERE lower(ac.email)='anna@ibolit.ru' AND cr.code='doctor'`,
  );
  await setupDb.run(
    "INSERT OR IGNORE INTO role_permissions (role_id,permission) VALUES (?,'billing.services.view')",
    [doctorRole.id],
  );
  const ownerClinic = await setupDb.get(
    "SELECT clinic_id FROM memberships WHERE username='owner' AND role='clinic_owner'",
  );
  let foreignClinic = await setupDb.get("SELECT id FROM clinics WHERE id<>? ORDER BY id LIMIT 1", [ownerClinic.clinic_id]);
  if (!foreignClinic) {
    const createdClinic = await setupDb.run(
      "INSERT INTO clinics (subdomain,name) VALUES (?,?)",
      [`recipe-foreign-${Date.now()}`, "Foreign recipe clinic"],
    );
    foreignClinic = { id: createdClinic.lastID };
  }
  const foreignService = await setupDb.run(
    "INSERT INTO clinic_services (clinic_id,name,base_price,duration_minutes) VALUES (?,?,?,?)",
    [foreignClinic.id, `Foreign recipe service ${Date.now()}`, 100, 30],
  );
  await setupDb.close();

  const options = await request("/api/inventory/options", {}, ownerCookie);
  const category = options.body.categories.find((entry) => entry.status === "active");
  const unit = options.body.units.find((entry) => entry.code === "piece");
  const createItem = async (code, name) => request("/api/inventory/items", json({
    code,
    name,
    categoryId: category.id,
    storageUnitId: unit.id,
    saleUnitId: unit.id,
    saleToStorageFactor: 1,
    taxRate: 0,
    trackBatches: true,
    minStock: 0,
  }), ownerCookie);
  const itemOne = await createItem("recipe_item_one", "Recipe item one");
  const itemTwo = await createItem("recipe_item_two", "Recipe item two");
  check(itemOne.response.status === 201 && itemTwo.response.status === 201, "Recipe inventory items were not created");

  const service = await request("/api/services", json({
    name: `Service recipe smoke ${Date.now()}`,
    group: "Smoke",
    basePrice: 1000,
    durationMinutes: 30,
    branchPrices: [],
    allowedDoctorIds: [],
    requiredResourceIds: [],
    appointmentReasonIds: [],
  }), ownerCookie);
  check(service.response.status === 201, `Recipe service was not created: ${JSON.stringify(service.body)}`);

  const recipeBody = {
    serviceId: service.body.id,
    clinicId: 999999,
    note: "Initial recipe",
    lines: [{
      itemId: itemOne.body.id,
      quantity: 1,
      isRequired: true,
      allowSubstitution: false,
      note: "Primary consumable",
    }],
  };
  const foreignServiceRecipe = await request("/api/inventory/service-recipes", json({
    ...recipeBody,
    serviceId: foreignService.lastID,
  }), ownerCookie);
  check(foreignServiceRecipe.response.status === 404, "Recipe accepted a service from another tenant");
  const foreignItemRecipe = await request("/api/inventory/service-recipes", json({
    ...recipeBody,
    lines: [{ ...recipeBody.lines[0], itemId: "foreign-item" }],
  }), ownerCookie);
  check(foreignItemRecipe.response.status === 404, "Recipe accepted a missing or foreign item");
  const duplicateItemRecipe = await request("/api/inventory/service-recipes", json({
    ...recipeBody,
    lines: [recipeBody.lines[0], { ...recipeBody.lines[0], quantity: 2 }],
  }), ownerCookie);
  check(duplicateItemRecipe.response.status === 400, "Recipe accepted a duplicate item");

  const draft = await request("/api/inventory/service-recipes", json(recipeBody), ownerCookie);
  check(
    draft.response.status === 201 && draft.body.status === "draft" && draft.body.version === 1,
    `Recipe draft create failed: ${JSON.stringify(draft.body)}`,
  );
  const duplicateDraft = await request("/api/inventory/service-recipes", json(recipeBody), ownerCookie);
  check(duplicateDraft.response.status === 409, "A second draft was created for the same service");
  const viewerBeforePublish = await request("/api/inventory/service-recipes", {}, doctorCookie);
  check(
    viewerBeforePublish.response.ok && !viewerBeforePublish.body.items.some((entry) => entry.status === "draft"),
    "Viewer received a draft recipe",
  );
  const viewerWrite = await request(
    `/api/inventory/service-recipes/${draft.body.id}/publish`,
    json({}),
    doctorCookie,
  );
  check(viewerWrite.response.status === 403, "Read-only recipe viewer published a draft");

  const updated = await request(`/api/inventory/service-recipes/${draft.body.id}`, json({
    note: "Reviewed recipe",
    lines: [{
      itemId: itemOne.body.id,
      quantity: 2,
      isRequired: true,
      allowSubstitution: true,
      note: "Reviewed consumable",
    }],
  }, "PUT"), ownerCookie);
  check(updated.response.ok, `Recipe draft update failed: ${JSON.stringify(updated.body)}`);
  const publishedOne = await request(`/api/inventory/service-recipes/${draft.body.id}/publish`, json({}), ownerCookie);
  check(publishedOne.response.ok && publishedOne.body.status === "published", "Recipe v1 publish failed");
  const publishedList = await request("/api/inventory/service-recipes", {}, doctorCookie);
  const viewerRecipe = publishedList.body.items.find((entry) => entry.id === draft.body.id);
  check(
    publishedList.response.ok &&
      viewerRecipe?.version === 1 &&
      viewerRecipe.lines[0].quantity === 2 &&
      viewerRecipe.lines[0].allowSubstitution &&
      !Object.hasOwn(viewerRecipe, "clinicId"),
    `Published viewer DTO is incomplete or unsafe: ${JSON.stringify(publishedList.body)}`,
  );
  const immutableApiUpdate = await request(`/api/inventory/service-recipes/${draft.body.id}`, json({
    lines: [{ itemId: itemOne.body.id, quantity: 99 }],
  }, "PUT"), ownerCookie);
  check(immutableApiUpdate.response.status === 409, "Published recipe was changed through the API");

  const draftTwo = await request("/api/inventory/service-recipes", json({
    serviceId: service.body.id,
    note: "Second version",
    lines: [{
      itemId: itemTwo.body.id,
      quantity: 3,
      isRequired: false,
      allowSubstitution: false,
      note: "",
    }],
  }), ownerCookie);
  check(draftTwo.response.status === 201 && draftTwo.body.version === 2, "Recipe v2 draft was not versioned");
  const publishedTwo = await request(`/api/inventory/service-recipes/${draftTwo.body.id}/publish`, json({}), ownerCookie);
  check(
    publishedTwo.response.ok && publishedTwo.body.supersededRecipeId === draft.body.id,
    "Recipe v2 did not supersede v1",
  );
  const ownerHistory = await request("/api/inventory/service-recipes?includeDraft=true&limit=100", {}, ownerCookie);
  const versionOne = ownerHistory.body.items.find((entry) => entry.id === draft.body.id);
  const versionTwo = ownerHistory.body.items.find((entry) => entry.id === draftTwo.body.id);
  check(
    versionOne?.status === "deactivated" && versionTwo?.status === "published",
    "Recipe version lifecycle history is incorrect",
  );
  const viewerCurrent = await request("/api/inventory/service-recipes", {}, doctorCookie);
  const viewerForService = viewerCurrent.body.items.filter((entry) => entry.serviceId === Number(service.body.id));
  check(
    viewerForService.length === 1 && viewerForService[0].id === draftTwo.body.id,
    "Viewer did not receive only the current published recipe",
  );
  const viewerHistory = await request("/api/inventory/service-recipes?status=deactivated", {}, doctorCookie);
  check(
    viewerHistory.body.items.some((entry) => entry.id === draft.body.id),
    "Viewer cannot read deactivated recipe history",
  );

  const missingReason = await request(
    `/api/inventory/service-recipes/${draftTwo.body.id}/deactivate`,
    json({}),
    ownerCookie,
  );
  check(missingReason.response.status === 400, "Recipe deactivation accepted an empty reason");
  const deactivated = await request(
    `/api/inventory/service-recipes/${draftTwo.body.id}/deactivate`,
    json({ reason: "Smoke lifecycle complete" }),
    ownerCookie,
  );
  check(deactivated.response.ok && deactivated.body.status === "deactivated", "Recipe deactivation failed");

  const verifyDb = await open({ filename: databasePath, driver: sqlite3.Database });
  let lineUpdateRejected = false;
  let recipeDeleteRejected = false;
  try {
    await verifyDb.run(
      "UPDATE inventory_service_recipe_lines SET quantity=99 WHERE recipe_id=?",
      [draft.body.id],
    );
  } catch (error) {
    lineUpdateRejected = /immutable/.test(String(error.message));
  }
  try {
    await verifyDb.run("DELETE FROM inventory_service_recipes WHERE id=?", [draft.body.id]);
  } catch (error) {
    recipeDeleteRejected = /immutable/.test(String(error.message));
  }
  const auditEvents = await verifyDb.all(
    "SELECT action,payload FROM audit_log WHERE entity_type='inventory_service_recipe' ORDER BY id",
  );
  const ownerRecipe = await verifyDb.get(
    "SELECT clinic_id FROM inventory_service_recipes WHERE id=?",
    [draft.body.id],
  );
  await verifyDb.close();
  check(lineUpdateRejected && recipeDeleteRejected, "SQLite triggers did not protect published recipe history");
  check(ownerRecipe.clinic_id === ownerClinic.clinic_id, "Body clinicId overrode the recipe tenant");
  check(
    ["create_draft", "update_draft", "publish", "deactivate"].every((action) =>
      auditEvents.some((event) => event.action === action)),
    "Recipe lifecycle audit is incomplete",
  );

  console.log(JSON.stringify({ ok: true, checks }));
} catch (error) {
  testFailure = error;
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  if (!testFailure) {
    await rm(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}
if (testFailure) throw testFailure;
