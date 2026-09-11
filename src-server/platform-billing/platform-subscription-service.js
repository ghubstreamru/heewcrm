import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { createPaymentProvider, normalizePaymentMethod } from "../payments/payment-providers.js";
import { generateSubscriptionInvoicePdf, generateSubscriptionActPdf } from "../documents/tax-docs.js";
import {
  initializeNpdReceiptsSchema,
  createNpdReceiptForPayment,
  cancelNpdReceipt,
  checkNpdLimitExceeded,
} from "./npd-receipt-service.js";
import { processPartnerRewardForPayment } from "../partners/partner-service.js";

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function parseJson(str, fallback = {}) {
  try {
    return JSON.parse(str || "{}");
  } catch {
    return fallback;
  }
}

const DEFAULT_PLANS = [
  {
    id: "plan_solo",
    code: "solo",
    name: "Кабинет / Соло",
    description: "Для частнопрактикующих специалистов, узких экспертов и небольших процедурных кабинетов.",
    price_monthly_rub: 1490,
    price_yearly_rub: 13320, // 1 110 руб./мес. (-25%)
    sort_order: 1,
    limits: {
      max_active_doctors: 2,
      max_branches: 1,
      max_storage_mb: 5120, // 5 GB
      max_ai_requests_per_month: 100,
      has_inpatient: 0,
      has_payroll: 0,
      has_service_recipes: 0,
      has_branded_portal: 0,
      has_support_priority: 0,
    },
  },
  {
    id: "plan_clinic",
    code: "clinic",
    name: "Клиника",
    description: "Флагманский тариф для стандартной ветеринарной клиники с приемом, аптекой и расчетом сдельной зарплаты.",
    price_monthly_rub: 3990,
    price_yearly_rub: 35880, // 2 990 руб./мес. (-25%)
    sort_order: 2,
    limits: {
      max_active_doctors: 6,
      max_branches: 2,
      max_storage_mb: 30720, // 30 GB
      max_ai_requests_per_month: 500,
      has_inpatient: 0,
      has_payroll: 1,
      has_service_recipes: 1,
      has_branded_portal: 1,
      has_support_priority: 0,
    },
  },
  {
    id: "plan_hospital",
    code: "hospital",
    name: "Госпиталь",
    description: "Для многопрофильных ветцентров с круглосуточным стационаром, хирургическим блоком, ОРИТ и лабораторией.",
    price_monthly_rub: 7990,
    price_yearly_rub: 71880, // 5 990 руб./мес. (-25%)
    sort_order: 3,
    limits: {
      max_active_doctors: 15,
      max_branches: 5,
      max_storage_mb: 153600, // 150 GB
      max_ai_requests_per_month: 2000,
      has_inpatient: 1,
      has_payroll: 1,
      has_service_recipes: 1,
      has_branded_portal: 1,
      has_support_priority: 1,
    },
  },
  {
    id: "plan_network",
    code: "network",
    name: "Сеть клиник",
    description: "Для сетевых ветеринарных холдингов с неограниченным числом филиалов, врачей и централизованным складом.",
    price_monthly_rub: 14900,
    price_yearly_rub: 134040, // 11 170 руб./мес. (-25%)
    sort_order: 4,
    limits: {
      max_active_doctors: -1, // безлимит
      max_branches: -1, // безлимит
      max_storage_mb: 512000, // 500 GB
      max_ai_requests_per_month: 10000,
      has_inpatient: 1,
      has_payroll: 1,
      has_service_recipes: 1,
      has_branded_portal: 1,
      has_support_priority: 1,
    },
  },
];

