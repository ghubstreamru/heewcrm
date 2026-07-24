import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-inventory-smoke-"));
const databasePath = path.join(tempDir, "database.sqlite");
const sourceDatabase = process.env.INVENTORY_SMOKE_DATABASE || path.join(projectRoot, "database.sqlite");
const port = 5124;
const baseUrl = `http://127.0.0.1:${port}`;
await copyFile(sourceDatabase, databasePath);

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
  throw new Error(`Inventory test server did not start. ${stderr}`);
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
function check(condition, message) {
  checks += 1;
  if (!condition) throw new Error(message);
}

try {
  await waitForServer();
  const anonymous = await request("/api/inventory/options");
  check(anonymous.response.status === 401, "Anonymous inventory read was not rejected");

  const ownerCookie = await login("owner", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");
  const ownerOptions = await request("/api/inventory/options", {}, ownerCookie);
  check(ownerOptions.response.ok, `Owner options failed: ${JSON.stringify(ownerOptions.body)}`);
  check(ownerOptions.body.categories.length > 0 && ownerOptions.body.units.length >= 5 && ownerOptions.body.warehouses.length > 0, "Inventory defaults are missing");
  const doctorOptions = await request("/api/inventory/options", {}, doctorCookie);
  check(doctorOptions.response.ok, "Inventory viewer cannot read options");
  const doctorWrite = await request("/api/inventory/categories", json({ code: "forbidden", name: "Forbidden" }), doctorCookie);
  check(doctorWrite.response.status === 403, "Inventory viewer created a category");

  const category = await request("/api/inventory/categories", json({
    code: "vaccines_smoke",
    name: "Вакцины smoke",
    depletionStrategy: "fefo",
    clinicId: 999999,
  }), ownerCookie);
  check(category.response.status === 201, `Category create failed: ${JSON.stringify(category.body)}`);
  const unit = await request("/api/inventory/units", json({
    code: "vial_smoke",
    name: "Флакон smoke",
    symbol: "фл",
    precision: 0,
  }), ownerCookie);
  check(unit.response.status === 201, `Unit create failed: ${JSON.stringify(unit.body)}`);
  const supplier = await request("/api/inventory/suppliers", json({
    code: "supplier_smoke",
    name: "Поставщик smoke",
    taxId: "7700000000",
    phone: "+70000000000",
  }), ownerCookie);
  check(supplier.response.status === 201, `Supplier create failed: ${JSON.stringify(supplier.body)}`);

  const invalidBranch = await request("/api/inventory/warehouses", json({
    code: "foreign_branch",
    name: "Чужой филиал",
    branchId: 999999,
  }), ownerCookie);
  check(invalidBranch.response.status === 404, "Warehouse accepted an unavailable branch");
  const warehouse = await request("/api/inventory/warehouses", json({
    code: "cold_smoke",
    name: "Холодильник smoke",
    branchId: ownerOptions.body.branches[0]?.id || null,
    responsibleMembershipIds: [ownerOptions.body.memberships[0].id],
  }), ownerCookie);
  check(warehouse.response.status === 201, `Warehouse create failed: ${JSON.stringify(warehouse.body)}`);
  const destinationWarehouse = await request("/api/inventory/warehouses", json({
    code: "transfer_target_smoke",
    name: "Склад назначения smoke",
    branchId: ownerOptions.body.branches[0]?.id || null,
    responsibleMembershipIds: [ownerOptions.body.memberships[0].id],
  }), ownerCookie);
  check(destinationWarehouse.response.status === 201, `Destination warehouse create failed: ${JSON.stringify(destinationWarehouse.body)}`);

  const item = await request("/api/inventory/items", json({
    code: "nobivac_smoke",
    name: "Nobivac smoke",
    categoryId: category.body.id,
    barcode: "4600000000001",
    storageUnitId: unit.body.id,
    saleUnitId: unit.body.id,
    saleToStorageFactor: 1,
    taxRate: 10,
    trackBatches: true,
    trackSerials: false,
    minStock: 5,
    clinicId: 999999,
  }), ownerCookie);
  check(item.response.status === 201, `Item create failed: ${JSON.stringify(item.body)}`);

  const allocationItem = await request("/api/inventory/items", json({
    code: "allocation_smoke",
    name: "Allocation smoke",
    categoryId: category.body.id,
    storageUnitId: unit.body.id,
    saleUnitId: unit.body.id,
    saleToStorageFactor: 1,
    taxRate: 10,
    trackBatches: true,
    minStock: 0,
  }), ownerCookie);
  check(allocationItem.response.status === 201, "Allocation preview item create failed");
  for (const balance of [
    { quantity: 2, batchNumber: "FIFO-FIRST", expiresAt: "2099-12-31" },
    { quantity: 4, batchNumber: "FEFO-FIRST", expiresAt: "2098-12-31" },
    { quantity: 20, batchNumber: "EXPIRED", expiresAt: "2020-01-01" },
  ]) {
    const created = await request("/api/inventory/opening-balances", json({
      itemId: allocationItem.body.id,
      warehouseId: warehouse.body.id,
      unitCost: 10,
      ...balance,
    }), ownerCookie);
    check(created.response.status === 201, `Allocation batch create failed: ${JSON.stringify(created.body)}`);
  }
  const fefoPreview = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${warehouse.body.id}&quantity=5`,
    {},
    doctorCookie,
  );
  check(fefoPreview.response.ok && fefoPreview.body.strategy === "fefo", "Inventory viewer cannot preview FEFO allocation");
  check(
    fefoPreview.body.allocations.length === 2 &&
      fefoPreview.body.allocations[0].batchNumber === "FEFO-FIRST" &&
      fefoPreview.body.allocations[0].quantity === 4 &&
      fefoPreview.body.allocations[1].batchNumber === "FIFO-FIRST" &&
      fefoPreview.body.allocations[1].quantity === 1,
    `FEFO allocation order is incorrect: ${JSON.stringify(fefoPreview.body)}`,
  );
  check(!fefoPreview.body.allocations.some((entry) => entry.batchNumber === "EXPIRED"), "Expired batch was offered for depletion");
  const doctorStrategyWrite = await request(
    `/api/inventory/categories/${category.body.id}/depletion-strategy`,
    json({ depletionStrategy: "fifo" }, "PATCH"),
    doctorCookie,
  );
  check(doctorStrategyWrite.response.status === 403, "Inventory viewer changed the depletion strategy");
  const invalidStrategy = await request(
    `/api/inventory/categories/${category.body.id}/depletion-strategy`,
    json({ depletionStrategy: "lifo" }, "PATCH"),
    ownerCookie,
  );
  check(invalidStrategy.response.status === 400, "Invalid depletion strategy was accepted");
  const strategyUpdate = await request(
    `/api/inventory/categories/${category.body.id}/depletion-strategy`,
    json({ depletionStrategy: "fifo" }, "PATCH"),
    ownerCookie,
  );
  check(strategyUpdate.response.ok && strategyUpdate.body.depletionStrategy === "fifo", "FIFO strategy update failed");
  const fifoPreview = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${warehouse.body.id}&quantity=7`,
    {},
    ownerCookie,
  );
  const fifoKeys = fifoPreview.body.allocations.map((entry) => `${entry.receivedAt}|${entry.batchId}`);
  check(
    fifoPreview.response.ok &&
      fifoPreview.body.strategy === "fifo" &&
      fifoKeys.join("\n") === [...fifoKeys].sort().join("\n") &&
      fifoPreview.body.allocatedQuantity === 6 &&
      fifoPreview.body.shortageQuantity === 1 &&
      fifoPreview.body.sufficient === false,
    `FIFO allocation or shortage is incorrect: ${JSON.stringify(fifoPreview.body)}`,
  );
  const doctorReservationSources = await request(
    "/api/inventory/reservation-sources?type=appointment",
    {},
    doctorCookie,
  );
  check(doctorReservationSources.response.status === 403, "Inventory viewer listed reservation sources");
  const appointmentSources = await request(
    "/api/inventory/reservation-sources?type=appointment",
    {},
    ownerCookie,
  );
  check(appointmentSources.response.ok && appointmentSources.body.items.length > 0, "Reservation appointment sources are missing");
  const source = appointmentSources.body.items[0];
  const movementCountBeforeReservation = (
    await request(`/api/inventory/movements?itemId=${allocationItem.body.id}`, {}, ownerCookie)
  ).body.items.length;
  const reservation = await request("/api/inventory/reservations", json({
    sourceType: "appointment",
    sourceId: source.id,
    warehouseId: warehouse.body.id,
    note: "Smoke reservation",
    clinicId: 999999,
    lines: [{ itemId: allocationItem.body.id, quantity: 5 }],
  }), ownerCookie);
  check(
    reservation.response.status === 201 && reservation.body.status === "active",
    `Reservation create failed: ${JSON.stringify(reservation.body)}`,
  );
  const duplicateReservation = await request("/api/inventory/reservations", json({
    sourceType: "appointment",
    sourceId: source.id,
    warehouseId: warehouse.body.id,
    lines: [{ itemId: allocationItem.body.id, quantity: 1 }],
  }), ownerCookie);
  check(duplicateReservation.response.status === 409, "Duplicate active reservation was accepted");
  const afterReservationPreview = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${warehouse.body.id}&quantity=2`,
    {},
    ownerCookie,
  );
  check(
    afterReservationPreview.response.ok &&
      afterReservationPreview.body.allocatedQuantity === 1 &&
      afterReservationPreview.body.shortageQuantity === 1 &&
      afterReservationPreview.body.allocations[0].reservedQuantity > 0 &&
      afterReservationPreview.body.allocations[0].onHandQuantity -
        afterReservationPreview.body.allocations[0].reservedQuantity === 1,
    `Active reservation was not subtracted from availability: ${JSON.stringify(afterReservationPreview.body)}`,
  );
  const orderSources = await request("/api/inventory/reservation-sources?type=order", {}, ownerCookie);
  check(orderSources.response.ok && orderSources.body.items.length > 0, "Reservation order sources are missing");
  const overbook = await request("/api/inventory/reservations", json({
    sourceType: "order",
    sourceId: orderSources.body.items[0].id,
    warehouseId: warehouse.body.id,
    lines: [{ itemId: allocationItem.body.id, quantity: 2 }],
  }), ownerCookie);
  check(overbook.response.status === 409, "Reservation overbooked the remaining quantity");
  const reservationList = await request("/api/inventory/reservations?limit=100", {}, doctorCookie);
  const listedReservation = reservationList.body.items?.find((entry) => entry.id === reservation.body.id);
  check(
    reservationList.response.ok &&
      listedReservation?.sourceLabel === `Приём #${source.id}` &&
      listedReservation.lines[0].requestedQuantity === 5 &&
      listedReservation.lines[0].allocations.length === 2,
    `Reservation read DTO is incomplete or unsafe: ${JSON.stringify(reservationList.body)}`,
  );
  const doctorRelease = await request(
    `/api/inventory/reservations/${reservation.body.id}/release`,
    json({ reason: "Forbidden" }),
    doctorCookie,
  );
  check(doctorRelease.response.status === 403, "Inventory viewer released a reservation");
  const released = await request(
    `/api/inventory/reservations/${reservation.body.id}/release`,
    json({ reason: "Smoke appointment changed" }),
    ownerCookie,
  );
  check(released.response.ok && released.body.status === "released" && !released.body.replayed, "Reservation release failed");
  const replayedRelease = await request(
    `/api/inventory/reservations/${reservation.body.id}/release`,
    json({ reason: "Retry" }),
    ownerCookie,
  );
  check(replayedRelease.response.ok && replayedRelease.body.replayed, "Reservation release is not idempotent");
  const afterReleasePreview = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${warehouse.body.id}&quantity=6`,
    {},
    ownerCookie,
  );
  check(afterReleasePreview.response.ok && afterReleasePreview.body.sufficient, "Released quantity did not return to availability");
  const movementCountAfterRelease = (
    await request(`/api/inventory/movements?itemId=${allocationItem.body.id}`, {}, ownerCookie)
  ).body.items.length;
  check(movementCountAfterRelease === movementCountBeforeReservation, "Reservation lifecycle changed the stock ledger");
  const missingOrder = await request("/api/inventory/reservations", json({
    sourceType: "order",
    sourceId: 999999999,
    warehouseId: warehouse.body.id,
    lines: [{ itemId: allocationItem.body.id, quantity: 1 }],
  }), ownerCookie);
  check(missingOrder.response.status === 404, "Reservation accepted a missing or foreign order");
  const missingPreviewItem = await request(
    `/api/inventory/depletion-preview?itemId=missing-item&warehouseId=${warehouse.body.id}&quantity=1`,
    {},
    ownerCookie,
  );
  check(missingPreviewItem.response.status === 404, "Allocation preview leaked a missing or foreign item");

  const missingBatch = await request("/api/inventory/opening-balances", json({
    itemId: item.body.id,
    warehouseId: warehouse.body.id,
    quantity: 2,
    unitCost: 100,
  }), ownerCookie);
  check(missingBatch.response.status === 400, "Batch-tracked item accepted an opening balance without batch");
  const opening = await request("/api/inventory/opening-balances", json({
    itemId: item.body.id,
    warehouseId: warehouse.body.id,
    quantity: 2,
    unitCost: 100,
    batchNumber: "OPEN-1",
    expiresAt: "2027-12-31",
    note: "Smoke opening",
  }), ownerCookie);
  check(opening.response.status === 201, `Opening balance failed: ${JSON.stringify(opening.body)}`);

  const afterOpening = await request("/api/inventory/items?limit=100", {}, ownerCookie);
  const openedItem = afterOpening.body.items.find((entry) => entry.id === item.body.id);
  check(openedItem?.quantity === 2 && openedItem.nearestExpiry === "2027-12-31", "Opening movement did not produce the expected balance");
  const doctorMinStockWrite = await request(
    `/api/inventory/items/${item.body.id}/min-stock`,
    json({ minStock: 6 }, "PATCH"),
    doctorCookie,
  );
  check(doctorMinStockWrite.response.status === 403, "Inventory viewer changed the minimum stock");
  const missingMinStockWrite = await request(
    "/api/inventory/items/foreign-item/min-stock",
    json({ minStock: 6 }, "PATCH"),
    ownerCookie,
  );
  check(missingMinStockWrite.response.status === 404, "Minimum stock update leaked a missing or foreign item");
  const minStockUpdate = await request(
    `/api/inventory/items/${item.body.id}/min-stock`,
    json({ minStock: 6, clinicId: 999999 }, "PATCH"),
    ownerCookie,
  );
  check(minStockUpdate.response.ok && minStockUpdate.body.minStock === 6, "Minimum stock update failed");

  const expectedAt = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const expiringAt = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const expiringOpening = await request("/api/inventory/opening-balances", json({
    itemId: item.body.id,
    warehouseId: warehouse.body.id,
    quantity: 1,
    unitCost: 105,
    batchNumber: "EXPIRY-SOON",
    expiresAt: expiringAt,
  }), ownerCookie);
  check(expiringOpening.response.status === 201, "Expiring batch opening failed");
  const pendingPurchase = await request("/api/inventory/purchases", json({
    supplierId: supplier.body.id,
    warehouseId: warehouse.body.id,
    documentNumber: "SMOKE-EXPECTED-1",
    documentDate: new Date().toISOString().slice(0, 10),
    expectedAt,
    lines: [{
      itemId: item.body.id,
      quantity: 4,
      unitPrice: 120,
      taxRate: 10,
      batchNumber: "EXPECTED-1",
      expiresAt: "2028-12-31",
    }],
  }), ownerCookie);
  check(pendingPurchase.response.status === 201, "Expected purchase draft failed");
  const doctorAlerts = await request("/api/inventory/alerts?limit=100&expiryDays=30", {}, doctorCookie);
  check(
    doctorAlerts.response.ok && !Object.hasOwn(doctorAlerts.body, "clinicId"),
    `Inventory viewer cannot read a tenant-safe alert DTO: ${JSON.stringify(doctorAlerts.body)}`,
  );
  const lowStockAlert = doctorAlerts.body.lowStock.find((entry) => entry.itemId === item.body.id);
  check(
    lowStockAlert?.onHandQuantity === 3 &&
      lowStockAlert.minStock === 6 &&
      lowStockAlert.expectedPurchaseQuantity === 4,
    `Low-stock alert is incorrect: ${JSON.stringify(lowStockAlert)}`,
  );
  check(
    doctorAlerts.body.expectedReceipts.some((entry) =>
      entry.sourceId === pendingPurchase.body.id && entry.expectedAt === expectedAt && entry.quantity === 4),
    "Draft purchase is missing from expected receipts",
  );
  check(
    doctorAlerts.body.expiryAlerts.some((entry) =>
      entry.itemId === item.body.id && entry.expiresAt === expiringAt && entry.quantity === 1),
    "Positive expiring batch is missing from expiry alerts",
  );
  const pendingPurchaseDetail = await request(`/api/inventory/purchases/${pendingPurchase.body.id}`, {}, ownerCookie);
  check(pendingPurchaseDetail.body.purchase.expectedAt === expectedAt, "Expected purchase date was not preserved");

  const purchase = await request("/api/inventory/purchases", json({
    supplierId: supplier.body.id,
    warehouseId: warehouse.body.id,
    documentNumber: "SMOKE-PO-1",
    documentDate: "2026-07-23",
    note: "Smoke purchase",
    lines: [{
      itemId: item.body.id,
      quantity: 3,
      unitPrice: 125,
      taxRate: 10,
      batchNumber: "PO-1",
      expiresAt: "2028-06-30",
    }],
  }), ownerCookie);
  check(purchase.response.status === 201 && purchase.body.status === "draft", `Purchase draft failed: ${JSON.stringify(purchase.body)}`);
  const beforePost = await request("/api/inventory/items?limit=100", {}, ownerCookie);
  check(beforePost.body.items.find((entry) => entry.id === item.body.id)?.quantity === 3, "Draft purchase changed the balance");
  const posted = await request(`/api/inventory/purchases/${purchase.body.id}/post`, { method: "POST" }, ownerCookie);
  check(posted.response.ok && posted.body.movementIds.length === 1, `Purchase posting failed: ${JSON.stringify(posted.body)}`);
  const duplicatePost = await request(`/api/inventory/purchases/${purchase.body.id}/post`, { method: "POST" }, ownerCookie);
  check(duplicatePost.response.status === 409, "Posted purchase was posted twice");
  const afterPost = await request("/api/inventory/items?limit=100", {}, ownerCookie);
  check(afterPost.body.items.find((entry) => entry.id === item.body.id)?.quantity === 6, "Posted purchase did not update the ledger balance");

  const movementList = await request(`/api/inventory/movements?itemId=${item.body.id}`, {}, ownerCookie);
  check(movementList.response.ok && movementList.body.items.length === 3, "Movement history is incomplete");
  const receipt = movementList.body.items.find((entry) => entry.movementType === "receipt");
  const reverse = await request(`/api/inventory/movements/${receipt.id}/reverse`, json({ reason: "Smoke correction" }), ownerCookie);
  check(reverse.response.status === 201, `Movement reversal failed: ${JSON.stringify(reverse.body)}`);
  const duplicateReverse = await request(`/api/inventory/movements/${receipt.id}/reverse`, json({ reason: "Again" }), ownerCookie);
  check(duplicateReverse.response.status === 409, "Movement was reversed twice");
  const afterReverse = await request("/api/inventory/items?limit=100", {}, ownerCookie);
  check(afterReverse.body.items.find((entry) => entry.id === item.body.id)?.quantity === 3, "Reversal did not compensate the receipt");
  const directMutation = await request(`/api/inventory/movements/${opening.body.movementId}`, json({ quantityDelta: 999 }, "PATCH"), ownerCookie);
  check(directMutation.response.status === 404, "Ledger exposed a direct mutation route");

  const serialItem = await request("/api/inventory/items", json({
    code: "device_smoke",
    name: "Прибор smoke",
    categoryId: category.body.id,
    storageUnitId: unit.body.id,
    saleUnitId: unit.body.id,
    saleToStorageFactor: 1,
    taxRate: 20,
    trackSerials: true,
    minStock: 0,
  }), ownerCookie);
  check(serialItem.response.status === 201, "Serial item create failed");
  const serialOpening = {
    itemId: serialItem.body.id,
    warehouseId: warehouse.body.id,
    quantity: 1,
    unitCost: 5000,
    batchNumber: "SERIAL",
    serialNumber: "SN-SMOKE-1",
  };
  check((await request("/api/inventory/opening-balances", json(serialOpening), ownerCookie)).response.status === 201, "Serial opening failed");
  check((await request("/api/inventory/opening-balances", json(serialOpening), ownerCookie)).response.status === 409, "Duplicate serial was accepted");

  const doctorTransferWrite = await request("/api/inventory/transfers", json({
    documentNumber: "FORBIDDEN-TR",
    documentDate: "2026-07-24",
    fromWarehouseId: warehouse.body.id,
    toWarehouseId: destinationWarehouse.body.id,
    lines: [{ itemId: allocationItem.body.id, quantity: 1 }],
  }), doctorCookie);
  check(doctorTransferWrite.response.status === 403, "Inventory viewer created a transfer");
  const sameWarehouseTransfer = await request("/api/inventory/transfers", json({
    documentNumber: "SAME-TR",
    documentDate: "2026-07-24",
    fromWarehouseId: warehouse.body.id,
    toWarehouseId: warehouse.body.id,
    lines: [{ itemId: allocationItem.body.id, quantity: 1 }],
  }), ownerCookie);
  check(sameWarehouseTransfer.response.status === 400, "Transfer accepted the same source and destination warehouse");
  const transfer = await request("/api/inventory/transfers", json({
    documentNumber: "SMOKE-TR-1",
    documentDate: "2026-07-24",
    fromWarehouseId: warehouse.body.id,
    toWarehouseId: destinationWarehouse.body.id,
    note: "Smoke transfer",
    clinicId: 999999,
    lines: [{ itemId: allocationItem.body.id, quantity: 5 }],
  }), ownerCookie);
  check(transfer.response.status === 201 && transfer.body.status === "draft", `Transfer draft failed: ${JSON.stringify(transfer.body)}`);
  const beforeShipSource = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${warehouse.body.id}&quantity=6`,
    {},
    ownerCookie,
  );
  check(beforeShipSource.response.ok && beforeShipSource.body.sufficient, "Transfer draft changed source availability");
  const shipped = await request(`/api/inventory/transfers/${transfer.body.id}/ship`, { method: "POST" }, ownerCookie);
  check(
    shipped.response.ok && shipped.body.status === "shipped" && shipped.body.allocationIds.length === 2 && shipped.body.movementIds.length === 2,
    `Transfer shipment failed: ${JSON.stringify(shipped.body)}`,
  );
  const duplicateShip = await request(`/api/inventory/transfers/${transfer.body.id}/ship`, { method: "POST" }, ownerCookie);
  check(duplicateShip.response.status === 409, "Transfer was shipped twice");
  const afterShipSource = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${warehouse.body.id}&quantity=2`,
    {},
    ownerCookie,
  );
  check(
    afterShipSource.response.ok && afterShipSource.body.allocatedQuantity === 1 && afterShipSource.body.shortageQuantity === 1,
    `Transfer shipment did not reduce source availability: ${JSON.stringify(afterShipSource.body)}`,
  );
  const inTransitDestination = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${destinationWarehouse.body.id}&quantity=1`,
    {},
    ownerCookie,
  );
  check(inTransitDestination.response.ok && !inTransitDestination.body.sufficient, "In-transit stock appeared at destination before receipt");
  const transferList = await request("/api/inventory/transfers?limit=100", {}, doctorCookie);
  const listedTransfer = transferList.body.items?.find((entry) => entry.id === transfer.body.id);
  check(
    transferList.response.ok &&
      listedTransfer?.status === "shipped" &&
      listedTransfer.lines[0].allocations.length === 2 &&
      !Object.hasOwn(listedTransfer, "clinicId"),
    `Transfer viewer DTO is incomplete or unsafe: ${JSON.stringify(transferList.body)}`,
  );
  const transitAlerts = await request("/api/inventory/alerts?limit=100&expiryDays=30", {}, doctorCookie);
  check(
    transitAlerts.body.expectedReceipts.some((entry) =>
      entry.sourceType === "transfer" &&
      entry.sourceId === transfer.body.id &&
      entry.warehouseId === destinationWarehouse.body.id &&
      entry.quantity === 5),
    "Shipped transfer is missing from expected receipts",
  );
  const shipmentMovements = (
    await request(`/api/inventory/movements?itemId=${allocationItem.body.id}&warehouseId=${warehouse.body.id}`, {}, ownerCookie)
  ).body.items.filter((entry) => entry.sourceType === "transfer_shipment");
  const transferReverse = await request(
    `/api/inventory/movements/${shipmentMovements[0].id}/reverse`,
    json({ reason: "Forbidden transfer correction" }),
    ownerCookie,
  );
  check(transferReverse.response.status === 409, "Transfer shipment exposed generic movement reversal");
  const receiptAllocations = listedTransfer.lines[0].allocations.map((allocation, index) => ({
    allocationId: allocation.id,
    receivedQuantity: index === 0 ? allocation.shippedQuantity : Math.max(0, allocation.shippedQuantity - 1),
  }));
  const receiptWithoutReason = await request(
    `/api/inventory/transfers/${transfer.body.id}/receive`,
    json({ allocations: receiptAllocations }),
    ownerCookie,
  );
  check(receiptWithoutReason.response.status === 400, "Transfer discrepancy was accepted without a reason");
  const receiptWithOverage = await request(
    `/api/inventory/transfers/${transfer.body.id}/receive`,
    json({
      allocations: listedTransfer.lines[0].allocations.map((allocation) => ({
        allocationId: allocation.id,
        receivedQuantity: allocation.shippedQuantity + 1,
      })),
      discrepancyReason: "Invalid overage",
    }),
    ownerCookie,
  );
  check(receiptWithOverage.response.status === 409, "Transfer receipt created an overage");
  const received = await request(
    `/api/inventory/transfers/${transfer.body.id}/receive`,
    json({ allocations: receiptAllocations, discrepancyReason: "Smoke transit loss" }),
    ownerCookie,
  );
  check(received.response.ok && received.body.status === "received" && received.body.hasDiscrepancy, `Transfer receipt failed: ${JSON.stringify(received.body)}`);
  const duplicateReceipt = await request(
    `/api/inventory/transfers/${transfer.body.id}/receive`,
    json({ allocations: receiptAllocations, discrepancyReason: "Retry" }),
    ownerCookie,
  );
  check(duplicateReceipt.response.status === 409, "Transfer was received twice");
  const receivedList = await request("/api/inventory/transfers?status=received&limit=100", {}, ownerCookie);
  const receivedTransfer = receivedList.body.items.find((entry) => entry.id === transfer.body.id);
  check(
    receivedTransfer?.hasDiscrepancy &&
      receivedTransfer.discrepancyReason === "Smoke transit loss" &&
      receivedTransfer.lines[0].allocations.some((allocation) => allocation.varianceQuantity < 0),
    "Transfer discrepancy was not preserved in the read model",
  );
  const destinationBalance = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${destinationWarehouse.body.id}&quantity=${receiptAllocations[0].receivedQuantity}`,
    {},
    ownerCookie,
  );
  check(destinationBalance.response.ok && destinationBalance.body.sufficient, "Received transfer stock is unavailable at destination");
  const destinationReservation = await request("/api/inventory/reservations", json({
    sourceType: "order",
    sourceId: orderSources.body.items[0].id,
    warehouseId: destinationWarehouse.body.id,
    lines: [{ itemId: allocationItem.body.id, quantity: 1 }],
  }), ownerCookie);
  check(destinationReservation.response.status === 201, "Destination warehouse could not reserve a received batch");
  const sourceAfterDestinationReservation = await request(
    `/api/inventory/depletion-preview?itemId=${allocationItem.body.id}&warehouseId=${warehouse.body.id}&quantity=1`,
    {},
    ownerCookie,
  );
  check(
    sourceAfterDestinationReservation.response.ok &&
      sourceAfterDestinationReservation.body.sufficient &&
      sourceAfterDestinationReservation.body.allocations[0].reservedQuantity === 0,
    "Destination reservation leaked into source warehouse availability",
  );
  await request(
    `/api/inventory/reservations/${destinationReservation.body.id}/release`,
    json({ reason: "Smoke cleanup" }),
    ownerCookie,
  );
  const cancellableTransfer = await request("/api/inventory/transfers", json({
    documentNumber: "SMOKE-TR-CANCEL",
    documentDate: "2026-07-24",
    fromWarehouseId: warehouse.body.id,
    toWarehouseId: destinationWarehouse.body.id,
    lines: [{ itemId: allocationItem.body.id, quantity: 1 }],
  }), ownerCookie);
  const cancelledTransfer = await request(
    `/api/inventory/transfers/${cancellableTransfer.body.id}/cancel`,
    json({ reason: "Smoke cancellation" }),
    ownerCookie,
  );
  check(cancelledTransfer.response.ok && cancelledTransfer.body.status === "cancelled", "Transfer draft cancellation failed");
  const shipCancelled = await request(`/api/inventory/transfers/${cancellableTransfer.body.id}/ship`, { method: "POST" }, ownerCookie);
  check(shipCancelled.response.status === 409, "Cancelled transfer was shipped");
  const serialTransfer = await request("/api/inventory/transfers", json({
    documentNumber: "SMOKE-TR-SERIAL",
    documentDate: "2026-07-24",
    fromWarehouseId: warehouse.body.id,
    toWarehouseId: destinationWarehouse.body.id,
    lines: [{ itemId: serialItem.body.id, quantity: 1 }],
  }), ownerCookie);
  const shippedSerial = await request(`/api/inventory/transfers/${serialTransfer.body.id}/ship`, { method: "POST" }, ownerCookie);
  check(shippedSerial.response.ok && shippedSerial.body.allocationIds.length === 1, "Serial transfer shipment failed");
  const serialTransferList = await request("/api/inventory/transfers?status=shipped&limit=100", {}, ownerCookie);
  const listedSerialTransfer = serialTransferList.body.items.find((entry) => entry.id === serialTransfer.body.id);
  const receivedSerial = await request(
    `/api/inventory/transfers/${serialTransfer.body.id}/receive`,
    json({
      allocations: [{
        allocationId: listedSerialTransfer.lines[0].allocations[0].id,
        receivedQuantity: 1,
      }],
    }),
    ownerCookie,
  );
  check(receivedSerial.response.ok && !receivedSerial.body.hasDiscrepancy, "Serial transfer receipt failed");
  const serialDestination = await request(
    `/api/inventory/depletion-preview?itemId=${serialItem.body.id}&warehouseId=${destinationWarehouse.body.id}&quantity=1`,
    {},
    ownerCookie,
  );
  check(
    serialDestination.response.ok &&
      serialDestination.body.sufficient &&
      serialDestination.body.allocations[0].serialNumber === "SN-SMOKE-1",
    "Serial traceability was lost during transfer",
  );

  const countItem = await request("/api/inventory/items", json({
    code: "count_smoke",
    name: "Count smoke",
    categoryId: category.body.id,
    storageUnitId: unit.body.id,
    saleUnitId: unit.body.id,
    saleToStorageFactor: 1,
    taxRate: 10,
    trackBatches: true,
    minStock: 0,
  }), ownerCookie);
  const countOpening = {
    itemId: countItem.body.id,
    warehouseId: warehouse.body.id,
    quantity: 5,
    unitCost: 25,
    batchNumber: "COUNT-BATCH",
    expiresAt: "2099-12-31",
  };
  check((await request("/api/inventory/opening-balances", json(countOpening), ownerCookie)).response.status === 201, "Count opening failed");
  const doctorCountCreate = await request("/api/inventory/counts", json({
    documentNumber: "FORBIDDEN-COUNT",
    documentDate: "2026-07-24",
    warehouseId: warehouse.body.id,
    itemIds: [countItem.body.id],
  }), doctorCookie);
  check(doctorCountCreate.response.status === 403, "Inventory viewer created a count");
  const count = await request("/api/inventory/counts", json({
    documentNumber: "SMOKE-COUNT-1",
    documentDate: "2026-07-24",
    warehouseId: warehouse.body.id,
    itemIds: [countItem.body.id],
    clinicId: 999999,
  }), ownerCookie);
  check(count.response.status === 201 && count.body.lineCount === 1, `Count draft failed: ${JSON.stringify(count.body)}`);
  const countList = await request("/api/inventory/counts?limit=100", {}, doctorCookie);
  const listedCount = countList.body.items.find((entry) => entry.id === count.body.id);
  check(
    countList.response.ok &&
      listedCount.status === "draft" &&
      listedCount.lines.length === 1 &&
      !Object.hasOwn(listedCount, "clinicId"),
    "Inventory count viewer DTO is incomplete or unsafe",
  );
  const firstCount = await request(
    `/api/inventory/counts/${count.body.id}/submit`,
    json({ entries: [{ lineId: listedCount.lines[0].id, countedQuantity: 4 }], note: "First count" }),
    ownerCookie,
  );
  check(
    firstCount.response.ok &&
      firstCount.body.roundNumber === 1 &&
      firstCount.body.varianceCount === 1 &&
      firstCount.body.varianceTotal === -1,
    `Initial inventory count failed: ${JSON.stringify(firstCount.body)}`,
  );
  const doctorApproval = await request(
    `/api/inventory/counts/${count.body.id}/approve`,
    json({ reason: "Forbidden approval" }),
    doctorCookie,
  );
  check(doctorApproval.response.status === 403, "Inventory viewer approved a count");
  const recountWithoutReason = await request(
    `/api/inventory/counts/${count.body.id}/request-recount`,
    json({}),
    ownerCookie,
  );
  check(recountWithoutReason.response.status === 400, "Recount was requested without a reason");
  const recountRequested = await request(
    `/api/inventory/counts/${count.body.id}/request-recount`,
    json({ reason: "Control recount" }),
    ownerCookie,
  );
  check(recountRequested.response.ok && recountRequested.body.status === "recount_requested", "Recount request failed");
  const secondCount = await request(
    `/api/inventory/counts/${count.body.id}/submit`,
    json({ entries: [{ lineId: listedCount.lines[0].id, countedQuantity: 4 }], note: "Second count" }),
    ownerCookie,
  );
  check(secondCount.response.ok && secondCount.body.roundNumber === 2, "Recount did not create a second round");
  check((await request("/api/inventory/opening-balances", json({ ...countOpening, quantity: 1 }), ownerCookie)).response.status === 201, "Intervening count movement failed");
  const staleApproval = await request(
    `/api/inventory/counts/${count.body.id}/approve`,
    json({ reason: "Stale approval" }),
    ownerCookie,
  );
  check(staleApproval.response.status === 409 && /движения/.test(staleApproval.body.error || ""), "Stale count was approved");
  check((await request(
    `/api/inventory/counts/${count.body.id}/request-recount`,
    json({ reason: "Ledger changed" }),
    ownerCookie,
  )).response.ok, "Recount after stale ledger failed");
  const thirdCount = await request(
    `/api/inventory/counts/${count.body.id}/submit`,
    json({ entries: [{ lineId: listedCount.lines[0].id, countedQuantity: 4 }], note: "Final count" }),
    ownerCookie,
  );
  check(thirdCount.response.ok && thirdCount.body.roundNumber === 3 && thirdCount.body.varianceTotal === -2, "Final recount variance is incorrect");
  const approvalWithoutReason = await request(`/api/inventory/counts/${count.body.id}/approve`, json({}), ownerCookie);
  check(approvalWithoutReason.response.status === 400, "Count variance was approved without a reason");
  const approvedCount = await request(
    `/api/inventory/counts/${count.body.id}/approve`,
    json({ reason: "Confirmed shortage" }),
    ownerCookie,
  );
  check(
    approvedCount.response.ok &&
      approvedCount.body.status === "approved" &&
      approvedCount.body.movementIds.length === 1,
    `Count approval failed: ${JSON.stringify(approvedCount.body)}`,
  );
  const approvedBalance = await request(
    `/api/inventory/depletion-preview?itemId=${countItem.body.id}&warehouseId=${warehouse.body.id}&quantity=4`,
    {},
    ownerCookie,
  );
  check(approvedBalance.response.ok && approvedBalance.body.sufficient && approvedBalance.body.allocatedQuantity === 4, "Approved variance did not update ledger");
  const countAdjustment = (
    await request(`/api/inventory/movements?itemId=${countItem.body.id}&warehouseId=${warehouse.body.id}`, {}, ownerCookie)
  ).body.items.find((entry) => entry.sourceType === "inventory_count_approval");
  check(countAdjustment?.quantityDelta === -2, "Count adjustment movement is missing or incorrect");
  const reverseCountAdjustment = await request(
    `/api/inventory/movements/${countAdjustment.id}/reverse`,
    json({ reason: "Forbidden count reversal" }),
    ownerCookie,
  );
  check(reverseCountAdjustment.response.status === 409, "Count adjustment exposed generic movement reversal");
  const countReservation = await request("/api/inventory/reservations", json({
    sourceType: "order",
    sourceId: orderSources.body.items[0].id,
    warehouseId: warehouse.body.id,
    lines: [{ itemId: countItem.body.id, quantity: 3 }],
  }), ownerCookie);
  check(countReservation.response.status === 201, "Count reserved-floor setup failed");
  const reservedCount = await request("/api/inventory/counts", json({
    documentNumber: "SMOKE-COUNT-RESERVED",
    documentDate: "2026-07-24",
    warehouseId: warehouse.body.id,
    itemIds: [countItem.body.id],
  }), ownerCookie);
  const reservedCountList = await request("/api/inventory/counts?limit=100", {}, ownerCookie);
  const listedReservedCount = reservedCountList.body.items.find((entry) => entry.id === reservedCount.body.id);
  check((await request(
    `/api/inventory/counts/${reservedCount.body.id}/submit`,
    json({ entries: [{ lineId: listedReservedCount.lines[0].id, countedQuantity: 2 }] }),
    ownerCookie,
  )).response.ok, "Reserved-floor count submit failed");
  const belowReservedApproval = await request(
    `/api/inventory/counts/${reservedCount.body.id}/approve`,
    json({ reason: "Below active reservation" }),
    ownerCookie,
  );
  check(belowReservedApproval.response.status === 409 && /резерв/.test(belowReservedApproval.body.error || ""), "Count below active reservation was approved");
  check((await request(
    `/api/inventory/reservations/${countReservation.body.id}/release`,
    json({ reason: "Allow count approval" }),
    ownerCookie,
  )).response.ok, "Count reservation release failed");
  check((await request(
    `/api/inventory/counts/${reservedCount.body.id}/approve`,
    json({ reason: "Confirmed after reservation release" }),
    ownerCookie,
  )).response.ok, "Count approval after reservation release failed");

  const cancelledCount = await request("/api/inventory/counts", json({
    documentNumber: "SMOKE-COUNT-CANCEL",
    documentDate: "2026-07-24",
    warehouseId: warehouse.body.id,
    itemIds: [countItem.body.id],
  }), ownerCookie);
  const cancelledCountResult = await request(
    `/api/inventory/counts/${cancelledCount.body.id}/cancel`,
    json({ reason: "Smoke cancellation" }),
    ownerCookie,
  );
  check(cancelledCountResult.response.ok && cancelledCountResult.body.status === "cancelled", "Count draft cancellation failed");

  const db = await open({ filename: databasePath, driver: sqlite3.Database });
  const createdItem = await db.get("SELECT clinic_id FROM inventory_items WHERE id=?", [item.body.id]);
  const owner = await db.get("SELECT clinic_id FROM memberships WHERE username='owner' AND role='clinic_owner'");
  const auditEvents = await db.all("SELECT action,entity_type,payload FROM audit_log WHERE entity_type LIKE 'inventory_%'");
  let directUpdateRejected = false;
  let directDeleteRejected = false;
  let reservationAllocationUpdateRejected = false;
  let reservationDeleteRejected = false;
  let transferAllocationUpdateRejected = false;
  let transferDeleteRejected = false;
  let countEntryUpdateRejected = false;
  let countDeleteRejected = false;
  try {
    await db.run("UPDATE inventory_stock_movements SET quantity_delta=999 WHERE id=?", [opening.body.movementId]);
  } catch (error) {
    directUpdateRejected = /append-only/.test(String(error.message));
  }
  try {
    await db.run("DELETE FROM inventory_stock_movements WHERE id=?", [opening.body.movementId]);
  } catch (error) {
    directDeleteRejected = /append-only/.test(String(error.message));
  }
  try {
    await db.run(
      "UPDATE inventory_reservation_allocations SET quantity=999 WHERE reservation_id=?",
      [reservation.body.id],
    );
  } catch (error) {
    reservationAllocationUpdateRejected = /append-only/.test(String(error.message));
  }
  try {
    await db.run("DELETE FROM inventory_reservations WHERE id=?", [reservation.body.id]);
  } catch (error) {
    reservationDeleteRejected = /immutable/.test(String(error.message));
  }
  try {
    await db.run(
      "UPDATE inventory_transfer_allocations SET shipped_quantity=999 WHERE transfer_id=?",
      [transfer.body.id],
    );
  } catch (error) {
    transferAllocationUpdateRejected = /append-only/.test(String(error.message));
  }
  try {
    await db.run("DELETE FROM inventory_transfer_documents WHERE id=?", [transfer.body.id]);
  } catch (error) {
    transferDeleteRejected = /immutable/.test(String(error.message));
  }
  try {
    await db.run(
      "UPDATE inventory_count_entries SET counted_quantity=999 WHERE count_id=?",
      [count.body.id],
    );
  } catch (error) {
    countEntryUpdateRejected = /append-only/.test(String(error.message));
  }
  try {
    await db.run("DELETE FROM inventory_count_documents WHERE id=?", [count.body.id]);
  } catch (error) {
    countDeleteRejected = /immutable/.test(String(error.message));
  }
  await db.close();
  check(createdItem.clinic_id === owner.clinic_id, "Body clinicId overrode the session tenant");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_purchase" && entry.action === "post"), "Purchase posting audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_movement" && entry.action === "reverse"), "Movement reversal audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_category" && entry.action === "depletion_strategy_update"), "Depletion strategy audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_reservation" && entry.action === "create"), "Reservation create audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_reservation" && entry.action === "release"), "Reservation release audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_transfer" && entry.action === "ship"), "Transfer shipment audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_transfer" && entry.action === "receive"), "Transfer receipt audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_transfer" && entry.action === "cancel"), "Transfer cancellation audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_count" && entry.action === "count"), "Inventory count audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_count" && entry.action === "recount"), "Inventory recount audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_count" && entry.action === "request_recount"), "Inventory recount request audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_count" && entry.action === "approve"), "Inventory count approval audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_count" && entry.action === "cancel"), "Inventory count cancellation audit is missing");
  check(auditEvents.some((entry) => entry.entity_type === "inventory_item" && entry.action === "min_stock_update"), "Minimum stock audit is missing");
  check(directUpdateRejected && directDeleteRejected, "Database triggers did not protect the append-only ledger");
  check(reservationAllocationUpdateRejected && reservationDeleteRejected, "Database triggers did not protect reservation history");
  check(transferAllocationUpdateRejected && transferDeleteRejected, "Database triggers did not protect transfer history");
  check(countEntryUpdateRejected && countDeleteRejected, "Database triggers did not protect count history");

  console.log(JSON.stringify({ ok: true, checks }));
} finally {
  server.kill();
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true });
}
