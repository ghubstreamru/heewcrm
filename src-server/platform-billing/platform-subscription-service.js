import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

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
  `);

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
}

export async function getPlans(db) {
  const rows = await db.all(
    "SELECT * FROM platform_subscription_plans WHERE is_active = 1 ORDER BY sort_order ASC"
  );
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
  }));
}

export async function initializeClinicTrial(db, clinicId, planCode = "clinic", trialDays = 60) {
  const plan = await db.get("SELECT code FROM platform_subscription_plans WHERE code = ?", [planCode]);
  if (!plan) throw problem(400, "invalid_plan", `Тариф «${planCode}» не найден`);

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
            p.price_monthly_rub, p.price_yearly_rub, p.limits_json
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
    daysRemaining,
    isGracePeriodActive,
    isPastDue,
    priceMonthlyRub: sub.price_monthly_rub,
    priceYearlyRub: sub.price_yearly_rub,
    limits,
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
}) {
  const plan = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ? AND is_active = 1", [planCode]);
  if (!plan) throw problem(400, "invalid_plan", `Тариф «${planCode}» не найден`);

  if (!["monthly", "yearly"].includes(billingPeriod)) {
    throw problem(400, "invalid_period", "Период оплаты должен быть 'monthly' или 'yearly'");
  }

  const amountRub = billingPeriod === "yearly" ? plan.price_yearly_rub : plan.price_monthly_rub;
  const now = new Date();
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
      paymentMethod,
      dueAt.toISOString(),
      accountId,
    ]
  );

  return {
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
    paymentMethod,
    payment_method: paymentMethod,
    dueAt: dueAt.toISOString(),
    due_at: dueAt.toISOString(),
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
}) {
  if (!idempotencyKey) {
    throw problem(400, "idempotency_required", "Заголовок Idempotency-Key обязателен для проведения платежа");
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

  return await withTransaction(db, async () => {
    await db.run(
      `INSERT INTO clinic_subscription_payments (
        id, clinic_id, invoice_id, amount_rub, currency,
        payment_provider, provider_payment_id, idempotency_key,
        status, error_code, error_message
      ) VALUES (?, ?, ?, ?, 'RUB', ?, ?, ?, ?, ?, ?)`,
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
      ]
    );

    if (status === "succeeded") {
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
              newPeriodEnd: newPeriodEnd.toISOString(),
            }),
          ]
        );
      }
    }

    const savedPayment = await db.get("SELECT * FROM clinic_subscription_payments WHERE id = ?", [paymentId]);
    return {
      payment: savedPayment,
      isDuplicate: false,
    };
  });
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
            pay.id AS payment_id, pay.provider_payment_id, pay.status AS payment_status, pay.payment_provider
     FROM clinic_subscription_invoices i
     LEFT JOIN platform_subscription_plans p ON p.code = i.plan_code
     LEFT JOIN clinic_subscription_payments pay ON pay.invoice_id = i.id
     WHERE i.clinic_id = ?
     ORDER BY i.created_at DESC
     LIMIT ?`,
    [clinicId, limit]
  );
}