export async function initializePlatformBilling(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_subscription_plans (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      price_monthly_rub INTEGER NOT NULL,
      price_yearly_rub INTEGER NOT NULL,
      limits_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS clinic_subscriptions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      plan_code TEXT NOT NULL REFERENCES platform_subscription_plans(code) ON DELETE RESTRICT,
      status TEXT NOT NULL CHECK(status IN ('trialing','active','past_due','canceled')),
      billing_period TEXT NOT NULL DEFAULT 'monthly' CHECK(billing_period IN ('monthly','yearly')),
      trial_starts_at DATETIME,
      trial_ends_at DATETIME,
      current_period_starts_at DATETIME NOT NULL,
      current_period_ends_at DATETIME NOT NULL,
      grace_period_ends_at DATETIME,
      auto_renew INTEGER NOT NULL DEFAULT 1,
      canceled_at DATETIME,
      cancel_reason TEXT NOT NULL DEFAULT '',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id)
    );

    CREATE TABLE IF NOT EXISTS clinic_subscription_invoices (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      invoice_number TEXT NOT NULL UNIQUE,
      plan_code TEXT NOT NULL REFERENCES platform_subscription_plans(code) ON DELETE RESTRICT,
      billing_period TEXT NOT NULL CHECK(billing_period IN ('monthly','yearly')),
      amount_rub INTEGER NOT NULL CHECK(amount_rub > 0),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','canceled','refunded')),
      payment_method TEXT NOT NULL DEFAULT 'card' CHECK(payment_method IN ('card','sbp','bank_transfer')),
      due_at DATETIME NOT NULL,
      paid_at DATETIME,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS clinic_subscription_payments (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES clinic_subscription_invoices(id) ON DELETE RESTRICT,
      amount_rub INTEGER NOT NULL CHECK(amount_rub > 0),
      currency TEXT NOT NULL DEFAULT 'RUB',
      payment_provider TEXT NOT NULL DEFAULT 'mock_provider',
      provider_payment_id TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending','succeeded','failed','refunded')),
      refund_amount_rub INTEGER NOT NULL DEFAULT 0 CHECK(refund_amount_rub >= 0),
      refund_reason TEXT NOT NULL DEFAULT '',
      error_code TEXT,
      error_message TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, idempotency_key)
    );

    CREATE TABLE IF NOT EXISTS clinic_subscription_usage (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      active_doctors_count INTEGER NOT NULL DEFAULT 0,
      branches_count INTEGER NOT NULL DEFAULT 0,
      storage_bytes_used INTEGER NOT NULL DEFAULT 0,
      ai_requests_this_month INTEGER NOT NULL DEFAULT 0,
      ai_quota_reset_month TEXT NOT NULL DEFAULT '',
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_clinic_subscriptions_status ON clinic_subscriptions(status, current_period_ends_at);
    CREATE INDEX IF NOT EXISTS idx_clinic_sub_invoices_clinic ON clinic_subscription_invoices(clinic_id, status);
    CREATE INDEX IF NOT EXISTS idx_clinic_sub_payments_invoice ON clinic_subscription_payments(invoice_id, status);

    CREATE TABLE IF NOT EXISTS clinic_trust_grants (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      granted_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      granted_by_name TEXT NOT NULL DEFAULT '',
      days_granted INTEGER NOT NULL,
      valid_until DATETIME NOT NULL,
      comment TEXT NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_clinic_trust_grants_clinic ON clinic_trust_grants(clinic_id, created_at);

    CREATE TABLE IF NOT EXISTS clinic_plan_history (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      from_plan_code TEXT,
      to_plan_code TEXT NOT NULL,
      changed_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      changed_by_name TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL,
      migration_policy TEXT NOT NULL DEFAULT 'keep_indefinitely',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_clinic_plan_history_clinic ON clinic_plan_history(clinic_id, created_at);
  `);

  // Аддитивные колонки планов тарифов (is_public, is_archived, features_json, trial_days)
  const planColumns = await db.all("PRAGMA table_info(platform_subscription_plans)");
  const planColumnNames = new Set(planColumns.map((col) => col.name));
  if (!planColumnNames.has("is_public")) {
    await db.exec("ALTER TABLE platform_subscription_plans ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1");
  }
  if (!planColumnNames.has("is_archived")) {
    await db.exec("ALTER TABLE platform_subscription_plans ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0");
  }
  if (!planColumnNames.has("features_json")) {
    await db.exec("ALTER TABLE platform_subscription_plans ADD COLUMN features_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!planColumnNames.has("trial_days")) {
    await db.exec("ALTER TABLE platform_subscription_plans ADD COLUMN trial_days INTEGER NOT NULL DEFAULT 60");
  }

  // Аддитивные колонки подписок клиник (trust_until, trust_comment)
  const subColumns = await db.all("PRAGMA table_info(clinic_subscriptions)");
  const subColumnNames = new Set(subColumns.map((col) => col.name));
  if (!subColumnNames.has("trust_until")) {
    await db.exec("ALTER TABLE clinic_subscriptions ADD COLUMN trust_until DATETIME");
  }
  if (!subColumnNames.has("trust_comment")) {
    await db.exec("ALTER TABLE clinic_subscriptions ADD COLUMN trust_comment TEXT NOT NULL DEFAULT ''");
  }

  // --- D6.8: аддитивные колонки платежей (провайдер-абстракция, ЮKassa) ---
  const paymentColumns = await db.all("PRAGMA table_info(clinic_subscription_payments)");
  const paymentColumnNames = new Set(paymentColumns.map((column) => column.name));
  if (!paymentColumnNames.has("payment_method")) {
    await db.exec("ALTER TABLE clinic_subscription_payments ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'card'");
  }
  if (!paymentColumnNames.has("payment_url")) {
    await db.exec("ALTER TABLE clinic_subscription_payments ADD COLUMN payment_url TEXT");
  }
  if (!paymentColumnNames.has("paid_by")) {
    await db.exec("ALTER TABLE clinic_subscription_payments ADD COLUMN paid_by TEXT NOT NULL DEFAULT 'physical'");
  }

  // --- D6.8: расширение CHECK payment_method счетов способом 'yookassa' ---
  // SQLite не позволяет менять CHECK на месте — пересоздаём таблицу (паттерн memberships).
  const invoiceSqlRow = await db.get("SELECT sql FROM sqlite_master WHERE type='table' AND name='clinic_subscription_invoices'");
  if (invoiceSqlRow && invoiceSqlRow.sql.includes("'card','sbp','bank_transfer'") && !invoiceSqlRow.sql.includes("'yookassa'")) {
    await db.run("PRAGMA foreign_keys = OFF;");
    const triggers = await db.all("SELECT name FROM sqlite_master WHERE type='trigger'");
    for (const t of triggers) {
      await db.run(`DROP TRIGGER IF EXISTS ${t.name}`);
    }
    await db.exec("BEGIN TRANSACTION;");
    try {
      await db.exec(`
        CREATE TABLE clinic_subscription_invoices_new (
          id TEXT PRIMARY KEY,
          clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
          invoice_number TEXT NOT NULL UNIQUE,
          plan_code TEXT NOT NULL REFERENCES platform_subscription_plans(code) ON DELETE RESTRICT,
          billing_period TEXT NOT NULL CHECK(billing_period IN ('monthly','yearly')),
          amount_rub INTEGER NOT NULL CHECK(amount_rub > 0),
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','canceled','refunded')),
          payment_method TEXT NOT NULL DEFAULT 'card' CHECK(payment_method IN ('card','sbp','bank_transfer','yookassa')),
          due_at DATETIME NOT NULL,
          paid_at DATETIME,
          created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
          created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO clinic_subscription_invoices_new
          (id, clinic_id, invoice_number, plan_code, billing_period, amount_rub, status, payment_method, due_at, paid_at, created_by_account_id, created_at, updated_at)
          SELECT id, clinic_id, invoice_number, plan_code, billing_period, amount_rub, status, payment_method, due_at, paid_at, created_by_account_id, created_at, updated_at
          FROM clinic_subscription_invoices;
        DROP TABLE clinic_subscription_invoices;
        ALTER TABLE clinic_subscription_invoices_new RENAME TO clinic_subscription_invoices;
        CREATE INDEX IF NOT EXISTS idx_clinic_sub_invoices_clinic ON clinic_subscription_invoices(clinic_id, status);
        CREATE INDEX IF NOT EXISTS idx_clinic_sub_payments_invoice ON clinic_subscription_payments(invoice_id, status);
      `);
      await db.exec("COMMIT;");
    } catch (err) {
      await db.exec("ROLLBACK;");
      throw err;
    } finally {
      await db.run("PRAGMA foreign_keys = ON;");
    }
  }

  // Засеиваем дефолтные тарифы
  for (const plan of DEFAULT_PLANS) {
    const existing = await db.get("SELECT id FROM platform_subscription_plans WHERE code = ?", [plan.code]);
    if (!existing) {
      await db.run(
        `INSERT INTO platform_subscription_plans (id, code, name, description, price_monthly_rub, price_yearly_rub, limits_json, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          plan.id,
          plan.code,
          plan.name,
          plan.description,
          plan.price_monthly_rub,
          plan.price_yearly_rub,
          JSON.stringify(plan.limits),
          plan.sort_order,
        ]
      );
    }
  }

  // Для всех существующих клиник без подписки — выдаем 60-дневный триал плана "Клиника"
  const clinics = await db.all("SELECT id FROM clinics ORDER BY id");
  for (const clinic of clinics) {
    const existingSub = await db.get("SELECT id FROM clinic_subscriptions WHERE clinic_id = ?", [clinic.id]);
    if (!existingSub) {
      await initializeClinicTrial(db, clinic.id, "clinic", 60);
    }
  }

  // D6.8.5: Схема реестра чеков НПД (самозанятые)
  await initializeNpdReceiptsSchema(db);
}

export async function getPlans(db, { includeAll = false } = {}) {
  const query = includeAll
    ? "SELECT * FROM platform_subscription_plans ORDER BY sort_order ASC"
    : "SELECT * FROM platform_subscription_plans WHERE is_active = 1 AND is_public = 1 AND is_archived = 0 ORDER BY sort_order ASC";
  const rows = await db.all(query);
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    description: r.description,
    priceMonthlyRub: r.price_monthly_rub,
    priceYearlyRub: r.price_yearly_rub,
    price_monthly_rub: r.price_monthly_rub,
    price_yearly_rub: r.price_yearly_rub,
    monthlyEquivalentYearly: Math.round(r.price_yearly_rub / 12),
    yearlySavingsRub: r.price_monthly_rub * 12 - r.price_yearly_rub,
    limits: parseJson(r.limits_json),
    isPublic: Boolean(r.is_public ?? 1),
    is_public: r.is_public ?? 1,
    isArchived: Boolean(r.is_archived ?? 0),
    is_archived: r.is_archived ?? 0,
    isActive: Boolean(r.is_active ?? 1),
    is_active: r.is_active ?? 1,
    sortOrder: r.sort_order ?? 0,
    features: parseJson(r.features_json),
    trialDays: Number(r.trial_days ?? 60),
    trial_days: Number(r.trial_days ?? 60),
  }));
}

export async function initializeClinicTrial(db, clinicId, planCode = "clinic", trialDaysOverride = null) {
  const plan = await db.get("SELECT code, trial_days FROM platform_subscription_plans WHERE code = ?", [planCode]);
  if (!plan) throw problem(400, "invalid_plan", `Тариф «${planCode}» не найден`);

  const trialDays = trialDaysOverride !== null && trialDaysOverride !== undefined
    ? Number(trialDaysOverride)
    : Number(plan.trial_days ?? 60);

  const now = new Date();
  const trialEnd = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000);

  const subId = `sub_${crypto.randomUUID()}`;
  await db.run(
    `INSERT INTO clinic_subscriptions (
      id, clinic_id, plan_code, status, billing_period,
      trial_starts_at, trial_ends_at, current_period_starts_at, current_period_ends_at,
      auto_renew
    ) VALUES (?, ?, ?, 'trialing', 'monthly', ?, ?, ?, ?, 1)
    ON CONFLICT(clinic_id) DO UPDATE SET
      plan_code = excluded.plan_code,
      status = 'trialing',
      trial_starts_at = excluded.trial_starts_at,
      trial_ends_at = excluded.trial_ends_at,
      current_period_starts_at = excluded.current_period_starts_at,
      current_period_ends_at = excluded.current_period_ends_at,
      updated_at = CURRENT_TIMESTAMP`,
    [
      subId,
      clinicId,
      planCode,
      now.toISOString(),
      trialEnd.toISOString(),
      now.toISOString(),
      trialEnd.toISOString(),
    ]
  );

  await syncClinicUsage(db, clinicId);
}

