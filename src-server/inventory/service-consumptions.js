import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

const SOURCE_TYPES = new Set(["invoice", "medical_record", "vaccination", "inpatient"]);
const EPSILON = 0.0000001;

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function route(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      const msg = String(error?.message || "");
      if (error?.code === "SQLITE_CONSTRAINT" || msg.includes("UNIQUE constraint failed")) {
        return next(problem(409, "service_consumption_conflict", "Списание для этого источника уже существует"));
      }
      next(error);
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

function roundQuantity(value) {
  return Math.round(Number(value) * 1e6) / 1e6;
}

function roundMoney(value) {
  return Math.round(Number(value) * 100) / 100;
}

function requiredText(value, label, limit = 500) {
  const normalized = String(value || "").trim();
  if (!normalized) throw problem(400, "invalid_input", `${label}: заполните поле`);
  return normalized.slice(0, limit);
}

function sourceType(value) {
  const normalized = String(value || "");
  if (!SOURCE_TYPES.has(normalized)) {
    throw problem(400, "invalid_consumption_source", "Неизвестный источник списания");
  }
  return normalized;
}

function sourceId(value) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > 120) {
    throw problem(400, "invalid_consumption_source", "Выберите источник списания");
  }
  return normalized;
}

function pagination(query) {
  const page = Math.max(1, Math.min(100000, Number.parseInt(query.page, 10) || 1));
  const limit = Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || 50));
  return { page, limit, offset: (page - 1) * limit };
}

function permissionsFor(type, action) {
  if (type === "invoice") {
    return action === "read"
      ? ["billing.invoices.view"]
      : action === "reverse"
        ? ["billing.invoices.cancel"]
        : ["billing.invoices.issue"];
  }
  if (type === "medical_record") {
    return action === "read" ? ["medical_records.view"] : ["medical_records.write"];
  }
  if (type === "vaccination") {
    return action === "read" ? ["vaccinations.view"] : ["vaccinations.manage"];
  }
  return action === "read" ? ["hospital.view"] : ["hospital.execute"];
}

function assertPermissions(req, type, action, { onlyWhenConsumable = false, consumable = true } = {}) {
  if (onlyWhenConsumable && !consumable) return;
  const required = [
    action === "read" ? "inventory.view" : "inventory.manage",
    ...permissionsFor(type, action),
  ];
  const missing = required.find((permission) => !req.currentUser.permissions?.includes(permission));
  if (missing) throw problem(403, "forbidden", "Недостаточно прав для складского списания этого источника");
}

async function activeWarehouse(db, current, warehouseId) {
  const row = await db.get(
    "SELECT id,name,branch_id FROM inventory_warehouses WHERE clinic_id=? AND id=? AND status='active'",
    [current.clinicId, String(warehouseId || "")],
  );
  if (!row) throw problem(404, "inventory_reference_not_found", "Активный склад не найден");
  return row;
}

async function resolveInvoiceOccurrences(db, current, rawId) {
  const id = Number(rawId);
  const source = await db.get(
    `SELECT i.id,i.status,i.amount,i.clinic_id branch_id,b.name branch_name,
      COALESCE(c.full_name,'') client_name,COALESCE(p.alias,'') pet_name
     FROM clinic_invoices i
     JOIN clinic_branches b ON b.id=i.clinic_id AND b.subdomain=i.subdomain
     LEFT JOIN clients c ON c.id=i.canonical_client_id AND c.clinic_id=?
     LEFT JOIN pets p ON p.id=i.pet_id AND p.clinic_id=?
     WHERE i.id=? AND i.subdomain=?`,
    [current.clinicId, current.clinicId, id, current.subdomain],
  );
  if (!source) throw problem(404, "consumption_source_not_found", "Счёт не найден");
  if (source.status === "cancelled") {
    throw problem(409, "consumption_source_closed", "Отменённый счёт нельзя провести");
  }
  const invoiceItems = await db.all(
    `SELECT ii.id invoice_item_id,ii.item_type,ii.reference_id,ii.quantity,ii.total,
      es.id episode_service_id,es.medical_record_id
     FROM clinic_invoice_items ii
     LEFT JOIN clinical_episode_services es
       ON es.invoice_item_id=ii.id AND es.invoice_id=ii.invoice_id AND es.clinic_id=?
     WHERE ii.invoice_id=?
     ORDER BY ii.id`,
    [current.clinicId, source.id],
  );
  const positiveBase = invoiceItems
    .filter((row) => Number(row.total) > 0)
    .reduce((sum, row) => sum + Number(row.total), 0);
  const revenueFactor = positiveBase > 0 ? Number(source.amount) / positiveBase : 1;
  const rows = invoiceItems.filter((row) =>
    row.item_type === "service" && row.reference_id !== null);
  return {
    source: {
      id: String(source.id),
      type: "invoice",
      label: `Счёт #${source.id}${source.client_name ? ` · ${source.client_name}` : ""}`,
      status: source.status,
      branchId: Number(source.branch_id),
      branchName: source.branch_name,
      warehouseHintBranchId: Number(source.branch_id),
    },
    occurrences: rows.map((row) => ({
      occurrenceType: row.episode_service_id ? "clinical_episode_service" : "invoice_item",
      occurrenceId: String(row.episode_service_id || row.invoice_item_id),
      invoiceItemId: Number(row.invoice_item_id),
      medicalRecordId: row.medical_record_id ? Number(row.medical_record_id) : null,
      serviceId: Number(row.reference_id),
      quantity: Number(row.quantity),
      revenue: roundMoney(Number(row.total) * revenueFactor),
    })),
  };
}

async function resolveMedicalRecordOccurrences(db, current, rawId) {
  const id = Number(rawId);
  const source = await db.get(
    `SELECT m.id,m.status,m.admission_id,m.episode_id,COALESCE(p.alias,'') pet_name,
      a.id appointment_id,a.clinic_id branch_id,COALESCE(b.name,'') branch_name
     FROM medical_records m
     LEFT JOIN pets p ON p.id=m.pet_id AND p.clinic_id=m.clinic_id
     LEFT JOIN clinic_appointments a ON a.id=COALESCE(m.admission_id,(
       SELECT e.appointment_id FROM clinical_episodes e WHERE e.id=m.episode_id AND e.clinic_id=m.clinic_id
     )) AND a.subdomain=?
     LEFT JOIN clinic_branches b ON b.id=a.clinic_id AND b.subdomain=a.subdomain
     WHERE m.id=? AND m.clinic_id=?`,
    [current.subdomain, id, current.clinicId],
  );
  if (!source) throw problem(404, "consumption_source_not_found", "Медкарта не найдена");
  const rows = await db.all(
    `SELECT es.id,es.service_id,es.quantity,es.total,es.invoice_item_id
     FROM clinical_episode_services es
     WHERE es.clinic_id=? AND es.medical_record_id=? AND es.status='performed'
     ORDER BY es.id`,
    [current.clinicId, source.id],
  );
  return {
    source: {
      id: String(source.id),
      type: "medical_record",
      label: `Медкарта #${source.id}${source.pet_name ? ` · ${source.pet_name}` : ""}`,
      status: source.status,
      branchId: source.branch_id ? Number(source.branch_id) : null,
      branchName: source.branch_name || "",
      appointmentId: source.appointment_id ? Number(source.appointment_id) : null,
      warehouseHintBranchId: source.branch_id ? Number(source.branch_id) : null,
    },
    occurrences: rows.map((row) => ({
      occurrenceType: "clinical_episode_service",
      occurrenceId: String(row.id),
      invoiceItemId: row.invoice_item_id ? Number(row.invoice_item_id) : null,
      medicalRecordId: Number(source.id),
      serviceId: Number(row.service_id),
      quantity: Number(row.quantity),
      revenue: Number(row.total),
    })),
  };
}

