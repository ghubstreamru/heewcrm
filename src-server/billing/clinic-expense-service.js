import crypto from "crypto";

const DEFAULT_CATEGORIES = [
  { name: "Аренда помещений", code: "rent", costType: "opex" },
  { name: "Коммунальные платежи", code: "utilities", costType: "opex" },
  { name: "Утилизация биоотходов (Класс Б/В)", code: "bio_waste", costType: "opex" },
  { name: "Маркетинг и реклама", code: "marketing", costType: "opex" },
  { name: "Связь, телефония и IT", code: "telecom_it", costType: "opex" },
  { name: "Хозяйственные и расходные нужды", code: "household", costType: "opex" },
  { name: "Оборудование и сервисное ТО", code: "equipment_service", costType: "capex" },
  { name: "ФОТ: Оклады и администрация", code: "payroll_fixed", costType: "opex" },
  { name: "Налоги и сборы", code: "taxes", costType: "opex" },
];

export async function initClinicExpenseSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_expense_categories (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL,
      cost_type TEXT NOT NULL DEFAULT 'opex',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, code)
    );

    CREATE TABLE IF NOT EXISTS clinic_expenses (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL,
      branch_id INTEGER,
      category_id TEXT NOT NULL,
      amount REAL NOT NULL,
      expense_date TEXT NOT NULL,
      period_type TEXT NOT NULL DEFAULT 'one_time',
      period_month TEXT,
      payment_source TEXT NOT NULL DEFAULT 'bank_account',
      document_number TEXT,
      comment TEXT,
      created_by_user_id INTEGER,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (category_id) REFERENCES clinic_expense_categories(id)
    );

    CREATE INDEX IF NOT EXISTS idx_clinic_expenses_clinic_date
      ON clinic_expenses(clinic_id, expense_date);
    CREATE INDEX IF NOT EXISTS idx_clinic_expenses_period_month
      ON clinic_expenses(clinic_id, period_month);
  `);

  const branchColumns = await db.all("PRAGMA table_info(clinic_branches)");
  const colNames = new Set(branchColumns.map((c) => c.name));

  if (!colNames.has("card_acquiring_rate")) {
    await db.exec("ALTER TABLE clinic_branches ADD COLUMN card_acquiring_rate REAL DEFAULT 0.019");
  }
  if (!colNames.has("sbp_acquiring_rate")) {
    await db.exec("ALTER TABLE clinic_branches ADD COLUMN sbp_acquiring_rate REAL DEFAULT 0.007");
  }
}

export function createClinicExpenseService({ db }) {
  async function ensureDefaultCategories(clinicId) {
    const existing = await db.all(
      "SELECT code FROM clinic_expense_categories WHERE clinic_id = ?",
      [clinicId]
    );
    const existingCodes = new Set(existing.map((e) => e.code));

    for (const cat of DEFAULT_CATEGORIES) {
      if (!existingCodes.has(cat.code)) {
        await db.run(
          `INSERT OR IGNORE INTO clinic_expense_categories (id, clinic_id, name, code, cost_type, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)`,
          [crypto.randomUUID(), clinicId, cat.name, cat.code, cat.costType]
        );
      }
    }
  }

  return {
    async listCategories(clinicId) {
      await ensureDefaultCategories(clinicId);
      return db.all(
        `SELECT id, clinic_id, name, code, cost_type, is_active, created_at
         FROM clinic_expense_categories
         WHERE clinic_id = ? AND is_active = 1
         ORDER BY name ASC`,
        [clinicId]
      );
    },

    async createCategory(clinicId, { name, code, costType }) {
      const cleanName = String(name || "").trim();
      if (!cleanName) {
        throw { status: 400, message: "Укажите наименование статьи расхода" };
      }
      let cleanCode = String(code || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
      if (!cleanCode) {
        cleanCode = `custom_${Date.now().toString(36)}`;
      }
      const allowedCostTypes = new Set(["opex", "cogs", "capex"]);
      const finalCostType = allowedCostTypes.has(costType) ? costType : "opex";

      const existing = await db.get(
        "SELECT id, is_active FROM clinic_expense_categories WHERE clinic_id = ? AND (code = ? OR name = ?)",
        [clinicId, cleanCode, cleanName]
      );

      if (existing) {
        if (existing.is_active === 0) {
          await db.run(
            "UPDATE clinic_expense_categories SET is_active = 1, name = ?, cost_type = ? WHERE id = ?",
            [cleanName, finalCostType, existing.id]
          );
          return { id: existing.id, restored: true };
        }
        throw { status: 409, message: "Статья расхода с таким названием или кодом уже существует" };
      }

      const id = crypto.randomUUID();
      await db.run(
        `INSERT INTO clinic_expense_categories (id, clinic_id, name, code, cost_type, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 1, CURRENT_TIMESTAMP)`,
        [id, clinicId, cleanName, cleanCode, finalCostType]
      );

      return { id, name: cleanName, code: cleanCode, costType: finalCostType };
    },

    async listExpenses(clinicId, { startDate, endDate, branchId, categoryId, periodMonth } = {}) {
      const conditions = ["e.clinic_id = ?"];
      const params = [clinicId];

      if (branchId && branchId !== "all") {
        conditions.push("e.branch_id = ?");
        params.push(Number(branchId));
      }
      if (categoryId && categoryId !== "all") {
        conditions.push("e.category_id = ?");
        params.push(categoryId);
      }
      if (periodMonth) {
        conditions.push("(e.period_month = ? OR (e.period_type = 'one_time' AND e.expense_date LIKE ?))");
        params.push(periodMonth, `${periodMonth}%`);
      } else {
        if (startDate) {
          conditions.push("e.expense_date >= ?");
          params.push(startDate.slice(0, 10));
        }
        if (endDate) {
          conditions.push("e.expense_date <= ?");
          params.push(endDate.slice(0, 10));
        }
      }

      const sql = `
        SELECT
          e.id,
          e.clinic_id,
          e.branch_id,
          b.name as branch_name,
          e.category_id,
          c.name as category_name,
          c.code as category_code,
          c.cost_type,
          e.amount,
          e.expense_date,
          e.period_type,
          e.period_month,
          e.payment_source,
          e.document_number,
          e.comment,
          e.created_by_user_id,
          e.created_at
        FROM clinic_expenses e
        LEFT JOIN clinic_expense_categories c ON c.id = e.category_id
        LEFT JOIN clinic_branches b ON b.id = e.branch_id
        WHERE ${conditions.join(" AND ")}
        ORDER BY e.expense_date DESC, e.created_at DESC
      `;

      return db.all(sql, params);
    },

    async createExpense(clinicId, userId, data) {
      const amount = Number(data.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw { status: 400, message: "Сумма расхода должна быть положительным числом" };
      }

      const categoryId = String(data.categoryId || "").trim();
      const category = await db.get(
        "SELECT id FROM clinic_expense_categories WHERE id = ? AND clinic_id = ? AND is_active = 1",
        [categoryId, clinicId]
      );
      if (!category) {
        throw { status: 400, message: "Выберите действующую статью расхода" };
      }

      const branchId = data.branchId && data.branchId !== "all" ? Number(data.branchId) : null;
      if (branchId) {
        const branch = await db.get(
          "SELECT id FROM clinic_branches WHERE id = ?",
          [branchId]
        );
        if (!branch) {
          throw { status: 400, message: "Указанный филиал не найден" };
        }
      }

      const periodType = data.periodType === "monthly" ? "monthly" : "one_time";
      const expenseDate = String(data.expenseDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const periodMonth = periodType === "monthly"
        ? (data.periodMonth ? String(data.periodMonth).slice(0, 7) : expenseDate.slice(0, 7))
        : null;

      const allowedSources = new Set(["bank_account", "cashbox"]);
      const paymentSource = allowedSources.has(data.paymentSource) ? data.paymentSource : "bank_account";

      const id = crypto.randomUUID();
      await db.run(
        `INSERT INTO clinic_expenses (
          id, clinic_id, branch_id, category_id, amount,
          expense_date, period_type, period_month,
          payment_source, document_number, comment,
          created_by_user_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [
          id,
          clinicId,
          branchId,
          categoryId,
          Math.round(amount * 100) / 100,
          expenseDate,
          periodType,
          periodMonth,
          paymentSource,
          String(data.documentNumber || "").trim().slice(0, 100) || null,
          String(data.comment || "").trim().slice(0, 500) || null,
          userId || null,
        ]
      );

      return { id, success: true };
    },

    async deleteExpense(clinicId, expenseId) {
      const result = await db.run(
        "DELETE FROM clinic_expenses WHERE id = ? AND clinic_id = ?",
        [expenseId, clinicId]
      );
      if (result.changes === 0) {
        throw { status: 404, message: "Расходная запись не найдена или уже удалена" };
      }
      return { success: true };
    },

    async getBranchRates(clinicId, branchId) {
      const branch = await db.get(
        "SELECT id, name, card_acquiring_rate, sbp_acquiring_rate FROM clinic_branches WHERE id = ?",
        [branchId]
      );
      if (!branch) {
        throw { status: 404, message: "Филиал не найден" };
      }
      return {
        id: branch.id,
        name: branch.name,
        cardAcquiringRate: branch.card_acquiring_rate ?? 0.019,
        sbpAcquiringRate: branch.sbp_acquiring_rate ?? 0.007,
      };
    },

    async updateBranchRates(clinicId, branchId, { cardRate, sbpRate }) {
      const numCardRate = Number(cardRate);
      const numSbpRate = Number(sbpRate);

      if (!Number.isFinite(numCardRate) || numCardRate < 0 || numCardRate > 0.2) {
        throw { status: 400, message: "Ставка по картам должна быть от 0% до 20% (например, 0.019 для 1.9%)" };
      }
      if (!Number.isFinite(numSbpRate) || numSbpRate < 0 || numSbpRate > 0.2) {
        throw { status: 400, message: "Ставка по СБП должна быть от 0% до 20% (например, 0.007 для 0.7%)" };
      }

      await db.run(
        "UPDATE clinic_branches SET card_acquiring_rate = ?, sbp_acquiring_rate = ? WHERE id = ?",
        [numCardRate, numSbpRate, branchId]
      );

      return { success: true, cardRate: numCardRate, sbpRate: numSbpRate };
    },
  };
}