export async function syncClinicUsage(db, clinicId) {
  // 1. Активные практикующие врачи
  const doctorRow = await db.get(
    `SELECT COUNT(DISTINCT m.id) AS count
     FROM memberships m
     LEFT JOIN membership_role_assignments mra ON mra.membership_id = m.id
     LEFT JOIN clinic_roles cr ON cr.id = mra.role_id AND cr.status = 'active'
     WHERE m.clinic_id = ? AND m.is_banned = 0 AND COALESCE(cr.code, m.role) IN ('doctor', 'chief_doctor')`,
    [clinicId]
  );
  const activeDoctorsCount = doctorRow?.count || 0;

  // 2. Филиалы клиники
  const clinic = await db.get("SELECT subdomain FROM clinics WHERE id = ?", [clinicId]);
  let branchesCount = 1;
  if (clinic?.subdomain) {
    const branchRow = await db.get(
      "SELECT COUNT(*) AS count FROM clinic_branches WHERE subdomain = ? AND (status IS NULL OR status = 'active')",
      [clinic.subdomain]
    );
    branchesCount = Math.max(1, branchRow?.count || 1);
  }

  // 3. Файловое хранилище
  let storageBytesUsed = 0;
  try {
    const attachmentsRow = await db.get(
      `SELECT COALESCE(SUM(LENGTH(data)), 0) AS count FROM medical_record_attachments WHERE clinic_id = ?`,
      [clinicId]
    );
    storageBytesUsed += (attachmentsRow?.count || 0);
  } catch {
    // игнорируем отсутствие поля
  }

  // 4. AI-запросы за текущий месяц
  const currentMonthKey = new Date().toISOString().slice(0, 7); // 'YYYY-MM'
  let aiRequestsThisMonth = 0;
  try {
    const aiUsageRow = await db.get(
      `SELECT COUNT(*) AS count FROM ai_runs WHERE clinic_id = ? AND strftime('%Y-%m', created_at) = ?`,
      [clinicId, currentMonthKey]
    );
    aiRequestsThisMonth = aiUsageRow?.count || 0;
  } catch {
    // ai_runs может быть пустой
  }

  await db.run(
    `INSERT INTO clinic_subscription_usage (
      clinic_id, active_doctors_count, branches_count, storage_bytes_used, ai_requests_this_month, ai_quota_reset_month, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(clinic_id) DO UPDATE SET
      active_doctors_count = excluded.active_doctors_count,
      branches_count = excluded.branches_count,
      storage_bytes_used = excluded.storage_bytes_used,
      ai_requests_this_month = excluded.ai_requests_this_month,
      ai_quota_reset_month = excluded.ai_quota_reset_month,
      updated_at = CURRENT_TIMESTAMP`,
    [clinicId, activeDoctorsCount, branchesCount, storageBytesUsed, aiRequestsThisMonth, currentMonthKey]
  );

  return {
    activeDoctorsCount,
    branchesCount,
    storageBytesUsed,
    storageMbUsed: Math.round(storageBytesUsed / (1024 * 1024)),
    aiRequestsThisMonth,
  };
}

