import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

const RECIPE_STATUSES = new Set(["draft", "published", "deactivated"]);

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
        return next(problem(409, "service_recipe_conflict", "Конфликт уникальности нормы расхода"));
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
  };
}

function pagination(query) {
  const page = Math.max(1, Math.min(100000, Number.parseInt(query.page, 10) || 1));
  const limit = Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || 50));
  return { page, limit, offset: (page - 1) * limit };
}

function optionalText(value, limit = 500) {
  return String(value || "").trim().slice(0, limit);
}

function hasAllPermissions(req, permissions) {
  return permissions.every((permission) => req.currentUser.permissions?.includes(permission));
}

async function audit(tx, req, action, entityId, payload = {}) {
  const current = actor(req);
  await tx.run(
    "INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",
    [
      current.clinicId,
      current.accountId,
      current.membershipId,
      action,
      "inventory_service_recipe",
      entityId,
      JSON.stringify(payload),
    ],
  );
}

async function tenantRecipe(db, clinicId, id) {
  const recipe = await db.get(
    "SELECT * FROM inventory_service_recipes WHERE clinic_id=? AND id=?",
    [clinicId, String(id || "")],
  );
  if (!recipe) throw problem(404, "service_recipe_not_found", "Норма расхода не найдена");
  return recipe;
}

async function validateRecipeInput(tx, current, input) {
  const serviceId = Number(input.serviceId);
  if (!Number.isInteger(serviceId) || serviceId <= 0) {
    throw problem(400, "invalid_service_recipe", "Выберите услугу");
  }
  const service = await tx.get(
    "SELECT id,name,status FROM clinic_services WHERE clinic_id=? AND id=?",
    [current.clinicId, serviceId],
  );
  if (!service) throw problem(404, "service_recipe_reference_not_found", "Услуга не найдена");
  if (service.status !== "active") {
    throw problem(409, "service_recipe_reference_inactive", "Услуга архивирована");
  }
  const sourceLines = Array.isArray(input.lines) ? input.lines : [];
  if (!sourceLines.length || sourceLines.length > 100) {
    throw problem(400, "invalid_service_recipe_lines", "Норма должна содержать от 1 до 100 позиций");
  }
  const seen = new Set();
  const lines = [];
  for (const source of sourceLines) {
    const itemId = String(source.itemId || "");
    if (!itemId || seen.has(itemId)) {
      throw problem(400, "duplicate_service_recipe_item", "Складская позиция не должна повторяться в норме");
    }
    seen.add(itemId);
    const item = await tx.get(
      `SELECT i.id,i.name,i.status,u.symbol
       FROM inventory_items i
       JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
       WHERE i.clinic_id=? AND i.id=?`,
      [current.clinicId, itemId],
    );
    if (!item) throw problem(404, "service_recipe_reference_not_found", "Складская позиция не найдена");
    if (item.status !== "active") {
      throw problem(409, "service_recipe_reference_inactive", `Позиция «${item.name}» деактивирована`);
    }
    const quantity = Math.round(Number(source.quantity) * 1e6) / 1e6;
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw problem(400, "invalid_service_recipe_quantity", `Укажите положительное количество для «${item.name}»`);
    }
    lines.push({
      id: crypto.randomUUID(),
      itemId: item.id,
      itemName: item.name,
      unit: item.symbol,
      quantity,
      isRequired: source.isRequired !== false,
      allowSubstitution: Boolean(source.allowSubstitution),
      note: optionalText(source.note, 300),
    });
  }
  return {
    service,
    note: optionalText(input.note, 500),
    lines,
  };
}

async function insertLines(tx, current, recipeId, lines) {
  for (const line of lines) {
    await tx.run(
      `INSERT INTO inventory_service_recipe_lines
       (id,clinic_id,recipe_id,item_id,quantity,is_required,allow_substitution,note)
       VALUES (?,?,?,?,?,?,?,?)`,
      [
        line.id,
        current.clinicId,
        recipeId,
        line.itemId,
        line.quantity,
        line.isRequired ? 1 : 0,
        line.allowSubstitution ? 1 : 0,
        line.note,
      ],
    );
  }
}

function recipeDto(row, lines) {
  return {
    id: row.id,
    serviceId: Number(row.service_id),
    serviceName: row.service_name,
    serviceStatus: row.service_status,
    version: Number(row.version),
    status: row.status,
    note: row.note || "",
    createdAt: row.created_at,
    publishedAt: row.published_at,
    deactivatedAt: row.deactivated_at,
    createdBy: row.created_by || "",
    publishedBy: row.published_by || "",
    deactivatedBy: row.deactivated_by || "",
    lines: lines.map((line) => ({
      id: line.id,
      itemId: line.item_id,
      itemName: line.item_name,
      itemCode: line.item_code,
      itemStatus: line.item_status,
      unit: line.unit,
      quantity: Number(line.quantity),
      isRequired: Boolean(line.is_required),
      allowSubstitution: Boolean(line.allow_substitution),
      note: line.note || "",
    })),
  };
}

