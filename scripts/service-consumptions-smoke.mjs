import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-service-consumptions-smoke-"));
const databasePath = path.join(tempDir, "database.sqlite");
await copyFile(
  process.env.SERVICE_CONSUMPTIONS_SMOKE_DATABASE || path.join(root, "database.sqlite"),
  databasePath,
);
const port = 5126;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

async function waitForServer() {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    try {
      if ((await fetch(`${baseUrl}/api/settings`)).ok) return;
    } catch {
      // Startup is still in progress.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Service consumption server did not start. ${stderr}`);
}

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}

const json = (body, method = "POST", headers = {}) => ({
  method,
  headers: { "Content-Type": "application/json", ...headers },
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
let failure = null;
function check(condition, message) {
  checks += 1;
  if (!condition) throw new Error(message);
}

try {
  await waitForServer();
  check(
    (await request("/api/inventory/service-consumptions")).response.status === 401,
    "Anonymous consumption list was not rejected",
  );
  const owner = await login("owner", "owner123");
  const doctor = await login("anna@ibolit.ru", "doctor123");
  const setup = await open({ filename: databasePath, driver: sqlite3.Database });
  const doctorRole = await setup.get(
    `SELECT cr.id FROM clinic_roles cr
     JOIN membership_role_assignments a ON a.role_id=cr.id
     JOIN memberships m ON m.id=a.membership_id
     JOIN accounts ac ON ac.id=m.account_id
     WHERE lower(ac.email)='anna@ibolit.ru' AND cr.code='doctor'`,
  );
  for (const permission of ["billing.services.view", "billing.invoices.view"]) {
    await setup.run(
      "INSERT OR IGNORE INTO role_permissions(role_id,permission) VALUES (?,?)",
      [doctorRole.id, permission],
    );
  }
  await setup.close();

  const inventoryOptions = await request("/api/inventory/options", {}, owner);
  const appointmentOptions = await request("/api/appointments/options", {}, owner);
  const branch = appointmentOptions.body.branches[0];
  const client = appointmentOptions.body.clients.find((entry) => entry.pets.length);
  const pet = client.pets[0];
  const doctorOption = appointmentOptions.body.doctors[0];
  const category = inventoryOptions.body.categories.find((entry) => entry.status === "active");
  const unit = inventoryOptions.body.units.find((entry) => entry.code === "piece")
    || inventoryOptions.body.units.find((entry) => entry.status === "active");
  const warehouse = await request("/api/inventory/warehouses", json({
    code: "service_consumption_smoke",
    name: "Склад списаний услуг",
    branchId: branch.id,
    responsibleMembershipIds: [inventoryOptions.body.memberships[0].id],
  }), owner);
  check(warehouse.response.status === 201, `Consumption warehouse create failed: ${JSON.stringify(warehouse.body)}`);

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
  }), owner);
  const primary = await createItem("consumption_primary", "Основной расходник");
  const substitute = await createItem("consumption_substitute", "Расходник-замена");
  const optional = await createItem("consumption_optional", "Необязательный расходник");
  check(
    [primary, substitute, optional].every((entry) => entry.response.status === 201),
    "Consumption items were not created",
  );
  for (const opening of [
    { itemId: primary.body.id, quantity: 2, unitCost: 10, batchNumber: "PRIMARY-FEFO", expiresAt: "2098-01-01" },
    { itemId: primary.body.id, quantity: 10, unitCost: 20, batchNumber: "PRIMARY-FIFO", expiresAt: "2099-01-01" },
    { itemId: substitute.body.id, quantity: 10, unitCost: 7, batchNumber: "SUBSTITUTE", expiresAt: "2098-06-01" },
  ]) {
    const result = await request("/api/inventory/opening-balances", json({
      warehouseId: warehouse.body.id,
      ...opening,
    }), owner);
    check(result.response.status === 201, `Consumption opening balance failed: ${JSON.stringify(result.body)}`);
  }

  const service = await request("/api/services", json({
    name: `Service consumption ${Date.now()}`,
    group: "Smoke",
    basePrice: 100,
    durationMinutes: 30,
    branchPrices: [{ branchId: branch.id, price: 100 }],
    allowedDoctorIds: [],
    requiredResourceIds: [],
    appointmentReasonIds: [],
  }), owner);
  check(service.response.status === 201, "Consumption service was not created");
  const recipe = await request("/api/inventory/service-recipes", json({
    serviceId: service.body.id,
    note: "Consumption smoke recipe",
    lines: [
      {
        itemId: primary.body.id,
        quantity: 2,
        isRequired: true,
        allowSubstitution: true,
      },
      {
        itemId: optional.body.id,
        quantity: 1,
        isRequired: false,
        allowSubstitution: false,
      },
    ],
  }), owner);
  check(recipe.response.status === 201, "Consumption recipe draft was not created");
  check(
    (await request(`/api/inventory/service-recipes/${recipe.body.id}/publish`, { method: "POST" }, owner)).response.ok,
    "Consumption recipe was not published",
  );
  const recipeList = await request("/api/inventory/service-recipes?includeDraft=true&limit=100", {}, owner);
  const publishedRecipe = recipeList.body.items.find((entry) => entry.id === recipe.body.id);
  const primaryRecipeLine = publishedRecipe.lines.find((line) => line.itemId === primary.body.id);

  async function createInvoice(quantity = 1) {
    return request("/api/billing/invoices", json({
      branchId: branch.id,
      clientId: client.id,
      petId: pet.id,
      doctorId: doctorOption.id,
      items: [{
        itemType: "service",
        referenceId: service.body.id,
        name: "Service consumption",
        quantity,
        unitPrice: 100,
      }],
      notes: "Consumption smoke",
    }), owner);
  }

  const invoice = await createInvoice(2);
  check(invoice.response.status === 201 && invoice.body.amount === 200, "Consumption invoice was not created");
  const missingSource = await request("/api/inventory/service-consumptions/preview", json({
    sourceType: "invoice",
    sourceId: 999999999,
    warehouseId: warehouse.body.id,
  }), owner);
  check(missingSource.response.status === 404, "Missing or foreign source was exposed");
  const preview = await request("/api/inventory/service-consumptions/preview", json({
    sourceType: "invoice",
    sourceId: invoice.body.id,
    warehouseId: warehouse.body.id,
  }), owner);
  check(
    preview.response.ok && preview.body.sufficient && preview.body.occurrences.length === 1,
    `Consumption preview failed: ${JSON.stringify(preview.body)}`,
  );
  check(
    preview.body.totals.revenue === 200
      && preview.body.totals.cost === 60
      && preview.body.totals.margin === 140,
    `Actual batch cost/margin is incorrect: ${JSON.stringify(preview.body.totals)}`,
  );
  check(
    preview.body.occurrences[0].lines[0].allocations.map((entry) => entry.batchNumber).join(",")
      === "PRIMARY-FEFO,PRIMARY-FIFO",
    "Consumption preview did not use FEFO batches",
  );
  check(
    preview.body.sufficient
      && preview.body.warnings.some((warning) => warning.includes("Необязательная")),
    "Optional shortage was not exposed as a non-blocking warning",
  );
  const viewerPreview = await request("/api/inventory/service-consumptions/preview", json({
    sourceType: "invoice",
    sourceId: invoice.body.id,
    warehouseId: warehouse.body.id,
  }), doctor);
  check(viewerPreview.response.ok && viewerPreview.body.totals.cost === 60, "Viewer cannot read consumption preview");
  const viewerPost = await request("/api/inventory/service-consumptions", json({
    sourceType: "invoice",
    sourceId: invoice.body.id,
    warehouseId: warehouse.body.id,
  }), doctor);
  check(viewerPost.response.status === 403, "Viewer posted a service consumption");

  const substitutedPreview = await request("/api/inventory/service-consumptions/preview", json({
    sourceType: "invoice",
    sourceId: invoice.body.id,
    warehouseId: warehouse.body.id,
    substitutions: { [primaryRecipeLine.id]: substitute.body.id },
  }), owner);
  check(
    substitutedPreview.response.ok
      && substitutedPreview.body.totals.cost === 28
      && substitutedPreview.body.totals.margin === 172
      && substitutedPreview.body.occurrences[0].lines[0].item.substituted,
    `Explicit substitution preview failed: ${JSON.stringify(substitutedPreview.body)}`,
  );
  const posted = await request("/api/inventory/service-consumptions", json({
    sourceType: "invoice",
    sourceId: invoice.body.id,
    warehouseId: warehouse.body.id,
    substitutions: { [primaryRecipeLine.id]: substitute.body.id },
    idempotencyKey: "consumption-smoke-manual",
  }), owner);
  check(
    posted.response.status === 201 && posted.body.status === "posted" && posted.body.movementIds.length === 1,
    `Consumption post failed: ${JSON.stringify(posted.body)}`,
  );
  const replayed = await request("/api/inventory/service-consumptions", json({
    sourceType: "invoice",
    sourceId: invoice.body.id,
    warehouseId: warehouse.body.id,
    idempotencyKey: "different-key-same-source",
  }), owner);
  check(replayed.response.ok && replayed.body.replayed, "Consumption source was posted twice");
  const consumptions = await request("/api/inventory/service-consumptions?limit=100", {}, owner);
  const listed = consumptions.body.items.find((entry) => entry.id === posted.body.id);
  check(
    listed?.totalCost === 28
      && listed.totalMargin === 172
      && listed.occurrences[0].lines[0].substituted
      && listed.occurrences[0].lines[0].allocations[0].unitCost === 7,
    `Consumption read model lost batch economics: ${JSON.stringify(listed)}`,
  );
  const genericReverse = await request(
    `/api/inventory/movements/${listed.occurrences[0].lines[0].allocations[0].movementId}/reverse`,
    json({ reason: "Forbidden partial reversal" }),
    owner,
  );
  check(genericReverse.response.status === 409, "Consumption movement allowed a partial generic reversal");
  const invoiceDetail = await request(`/api/billing/invoices/${invoice.body.id}`, {}, owner);
  check(
    invoiceDetail.body.inventoryConsumption.totalCost === 28
      && invoiceDetail.body.inventoryConsumption.totalMargin === 172,
    "Invoice detail did not expose actual consumption margin",
  );
  const reversed = await request(
    `/api/inventory/service-consumptions/${posted.body.id}/reverse`,
    json({ reason: "Материалы возвращены" }),
    owner,
  );
  check(reversed.response.ok && reversed.body.movementIds.length === 1, "Consumption reversal failed");
  const repeatedReversal = await request(
    `/api/inventory/service-consumptions/${posted.body.id}/reverse`,
    json({ reason: "Retry" }),
    owner,
  );
  check(repeatedReversal.body.replayed, "Consumption reversal was not idempotent");

  const reservedInvoice = await createInvoice(1);
  const reservation = await request("/api/inventory/reservations", json({
    sourceType: "order",
    sourceId: reservedInvoice.body.id,
    warehouseId: warehouse.body.id,
    lines: [{ itemId: primary.body.id, quantity: 2 }],
    note: "Consumption own reservation",
  }), owner);
  check(reservation.response.status === 201, "Own source reservation was not created");
  const reservedPreview = await request("/api/inventory/service-consumptions/preview", json({
    sourceType: "invoice",
    sourceId: reservedInvoice.body.id,
    warehouseId: warehouse.body.id,
  }), owner);
  check(
    reservedPreview.response.ok
      && reservedPreview.body.reservation?.id === reservation.body.id
      && reservedPreview.body.occurrences[0].lines[0].allocations[0].ownReservedQuantity > 0,
    "Own reservation was not available to source consumption",
  );
  const issued = await request(
    `/api/billing/invoices/${reservedInvoice.body.id}/issue`,
    json({ warehouseId: warehouse.body.id }, "POST", { "Idempotency-Key": "consumption-issue-smoke" }),
    owner,
  );
  check(
    issued.response.ok && issued.body.consumption.status === "posted",
    `Invoice issue did not auto-post consumption: ${JSON.stringify(issued.body)}`,
  );
  const reservationAfterIssue = await request("/api/inventory/reservations?status=released&limit=100", {}, owner);
  check(
    reservationAfterIssue.body.items.some((entry) =>
      entry.id === reservation.body.id
      && entry.releaseReason.includes("Автоматически")),
    "Own reservation was not released after consumption",
  );
  const cancelled = await request(
    `/api/billing/invoices/${reservedInvoice.body.id}/cancel`,
    json({ note: "Отмена услуги с возвратом материалов" }),
    owner,
  );
  check(
    cancelled.response.ok && cancelled.body.consumptionReversal.movementIds.length > 0,
    "Invoice cancellation did not reverse consumption",
  );

  const insufficientInvoice = await createInvoice(10);
  const insufficientIssue = await request(
    `/api/billing/invoices/${insufficientInvoice.body.id}/issue`,
    json({ warehouseId: warehouse.body.id }),
    owner,
  );
  check(insufficientIssue.response.status === 409, "Required material shortage did not block invoice issue");
  const insufficientDetail = await request(`/api/billing/invoices/${insufficientInvoice.body.id}`, {}, owner);
  check(
    insufficientDetail.body.invoice.status === "draft"
      && insufficientDetail.body.inventoryConsumption.items.length === 0,
    "Failed issue partially changed invoice or consumption state",
  );
  const competingInvoice = await request("/api/billing/invoices", json({
    branchId: branch.id,
    clientId: client.id,
    petId: pet.id,
    doctorId: doctorOption.id,
    items: [
      {
        itemType: "service",
        referenceId: service.body.id,
        name: "Service consumption A",
        quantity: 4,
        unitPrice: 100,
      },
      {
        itemType: "service",
        referenceId: service.body.id,
        name: "Service consumption B",
        quantity: 4,
        unitPrice: 100,
      },
    ],
  }), owner);
  const competingPreview = await request("/api/inventory/service-consumptions/preview", json({
    sourceType: "invoice",
    sourceId: competingInvoice.body.id,
    warehouseId: warehouse.body.id,
  }), owner);
  check(
    competingPreview.response.ok
      && !competingPreview.body.sufficient
      && competingPreview.body.occurrences.length === 2,
    "Preview overbooked the same batches between service occurrences",
  );

  const vaccine = await request("/api/vaccines", json({
    name: `Consumption vaccine ${Date.now()}`,
    manufacturer: "Smoke",
    species: "Собаки",
    disease: "Smoke",
    defaultScheme: "Once",
    defaultIntervalDays: 365,
    serviceId: service.body.id,
  }), owner);
  check(vaccine.response.status === 201, "Vaccination service catalog entry was not created");
  const vaccination = await request("/api/vaccinations", json({
    vaccineId: vaccine.body.id,
    petId: pet.id,
    doctorId: doctorOption.id,
    administeredAt: new Date().toISOString(),
    dose: "1",
    warehouseId: warehouse.body.id,
  }), owner);
  check(
    vaccination.response.status === 201 && vaccination.body.consumption.status === "posted",
    `Vaccination did not auto-post consumption: ${JSON.stringify(vaccination.body)}`,
  );
  const vaccinationCancel = await request(
    `/api/vaccinations/${vaccination.body.id}/cancel`,
    json({ reason: "Ошибочная запись вакцинации" }),
    owner,
  );
  check(
    vaccinationCancel.response.ok && vaccinationCancel.body.reversal.movementIds.length > 0,
    "Vaccination cancellation did not reverse consumption",
  );

  const medicalInvoice = await createInvoice(1);
  const medicalSetup = await open({ filename: databasePath, driver: sqlite3.Database });
  const clinic = await medicalSetup.get("SELECT id FROM clinics WHERE subdomain=(SELECT subdomain FROM memberships WHERE username='owner' LIMIT 1)");
  const ownerAccount = await medicalSetup.get("SELECT account_id FROM memberships WHERE clinic_id=? AND username='owner'", clinic.id);
  const episode = await medicalSetup.get(
    "SELECT id,client_id,pet_id FROM clinical_episodes WHERE clinic_id=? AND branch_id=? ORDER BY created_at LIMIT 1",
    clinic.id,
    branch.id,
  );
  check(Boolean(episode), "Medical adapter smoke requires a seeded clinical episode");
  let record = await medicalSetup.get("SELECT id FROM medical_records WHERE clinic_id=? AND episode_id=? ORDER BY id DESC LIMIT 1", clinic.id, episode.id);
  if (!record) {
    const createdRecord = await medicalSetup.run(
      "INSERT INTO medical_records(clinic_id,client_id,pet_id,doctor_name,status,author_account_id,episode_id) VALUES (?,?,?,'Smoke','draft',?,?)",
      clinic.id,
      episode.client_id,
      episode.pet_id,
      ownerAccount.account_id,
      episode.id,
    );
    record = { id: createdRecord.lastID };
  }
  const invoiceItem = await medicalSetup.get(
    "SELECT id FROM clinic_invoice_items WHERE invoice_id=? AND item_type='service'",
    medicalInvoice.body.id,
  );
  const occurrence = await medicalSetup.run(
    `INSERT INTO clinical_episode_services
     (clinic_id,episode_id,medical_record_id,service_id,invoice_id,invoice_item_id,quantity,unit_price,total,
      service_name_snapshot,idempotency_key,created_by_account_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    clinic.id,
    episode.id,
    record.id,
    service.body.id,
    medicalInvoice.body.id,
    invoiceItem.id,
    1,
    100,
    100,
    "Service consumption",
    `medical-consumption-${Date.now()}`,
    ownerAccount.account_id,
  );
  await medicalSetup.run(
    "UPDATE medical_records SET status='completed',completed_at=CURRENT_TIMESTAMP WHERE id=?",
    record.id,
  );
  await medicalSetup.close();
  const medicalPreview = await request("/api/inventory/service-consumptions/preview", json({
    sourceType: "medical_record",
    sourceId: record.id,
    warehouseId: warehouse.body.id,
  }), owner);
  check(
    medicalPreview.response.ok
      && medicalPreview.body.occurrences.some((entry) => entry.occurrenceId === String(occurrence.lastID)),
    `Medical record source did not resolve performed service: ${JSON.stringify(medicalPreview.body)}`,
  );
  const medicalPost = await request("/api/inventory/service-consumptions", json({
    sourceType: "medical_record",
    sourceId: record.id,
    warehouseId: warehouse.body.id,
  }), owner);
  check(medicalPost.response.status === 201, "Medical record consumption was not posted");
  const medicalInvoiceIssue = await request(
    `/api/billing/invoices/${medicalInvoice.body.id}/issue`,
    json({ warehouseId: warehouse.body.id }),
    owner,
  );
  check(
    medicalInvoiceIssue.response.ok && medicalInvoiceIssue.body.consumption.status === "skipped",
    "Canonical clinical service occurrence was consumed twice through invoice adapter",
  );

  const immutableDb = await open({ filename: databasePath, driver: sqlite3.Database });
  let lineImmutable = false;
  try {
    await immutableDb.run(
      "UPDATE inventory_service_consumption_lines SET consumed_quantity=999 WHERE consumption_id=?",
      medicalPost.body.id,
    );
  } catch {
    lineImmutable = true;
  }
  check(lineImmutable, "SQLite allowed consumption line mutation");
  let documentDeleteBlocked = false;
  try {
    await immutableDb.run(
      "DELETE FROM inventory_service_consumptions WHERE id=?",
      medicalPost.body.id,
    );
  } catch {
    documentDeleteBlocked = true;
  }
  check(documentDeleteBlocked, "SQLite allowed consumption document deletion");
  const auditRows = await immutableDb.get(
    "SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type='inventory_service_consumption' AND action IN ('post','reverse')",
    clinic.id,
  );
  check(auditRows.count >= 6, "Consumption lifecycle audit is incomplete");
  await immutableDb.run(
    "DELETE FROM role_permissions WHERE role_id=? AND permission='inventory.view'",
    doctorRole.id,
  );
  await immutableDb.close();
  const hiddenEconomics = await request(`/api/billing/invoices/${invoice.body.id}`, {}, doctor);
  check(
    hiddenEconomics.response.ok && hiddenEconomics.body.inventoryConsumption === null,
    "Invoice DTO leaked inventory economics without inventory.view",
  );

  console.log(JSON.stringify({ ok: true, checks }));
} catch (error) {
  failure = error;
  console.error(error.stack || error.message);
  if (stderr) console.error(stderr);
} finally {
  server.kill("SIGTERM");
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 3000);
    server.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  if (!failure) {
    await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } else {
    console.error(`Preserved failed smoke directory: ${tempDir}`);
  }
}

if (failure) process.exit(1);
