import crypto from "node:crypto";

export const NPD_ANNUAL_LIMIT_RUB = 2400000;

/**
 * Инициализация схемы чеков НПД (ФЗ-422 «Налог на профессиональный доход»)
 */
export async function initializeNpdReceiptsSchema(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS npd_receipts (
      id TEXT PRIMARY KEY,
      payment_id TEXT NOT NULL UNIQUE,
      invoice_id TEXT,
      clinic_id INTEGER NOT NULL,
      amount_rub REAL NOT NULL,
      payer_type TEXT NOT NULL DEFAULT 'legal_entity',
      payer_name TEXT,
      payer_inn TEXT,
      payment_method TEXT NOT NULL,
      paid_at TEXT NOT NULL,
      receipt_deadline TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      npd_receipt_number TEXT,
      npd_receipt_url TEXT,
      registered_at TEXT,
      cancelled_at TEXT,
      cancellation_reason TEXT,
      notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (clinic_id) REFERENCES clinics(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_npd_receipts_status ON npd_receipts(status);
    CREATE INDEX IF NOT EXISTS idx_npd_receipts_clinic ON npd_receipts(clinic_id);
    CREATE INDEX IF NOT EXISTS idx_npd_receipts_deadline ON npd_receipts(receipt_deadline);
    CREATE INDEX IF NOT EXISTS idx_npd_receipts_paid_at ON npd_receipts(paid_at);
  `);
}

/**
 * Расчёт дедлайна формирования чека по 422-ФЗ:
 * - Безналичная оплата от юрлиц/ИП (bank_transfer): не позднее 9-го числа месяца, следующего за месяцем оплаты.
 * - Электронные средства платежа / карты (yookassa и др.): в момент расчёта (в тот же день).
 */
export function computeNpdReceiptDeadline(paidAtStr, paymentMethod) {
  const paidDate = new Date(paidAtStr || Date.now());
  const isBankTransfer = paymentMethod === "bank_transfer";

  if (isBankTransfer) {
    const year = paidDate.getFullYear();
    const month = paidDate.getMonth(); // 0-11
    // 9-е число следующего месяца, 23:59:59.999
    const deadline = new Date(year, month + 1, 9, 23, 59, 59, 999);
    return deadline.toISOString();
  }

  // Для моментальных платежей дедлайн - конец дня платежа
  const endOfDay = new Date(paidDate.getFullYear(), paidDate.getMonth(), paidDate.getDate(), 23, 59, 59, 999);
  return endOfDay.toISOString();
}

/**
 * Создание записи чека НПД при успешной фиксации оплаты счёта подписки.
 * Идемпотентно: если для payment_id запись уже есть, возвращает существующую.
 */
export async function createNpdReceiptForPayment(db, { payment, invoice, clinic }) {
  if (!payment || !payment.id) {
    throw new Error("Не указаны данные платежа для формирования чека НПД");
  }

  const existing = await db.get("SELECT * FROM npd_receipts WHERE payment_id = ?", [payment.id]);
  if (existing) {
    return existing;
  }

  const id = `npd_${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const paidAt = payment.paid_at || now;
  const paymentMethod = payment.payment_method || invoice?.payment_method || "bank_transfer";
  const deadline = computeNpdReceiptDeadline(paidAt, paymentMethod);

  const payerName = clinic?.legal_name || clinic?.name || "Клиника";
  const payerInn = clinic?.inn || null;
  // Если у клиники указан ИНН или юр. лицо, ставка налога 6% (юридические лица и ИП), иначе 4%
  const payerType = payerInn ? "legal_entity" : "individual";
  const amountRub = Number(payment.amount_rub || invoice?.amount_rub || 0);

  await db.run(
    `INSERT INTO npd_receipts (
      id, payment_id, invoice_id, clinic_id, amount_rub,
      payer_type, payer_name, payer_inn, payment_method,
      paid_at, receipt_deadline, status, created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, 'pending', ?, ?
    )`,
    [
      id,
      payment.id,
      invoice?.id || null,
      clinic?.id || payment.clinic_id,
      amountRub,
      payerType,
      payerName,
      payerInn,
      paymentMethod,
      paidAt,
      deadline,
      now,
      now,
    ]
  );

  return await db.get("SELECT * FROM npd_receipts WHERE id = ?", [id]);
}

/**
 * Получение списка чеков НПД с фильтрацией и пагинацией.
 */
export async function listNpdReceipts(db, { status, year, limit = 50, offset = 0 } = {}) {
  const conditions = [];
  const params = [];

  if (status) {
    conditions.push("r.status = ?");
    params.push(status);
  }

  if (year) {
    conditions.push("strftime('%Y', r.paid_at) = ?");
    params.push(String(year));
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const now = new Date().toISOString();

  const countRow = await db.get(
    `SELECT COUNT(*) as count FROM npd_receipts r ${whereClause}`,
    params
  );
  const total = countRow?.count || 0;

  const rows = await db.all(
    `SELECT
      r.*,
      c.name as clinic_title,
      c.subdomain as clinic_subdomain,
      i.invoice_number,
      CASE
        WHEN r.status = 'pending' AND r.receipt_deadline < ? THEN 1
        ELSE 0
      END as is_overdue
    FROM npd_receipts r
    LEFT JOIN clinics c ON c.id = r.clinic_id
    LEFT JOIN clinic_subscription_invoices i ON i.id = r.invoice_id
    ${whereClause}
    ORDER BY r.paid_at DESC
    LIMIT ? OFFSET ?`,
    whereClause ? [now, ...params, limit, offset] : [now, limit, offset]
  );

  return {
    items: rows,
    total,
    limit,
    offset,
  };
}

/**
 * Регистрация номера чека из приложения «Мой налог».
 */
export async function registerNpdReceipt(db, id, { npdReceiptNumber, npdReceiptUrl, notes }) {
  const receipt = await db.get("SELECT * FROM npd_receipts WHERE id = ?", [id]);
  if (!receipt) {
    const error = new Error("Запись чека НПД не найдена");
    error.status = 404;
    throw error;
  }

  if (receipt.status === "cancelled") {
    const error = new Error("Невозможно зарегистрировать аннулированный чек");
    error.status = 400;
    throw error;
  }

  if (!npdReceiptNumber || !String(npdReceiptNumber).trim()) {
    const error = new Error("Укажите номер чека из приложения «Мой налог»");
    error.status = 400;
    throw error;
  }

  const now = new Date().toISOString();
  await db.run(
    `UPDATE npd_receipts
    SET
      status = 'registered',
      npd_receipt_number = ?,
      npd_receipt_url = ?,
      notes = COALESCE(?, notes),
      registered_at = ?,
      updated_at = ?
    WHERE id = ?`,
    [
      String(npdReceiptNumber).trim(),
      npdReceiptUrl ? String(npdReceiptUrl).trim() : null,
      notes ? String(notes).trim() : null,
      now,
      now,
      id,
    ]
  );

  return await db.get("SELECT * FROM npd_receipts WHERE id = ?", [id]);
}

/**
 * Аннулирование чека НПД (например, при возврате оплаты).
 */
export async function cancelNpdReceipt(db, id, { cancellationReason }) {
  const receipt = await db.get("SELECT * FROM npd_receipts WHERE id = ?", [id]);
  if (!receipt) {
    const error = new Error("Запись чека НПД не найдена");
    error.status = 404;
    throw error;
  }

  if (!cancellationReason || !String(cancellationReason).trim()) {
    const error = new Error("Укажите причину аннулирования чека");
    error.status = 400;
    throw error;
  }

  const now = new Date().toISOString();
  await db.run(
    `UPDATE npd_receipts
    SET
      status = 'cancelled',
      cancellation_reason = ?,
      cancelled_at = ?,
      updated_at = ?
    WHERE id = ?`,
    [
      String(cancellationReason).trim(),
      now,
      now,
      id,
    ]
  );

  return await db.get("SELECT * FROM npd_receipts WHERE id = ?", [id]);
}

/**
 * Сводка по налогам НПД и контроль лимита 2.4 млн руб. на текущий / указанный год.
 */
export async function getNpdTaxSummary(db, { year = new Date().getFullYear() } = {}) {
  const yearStr = String(year);

  const stats = await db.get(
    `SELECT
      COUNT(*) as total_receipts,
      COALESCE(SUM(CASE WHEN status != 'cancelled' THEN amount_rub ELSE 0 END), 0) as total_income_rub,
      COALESCE(SUM(CASE WHEN status != 'cancelled' AND payer_type = 'legal_entity' THEN amount_rub ELSE 0 END), 0) as legal_income_rub,
      COALESCE(SUM(CASE WHEN status != 'cancelled' AND payer_type = 'individual' THEN amount_rub ELSE 0 END), 0) as individual_income_rub,
      COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) as pending_count,
      COALESCE(SUM(CASE WHEN status = 'registered' THEN 1 ELSE 0 END), 0) as registered_count,
      COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) as cancelled_count
    FROM npd_receipts
    WHERE strftime('%Y', paid_at) = ?`,
    [yearStr]
  );

  const now = new Date().toISOString();
  const overdueRow = await db.get(
    `SELECT COUNT(*) as count
    FROM npd_receipts
    WHERE strftime('%Y', paid_at) = ? AND status = 'pending' AND receipt_deadline < ?`,
    [yearStr, now]
  );
  const overdueCount = overdueRow?.count || 0;

  const totalIncome = Number(stats?.total_income_rub || 0);
  const legalIncome = Number(stats?.legal_income_rub || 0);
  const individualIncome = Number(stats?.individual_income_rub || 0);

  // Налог НПД: 6% с юрлиц/ИП, 4% с физлиц
  const taxFromLegal = Math.round(legalIncome * 0.06 * 100) / 100;
  const taxFromIndividual = Math.round(individualIncome * 0.04 * 100) / 100;
  const totalTaxEstimated = Math.round((taxFromLegal + taxFromIndividual) * 100) / 100;

  const limitRemaining = Math.max(0, NPD_ANNUAL_LIMIT_RUB - totalIncome);
  const limitPercent = Math.min(100, Math.round((totalIncome / NPD_ANNUAL_LIMIT_RUB) * 10000) / 100);

  let limitLevel = "normal"; // normal, warning (80%), danger (90%), critical (95%), exceeded (>=100%)
  if (limitPercent >= 100) {
    limitLevel = "exceeded";
  } else if (limitPercent >= 95) {
    limitLevel = "critical";
  } else if (limitPercent >= 90) {
    limitLevel = "danger";
  } else if (limitPercent >= 80) {
    limitLevel = "warning";
  }

  return {
    year: Number(year),
    annual_limit_rub: NPD_ANNUAL_LIMIT_RUB,
    total_income_rub: totalIncome,
    limit_remaining_rub: limitRemaining,
    limit_percent: limitPercent,
    limit_level: limitLevel,
    is_exceeded: totalIncome >= NPD_ANNUAL_LIMIT_RUB,
    legal_income_rub: legalIncome,
    individual_income_rub: individualIncome,
    tax_from_legal_rub: taxFromLegal,
    tax_from_individual_rub: taxFromIndividual,
    total_tax_estimated_rub: totalTaxEstimated,
    receipts_total: stats?.total_receipts || 0,
    receipts_pending: stats?.pending_count || 0,
    receipts_registered: stats?.registered_count || 0,
    receipts_cancelled: stats?.cancelled_count || 0,
    receipts_overdue: overdueCount,
  };
}

/**
 * Проверка превышения годового лимита самозанятого (2 400 000 руб.).
 * Вызывается перед выставлением нового счёта.
 */
export async function checkNpdLimitExceeded(db, amountToAdd = 0, year = new Date().getFullYear()) {
  const summary = await getNpdTaxSummary(db, { year });
  const projectedTotal = summary.total_income_rub + Number(amountToAdd || 0);

  if (summary.total_income_rub >= NPD_ANNUAL_LIMIT_RUB) {
    return {
      exceeded: true,
      currentTotal: summary.total_income_rub,
      projectedTotal,
      limit: NPD_ANNUAL_LIMIT_RUB,
      message: `Превышен годовой лимит дохода самозанятого по 422-ФЗ (2 400 000 руб.). Текущий доход: ${summary.total_income_rub.toLocaleString("ru-RU")} руб. Выставление новых счетов заблокировано.`,
    };
  }

  if (projectedTotal > NPD_ANNUAL_LIMIT_RUB) {
    return {
      exceeded: true,
      currentTotal: summary.total_income_rub,
      projectedTotal,
      limit: NPD_ANNUAL_LIMIT_RUB,
      message: `Сумма счёта (${Number(amountToAdd).toLocaleString("ru-RU")} руб.) приведёт к превышению годового лимита самозанятого (2 400 000 руб.). Текущий доход: ${summary.total_income_rub.toLocaleString("ru-RU")} руб. Доступный остаток лимита: ${summary.limit_remaining_rub.toLocaleString("ru-RU")} руб.`,
    };
  }

  return {
    exceeded: false,
    currentTotal: summary.total_income_rub,
    projectedTotal,
    limit: NPD_ANNUAL_LIMIT_RUB,
  };
}