async function resolveVaccinationOccurrences(db, current, rawId) {
  const id = Number(rawId);
  const source = await db.get(
    `SELECT v.id,COALESCE(v.status,'active') status,v.appointment_id,v.medical_record_id,
      vc.service_id,vc.name vaccine_name,COALESCE(p.alias,'') pet_name,
      a.clinic_id branch_id,COALESCE(b.name,'') branch_name,
      COALESCE(bp.price,s.base_price,0) revenue
     FROM vaccination_records v
     JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id
     LEFT JOIN clinic_services s ON s.id=vc.service_id AND s.clinic_id=vc.clinic_id
     LEFT JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id
     LEFT JOIN clinic_appointments a ON a.id=v.appointment_id AND a.subdomain=?
     LEFT JOIN clinic_branches b ON b.id=a.clinic_id AND b.subdomain=a.subdomain
     LEFT JOIN clinic_service_branch_prices bp ON bp.service_id=vc.service_id AND bp.branch_id=a.clinic_id
     WHERE v.id=? AND v.clinic_id=?`,
    [current.subdomain, id, current.clinicId],
  );
  if (!source) throw problem(404, "consumption_source_not_found", "Вакцинация не найдена");
  if (source.status === "cancelled") {
    throw problem(409, "consumption_source_closed", "Отменённую вакцинацию нельзя провести");
  }
  return {
    source: {
      id: String(source.id),
      type: "vaccination",
      label: `Вакцинация #${source.id} · ${source.vaccine_name}${source.pet_name ? ` · ${source.pet_name}` : ""}`,
      status: source.status,
      branchId: source.branch_id ? Number(source.branch_id) : null,
      branchName: source.branch_name || "",
      appointmentId: source.appointment_id ? Number(source.appointment_id) : null,
      warehouseHintBranchId: source.branch_id ? Number(source.branch_id) : null,
    },
    occurrences: source.service_id
      ? [{
          occurrenceType: "vaccination",
          occurrenceId: String(source.id),
          invoiceItemId: null,
          medicalRecordId: source.medical_record_id ? Number(source.medical_record_id) : null,
          serviceId: Number(source.service_id),
          quantity: 1,
          revenue: Number(source.revenue),
        }]
      : [],
  };
}

async function resolveInpatientOccurrences(db, current, rawId) {
  const id = sourceId(rawId);
  const row = await db.get(
    `SELECT x.id,x.status,x.invoice_item_id,r.service_id,r.service_quantity,
      r.title,COALESCE(ii.total,bp.price*r.service_quantity,s.base_price*r.service_quantity,0) revenue,
      a.id admission_id,a.branch_id,b.name branch_name,p.alias pet_name
     FROM inpatient_order_occurrences x
     JOIN inpatient_order_revisions r ON r.id=x.revision_id AND r.clinic_id=x.clinic_id
     JOIN inpatient_admissions a ON a.id=x.admission_id AND a.clinic_id=x.clinic_id
     JOIN clinic_branches b ON b.id=a.branch_id
     JOIN pets p ON p.id=a.pet_id AND p.clinic_id=a.clinic_id
     LEFT JOIN clinic_services s ON s.id=r.service_id AND s.clinic_id=r.clinic_id
     LEFT JOIN clinic_service_branch_prices bp ON bp.service_id=r.service_id AND bp.branch_id=a.branch_id
     LEFT JOIN clinic_invoice_items ii ON ii.id=x.invoice_item_id
     WHERE x.id=? AND x.clinic_id=?`,
    [id, current.clinicId],
  );
  if (!row) throw problem(404, "consumption_source_not_found", "Выполнение стационара не найдено");
  if (row.status !== "completed") throw problem(409, "consumption_source_closed", "Списание доступно только для выполненного назначения");
  return {
    source: {
      id: String(row.id), type: "inpatient", label: `Стационар · ${row.pet_name} · ${row.title}`,
      status: row.status, branchId: Number(row.branch_id), branchName: row.branch_name,
      warehouseHintBranchId: Number(row.branch_id), admissionId: row.admission_id,
    },
    occurrences: row.service_id ? [{
      occurrenceType: "inpatient_execution", occurrenceId: String(row.id),
      invoiceItemId: row.invoice_item_id ? Number(row.invoice_item_id) : null,
      medicalRecordId: null, serviceId: Number(row.service_id),
      quantity: Number(row.service_quantity), revenue: Number(row.revenue),
    }] : [],
  };
}

async function resolveSource(db, current, type, id) {
  if (type === "invoice") return resolveInvoiceOccurrences(db, current, id);
  if (type === "medical_record") return resolveMedicalRecordOccurrences(db, current, id);
  if (type === "vaccination") return resolveVaccinationOccurrences(db, current, id);
  if (type === "inpatient") return resolveInpatientOccurrences(db, current, id);
  throw problem(400, "invalid_consumption_source", "Неизвестный источник списания");
}

async function recipeForOccurrence(db, current, occurrence) {
  const recipe = await db.get(
    `SELECT r.*,s.name service_name
     FROM inventory_service_recipes r
     JOIN clinic_services s ON s.id=r.service_id AND s.clinic_id=r.clinic_id
     WHERE r.clinic_id=? AND r.service_id=? AND r.status='published'`,
    [current.clinicId, occurrence.serviceId],
  );
  if (!recipe) return null;
  const lines = await db.all(
    `SELECT l.*,i.name item_name,i.code item_code,i.status item_status,i.storage_unit_id,u.symbol unit
     FROM inventory_service_recipe_lines l
     JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
     JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
     WHERE l.clinic_id=? AND l.recipe_id=? ORDER BY l.rowid`,
    [current.clinicId, recipe.id],
  );
  return { ...recipe, lines };
}

