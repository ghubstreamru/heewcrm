import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { buildSmartCondition } from "../search.js";

const ITEM_STATUSES = new Set(["active", "deactivated"]);
const PURCHASE_STATUSES = new Set(["draft", "posted", "cancelled"]);
const RESERVATION_STATUSES = new Set(["active", "released"]);
const RESERVATION_SOURCE_TYPES = new Set(["appointment", "order"]);
const TRANSFER_STATUSES = new Set(["draft", "shipped", "received", "cancelled"]);
const COUNT_STATUSES = new Set(["draft", "counted", "recount_requested", "approved", "cancelled"]);

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function mapInventoryError(error) {
  const msg = String(error?.message || "");
  if (error?.code === "SQLITE_CONSTRAINT" || msg.includes("UNIQUE constraint failed")) {
    if (msg.includes(".barcode")) {
      return problem(409, "duplicate_barcode", "Позиция с таким штрихкодом уже существует");
    }
    if (msg.includes(".document_number")) {
      return problem(409, "duplicate_document_number", "Документ с таким номером уже существует");
    }
    if (msg.includes(".serial_number")) {
      return problem(409, "serial_already_received", "Серийный номер уже зарегистрирован на складе");
    }
    if (msg.includes(".code")) {
      return problem(409, "duplicate_code", "Запись с таким внутренним кодом уже существует");
    }
    return problem(409, "inventory_conflict", "Конфликт уникальности данных склада");
  }
  return error;
}

function route(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      next(mapInventoryError(error));
    }
  };
}

function actor(req) {
  return {
    clinicId: req.currentUser.clinic_id,
    accountId: req.currentUser.account_id,
    membershipId: req.currentUser.id,
    subdomain: req.currentUser.subdomain,
  };
}

function requiredText(value, label, limit = 160) {
  const normalized = String(value || "").trim();
  if (!normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  return normalized.slice(0, limit);
}

function optionalText(value, limit = 500) {
  return String(value || "").trim().slice(0, limit);
}

function internalCode(value, label = "Код") {
  const normalized = String(value || "").trim().toLowerCase();
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(normalized)) {
    throw problem(400, "invalid_code", `${label}: 2–64 латинских символа, цифры или подчёркивание`);
  }
  return normalized;
}

function positiveNumber(value, label, { allowZero = false } = {}) {
  const normalized = Number(value);
  if (!Number.isFinite(normalized) || (allowZero ? normalized < 0 : normalized <= 0)) {
    throw problem(400, "invalid_number", `${label}: укажите ${allowZero ? "неотрицательное" : "положительное"} число`);
  }
  return Math.round(normalized * 1e6) / 1e6;
}

function pagination(query) {
  const page = Math.max(1, Math.min(100000, Number.parseInt(query.page, 10) || 1));
  const limit = Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || 50));
  return { page, limit, offset: (page - 1) * limit };
}

function isoDate(value, label, required = false) {
  const normalized = String(value || "").trim();
  if (!normalized) {
    if (required) throw problem(400, "invalid_date", `${label}: укажите дату`);
    return null;
  }
  const parsed = new Date(`${normalized.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime())) throw problem(400, "invalid_date", `${label}: некорректная дата`);
  return normalized.slice(0, 10);
}

async function ensureColumn(db, table, column, definition) {
  const columns = await db.all(`PRAGMA table_info(${table})`);
  if (!columns.some((entry) => entry.name === column)) {
    await db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function audit(tx, req, action, entityType, entityId, payload = {}) {
  const current = actor(req);
  await tx.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [current.clinicId, current.accountId, current.membershipId, action, entityType, entityId, JSON.stringify(payload)],
  );
}

async function tenantRow(db, table, clinicId, id, label) {
  const row = await db.get(`SELECT * FROM ${table} WHERE clinic_id=? AND id=?`, [clinicId, id]);
  if (!row) throw problem(404, "inventory_reference_not_found", `${label} не найден`);
  return row;
}

async function activeRow(db, table, clinicId, id, label) {
  const row = await tenantRow(db, table, clinicId, id, label);
  if (row.status !== "active") throw problem(409, "inventory_reference_inactive", `${label} деактивирован`);
  return row;
}

function itemDto(row) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.category_name || "",
    depletionStrategy: row.depletion_strategy === "fifo" ? "fifo" : "fefo",
    barcode: row.barcode || "",
    storageUnitId: row.storage_unit_id,
    storageUnitName: row.storage_unit_name || "",
    storageUnitSymbol: row.storage_unit_symbol || "",
    saleUnitId: row.sale_unit_id,
    saleUnitName: row.sale_unit_name || "",
    saleUnitSymbol: row.sale_unit_symbol || "",
    saleToStorageFactor: Number(row.sale_to_storage_factor),
    salePrice: Number(row.sale_price || 0),
    taxRate: Number(row.tax_rate),
    trackBatches: Boolean(row.track_batches),
    trackSerials: Boolean(row.track_serials),
    minStock: Number(row.min_stock),
    quantity: Number(row.quantity || 0),
    nearestExpiry: row.nearest_expiry || null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function validateBranch(tx, current, branchId) {
  if (!branchId) return null;
  const branch = await tx.get(
    "SELECT b.id FROM clinic_branches b JOIN clinics c ON c.subdomain=b.subdomain WHERE c.id=? AND b.id=? AND b.status='active'",
    [current.clinicId, Number(branchId)],
  );
  if (!branch) throw problem(404, "inventory_branch_not_found", "Филиал не найден в текущей клинике");
  return branch.id;
}

async function validateResponsibles(tx, current, values) {
  const ids = [...new Set((Array.isArray(values) ? values : []).map(Number).filter(Number.isInteger))];
  if (!ids.length) return [];
  const placeholders = ids.map(() => "?").join(",");
  const rows = await tx.all(
    `SELECT id FROM memberships WHERE clinic_id=? AND id IN (${placeholders}) AND is_banned=0`,
    [current.clinicId, ...ids],
  );
  if (rows.length !== ids.length) throw problem(404, "inventory_membership_not_found", "Один из ответственных сотрудников недоступен");
  return ids;
}

async function validateTracking(item, input) {
  const batchNumber = optionalText(input.batchNumber, 120);
  const serialNumber = optionalText(input.serialNumber, 120);
  const expiresAt = isoDate(input.expiresAt, "Срок годности");
  if (item.track_batches && !batchNumber) throw problem(400, "batch_required", "Для позиции обязателен номер партии");
  if (item.track_serials && !serialNumber) throw problem(400, "serial_required", "Для позиции обязателен серийный номер");
  return { batchNumber, serialNumber, expiresAt };
}

async function findOrCreateBatch(tx, current, item, warehouse, input, purchasePrice, sourceLineId = null) {
  const tracking = await validateTracking(item, input);
  if (item.track_serials) {
    const duplicate = await tx.get(
      "SELECT id FROM inventory_batches WHERE clinic_id=? AND item_id=? AND serial_number=?",
      [current.clinicId, item.id, tracking.serialNumber],
    );
    if (duplicate) throw problem(409, "serial_already_received", "Серийный номер уже принят на склад");
  }
  let batch = null;
  if (!item.track_serials) {
    batch = await tx.get(
      `SELECT * FROM inventory_batches
       WHERE clinic_id=? AND item_id=? AND warehouse_id=? AND batch_number=?
         AND COALESCE(expires_at,'')=COALESCE(?,'') AND purchase_price=?
       ORDER BY created_at LIMIT 1`,
      [current.clinicId, item.id, warehouse.id, tracking.batchNumber, tracking.expiresAt, purchasePrice],
    );
  }
  if (batch) return batch;
  const id = crypto.randomUUID();
  await tx.run(
    `INSERT INTO inventory_batches
     (id,clinic_id,item_id,warehouse_id,batch_number,serial_number,expires_at,purchase_price,source_purchase_line_id,created_by_account_id)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    [id, current.clinicId, item.id, warehouse.id, tracking.batchNumber, tracking.serialNumber, tracking.expiresAt, purchasePrice, sourceLineId, current.accountId],
  );
  return tx.get("SELECT * FROM inventory_batches WHERE id=?", [id]);
}

async function appendMovement(tx, current, {
  itemId,
  warehouseId,
  batchId,
  movementType,
  quantityDelta,
  unitCost,
  sourceType,
  sourceId,
  sourceLineId = null,
  note = "",
  reversesMovementId = null,
}) {
  if (!Number.isFinite(quantityDelta) || quantityDelta === 0) throw problem(400, "invalid_movement", "Движение не может быть нулевым");
  const id = crypto.randomUUID();
  await tx.run(
    `INSERT INTO inventory_stock_movements
     (id,clinic_id,item_id,warehouse_id,batch_id,movement_type,quantity_delta,unit_cost,source_type,source_id,source_line_id,note,reverses_movement_id,actor_membership_id,actor_account_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, current.clinicId, itemId, warehouseId, batchId, movementType, quantityDelta, unitCost, sourceType, sourceId, sourceLineId, note, reversesMovementId, current.membershipId, current.accountId],
  );
  return id;
}

async function depletionPlan(db, current, itemId, warehouseId, requestedQuantity) {
  const item = await db.get(
    `SELECT i.id,i.name,i.status,u.symbol,c.depletion_strategy
     FROM inventory_items i
     JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
     JOIN inventory_categories c ON c.id=i.category_id AND c.clinic_id=i.clinic_id
     WHERE i.clinic_id=? AND i.id=?`,
    [current.clinicId, String(itemId || "")],
  );
  if (!item) throw problem(404, "inventory_reference_not_found", "Позиция не найдена");
  if (item.status !== "active") throw problem(409, "inventory_reference_inactive", "Позиция деактивирована");
  const warehouse = await activeRow(db, "inventory_warehouses", current.clinicId, String(warehouseId || ""), "Склад");
  const strategy = item.depletion_strategy === "fifo" ? "fifo" : "fefo";
  const orderBy = strategy === "fefo"
    ? "CASE WHEN b.expires_at IS NULL THEN 1 ELSE 0 END,b.expires_at,b.created_at,b.id"
    : "b.created_at,b.id";
  const batches = await db.all(
    `WITH ledger AS (
       SELECT batch_id,SUM(quantity_delta) on_hand_quantity
       FROM inventory_stock_movements
       WHERE clinic_id=? AND item_id=? AND warehouse_id=?
       GROUP BY batch_id
     ), reserved AS (
       SELECT a.batch_id,r.warehouse_id,SUM(a.quantity) reserved_quantity
       FROM inventory_reservation_allocations a
       JOIN inventory_reservations r ON r.id=a.reservation_id AND r.clinic_id=a.clinic_id
       WHERE a.clinic_id=? AND r.warehouse_id=? AND r.status='active'
       GROUP BY a.batch_id,r.warehouse_id
     )
     SELECT b.id,b.batch_number AS batchNumber,b.serial_number AS serialNumber,
       b.expires_at AS expiresAt,b.purchase_price AS unitCost,b.created_at AS receivedAt,
       l.on_hand_quantity AS onHandQuantity,COALESCE(r.reserved_quantity,0) AS reservedQuantity,
       l.on_hand_quantity-COALESCE(r.reserved_quantity,0) AS availableQuantity
     FROM inventory_batches b
     JOIN ledger l ON l.batch_id=b.id
     LEFT JOIN reserved r ON r.batch_id=b.id AND r.warehouse_id=?
     WHERE b.clinic_id=? AND b.item_id=?
       AND (b.expires_at IS NULL OR b.expires_at>=date('now'))
       AND l.on_hand_quantity-COALESCE(r.reserved_quantity,0)>0.0000001
     ORDER BY ${orderBy}`,
    [
      current.clinicId,
      item.id,
      warehouse.id,
      current.clinicId,
      warehouse.id,
      warehouse.id,
      current.clinicId,
      item.id,
    ],
  );
  let remaining = requestedQuantity;
  const allocations = [];
  for (const batch of batches) {
    if (remaining <= 0.0000001) break;
    const availableQuantity = Number(batch.availableQuantity);
    const quantity = Math.min(availableQuantity, remaining);
    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      serialNumber: batch.serialNumber,
      expiresAt: batch.expiresAt,
      receivedAt: batch.receivedAt,
      unitCost: Number(batch.unitCost),
      onHandQuantity: Number(batch.onHandQuantity),
      reservedQuantity: Number(batch.reservedQuantity),
      availableQuantity,
      quantity: Math.round(quantity * 1e6) / 1e6,
    });
    remaining = Math.round((remaining - quantity) * 1e6) / 1e6;
  }
  const allocatedQuantity = Math.round((requestedQuantity - Math.max(0, remaining)) * 1e6) / 1e6;
  return {
    item: { id: item.id, name: item.name, unit: item.symbol },
    warehouse: { id: warehouse.id, name: warehouse.name },
    strategy,
    requestedQuantity,
    allocatedQuantity,
    shortageQuantity: Math.max(0, remaining),
    sufficient: remaining <= 0.0000001,
    allocations,
  };
}

async function validateReservationSource(db, current, user, sourceType, rawSourceId) {
  if (!RESERVATION_SOURCE_TYPES.has(sourceType)) {
    throw problem(400, "invalid_reservation_source", "Источник резерва должен быть приёмом или заказом");
  }
  const sourceId = Number(rawSourceId);
  if (!Number.isInteger(sourceId) || sourceId <= 0) {
    throw problem(400, "invalid_reservation_source", "Выберите источник резерва");
  }
  if (sourceType === "appointment") {
    if (!user.permissions?.includes("appointments.view")) {
      throw problem(403, "forbidden", "Нет права просмотра приёмов");
    }
    const appointment = await db.get(
      "SELECT id,status FROM clinic_appointments WHERE id=? AND subdomain=?",
      [sourceId, current.subdomain],
    );
    if (!appointment) throw problem(404, "reservation_source_not_found", "Приём не найден");
    if (["completed", "cancelled", "no_show"].includes(appointment.status)) {
      throw problem(409, "reservation_source_closed", "Для завершённого или отменённого приёма резерв недоступен");
    }
    return { sourceId: String(appointment.id), sourceLabel: `Приём #${appointment.id}` };
  }
  if (!user.permissions?.includes("billing.invoices.view")) {
    throw problem(403, "forbidden", "Нет права просмотра заказов");
  }
  const order = await db.get(
    "SELECT id,status FROM clinic_invoices WHERE id=? AND subdomain=?",
    [sourceId, current.subdomain],
  );
  if (!order) throw problem(404, "reservation_source_not_found", "Заказ не найден");
  if (order.status === "cancelled") {
    throw problem(409, "reservation_source_closed", "Для отменённого заказа резерв недоступен");
  }
  return { sourceId: String(order.id), sourceLabel: `Заказ #${order.id}` };
}