export async function getClinicSubscription(db, clinicId) {
  const sub = await db.get(
    `SELECT s.*, p.name AS plan_name, p.description AS plan_description,
            p.price_monthly_rub, p.price_yearly_rub, p.limits_json,
            p.is_public, p.is_archived, p.features_json
     FROM clinic_subscriptions s
     JOIN platform_subscription_plans p ON p.code = s.plan_code
     WHERE s.clinic_id = ?`,
    [clinicId]
  );

  if (!sub) {
    await initializeClinicTrial(db, clinicId);
    return getClinicSubscription(db, clinicId);
  }

  const usage = await syncClinicUsage(db, clinicId);
  const limits = parseJson(sub.limits_json);

  const now = new Date();
  const periodEnd = new Date(sub.current_period_ends_at);
  const daysRemaining = Math.max(0, Math.ceil((periodEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)));

  let effectiveStatus = sub.status;
  let isPastDue = false;
  let isGracePeriodActive = false;

  let gracePeriodEndsAtStr = sub.grace_period_ends_at;

  if (now > periodEnd) {
    if (sub.status === "active" || sub.status === "trialing") {
      const graceEnd = sub.grace_period_ends_at
        ? new Date(sub.grace_period_ends_at)
        : new Date(periodEnd.getTime() + 7 * 24 * 60 * 60 * 1000);

      gracePeriodEndsAtStr = graceEnd.toISOString();

      if (!sub.grace_period_ends_at) {
        await db.run(
          "UPDATE clinic_subscriptions SET status = 'past_due', grace_period_ends_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          [gracePeriodEndsAtStr, sub.id]
        );
      }

      if (now <= graceEnd) {
        effectiveStatus = "past_due";
        isGracePeriodActive = true;
      } else {
        effectiveStatus = "past_due";
        isPastDue = true;
      }
    } else if (sub.status === "past_due") {
      isPastDue = true;
    }
  }

  const isTrustActive = Boolean(sub.trust_until && new Date(sub.trust_until) > now);
  const trustDaysRemaining = isTrustActive
    ? Math.max(0, Math.ceil((new Date(sub.trust_until).getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
    : 0;

  return {
    id: sub.id,
    clinicId: sub.clinic_id,
    planCode: sub.plan_code,
    planName: sub.plan_name,
    planDescription: sub.plan_description,
    status: effectiveStatus,
    billingPeriod: sub.billing_period,
    trialStartsAt: sub.trial_starts_at,
    trialEndsAt: sub.trial_ends_at,
    currentPeriodStartsAt: sub.current_period_starts_at,
    currentPeriodEndsAt: sub.current_period_ends_at,
    gracePeriodEndsAt: gracePeriodEndsAtStr,
    trustUntil: sub.trust_until || null,
    trustComment: sub.trust_comment || "",
    isTrustActive,
    trustDaysRemaining,
    daysRemaining,
    isGracePeriodActive,
    isPastDue,
    priceMonthlyRub: sub.price_monthly_rub,
    priceYearlyRub: sub.price_yearly_rub,
    isPublic: Boolean(sub.is_public ?? 1),
    isArchived: Boolean(sub.is_archived ?? 0),
    limits,
    features: parseJson(sub.features_json),
    usage,
    canAddDoctor: limits.max_active_doctors === -1 || usage.activeDoctorsCount < limits.max_active_doctors,
    canAddBranch: limits.max_branches === -1 || usage.branchesCount < limits.max_branches,
  };
}

export async function checkClinicLimit(db, clinicId, resourceType, additional = 1) {
  const sub = await getClinicSubscription(db, clinicId);
  const limits = sub.limits;
  const usage = sub.usage;

  if (resourceType === "doctor_seats") {
    const max = limits.max_active_doctors;
    if (max !== -1 && usage.activeDoctorsCount + additional > max) {
      return {
        allowed: false,
        resourceType,
        current: usage.activeDoctorsCount,
        max,
        planName: sub.planName,
        message: `Лимит активных врачей для тарифа «${sub.planName}» (${max}) исчерпан. Перейдите на следующий тариф для добавления новых врачей.`,
      };
    }
  }

  if (resourceType === "branches") {
    const max = limits.max_branches;
    if (max !== -1 && usage.branchesCount + additional > max) {
      return {
        allowed: false,
        resourceType,
        current: usage.branchesCount,
        max,
        planName: sub.planName,
        message: `Лимит филиалов для тарифа «${sub.planName}» (${max}) исчерпан. Перейдите на следующий тариф для подключения новых филиалов.`,
      };
    }
  }

  if (resourceType === "ai_requests") {
    const max = limits.max_ai_requests_per_month;
    if (max !== -1 && usage.aiRequestsThisMonth + additional > max) {
      return {
        allowed: false,
        resourceType,
        current: usage.aiRequestsThisMonth,
        max,
        planName: sub.planName,
        message: `Месячный лимит запросов к AI Copilot (${max}) исчерпан. Квота обновится в начале следующего месяца или при повышении тарифа.`,
      };
    }
  }

  return { allowed: true, sub };
}

export async function createSubscriptionInvoice(db, {
  clinicId,
  planCode,
  billingPeriod = "monthly",
  paymentMethod = "card",
  accountId = null,
  returnUrl = null,
  actor = null,
}) {
  const normalizedMethod = normalizePaymentMethod(paymentMethod);
  if (!normalizedMethod) {
    throw problem(400, "invalid_payment_method", "Недопустимый способ оплаты");
  }

  const plan = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ? AND is_active = 1", [planCode]);
  if (!plan) throw problem(400, "invalid_plan", `Тариф «${planCode}» не найден`);

  if (!["monthly", "yearly"].includes(billingPeriod)) {
    throw problem(400, "invalid_period", "Период оплаты должен быть 'monthly' или 'yearly'");
  }

  const amountRub = billingPeriod === "yearly" ? plan.price_yearly_rub : plan.price_monthly_rub;
  const now = new Date();

  // D6.8.6: Контроль годового лимита дохода самозанятого (2 400 000 руб.)
  const npdCheck = await checkNpdLimitExceeded(db, amountRub, now.getFullYear());
  if (npdCheck.exceeded) {
    throw problem(409, "npd_limit_exceeded", npdCheck.message);
  }
  const dateStr = now.toISOString().slice(0, 10).replace(/-/g, "");
  const randomSuffix = Math.floor(1000 + Math.random() * 9000);
  const invoiceNumber = `HEEW-SUB-${dateStr}-${randomSuffix}`;
  const dueAt = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000);

  const invoiceId = `inv_${crypto.randomUUID()}`;

  await db.run(
    `INSERT INTO clinic_subscription_invoices (
      id, clinic_id, invoice_number, plan_code, billing_period,
      amount_rub, status, payment_method, due_at, created_by_account_id
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    [
      invoiceId,
      clinicId,
      invoiceNumber,
      planCode,
      billingPeriod,
      amountRub,
      normalizedMethod,
      dueAt.toISOString(),
      accountId,
    ]
  );

  const invoice = {
    id: invoiceId,
    invoiceNumber,
    invoice_number: invoiceNumber,
    clinicId,
    clinic_id: clinicId,
    planCode,
    plan_code: planCode,
    planName: plan.name,
    plan_name: plan.name,
    billingPeriod,
    billing_period: billingPeriod,
    amountRub,
    amount_rub: amountRub,
    status: "pending",
    paymentMethod: normalizedMethod,
    payment_method: normalizedMethod,
    dueAt: dueAt.toISOString(),
    due_at: dueAt.toISOString(),
  };

  // Онлайн-оплата (ЮKassa или песочница): сразу создаём платёж и возвращаем ссылку на оплату.
  let payment = null;
  if (normalizedMethod === "yookassa") {
    const settingsRows = await db.all("SELECT key, value FROM settings WHERE key LIKE 'yookassa_%'");
    const settingsMap = {};
    for (const r of settingsRows) settingsMap[r.key] = r.value;

    const provider = createPaymentProvider(db, { settings: settingsMap });
    const idempotencyKey = `sub_${invoiceId}`;

    let receipt = undefined;
    if (settingsMap.yookassa_receipts_enabled === "true") {
      let customer = undefined;
      if (accountId) {
        const account = await db.get("SELECT email, phone FROM accounts WHERE id = ?", [accountId]);
        if (account && (account.email || account.phone)) {
          customer = {};
          if (account.email) customer.email = account.email;
          if (account.phone) customer.phone = account.phone;
        }
      }
      receipt = {
        customer,
        tax_system_code: Number(settingsMap.yookassa_tax_system_code || 1),
        items: [
          {
            description: `Подписка Heew CRM: «${plan.name}» (${billingPeriod === "yearly" ? "1 год" : "1 месяц"})`.slice(0, 128),
            quantity: 1,
            amount: { value: amountRub, currency: "RUB" },
            vat_code: Number(settingsMap.yookassa_vat_code || 1),
            payment_mode: "full_payment",
            payment_subject: settingsMap.yookassa_payment_subject || "service",
          },
        ],
      };
    }

    const created = await provider.createPayment({
      amountRub,
      description: `Подписка Heew: тариф «${plan.name}» (${billingPeriod === "yearly" ? "год" : "месяц"})`,
      returnUrl: returnUrl || undefined,
      metadata: { clinic_id: String(clinicId), invoice_id: invoiceId },
      idempotencyKey,
      receipt,
    });
    const paymentId = `pay_${crypto.randomUUID()}`;
    const isSucceeded = created.status === "succeeded";
    await db.run(
      `INSERT INTO clinic_subscription_payments (
        id, clinic_id, invoice_id, amount_rub, currency,
        payment_provider, provider_payment_id, idempotency_key, status,
        payment_method, payment_url, paid_by
      ) VALUES (?, ?, ?, ?, 'RUB', ?, ?, ?, ?, ?, ?, 'physical')`,
      [
        paymentId,
        clinicId,
        invoiceId,
        amountRub,
        provider.provider,
        created.providerPaymentId,
        idempotencyKey,
        isSucceeded ? "succeeded" : "pending",
        normalizedMethod,
        created.paymentUrl || null,
      ]
    );
    // Песочница (mock): платёж успешен сразу — активируем подписку без ожидания webhook.
    if (isSucceeded) {
      await activateSubscriptionForInvoice(db, clinicId, invoiceId, paymentId, {
        actor,
        paymentProvider: provider.provider,
      });
      invoice.status = "paid";
      invoice.paid_at = new Date().toISOString();
    }
    payment = {
      id: paymentId,
      paymentUrl: created.paymentUrl,
      provider: provider.provider,
      status: isSucceeded ? "succeeded" : "pending",
    };
  }

  return {
    ...invoice,
    payment,
  };
}

export async function processSubscriptionPayment(db, {
  clinicId,
  invoiceId,
  amountRub,
  paymentProvider = "mock_provider",
  providerPaymentId = null,
  idempotencyKey,
  status = "succeeded",
  errorCode = null,
  errorMessage = null,
  actor = null,
  paymentMethod = null,
  paidBy = "physical",
}) {
  if (!idempotencyKey) {
    throw problem(400, "idempotency_required", "Заголовок Idempotency-Key обязателен для проведения платежа");
  }

  // D6.8: если платёж уже создан провайдером при выставлении счёта (ЮKassa), обновляем его,
  // а не создаём второй. Ключ — provider_payment_id (уникален у провайдера).
  if (providerPaymentId) {
    const byProvider = await db.get(
      "SELECT * FROM clinic_subscription_payments WHERE clinic_id = ? AND provider_payment_id = ?",
      [clinicId, providerPaymentId]
    );
    if (byProvider) {
      if (byProvider.status === "succeeded" && status === "succeeded") {
        return { payment: byProvider, isDuplicate: true };
      }
      return await withTransaction(db, async () => {
        await db.run(
          `UPDATE clinic_subscription_payments
           SET status = ?, error_code = ?, error_message = ?, updated_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [status, errorCode, errorMessage, byProvider.id]
        );
        if (status === "succeeded") {
          await activateSubscriptionForInvoice(db, clinicId, byProvider.invoice_id, byProvider.id);
        }
        const savedPayment = await db.get("SELECT * FROM clinic_subscription_payments WHERE id = ?", [byProvider.id]);
        return { payment: savedPayment, isDuplicate: false };
      });
    }
  }

  const existingPayment = await db.get(
    "SELECT * FROM clinic_subscription_payments WHERE clinic_id = ? AND idempotency_key = ?",
    [clinicId, idempotencyKey]
  );
  if (existingPayment) {
    return {
      payment: existingPayment,
      isDuplicate: true,
    };
  }

  const invoice = await db.get(
    "SELECT * FROM clinic_subscription_invoices WHERE id = ? AND clinic_id = ?",
    [invoiceId, clinicId]
  );
  if (!invoice) throw problem(404, "invoice_not_found", "Счет на оплату подписки не найден");

  if (invoice.status === "paid") {
    throw problem(409, "invoice_already_paid", "Данный счет уже оплачен");
  }

  const paymentId = `pay_${crypto.randomUUID()}`;
  const effectiveProviderPaymentId = providerPaymentId || `mock_txn_${Date.now()}`;
  const normalizedMethod = normalizePaymentMethod(paymentMethod) || (invoice.payment_method === "yookassa" ? "yookassa" : invoice.payment_method || "card");

  return await withTransaction(db, async () => {
    await db.run(
      `INSERT INTO clinic_subscription_payments (
        id, clinic_id, invoice_id, amount_rub, currency,
        payment_provider, provider_payment_id, idempotency_key,
        status, error_code, error_message, payment_method, paid_by
      ) VALUES (?, ?, ?, ?, 'RUB', ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        paymentId,
        clinicId,
        invoiceId,
        amountRub || invoice.amount_rub,
        paymentProvider,
        effectiveProviderPaymentId,
        idempotencyKey,
        status,
        errorCode,
        errorMessage,
        normalizedMethod,
        paidBy,
      ]
    );

    if (status === "succeeded") {
      await activateSubscriptionForInvoice(db, clinicId, invoiceId, paymentId, { actor, invoice, paymentProvider, effectiveProviderPaymentId });
    }

    const savedPayment = await db.get("SELECT * FROM clinic_subscription_payments WHERE id = ?", [paymentId]);
    return {
      payment: savedPayment,
      isDuplicate: false,
    };
  });
}

/** Активация подписки и пометка счёта оплаченным после успешного платежа. */
async function activateSubscriptionForInvoice(db, clinicId, invoiceId, paymentId, context = {}) {
  const invoice = context.invoice || (await db.get("SELECT * FROM clinic_subscription_invoices WHERE id = ? AND clinic_id = ?", [invoiceId, clinicId]));
  if (!invoice) throw problem(404, "invoice_not_found", "Счет на оплату подписки не найден");

  const now = new Date();
  const currentSub = await db.get("SELECT * FROM clinic_subscriptions WHERE clinic_id = ?", [clinicId]);
  let baseDate = now;
  if (currentSub?.current_period_ends_at) {
    const currentEnd = new Date(currentSub.current_period_ends_at);
    if (currentEnd > now) {
      baseDate = currentEnd;
    }
  }

  const daysToAdd = invoice.billing_period === "yearly" ? 365 : 30;
  const newPeriodEnd = new Date(baseDate.getTime() + daysToAdd * 24 * 60 * 60 * 1000);

  await db.run(
    "UPDATE clinic_subscription_invoices SET status = 'paid', paid_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    [invoiceId]
  );

  await db.run(
    `UPDATE clinic_subscriptions
     SET plan_code = ?,
         status = 'active',
         billing_period = ?,
         current_period_starts_at = ?,
         current_period_ends_at = ?,
         grace_period_ends_at = NULL,
         updated_at = CURRENT_TIMESTAMP
     WHERE clinic_id = ?`,
    [
      invoice.plan_code,
      invoice.billing_period,
      now.toISOString(),
      newPeriodEnd.toISOString(),
      clinicId,
    ]
  );

  const actor = context.actor;
  if (actor) {
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'subscription_payment', 'clinic_subscription_invoice', ?, ?)`,
      [
        clinicId,
        actor.accountId || null,
        actor.membershipId || null,
        invoiceId,
        JSON.stringify({
          invoiceNumber: invoice.invoice_number,
          planCode: invoice.plan_code,
          amountRub: invoice.amount_rub,
          paymentId,
          paymentProvider: context.paymentProvider || null,
          newPeriodEnd: newPeriodEnd.toISOString(),
        }),
      ]
    );
  }

  // D6.8.5: Автоматическая фиксация чека НПД при успешной оплате подписки
  try {
    const payment = await db.get("SELECT * FROM clinic_subscription_payments WHERE id = ?", [paymentId]);
    const clinic = await db.get(
      `SELECT c.*, p.legal_name, p.inn
       FROM clinics c
       LEFT JOIN clinic_print_settings p ON p.clinic_id = c.id
       WHERE c.id = ?`,
      [clinicId]
    );
    if (payment) {
      await createNpdReceiptForPayment(db, { payment, invoice, clinic });
      // Начисление вознаграждения партнёру, если клиника зарегистрирована по реферальной программе
      await processPartnerRewardForPayment(db, { payment, invoice });
    }
  } catch (err) {
    console.error("[NPD] Ошибка формирования записи чека НПД или партнёрского вознаграждения:", err?.message || err);
  }
}