export async function initializeServiceRecipes(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS inventory_service_recipes (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      service_id INTEGER NOT NULL REFERENCES clinic_services(id) ON DELETE RESTRICT,
      version INTEGER NOT NULL CHECK(version>0),
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','deactivated')),
      note TEXT NOT NULL DEFAULT '',
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      published_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      deactivated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      published_at DATETIME,
      deactivated_at DATETIME,
      UNIQUE(clinic_id,service_id,version)
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_service_recipes_draft
      ON inventory_service_recipes(clinic_id,service_id) WHERE status='draft';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inventory_service_recipes_published
      ON inventory_service_recipes(clinic_id,service_id) WHERE status='published';
    CREATE INDEX IF NOT EXISTS idx_inventory_service_recipes_list
      ON inventory_service_recipes(clinic_id,status,service_id,version DESC);

    CREATE TABLE IF NOT EXISTS inventory_service_recipe_lines (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      recipe_id TEXT NOT NULL REFERENCES inventory_service_recipes(id) ON DELETE RESTRICT,
      item_id TEXT NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
      quantity REAL NOT NULL CHECK(quantity>0),
      is_required INTEGER NOT NULL DEFAULT 1 CHECK(is_required IN (0,1)),
      allow_substitution INTEGER NOT NULL DEFAULT 0 CHECK(allow_substitution IN (0,1)),
      note TEXT NOT NULL DEFAULT '',
      UNIQUE(recipe_id,item_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inventory_service_recipe_lines
      ON inventory_service_recipe_lines(clinic_id,recipe_id,item_id);

    CREATE TRIGGER IF NOT EXISTS trg_inventory_service_recipes_no_delete
      BEFORE DELETE ON inventory_service_recipes FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'inventory service recipe history is immutable');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_service_recipes_lifecycle_only
      BEFORE UPDATE ON inventory_service_recipes FOR EACH ROW
      WHEN NOT (
        OLD.id IS NEW.id
        AND OLD.clinic_id IS NEW.clinic_id
        AND OLD.service_id IS NEW.service_id
        AND OLD.version IS NEW.version
        AND OLD.created_by_account_id IS NEW.created_by_account_id
        AND OLD.created_at IS NEW.created_at
        AND (
          (OLD.status='draft' AND NEW.status='draft'
            AND OLD.published_by_account_id IS NEW.published_by_account_id
            AND OLD.published_at IS NEW.published_at
            AND OLD.deactivated_by_account_id IS NEW.deactivated_by_account_id
            AND OLD.deactivated_at IS NEW.deactivated_at)
          OR
          (OLD.status='draft' AND NEW.status='published'
            AND OLD.note IS NEW.note
            AND OLD.deactivated_by_account_id IS NEW.deactivated_by_account_id
            AND OLD.deactivated_at IS NEW.deactivated_at)
          OR
          (OLD.status='draft' AND NEW.status='deactivated'
            AND OLD.note IS NEW.note
            AND OLD.published_by_account_id IS NEW.published_by_account_id
            AND OLD.published_at IS NEW.published_at)
          OR
          (OLD.status='published' AND NEW.status='deactivated'
            AND OLD.note IS NEW.note
            AND OLD.published_by_account_id IS NEW.published_by_account_id
            AND OLD.published_at IS NEW.published_at)
        )
      )
      BEGIN
        SELECT RAISE(ABORT, 'inventory service recipe can only advance through its lifecycle');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_service_recipe_lines_insert_draft
      BEFORE INSERT ON inventory_service_recipe_lines FOR EACH ROW
      WHEN COALESCE((SELECT status FROM inventory_service_recipes WHERE id=NEW.recipe_id),'missing')<>'draft'
      BEGIN
        SELECT RAISE(ABORT, 'published inventory service recipe lines are immutable');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_service_recipe_lines_update_draft
      BEFORE UPDATE ON inventory_service_recipe_lines FOR EACH ROW
      WHEN COALESCE((SELECT status FROM inventory_service_recipes WHERE id=OLD.recipe_id),'missing')<>'draft'
      BEGIN
        SELECT RAISE(ABORT, 'published inventory service recipe lines are immutable');
      END;
    CREATE TRIGGER IF NOT EXISTS trg_inventory_service_recipe_lines_delete_draft
      BEFORE DELETE ON inventory_service_recipe_lines FOR EACH ROW
      WHEN COALESCE((SELECT status FROM inventory_service_recipes WHERE id=OLD.recipe_id),'missing')<>'draft'
      BEGIN
        SELECT RAISE(ABORT, 'published inventory service recipe lines are immutable');
      END;
  `);
}

export function registerServiceRecipeRoutes({ app, db, requirePermission }) {
  const readGuards = [
    ...requirePermission("inventory.view"),
    ...requirePermission("billing.services.view"),
  ];
  const writeGuards = [
    ...requirePermission("inventory.manage"),
    ...requirePermission("billing.services.manage"),
  ];

  app.get("/api/inventory/service-recipes", ...readGuards, route(async (req, res) => {
    const current = actor(req);
    const { page, limit, offset } = pagination(req.query);
    const includeDraft = req.query.includeDraft === "true" &&
      hasAllPermissions(req, ["inventory.manage", "billing.services.manage"]);
    const requestedStatus = String(req.query.status || "");
    const statuses = includeDraft
      ? (RECIPE_STATUSES.has(requestedStatus) ? [requestedStatus] : [...RECIPE_STATUSES])
      : (requestedStatus === "deactivated" ? ["deactivated"] : ["published"]);
    const placeholders = statuses.map(() => "?").join(",");
    const params = [current.clinicId, ...statuses];
    const total = await db.get(
      `SELECT COUNT(*) count FROM inventory_service_recipes WHERE clinic_id=? AND status IN (${placeholders})`,
      params,
    );
    const rows = await db.all(
      `SELECT r.*,s.name service_name,s.status service_status,
        ca.name created_by,pa.name published_by,da.name deactivated_by
       FROM inventory_service_recipes r
       JOIN clinic_services s ON s.id=r.service_id AND s.clinic_id=r.clinic_id
       LEFT JOIN accounts ca ON ca.id=r.created_by_account_id
       LEFT JOIN accounts pa ON pa.id=r.published_by_account_id
       LEFT JOIN accounts da ON da.id=r.deactivated_by_account_id
       WHERE r.clinic_id=? AND r.status IN (${placeholders})
       ORDER BY s.name,r.version DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    const lines = rows.length
      ? await db.all(
          `SELECT l.*,i.name item_name,i.code item_code,i.status item_status,u.symbol unit
           FROM inventory_service_recipe_lines l
           JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
           JOIN inventory_units u ON u.id=i.storage_unit_id AND u.clinic_id=i.clinic_id
           WHERE l.clinic_id=? AND l.recipe_id IN (${rows.map(() => "?").join(",")})
           ORDER BY i.name,l.id`,
          [current.clinicId, ...rows.map((row) => row.id)],
        )
      : [];
    res.json({
      items: rows.map((row) => recipeDto(row, lines.filter((line) => line.recipe_id === row.id))),
      page,
      limit,
      total: Number(total.count),
    });
  }));

  app.post("/api/inventory/service-recipes", ...writeGuards, route(async (req, res) => {
    const current = actor(req);
    const id = crypto.randomUUID();
    let version = 1;
    await withTransaction(db, async (tx) => {
      const input = await validateRecipeInput(tx, current, req.body);
      const existingDraft = await tx.get(
        "SELECT id FROM inventory_service_recipes WHERE clinic_id=? AND service_id=? AND status='draft'",
        [current.clinicId, input.service.id],
      );
      if (existingDraft) throw problem(409, "service_recipe_draft_exists", "Для услуги уже существует черновик нормы");
      const latest = await tx.get(
        "SELECT COALESCE(MAX(version),0) version FROM inventory_service_recipes WHERE clinic_id=? AND service_id=?",
        [current.clinicId, input.service.id],
      );
      version = Number(latest.version) + 1;
      await tx.run(
        `INSERT INTO inventory_service_recipes
         (id,clinic_id,service_id,version,note,created_by_account_id)
         VALUES (?,?,?,?,?,?)`,
        [id, current.clinicId, input.service.id, version, input.note, current.accountId],
      );
      await insertLines(tx, current, id, input.lines);
      await audit(tx, req, "create_draft", id, {
        serviceId: input.service.id,
        version,
        lineCount: input.lines.length,
        itemIds: input.lines.map((line) => line.itemId),
      });
    });
    res.status(201).json({ id, version, status: "draft" });
  }));

  app.put("/api/inventory/service-recipes/:id", ...writeGuards, route(async (req, res) => {
    const current = actor(req);
    await withTransaction(db, async (tx) => {
      const recipe = await tenantRecipe(tx, current.clinicId, req.params.id);
      if (recipe.status !== "draft") {
        throw problem(409, "service_recipe_immutable", "Опубликованную норму нельзя изменить; создайте новую версию");
      }
      const input = await validateRecipeInput(tx, current, { ...req.body, serviceId: recipe.service_id });
      await tx.run(
        "UPDATE inventory_service_recipes SET note=? WHERE clinic_id=? AND id=?",
        [input.note, current.clinicId, recipe.id],
      );
      await tx.run(
        "DELETE FROM inventory_service_recipe_lines WHERE clinic_id=? AND recipe_id=?",
        [current.clinicId, recipe.id],
      );
      await insertLines(tx, current, recipe.id, input.lines);
      await audit(tx, req, "update_draft", recipe.id, {
        serviceId: input.service.id,
        version: Number(recipe.version),
        lineCount: input.lines.length,
        itemIds: input.lines.map((line) => line.itemId),
      });
    });
    res.json({ id: String(req.params.id), status: "draft" });
  }));

  app.post("/api/inventory/service-recipes/:id/publish", ...writeGuards, route(async (req, res) => {
    const current = actor(req);
    let supersededRecipeId = null;
    await withTransaction(db, async (tx) => {
      const recipe = await tenantRecipe(tx, current.clinicId, req.params.id);
      if (recipe.status !== "draft") {
        throw problem(409, "service_recipe_invalid_status", "Опубликовать можно только черновик нормы");
      }
      const service = await tx.get(
        "SELECT status FROM clinic_services WHERE clinic_id=? AND id=?",
        [current.clinicId, recipe.service_id],
      );
      if (!service || service.status !== "active") {
        throw problem(409, "service_recipe_reference_inactive", "Нельзя опубликовать норму архивированной услуги");
      }
      const inactiveItem = await tx.get(
        `SELECT i.name FROM inventory_service_recipe_lines l
         JOIN inventory_items i ON i.id=l.item_id AND i.clinic_id=l.clinic_id
         WHERE l.clinic_id=? AND l.recipe_id=? AND i.status<>'active' LIMIT 1`,
        [current.clinicId, recipe.id],
      );
      if (inactiveItem) {
        throw problem(409, "service_recipe_reference_inactive", `Позиция «${inactiveItem.name}» деактивирована`);
      }
      const line = await tx.get(
        "SELECT id FROM inventory_service_recipe_lines WHERE clinic_id=? AND recipe_id=? LIMIT 1",
        [current.clinicId, recipe.id],
      );
      if (!line) throw problem(409, "service_recipe_empty", "Нельзя опубликовать пустую норму");
      const published = await tx.get(
        "SELECT id,version FROM inventory_service_recipes WHERE clinic_id=? AND service_id=? AND status='published'",
        [current.clinicId, recipe.service_id],
      );
      if (published) {
        supersededRecipeId = published.id;
        await tx.run(
          `UPDATE inventory_service_recipes
           SET status='deactivated',deactivated_by_account_id=?,deactivated_at=CURRENT_TIMESTAMP
           WHERE clinic_id=? AND id=? AND status='published'`,
          [current.accountId, current.clinicId, published.id],
        );
      }
      await tx.run(
        `UPDATE inventory_service_recipes
         SET status='published',published_by_account_id=?,published_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status='draft'`,
        [current.accountId, current.clinicId, recipe.id],
      );
      await audit(tx, req, "publish", recipe.id, {
        serviceId: Number(recipe.service_id),
        version: Number(recipe.version),
        supersededRecipeId,
      });
    });
    res.json({ id: String(req.params.id), status: "published", supersededRecipeId });
  }));

  app.post("/api/inventory/service-recipes/:id/deactivate", ...writeGuards, route(async (req, res) => {
    const current = actor(req);
    const reason = optionalText(req.body.reason, 500);
    if (!reason) throw problem(400, "service_recipe_reason_required", "Укажите причину деактивации");
    await withTransaction(db, async (tx) => {
      const recipe = await tenantRecipe(tx, current.clinicId, req.params.id);
      if (!["draft", "published"].includes(recipe.status)) {
        throw problem(409, "service_recipe_invalid_status", "Норма уже деактивирована");
      }
      await tx.run(
        `UPDATE inventory_service_recipes
         SET status='deactivated',deactivated_by_account_id=?,deactivated_at=CURRENT_TIMESTAMP
         WHERE clinic_id=? AND id=? AND status=?`,
        [current.accountId, current.clinicId, recipe.id, recipe.status],
      );
      await audit(tx, req, "deactivate", recipe.id, {
        serviceId: Number(recipe.service_id),
        version: Number(recipe.version),
        previousStatus: recipe.status,
        reason,
      });
    });
    res.json({ id: String(req.params.id), status: "deactivated" });
  }));
}