async function ownReservation(db, current, type, resolved, warehouseId) {
  let reservationType = null;
  let reservationSourceId = null;
  if (type === "invoice") {
    reservationType = "order";
    reservationSourceId = resolved.source.id;
  } else if (resolved.source.appointmentId) {
    reservationType = "appointment";
    reservationSourceId = String(resolved.source.appointmentId);
  }
  if (!reservationType) return null;
  return db.get(
    `SELECT id,source_type,source_id FROM inventory_reservations
     WHERE clinic_id=? AND warehouse_id=? AND source_type=? AND source_id=? AND status='active'`,
    [current.clinicId, warehouseId, reservationType, reservationSourceId],
  );
}

async function materialItem(db, current, original, replacementId) {
  if (!replacementId || replacementId === original.item_id) {
    if (original.item_status && original.item_status !== "active") {
      throw problem(409, "inventory_reference_inactive", `Позиция «${original.item_name}» деактивирована`);
    }
    return {
      id: original.item_id,
      name: original.item_name,
      code: original.item_code,
      storageUnitId: original.storage_unit_id,
      unit: original.unit,
      substituted: false,
    };
  }
  if (!original.allow_substitution) {
    throw problem(409, "service_recipe_substitution_forbidden", `Для «${original.item_name}» замена не разрешена`);
  }
  const item = await db.get(
    `SELECT i.id,i.name,i.code,i.status,i.storage_unit_id,u.symbol unit
     FROM inventory_items i
     JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
     WHERE i.clinic_id=? AND i.id=?`,
    [current.clinicId, replacementId],
  );
  if (!item) throw problem(404, "inventory_reference_not_found", "Позиция замены не найдена");
  if (item.status !== "active") throw problem(409, "inventory_reference_inactive", "Позиция замены деактивирована");
  if (item.storage_unit_id !== original.storage_unit_id) {
    throw problem(409, "service_recipe_substitution_unit_mismatch", "Замена должна использовать ту же единицу хранения");
  }
  return {
    id: item.id,
    name: item.name,
    code: item.code,
    storageUnitId: item.storage_unit_id,
    unit: item.unit,
    substituted: true,
  };
}

async function batchPlan(
  db,
  current,
  item,
  warehouseId,
  requestedQuantity,
  reservationId = null,
  plannedByBatch = new Map(),
) {
  const category = await db.get(
    `SELECT c.depletion_strategy FROM inventory_items i
     JOIN inventory_categories c ON c.id=i.category_id AND c.clinic_id=i.clinic_id
     WHERE i.clinic_id=? AND i.id=?`,
    [current.clinicId, item.id],
  );
  if (!category) throw problem(404, "inventory_reference_not_found", "Складская позиция не найдена");
  const strategy = category.depletion_strategy === "fifo" ? "fifo" : "fefo";
  const orderBy = strategy === "fefo"
    ? "CASE WHEN own.quantity IS NULL THEN 1 ELSE 0 END,CASE WHEN b.expires_at IS NULL THEN 1 ELSE 0 END,b.expires_at,b.created_at,b.id"
    : "CASE WHEN own.quantity IS NULL THEN 1 ELSE 0 END,b.created_at,b.id";
  const batches = await db.all(
    `WITH ledger AS (
       SELECT batch_id,SUM(quantity_delta) on_hand
       FROM inventory_stock_movements
       WHERE clinic_id=? AND item_id=? AND warehouse_id=?
       GROUP BY batch_id
     ), reserved_other AS (
       SELECT a.batch_id,SUM(a.quantity) quantity
       FROM inventory_reservation_allocations a
       JOIN inventory_reservations r ON r.id=a.reservation_id AND r.clinic_id=a.clinic_id
       WHERE a.clinic_id=? AND r.warehouse_id=? AND r.status='active'
         AND (? IS NULL OR r.id<>?)
       GROUP BY a.batch_id
     ), own AS (
       SELECT batch_id,SUM(quantity) quantity FROM inventory_reservation_allocations
       WHERE clinic_id=? AND reservation_id=? GROUP BY batch_id
     )
     SELECT b.id,b.batch_number batchNumber,b.serial_number serialNumber,b.expires_at expiresAt,
       b.purchase_price unitCost,b.created_at receivedAt,l.on_hand onHandQuantity,
       COALESCE(ro.quantity,0) reservedOtherQuantity,COALESCE(own.quantity,0) ownReservedQuantity,
       l.on_hand-COALESCE(ro.quantity,0) availableQuantity
     FROM inventory_batches b
     JOIN ledger l ON l.batch_id=b.id
     LEFT JOIN reserved_other ro ON ro.batch_id=b.id
     LEFT JOIN own ON own.batch_id=b.id
     WHERE b.clinic_id=? AND b.item_id=?
       AND (b.expires_at IS NULL OR b.expires_at>=date('now'))
       AND l.on_hand-COALESCE(ro.quantity,0)>?
     ORDER BY ${orderBy}`,
    [
      current.clinicId,
      item.id,
      warehouseId,
      current.clinicId,
      warehouseId,
      reservationId,
      reservationId,
      current.clinicId,
      reservationId,
      current.clinicId,
      item.id,
      EPSILON,
    ],
  );
  let remaining = requestedQuantity;
  const allocations = [];
  for (const batch of batches) {
    if (remaining <= EPSILON) break;
    const alreadyPlanned = Number(plannedByBatch.get(batch.id) || 0);
    const availableQuantity = Math.max(0, roundQuantity(Number(batch.availableQuantity) - alreadyPlanned));
    if (availableQuantity <= EPSILON) continue;
    const quantity = roundQuantity(Math.min(availableQuantity, remaining));
    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      serialNumber: batch.serialNumber,
      expiresAt: batch.expiresAt,
      receivedAt: batch.receivedAt,
      unitCost: Number(batch.unitCost),
      onHandQuantity: Number(batch.onHandQuantity),
      reservedOtherQuantity: Number(batch.reservedOtherQuantity),
      ownReservedQuantity: Number(batch.ownReservedQuantity),
      availableQuantity,
      alreadyPlannedQuantity: alreadyPlanned,
      quantity,
      cost: roundMoney(quantity * Number(batch.unitCost)),
    });
    remaining = roundQuantity(remaining - quantity);
  }
  const consumedQuantity = roundQuantity(requestedQuantity - Math.max(0, remaining));
  return {
    strategy,
    requestedQuantity,
    consumedQuantity,
    shortageQuantity: Math.max(0, remaining),
    sufficient: remaining <= EPSILON,
    allocations,
    cost: roundMoney(allocations.reduce((sum, allocation) => sum + allocation.cost, 0)),
  };
}