export async function refundSubscriptionPayment(db, {
  paymentId,
  amountRub = null,
  reason = "Отказ по инициативе клиента",
  actor = null,
}) {
  const payment = await db.get("SELECT * FROM clinic_subscription_payments WHERE id = ?", [paymentId]);
  if (!payment) throw problem(404, "payment_not_found", "Платеж не найден");

  if (payment.status !== "succeeded") {
    throw problem(400, "invalid_payment_status", "Возврат возможен только для успешно завершенных платежей");
  }

  const refundAmount = amountRub !== null ? Number(amountRub) : payment.amount_rub;
  if (refundAmount <= 0 || refundAmount > payment.amount_rub) {
    throw problem(400, "invalid_refund_amount", `Сумма возврата должна быть в пределах от 1 до ${payment.amount_rub} руб.`);
  }

  // D6.8: для онлайн-оплаты через ЮKassa сначала выполняем возврат у провайдера.
  // Если ЮKassa не настроена (песочница/тесты) — пропускаем внешний вызов (mock).
  let providerRefundId = null;
  if (payment.payment_provider === "yookassa") {
    const shopId = process.env.HEEW_YOOKASSA_SHOP_ID || "";
    const secretKey = process.env.HEEW_YOOKASSA_SECRET_KEY || "";
    if (shopId && secretKey) {
      const provider = createPaymentProvider(db);
      const refund = await provider.createRefund({
        providerPaymentId: payment.provider_payment_id,
        amountRub: refundAmount,
        reason,
        idempotencyKey: `refund_${paymentId}_${Date.now()}`,
      });
      providerRefundId = refund.providerRefundId || null;
    }
  }

  return await withTransaction(db, async () => {
    await db.run(
      `UPDATE clinic_subscription_payments
       SET status = 'refunded',
           refund_amount_rub = ?,
           refund_reason = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [refundAmount, reason, paymentId]
    );

    await db.run(
      `UPDATE clinic_subscription_invoices
       SET status = 'refunded',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [payment.invoice_id]
    );

    // D6.8.5: Аннулирование чека НПД при возврате платежа
    try {
      const npdReceipt = await db.get("SELECT id FROM npd_receipts WHERE payment_id = ?", [paymentId]);
      if (npdReceipt) {
        await cancelNpdReceipt(db, npdReceipt.id, { cancellationReason: reason });
      }
    } catch (err) {
      console.error("[NPD] Ошибка аннулирования чека при возврате:", err?.message || err);
    }

    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'subscription_refund', 'clinic_subscription_payment', ?, ?)`,
      [
        payment.clinic_id,
        actor?.accountId || null,
        actor?.membershipId || null,
        paymentId,
        JSON.stringify({
          refundAmountRub: refundAmount,
          originalAmountRub: payment.amount_rub,
          reason,
          invoiceId: payment.invoice_id,
          providerRefundId,
        }),
      ]
    );

    return {
      success: true,
      paymentId,
      refundAmountRub: refundAmount,
      status: "refunded",
    };
  });
}

export async function getClinicInvoices(db, clinicId, limit = 20) {
  return await db.all(
    `SELECT i.*, p.name AS plan_name,
            pay.id AS payment_id, pay.provider_payment_id, pay.status AS payment_status, pay.payment_provider,
            npd.npd_receipt_number, npd.npd_receipt_url, npd.status AS npd_status
     FROM clinic_subscription_invoices i
     LEFT JOIN platform_subscription_plans p ON p.code = i.plan_code
     LEFT JOIN clinic_subscription_payments pay ON pay.invoice_id = i.id
     LEFT JOIN npd_receipts npd ON npd.invoice_id = i.id
     WHERE i.clinic_id = ?
     ORDER BY i.created_at DESC
     LIMIT ?`,
    [clinicId, limit]
  );
}

/**
 * Получение PDF-счёта на оплату подписки (D6.8.3).
 * С проверкой принадлежности клинике (tenant isolation, если clinicId задан).
 */
export async function getSubscriptionInvoicePdf(db, { invoiceId, clinicId = null }) {
  const query = clinicId
    ? "SELECT * FROM clinic_subscription_invoices WHERE id = ? AND clinic_id = ?"
    : "SELECT * FROM clinic_subscription_invoices WHERE id = ?";
  const params = clinicId ? [invoiceId, clinicId] : [invoiceId];

  const invoice = await db.get(query, params);
  if (!invoice) {
    throw problem(404, "invoice_not_found", "Счёт на оплату не найден");
  }

  const clinic = await db.get(
    `SELECT c.*, p.legal_name, p.inn, p.kpp, p.ogrn, p.legal_address
     FROM clinics c
     LEFT JOIN clinic_print_settings p ON p.clinic_id = c.id
     WHERE c.id = ?`,
    [invoice.clinic_id]
  );
  if (!clinic) {
    throw problem(404, "clinic_not_found", "Клиника не найдена");
  }

  const plan = await db.get(
    "SELECT * FROM platform_subscription_plans WHERE code = ?",
    [invoice.plan_code]
  );

  const settingsRows = await db.all(
    "SELECT key, value FROM settings WHERE key LIKE 'platform_tax_%' OR key LIKE 'taxpayer_%'"
  );
  const platformSettings = {};
  for (const row of settingsRows) {
    platformSettings[row.key] = row.value;
  }

  return await generateSubscriptionInvoicePdf({
    invoice,
    clinic,
    plan: plan || { name: invoice.plan_code },
    platformSettings,
  });
}

/**
 * Получение PDF-акта об оказании услуг по оплаченному счёту подписки (D6.8.4).
 * Доступно только для счетов в статусе 'paid'.
 */
export async function getSubscriptionActPdf(db, { invoiceId, clinicId = null }) {
  const query = clinicId
    ? "SELECT * FROM clinic_subscription_invoices WHERE id = ? AND clinic_id = ?"
    : "SELECT * FROM clinic_subscription_invoices WHERE id = ?";
  const params = clinicId ? [invoiceId, clinicId] : [invoiceId];

  const invoice = await db.get(query, params);
  if (!invoice) {
    throw problem(404, "invoice_not_found", "Счёт на оплату не найден");
  }

  if (invoice.status !== "paid") {
    throw problem(400, "invoice_not_paid", "Акт об оказании услуг формируется только для оплаченных счетов");
  }

  const clinic = await db.get(
    `SELECT c.*, p.legal_name, p.inn, p.kpp, p.ogrn, p.legal_address
     FROM clinics c
     LEFT JOIN clinic_print_settings p ON p.clinic_id = c.id
     WHERE c.id = ?`,
    [invoice.clinic_id]
  );
  if (!clinic) {
    throw problem(404, "clinic_not_found", "Клиника не найдена");
  }

  const plan = await db.get(
    "SELECT * FROM platform_subscription_plans WHERE code = ?",
    [invoice.plan_code]
  );

  const payment = await db.get(
    "SELECT * FROM clinic_subscription_payments WHERE invoice_id = ? AND status = 'succeeded' ORDER BY created_at DESC LIMIT 1",
    [invoice.id]
  );

  const settingsRows = await db.all(
    "SELECT key, value FROM settings WHERE key LIKE 'platform_tax_%' OR key LIKE 'taxpayer_%'"
  );
  const platformSettings = {};
  for (const row of settingsRows) {
    platformSettings[row.key] = row.value;
  }

  return await generateSubscriptionActPdf({
    invoice,
    clinic,
    plan: plan || { name: invoice.plan_code },
    payment: payment || {},
    platformSettings,
  });
}


/**
 * Ручное подтверждение безналичной оплаты по счёту (bank_transfer) (D6.8.3).
 * Проводит платёж, переводит счёт в 'paid' и активирует подписку.
 * Защищено от повторной оплаты (409 Conflict) и неперехваченных 500.
 */
export async function confirmBankTransferPayment(db, {
  invoiceId,
  clinicId = null,
  actor = null,
  note = "Оплата по счёту (безналичный расчёт)",
}) {
  const query = clinicId
    ? "SELECT * FROM clinic_subscription_invoices WHERE id = ? AND clinic_id = ?"
    : "SELECT * FROM clinic_subscription_invoices WHERE id = ?";
  const params = clinicId ? [invoiceId, clinicId] : [invoiceId];

  const invoice = await db.get(query, params);
  if (!invoice) {
    throw problem(404, "invoice_not_found", "Счёт на оплату подписки не найден");
  }

  if (invoice.status === "paid") {
    throw problem(409, "invoice_already_paid", "Данный счёт уже оплачен");
  }

  if (invoice.payment_method !== "bank_transfer") {
    throw problem(400, "invalid_payment_method_for_bank_transfer", "Подтверждение безналичной оплаты применимо только к счетам со способом 'bank_transfer'");
  }

  const effectiveClinicId = invoice.clinic_id;
  const idempotencyKey = `bt_confirm_${invoice.id}`;

  const result = await processSubscriptionPayment(db, {
    clinicId: effectiveClinicId,
    invoiceId: invoice.id,
    paymentProvider: "bank_transfer",
    providerPaymentId: `bt_${invoice.invoice_number}_${Date.now()}`,
    idempotencyKey,
    status: "succeeded",
    paymentMethod: "bank_transfer",
    paidBy: "legal",
    actor,
  });

  await db.run(
    `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
     VALUES (?, ?, ?, 'subscription_bank_transfer_confirmed', 'clinic_subscription_invoice', ?, ?)`,
    [
      effectiveClinicId,
      actor?.accountId || null,
      actor?.membershipId || null,
      invoice.id,
      JSON.stringify({
        invoiceNumber: invoice.invoice_number,
        amountRub: invoice.amount_rub,
        note,
      }),
    ]
  );

  return {
    success: true,
    invoice: await db.get("SELECT * FROM clinic_subscription_invoices WHERE id = ?", [invoice.id]),
    payment: result.payment,
  };
}

/**
 * Инициация онлайн-оплаты или получение деталей оплаты для существующего счёта.
 */
export async function initiateCheckoutForInvoice(db, { invoiceId, clinicId, returnUrl, accountId, actor }) {
  const invoice = await db.get(
    "SELECT * FROM clinic_subscription_invoices WHERE id = ? AND clinic_id = ?",
    [invoiceId, clinicId]
  );
  if (!invoice) {
    throw problem(404, "invoice_not_found", "Счет на оплату не найден");
  }
  if (invoice.status === "paid") {
    throw problem(409, "invoice_already_paid", "Данный счет уже оплачен");
  }

  const plan = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [invoice.plan_code]);
  const planName = plan?.name || invoice.plan_code;

  // Проверяем существующий платёж со ссылкой
  const existingPayment = await db.get(
    "SELECT * FROM clinic_subscription_payments WHERE invoice_id = ? AND clinic_id = ? ORDER BY created_at DESC LIMIT 1",
    [invoiceId, clinicId]
  );

  if (existingPayment && existingPayment.payment_url && existingPayment.status === "pending") {
    return {
      invoice,
      payment: {
        id: existingPayment.id,
        paymentUrl: existingPayment.payment_url,
        provider: existingPayment.payment_provider,
        status: existingPayment.status,
      },
    };
  }

  // Создаём платёж через провайдер (ЮKassa / Mock)
  const settingsRows = await db.all("SELECT key, value FROM settings WHERE key LIKE 'yookassa_%'");
  const settingsMap = {};
  for (const r of settingsRows) settingsMap[r.key] = r.value;

  const provider = createPaymentProvider(db, { settings: settingsMap });
  const idempotencyKey = `sub_pay_${invoiceId}_${Date.now()}`;

  let receipt = undefined;
  if (settingsMap.yookassa_receipts_enabled === "true") {
    let customer = undefined;
    if (accountId) {
      const account = await db.get("SELECT email, phone FROM accounts WHERE id = ?", [accountId]);
      if (account && (account.email || account.phone)) {
        customer = {};
        if (account.email) customer.email = account.email;
        if (account.phone) customer.phone = account.phone;
      }
    }
    receipt = {
      customer,
      tax_system_code: Number(settingsMap.yookassa_tax_system_code || 1),
      items: [
        {
          description: `Подписка Heew CRM: «${planName}» (${invoice.billing_period === "yearly" ? "1 год" : "1 месяц"})`.slice(0, 128),
          quantity: 1,
          amount: { value: invoice.amount_rub, currency: "RUB" },
          vat_code: Number(settingsMap.yookassa_vat_code || 1),
          payment_mode: "full_payment",
          payment_subject: settingsMap.yookassa_payment_subject || "service",
        },
      ],
    };
  }

  const created = await provider.createPayment({
    amountRub: invoice.amount_rub,
    description: `Оплата счёта № ${invoice.invoice_number}: тариф «${planName}»`,
    returnUrl: returnUrl || undefined,
    metadata: { clinic_id: String(clinicId), invoice_id: invoiceId },
    idempotencyKey,
    receipt,
  });

  const paymentId = `pay_${crypto.randomUUID()}`;
  const isSucceeded = created.status === "succeeded";

  await db.run(
    `INSERT INTO clinic_subscription_payments (
      id, clinic_id, invoice_id, amount_rub, currency,
      payment_provider, provider_payment_id, idempotency_key, status,
      payment_method, payment_url, paid_by
    ) VALUES (?, ?, ?, ?, 'RUB', ?, ?, ?, ?, ?, ?, 'physical')`,
    [
      paymentId,
      clinicId,
      invoiceId,
      invoice.amount_rub,
      provider.provider,
      created.providerPaymentId,
      idempotencyKey,
      isSucceeded ? "succeeded" : "pending",
      "yookassa",
      created.paymentUrl || null,
    ]
  );

  if (isSucceeded) {
    await activateSubscriptionForInvoice(db, clinicId, invoiceId, paymentId, {
      actor,
      paymentProvider: provider.provider,
    });
    invoice.status = "paid";
    invoice.paid_at = new Date().toISOString();
  }

  return {
    invoice,
    payment: {
      id: paymentId,
      paymentUrl: created.paymentUrl,
      provider: provider.provider,
      status: isSucceeded ? "succeeded" : "pending",
    },
  };
}

/**
 * Выдача обещанного платежа (траста) клинике.
 * Доступно Super Admin и Support L2/L3. Обязателен комментарий сотрудника.
 * Можно брать несколько раз подряд.
 */
export async function grantClinicTrust(db, { clinicId, days, comment, actor }) {
  const numericClinicId = Number(clinicId);
  const daysCount = Number(days);
  const cleanComment = String(comment || "").trim();

  if (!numericClinicId || isNaN(numericClinicId)) {
    throw problem(400, "invalid_clinic", "Некорректный идентификатор клиники");
  }
  if (!daysCount || isNaN(daysCount) || daysCount <= 0 || daysCount > 90) {
    throw problem(400, "invalid_days", "Количество дней должно быть от 1 до 90");
  }
  if (!cleanComment || cleanComment.length < 5) {
    throw problem(400, "comment_required", "Обязательно укажите причину выдачи обещанного платежа (от 5 символов)");
  }

  const sub = await db.get("SELECT * FROM clinic_subscriptions WHERE clinic_id = ?", [numericClinicId]);
  if (!sub) {
    throw problem(404, "subscription_not_found", "Подписка клиники не найдена");
  }

  const now = new Date();
  // Если у клиники уже был активный trust_until в будущем — продлеваем от него, иначе от текущего момента
  const baseDate = (sub.trust_until && new Date(sub.trust_until) > now)
    ? new Date(sub.trust_until)
    : now;

  const validUntil = new Date(baseDate.getTime() + daysCount * 24 * 60 * 60 * 1000);
  const validUntilIso = validUntil.toISOString();
  const grantId = `trust_${crypto.randomUUID()}`;

  const actorName = actor?.name || actor?.email || actor?.username || "Сотрудник техподдержки";
  const actorAccountId = actor?.accountId || null;

  return await withTransaction(db, async () => {
    // 1. Запись в журнал выдачи траста
    await db.run(
      `INSERT INTO clinic_trust_grants (
        id, clinic_id, granted_by_account_id, granted_by_name, days_granted, valid_until, comment, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [grantId, numericClinicId, actorAccountId, actorName, daysCount, validUntilIso, cleanComment]
    );

    // 2. Обновление подписки клиники
    await db.run(
      `UPDATE clinic_subscriptions
       SET trust_until = ?,
           trust_comment = ?,
           status = CASE WHEN status = 'past_due' THEN 'active' ELSE status END,
           updated_at = CURRENT_TIMESTAMP
       WHERE clinic_id = ?`,
      [validUntilIso, cleanComment, numericClinicId]
    );

    // 3. Запись в audit_log
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'grant_trust', 'clinic_subscription', ?, ?)`,
      [
        numericClinicId,
        actorAccountId,
        actor?.membershipId || null,
        sub.id,
        JSON.stringify({
          daysGranted: daysCount,
          validUntil: validUntilIso,
          comment: cleanComment,
          grantedByName: actorName,
        }),
      ]
    );

    return {
      success: true,
      grantId,
      daysGranted: daysCount,
      validUntil: validUntilIso,
      comment: cleanComment,
    };
  });
}

/**
 * История выдачи траста клинике.
 */
export async function getClinicTrustHistory(db, clinicId, limit = 50) {
  return await db.all(
    `SELECT * FROM clinic_trust_grants WHERE clinic_id = ? ORDER BY created_at DESC LIMIT ?`,
    [Number(clinicId), limit]
  );
}

/**
 * Перевод клиники на другой тариф (включая скрытые VIP и архивные) сотрудником платформы.
 * Обязателен комментарий и запись в историю.
 */
export async function changeClinicPlan(db, { clinicId, planCode, reason, migrationPolicy = "keep_indefinitely", actor }) {
  const numericClinicId = Number(clinicId);
  const targetPlanCode = String(planCode || "").trim();
  const cleanReason = String(reason || "").trim();

  if (!numericClinicId || isNaN(numericClinicId)) {
    throw problem(400, "invalid_clinic", "Некорректный идентификатор клиники");
  }
  if (!targetPlanCode) {
    throw problem(400, "plan_code_required", "Укажите код целевого тарифа");
  }
  if (!cleanReason || cleanReason.length < 5) {
    throw problem(400, "reason_required", "Обязательно укажите причину смены тарифа (от 5 символов)");
  }

  const plan = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [targetPlanCode]);
  if (!plan) {
    throw problem(404, "plan_not_found", `Тариф с кодом «${targetPlanCode}» не найден`);
  }

  const sub = await db.get("SELECT * FROM clinic_subscriptions WHERE clinic_id = ?", [numericClinicId]);
  if (!sub) {
    throw problem(404, "subscription_not_found", "Подписка клиники не найдена");
  }

  const fromPlanCode = sub.plan_code;
  const historyId = `cph_${crypto.randomUUID()}`;
  const actorName = actor?.name || actor?.email || actor?.username || "Сотрудник техподдержки";
  const actorAccountId = actor?.accountId || null;

  return await withTransaction(db, async () => {
    // 1. Запись в историю смены тарифов
    await db.run(
      `INSERT INTO clinic_plan_history (
        id, clinic_id, from_plan_code, to_plan_code, changed_by_account_id, changed_by_name, reason, migration_policy, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [historyId, numericClinicId, fromPlanCode, targetPlanCode, actorAccountId, actorName, cleanReason, migrationPolicy]
    );

    // 2. Обновление подписки
    await db.run(
      `UPDATE clinic_subscriptions
       SET plan_code = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE clinic_id = ?`,
      [targetPlanCode, numericClinicId]
    );

    // 3. Запись в audit_log
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'change_clinic_plan', 'clinic_subscription', ?, ?)`,
      [
        numericClinicId,
        actorAccountId,
        actor?.membershipId || null,
        sub.id,
        JSON.stringify({
          fromPlanCode,
          toPlanCode: targetPlanCode,
          reason: cleanReason,
          migrationPolicy,
          changedByName: actorName,
        }),
      ]
    );

    return {
      success: true,
      historyId,
      fromPlanCode,
      toPlanCode: targetPlanCode,
      planName: plan.name,
      reason: cleanReason,
      migrationPolicy,
    };
  });
}

/**
 * История смены тарифов клиники.
 */
export async function getClinicPlanHistory(db, clinicId, limit = 50) {
  return await db.all(
    `SELECT h.*, fp.name AS from_plan_name, tp.name AS to_plan_name
     FROM clinic_plan_history h
     LEFT JOIN platform_subscription_plans fp ON fp.code = h.from_plan_code
     LEFT JOIN platform_subscription_plans tp ON tp.code = h.to_plan_code
     WHERE h.clinic_id = ?
     ORDER BY h.created_at DESC
     LIMIT ?`,
    [Number(clinicId), limit]
  );
}

/**
 * Создание нового тарифа (Super Admin).
 */
export async function createPlanAdmin(db, data) {
  const code = String(data.code || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const name = String(data.name || "").trim();
  const description = String(data.description || "").trim();
  const priceMonthlyRub = Math.max(0, Number(data.priceMonthlyRub || data.price_monthly_rub || 0));
  const priceYearlyRub = Math.max(0, Number(data.priceYearlyRub || data.price_yearly_rub || 0));
  const isPublic = data.isPublic !== undefined ? (data.isPublic ? 1 : 0) : 1;
  const isArchived = data.isArchived !== undefined ? (data.isArchived ? 1 : 0) : 0;
  const sortOrder = Number(data.sortOrder || data.sort_order || 0);
  const trialDays = Math.max(0, Number(data.trialDays !== undefined ? data.trialDays : (data.trial_days !== undefined ? data.trial_days : 60)));
  const limits = typeof data.limits === "object" ? data.limits : parseJson(data.limits_json);
  const features = typeof data.features === "object" ? data.features : parseJson(data.features_json);

  if (!code) throw problem(400, "invalid_code", "Код тарифа обязателен и должен содержать латинские символы");
  if (!name) throw problem(400, "invalid_name", "Название тарифа обязательно");

  const existing = await db.get("SELECT id FROM platform_subscription_plans WHERE code = ?", [code]);
  if (existing) {
    throw problem(409, "plan_already_exists", `Тариф с кодом «${code}» уже существует`);
  }

  const id = `plan_${code}_${Date.now()}`;
  await db.run(
    `INSERT INTO platform_subscription_plans (
      id, code, name, description, price_monthly_rub, price_yearly_rub,
      limits_json, is_active, is_public, is_archived, sort_order, features_json, trial_days, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [
      id,
      code,
      name,
      description,
      priceMonthlyRub,
      priceYearlyRub,
      JSON.stringify(limits || {}),
      isPublic,
      isArchived,
      sortOrder,
      JSON.stringify(features || {}),
      trialDays,
    ]
  );

  const row = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
  return {
    ...row,
    priceMonthlyRub: row.price_monthly_rub,
    priceYearlyRub: row.price_yearly_rub,
    trialDays: Number(row.trial_days ?? 60),
    trial_days: Number(row.trial_days ?? 60),
    isPublic: Boolean(row.is_public ?? 1),
    isArchived: Boolean(row.is_archived ?? 0),
    isActive: Boolean(row.is_active ?? 1),
    sortOrder: row.sort_order ?? 0,
    limits: parseJson(row.limits_json),
    features: parseJson(row.features_json),
  };
}