export function registerClinicExpenseRoutes(app, { expenseService, requirePermission }) {
  app.get(
    "/api/billing/expenses/categories",
    ...requirePermission("billing.invoices.view"),
    async (req, res, next) => {
      try {
        const clinicId = req.currentUser.clinic_id || req.currentUser.clinicId;
        const categories = await expenseService.listCategories(clinicId);
        res.json({ categories });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    "/api/billing/expenses/categories",
    ...requirePermission("billing.invoices.issue"),
    async (req, res, next) => {
      try {
        const clinicId = req.currentUser.clinic_id || req.currentUser.clinicId;
        const result = await expenseService.createCategory(clinicId, req.body || {});
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    "/api/billing/expenses",
    ...requirePermission("billing.invoices.view"),
    async (req, res, next) => {
      try {
        const clinicId = req.currentUser.clinic_id || req.currentUser.clinicId;
        const expenses = await expenseService.listExpenses(clinicId, req.query || {});
        res.json({ expenses });
      } catch (err) {
        next(err);
      }
    }
  );

  app.post(
    "/api/billing/expenses",
    ...requirePermission("billing.invoices.issue"),
    async (req, res, next) => {
      try {
        const clinicId = req.currentUser.clinic_id || req.currentUser.clinicId;
        const userId = req.currentUser.id || req.currentUser.accountId;
        const result = await expenseService.createExpense(clinicId, userId, req.body || {});
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.delete(
    "/api/billing/expenses/:id",
    ...requirePermission("billing.invoices.cancel"),
    async (req, res, next) => {
      try {
        const clinicId = req.currentUser.clinic_id || req.currentUser.clinicId;
        const result = await expenseService.deleteExpense(clinicId, req.params.id);
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.get(
    "/api/billing/branches/:id/rates",
    ...requirePermission("billing.invoices.view"),
    async (req, res, next) => {
      try {
        const clinicId = req.currentUser.clinic_id || req.currentUser.clinicId;
        const rates = await expenseService.getBranchRates(clinicId, req.params.id);
        res.json(rates);
      } catch (err) {
        next(err);
      }
    }
  );

  app.put(
    "/api/billing/branches/:id/rates",
    ...requirePermission("billing.services.prices"),
    async (req, res, next) => {
      try {
        const clinicId = req.currentUser.clinic_id || req.currentUser.clinicId;
        const result = await expenseService.updateBranchRates(clinicId, req.params.id, req.body || {});
        res.json(result);
      } catch (err) {
        next(err);
      }
    }
  );
}