async function buildPreview(db, req, input, { action = "read" } = {}) {
  const current = actor(req);
  const type = sourceType(input.sourceType);
  const id = sourceId(input.sourceId);
  const missingSourcePermission = permissionsFor(type, action).find(
    (permission) => !req.currentUser.permissions?.includes(permission),
  );
  if (missingSourcePermission) {
    throw problem(403, "forbidden", "Нет права на выбранный источник списания");
  }
  const resolved = await resolveSource(db, current, type, id);
  const existing = await db.get(
    `SELECT id,status,total_revenue totalRevenue,total_cost totalCost,total_margin totalMargin
     FROM inventory_service_consumptions WHERE clinic_id=? AND source_type=? AND source_id=?`,
    [current.clinicId, type, id],
  );
  if (existing) {
    assertPermissions(req, type, action);
    return {
      source: resolved.source,
      existing: {
        ...existing,
        totalRevenue: Number(existing.totalRevenue),
        totalCost: Number(existing.totalCost),
        totalMargin: Number(existing.totalMargin),
      },
      consumable: false,
      sufficient: true,
      warnings: ["Источник уже проведён"],
      occurrences: [],
      totals: {
        revenue: Number(existing.totalRevenue),
        cost: Number(existing.totalCost),
        margin: Number(existing.totalMargin),
      },
    };
  }
  const prepared = [];
  for (const occurrence of resolved.occurrences) {
    const already = await db.get(
      "SELECT consumption_id FROM inventory_service_consumption_occurrences WHERE clinic_id=? AND occurrence_type=? AND occurrence_id=?",
      [current.clinicId, occurrence.occurrenceType, occurrence.occurrenceId],
    );
    if (already) continue;
    const recipe = await recipeForOccurrence(db, current, occurrence);
    if (recipe) prepared.push({ occurrence, recipe });
  }
  const consumable = prepared.length > 0;
  assertPermissions(req, type, action, { onlyWhenConsumable: action !== "read", consumable });
  if (!consumable) {
    if (action === "read") assertPermissions(req, type, action);
    return {
      source: resolved.source,
      existing: null,
      consumable: false,
      sufficient: true,
      warnings: ["У источника нет новых услуг с опубликованными нормами"],
      occurrences: [],
      totals: { revenue: 0, cost: 0, margin: 0 },
    };
  }
  if (action === "post" && type === "medical_record" && resolved.source.status !== "completed") {
    throw problem(409, "medical_record_not_completed", "Списание проводится только после завершения медкарты");
  }
  if (!String(input.warehouseId || "").trim()) {
    throw problem(400, "consumption_warehouse_required", "Выберите склад для списания материалов");
  }
  const warehouse = await activeWarehouse(db, current, input.warehouseId);
  if (
    resolved.source.warehouseHintBranchId &&
    warehouse.branch_id &&
    Number(warehouse.branch_id) !== Number(resolved.source.warehouseHintBranchId)
  ) {
    throw problem(409, "consumption_warehouse_branch_mismatch", "Склад относится к другому филиалу источника");
  }
  const reservation = await ownReservation(db, current, type, resolved, warehouse.id);
  const substitutions = input.substitutions && typeof input.substitutions === "object"
    ? input.substitutions
    : {};
  const occurrences = [];
  const warnings = [];
  const plannedByBatch = new Map();
  let sufficient = true;
  for (const entry of prepared) {
    const lines = [];
    for (const recipeLine of entry.recipe.lines) {
      const item = await materialItem(
        db,
        current,
        { ...recipeLine, item_status: recipeLine.item_status || "active" },
        substitutions[recipeLine.id],
      );
      const requestedQuantity = roundQuantity(Number(recipeLine.quantity) * Number(entry.occurrence.quantity));
      const plan = await batchPlan(
        db,
        current,
        item,
        warehouse.id,
        requestedQuantity,
        reservation?.id || null,
        plannedByBatch,
      );
      const required = Boolean(recipeLine.is_required);
      if (!plan.sufficient) {
        warnings.push(
          `${required ? "Обязательная" : "Необязательная"} позиция «${item.name}»: не хватает ${plan.shortageQuantity} ${item.unit}`,
        );
        if (required) sufficient = false;
      }
      if (!required || plan.sufficient) {
        for (const allocation of plan.allocations) {
          plannedByBatch.set(
            allocation.batchId,
            roundQuantity(Number(plannedByBatch.get(allocation.batchId) || 0) + allocation.quantity),
          );
        }
      }
      lines.push({
        recipeLineId: recipeLine.id,
        originalItemId: recipeLine.item_id,
        originalItemName: recipeLine.item_name,
        item,
        required,
        allowSubstitution: Boolean(recipeLine.allow_substitution),
        requestedQuantity,
        consumedQuantity: required && !plan.sufficient ? 0 : plan.consumedQuantity,
        shortageQuantity: plan.shortageQuantity,
        strategy: plan.strategy,
        sufficient: plan.sufficient,
        allocations: required && !plan.sufficient ? [] : plan.allocations,
        cost: required && !plan.sufficient ? 0 : plan.cost,
      });
    }
    const cost = roundMoney(lines.reduce((sum, line) => sum + line.cost, 0));
    occurrences.push({
      ...entry.occurrence,
      serviceName: entry.recipe.service_name,
      recipeId: entry.recipe.id,
      recipeVersion: Number(entry.recipe.version),
      revenue: roundMoney(entry.occurrence.revenue),
      cost,
      margin: roundMoney(entry.occurrence.revenue - cost),
      lines,
    });
  }
  const revenue = roundMoney(occurrences.reduce((sum, occurrence) => sum + occurrence.revenue, 0));
  const cost = roundMoney(occurrences.reduce((sum, occurrence) => sum + occurrence.cost, 0));
  return {
    source: resolved.source,
    warehouse: {
      id: warehouse.id,
      name: warehouse.name,
      branchId: warehouse.branch_id ? Number(warehouse.branch_id) : null,
    },
    reservation: reservation ? { id: reservation.id, sourceType: reservation.source_type, sourceId: reservation.source_id } : null,
    existing: null,
    consumable,
    sufficient,
    warnings,
    occurrences,
    totals: { revenue, cost, margin: roundMoney(revenue - cost) },
  };
}

