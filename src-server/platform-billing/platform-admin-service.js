import crypto from "node:crypto";
import { refundSubscriptionPayment } from "./platform-subscription-service.js";

function problem(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function parseJson(str, fallback = {}) {
  if (!str) return fallback;
  try {
    return JSON.parse(str);
  } catch {
    return fallback;
  }
}

/**
 * Расчёт остатка дней до даты окончания.
 */
function computeDaysRemaining(dateStr) {
  if (!dateStr) return 0;
  const target = new Date(dateStr).getTime();
  const now = Date.now();
  const diffMs = target - now;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

/**
 * D6.1.1: Платформенный реестр подписок всех клиник.
 */
export async function listSubscriptions(db, {
  limit = 50,
  offset = 0,
  status = "",
  planCode = "",
  billingPeriod = "",
  search = "",
  sort = "created_at_desc",
} = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const whereParts = [];
  const params = [];

  if (status && ["trialing", "active", "past_due", "canceled"].includes(status)) {
    whereParts.push("s.status = ?");
    params.push(status);
  }

  if (planCode) {
    whereParts.push("s.plan_code = ?");
    params.push(planCode);
  }

  if (billingPeriod && ["monthly", "yearly"].includes(billingPeriod)) {
    whereParts.push("s.billing_period = ?");
    params.push(billingPeriod);
  }

  whereParts.push("(c.is_sandbox = 0 OR c.is_sandbox IS NULL)");

  if (search) {
    whereParts.push("(c.name LIKE ? OR c.subdomain LIKE ? OR c.city LIKE ?)");
    const q = `%${search}%`;
    params.push(q, q, q);
  }

  const whereClause = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";

  let orderBy = "s.created_at DESC";
  if (sort === "period_ends_asc") {
    orderBy = "s.current_period_ends_at ASC";
  } else if (sort === "clinic_name_asc") {
    orderBy = "c.name ASC";
  } else if (sort === "status_asc") {
    orderBy = "s.status ASC";
  }

  const countRow = await db.get(
    `SELECT COUNT(*) AS total
     FROM clinic_subscriptions s
     LEFT JOIN clinics c ON c.id = s.clinic_id
     ${whereClause}`,
    params
  );

  const rows = await db.all(
    `SELECT s.*,
            c.name AS clinic_name,
            c.subdomain AS clinic_subdomain,
            c.city AS clinic_city,
            c.created_at AS clinic_created_at,
            p.name AS plan_name,
            p.price_monthly_rub,
            p.price_yearly_rub,
            p.limits_json,
            u.active_doctors_count,
            u.branches_count,
            u.storage_bytes_used,
            u.ai_requests_this_month,
            (
              SELECT a.email
              FROM memberships m
              JOIN accounts a ON a.id = m.account_id
              WHERE m.clinic_id = s.clinic_id AND m.role IN ('clinic_owner', 'owner')
              LIMIT 1
            ) AS owner_email,
            (
              SELECT a.username
              FROM memberships m
              JOIN accounts a ON a.id = m.account_id
              WHERE m.clinic_id = s.clinic_id AND m.role IN ('clinic_owner', 'owner')
              LIMIT 1
            ) AS owner_name
     FROM clinic_subscriptions s
     LEFT JOIN clinics c ON c.id = s.clinic_id
     LEFT JOIN platform_subscription_plans p ON p.code = s.plan_code
     LEFT JOIN clinic_subscription_usage u ON u.clinic_id = s.clinic_id
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`,
    [...params, safeLimit, safeOffset]
  );

  const now = new Date();

  const subscriptions = rows.map((r) => {
    const daysRemaining = computeDaysRemaining(r.current_period_ends_at);
    let effectiveStatus = r.status;
    const periodEnd = new Date(r.current_period_ends_at);
    const graceEnd = r.grace_period_ends_at ? new Date(r.grace_period_ends_at) : null;

    if (effectiveStatus !== "canceled") {
      if (now > periodEnd) {
        if (graceEnd && now <= graceEnd) {
          effectiveStatus = "past_due";
        } else {
          effectiveStatus = "past_due";
        }
      }
    }

    return {
      id: r.id,
      clinicId: r.clinic_id,
      clinicName: r.clinic_name || `Клиника #${r.clinic_id}`,
      clinicSubdomain: r.clinic_subdomain || "",
      clinicCity: r.clinic_city || "",
      clinicCreatedAt: r.clinic_created_at,
      ownerEmail: r.owner_email || "",
      ownerName: r.owner_name || "",
      planCode: r.plan_code,
      planName: r.plan_name || r.plan_code,
      status: r.status,
      effectiveStatus,
      billingPeriod: r.billing_period,
      trialStartsAt: r.trial_starts_at,
      trialEndsAt: r.trial_ends_at,
      currentPeriodStartsAt: r.current_period_starts_at,
      currentPeriodEndsAt: r.current_period_ends_at,
      gracePeriodEndsAt: r.grace_period_ends_at,
      daysRemaining,
      autoRenew: Boolean(r.auto_renew),
      cancelReason: r.cancel_reason,
      priceMonthlyRub: r.price_monthly_rub,
      priceYearlyRub: r.price_yearly_rub,
      limits: parseJson(r.limits_json),
      usage: {
        activeDoctorsCount: r.active_doctors_count || 0,
        branchesCount: r.branches_count || 0,
        storageMbUsed: Math.round((r.storage_bytes_used || 0) / (1024 * 1024)),
        aiRequestsThisMonth: r.ai_requests_this_month || 0,
      },
    };
  });

  return {
    subscriptions,
    total: countRow?.total || 0,
    limit: safeLimit,
    offset: safeOffset,
  };
}

/**
 * D6.1.1: Детальная подписка конкретной клиники для бэкофиса.
 */
export async function getSubscriptionDetail(db, clinicId) {
  const clinic = await db.get(
    `SELECT c.*,
            (
              SELECT a.email
              FROM memberships m
              JOIN accounts a ON a.id = m.account_id
              WHERE m.clinic_id = c.id AND m.role IN ('clinic_owner', 'owner')
              LIMIT 1
            ) AS owner_email,
            (
              SELECT a.username
              FROM memberships m
              JOIN accounts a ON a.id = m.account_id
              WHERE m.clinic_id = c.id AND m.role IN ('clinic_owner', 'owner')
              LIMIT 1
            ) AS owner_name
     FROM clinics c
     WHERE c.id = ?`,
    [clinicId]
  );

  if (!clinic) {
    throw problem(404, "clinic_not_found", `Клиника #${clinicId} не найдена`);
  }

  const sub = await db.get(
    `SELECT s.*, p.name AS plan_name, p.limits_json, p.features_json, p.price_monthly_rub, p.price_yearly_rub
     FROM clinic_subscriptions s
     LEFT JOIN platform_subscription_plans p ON p.code = s.plan_code
     WHERE s.clinic_id = ?`,
    [clinicId]
  );

  const usage = await db.get("SELECT * FROM clinic_subscription_usage WHERE clinic_id = ?", [clinicId]) || {};

  const recentInvoices = await db.all(
    `SELECT i.*, p.name AS plan_name
     FROM clinic_subscription_invoices i
     LEFT JOIN platform_subscription_plans p ON p.code = i.plan_code
     WHERE i.clinic_id = ?
     ORDER BY i.created_at DESC
     LIMIT 10`,
    [clinicId]
  );

  const recentPayments = await db.all(
    `SELECT pay.id, pay.invoice_id, pay.amount_rub, pay.currency, pay.payment_provider,
            pay.status, pay.payment_method, pay.paid_by, pay.refund_amount_rub,
            pay.created_at, pay.updated_at
     FROM clinic_subscription_payments pay
     WHERE pay.clinic_id = ?
     ORDER BY pay.created_at DESC
     LIMIT 10`,
    [clinicId]
  );

  const planHistory = await db.all(
    `SELECT h.*, fp.name AS from_plan_name, tp.name AS to_plan_name
     FROM clinic_plan_history h
     LEFT JOIN platform_subscription_plans fp ON fp.code = h.from_plan_code
     LEFT JOIN platform_subscription_plans tp ON tp.code = h.to_plan_code
     WHERE h.clinic_id = ?
     ORDER BY h.created_at DESC
     LIMIT 10`,
    [clinicId]
  );

  const trustHistory = await db.all(
    `SELECT * FROM clinic_trust_grants WHERE clinic_id = ? ORDER BY created_at DESC LIMIT 10`,
    [clinicId]
  );

  return {
    clinic: {
      id: clinic.id,
      name: clinic.name,
      subdomain: clinic.subdomain,
      city: clinic.city,
      ownerEmail: clinic.owner_email,
      ownerName: clinic.owner_name,
    },
    subscription: sub
      ? {
          ...sub,
          daysRemaining: computeDaysRemaining(sub.current_period_ends_at),
          limits: parseJson(sub.limits_json),
          features: parseJson(sub.features_json),
        }
      : null,
    usage: {
      activeDoctorsCount: usage.active_doctors_count || 0,
      branchesCount: usage.branches_count || 0,
      storageMbUsed: Math.round((usage.storage_bytes_used || 0) / (1024 * 1024)),
      aiRequestsThisMonth: usage.ai_requests_this_month || 0,
    },
    recentInvoices,
    recentPayments,
    planHistory,
    trustHistory,
  };
}

/**
 * D6.1.1: Реестр выставленных счетов для бэкофиса.
 */
export async function listInvoicesAdmin(db, {
  limit = 50,
  offset = 0,
  clinicId = null,
  status = "",
  search = "",
} = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const whereParts = [];
  const params = [];

  if (clinicId) {
    whereParts.push("i.clinic_id = ?");
    params.push(clinicId);
  }

  if (status && ["pending", "paid", "canceled", "refunded"].includes(status)) {
    whereParts.push("i.status = ?");
    params.push(status);
  }

  if (search) {
    whereParts.push("(i.invoice_number LIKE ? OR c.name LIKE ? OR c.subdomain LIKE ?)");
    const q = `%${search}%`;
    params.push(q, q, q);
  }

  const whereClause = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";

  const totalRow = await db.get(
    `SELECT COUNT(*) AS total
     FROM clinic_subscription_invoices i
     LEFT JOIN clinics c ON c.id = i.clinic_id
     ${whereClause}`,
    params
  );

  const invoices = await db.all(
    `SELECT i.*,
            p.name AS plan_name,
            c.name AS clinic_name,
            c.subdomain AS clinic_subdomain,
            pay.id AS payment_id,
            pay.payment_provider,
            pay.payment_method AS payment_row_method,
            pay.paid_by,
            pay.status AS payment_status,
            nr.id AS npd_receipt_id,
            nr.status AS npd_receipt_status,
            nr.npd_receipt_number AS npd_receipt_number
     FROM clinic_subscription_invoices i
     LEFT JOIN platform_subscription_plans p ON p.code = i.plan_code
     LEFT JOIN clinics c ON c.id = i.clinic_id
     LEFT JOIN clinic_subscription_payments pay ON pay.invoice_id = i.id
     LEFT JOIN npd_receipts nr ON nr.payment_id = pay.id
     ${whereClause}
     ORDER BY i.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, safeLimit, safeOffset]
  );

  return {
    invoices,
    total: totalRow?.total || 0,
    limit: safeLimit,
    offset: safeOffset,
  };
}

/**
 * D6.1.1: Реестр фактических платежей для бэкофиса.
 * Гарантия безопасности: idempotency_key и секреты никогда не возвращаются в DTO.
 * provider_payment_id отдаётся только супер-администратору.
 */
export async function listPaymentsAdmin(db, {
  limit = 50,
  offset = 0,
  clinicId = null,
  status = "",
  isSuperAdmin = false,
} = {}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const whereParts = [];
  const params = [];

  if (clinicId) {
    whereParts.push("pay.clinic_id = ?");
    params.push(clinicId);
  }

  if (status && ["pending", "succeeded", "failed", "refunded"].includes(status)) {
    whereParts.push("pay.status = ?");
    params.push(status);
  }

  const whereClause = whereParts.length ? `WHERE ${whereParts.join(" AND ")}` : "";

  const totalRow = await db.get(
    `SELECT COUNT(*) AS total
     FROM clinic_subscription_payments pay
     ${whereClause}`,
    params
  );

  const rows = await db.all(
    `SELECT pay.id,
            pay.clinic_id,
            pay.invoice_id,
            pay.amount_rub,
            pay.currency,
            pay.payment_provider,
            pay.provider_payment_id,
            pay.status,
            pay.refund_amount_rub,
            pay.refund_reason,
            pay.payment_method,
            pay.payment_url,
            pay.paid_by,
            pay.created_at,
            pay.updated_at,
            c.name AS clinic_name,
            c.subdomain AS clinic_subdomain,
            inv.invoice_number,
            inv.plan_code,
            p.name AS plan_name
     FROM clinic_subscription_payments pay
     LEFT JOIN clinics c ON c.id = pay.clinic_id
     LEFT JOIN clinic_subscription_invoices inv ON inv.id = pay.invoice_id
     LEFT JOIN platform_subscription_plans p ON p.code = inv.plan_code
     ${whereClause}
     ORDER BY pay.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, safeLimit, safeOffset]
  );

  const payments = rows.map((r) => ({
    id: r.id,
    clinicId: r.clinic_id,
    clinicName: r.clinic_name,
    clinicSubdomain: r.clinic_subdomain,
    invoiceId: r.invoice_id,
    invoiceNumber: r.invoice_number,
    planCode: r.plan_code,
    planName: r.plan_name,
    amountRub: r.amount_rub,
    currency: r.currency,
    paymentProvider: r.payment_provider,
    providerPaymentId: isSuperAdmin ? r.provider_payment_id : undefined,
    status: r.status,
    refundAmountRub: r.refund_amount_rub,
    refundReason: r.refund_reason,
    paymentMethod: r.payment_method,
    paymentUrl: r.payment_url,
    paidBy: r.paid_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));

  return {
    payments,
    total: totalRow?.total || 0,
    limit: safeLimit,
    offset: safeOffset,
  };
}

/**
 * D6.1.1: Использование ресурсов клиники (usage vs limits).
 */
export async function getUsageAdmin(db, clinicId) {
  const clinic = await db.get("SELECT id, name, subdomain FROM clinics WHERE id = ?", [clinicId]);
  if (!clinic) {
    throw problem(404, "clinic_not_found", `Клиника #${clinicId} не найдена`);
  }

  const sub = await db.get(
    `SELECT s.*, p.name AS plan_name, p.limits_json
     FROM clinic_subscriptions s
     LEFT JOIN platform_subscription_plans p ON p.code = s.plan_code
     WHERE s.clinic_id = ?`,
    [clinicId]
  );

  const usage = await db.get("SELECT * FROM clinic_subscription_usage WHERE clinic_id = ?", [clinicId]) || {};
  const limits = parseJson(sub?.limits_json);

  return {
    clinicId: clinic.id,
    clinicName: clinic.name,
    planCode: sub?.plan_code || "start",
    planName: sub?.plan_name || "Старт",
    limits,
    usage: {
      activeDoctorsCount: usage.active_doctors_count || 0,
      branchesCount: usage.branches_count || 0,
      storageMbUsed: Math.round((usage.storage_bytes_used || 0) / (1024 * 1024)),
      aiRequestsThisMonth: usage.ai_requests_this_month || 0,
    },
  };
}

/**
 * D6.1.4: MRR/ARR, триалы и просрочки в сводке платформы.
 */
export async function getBillingOverviewMetrics(db) {
  // Активные платные подписки (исключая песочницы)
  const activeSubs = await db.all(
    `SELECT s.billing_period, p.price_monthly_rub, p.price_yearly_rub
     FROM clinic_subscriptions s
     JOIN platform_subscription_plans p ON p.code = s.plan_code
     JOIN clinics c ON c.id = s.clinic_id
     WHERE s.status = 'active' AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL)`
  );

  let mrrRub = 0;
  for (const s of activeSubs) {
    if (s.billing_period === "yearly") {
      mrrRub += Math.round((s.price_yearly_rub || 0) / 12);
    } else {
      mrrRub += s.price_monthly_rub || 0;
    }
  }
  const arrRub = mrrRub * 12;

  // Подсчёт состояний (исключая песочницы)
  const statusCounts = await db.all(
    `SELECT s.status, COUNT(*) AS count
     FROM clinic_subscriptions s
     JOIN clinics c ON c.id = s.clinic_id
     WHERE (c.is_sandbox = 0 OR c.is_sandbox IS NULL)
     GROUP BY s.status`
  );
  const countsMap = {};
  for (const row of statusCounts) {
    countsMap[row.status] = row.count;
  }

  // Триалы, истекающие в ближайшие 7 дней (исключая песочницы)
  const now = new Date();
  const in7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const expiringTrialsRow = await db.get(
    `SELECT COUNT(*) AS count
     FROM clinic_subscriptions s
     JOIN clinics c ON c.id = s.clinic_id
     WHERE s.status = 'trialing' AND s.current_period_ends_at <= ? AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL)`,
    [in7Days]
  );

  // Финансовые поступления за всё время и за текущий год (исключая песочницы)
  const startOfYear = `${now.getFullYear()}-01-01 00:00:00`;
  const paymentsCollected = await db.get(
    `SELECT SUM(pay.amount_rub) AS total_collected,
            SUM(pay.refund_amount_rub) AS total_refunded
     FROM clinic_subscription_payments pay
     JOIN clinics c ON c.id = pay.clinic_id
     WHERE pay.status = 'succeeded' AND pay.created_at >= ? AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL)`,
    [startOfYear]
  );

  const totalInvoicesRow = await db.get(
    `SELECT COUNT(*) AS total_count,
            SUM(inv.amount_rub) AS total_amount
     FROM clinic_subscription_invoices inv
     JOIN clinics c ON c.id = inv.clinic_id
     WHERE inv.created_at >= ? AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL)`,
    [startOfYear]
  );

  // Общий объём занятого хранилища (MB, исключая песочницы)
  const storageRow = await db.get(`
    SELECT SUM(u.storage_bytes_used) AS total_bytes 
    FROM clinic_subscription_usage u
    JOIN clinics c ON c.id = u.clinic_id
    WHERE (c.is_sandbox = 0 OR c.is_sandbox IS NULL)
  `);
  const storageTotalMb = Math.round((storageRow?.total_bytes || 0) / (1024 * 1024));

  return {
    mrrRub,
    arrRub,
    activeSubscriptions: countsMap.active || 0,
    trialsCount: countsMap.trialing || 0,
    expiringTrialsCount: expiringTrialsRow?.count || 0,
    pastDueCount: countsMap.past_due || 0,
    canceledCount: countsMap.canceled || 0,
    totalInvoicesRub: totalInvoicesRow?.total_amount || 0,
    totalInvoicesCount: totalInvoicesRow?.total_count || 0,
    collectedRub: paymentsCollected?.total_collected || 0,
    refundedRub: paymentsCollected?.total_refunded || 0,
    storageTotalMb,
  };
}

/**
 * Валидатор limits_json для D6.1.2.
 */
function validateLimitsSchema(limits) {
  if (!limits || typeof limits !== "object") {
    throw problem(400, "invalid_limits", "Лимиты тарифа обязаны быть объектом");
  }

  const requiredNumeric = ["max_active_doctors", "max_branches", "max_storage_mb", "max_ai_requests_per_month"];
  for (const key of requiredNumeric) {
    if (limits[key] !== undefined && (typeof limits[key] !== "number" || limits[key] < 0)) {
      throw problem(400, "invalid_limits", `Поле ${key} должно быть неотрицательным числом`);
    }
  }

  return {
    max_active_doctors: Number(limits.max_active_doctors ?? 5),
    max_branches: Number(limits.max_branches ?? 1),
    max_storage_mb: Number(limits.max_storage_mb ?? 5120),
    max_ai_requests_per_month: Number(limits.max_ai_requests_per_month ?? 100),
    has_inpatient: limits.has_inpatient ? 1 : 0,
    has_payroll: limits.has_payroll ? 1 : 0,
    has_service_recipes: limits.has_service_recipes ? 1 : 0,
    has_branded_portal: limits.has_branded_portal ? 1 : 0,
    has_support_priority: limits.has_support_priority ? 1 : 0,
  };
}

/**
 * D6.1.2: Создание тарифа с валидацией цен и лимитов (Super Admin).
 */
export async function createPlanAdminStrict(db, data, actor = null) {
  const code = String(data.code || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  const name = String(data.name || "").trim();
  const description = String(data.description || "").trim();
  const priceMonthlyRub = Number(data.priceMonthlyRub ?? data.price_monthly_rub ?? 0);
  const priceYearlyRub = Number(data.priceYearlyRub ?? data.price_yearly_rub ?? 0);
  const sortOrder = Number(data.sortOrder ?? data.sort_order ?? 0);
  const trialDays = Number(data.trialDays ?? data.trial_days ?? 60);

  if (!code || code.length < 2) {
    throw problem(400, "invalid_code", "Код тарифа обязателен (от 2 символов латиницы)");
  }
  if (!name) {
    throw problem(400, "invalid_name", "Название тарифа обязательно");
  }
  if (priceMonthlyRub < 0 || priceYearlyRub < 0) {
    throw problem(400, "invalid_price", "Цены тарифа не могут быть отрицательными");
  }
  if (priceYearlyRub > priceMonthlyRub * 12) {
    throw problem(400, "invalid_price", "Годовая цена не может превышать 12-кратную месячную стоимость");
  }

  // Проверка уникальности кода (Zero 500: 409 Conflict)
  const existing = await db.get("SELECT id FROM platform_subscription_plans WHERE code = ?", [code]);
  if (existing) {
    throw problem(409, "plan_code_conflict", `Тариф с кодом «${code}» уже существует`);
  }

  const validatedLimits = validateLimitsSchema(data.limits || parseJson(data.limits_json));
  const features = typeof data.features === "object" ? data.features : parseJson(data.features_json);
  const id = `plan_${code}_${Date.now()}`;

  await db.run(
    `INSERT INTO platform_subscription_plans (
      id, code, name, description, price_monthly_rub, price_yearly_rub,
      limits_json, is_active, is_public, is_archived, sort_order, features_json, trial_days, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [
      id,
      code,
      name,
      description,
      priceMonthlyRub,
      priceYearlyRub,
      JSON.stringify(validatedLimits),
      data.isPublic !== undefined ? (data.isPublic ? 1 : 0) : 1,
      sortOrder,
      JSON.stringify(features),
      trialDays,
    ]
  );

  // Лог аудита
  if (actor) {
    await db.run(
      `INSERT INTO audit_log (
        clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, created_at
      ) VALUES (NULL, ?, ?, 'subscription_plan_created', 'subscription_plan', ?, ?, CURRENT_TIMESTAMP)`,
      [
        actor.accountId || null,
        actor.membershipId || null,
        code,
        JSON.stringify({ code, name, priceMonthlyRub, priceYearlyRub, limits: validatedLimits }),
      ]
    );
  }

  return db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
}

/**
 * D6.1.2: Обновление тарифа (Super Admin).
 */
export async function updatePlanAdminStrict(db, code, data, actor = null) {
  const existing = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
  if (!existing) {
    throw problem(404, "plan_not_found", `Тариф «${code}» не найден`);
  }

  const name = data.name !== undefined ? String(data.name).trim() : existing.name;
  const description = data.description !== undefined ? String(data.description).trim() : existing.description;
  const priceMonthlyRub = data.priceMonthlyRub !== undefined ? Number(data.priceMonthlyRub) : existing.price_monthly_rub;
  const priceYearlyRub = data.priceYearlyRub !== undefined ? Number(data.priceYearlyRub) : existing.price_yearly_rub;
  const sortOrder = data.sortOrder !== undefined ? Number(data.sortOrder) : existing.sort_order;
  const trialDays = data.trialDays !== undefined ? Number(data.trialDays) : (existing.trial_days ?? 60);

  if (priceMonthlyRub < 0 || priceYearlyRub < 0) {
    throw problem(400, "invalid_price", "Цены тарифа не могут быть отрицательными");
  }
  if (priceYearlyRub > priceMonthlyRub * 12) {
    throw problem(400, "invalid_price", "Годовая цена не может превышать 12-кратную месячную стоимость");
  }

  const limits = data.limits !== undefined
    ? validateLimitsSchema(data.limits)
    : parseJson(existing.limits_json);

  const features = data.features !== undefined
    ? (typeof data.features === "object" ? data.features : parseJson(data.features_json))
    : parseJson(existing.features_json);

  const isPublic = data.isPublic !== undefined ? (data.isPublic ? 1 : 0) : existing.is_public;

  await db.run(
    `UPDATE platform_subscription_plans
     SET name = ?, description = ?, price_monthly_rub = ?, price_yearly_rub = ?,
         is_public = ?, sort_order = ?, limits_json = ?, features_json = ?,
         trial_days = ?, updated_at = CURRENT_TIMESTAMP
     WHERE code = ?`,
    [
      name,
      description,
      priceMonthlyRub,
      priceYearlyRub,
      isPublic,
      sortOrder,
      JSON.stringify(limits),
      JSON.stringify(features),
      trialDays,
      code,
    ]
  );

  if (actor) {
    await db.run(
      `INSERT INTO audit_log (
        clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, created_at
      ) VALUES (NULL, ?, ?, 'subscription_plan_updated', 'subscription_plan', ?, ?, CURRENT_TIMESTAMP)`,
      [
        actor.accountId || null,
        actor.membershipId || null,
        code,
        JSON.stringify({
          before: { priceMonthlyRub: existing.price_monthly_rub, priceYearlyRub: existing.price_yearly_rub },
          after: { priceMonthlyRub, priceYearlyRub },
        }),
      ]
    );
  }

  return db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
}

/**
 * D6.1.2: Безопасная деактивация тарифа (Super Admin).
 * Блокирует деактивацию (409 Conflict), если на тарифе есть активные клиники.
 */
export async function deactivatePlanAdminStrict(db, code, actor = null) {
  const plan = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
  if (!plan) {
    throw problem(404, "plan_not_found", `Тариф «${code}» не найден`);
  }

  // Проверка активных клиник
  const activeCountRow = await db.get(
    `SELECT COUNT(*) AS count
     FROM clinic_subscriptions
     WHERE plan_code = ? AND status IN ('trialing', 'active', 'past_due')`,
    [code]
  );

  const activeCount = activeCountRow?.count || 0;
  if (activeCount > 0) {
    throw problem(
      409,
      "plan_in_use",
      `Невозможно деактивировать тариф «${plan.name}», так как на нём находятся ${activeCount} активных клиник. Сначала переведите клиники на другой тариф.`
    );
  }

  await db.run(
    `UPDATE platform_subscription_plans
     SET is_active = 0, is_archived = 1, updated_at = CURRENT_TIMESTAMP
     WHERE code = ?`,
    [code]
  );

  if (actor) {
    await db.run(
      `INSERT INTO audit_log (
        clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, created_at
      ) VALUES (NULL, ?, ?, 'subscription_plan_deactivated', 'subscription_plan', ?, ?, CURRENT_TIMESTAMP)`,
      [
        actor.accountId || null,
        actor.membershipId || null,
        code,
        JSON.stringify({ code, name: plan.name }),
      ]
    );
  }

  return { success: true, isActive: false, message: `Тариф «${plan.name}» успешно деактивирован` };
}

/**
 * D6.1.2: Восстановление тарифа (Super Admin).
 */
export async function restorePlanAdminStrict(db, code, actor = null) {
  const plan = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [code]);
  if (!plan) {
    throw problem(404, "plan_not_found", `Тариф «${code}» не найден`);
  }

  await db.run(
    `UPDATE platform_subscription_plans
     SET is_active = 1, is_archived = 0, updated_at = CURRENT_TIMESTAMP
     WHERE code = ?`,
    [code]
  );

  if (actor) {
    await db.run(
      `INSERT INTO audit_log (
        clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, created_at
      ) VALUES (NULL, ?, ?, 'subscription_plan_restored', 'subscription_plan', ?, ?, CURRENT_TIMESTAMP)`,
      [
        actor.accountId || null,
        actor.membershipId || null,
        code,
        JSON.stringify({ code, name: plan.name }),
      ]
    );
  }

  return { success: true, isActive: true, message: `Тариф «${plan.name}» успешно восстановлен` };
}

/**
 * D6.1.5: Перезапуск пробного периода клиники (Super Admin).
 */
export async function restartClinicTrialAdmin(db, { clinicId, days = 60, actor = null }) {
  const clinic = await db.get("SELECT id, name FROM clinics WHERE id = ?", [clinicId]);
  if (!clinic) {
    throw problem(404, "clinic_not_found", `Клиника #${clinicId} не найдена`);
  }

  const safeDays = Math.max(1, Math.min(365, Number(days) || 60));
  const now = new Date();
  const trialEnd = new Date(now.getTime() + safeDays * 24 * 60 * 60 * 1000);

  const sub = await db.get("SELECT id FROM clinic_subscriptions WHERE clinic_id = ?", [clinicId]);
  if (sub) {
    await db.run(
      `UPDATE clinic_subscriptions
       SET status = 'trialing',
           trial_starts_at = ?,
           trial_ends_at = ?,
           current_period_starts_at = ?,
           current_period_ends_at = ?,
           grace_period_ends_at = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE clinic_id = ?`,
      [now.toISOString(), trialEnd.toISOString(), now.toISOString(), trialEnd.toISOString(), clinicId]
    );
  } else {
    const subId = `sub_${crypto.randomUUID()}`;
    await db.run(
      `INSERT INTO clinic_subscriptions (
        id, clinic_id, plan_code, status, billing_period,
        trial_starts_at, trial_ends_at, current_period_starts_at, current_period_ends_at
      ) VALUES (?, ?, 'start', 'trialing', 'monthly', ?, ?, ?, ?)`,
      [subId, clinicId, now.toISOString(), trialEnd.toISOString(), now.toISOString(), trialEnd.toISOString()]
    );
  }

  if (actor) {
    await db.run(
      `INSERT INTO audit_log (
        clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, created_at
      ) VALUES (?, ?, ?, 'subscription_trial_restarted', 'clinic_subscription', ?, ?, CURRENT_TIMESTAMP)`,
      [
        clinicId,
        actor.accountId || null,
        actor.membershipId || null,
        clinicId,
        JSON.stringify({ days: safeDays, trialEnd: trialEnd.toISOString() }),
      ]
    );
  }

  return {
    success: true,
    message: `Пробный период клиники «${clinic.name}» перезапущен на ${safeDays} дн. до ${trialEnd.toLocaleDateString("ru-RU")}`,
    trialEndsAt: trialEnd.toISOString(),
  };
}

/**
 * D6.1.5: Продление текущей подписки клиники на N дней (Super Admin).
 */
export async function extendClinicSubscriptionAdmin(db, { clinicId, days, reason = "", actor = null }) {
  const clinic = await db.get("SELECT id, name FROM clinics WHERE id = ?", [clinicId]);
  if (!clinic) {
    throw problem(404, "clinic_not_found", `Клиника #${clinicId} не найдена`);
  }

  const sub = await db.get("SELECT * FROM clinic_subscriptions WHERE clinic_id = ?", [clinicId]);
  if (!sub) {
    throw problem(404, "subscription_not_found", "У клиники отсутствует подписка");
  }

  const safeDays = Math.max(1, Math.min(365, Number(days) || 30));
  const currentEnd = new Date(sub.current_period_ends_at);
  const baseTime = currentEnd > new Date() ? currentEnd.getTime() : Date.now();
  const newEnd = new Date(baseTime + safeDays * 24 * 60 * 60 * 1000);

  // Если подписка была past_due, возвращаем её в активное состояние
  const newStatus = sub.status === "past_due" ? "active" : sub.status;

  await db.run(
    `UPDATE clinic_subscriptions
     SET current_period_ends_at = ?,
         status = ?,
         grace_period_ends_at = NULL,
         updated_at = CURRENT_TIMESTAMP
     WHERE clinic_id = ?`,
    [newEnd.toISOString(), newStatus, clinicId]
  );

  if (actor) {
    await db.run(
      `INSERT INTO audit_log (
        clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, created_at
      ) VALUES (?, ?, ?, 'subscription_period_extended', 'clinic_subscription', ?, ?, CURRENT_TIMESTAMP)`,
      [
        clinicId,
        actor.accountId || null,
        actor.membershipId || null,
        clinicId,
        JSON.stringify({ days: safeDays, newEnd: newEnd.toISOString(), reason }),
      ]
    );
  }

  return {
    success: true,
    message: `Подписка клиники «${clinic.name}» продлена на ${safeDays} дн. до ${newEnd.toLocaleDateString("ru-RU")}`,
    newPeriodEndsAt: newEnd.toISOString(),
    status: newStatus,
  };
}

/**
 * D6.1.5: Принудительная смена тарифа клиники с аудитом (Super Admin).
 */
export async function changeClinicPlanAdmin(db, { clinicId, planCode, reason = "", actor = null }) {
  const clinic = await db.get("SELECT id, name FROM clinics WHERE id = ?", [clinicId]);
  if (!clinic) {
    throw problem(404, "clinic_not_found", `Клиника #${clinicId} не найдена`);
  }

  const targetPlan = await db.get("SELECT * FROM platform_subscription_plans WHERE code = ?", [planCode]);
  if (!targetPlan) {
    throw problem(404, "plan_not_found", `Тариф «${planCode}» не найден`);
  }
  if (!targetPlan.is_active) {
    throw problem(409, "plan_deactivated", `Тариф «${targetPlan.name}» деактивирован и недоступен для выбора`);
  }

  const sub = await db.get("SELECT * FROM clinic_subscriptions WHERE clinic_id = ?", [clinicId]);
  if (!sub) {
    throw problem(404, "subscription_not_found", "У клиники отсутствует подписка");
  }

  const fromPlanCode = sub.plan_code;

  await db.run(
    `UPDATE clinic_subscriptions
     SET plan_code = ?, updated_at = CURRENT_TIMESTAMP
     WHERE clinic_id = ?`,
    [planCode, clinicId]
  );

  // Запись в историю смены планов
  const historyId = `cph_${crypto.randomUUID()}`;
  await db.run(
    `INSERT INTO clinic_plan_history (
      id, clinic_id, from_plan_code, to_plan_code, changed_by_account_id,
      changed_by_name, reason, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
    [
      historyId,
      clinicId,
      fromPlanCode,
      planCode,
      actor?.accountId || null,
      actor?.name || "Администратор",
      reason || "Смена тарифа администратором",
    ]
  );

  if (actor) {
    await db.run(
      `INSERT INTO audit_log (
        clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, created_at
      ) VALUES (?, ?, ?, 'subscription_plan_override', 'clinic_subscription', ?, ?, CURRENT_TIMESTAMP)`,
      [
        clinicId,
        actor.accountId || null,
        actor.membershipId || null,
        clinicId,
        JSON.stringify({ fromPlanCode, toPlanCode: planCode, reason }),
      ]
    );
  }

  return {
    success: true,
    message: `Тариф клиники «${clinic.name}» успешно изменён на «${targetPlan.name}»`,
    planCode,
    planName: targetPlan.name,
  };
}

/**
 * D6.1.5: Возврат платежа подписки администратором.
 */
export async function refundClinicPaymentAdmin(db, { paymentId, reason = "", actor = null }) {
  const payment = await db.get(
    `SELECT pay.*, c.name AS clinic_name
     FROM clinic_subscription_payments pay
     LEFT JOIN clinics c ON c.id = pay.clinic_id
     WHERE pay.id = ?`,
    [paymentId]
  );

  if (!payment) {
    throw problem(404, "payment_not_found", "Платёж не найден");
  }

  if (payment.status !== "succeeded") {
    throw problem(400, "payment_not_refundable", "Возврат возможен только для успешно проведённого платежа");
  }

  const result = await refundSubscriptionPayment(db, {
    clinicId: payment.clinic_id,
    paymentId,
    amountRub: payment.amount_rub,
    reason: reason || "Возврат средств администратором платформы",
  });

  if (actor) {
    await db.run(
      `INSERT INTO audit_log (
        clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, created_at
      ) VALUES (?, ?, ?, 'subscription_payment_refunded', 'clinic_subscription_payment', ?, ?, CURRENT_TIMESTAMP)`,
      [
        payment.clinic_id,
        actor.accountId || null,
        actor.membershipId || null,
        paymentId,
        JSON.stringify({ amountRub: payment.amount_rub, reason }),
      ]
    );
  }

  return {
    success: true,
    message: `Платёж на сумму ${payment.amount_rub} ₽ возвращён клиенту`,
    result,
  };
}