/**
 * Редактирование тарифа (Super Admin).
 */
export async function updatePlanAdmin(db, code, data) {
  const existing = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
  if (!existing) {
    throw problem(404, "plan_not_found", `Тариф «${code}» не найден`);
  }

  const name = data.name !== undefined ? String(data.name).trim() : existing.name;
  const description = data.description !== undefined ? String(data.description).trim() : existing.description;
  const priceMonthlyRub = data.priceMonthlyRub !== undefined ? Number(data.priceMonthlyRub) : existing.price_monthly_rub;
  const priceYearlyRub = data.priceYearlyRub !== undefined ? Number(data.priceYearlyRub) : existing.price_yearly_rub;
  const isPublic = data.isPublic !== undefined ? (data.isPublic ? 1 : 0) : existing.is_public;
  const isArchived = data.isArchived !== undefined ? (data.isArchived ? 1 : 0) : existing.is_archived;
  const isActive = data.isActive !== undefined ? (data.isActive ? 1 : 0) : existing.is_active;
  const sortOrder = data.sortOrder !== undefined ? Number(data.sortOrder) : existing.sort_order;
  const trialDays = data.trialDays !== undefined
    ? Math.max(0, Number(data.trialDays))
    : (data.trial_days !== undefined ? Math.max(0, Number(data.trial_days)) : (existing.trial_days ?? 60));

  const limits = data.limits !== undefined
    ? (typeof data.limits === "object" ? JSON.stringify(data.limits) : data.limits)
    : existing.limits_json;

  const features = data.features !== undefined
    ? (typeof data.features === "object" ? JSON.stringify(data.features) : data.features)
    : existing.features_json;

  await db.run(
    `UPDATE platform_subscription_plans
     SET name = ?, description = ?, price_monthly_rub = ?, price_yearly_rub = ?,
         is_public = ?, is_archived = ?, is_active = ?, sort_order = ?,
         limits_json = ?, features_json = ?, trial_days = ?, updated_at = CURRENT_TIMESTAMP
     WHERE code = ?`,
    [name, description, priceMonthlyRub, priceYearlyRub, isPublic, isArchived, isActive, sortOrder, limits, features, trialDays, code]
  );

  const row = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
  return {
    ...row,
    priceMonthlyRub: row.price_monthly_rub,
    priceYearlyRub: row.price_yearly_rub,
    trialDays: Number(row.trial_days ?? 60),
    trial_days: Number(row.trial_days ?? 60),
    isPublic: Boolean(row.is_public ?? 1),
    isArchived: Boolean(row.is_archived ?? 0),
    isActive: Boolean(row.is_active ?? 1),
    sortOrder: row.sort_order ?? 0,
    limits: parseJson(row.limits_json),
    features: parseJson(row.features_json),
  };
}