async function appendMovement(tx, current, values) {
  const id = crypto.randomUUID();
  await tx.run(
    `INSERT INTO inventory_stock_movements
     (id,clinic_id,item_id,warehouse_id,batch_id,movement_type,quantity_delta,unit_cost,
      source_type,source_id,source_line_id,note,reverses_movement_id,actor_membership_id,actor_account_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      current.clinicId,
      values.itemId,
      values.warehouseId,
      values.batchId,
      values.movementType,
      values.quantityDelta,
      values.unitCost,
      values.sourceType,
      values.sourceId,
      values.sourceLineId,
      values.note || "",
      values.reversesMovementId || null,
      current.membershipId,
      current.accountId,
    ],
  );
  return id;
}

async function audit(tx, req, action, entityId, payload) {
  const current = actor(req);
  await tx.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [
      current.clinicId,
      current.accountId,
      current.membershipId,
      action,
      "inventory_service_consumption",
      entityId,
      JSON.stringify(payload),
    ],
  );
}

export async function postServiceConsumptionInTransaction(tx, req, input) {
  const current = actor(req);
  const preview = await buildPreview(tx, req, input, { action: "post" });
  if (preview.existing) {
    if (preview.existing.status === "reversed") {
      throw problem(409, "service_consumption_reversed", "Списание источника уже сторнировано; повторное проведение запрещено");
    }
    return { id: preview.existing.id, status: preview.existing.status, replayed: true, preview };
  }
  if (!preview.consumable) return { id: null, status: "skipped", replayed: false, preview };
  if (!preview.sufficient) {
    throw problem(409, "insufficient_inventory", preview.warnings.join("; "));
  }
  const idempotencyKey = String(input.idempotencyKey || "").trim().slice(0, 200) || crypto.randomUUID();
  const replay = await tx.get(
    "SELECT id,status FROM inventory_service_consumptions WHERE clinic_id=? AND idempotency_key=?",
    [current.clinicId, idempotencyKey],
  );
  if (replay) return { ...replay, replayed: true, preview };
  const consumptionId = crypto.randomUUID();
  await tx.run(
    `INSERT INTO inventory_service_consumptions
     (id,clinic_id,source_type,source_id,source_label,warehouse_id,status,idempotency_key,
      total_revenue,total_cost,total_margin,created_by_account_id)
     VALUES (?,?,?,?,?,?,'posted',?,?,?,?,?)`,
    [
      consumptionId,
      current.clinicId,
      preview.source.type,
      preview.source.id,
      preview.source.label,
      preview.warehouse.id,
      idempotencyKey,
      preview.totals.revenue,
      preview.totals.cost,
      preview.totals.margin,
      current.accountId,
    ],
  );
  const movementIds = [];
  for (const occurrence of preview.occurrences) {
    const occurrenceId = crypto.randomUUID();
    await tx.run(
      `INSERT INTO inventory_service_consumption_occurrences
       (id,clinic_id,consumption_id,occurrence_type,occurrence_id,invoice_item_id,medical_record_id,
        service_id,recipe_id,recipe_version,service_name_snapshot,service_quantity,revenue_amount,cost_amount,margin_amount)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        occurrenceId,
        current.clinicId,
        consumptionId,
        occurrence.occurrenceType,
        occurrence.occurrenceId,
        occurrence.invoiceItemId,
        occurrence.medicalRecordId,
        occurrence.serviceId,
        occurrence.recipeId,
        occurrence.recipeVersion,
        occurrence.serviceName,
        occurrence.quantity,
        occurrence.revenue,
        occurrence.cost,
        occurrence.margin,
      ],
    );
    for (const line of occurrence.lines) {
      const lineId = crypto.randomUUID();
      await tx.run(
        `INSERT INTO inventory_service_consumption_lines
         (id,clinic_id,consumption_id,occurrence_id,recipe_line_id,original_item_id,item_id,
          requested_quantity,consumed_quantity,is_required,was_substituted,unit_snapshot,cost_amount)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          lineId,
          current.clinicId,
          consumptionId,
          occurrenceId,
          line.recipeLineId,
          line.originalItemId,
          line.item.id,
          line.requestedQuantity,
          line.consumedQuantity,
          line.required ? 1 : 0,
          line.item.substituted ? 1 : 0,
          line.item.unit,
          line.cost,
        ],
      );
      for (const allocation of line.allocations) {
        const allocationId = crypto.randomUUID();
        const movementId = await appendMovement(tx, current, {
          itemId: line.item.id,
          warehouseId: preview.warehouse.id,
          batchId: allocation.batchId,
          movementType: "receipt",
          quantityDelta: -allocation.quantity,
          unitCost: allocation.unitCost,
          sourceType: "service_consumption",
          sourceId: consumptionId,
          sourceLineId: allocationId,
          note: `${preview.source.label} · ${occurrence.serviceName}`,
        });
        await tx.run(
          `INSERT INTO inventory_service_consumption_allocations
           (id,clinic_id,consumption_id,line_id,batch_id,quantity,unit_cost,cost_amount,movement_id)
           VALUES (?,?,?,?,?,?,?,?,?)`,
          [
            allocationId,
            current.clinicId,
            consumptionId,
            lineId,
            allocation.batchId,
            allocation.quantity,
            allocation.unitCost,
            allocation.cost,
            movementId,
          ],
        );
        movementIds.push(movementId);
      }
    }
  }
  if (preview.reservation) {
    await tx.run(
      `UPDATE inventory_reservations
       SET status='released',release_reason='Автоматически использован при проведении нормы',
         released_by_account_id=?,released_at=CURRENT_TIMESTAMP
       WHERE clinic_id=? AND id=? AND status='active'`,
      [current.accountId, current.clinicId, preview.reservation.id],
    );
  }
  await audit(tx, req, "post", consumptionId, {
    sourceType: preview.source.type,
    sourceId: preview.source.id,
    warehouseId: preview.warehouse.id,
    reservationId: preview.reservation?.id || null,
    occurrenceIds: preview.occurrences.map((occurrence) => `${occurrence.occurrenceType}:${occurrence.occurrenceId}`),
    recipeVersions: preview.occurrences.map((occurrence) => ({
      serviceId: occurrence.serviceId,
      recipeId: occurrence.recipeId,
      version: occurrence.recipeVersion,
    })),
    movementIds,
    totals: preview.totals,
  });
  return { id: consumptionId, status: "posted", replayed: false, movementIds, preview };
}

export async function reverseSourceConsumptionsInTransaction(tx, req, typeValue, idValue, reasonValue) {
  const current = actor(req);
  const type = sourceType(typeValue);
  const id = sourceId(idValue);
  const documents = await tx.all(
    "SELECT * FROM inventory_service_consumptions WHERE clinic_id=? AND source_type=? AND source_id=? AND status='posted'",
    [current.clinicId, type, id],
  );
  if (!documents.length) return { ids: [], movementIds: [], skipped: true };
  assertPermissions(req, type, "reverse");
  const reason = requiredText(reasonValue, "Причина сторно");
  const reversedIds = [];
  const movementIds = [];
  for (const document of documents) {
    const allocations = await tx.all(
      `SELECT a.*,l.item_id,m.warehouse_id,m.quantity_delta,m.movement_type
       FROM inventory_service_consumption_allocations a
       JOIN inventory_service_consumption_lines l ON l.id=a.line_id AND l.clinic_id=a.clinic_id
       JOIN inventory_stock_movements m ON m.id=a.movement_id AND m.clinic_id=a.clinic_id
       WHERE a.clinic_id=? AND a.consumption_id=? ORDER BY a.rowid`,
      [current.clinicId, document.id],
    );
    for (const allocation of allocations) {
      const existing = await tx.get(
        "SELECT id FROM inventory_stock_movements WHERE clinic_id=? AND reverses_movement_id=?",
        [current.clinicId, allocation.movement_id],
      );
      if (existing) throw problem(409, "consumption_movement_already_reversed", "Одно из движений уже сторнировано отдельно");
      movementIds.push(await appendMovement(tx, current, {
        itemId: allocation.item_id,
        warehouseId: allocation.warehouse_id,
        batchId: allocation.batch_id,
        movementType: "reversal",
        quantityDelta: -Number(allocation.quantity_delta),
        unitCost: Number(allocation.unit_cost),
        sourceType: "service_consumption_reversal",
        sourceId: document.id,
        sourceLineId: allocation.id,
        note: reason,
        reversesMovementId: allocation.movement_id,
      }));
    }
    await tx.run(
      `UPDATE inventory_service_consumptions
       SET status='reversed',reversal_reason=?,reversed_by_account_id=?,reversed_at=CURRENT_TIMESTAMP
       WHERE clinic_id=? AND id=? AND status='posted'`,
      [reason, current.accountId, current.clinicId, document.id],
    );
    await audit(tx, req, "reverse", document.id, {
      sourceType: type,
      sourceId: id,
      reason,
      movementIds,
      originalCost: Number(document.total_cost),
    });
    reversedIds.push(document.id);
  }
  return { ids: reversedIds, movementIds, skipped: false };
}

async function consumptionDetails(db, current, ids) {
  if (!ids.length) return { occurrences: [], lines: [], allocations: [] };
  const placeholders = ids.map(() => "?").join(",");
  const occurrences = await db.all(
    `SELECT o.*,s.status service_status
     FROM inventory_service_consumption_occurrences o
     LEFT JOIN clinic_services s ON s.id=o.service_id AND s.clinic_id=o.clinic_id
     WHERE o.clinic_id=? AND o.consumption_id IN (${placeholders}) ORDER BY o.rowid`,
    [current.clinicId, ...ids],
  );
  const lines = await db.all(
    `SELECT l.*,i.name item_name,i.code item_code,oi.name original_item_name
     FROM inventory_service_consumption_lines l
     JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
     JOIN inventory_items oi ON oi.id=l.original_item_id AND oi.clinic_id=l.clinic_id
     WHERE l.clinic_id=? AND l.consumption_id IN (${placeholders}) ORDER BY l.rowid`,
    [current.clinicId, ...ids],
  );
  const allocations = await db.all(
    `SELECT a.*,b.batch_number,b.serial_number,b.expires_at
     FROM inventory_service_consumption_allocations a
     JOIN inventory_batches b ON b.id=a.batch_id AND b.clinic_id=a.clinic_id
     WHERE a.clinic_id=? AND a.consumption_id IN (${placeholders}) ORDER BY a.rowid`,
    [current.clinicId, ...ids],
  );
  return { occurrences, lines, allocations };
}

function consumptionDto(row, details) {
  const occurrences = details.occurrences
    .filter((occurrence) => occurrence.consumption_id === row.id)
    .map((occurrence) => {
      const lines = details.lines
        .filter((line) => line.occurrence_id === occurrence.id)
        .map((line) => ({
          id: line.id,
          recipeLineId: line.recipe_line_id,
          originalItemId: line.original_item_id,
          originalItemName: line.original_item_name,
          itemId: line.item_id,
          itemName: line.item_name,
          itemCode: line.item_code,
          requestedQuantity: Number(line.requested_quantity),
          consumedQuantity: Number(line.consumed_quantity),
          required: Boolean(line.is_required),
          substituted: Boolean(line.was_substituted),
          unit: line.unit_snapshot,
          cost: Number(line.cost_amount),
          allocations: details.allocations
            .filter((allocation) => allocation.line_id === line.id)
            .map((allocation) => ({
              id: allocation.id,
              batchId: allocation.batch_id,
              batchNumber: allocation.batch_number,
              serialNumber: allocation.serial_number,
              expiresAt: allocation.expires_at,
              quantity: Number(allocation.quantity),
              unitCost: Number(allocation.unit_cost),
              cost: Number(allocation.cost_amount),
              movementId: allocation.movement_id,
            })),
        }));
      return {
        id: occurrence.id,
        occurrenceType: occurrence.occurrence_type,
        occurrenceId: occurrence.occurrence_id,
        invoiceItemId: occurrence.invoice_item_id,
        medicalRecordId: occurrence.medical_record_id,
        serviceId: Number(occurrence.service_id),
        serviceName: occurrence.service_name_snapshot,
        serviceStatus: occurrence.service_status,
        recipeId: occurrence.recipe_id,
        recipeVersion: Number(occurrence.recipe_version),
        quantity: Number(occurrence.service_quantity),
        revenue: Number(occurrence.revenue_amount),
        cost: Number(occurrence.cost_amount),
        margin: Number(occurrence.margin_amount),
        lines,
      };
    });
  return {
    id: row.id,
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceLabel: row.source_label,
    warehouseId: row.warehouse_id,
    warehouseName: row.warehouse_name,
    status: row.status,
    totalRevenue: Number(row.total_revenue),
    totalCost: Number(row.total_cost),
    totalMargin: Number(row.total_margin),
    reversalReason: row.reversal_reason || "",
    createdBy: row.created_by || "",
    reversedBy: row.reversed_by || "",
    createdAt: row.created_at,
    reversedAt: row.reversed_at,
    occurrences,
  };
}

export async function initializeServiceConsumptions(db) {
  const vaccinationColumns = await db.all("PRAGMA table_info(vaccination_records)");
  if (!vaccinationColumns.some((column) => column.name === "status")) {
    await db.exec("ALTER TABLE vaccination_records ADD COLUMN status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','cancelled'))");
  }
  if (!vaccinationColumns.some((column) => column.name === "cancelled_at")) {
    await db.exec("ALTER TABLE vaccination_records ADD COLUMN cancelled_at DATETIME");
  }
  if (!vaccinationColumns.some((column) => column.name === "cancellation_reason")) {
    await db.exec("ALTER TABLE vaccination_records ADD COLUMN cancellation_reason TEXT NOT NULL DEFAULT ''");
  }
  await db.exec(`
    CREATE TABLE IF NOT EXISTS inventory_service_consumptions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      source_type TEXT NOT NULL CHECK(source_type IN ('invoice','medical_record','vaccination','inpatient')),
      source_id TEXT NOT NULL,
      source_label TEXT NOT NULL,
      warehouse_id TEXT NOT NULL REFERENCES inventory_warehouses(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'posted' CHECK(status IN ('posted','reversed')),
      idempotency_key TEXT NOT NULL,
      total_revenue REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0 CHECK(total_cost>=0),
      total_margin REAL NOT NULL DEFAULT 0,
      reversal_reason TEXT NOT NULL DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      reversed_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      reversed_at DATETIME,
      UNIQUE(clinic_id,source_type,source_id),
      UNIQUE(clinic_id,idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_service_consumptions_list
      ON inventory_service_consumptions(clinic_id,status,created_at DESC);

    CREATE TABLE IF NOT EXISTS inventory_service_consumption_occurrences (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      consumption_id TEXT NOT NULL REFERENCES inventory_service_consumptions(id) ON DELETE RESTRICT,
      occurrence_type TEXT NOT NULL CHECK(occurrence_type IN ('invoice_item','clinical_episode_service','vaccination','inpatient_execution')),
      occurrence_id TEXT NOT NULL,
      invoice_item_id INTEGER REFERENCES clinic_invoice_items(id) ON DELETE RESTRICT,
      medical_record_id INTEGER REFERENCES medical_records(id) ON DELETE RESTRICT,
      service_id INTEGER NOT NULL REFERENCES clinic_services(id) ON DELETE RESTRICT,
      recipe_id TEXT NOT NULL REFERENCES inventory_service_recipes(id) ON DELETE RESTRICT,
      recipe_version INTEGER NOT NULL CHECK(recipe_version>0),
      service_name_snapshot TEXT NOT NULL,
      service_quantity REAL NOT NULL CHECK(service_quantity>0),
      revenue_amount REAL NOT NULL DEFAULT 0,
      cost_amount REAL NOT NULL DEFAULT 0 CHECK(cost_amount>=0),
      margin_amount REAL NOT NULL DEFAULT 0,
      UNIQUE(clinic_id,occurrence_type,occurrence_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_consumption_occurrences_document
      ON inventory_service_consumption_occurrences(clinic_id,consumption_id);

    CREATE TABLE IF NOT EXISTS inventory_service_consumption_lines (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      consumption_id TEXT NOT NULL REFERENCES inventory_service_consumptions(id) ON DELETE RESTRICT,
      occurrence_id TEXT NOT NULL REFERENCES inventory_service_consumption_occurrences(id) ON DELETE RESTRICT,
      recipe_line_id TEXT NOT NULL REFERENCES inventory_service_recipe_lines(id) ON DELETE RESTRICT,
      original_item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      requested_quantity REAL NOT NULL CHECK(requested_quantity>0),
      consumed_quantity REAL NOT NULL CHECK(consumed_quantity>=0),
      is_required INTEGER NOT NULL CHECK(is_required IN (0,1)),
      was_substituted INTEGER NOT NULL CHECK(was_substituted IN (0,1)),
      unit_snapshot TEXT NOT NULL,
      cost_amount REAL NOT NULL DEFAULT 0 CHECK(cost_amount>=0)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_consumption_lines_document
      ON inventory_service_consumption_lines(clinic_id,consumption_id,occurrence_id);

    CREATE TABLE IF NOT EXISTS inventory_service_consumption_allocations (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      consumption_id TEXT NOT NULL REFERENCES inventory_service_consumptions(id) ON DELETE RESTRICT,
      line_id TEXT NOT NULL REFERENCES inventory_service_consumption_lines(id) ON DELETE RESTRICT,
      batch_id TEXT NOT NULL REFERENCES inventory_batches(id) ON DELETE RESTRICT,
      quantity REAL NOT NULL CHECK(quantity>0),
      unit_cost REAL NOT NULL CHECK(unit_cost>=0),
      cost_amount REAL NOT NULL CHECK(cost_amount>=0),
      movement_id TEXT NOT NULL UNIQUE REFERENCES inventory_stock_movements(id) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_consumption_allocations_document
      ON inventory_service_consumption_allocations(clinic_id,consumption_id,line_id);

    CREATE TRIGGER IF NOT EXISTS trg_inventory_service_consumptions_no_delete
      BEFORE DELETE ON inventory_service_consumptions FOR EACH ROW
      BEGIN SELECT RAISE(ABORT, 'inventory service consumption history is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_service_consumptions_reverse_only
      BEFORE UPDATE ON inventory_service_consumptions FOR EACH ROW
      WHEN OLD.status<>'posted' OR NEW.status<>'reversed'
        OR OLD.id IS NOT NEW.id OR OLD.clinic_id IS NOT NEW.clinic_id
        OR OLD.source_type IS NOT NEW.source_type OR OLD.source_id IS NOT NEW.source_id
        OR OLD.source_label IS NOT NEW.source_label OR OLD.warehouse_id IS NOT NEW.warehouse_id
        OR OLD.idempotency_key IS NOT NEW.idempotency_key
        OR OLD.total_revenue IS NOT NEW.total_revenue OR OLD.total_cost IS NOT NEW.total_cost
        OR OLD.total_margin IS NOT NEW.total_margin
        OR OLD.created_by_account_id IS NOT NEW.created_by_account_id OR OLD.created_at IS NOT NEW.created_at
      BEGIN SELECT RAISE(ABORT, 'inventory service consumption can only be reversed'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_consumption_occurrences_no_update
      BEFORE UPDATE ON inventory_service_consumption_occurrences FOR EACH ROW
      BEGIN SELECT RAISE(ABORT, 'inventory service consumption occurrences are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_consumption_occurrences_no_delete
      BEFORE DELETE ON inventory_service_consumption_occurrences FOR EACH ROW
      BEGIN SELECT RAISE(ABORT, 'inventory service consumption occurrences are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_consumption_lines_no_update
      BEFORE UPDATE ON inventory_service_consumption_lines FOR EACH ROW
      BEGIN SELECT RAISE(ABORT, 'inventory service consumption lines are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_consumption_lines_no_delete
      BEFORE DELETE ON inventory_service_consumption_lines FOR EACH ROW
      BEGIN SELECT RAISE(ABORT, 'inventory service consumption lines are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_consumption_allocations_no_update
      BEFORE UPDATE ON inventory_service_consumption_allocations FOR EACH ROW
      BEGIN SELECT RAISE(ABORT, 'inventory service consumption allocations are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_consumption_allocations_no_delete
      BEFORE DELETE ON inventory_service_consumption_allocations FOR EACH ROW
      BEGIN SELECT RAISE(ABORT, 'inventory service consumption allocations are immutable'); END;
  `);
}

export function registerServiceConsumptionRoutes({ app, db, requirePermission }) {
  app.post(
    "/api/inventory/service-consumptions/preview",
    ...requirePermission("inventory.view"),
    route(async (req, res) => {
      res.json(await buildPreview(db, req, req.body, { action: "read" }));
    }),
  );

  app.post(
    "/api/inventory/service-consumptions",
    ...requirePermission("inventory.manage"),
    route(async (req, res) => {
      const result = await withTransaction(db, (tx) => postServiceConsumptionInTransaction(tx, req, {
        ...req.body,
        idempotencyKey: req.get("Idempotency-Key") || req.body.idempotencyKey,
      }));
      res.status(result.replayed ? 200 : result.id ? 201 : 200).json(result);
    }),
  );

  app.get(
    "/api/inventory/service-consumptions",
    ...requirePermission("inventory.view"),
    route(async (req, res) => {
      const current = actor(req);
      const { page, limit, offset } = pagination(req.query);
      const allowedSourceTypes = [...SOURCE_TYPES].filter((type) =>
        permissionsFor(type, "read").every((permission) =>
          req.currentUser.permissions?.includes(permission)));
      if (!allowedSourceTypes.length) {
        return res.json({ items: [], page, limit, total: 0 });
      }
      const requestedSourceType = String(req.query.sourceType || "");
      if (SOURCE_TYPES.has(requestedSourceType) && !allowedSourceTypes.includes(requestedSourceType)) {
        throw problem(403, "forbidden", "Нет права просмотра выбранного источника списания");
      }
      const where = [
        "c.clinic_id=?",
        `c.source_type IN (${allowedSourceTypes.map(() => "?").join(",")})`,
      ];
      const params = [current.clinicId, ...allowedSourceTypes];
      if (SOURCE_TYPES.has(requestedSourceType)) {
        where.push("c.source_type=?");
        params.push(requestedSourceType);
      }
      if (["posted", "reversed"].includes(String(req.query.status || ""))) {
        where.push("c.status=?");
        params.push(String(req.query.status));
      }
      const total = await db.get(
        `SELECT COUNT(*) count FROM inventory_service_consumptions c WHERE ${where.join(" AND ")}`,
        params,
      );
      const rows = await db.all(
        `SELECT c.*,w.name warehouse_name,ca.name created_by,ra.name reversed_by
         FROM inventory_service_consumptions c
         JOIN inventory_warehouses w ON w.id=c.warehouse_id AND w.clinic_id=c.clinic_id
         LEFT JOIN accounts ca ON ca.id=c.created_by_account_id
         LEFT JOIN accounts ra ON ra.id=c.reversed_by_account_id
         WHERE ${where.join(" AND ")}
         ORDER BY datetime(c.created_at) DESC,c.id LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );
      const details = await consumptionDetails(db, current, rows.map((row) => row.id));
      res.json({
        items: rows.map((row) => consumptionDto(row, details)),
        page,
        limit,
        total: Number(total.count),
      });
    }),
  );

  app.post(
    "/api/inventory/service-consumptions/:id/reverse",
    ...requirePermission("inventory.manage"),
    route(async (req, res) => {
      const current = actor(req);
      const document = await db.get(
        "SELECT source_type,source_id,status FROM inventory_service_consumptions WHERE clinic_id=? AND id=?",
        [current.clinicId, req.params.id],
      );
      if (!document) throw problem(404, "service_consumption_not_found", "Документ списания не найден");
      if (document.status === "reversed") {
        return res.json({ ids: [req.params.id], movementIds: [], replayed: true });
      }
      const result = await withTransaction(db, (tx) => reverseSourceConsumptionsInTransaction(
        tx,
        req,
        document.source_type,
        document.source_id,
        req.body.reason,
      ));
      res.json({ ...result, replayed: false });
    }),
  );

  app.get(
    "/api/inventory/service-consumption-sources",
    ...requirePermission("inventory.view"),
    route(async (req, res) => {
      const current = actor(req);
      const type = sourceType(req.query.sourceType);
      assertPermissions(req, type, "read");
      let items = [];
      if (type === "invoice") {
        items = await db.all(
          `SELECT i.id,'Счёт #'||i.id||CASE WHEN c.full_name IS NULL THEN '' ELSE ' · '||c.full_name END label,
            i.status,i.clinic_id branchId
           FROM clinic_invoices i
           LEFT JOIN clients c ON c.id=i.canonical_client_id AND c.clinic_id=?
           WHERE i.subdomain=? AND i.status<>'cancelled'
           ORDER BY datetime(i.invoice_date) DESC,i.id DESC LIMIT 100`,
          [current.clinicId, current.subdomain],
        );
      } else if (type === "medical_record") {
        items = await db.all(
          `SELECT m.id,'Медкарта #'||m.id||' · '||p.alias label,m.status,a.clinic_id branchId
           FROM medical_records m
           JOIN pets p ON p.id=m.pet_id AND p.clinic_id=m.clinic_id
           LEFT JOIN clinic_appointments a ON a.id=m.admission_id AND a.subdomain=?
           WHERE m.clinic_id=? ORDER BY m.id DESC LIMIT 100`,
          [current.subdomain, current.clinicId],
        );
      } else if (type === "vaccination") {
        items = await db.all(
          `SELECT v.id,'Вакцинация #'||v.id||' · '||vc.name||' · '||p.alias label,
            COALESCE(v.status,'active') status,a.clinic_id branchId
           FROM vaccination_records v
           JOIN vaccine_catalog vc ON vc.id=v.vaccine_id AND vc.clinic_id=v.clinic_id
           JOIN pets p ON p.id=v.pet_id AND p.clinic_id=v.clinic_id
           LEFT JOIN clinic_appointments a ON a.id=v.appointment_id AND a.subdomain=?
           WHERE v.clinic_id=? AND COALESCE(v.status,'active')<>'cancelled'
           ORDER BY datetime(v.administered_at) DESC,v.id DESC LIMIT 100`,
          [current.subdomain, current.clinicId],
        );
      } else if (type === "inpatient") {
        items = await db.all(
          `SELECT x.id,'Стационар · '||p.alias||' · '||r.title label,
            x.status,a.branch_id branchId
           FROM inpatient_order_occurrences x
           JOIN inpatient_order_revisions r ON r.id=x.revision_id AND r.clinic_id=x.clinic_id
           JOIN inpatient_admissions a ON a.id=x.admission_id AND a.clinic_id=x.clinic_id
           JOIN pets p ON p.id=a.pet_id AND p.clinic_id=a.clinic_id
           WHERE x.clinic_id=? AND x.status='completed' AND r.service_id IS NOT NULL
           ORDER BY datetime(COALESCE(x.completed_at,x.scheduled_at)) DESC,x.id DESC LIMIT 100`,
          [current.clinicId],
        );
      }
      res.json({ items });
    }),
  );
}