export async function initializeInventory(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS inventory_categories (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      depletion_strategy TEXT NOT NULL DEFAULT 'fefo' CHECK(depletion_strategy IN ('fefo','fifo')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,code)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_categories_clinic ON inventory_categories(clinic_id,status,name);

    CREATE TABLE IF NOT EXISTS inventory_units (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      precision INTEGER NOT NULL DEFAULT 0 CHECK(precision BETWEEN 0 AND 6),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,code)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_units_clinic ON inventory_units(clinic_id,status,name);

    CREATE TABLE IF NOT EXISTS inventory_items (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      category_id TEXT NOT NULL REFERENCES inventory_categories(id) ON DELETE RESTRICT,
      barcode TEXT NOT NULL DEFAULT '',
      storage_unit_id TEXT NOT NULL REFERENCES inventory_units(id) ON DELETE RESTRICT,
      sale_unit_id TEXT NOT NULL REFERENCES inventory_units(id) ON DELETE RESTRICT,
      sale_to_storage_factor REAL NOT NULL DEFAULT 1 CHECK(sale_to_storage_factor>0),
      sale_price REAL NOT NULL DEFAULT 0 CHECK(sale_price>=0),
      tax_rate REAL NOT NULL DEFAULT 0 CHECK(tax_rate>=0 AND tax_rate<=100),
      track_batches INTEGER NOT NULL DEFAULT 1 CHECK(track_batches IN (0,1)),
      track_serials INTEGER NOT NULL DEFAULT 0 CHECK(track_serials IN (0,1)),
      min_stock REAL NOT NULL DEFAULT 0 CHECK(min_stock>=0),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      updated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      deactivated_at DATETIME,
      UNIQUE(clinic_id,code)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_items_barcode
      ON inventory_items(clinic_id,barcode) WHERE barcode<>'';
    CREATE INDEX IF NOT EXISTS idx_inventory_items_catalog ON inventory_items(clinic_id,status,name);

    CREATE TABLE IF NOT EXISTS inventory_warehouses (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      branch_id INTEGER REFERENCES clinic_branches(id) ON DELETE RESTRICT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,code)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_warehouses_clinic ON inventory_warehouses(clinic_id,status,name);

    CREATE TABLE IF NOT EXISTS inventory_warehouse_responsibles (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE CASCADE,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      assigned_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(warehouse_id,membership_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_responsibles_membership
      ON inventory_warehouse_responsibles(clinic_id,membership_id);

    CREATE TABLE IF NOT EXISTS inventory_suppliers (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      tax_id TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,code)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_suppliers_clinic ON inventory_suppliers(clinic_id,status,name);

    CREATE TABLE IF NOT EXISTS inventory_purchase_documents (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      supplier_id TEXT NOT NULL REFERENCES inventory_suppliers(id) ON DELETE RESTRICT,
      warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      document_number TEXT NOT NULL,
      document_date DATE NOT NULL,
      expected_at DATE,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','posted','cancelled')),
      note TEXT NOT NULL DEFAULT '',
      subtotal REAL NOT NULL DEFAULT 0,
      tax_total REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      posted_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      posted_at DATETIME,
      cancelled_at DATETIME,
      UNIQUE(clinic_id,supplier_id,document_number)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_purchases_clinic
      ON inventory_purchase_documents(clinic_id,status,document_date DESC,created_at DESC);

    CREATE TABLE IF NOT EXISTS inventory_purchase_lines (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      purchase_id TEXT NOT NULL REFERENCES inventory_purchase_documents(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      quantity REAL NOT NULL CHECK(quantity>0),
      unit_price REAL NOT NULL CHECK(unit_price>=0),
      tax_rate REAL NOT NULL CHECK(tax_rate>=0 AND tax_rate<=100),
      batch_number TEXT NOT NULL DEFAULT '',
      serial_number TEXT NOT NULL DEFAULT '',
      expires_at DATE,
      subtotal REAL NOT NULL,
      tax_amount REAL NOT NULL,
      total REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_purchase_lines_document
      ON inventory_purchase_lines(clinic_id,purchase_id);

    CREATE TABLE IF NOT EXISTS inventory_batches (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      batch_number TEXT NOT NULL DEFAULT '',
      serial_number TEXT NOT NULL DEFAULT '',
      expires_at DATE,
      purchase_price REAL NOT NULL DEFAULT 0 CHECK(purchase_price>=0),
      source_purchase_line_id TEXT REFERENCES inventory_purchase_lines(id) ON DELETE RESTRICT,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_batches_serial
      ON inventory_batches(clinic_id,item_id,serial_number) WHERE serial_number<>'';
    CREATE INDEX IF NOT EXISTS idx_inventory_batches_lookup
      ON inventory_batches(clinic_id,item_id,warehouse_id,batch_number,expires_at);

    CREATE TABLE IF NOT EXISTS inventory_stock_movements (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      batch_id TEXT NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT,
      movement_type TEXT NOT NULL CHECK(movement_type IN ('opening','receipt','reversal')),
      quantity_delta REAL NOT NULL CHECK(quantity_delta<>0),
      unit_cost REAL NOT NULL DEFAULT 0 CHECK(unit_cost>=0),
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      source_line_id TEXT,
      note TEXT NOT NULL DEFAULT '',
      reverses_movement_id TEXT REFERENCES inventory_stock_movements(id) ON DELETE RESTRICT,
      actor_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      actor_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_movement_reversal
      ON inventory_stock_movements(reverses_movement_id) WHERE reverses_movement_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_inventory_movements_balance
      ON inventory_stock_movements(clinic_id,item_id,warehouse_id,batch_id,created_at);
    CREATE TRIGGER IF NOT EXISTS trg_inventory_stock_movements_append_only_update
      BEFORE UPDATE ON inventory_stock_movements FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory stock ledger is append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_stock_movements_append_only_delete
      BEFORE DELETE ON inventory_stock_movements FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory stock ledger is append-only');
      END;

    CREATE TABLE IF NOT EXISTS inventory_reservations (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      source_type TEXT NOT NULL CHECK(source_type IN ('appointment','order')),
      source_id TEXT NOT NULL,
      source_label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','released')),
      note TEXT NOT NULL DEFAULT '',
      release_reason TEXT NOT NULL DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      released_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      released_at DATETIME
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_reservations_active_source
      ON inventory_reservations(clinic_id,warehouse_id,source_type,source_id) WHERE status='active';
    CREATE INDEX IF NOT EXISTS idx_inventory_reservations_clinic
      ON inventory_reservations(clinic_id,status,created_at DESC);

    CREATE TABLE IF NOT EXISTS inventory_reservation_lines (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      reservation_id TEXT NOT NULL REFERENCES inventory_reservations(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      requested_quantity REAL NOT NULL CHECK(requested_quantity>0),
      UNIQUE(reservation_id,item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_reservation_lines_document
      ON inventory_reservation_lines(clinic_id,reservation_id);

    CREATE TABLE IF NOT EXISTS inventory_reservation_allocations (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      reservation_id TEXT NOT NULL REFERENCES inventory_reservations(id) ON DELETE RESTRICT,
      line_id TEXT NOT NULL REFERENCES inventory_reservation_lines(id) ON DELETE RESTRICT,
      batch_id TEXT NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT,
      quantity REAL NOT NULL CHECK(quantity>0),
      UNIQUE(line_id,batch_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_reservation_allocations_batch
      ON inventory_reservation_allocations(clinic_id,batch_id,reservation_id);

    CREATE TRIGGER IF NOT EXISTS trg_inventory_reservations_no_delete
      BEFORE DELETE ON inventory_reservations FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory reservation history is immutable');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_reservations_release_only
      BEFORE UPDATE ON inventory_reservations FOR EACH ROW
      WHEN OLD.status<>'active' OR NEW.status<>'released'
        OR OLD.clinic_id IS NOT NEW.clinic_id
        OR OLD.warehouse_id IS NOT NEW.warehouse_id
        OR OLD.source_type IS NOT NEW.source_type
        OR OLD.source_id IS NOT NEW.source_id
        OR OLD.source_label IS NOT NEW.source_label
        OR OLD.note IS NOT NEW.note
        OR OLD.created_by_account_id IS NOT NEW.created_by_account_id
        OR OLD.created_at IS NOT NEW.created_at
      BEGIN
        SELECT RAISE(ABORT, 'inventory reservation can only be released');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_reservation_lines_append_only_update
      BEFORE UPDATE ON inventory_reservation_lines FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory reservation lines are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_reservation_lines_append_only_delete
      BEFORE DELETE ON inventory_reservation_lines FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory reservation lines are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_reservation_allocations_append_only_update
      BEFORE UPDATE ON inventory_reservation_allocations FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory reservation allocations are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_reservation_allocations_append_only_delete
      BEFORE DELETE ON inventory_reservation_allocations FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory reservation allocations are append-only');
      END;

    CREATE TABLE IF NOT EXISTS inventory_transfer_documents (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      from_warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      to_warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      document_number TEXT NOT NULL,
      document_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','shipped','received','cancelled')),
      note TEXT NOT NULL DEFAULT '',
      discrepancy_reason TEXT NOT NULL DEFAULT '',
      cancel_reason TEXT NOT NULL DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      shipped_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      received_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      cancelled_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      shipped_at DATETIME,
      received_at DATETIME,
      cancelled_at DATETIME,
      CHECK(from_warehouse_id<>to_warehouse_id),
      UNIQUE(clinic_id,document_number)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_transfers_clinic
      ON inventory_transfer_documents(clinic_id,status,document_date DESC,created_at DESC);

    CREATE TABLE IF NOT EXISTS inventory_transfer_lines (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      transfer_id TEXT NOT NULL REFERENCES inventory_transfer_documents(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      requested_quantity REAL NOT NULL CHECK(requested_quantity>0),
      UNIQUE(transfer_id,item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_transfer_lines_document
      ON inventory_transfer_lines(clinic_id,transfer_id);

    CREATE TABLE IF NOT EXISTS inventory_transfer_allocations (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      transfer_id TEXT NOT NULL REFERENCES inventory_transfer_documents(id) ON DELETE RESTRICT,
      line_id TEXT NOT NULL REFERENCES inventory_transfer_lines(id) ON DELETE RESTRICT,
      batch_id TEXT NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT,
      shipped_quantity REAL NOT NULL CHECK(shipped_quantity>0),
      unit_cost REAL NOT NULL DEFAULT 0 CHECK(unit_cost>=0),
      shipment_movement_id TEXT NOT NULL REFERENCES inventory_stock_movements(id) ON DELETE RESTRICT,
      UNIQUE(line_id,batch_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_transfer_allocations_document
      ON inventory_transfer_allocations(clinic_id,transfer_id,line_id);

    CREATE TABLE IF NOT EXISTS inventory_transfer_receipts (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      transfer_id TEXT NOT NULL REFERENCES inventory_transfer_documents(id) ON DELETE RESTRICT,
      allocation_id TEXT NOT NULL REFERENCES inventory_transfer_allocations(id) ON DELETE RESTRICT,
      expected_quantity REAL NOT NULL CHECK(expected_quantity>0),
      received_quantity REAL NOT NULL CHECK(received_quantity>=0 AND received_quantity<=expected_quantity),
      variance_quantity REAL NOT NULL CHECK(variance_quantity<=0),
      receipt_movement_id TEXT REFERENCES inventory_stock_movements(id) ON DELETE RESTRICT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(allocation_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_transfer_receipts_document
      ON inventory_transfer_receipts(clinic_id,transfer_id);

    CREATE TRIGGER IF NOT EXISTS trg_inventory_transfers_no_delete
      BEFORE DELETE ON inventory_transfer_documents FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory transfer history is immutable');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_transfers_lifecycle_only
      BEFORE UPDATE ON inventory_transfer_documents FOR EACH ROW
      WHEN NOT (
        ((OLD.status='draft' AND NEW.status IN ('shipped','cancelled')) OR (OLD.status='shipped' AND NEW.status='received'))
        AND OLD.clinic_id IS NEW.clinic_id
        AND OLD.from_warehouse_id IS NEW.from_warehouse_id
        AND OLD.to_warehouse_id IS NEW.to_warehouse_id
        AND OLD.document_number IS NEW.document_number
        AND OLD.document_date IS NEW.document_date
        AND OLD.note IS NEW.note
        AND OLD.created_by_account_id IS NEW.created_by_account_id
        AND OLD.created_at IS NEW.created_at
      )
      BEGIN
        SELECT RAISE(ABORT, 'inventory transfer can only advance through its lifecycle');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_transfer_lines_append_only_update
      BEFORE UPDATE ON inventory_transfer_lines FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory transfer lines are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_transfer_lines_append_only_delete
      BEFORE DELETE ON inventory_transfer_lines FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory transfer lines are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_transfer_allocations_append_only_update
      BEFORE UPDATE ON inventory_transfer_allocations FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory transfer allocations are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_transfer_allocations_append_only_delete
      BEFORE DELETE ON inventory_transfer_allocations FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory transfer allocations are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_transfer_receipts_append_only_update
      BEFORE UPDATE ON inventory_transfer_receipts FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory transfer receipts are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_transfer_receipts_append_only_delete
      BEFORE DELETE ON inventory_transfer_receipts FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory transfer receipts are append-only');
      END;

    CREATE TABLE IF NOT EXISTS inventory_count_documents (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      document_number TEXT NOT NULL,
      document_date DATE NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft'
        CHECK(status IN ('draft','counted','recount_requested','approved','cancelled')),
      latest_round_number INTEGER NOT NULL DEFAULT 0 CHECK(latest_round_number>=0),
      note TEXT NOT NULL DEFAULT '',
      recount_reason TEXT NOT NULL DEFAULT '',
      approval_reason TEXT NOT NULL DEFAULT '',
      cancel_reason TEXT NOT NULL DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      counted_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      recount_requested_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      approved_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      cancelled_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      counted_at DATETIME,
      recount_requested_at DATETIME,
      approved_at DATETIME,
      cancelled_at DATETIME,
      UNIQUE(clinic_id,document_number)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_counts_clinic
      ON inventory_count_documents(clinic_id,status,document_date DESC,created_at DESC);

    CREATE TABLE IF NOT EXISTS inventory_count_lines (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      count_id TEXT NOT NULL REFERENCES inventory_count_documents(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      batch_id TEXT NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT,
      UNIQUE(count_id,batch_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_count_lines_document
      ON inventory_count_lines(clinic_id,count_id,item_id);

    CREATE TABLE IF NOT EXISTS inventory_count_rounds (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      count_id TEXT NOT NULL REFERENCES inventory_count_documents(id) ON DELETE RESTRICT,
      round_number INTEGER NOT NULL CHECK(round_number>0),
      note TEXT NOT NULL DEFAULT '',
      submitted_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(count_id,round_number)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_count_rounds_document
      ON inventory_count_rounds(clinic_id,count_id,round_number);

    CREATE TABLE IF NOT EXISTS inventory_count_entries (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      count_id TEXT NOT NULL REFERENCES inventory_count_documents(id) ON DELETE RESTRICT,
      round_id TEXT NOT NULL REFERENCES inventory_count_rounds(id) ON DELETE RESTRICT,
      line_id TEXT NOT NULL REFERENCES inventory_count_lines(id) ON DELETE RESTRICT,
      expected_quantity REAL NOT NULL,
      counted_quantity REAL NOT NULL CHECK(counted_quantity>=0),
      variance_quantity REAL NOT NULL,
      reserved_quantity REAL NOT NULL DEFAULT 0 CHECK(reserved_quantity>=0),
      UNIQUE(round_id,line_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_count_entries_round
      ON inventory_count_entries(clinic_id,count_id,round_id,line_id);

    CREATE TRIGGER IF NOT EXISTS trg_inventory_counts_no_delete
      BEFORE DELETE ON inventory_count_documents FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory count history is immutable');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_counts_lifecycle_only
      BEFORE UPDATE ON inventory_count_documents FOR EACH ROW
      WHEN NOT (
        ((OLD.status='draft' AND NEW.status IN ('counted','cancelled'))
          OR (OLD.status='counted' AND NEW.status IN ('recount_requested','approved'))
          OR (OLD.status='recount_requested' AND NEW.status='counted'))
        AND OLD.clinic_id IS NEW.clinic_id
        AND OLD.warehouse_id IS NEW.warehouse_id
        AND OLD.document_number IS NEW.document_number
        AND OLD.document_date IS NEW.document_date
        AND OLD.note IS NEW.note
        AND OLD.created_by_account_id IS NEW.created_by_account_id
        AND OLD.created_at IS NEW.created_at
      )
      BEGIN
        SELECT RAISE(ABORT, 'inventory count can only advance through its lifecycle');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_count_lines_append_only_update
      BEFORE UPDATE ON inventory_count_lines FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory count lines are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_count_lines_append_only_delete
      BEFORE DELETE ON inventory_count_lines FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory count lines are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_count_rounds_append_only_update
      BEFORE UPDATE ON inventory_count_rounds FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory count rounds are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_count_rounds_append_only_delete
      BEFORE DELETE ON inventory_count_rounds FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory count rounds are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_count_entries_append_only_update
      BEFORE UPDATE ON inventory_count_entries FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory count entries are append-only');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_count_entries_append_only_delete
      BEFORE DELETE ON inventory_count_entries FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory count entries are append-only');
      END;
  `);
  await ensureColumn(db, "inventory_items", "sale_price", "REAL NOT NULL DEFAULT 0 CHECK(sale_price>=0)");
  await ensureColumn(db, "inventory_purchase_documents", "expected_at", "DATE");
  await db.exec(
    "CREATE INDEX IF NOT EXISTS idx_inventory_purchases_expected ON inventory_purchase_documents(clinic_id,status,expected_at)",
  );

  const clinics = await db.all("SELECT id,subdomain FROM clinics ORDER BY id");
  for (const clinic of clinics) {
    await ensureClinicInventoryDefaults(db, clinic.id, clinic.subdomain);
  }
}

export async function ensureClinicInventoryDefaults(db, clinicId, subdomain) {
  for (const unit of [
    ["piece", "Штука", "шт", 0],
    ["dose", "Доза", "доз", 3],
    ["milliliter", "Миллилитр", "мл", 3],
    ["gram", "Грамм", "г", 3],
    ["package", "Упаковка", "уп", 0],
  ]) {
    await db.run(
      `INSERT OR IGNORE INTO inventory_units
       (id,clinic_id,code,name,symbol,precision) VALUES (?,?,?,?,?,?)`,
      [crypto.randomUUID(), clinicId, ...unit],
    );
  }
  const existingCategory = await db.get(
    "SELECT id FROM inventory_categories WHERE clinic_id=? AND code='general'",
    [clinicId],
  );
  if (!existingCategory) {
    await db.run(
      "INSERT INTO inventory_categories (id,clinic_id,code,name) VALUES (?,?,'general','Без категории')",
      [crypto.randomUUID(), clinicId],
    );
  }
  const branches = await db.all(
    "SELECT id,name FROM clinic_branches WHERE subdomain=? AND status='active' ORDER BY id",
    [subdomain],
  );
  if (!branches.length) {
    const existingWarehouse = await db.get(
      "SELECT id FROM inventory_warehouses WHERE clinic_id=? AND code='main'",
      [clinicId],
    );
    if (!existingWarehouse) {
      await db.run(
        "INSERT INTO inventory_warehouses (id,clinic_id,code,name) VALUES (?,?,'main','Основной склад')",
        [crypto.randomUUID(), clinicId],
      );
    }
  } else {
    for (const branch of branches) {
      const warehouseCode = `branch_${branch.id}`;
      const existingWarehouse = await db.get(
        "SELECT id FROM inventory_warehouses WHERE clinic_id=? AND code=?",
        [clinicId, warehouseCode],
      );
      if (!existingWarehouse) {
        await db.run(
          "INSERT INTO inventory_warehouses (id,clinic_id,branch_id,code,name) VALUES (?,?,?,?,?)",
          [crypto.randomUUID(), clinicId, branch.id, warehouseCode, `Склад · ${branch.name}`],
        );
      }
    }
  }
}

export function registerInventoryRoutes({ app, db, requirePermission }) {
  app.get("/api/inventory/options", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const [categories, units, warehouses, suppliers, memberships, branches] = await Promise.all([
      db.all("SELECT id,code,name,depletion_strategy AS depletionStrategy,status FROM inventory_categories WHERE clinic_id=? ORDER BY status,name", [current.clinicId]),
      db.all("SELECT id,code,name,symbol,precision,status FROM inventory_units WHERE clinic_id=? ORDER BY status,name", [current.clinicId]),
      db.all(`SELECT w.id,w.code,w.name,w.branch_id AS branchId,w.status,
        COALESCE(json_group_array(json_object('id',m.id,'name',a.name)) FILTER(WHERE m.id IS NOT NULL),'[]') responsiblesJson
        FROM inventory_warehouses w
        LEFT JOIN inventory_warehouse_responsibles r ON r.warehouse_id=w.id AND r.clinic_id=w.clinic_id
        LEFT JOIN memberships m ON m.id=r.membership_id AND m.clinic_id=w.clinic_id
        LEFT JOIN accounts a ON a.id=m.account_id
        WHERE w.clinic_id=? GROUP BY w.id ORDER BY w.status,w.name`, [current.clinicId]),
      db.all("SELECT id,code,name,tax_id AS taxId,phone,email,status FROM inventory_suppliers WHERE clinic_id=? ORDER BY status,name", [current.clinicId]),
      db.all(`SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id
        WHERE m.clinic_id=? AND m.is_banned=0 AND a.is_banned=0 ORDER BY a.name`, [current.clinicId]),
      db.all(`SELECT b.id,b.name FROM clinic_branches b JOIN clinics c ON c.subdomain=b.subdomain
        WHERE c.id=? AND b.status='active' ORDER BY b.name`, [current.clinicId]),
    ]);
    res.json({
      categories,
      units,
      warehouses: warehouses.map((row) => ({ ...row, responsibles: JSON.parse(row.responsiblesJson || "[]"), responsiblesJson: undefined })),
      suppliers,
      memberships,
      branches,
    });
  }));

  app.get("/api/inventory/items", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const { page, limit, offset } = pagination(req.query);
    const query = optionalText(req.query.query, 120);
    const status = ITEM_STATUSES.has(req.query.status) ? req.query.status : "active";
    const categoryId = optionalText(req.query.categoryId, 80);
    const warehouseId = optionalText(req.query.warehouseId, 80);
    const where = ["i.clinic_id=?", "i.status=?"];
    const params = [current.clinicId, status];
    if (categoryId) {
      where.push("i.category_id=?");
      params.push(categoryId);
    }
    if (query) {
      const smart = buildSmartCondition(["i.name", "i.code", "i.barcode"], query);
      where.push(`(${smart.sql})`);
      params.push(...smart.params);
    }
    const total = await db.get(`SELECT COUNT(*) count FROM inventory_items i WHERE ${where.join(" AND ")}`, params);
    const warehouseMovementClause = warehouseId ? " AND m.warehouse_id=?" : "";
    const warehouseSubClause = warehouseId ? " AND warehouse_id=?" : "";
    const joinParams = warehouseId ? [warehouseId, current.clinicId, warehouseId] : [current.clinicId];
    const rows = await db.all(
      `SELECT i.*,c.name category_name,c.depletion_strategy,su.name storage_unit_name,su.symbol storage_unit_symbol,
        au.name sale_unit_name,au.symbol sale_unit_symbol,
        COALESCE(SUM(m.quantity_delta),0) quantity,
        MIN(CASE WHEN date(b.expires_at)>=date('now') AND COALESCE(bb.balance,0)>0 THEN b.expires_at END) nearest_expiry
       FROM inventory_items i
       JOIN inventory_categories c ON c.id=i.category_id AND c.clinic_id=i.clinic_id
       JOIN inventory_units su ON su.id=i.storage_unit_id AND su.clinic_id=i.clinic_id
       JOIN inventory_units au ON au.id=i.sale_unit_id AND au.clinic_id=i.clinic_id
       LEFT JOIN inventory_stock_movements m ON m.item_id=i.id AND m.clinic_id=i.clinic_id${warehouseMovementClause}
       LEFT JOIN inventory_batches b ON b.id=m.batch_id AND b.clinic_id=i.clinic_id
       LEFT JOIN (
         SELECT batch_id,SUM(quantity_delta) balance FROM inventory_stock_movements
         WHERE clinic_id=?${warehouseSubClause} GROUP BY batch_id
       ) bb ON bb.batch_id=b.id
       WHERE ${where.join(" AND ")}
       GROUP BY i.id, c.id, su.id, au.id ORDER BY i.name LIMIT ? OFFSET ?`,
      [...joinParams, ...params, limit, offset],
    );
    res.json({ items: rows.map(itemDto), page, limit, total: Number(total.count) });
  }));

  app.get("/api/inventory/items/:id/batches", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const item = await db.get(
      `SELECT i.id,i.name,u.symbol unit,c.depletion_strategy strategy
       FROM inventory_items i
       JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
       JOIN inventory_categories c ON c.id=i.category_id AND c.clinic_id=i.clinic_id
       WHERE i.clinic_id=? AND i.id=?`,
      [current.clinicId, String(req.params.id || "")],
    );
    if (!item) throw problem(404, "inventory_reference_not_found", "Позиция не найдена");
    const warehouseId = optionalText(req.query.warehouseId, 80);
    const warehouseFilter = warehouseId ? " AND l.warehouse_id=?" : "";
    const params = [
      current.clinicId,
      item.id,
      current.clinicId,
      current.clinicId,
      item.id,
      ...(warehouseId ? [warehouseId] : []),
    ];
    const batches = await db.all(
      `WITH ledger AS (
         SELECT batch_id,warehouse_id,SUM(quantity_delta) on_hand_quantity
         FROM inventory_stock_movements
         WHERE clinic_id=? AND item_id=?
         GROUP BY batch_id,warehouse_id
         HAVING SUM(quantity_delta)>0.0000001
       ), reserved AS (
         SELECT a.batch_id,r.warehouse_id,SUM(a.quantity) reserved_quantity
         FROM inventory_reservation_allocations a
         JOIN inventory_reservations r ON r.id=a.reservation_id AND r.clinic_id=a.clinic_id
         WHERE a.clinic_id=? AND r.status='active'
         GROUP BY a.batch_id,r.warehouse_id
       )
       SELECT b.id batchId,b.batch_number batchNumber,b.serial_number serialNumber,
         b.expires_at expiresAt,b.purchase_price unitCost,b.created_at receivedAt,
         w.id warehouseId,w.name warehouseName,
         l.on_hand_quantity onHandQuantity,COALESCE(r.reserved_quantity,0) reservedQuantity,
         l.on_hand_quantity-COALESCE(r.reserved_quantity,0) availableQuantity
       FROM ledger l
       JOIN inventory_batches b ON b.id=l.batch_id AND b.clinic_id=? AND b.item_id=?
       JOIN inventory_warehouses w ON w.id=l.warehouse_id AND w.clinic_id=b.clinic_id
       LEFT JOIN reserved r ON r.batch_id=l.batch_id AND r.warehouse_id=l.warehouse_id
       WHERE 1=1${warehouseFilter}
       ORDER BY CASE WHEN b.expires_at IS NULL THEN 1 ELSE 0 END,b.expires_at,b.created_at,w.name`,
      params,
    );
    res.json({
      item: { id: item.id, name: item.name, unit: item.unit, strategy: item.strategy === "fifo" ? "fifo" : "fefo" },
      batches: batches.map((row) => ({
        ...row,
        unitCost: Number(row.unitCost),
        onHandQuantity: Number(row.onHandQuantity),
        reservedQuantity: Number(row.reservedQuantity),
        availableQuantity: Math.max(0, Number(row.availableQuantity)),
      })),
    });
  }));

  app.get("/api/inventory/alerts", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const { page, limit, offset } = pagination(req.query);
    const expiryDays = Math.max(1, Math.min(365, Number.parseInt(req.query.expiryDays, 10) || 30));
    const balanceCte = `WITH balances AS (
      SELECT item_id,warehouse_id,batch_id,SUM(quantity_delta) quantity
      FROM inventory_stock_movements
      WHERE clinic_id=?
      GROUP BY item_id,warehouse_id,batch_id
    )`;
    const [lowStockTotal, lowStock, expectedTotal, expectedReceipts, expiryTotal, expiryAlerts] = await Promise.all([
      db.get(
        `SELECT COUNT(*) count FROM (
          SELECT i.id FROM inventory_items i
          LEFT JOIN inventory_stock_movements m ON m.clinic_id=i.clinic_id AND m.item_id=i.id
          WHERE i.clinic_id=? AND i.status='active' AND i.min_stock>0
          GROUP BY i.id HAVING COALESCE(SUM(m.quantity_delta),0)<=i.min_stock
        )`,
        [current.clinicId],
      ),
      db.all(
        `SELECT i.id itemId,i.name itemName,u.symbol unit,i.min_stock minStock,
          COALESCE(SUM(m.quantity_delta),0) onHandQuantity,
          COALESCE((SELECT SUM(l.quantity) FROM inventory_purchase_lines l
            JOIN inventory_purchase_documents p ON p.id=l.purchase_id AND p.clinic_id=l.clinic_id
            WHERE l.clinic_id=i.clinic_id AND l.item_id=i.id AND p.status='draft'),0) expectedPurchaseQuantity,
          COALESCE((SELECT SUM(a.shipped_quantity) FROM inventory_transfer_allocations a
            JOIN inventory_transfer_lines tl ON tl.id=a.line_id AND tl.clinic_id=a.clinic_id
            JOIN inventory_transfer_documents t ON t.id=a.transfer_id AND t.clinic_id=a.clinic_id
            WHERE a.clinic_id=i.clinic_id AND tl.item_id=i.id AND t.status='shipped'),0) inTransitQuantity
         FROM inventory_items i
         JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
         LEFT JOIN inventory_stock_movements m ON m.clinic_id=i.clinic_id AND m.item_id=i.id
         WHERE i.clinic_id=? AND i.status='active' AND i.min_stock>0
         GROUP BY i.id, u.symbol
         HAVING COALESCE(SUM(m.quantity_delta),0)<=i.min_stock
         ORDER BY (i.min_stock-COALESCE(SUM(m.quantity_delta),0)) DESC,i.name
         LIMIT ? OFFSET ?`,
        [current.clinicId, limit, offset],
      ),
      db.get(
        `SELECT
          (SELECT COUNT(*) FROM inventory_purchase_lines l
            JOIN inventory_purchase_documents p ON p.id=l.purchase_id AND p.clinic_id=l.clinic_id
            WHERE l.clinic_id=? AND p.status='draft')
          +(SELECT COUNT(*) FROM inventory_transfer_lines l
            JOIN inventory_transfer_documents t ON t.id=l.transfer_id AND t.clinic_id=l.clinic_id
            WHERE l.clinic_id=? AND t.status='shipped') count`,
        [current.clinicId, current.clinicId],
      ),
      db.all(
        `SELECT * FROM (
          SELECT 'purchase' sourceType,p.id sourceId,l.id sourceLineId,p.document_number documentNumber,
            p.expected_at expectedAt,p.created_at createdAt,l.item_id itemId,i.name itemName,
            u.symbol unit,l.quantity,w.id warehouseId,w.name warehouseName,s.name counterpartyName
          FROM inventory_purchase_lines l
          JOIN inventory_purchase_documents p ON p.id=l.purchase_id AND p.clinic_id=l.clinic_id
          JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
          JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
          JOIN inventory_warehouses w ON w.id=p.warehouse_id AND w.clinic_id=p.clinic_id
          JOIN inventory_suppliers s ON s.id=p.supplier_id AND s.clinic_id=p.clinic_id
          WHERE l.clinic_id=? AND p.status='draft'
          UNION ALL
          SELECT 'transfer' sourceType,t.id sourceId,l.id sourceLineId,t.document_number documentNumber,
            NULL expectedAt,t.shipped_at createdAt,l.item_id itemId,i.name itemName,
            u.symbol unit,SUM(a.shipped_quantity) quantity,w.id warehouseId,w.name warehouseName,
            fw.name counterpartyName
          FROM inventory_transfer_lines l
          JOIN inventory_transfer_documents t ON t.id=l.transfer_id AND t.clinic_id=l.clinic_id
          JOIN inventory_transfer_allocations a ON a.line_id=l.id AND a.transfer_id=t.id AND a.clinic_id=l.clinic_id
          JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
          JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
          JOIN inventory_warehouses w ON w.id=t.to_warehouse_id AND w.clinic_id=t.clinic_id
          JOIN inventory_warehouses fw ON fw.id=t.from_warehouse_id AND fw.clinic_id=t.clinic_id
          WHERE l.clinic_id=? AND t.status='shipped'
          GROUP BY l.id, t.id, t.document_number, t.shipped_at, i.name, u.symbol, w.id, w.name, fw.name
        ) sub ORDER BY sub."expectedAt" IS NULL,sub."expectedAt",sub."createdAt",sub."documentNumber" LIMIT ? OFFSET ?`,
        [current.clinicId, current.clinicId, limit, offset],
      ),
      db.get(
        `${balanceCte}
         SELECT COUNT(*) count FROM balances x
         JOIN inventory_batches b ON b.id=x.batch_id AND b.clinic_id=?
         WHERE x.quantity>0.0000001 AND b.expires_at IS NOT NULL
           AND date(b.expires_at)<=date('now','+' || ? || ' days')`,
        [current.clinicId, current.clinicId, expiryDays],
      ),
      db.all(
        `${balanceCte}
         SELECT b.id batchId,b.batch_number batchNumber,b.serial_number serialNumber,b.expires_at expiresAt,
           x.quantity,i.id itemId,i.name itemName,u.symbol unit,w.id warehouseId,w.name warehouseName,
           CAST(julianday(b.expires_at)-julianday(date('now')) AS INTEGER) daysUntilExpiry
         FROM balances x
         JOIN inventory_batches b ON b.id=x.batch_id AND b.clinic_id=?
         JOIN inventory_items i ON i.id=x.item_id AND i.clinic_id=b.clinic_id
         JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
         JOIN inventory_warehouses w ON w.id=x.warehouse_id AND w.clinic_id=b.clinic_id
         WHERE x.quantity>0.0000001 AND b.expires_at IS NOT NULL
           AND date(b.expires_at)<=date('now','+' || ? || ' days')
         ORDER BY date(b.expires_at),i.name,w.name LIMIT ? OFFSET ?`,
        [current.clinicId, current.clinicId, expiryDays, limit, offset],
      ),
    ]);
    res.json({
      generatedAt: new Date().toISOString(),
      expiryDays,
      page,
      limit,
      totals: {
        lowStock: Number(lowStockTotal.count),
        expectedReceipts: Number(expectedTotal.count),
        expiry: Number(expiryTotal.count),
      },
      lowStock: lowStock.map((row) => ({
        ...row,
        minStock: Number(row.minStock),
        onHandQuantity: Number(row.onHandQuantity),
        expectedPurchaseQuantity: Number(row.expectedPurchaseQuantity),
        inTransitQuantity: Number(row.inTransitQuantity),
      })),
      expectedReceipts: expectedReceipts.map((row) => ({ ...row, quantity: Number(row.quantity) })),
      expiryAlerts: expiryAlerts.map((row) => ({
        ...row,
        quantity: Number(row.quantity),
        daysUntilExpiry: Number(row.daysUntilExpiry),
      })),
    });
  }));

  app.get("/api/inventory/depletion-preview", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const requestedQuantity = positiveNumber(req.query.quantity, "Количество");
    res.json(await depletionPlan(db, current, req.query.itemId, req.query.warehouseId, requestedQuantity));
  }));

  app.get("/api/inventory/reservation-sources", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const sourceType = String(req.query.type || "");
    if (!RESERVATION_SOURCE_TYPES.has(sourceType)) {
      throw problem(400, "invalid_reservation_source", "Источник резерва должен быть приёмом или заказом");
    }
    if (sourceType === "appointment") {
      if (!req.currentUser.permissions?.includes("appointments.view")) {
        throw problem(403, "forbidden", "Нет права просмотра приёмов");
      }
      const items = await db.all(
        `SELECT id,appointment_at AS occurredAt,status,
          'Приём #' || id || ' · ' || pet_name AS label
         FROM clinic_appointments
         WHERE subdomain=? AND status NOT IN ('completed','cancelled','no_show')
         ORDER BY datetime(appointment_at),id LIMIT 100`,
        [current.subdomain],
      );
      return res.json({ items });
    }
    if (!req.currentUser.permissions?.includes("billing.invoices.view")) {
      throw problem(403, "forbidden", "Нет права просмотра заказов");
    }
    const items = await db.all(
      `SELECT i.id,i.invoice_date AS occurredAt,i.status,
        'Заказ #' || i.id || CASE WHEN c.full_name IS NULL THEN '' ELSE ' · ' || c.full_name END AS label
       FROM clinic_invoices i
       LEFT JOIN clients c ON c.id=i.canonical_client_id AND c.clinic_id=?
       WHERE i.subdomain=? AND i.status<>'cancelled'
       ORDER BY datetime(i.invoice_date) DESC,i.id DESC LIMIT 100`,
      [current.clinicId, current.subdomain],
    );
    res.json({ items });
  }));

  app.get("/api/inventory/reservations", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const { page, limit, offset } = pagination(req.query);
    const requestedStatus = String(req.query.status || "");
    const where = ["r.clinic_id=?"];
    const params = [current.clinicId];
    if (RESERVATION_STATUSES.has(requestedStatus)) {
      where.push("r.status=?");
      params.push(requestedStatus);
    }
    const total = await db.get(`SELECT COUNT(*) count FROM inventory_reservations r WHERE ${where.join(" AND ")}`, params);
    const reservations = await db.all(
      `SELECT r.id,r.source_type AS sourceType,r.source_id AS sourceId,r.source_label AS sourceLabel,
        r.status,r.note,r.release_reason AS releaseReason,r.created_at AS createdAt,r.released_at AS releasedAt,
        w.id warehouseId,w.name warehouseName,creator.name createdBy,releaser.name releasedBy
       FROM inventory_reservations r
       JOIN inventory_warehouses w ON w.id=r.warehouse_id AND w.clinic_id=r.clinic_id
       LEFT JOIN accounts creator ON creator.id=r.created_by_account_id
       LEFT JOIN accounts releaser ON releaser.id=r.released_by_account_id
       WHERE ${where.join(" AND ")}
       ORDER BY CASE r.status WHEN 'active' THEN 0 ELSE 1 END,datetime(r.created_at) DESC,r.id
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    if (!reservations.length) return res.json({ items: [], page, limit, total: Number(total.count) });
    const placeholders = reservations.map(() => "?").join(",");
    const lines = await db.all(
      `SELECT l.id,l.reservation_id AS reservationId,l.requested_quantity AS requestedQuantity,
        i.id itemId,i.name itemName,u.symbol unit,
        a.id allocationId,a.quantity,b.id batchId,b.batch_number AS batchNumber,
        b.serial_number AS serialNumber,b.expires_at AS expiresAt
       FROM inventory_reservation_lines l
       JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
       JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
       JOIN inventory_reservation_allocations a ON a.line_id=l.id AND a.reservation_id=l.reservation_id AND a.clinic_id=l.clinic_id
       JOIN inventory_batches b ON b.id=a.batch_id AND b.clinic_id=l.clinic_id
       WHERE l.clinic_id=? AND l.reservation_id IN (${placeholders})
       ORDER BY l.rowid,a.rowid`,
      [current.clinicId, ...reservations.map((entry) => entry.id)],
    );
    const linesByReservation = new Map();
    for (const row of lines) {
      if (!linesByReservation.has(row.reservationId)) linesByReservation.set(row.reservationId, new Map());
      const reservationLines = linesByReservation.get(row.reservationId);
      if (!reservationLines.has(row.id)) {
        reservationLines.set(row.id, {
          id: row.id,
          itemId: row.itemId,
          itemName: row.itemName,
          unit: row.unit,
          requestedQuantity: Number(row.requestedQuantity),
          allocations: [],
        });
      }
      reservationLines.get(row.id).allocations.push({
        id: row.allocationId,
        batchId: row.batchId,
        batchNumber: row.batchNumber,
        serialNumber: row.serialNumber,
        expiresAt: row.expiresAt,
        quantity: Number(row.quantity),
      });
    }
    res.json({
      items: reservations.map((reservation) => ({
        ...reservation,
        lines: [...(linesByReservation.get(reservation.id)?.values() || [])],
      })),
      page,
      limit,
      total: Number(total.count),
    });
  }));

  app.get("/api/inventory/transfers", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const { page, limit, offset } = pagination(req.query);
    const requestedStatus = String(req.query.status || "");
    const where = ["t.clinic_id=?"];
    const params = [current.clinicId];
    if (TRANSFER_STATUSES.has(requestedStatus)) {
      where.push("t.status=?");
      params.push(requestedStatus);
    }
    const total = await db.get(`SELECT COUNT(*) count FROM inventory_transfer_documents t WHERE ${where.join(" AND ")}`, params);
    const transfers = await db.all(
      `SELECT t.id,t.document_number AS documentNumber,t.document_date AS documentDate,t.status,t.note,
        t.discrepancy_reason AS discrepancyReason,t.cancel_reason AS cancelReason,
        t.created_at AS createdAt,t.shipped_at AS shippedAt,t.received_at AS receivedAt,t.cancelled_at AS cancelledAt,
        fw.id fromWarehouseId,fw.name fromWarehouseName,tw.id toWarehouseId,tw.name toWarehouseName,
        creator.name createdBy,shipper.name shippedBy,receiver.name receivedBy,canceller.name cancelledBy
       FROM inventory_transfer_documents t
       JOIN inventory_warehouses fw ON fw.id=t.from_warehouse_id AND fw.clinic_id=t.clinic_id
       JOIN inventory_warehouses tw ON tw.id=t.to_warehouse_id AND tw.clinic_id=t.clinic_id
       LEFT JOIN accounts creator ON creator.id=t.created_by_account_id
       LEFT JOIN accounts shipper ON shipper.id=t.shipped_by_account_id
       LEFT JOIN accounts receiver ON receiver.id=t.received_by_account_id
       LEFT JOIN accounts canceller ON canceller.id=t.cancelled_by_account_id
       WHERE ${where.join(" AND ")}
       ORDER BY CASE t.status WHEN 'shipped' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
         date(t.document_date) DESC,datetime(t.created_at) DESC,t.id
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    if (!transfers.length) return res.json({ items: [], page, limit, total: Number(total.count) });
    const placeholders = transfers.map(() => "?").join(",");
    const rows = await db.all(
      `SELECT l.id lineId,l.transfer_id AS transferId,l.requested_quantity AS requestedQuantity,
        i.id itemId,i.name itemName,u.symbol unit,
        a.id allocationId,a.batch_id AS batchId,a.shipped_quantity AS shippedQuantity,a.unit_cost AS unitCost,
        b.batch_number AS batchNumber,b.serial_number AS serialNumber,b.expires_at AS expiresAt,
        r.id receiptId,r.received_quantity AS receivedQuantity,r.variance_quantity AS varianceQuantity
       FROM inventory_transfer_lines l
       JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
       JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
       LEFT JOIN inventory_transfer_allocations a ON a.line_id=l.id AND a.transfer_id=l.transfer_id AND a.clinic_id=l.clinic_id
       LEFT JOIN inventory_batches b ON b.id=a.batch_id AND b.clinic_id=l.clinic_id
       LEFT JOIN inventory_transfer_receipts r ON r.allocation_id=a.id AND r.transfer_id=l.transfer_id AND r.clinic_id=l.clinic_id
       WHERE l.clinic_id=? AND l.transfer_id IN (${placeholders})
       ORDER BY l.id,a.id`,
      [current.clinicId, ...transfers.map((entry) => entry.id)],
    );
    const linesByTransfer = new Map();
    for (const row of rows) {
      if (!linesByTransfer.has(row.transferId)) linesByTransfer.set(row.transferId, new Map());
      const transferLines = linesByTransfer.get(row.transferId);
      if (!transferLines.has(row.lineId)) {
        transferLines.set(row.lineId, {
          id: row.lineId,
          itemId: row.itemId,
          itemName: row.itemName,
          unit: row.unit,
          requestedQuantity: Number(row.requestedQuantity),
          allocations: [],
        });
      }
      if (row.allocationId) {
        transferLines.get(row.lineId).allocations.push({
          id: row.allocationId,
          batchId: row.batchId,
          batchNumber: row.batchNumber,
          serialNumber: row.serialNumber,
          expiresAt: row.expiresAt,
          shippedQuantity: Number(row.shippedQuantity),
          unitCost: Number(row.unitCost),
          receivedQuantity: row.receiptId ? Number(row.receivedQuantity) : null,
          varianceQuantity: row.receiptId ? Number(row.varianceQuantity) : null,
        });
      }
    }
    res.json({
      items: transfers.map((transfer) => ({
        ...transfer,
        hasDiscrepancy: Boolean(transfer.discrepancyReason),
        lines: [...(linesByTransfer.get(transfer.id)?.values() || [])],
      })),
      page,
      limit,
      total: Number(total.count),
    });
  }));

  app.get("/api/inventory/counts", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const { page, limit, offset } = pagination(req.query);
    const requestedStatus = String(req.query.status || "");
    const where = ["c.clinic_id=?"];
    const params = [current.clinicId];
    if (COUNT_STATUSES.has(requestedStatus)) {
      where.push("c.status=?");
      params.push(requestedStatus);
    }
    const total = await db.get(`SELECT COUNT(*) count FROM inventory_count_documents c WHERE ${where.join(" AND ")}`, params);
    const counts = await db.all(
      `SELECT c.id,c.document_number AS documentNumber,c.document_date AS documentDate,c.status,
        c.latest_round_number AS latestRoundNumber,c.note,c.recount_reason AS recountReason,
        c.approval_reason AS approvalReason,c.cancel_reason AS cancelReason,
        c.created_at AS createdAt,c.counted_at AS countedAt,c.recount_requested_at AS recountRequestedAt,
        c.approved_at AS approvedAt,c.cancelled_at AS cancelledAt,
        w.id warehouseId,w.name warehouseName,
        creator.name createdBy,counter.name countedBy,recountRequester.name recountRequestedBy,
        approver.name approvedBy,canceller.name cancelledBy
       FROM inventory_count_documents c
       JOIN inventory_warehouses w ON w.id=c.warehouse_id AND w.clinic_id=c.clinic_id
       LEFT JOIN accounts creator ON creator.id=c.created_by_account_id
       LEFT JOIN accounts counter ON counter.id=c.counted_by_account_id
       LEFT JOIN accounts recountRequester ON recountRequester.id=c.recount_requested_by_account_id
       LEFT JOIN accounts approver ON approver.id=c.approved_by_account_id
       LEFT JOIN accounts canceller ON canceller.id=c.cancelled_by_account_id
       WHERE ${where.join(" AND ")}
       ORDER BY CASE c.status WHEN 'recount_requested' THEN 0 WHEN 'counted' THEN 1 WHEN 'draft' THEN 2 ELSE 3 END,
         date(c.document_date) DESC,datetime(c.created_at) DESC,c.id
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    if (!counts.length) return res.json({ items: [], page, limit, total: Number(total.count) });
    const placeholders = counts.map(() => "?").join(",");
    const entries = await db.all(
      `SELECT l.id lineId,l.count_id AS countId,i.id itemId,i.name itemName,u.symbol unit,
        i.track_serials AS trackSerials,b.id batchId,b.batch_number AS batchNumber,
        b.serial_number AS serialNumber,b.expires_at AS expiresAt,b.purchase_price AS unitCost,
        r.id roundId,r.round_number AS roundNumber,r.note AS roundNote,r.submitted_at AS submittedAt,
        submitter.name submittedBy,e.expected_quantity AS expectedQuantity,
        e.counted_quantity AS countedQuantity,e.variance_quantity AS varianceQuantity,
        e.reserved_quantity AS reservedQuantity
       FROM inventory_count_lines l
       JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
       JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
       JOIN inventory_batches b ON b.id=l.batch_id AND b.clinic_id=l.clinic_id
       LEFT JOIN inventory_count_rounds r ON r.count_id=l.count_id AND r.clinic_id=l.clinic_id
       LEFT JOIN accounts submitter ON submitter.id=r.submitted_by_account_id
       LEFT JOIN inventory_count_entries e ON e.round_id=r.id AND e.line_id=l.id
         AND e.count_id=l.count_id AND e.clinic_id=l.clinic_id
       WHERE l.clinic_id=? AND l.count_id IN (${placeholders})
       ORDER BY l.count_id,i.name,b.created_at,b.id,r.round_number`,
      [current.clinicId, ...counts.map((entry) => entry.id)],
    );
    const linesByCount = new Map();
    for (const row of entries) {
      if (!linesByCount.has(row.countId)) linesByCount.set(row.countId, new Map());
      const lines = linesByCount.get(row.countId);
      if (!lines.has(row.lineId)) {
        lines.set(row.lineId, {
          id: row.lineId,
          itemId: row.itemId,
          itemName: row.itemName,
          unit: row.unit,
          trackSerials: Boolean(row.trackSerials),
          batchId: row.batchId,
          batchNumber: row.batchNumber,
          serialNumber: row.serialNumber,
          expiresAt: row.expiresAt,
          unitCost: Number(row.unitCost),
          rounds: [],
        });
      }
      if (row.roundId) {
        lines.get(row.lineId).rounds.push({
          id: row.roundId,
          roundNumber: Number(row.roundNumber),
          note: row.roundNote,
          submittedAt: row.submittedAt,
          submittedBy: row.submittedBy || "",
          expectedQuantity: Number(row.expectedQuantity),
          countedQuantity: Number(row.countedQuantity),
          varianceQuantity: Number(row.varianceQuantity),
          reservedQuantity: Number(row.reservedQuantity),
        });
      }
    }
    res.json({
      items: counts.map((count) => ({
        ...count,
        hasVariance: [...(linesByCount.get(count.id)?.values() || [])].some((line) => (
          line.rounds.some((round) => round.roundNumber === count.latestRoundNumber && Math.abs(round.varianceQuantity) > 0.0000001)
        )),
        lines: [...(linesByCount.get(count.id)?.values() || [])],
      })),
      page,
      limit,
      total: Number(total.count),
    });
  }));

  app.get("/api/inventory/movements", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const { page, limit, offset } = pagination(req.query);
    const where = ["m.clinic_id=?"];
    const params = [current.clinicId];
    if (req.query.itemId) {
      where.push("m.item_id=?");
      params.push(String(req.query.itemId));
    }
    if (req.query.warehouseId) {
      where.push("m.warehouse_id=?");
      params.push(String(req.query.warehouseId));
    }
    const total = await db.get(`SELECT COUNT(*) count FROM inventory_stock_movements m WHERE ${where.join(" AND ")}`, params);
    const items = await db.all(
      `SELECT m.id,m.movement_type AS movementType,m.quantity_delta AS quantityDelta,m.unit_cost AS unitCost,
        m.source_type AS sourceType,m.source_id AS sourceId,m.note,m.reverses_movement_id AS reversesMovementId,m.created_at AS createdAt,
        i.id itemId,i.name itemName,u.symbol unit,w.id warehouseId,w.name warehouseName,
        b.batch_number AS batchNumber,b.serial_number AS serialNumber,b.expires_at AS expiresAt,
        a.name actorName,
        EXISTS(
          SELECT 1 FROM inventory_stock_movements rev
          WHERE rev.clinic_id=m.clinic_id AND rev.reverses_movement_id=m.id
        ) AS isReversed
       FROM inventory_stock_movements m
       JOIN inventory_items i ON i.id=m.item_id AND i.clinic_id=m.clinic_id
       JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
       JOIN inventory_warehouses w ON w.id=m.warehouse_id AND w.clinic_id=m.clinic_id
       JOIN inventory_batches b ON b.id=m.batch_id AND b.clinic_id=m.clinic_id
       LEFT JOIN accounts a ON a.id=m.actor_account_id
       WHERE ${where.join(" AND ")} ORDER BY datetime(m.created_at) DESC,m.id DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    res.json({
      items: items.map((row) => ({
        ...row,
        quantityDelta: Number(row.quantityDelta),
        unitCost: Number(row.unitCost),
        isReversed: Boolean(row.isReversed),
      })),
      page,
      limit,
      total: Number(total.count),
    });
  }));

  app.get("/api/inventory/purchases", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const { page, limit, offset } = pagination(req.query);
    const requestedStatus = String(req.query.status || "");
    const where = ["p.clinic_id=?"];
    const params = [current.clinicId];
    if (PURCHASE_STATUSES.has(requestedStatus)) {
      where.push("p.status=?");
      params.push(requestedStatus);
    }
    const total = await db.get(`SELECT COUNT(*) count FROM inventory_purchase_documents p WHERE ${where.join(" AND ")}`, params);
    const items = await db.all(
      `SELECT p.id,p.document_number AS documentNumber,p.document_date AS documentDate,p.status,p.note,
        p.expected_at AS expectedAt,p.subtotal,p.tax_total AS taxTotal,p.total,p.created_at AS createdAt,p.posted_at AS postedAt,
        s.id supplierId,s.name supplierName,w.id warehouseId,w.name warehouseName,COUNT(l.id) lineCount
       FROM inventory_purchase_documents p
       JOIN inventory_suppliers s ON s.id=p.supplier_id AND s.clinic_id=p.clinic_id
       JOIN inventory_warehouses w ON w.id=p.warehouse_id AND w.clinic_id=p.clinic_id
       LEFT JOIN inventory_purchase_lines l ON l.purchase_id=p.id AND l.clinic_id=p.clinic_id
       WHERE ${where.join(" AND ")} GROUP BY p.id, s.id, w.id
       ORDER BY date(p.document_date) DESC,datetime(p.created_at) DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    res.json({ items, page, limit, total: Number(total.count) });
  }));

  app.get("/api/inventory/purchases/:id", ...requirePermission("inventory.view"), route(async (req, res) => {
    const current = actor(req);
    const purchase = await tenantRow(db, "inventory_purchase_documents", current.clinicId, req.params.id, "Поставка");
    const lines = await db.all(
      `SELECT l.id,l.item_id AS itemId,i.name itemName,u.symbol unit,l.quantity,l.unit_price AS unitPrice,
        l.tax_rate AS taxRate,l.batch_number AS batchNumber,l.serial_number AS serialNumber,l.expires_at AS expiresAt,
        l.subtotal,l.tax_amount AS taxAmount,l.total
       FROM inventory_purchase_lines l
       JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
       JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
       WHERE l.clinic_id=? AND l.purchase_id=? ORDER BY l.rowid`,
      [current.clinicId, purchase.id],
    );
    res.json({ purchase: {
      id: purchase.id,
      supplierId: purchase.supplier_id,
      warehouseId: purchase.warehouse_id,
      documentNumber: purchase.document_number,
      documentDate: purchase.document_date,
      expectedAt: purchase.expected_at,
      status: purchase.status,
      note: purchase.note,
      subtotal: Number(purchase.subtotal),
      taxTotal: Number(purchase.tax_total),
      total: Number(purchase.total),
      createdAt: purchase.created_at,
      postedAt: purchase.posted_at,
    }, lines });
  }));

  app.post("/api/inventory/reservations", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const sourceType = String(req.body.sourceType || "");
    const lines = Array.isArray(req.body.lines) ? req.body.lines : [];
    if (!lines.length || lines.length > 100) {
      throw problem(400, "invalid_reservation_lines", "Резерв должен содержать от 1 до 100 позиций");
    }
    const reservationId = crypto.randomUUID();
    await withTransaction(db, async (tx) => {
      const warehouse = await activeRow(tx, "inventory_warehouses", current.clinicId, req.body.warehouseId, "Склад");
      const source = await validateReservationSource(tx, current, req.currentUser, sourceType, req.body.sourceId);
      const duplicate = await tx.get(
        `SELECT id FROM inventory_reservations
         WHERE clinic_id=? AND warehouse_id=? AND source_type=? AND source_id=? AND status='active'`,
        [current.clinicId, warehouse.id, sourceType, source.sourceId],
      );
      if (duplicate) {
        throw problem(409, "active_reservation_exists", "Для этого источника и склада уже существует активный резерв");
      }
      const seenItems = new Set();
      const normalizedLines = [];
      for (const input of lines) {
        const itemId = String(input.itemId || "");
        if (seenItems.has(itemId)) {
          throw problem(400, "duplicate_reservation_item", "Одна позиция не должна повторяться в резерве");
        }
        seenItems.add(itemId);
        const quantity = positiveNumber(input.quantity, "Количество");
        const plan = await depletionPlan(tx, current, itemId, warehouse.id, quantity);
        if (!plan.sufficient) {
          throw problem(
            409,
            "insufficient_inventory",
            `Недостаточно «${plan.item.name}»: доступно ${plan.allocatedQuantity} ${plan.item.unit}, требуется ${quantity}`,
          );
        }
        normalizedLines.push({ id: crypto.randomUUID(), plan, quantity });
      }
      await tx.run(
        `INSERT INTO inventory_reservations
         (id,clinic_id,warehouse_id,source_type,source_id,source_label,note,created_by_account_id)
         VALUES (?,?,?,?,?,?,?,?)`,
        [
          reservationId,
          current.clinicId,
          warehouse.id,
          sourceType,
          source.sourceId,
          source.sourceLabel,
          optionalText(req.body.note, 500),
          current.accountId,
        ],
      );
      for (const line of normalizedLines) {
        await tx.run(
          `INSERT INTO inventory_reservation_lines
           (id,clinic_id,reservation_id,item_id,requested_quantity) VALUES (?,?,?,?,?)`,
          [line.id, current.clinicId, reservationId, line.plan.item.id, line.quantity],
        );
        for (const allocation of line.plan.allocations) {
          await tx.run(
            `INSERT INTO inventory_reservation_allocations
             (id,clinic_id,reservation_id,line_id,batch_id,quantity) VALUES (?,?,?,?,?,?)`,
            [crypto.randomUUID(), current.clinicId, reservationId, line.id, allocation.batchId, allocation.quantity],
          );
        }
      }
      await audit(tx, req, "create", "inventory_reservation", reservationId, {
        sourceType,
        sourceId: source.sourceId,
        warehouseId: warehouse.id,
        lineCount: normalizedLines.length,
        totalQuantity: normalizedLines.reduce((sum, line) => sum + line.quantity, 0),
      });
    });
    res.status(201).json({ id: reservationId, status: "active" });
  }));

  app.post("/api/inventory/reservations/:id/release", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const reason = requiredText(req.body.reason, "Причина", 500);
    const result = await withTransaction(db, async (tx) => {
      const reservation = await tenantRow(tx, "inventory_reservations", current.clinicId, req.params.id, "Резерв");
      if (reservation.status === "released") {
        return { id: reservation.id, status: "released", replayed: true };
      }
      await tx.run(
        `UPDATE inventory_reservations
         SET status='released',release_reason=?,released_by_account_id=?,released_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status='active'`,
        [reason, current.accountId, current.clinicId, reservation.id],
      );
      await audit(tx, req, "release", "inventory_reservation", reservation.id, {
        sourceType: reservation.source_type,
        sourceId: reservation.source_id,
        reason,
      });
      return { id: reservation.id, status: "released", replayed: false };
    });
    res.json(result);
  }));

  app.post("/api/inventory/transfers", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const lines = Array.isArray(req.body.lines) ? req.body.lines : [];
    if (!lines.length || lines.length > 100) {
      throw problem(400, "invalid_transfer_lines", "Перемещение должно содержать от 1 до 100 позиций");
    }
    const id = crypto.randomUUID();
    await withTransaction(db, async (tx) => {
      const fromWarehouse = await activeRow(tx, "inventory_warehouses", current.clinicId, req.body.fromWarehouseId, "Склад отправления");
      const toWarehouse = await activeRow(tx, "inventory_warehouses", current.clinicId, req.body.toWarehouseId, "Склад назначения");
      if (fromWarehouse.id === toWarehouse.id) {
        throw problem(400, "same_transfer_warehouse", "Склады отправления и назначения должны различаться");
      }
      const seenItems = new Set();
      const normalizedLines = [];
      for (const input of lines) {
        const item = await activeRow(tx, "inventory_items", current.clinicId, input.itemId, "Позиция");
        if (seenItems.has(item.id)) {
          throw problem(400, "duplicate_transfer_item", "Одна позиция не должна повторяться в перемещении");
        }
        seenItems.add(item.id);
        normalizedLines.push({
          id: crypto.randomUUID(),
          item,
          quantity: positiveNumber(input.quantity, "Количество"),
        });
      }
      const documentNumber = requiredText(req.body.documentNumber, "Номер перемещения", 120);
      const documentDate = isoDate(req.body.documentDate, "Дата перемещения", true);
      await tx.run(
        `INSERT INTO inventory_transfer_documents
         (id,clinic_id,from_warehouse_id,to_warehouse_id,document_number,document_date,note,created_by_account_id)
         VALUES (?,?,?,?,?,?,?,?)`,
        [id, current.clinicId, fromWarehouse.id, toWarehouse.id, documentNumber, documentDate, optionalText(req.body.note), current.accountId],
      );
      for (const line of normalizedLines) {
        await tx.run(
          `INSERT INTO inventory_transfer_lines
           (id,clinic_id,transfer_id,item_id,requested_quantity) VALUES (?,?,?,?,?)`,
          [line.id, current.clinicId, id, line.item.id, line.quantity],
        );
      }
      await audit(tx, req, "create", "inventory_transfer", id, {
        documentNumber,
        fromWarehouseId: fromWarehouse.id,
        toWarehouseId: toWarehouse.id,
        lineCount: normalizedLines.length,
      });
    });
    res.status(201).json({ id, status: "draft" });
  }));

  app.post("/api/inventory/transfers/:id/ship", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const result = await withTransaction(db, async (tx) => {
      const transfer = await tenantRow(tx, "inventory_transfer_documents", current.clinicId, req.params.id, "Перемещение");
      if (transfer.status !== "draft") {
        throw problem(409, "transfer_not_draft", "Отправить можно только черновик перемещения");
      }
      await activeRow(tx, "inventory_warehouses", current.clinicId, transfer.from_warehouse_id, "Склад отправления");
      await activeRow(tx, "inventory_warehouses", current.clinicId, transfer.to_warehouse_id, "Склад назначения");
      const lines = await tx.all(
        `SELECT l.id,l.item_id,l.requested_quantity,i.status item_status
         FROM inventory_transfer_lines l
         JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
         WHERE l.clinic_id=? AND l.transfer_id=? ORDER BY l.rowid`,
        [current.clinicId, transfer.id],
      );
      const allocationIds = [];
      const movementIds = [];
      for (const line of lines) {
        if (line.item_status !== "active") {
          throw problem(409, "transfer_item_inactive", "В перемещении есть деактивированная позиция");
        }
        const plan = await depletionPlan(tx, current, line.item_id, transfer.from_warehouse_id, Number(line.requested_quantity));
        if (!plan.sufficient) {
          throw problem(
            409,
            "insufficient_inventory",
            `Недостаточно «${plan.item.name}»: доступно ${plan.allocatedQuantity} ${plan.item.unit}, требуется ${line.requested_quantity}`,
          );
        }
        for (const allocation of plan.allocations) {
          const allocationId = crypto.randomUUID();
          const movementId = await appendMovement(tx, current, {
            itemId: line.item_id,
            warehouseId: transfer.from_warehouse_id,
            batchId: allocation.batchId,
            movementType: "receipt",
            quantityDelta: -allocation.quantity,
            unitCost: allocation.unitCost,
            sourceType: "transfer_shipment",
            sourceId: transfer.id,
            sourceLineId: allocationId,
            note: `${transfer.document_number} · отправка`,
          });
          await tx.run(
            `INSERT INTO inventory_transfer_allocations
             (id,clinic_id,transfer_id,line_id,batch_id,shipped_quantity,unit_cost,shipment_movement_id)
             VALUES (?,?,?,?,?,?,?,?)`,
            [allocationId, current.clinicId, transfer.id, line.id, allocation.batchId, allocation.quantity, allocation.unitCost, movementId],
          );
          allocationIds.push(allocationId);
          movementIds.push(movementId);
        }
      }
      await tx.run(
        `UPDATE inventory_transfer_documents
         SET status='shipped',shipped_by_account_id=?,shipped_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status='draft'`,
        [current.accountId, current.clinicId, transfer.id],
      );
      await audit(tx, req, "ship", "inventory_transfer", transfer.id, {
        fromWarehouseId: transfer.from_warehouse_id,
        toWarehouseId: transfer.to_warehouse_id,
        allocationIds,
        movementIds,
      });
      return { allocationIds, movementIds };
    });
    res.json({ id: req.params.id, status: "shipped", ...result });
  }));

  app.post("/api/inventory/transfers/:id/receive", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const submitted = Array.isArray(req.body.allocations) ? req.body.allocations : [];
    const result = await withTransaction(db, async (tx) => {
      const transfer = await tenantRow(tx, "inventory_transfer_documents", current.clinicId, req.params.id, "Перемещение");
      if (transfer.status !== "shipped") {
        throw problem(409, "transfer_not_shipped", "Принять можно только отправленное перемещение");
      }
      await tenantRow(tx, "inventory_warehouses", current.clinicId, transfer.to_warehouse_id, "Склад назначения");
      const allocations = await tx.all(
        `SELECT a.*,l.item_id,i.track_serials
         FROM inventory_transfer_allocations a
         JOIN inventory_transfer_lines l ON l.id=a.line_id AND l.transfer_id=a.transfer_id AND l.clinic_id=a.clinic_id
         JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
         WHERE a.clinic_id=? AND a.transfer_id=? ORDER BY a.rowid`,
        [current.clinicId, transfer.id],
      );
      if (submitted.length !== allocations.length) {
        throw problem(400, "invalid_transfer_receipt", "Укажите принятое количество для каждой отправленной партии");
      }
      const submittedById = new Map();
      for (const input of submitted) {
        const allocationId = String(input.allocationId || "");
        if (!allocationId || submittedById.has(allocationId)) {
          throw problem(400, "invalid_transfer_receipt", "Каждая отправленная партия должна встречаться один раз");
        }
        submittedById.set(allocationId, positiveNumber(input.receivedQuantity, "Принятое количество", { allowZero: true }));
      }
      const normalized = [];
      let hasDiscrepancy = false;
      for (const allocation of allocations) {
        if (!submittedById.has(allocation.id)) {
          throw problem(400, "invalid_transfer_receipt", "В приёмке отсутствует отправленная партия");
        }
        const receivedQuantity = submittedById.get(allocation.id);
        const shippedQuantity = Number(allocation.shipped_quantity);
        if (receivedQuantity - shippedQuantity > 0.0000001) {
          throw problem(409, "transfer_receipt_overage", "Принятое количество не может превышать отправленное");
        }
        if (allocation.track_serials && receivedQuantity !== 0 && Math.abs(receivedQuantity - shippedQuantity) > 0.0000001) {
          throw problem(400, "serial_transfer_quantity_invalid", "Серийная позиция принимается полностью либо отмечается как непринятая");
        }
        const varianceQuantity = Math.round((receivedQuantity - shippedQuantity) * 1e6) / 1e6;
        if (Math.abs(varianceQuantity) > 0.0000001) hasDiscrepancy = true;
        normalized.push({ allocation, shippedQuantity, receivedQuantity, varianceQuantity });
      }
      const discrepancyReason = optionalText(req.body.discrepancyReason, 500);
      if (hasDiscrepancy && !discrepancyReason) {
        throw problem(400, "transfer_discrepancy_reason_required", "Укажите причину расхождения");
      }
      const receiptIds = [];
      const movementIds = [];
      for (const entry of normalized) {
        let movementId = null;
        if (entry.receivedQuantity > 0.0000001) {
          movementId = await appendMovement(tx, current, {
            itemId: entry.allocation.item_id,
            warehouseId: transfer.to_warehouse_id,
            batchId: entry.allocation.batch_id,
            movementType: "receipt",
            quantityDelta: entry.receivedQuantity,
            unitCost: Number(entry.allocation.unit_cost),
            sourceType: "transfer_receipt",
            sourceId: transfer.id,
            sourceLineId: entry.allocation.id,
            note: `${transfer.document_number} · приёмка${entry.varianceQuantity ? " с расхождением" : ""}`,
          });
          movementIds.push(movementId);
        }
        const receiptId = crypto.randomUUID();
        await tx.run(
          `INSERT INTO inventory_transfer_receipts
           (id,clinic_id,transfer_id,allocation_id,expected_quantity,received_quantity,variance_quantity,receipt_movement_id)
           VALUES (?,?,?,?,?,?,?,?)`,
          [
            receiptId,
            current.clinicId,
            transfer.id,
            entry.allocation.id,
            entry.shippedQuantity,
            entry.receivedQuantity,
            entry.varianceQuantity,
            movementId,
          ],
        );
        receiptIds.push(receiptId);
      }
      await tx.run(
        `UPDATE inventory_transfer_documents
         SET status='received',discrepancy_reason=?,received_by_account_id=?,received_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status='shipped'`,
        [discrepancyReason, current.accountId, current.clinicId, transfer.id],
      );
      await audit(tx, req, "receive", "inventory_transfer", transfer.id, {
        fromWarehouseId: transfer.from_warehouse_id,
        toWarehouseId: transfer.to_warehouse_id,
        hasDiscrepancy,
        discrepancyReason,
        receiptIds,
        movementIds,
        totalShipped: normalized.reduce((sum, entry) => sum + entry.shippedQuantity, 0),
        totalReceived: normalized.reduce((sum, entry) => sum + entry.receivedQuantity, 0),
      });
      return { hasDiscrepancy, receiptIds, movementIds };
    });
    res.json({ id: req.params.id, status: "received", ...result });
  }));

  app.post("/api/inventory/transfers/:id/cancel", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const reason = requiredText(req.body.reason, "Причина отмены", 500);
    await withTransaction(db, async (tx) => {
      const transfer = await tenantRow(tx, "inventory_transfer_documents", current.clinicId, req.params.id, "Перемещение");
      if (transfer.status !== "draft") {
        throw problem(409, "transfer_not_draft", "Отменить можно только черновик перемещения");
      }
      await tx.run(
        `UPDATE inventory_transfer_documents
         SET status='cancelled',cancel_reason=?,cancelled_by_account_id=?,cancelled_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status='draft'`,
        [reason, current.accountId, current.clinicId, transfer.id],
      );
      await audit(tx, req, "cancel", "inventory_transfer", transfer.id, { reason });
    });
    res.json({ id: req.params.id, status: "cancelled" });
  }));

  app.post("/api/inventory/counts", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const id = crypto.randomUUID();
    const itemIds = [...new Set((Array.isArray(req.body.itemIds) ? req.body.itemIds : []).map(String).filter(Boolean))];
    if (!itemIds.length || itemIds.length > 200) {
      throw problem(400, "invalid_count_items", "Выберите от 1 до 200 позиций для инвентаризации");
    }
    const lineCount = await withTransaction(db, async (tx) => {
      const warehouse = await activeRow(tx, "inventory_warehouses", current.clinicId, req.body.warehouseId, "Склад");
      const placeholders = itemIds.map(() => "?").join(",");
      const existingItems = await tx.all(
        `SELECT id FROM inventory_items WHERE clinic_id=? AND status='active' AND id IN (${placeholders})`,
        [current.clinicId, ...itemIds],
      );
      if (existingItems.length !== itemIds.length) {
        throw problem(404, "inventory_reference_not_found", "Одна из позиций не найдена или деактивирована");
      }
      const batches = await tx.all(
        `SELECT m.item_id AS itemId,m.batch_id AS batchId,SUM(m.quantity_delta) AS quantity
         FROM inventory_stock_movements m
         WHERE m.clinic_id=? AND m.warehouse_id=? AND m.item_id IN (${placeholders})
         GROUP BY m.item_id,m.batch_id
         HAVING SUM(m.quantity_delta)>0.0000001
         ORDER BY m.item_id,m.batch_id`,
        [current.clinicId, warehouse.id, ...itemIds],
      );
      if (!batches.length) {
        throw problem(409, "inventory_count_empty", "У выбранных позиций нет фактического остатка на этом складе");
      }
      await tx.run(
        `INSERT INTO inventory_count_documents
         (id,clinic_id,warehouse_id,document_number,document_date,note,created_by_account_id)
         VALUES (?,?,?,?,?,?,?)`,
        [
          id,
          current.clinicId,
          warehouse.id,
          requiredText(req.body.documentNumber, "Номер документа", 120),
          isoDate(req.body.documentDate, "Дата документа", true),
          optionalText(req.body.note),
          current.accountId,
        ],
      );
      for (const batch of batches) {
        await tx.run(
          "INSERT INTO inventory_count_lines (id,clinic_id,count_id,item_id,batch_id) VALUES (?,?,?,?,?)",
          [crypto.randomUUID(), current.clinicId, id, batch.itemId, batch.batchId],
        );
      }
      await audit(tx, req, "create", "inventory_count", id, {
        warehouseId: warehouse.id,
        itemIds,
        lineCount: batches.length,
      });
      return batches.length;
    });
    res.status(201).json({ id, status: "draft", lineCount });
  }));

  app.post("/api/inventory/counts/:id/submit", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const rawEntries = Array.isArray(req.body.entries) ? req.body.entries : [];
    const result = await withTransaction(db, async (tx) => {
      const count = await tenantRow(tx, "inventory_count_documents", current.clinicId, req.params.id, "Инвентаризация");
      if (!["draft", "recount_requested"].includes(count.status)) {
        throw problem(409, "inventory_count_not_open", "Подсчёт доступен только для черновика или запрошенного пересчёта");
      }
      const lines = await tx.all(
        `SELECT l.id,l.item_id AS itemId,l.batch_id AS batchId,i.track_serials AS trackSerials,
          COALESCE((SELECT SUM(m.quantity_delta) FROM inventory_stock_movements m
            WHERE m.clinic_id=l.clinic_id AND m.warehouse_id=? AND m.item_id=l.item_id AND m.batch_id=l.batch_id),0) expectedQuantity,
          COALESCE((SELECT SUM(a.quantity) FROM inventory_reservation_allocations a
            JOIN inventory_reservations r ON r.id=a.reservation_id AND r.clinic_id=a.clinic_id
            WHERE a.clinic_id=l.clinic_id AND a.batch_id=l.batch_id AND r.warehouse_id=? AND r.status='active'),0) reservedQuantity
         FROM inventory_count_lines l
         JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
         WHERE l.clinic_id=? AND l.count_id=? ORDER BY l.rowid`,
        [count.warehouse_id, count.warehouse_id, current.clinicId, count.id],
      );
      const byLine = new Map();
      for (const entry of rawEntries) {
        const lineId = String(entry?.lineId || "");
        if (!lineId || byLine.has(lineId)) throw problem(400, "invalid_count_entries", "Каждая партия должна быть указана один раз");
        byLine.set(lineId, entry);
      }
      if (byLine.size !== lines.length || lines.some((line) => !byLine.has(line.id))) {
        throw problem(400, "invalid_count_entries", "Укажите фактическое количество для каждой партии");
      }
      const roundNumber = Number(count.latest_round_number) + 1;
      const roundId = crypto.randomUUID();
      await tx.run(
        `INSERT INTO inventory_count_rounds
         (id,clinic_id,count_id,round_number,note,submitted_by_account_id)
         VALUES (?,?,?,?,?,?)`,
        [roundId, current.clinicId, count.id, roundNumber, optionalText(req.body.note), current.accountId],
      );
      let varianceCount = 0;
      let varianceTotal = 0;
      for (const line of lines) {
        const countedQuantity = positiveNumber(byLine.get(line.id).countedQuantity, "Фактическое количество", { allowZero: true });
        if (line.trackSerials && ![0, 1].includes(countedQuantity)) {
          throw problem(400, "serial_count_invalid", "Серийная партия допускает фактическое количество только 0 или 1");
        }
        const expectedQuantity = Math.round(Number(line.expectedQuantity) * 1e6) / 1e6;
        const varianceQuantity = Math.round((countedQuantity - expectedQuantity) * 1e6) / 1e6;
        if (Math.abs(varianceQuantity) > 0.0000001) varianceCount += 1;
        varianceTotal = Math.round((varianceTotal + varianceQuantity) * 1e6) / 1e6;
        await tx.run(
          `INSERT INTO inventory_count_entries
           (id,clinic_id,count_id,round_id,line_id,expected_quantity,counted_quantity,variance_quantity,reserved_quantity)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          [
            crypto.randomUUID(),
            current.clinicId,
            count.id,
            roundId,
            line.id,
            expectedQuantity,
            countedQuantity,
            varianceQuantity,
            Number(line.reservedQuantity),
          ],
        );
      }
      await tx.run(
        `UPDATE inventory_count_documents
         SET status='counted',latest_round_number=?,counted_by_account_id=?,counted_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status=?`,
        [roundNumber, current.accountId, current.clinicId, count.id, count.status],
      );
      await audit(tx, req, roundNumber === 1 ? "count" : "recount", "inventory_count", count.id, {
        roundNumber,
        varianceCount,
        varianceTotal,
      });
      return { roundId, roundNumber, varianceCount, varianceTotal };
    });
    res.json({ id: req.params.id, status: "counted", ...result });
  }));

  app.post("/api/inventory/counts/:id/request-recount", ...requirePermission("inventory.approve"), route(async (req, res) => {
    const current = actor(req);
    const reason = requiredText(req.body.reason, "Причина повторного пересчёта", 500);
    await withTransaction(db, async (tx) => {
      const count = await tenantRow(tx, "inventory_count_documents", current.clinicId, req.params.id, "Инвентаризация");
      if (count.status !== "counted") throw problem(409, "inventory_count_not_counted", "Повторный пересчёт можно запросить только после подсчёта");
      await tx.run(
        `UPDATE inventory_count_documents
         SET status='recount_requested',recount_reason=?,recount_requested_by_account_id=?,recount_requested_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status='counted'`,
        [reason, current.accountId, current.clinicId, count.id],
      );
      await audit(tx, req, "request_recount", "inventory_count", count.id, {
        reason,
        previousRoundNumber: Number(count.latest_round_number),
      });
    });
    res.json({ id: req.params.id, status: "recount_requested" });
  }));

  app.post("/api/inventory/counts/:id/approve", ...requirePermission("inventory.approve"), route(async (req, res) => {
    const current = actor(req);
    const movementIds = await withTransaction(db, async (tx) => {
      const count = await tenantRow(tx, "inventory_count_documents", current.clinicId, req.params.id, "Инвентаризация");
      if (count.status !== "counted") throw problem(409, "inventory_count_not_counted", "Подтвердить можно только завершённый подсчёт");
      const entries = await tx.all(
        `SELECT e.line_id AS lineId,e.expected_quantity AS expectedQuantity,e.counted_quantity AS countedQuantity,
          l.item_id AS itemId,l.batch_id AS batchId,b.purchase_price AS unitCost,
          COALESCE((SELECT SUM(m.quantity_delta) FROM inventory_stock_movements m
            WHERE m.clinic_id=l.clinic_id AND m.warehouse_id=? AND m.item_id=l.item_id AND m.batch_id=l.batch_id),0) currentQuantity,
          COALESCE((SELECT SUM(a.quantity) FROM inventory_reservation_allocations a
            JOIN inventory_reservations r ON r.id=a.reservation_id AND r.clinic_id=a.clinic_id
            WHERE a.clinic_id=l.clinic_id AND a.batch_id=l.batch_id AND r.warehouse_id=? AND r.status='active'),0) reservedQuantity
         FROM inventory_count_entries e
         JOIN inventory_count_rounds r ON r.id=e.round_id AND r.count_id=e.count_id AND r.clinic_id=e.clinic_id
         JOIN inventory_count_lines l ON l.id=e.line_id AND l.count_id=e.count_id AND l.clinic_id=e.clinic_id
         JOIN inventory_batches b ON b.id=l.batch_id AND b.clinic_id=l.clinic_id
         WHERE e.clinic_id=? AND e.count_id=? AND r.round_number=?
         ORDER BY l.rowid`,
        [count.warehouse_id, count.warehouse_id, current.clinicId, count.id, count.latest_round_number],
      );
      if (!entries.length) throw problem(409, "inventory_count_empty", "У подсчёта нет строк для подтверждения");
      const stale = entries.some((entry) => Math.abs(Number(entry.currentQuantity) - Number(entry.expectedQuantity)) > 0.0000001);
      if (stale) {
        throw problem(409, "inventory_count_stale", "После подсчёта были движения. Запросите повторный пересчёт перед подтверждением");
      }
      const belowReserved = entries.find((entry) => Number(entry.countedQuantity) + 0.0000001 < Number(entry.reservedQuantity));
      if (belowReserved) {
        throw problem(409, "inventory_count_below_reserved", "Фактический остаток ниже активного резерва. Сначала освободите или скорректируйте резерв");
      }
      const hasVariance = entries.some((entry) => Math.abs(Number(entry.countedQuantity) - Number(entry.currentQuantity)) > 0.0000001);
      const reason = hasVariance
        ? requiredText(req.body.reason, "Причина подтверждения расхождения", 500)
        : optionalText(req.body.reason, 500);
      const createdMovementIds = [];
      for (const entry of entries) {
        const quantityDelta = Math.round((Number(entry.countedQuantity) - Number(entry.currentQuantity)) * 1e6) / 1e6;
        if (Math.abs(quantityDelta) <= 0.0000001) continue;
        createdMovementIds.push(await appendMovement(tx, current, {
          itemId: entry.itemId,
          warehouseId: count.warehouse_id,
          batchId: entry.batchId,
          movementType: "reversal",
          quantityDelta,
          unitCost: Number(entry.unitCost),
          sourceType: "inventory_count_approval",
          sourceId: count.id,
          sourceLineId: entry.lineId,
          note: reason,
        }));
      }
      await tx.run(
        `UPDATE inventory_count_documents
         SET status='approved',approval_reason=?,approved_by_account_id=?,approved_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status='counted'`,
        [reason, current.accountId, current.clinicId, count.id],
      );
      await audit(tx, req, "approve", "inventory_count", count.id, {
        roundNumber: Number(count.latest_round_number),
        hasVariance,
        reason,
        movementIds: createdMovementIds,
      });
      return createdMovementIds;
    });
    res.json({ id: req.params.id, status: "approved", movementIds });
  }));

  app.post("/api/inventory/counts/:id/cancel", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const reason = requiredText(req.body.reason, "Причина отмены", 500);
    await withTransaction(db, async (tx) => {
      const count = await tenantRow(tx, "inventory_count_documents", current.clinicId, req.params.id, "Инвентаризация");
      if (count.status !== "draft") throw problem(409, "inventory_count_not_draft", "Отменить можно только черновик инвентаризации");
      await tx.run(
        `UPDATE inventory_count_documents
         SET status='cancelled',cancel_reason=?,cancelled_by_account_id=?,cancelled_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status='draft'`,
        [reason, current.accountId, current.clinicId, count.id],
      );
      await audit(tx, req, "cancel", "inventory_count", count.id, { reason });
    });
    res.json({ id: req.params.id, status: "cancelled" });
  }));

  app.post("/api/inventory/categories", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const id = crypto.randomUUID();
    const categoryCode = internalCode(req.body.code, "Код категории");
    const name = requiredText(req.body.name, "Название категории");
    const strategy = req.body.depletionStrategy === "fifo" ? "fifo" : "fefo";
    await db.run(
      "INSERT INTO inventory_categories (id,clinic_id,code,name,depletion_strategy,created_by_account_id) VALUES (?,?,?,?,?,?)",
      [id, current.clinicId, categoryCode, name, strategy, current.accountId],
    );
    await audit(db, req, "create", "inventory_category", id, { code: categoryCode, depletionStrategy: strategy });
    res.status(201).json({ id });
  }));

  app.patch("/api/inventory/categories/:id/depletion-strategy", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const strategy = String(req.body.depletionStrategy || "").toLowerCase();
    if (!["fefo", "fifo"].includes(strategy)) {
      throw problem(400, "invalid_depletion_strategy", "Стратегия списания должна быть FEFO или FIFO");
    }
    const category = await tenantRow(db, "inventory_categories", current.clinicId, req.params.id, "Категория");
    if (category.depletion_strategy === strategy) {
      return res.json({ id: category.id, depletionStrategy: strategy });
    }
    await db.run(
      "UPDATE inventory_categories SET depletion_strategy=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?",
      [strategy, current.clinicId, category.id],
    );
    await audit(db, req, "depletion_strategy_update", "inventory_category", category.id, {
      previousStrategy: category.depletion_strategy,
      depletionStrategy: strategy,
    });
    res.json({ id: category.id, depletionStrategy: strategy });
  }));

  app.post("/api/inventory/units", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const id = crypto.randomUUID();
    const unitCode = internalCode(req.body.code, "Код единицы");
    const name = requiredText(req.body.name, "Название единицы");
    const symbol = requiredText(req.body.symbol, "Обозначение", 20);
    const precision = Math.max(0, Math.min(6, Number.parseInt(req.body.precision, 10) || 0));
    await db.run(
      "INSERT INTO inventory_units (id,clinic_id,code,name,symbol,precision,created_by_account_id) VALUES (?,?,?,?,?,?,?)",
      [id, current.clinicId, unitCode, name, symbol, precision, current.accountId],
    );
    await audit(db, req, "create", "inventory_unit", id, { code: unitCode, precision });
    res.status(201).json({ id });
  }));

  app.post("/api/inventory/warehouses", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const id = crypto.randomUUID();
    const warehouseCode = internalCode(req.body.code, "Код склада");
    const name = requiredText(req.body.name, "Название склада");
    await withTransaction(db, async (tx) => {
      const branchId = await validateBranch(tx, current, req.body.branchId);
      const responsibleIds = await validateResponsibles(tx, current, req.body.responsibleMembershipIds);
      await tx.run(
        "INSERT INTO inventory_warehouses (id,clinic_id,branch_id,code,name,created_by_account_id) VALUES (?,?,?,?,?,?)",
        [id, current.clinicId, branchId, warehouseCode, name, current.accountId],
      );
      for (const membershipId of responsibleIds) {
        await tx.run(
          "INSERT INTO inventory_warehouse_responsibles (clinic_id,warehouse_id,membership_id,assigned_by_account_id) VALUES (?,?,?,?)",
          [current.clinicId, id, membershipId, current.accountId],
        );
      }
      await audit(tx, req, "create", "inventory_warehouse", id, { code: warehouseCode, branchId, responsibleMembershipIds: responsibleIds });
    });
    res.status(201).json({ id });
  }));

  app.put("/api/inventory/warehouses/:id/responsibles", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    await withTransaction(db, async (tx) => {
      await tenantRow(tx, "inventory_warehouses", current.clinicId, req.params.id, "Склад");
      const responsibleIds = await validateResponsibles(tx, current, req.body.responsibleMembershipIds);
      await tx.run("DELETE FROM inventory_warehouse_responsibles WHERE clinic_id=? AND warehouse_id=?", [current.clinicId, req.params.id]);
      for (const membershipId of responsibleIds) {
        await tx.run(
          "INSERT INTO inventory_warehouse_responsibles (clinic_id,warehouse_id,membership_id,assigned_by_account_id) VALUES (?,?,?,?)",
          [current.clinicId, req.params.id, membershipId, current.accountId],
        );
      }
      await audit(tx, req, "responsibles_update", "inventory_warehouse", req.params.id, { responsibleMembershipIds: responsibleIds });
    });
    res.json({ ok: true });
  }));

  app.post("/api/inventory/suppliers", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const id = crypto.randomUUID();
    const supplierCode = internalCode(req.body.code, "Код поставщика");
    await db.run(
      "INSERT INTO inventory_suppliers (id,clinic_id,code,name,tax_id,phone,email,created_by_account_id) VALUES (?,?,?,?,?,?,?,?)",
      [id, current.clinicId, supplierCode, requiredText(req.body.name, "Название поставщика"), optionalText(req.body.taxId, 20), optionalText(req.body.phone, 40), optionalText(req.body.email, 200), current.accountId],
    );
    await audit(db, req, "create", "inventory_supplier", id, { code: supplierCode });
    res.status(201).json({ id });
  }));

  app.post("/api/inventory/items", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const id = crypto.randomUUID();
    const itemCode = internalCode(req.body.code, "Код позиции");
    await withTransaction(db, async (tx) => {
      const category = await activeRow(tx, "inventory_categories", current.clinicId, req.body.categoryId, "Категория");
      const storageUnit = await activeRow(tx, "inventory_units", current.clinicId, req.body.storageUnitId, "Единица хранения");
      const saleUnit = await activeRow(tx, "inventory_units", current.clinicId, req.body.saleUnitId, "Единица продажи");
      const trackSerials = Boolean(req.body.trackSerials);
      const trackBatches = trackSerials || req.body.trackBatches !== false;
      await tx.run(
        `INSERT INTO inventory_items
         (id,clinic_id,code,name,category_id,barcode,storage_unit_id,sale_unit_id,sale_to_storage_factor,sale_price,tax_rate,track_batches,track_serials,min_stock,created_by_account_id,updated_by_account_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          id, current.clinicId, itemCode, requiredText(req.body.name, "Название позиции"), category.id,
          optionalText(req.body.barcode, 80), storageUnit.id, saleUnit.id,
          positiveNumber(req.body.saleToStorageFactor ?? 1, "Коэффициент продажи"),
          positiveNumber(req.body.salePrice ?? 0, "Цена продажи", { allowZero: true }),
          Math.min(100, positiveNumber(req.body.taxRate ?? 0, "Ставка налога", { allowZero: true })),
          trackBatches ? 1 : 0, trackSerials ? 1 : 0,
          positiveNumber(req.body.minStock ?? 0, "Минимальный остаток", { allowZero: true }),
          current.accountId, current.accountId,
        ],
      );
      await audit(tx, req, "create", "inventory_item", id, {
        code: itemCode,
        categoryCode: category.code,
        storageUnitCode: storageUnit.code,
        saleUnitCode: saleUnit.code,
        trackBatches,
        trackSerials,
      });
    });
    res.status(201).json({ id });
  }));

  app.patch("/api/inventory/items/:id", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    await withTransaction(db, async (tx) => {
      const item = await tenantRow(tx, "inventory_items", current.clinicId, req.params.id, "Позиция");
      const name = req.body.name !== undefined ? requiredText(req.body.name, "Название позиции") : item.name;
      const categoryId = req.body.categoryId !== undefined
        ? (await activeRow(tx, "inventory_categories", current.clinicId, req.body.categoryId, "Категория")).id
        : item.category_id;
      const barcode = req.body.barcode !== undefined ? optionalText(req.body.barcode, 80) : item.barcode;
      const saleUnitId = req.body.saleUnitId !== undefined
        ? (await activeRow(tx, "inventory_units", current.clinicId, req.body.saleUnitId, "Единица продажи")).id
        : item.sale_unit_id;
      const saleToStorageFactor = req.body.saleToStorageFactor !== undefined
        ? positiveNumber(req.body.saleToStorageFactor, "Коэффициент продажи")
        : Number(item.sale_to_storage_factor);
      const salePrice = req.body.salePrice !== undefined
        ? positiveNumber(req.body.salePrice, "Цена продажи", { allowZero: true })
        : Number(item.sale_price);
      const taxRate = req.body.taxRate !== undefined
        ? Math.min(100, positiveNumber(req.body.taxRate, "Ставка налога", { allowZero: true }))
        : Number(item.tax_rate);
      const minStock = req.body.minStock !== undefined
        ? positiveNumber(req.body.minStock, "Минимальный остаток", { allowZero: true })
        : Number(item.min_stock);
      await tx.run(
        `UPDATE inventory_items
         SET name=?,category_id=?,barcode=?,sale_unit_id=?,sale_to_storage_factor=?,
             sale_price=?,tax_rate=?,min_stock=?,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=?`,
        [name, categoryId, barcode, saleUnitId, saleToStorageFactor, salePrice, taxRate, minStock, current.accountId, current.clinicId, item.id],
      );
      await audit(tx, req, "update", "inventory_item", item.id, {
        name,
        categoryId,
        barcode,
        saleUnitId,
        saleToStorageFactor,
        salePrice,
        taxRate,
        minStock,
      });
    });
    res.json({ id: req.params.id });
  }));

  app.patch("/api/inventory/items/:id/status", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const status = String(req.body.status || "");
    if (!ITEM_STATUSES.has(status)) throw problem(400, "invalid_status", "Некорректный статус позиции");
    const item = await tenantRow(db, "inventory_items", current.clinicId, req.params.id, "Позиция");
    if (item.status === status) return res.json({ id: item.id, status });
    await db.run(
      "UPDATE inventory_items SET status=?,deactivated_at=CASE WHEN ?='deactivated' THEN CURRENT_TIMESTAMP ELSE NULL END,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?",
      [status, status, current.accountId, current.clinicId, item.id],
    );
    await audit(db, req, status === "deactivated" ? "deactivate" : "restore", "inventory_item", item.id, { status });
    res.json({ id: item.id, status });
  }));

  app.patch("/api/inventory/items/:id/min-stock", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const item = await tenantRow(db, "inventory_items", current.clinicId, req.params.id, "Позиция");
    const minStock = positiveNumber(req.body.minStock, "Минимальный остаток", { allowZero: true });
    await db.run(
      "UPDATE inventory_items SET min_stock=?,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?",
      [minStock, current.accountId, current.clinicId, item.id],
    );
    await audit(db, req, "min_stock_update", "inventory_item", item.id, {
      previousMinStock: Number(item.min_stock),
      minStock,
    });
    res.json({ id: item.id, minStock });
  }));

  app.post("/api/inventory/opening-balances", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const sourceId = crypto.randomUUID();
    const result = await withTransaction(db, async (tx) => {
      const item = await activeRow(tx, "inventory_items", current.clinicId, req.body.itemId, "Позиция");
      const warehouse = await activeRow(tx, "inventory_warehouses", current.clinicId, req.body.warehouseId, "Склад");
      const quantity = positiveNumber(req.body.quantity, "Количество");
      if (item.track_serials && quantity !== 1) {
        throw problem(400, "serial_quantity_invalid", "Серийная позиция вносится по одной единице на серийный номер");
      }
      const unitCost = positiveNumber(req.body.unitCost ?? 0, "Себестоимость", { allowZero: true });
      const batch = await findOrCreateBatch(tx, current, item, warehouse, req.body, unitCost);
      const movementId = await appendMovement(tx, current, {
        itemId: item.id,
        warehouseId: warehouse.id,
        batchId: batch.id,
        movementType: "opening",
        quantityDelta: quantity,
        unitCost,
        sourceType: "opening_balance",
        sourceId,
        note: optionalText(req.body.note, 500),
      });
      await audit(tx, req, "opening_balance", "inventory_movement", movementId, { itemId: item.id, warehouseId: warehouse.id, batchId: batch.id, quantity });
      return { movementId, batchId: batch.id };
    });
    res.status(201).json(result);
  }));

  app.post("/api/inventory/purchases", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const id = crypto.randomUUID();
    const lines = Array.isArray(req.body.lines) ? req.body.lines : [];
    if (!lines.length || lines.length > 200) throw problem(400, "invalid_purchase_lines", "Поставка должна содержать от 1 до 200 строк");
    await withTransaction(db, async (tx) => {
      const supplier = await activeRow(tx, "inventory_suppliers", current.clinicId, req.body.supplierId, "Поставщик");
      const warehouse = await activeRow(tx, "inventory_warehouses", current.clinicId, req.body.warehouseId, "Склад");
      const normalizedLines = [];
      for (const input of lines) {
        const item = await activeRow(tx, "inventory_items", current.clinicId, input.itemId, "Позиция");
        const quantity = positiveNumber(input.quantity, "Количество");
        if (item.track_serials && quantity !== 1) throw problem(400, "serial_quantity_invalid", "Серийная позиция принимается отдельной строкой в количестве 1");
        const unitPrice = positiveNumber(input.unitPrice ?? 0, "Закупочная цена", { allowZero: true });
        const taxRate = Math.min(100, positiveNumber(input.taxRate ?? item.tax_rate, "Ставка налога", { allowZero: true }));
        const tracking = await validateTracking(item, input);
        const subtotal = Math.round(quantity * unitPrice * 100) / 100;
        const taxAmount = Math.round(subtotal * taxRate) / 100;
        const lineTotal = Math.round((subtotal + taxAmount) * 100) / 100;
        normalizedLines.push({ id: crypto.randomUUID(), item, quantity, unitPrice, taxRate, ...tracking, subtotal, taxAmount, total: lineTotal });
      }
      const subtotal = Math.round(normalizedLines.reduce((sum, line) => sum + line.subtotal, 0) * 100) / 100;
      const taxTotal = Math.round(normalizedLines.reduce((sum, line) => sum + line.taxAmount, 0) * 100) / 100;
      const grandTotal = Math.round((subtotal + taxTotal) * 100) / 100;
      await tx.run(
        `INSERT INTO inventory_purchase_documents
         (id,clinic_id,supplier_id,warehouse_id,document_number,document_date,expected_at,note,subtotal,tax_total,total,created_by_account_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        [id, current.clinicId, supplier.id, warehouse.id, requiredText(req.body.documentNumber, "Номер документа", 120), isoDate(req.body.documentDate, "Дата документа", true), isoDate(req.body.expectedAt, "Ожидаемая дата"), optionalText(req.body.note), subtotal, taxTotal, grandTotal, current.accountId],
      );
      for (const line of normalizedLines) {
        await tx.run(
          `INSERT INTO inventory_purchase_lines
           (id,clinic_id,purchase_id,item_id,quantity,unit_price,tax_rate,batch_number,serial_number,expires_at,subtotal,tax_amount,total)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [line.id, current.clinicId, id, line.item.id, line.quantity, line.unitPrice, line.taxRate, line.batchNumber, line.serialNumber, line.expiresAt, line.subtotal, line.taxAmount, line.total],
        );
      }
      await audit(tx, req, "create", "inventory_purchase", id, { supplierId: supplier.id, warehouseId: warehouse.id, lineCount: normalizedLines.length, total: grandTotal });
    });
    res.status(201).json({ id, status: "draft" });
  }));

  app.post("/api/inventory/purchases/:id/post", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const movements = await withTransaction(db, async (tx) => {
      const purchase = await tenantRow(tx, "inventory_purchase_documents", current.clinicId, req.params.id, "Поставка");
      if (purchase.status !== "draft") throw problem(409, "purchase_not_draft", "Провести можно только черновик поставки");
      const supplier = await activeRow(tx, "inventory_suppliers", current.clinicId, purchase.supplier_id, "Поставщик");
      const warehouse = await activeRow(tx, "inventory_warehouses", current.clinicId, purchase.warehouse_id, "Склад");
      const lines = await tx.all(
        `SELECT l.*,i.track_batches,i.track_serials,i.status item_status
         FROM inventory_purchase_lines l JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
         WHERE l.clinic_id=? AND l.purchase_id=? ORDER BY l.rowid`,
        [current.clinicId, purchase.id],
      );
      const movementIds = [];
      for (const line of lines) {
        if (line.item_status !== "active") throw problem(409, "purchase_item_inactive", "В поставке есть деактивированная позиция");
        const batch = await findOrCreateBatch(tx, current, {
          id: line.item_id,
          track_batches: line.track_batches,
          track_serials: line.track_serials,
        }, warehouse, {
          batchNumber: line.batch_number,
          serialNumber: line.serial_number,
          expiresAt: line.expires_at,
        }, Number(line.unit_price), line.id);
        movementIds.push(await appendMovement(tx, current, {
          itemId: line.item_id,
          warehouseId: warehouse.id,
          batchId: batch.id,
          movementType: "receipt",
          quantityDelta: Number(line.quantity),
          unitCost: Number(line.unit_price),
          sourceType: "purchase",
          sourceId: purchase.id,
          sourceLineId: line.id,
          note: `${supplier.name} · ${purchase.document_number}`,
        }));
      }
      await tx.run(
        "UPDATE inventory_purchase_documents SET status='posted',posted_by_account_id=?,posted_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=? AND status='draft'",
        [current.accountId, current.clinicId, purchase.id],
      );
      await audit(tx, req, "post", "inventory_purchase", purchase.id, { movementIds, lineCount: lines.length });
      return movementIds;
    });
    res.json({ id: req.params.id, status: "posted", movementIds: movements });
  }));

  app.post("/api/inventory/purchases/:id/cancel", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const purchase = await tenantRow(db, "inventory_purchase_documents", current.clinicId, req.params.id, "Поставка");
    if (purchase.status !== "draft") throw problem(409, "purchase_not_draft", "Отменить можно только черновик поставки");
    await db.run(
      "UPDATE inventory_purchase_documents SET status='cancelled',cancelled_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=? AND status='draft'",
      [current.clinicId, purchase.id],
    );
    await audit(db, req, "cancel", "inventory_purchase", purchase.id, { reasonCode: optionalText(req.body.reasonCode, 80) || "user_cancelled" });
    res.json({ id: purchase.id, status: "cancelled" });
  }));

  app.post("/api/inventory/movements/:id/reverse", ...requirePermission("inventory.manage"), route(async (req, res) => {
    const current = actor(req);
    const reason = requiredText(req.body.reason, "Причина", 500);
    const reversalId = await withTransaction(db, async (tx) => {
      const movement = await tenantRow(tx, "inventory_stock_movements", current.clinicId, req.params.id, "Движение");
      if (movement.movement_type === "reversal") throw problem(409, "reversal_of_reversal_forbidden", "Компенсирующее движение нельзя сторнировать повторно");
      if (movement.source_type === "transfer_shipment" || movement.source_type === "transfer_receipt") {
        throw problem(409, "transfer_movement_reversal_forbidden", "Движение перемещения исправляется через складской документ, а не отдельным сторно");
      }
      if (movement.source_type === "service_consumption" || movement.source_type === "service_consumption_reversal") {
        throw problem(409, "service_consumption_reversal_forbidden", "Списание услуги сторнируется целиком через документ потребления");
      }
      const already = await tx.get("SELECT id FROM inventory_stock_movements WHERE clinic_id=? AND reverses_movement_id=?", [current.clinicId, movement.id]);
      if (already) throw problem(409, "movement_already_reversed", "Движение уже сторнировано");
      if (Number(movement.quantity_delta) > 0) {
        const balanceRow = await tx.get(
          `SELECT COALESCE(SUM(quantity_delta),0) AS onHand
           FROM inventory_stock_movements
           WHERE clinic_id=? AND item_id=? AND warehouse_id=? AND batch_id=?`,
          [current.clinicId, movement.item_id, movement.warehouse_id, movement.batch_id],
        );
        const reservedRow = await tx.get(
          `SELECT COALESCE(SUM(a.quantity),0) AS reserved
           FROM inventory_reservation_allocations a
           JOIN inventory_reservations r ON r.id=a.reservation_id AND r.clinic_id=a.clinic_id
           WHERE a.clinic_id=? AND a.batch_id=? AND r.warehouse_id=? AND r.status='active'`,
          [current.clinicId, movement.batch_id, movement.warehouse_id],
        );
        const available = Number(balanceRow?.onHand || 0) - Number(reservedRow?.reserved || 0);
        if (available - Number(movement.quantity_delta) < -0.0000001) {
          throw problem(
            409,
            "insufficient_inventory_for_reversal",
            "Нельзя сторнировать движение: часть партии уже списана, перемещена или зарезервирована",
          );
        }
      }
      const id = await appendMovement(tx, current, {
        itemId: movement.item_id,
        warehouseId: movement.warehouse_id,
        batchId: movement.batch_id,
        movementType: "reversal",
        quantityDelta: -Number(movement.quantity_delta),
        unitCost: Number(movement.unit_cost),
        sourceType: "movement_reversal",
        sourceId: movement.id,
        note: reason,
        reversesMovementId: movement.id,
      });
      await audit(tx, req, "reverse", "inventory_movement", id, { reversesMovementId: movement.id, reason });
      return id;
    });
    res.status(201).json({ id: reversalId, reversesMovementId: req.params.id });
  }));
}