/**
 * Архивация тарифа: новые клиенты не могут его выбрать, старые продолжают работать (Super Admin).
 */
export async function archivePlanAdmin(db, code) {
  const existing = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
  if (!existing) {
    throw problem(404, "plan_not_found", `Тариф «${code}» не найден`);
  }

  await db.run(
    `UPDATE platform_subscription_plans
     SET is_archived = 1, is_public = 0, updated_at = CURRENT_TIMESTAMP
     WHERE code = ?`,
    [code]
  );

  // Считаем сколько клиник сейчас на этом архивном тарифе
  const countRow = await db.get(
    "SELECT COUNT(*) AS count FROM clinic_subscriptions WHERE plan_code = ?",
    [code]
  );

  return {
    success: true,
    code,
    isArchived: true,
    activeSubscribersCount: countRow?.count || 0,
  };
}

/**
 * Получение клиник, находящихся на конкретном архивном тарифе.
 */
export async function getClinicsOnPlan(db, planCode) {
  return await db.all(
    `SELECT c.id, c.subdomain, c.name, s.status, s.current_period_ends_at, s.trust_until,
            (SELECT reason FROM clinic_plan_history WHERE clinic_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_reason,
            (SELECT migration_policy FROM clinic_plan_history WHERE clinic_id = c.id ORDER BY created_at DESC LIMIT 1) AS migration_policy
     FROM clinic_subscriptions s
     JOIN clinics c ON c.id = s.clinic_id
     WHERE s.plan_code = ?
     ORDER BY c.name ASC`,
    [planCode]
  );
}

