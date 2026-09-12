import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { validateExtensionManifest } from "../extensions/extension-validator.js";

function problem(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

/**
 * Инициализация схемы партнёрской программы, разработчиков и рефералов
 */
export async function initializePartnersSchema(db) {
  // 1. Таблица профилей партнёров и разработчиков
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_partners (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL UNIQUE,
      partner_type TEXT NOT NULL DEFAULT 'developer' CHECK(partner_type IN ('developer', 'agency', 'integrator')),
      company_name TEXT NOT NULL,
      contact_phone TEXT,
      contact_messenger TEXT,
      website_url TEXT,
      integration_goals TEXT,
      payout_inn TEXT,
      payout_details_json TEXT,
      commission_rate REAL NOT NULL DEFAULT 0.20,
      referral_code TEXT NOT NULL UNIQUE,
      balance_rub REAL NOT NULL DEFAULT 0.0,
      total_earned_rub REAL NOT NULL DEFAULT 0.0,
      status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review', 'active', 'rejected', 'suspended')),
      rejection_reason TEXT,
      reviewed_at DATETIME,
      reviewed_by_account_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS platform_partner_referrals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner_id INTEGER NOT NULL,
      clinic_id INTEGER NOT NULL UNIQUE,
      referral_code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'registered' CHECK(status IN ('registered', 'trial', 'subscribed', 'churned')),
      attributed_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (partner_id) REFERENCES platform_partners(id) ON DELETE CASCADE,
      FOREIGN KEY (clinic_id) REFERENCES clinics(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS platform_partner_rewards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner_id INTEGER NOT NULL,
      clinic_id INTEGER NOT NULL,
      payment_id TEXT NOT NULL,
      invoice_id TEXT NOT NULL,
      payment_amount_rub REAL NOT NULL,
      reward_rate REAL NOT NULL,
      reward_amount_rub REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'accrued' CHECK(status IN ('accrued', 'paid', 'cancelled')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (partner_id) REFERENCES platform_partners(id) ON DELETE CASCADE,
      FOREIGN KEY (clinic_id) REFERENCES clinics(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS platform_partner_payout_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner_id INTEGER NOT NULL,
      amount_rub REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected', 'paid')),
      payout_details_json TEXT NOT NULL,
      admin_notes TEXT,
      requested_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      processed_at DATETIME,
      processed_by_account_id INTEGER,
      FOREIGN KEY (partner_id) REFERENCES platform_partners(id) ON DELETE CASCADE
    );
  `);

  // Миграция таблицы platform_partners для поддержки премодерации и расширенной анкеты
  const ppCols = await db.all("PRAGMA table_info(platform_partners)");
  const ppColNames = new Set(ppCols.map((c) => c.name));
  const newPartnerCols = [
    { name: "contact_messenger", type: "TEXT" },
    { name: "website_url", type: "TEXT" },
    { name: "integration_goals", type: "TEXT" },
    { name: "rejection_reason", type: "TEXT" },
    { name: "reviewed_at", type: "DATETIME" },
    { name: "reviewed_by_account_id", type: "INTEGER" },
  ];
  for (const col of newPartnerCols) {
    if (!ppColNames.has(col.name)) {
      try {
        await db.run(`ALTER TABLE platform_partners ADD COLUMN ${col.name} ${col.type}`);
      } catch {
        // ignore
      }
    }
  }

  // Проверка и расширение CHECK constraint на status, если таблица была создана со старым ('active', 'suspended')
  const masterRow = await db.get("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'platform_partners'");
  if (masterRow?.sql && !masterRow.sql.includes("pending_review")) {
    try {
      await db.exec(`
        PRAGMA foreign_keys = OFF;
        CREATE TABLE platform_partners_new (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          account_id INTEGER NOT NULL UNIQUE,
          partner_type TEXT NOT NULL DEFAULT 'developer' CHECK(partner_type IN ('developer', 'agency', 'integrator')),
          company_name TEXT NOT NULL,
          contact_phone TEXT,
          contact_messenger TEXT,
          website_url TEXT,
          integration_goals TEXT,
          payout_inn TEXT,
          payout_details_json TEXT,
          commission_rate REAL NOT NULL DEFAULT 0.20,
          referral_code TEXT NOT NULL UNIQUE,
          balance_rub REAL NOT NULL DEFAULT 0.0,
          total_earned_rub REAL NOT NULL DEFAULT 0.0,
          status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review', 'active', 'rejected', 'suspended')),
          rejection_reason TEXT,
          reviewed_at DATETIME,
          reviewed_by_account_id INTEGER,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
        INSERT INTO platform_partners_new (
          id, account_id, partner_type, company_name, contact_phone, contact_messenger,
          website_url, integration_goals, payout_inn, payout_details_json, commission_rate,
          referral_code, balance_rub, total_earned_rub, status, rejection_reason,
          reviewed_at, reviewed_by_account_id, created_at, updated_at
        )
        SELECT
          id, account_id, partner_type, company_name, contact_phone, contact_messenger,
          website_url, integration_goals, payout_inn, payout_details_json, commission_rate,
          referral_code, balance_rub, total_earned_rub, status, rejection_reason,
          reviewed_at, reviewed_by_account_id, created_at, updated_at
        FROM platform_partners;
        DROP TABLE platform_partners;
        ALTER TABLE platform_partners_new RENAME TO platform_partners;
        PRAGMA foreign_keys = ON;
      `);
    } catch (e) {
      console.warn("[PARTNERS] Ошибка пересоздания схемы platform_partners с новым CHECK:", e.message);
    }
  }

  // Добавляем owner_account_id в platform_extensions для привязки к разработчику
  const peCols = await db.all("PRAGMA table_info(platform_extensions)");
  const colNames = new Set(peCols.map((c) => c.name));
  if (!colNames.has("owner_account_id")) {
    try {
      await db.run("ALTER TABLE platform_extensions ADD COLUMN owner_account_id INTEGER");
    } catch {
      // ignore
    }
  }

  // Добавляем referral_code в clinics для прозрачной сквозной атрибуции
  const clinicCols = await db.all("PRAGMA table_info(clinics)");
  const clinicColNames = new Set(clinicCols.map((c) => c.name));
  if (!clinicColNames.has("referral_code")) {
    try {
      await db.run("ALTER TABLE clinics ADD COLUMN referral_code TEXT");
    } catch {
      // ignore
    }
  }
}

/**
 * Получение профиля партнёра/разработчика по accountId
 */
export async function getPartnerProfile(db, accountId) {
  const partner = await db.get("SELECT * FROM platform_partners WHERE account_id = ?", [accountId]);
  if (!partner) return null;

  let payoutDetails = {};
  try {
    payoutDetails = JSON.parse(partner.payout_details_json || "{}");
  } catch {
    payoutDetails = {};
  }

  // Считаем метрики активности
  const stats = await db.get(
    `SELECT 
       COUNT(DISTINCT r.clinic_id) as totalReferrals,
       COUNT(DISTINCT CASE WHEN r.status = 'subscribed' THEN r.clinic_id END) as activePayingClinics,
       COALESCE(SUM(rew.reward_amount_rub), 0.0) as totalRewardsAccrued
     FROM platform_partner_referrals r
     LEFT JOIN platform_partner_rewards rew ON rew.partner_id = r.partner_id AND rew.status != 'cancelled'
     WHERE r.partner_id = ?`,
    [partner.id]
  );

  return {
    id: partner.id,
    accountId: partner.account_id,
    partnerType: partner.partner_type,
    companyName: partner.company_name,
    contactPhone: partner.contact_phone,
    contactMessenger: partner.contact_messenger || "",
    websiteUrl: partner.website_url || "",
    integrationGoals: partner.integration_goals || "",
    payoutInn: partner.payout_inn,
    payoutDetails,
    commissionRate: partner.commission_rate,
    commissionPercent: Math.round(partner.commission_rate * 100),
    referralCode: partner.referral_code,
    balanceRub: partner.balance_rub,
    totalEarnedRub: partner.total_earned_rub,
    status: partner.status,
    rejectionReason: partner.rejection_reason || null,
    reviewedAt: partner.reviewed_at || null,
    createdAt: partner.created_at,
    metrics: {
      totalReferrals: Number(stats?.totalReferrals || 0),
      activePayingClinics: Number(stats?.activePayingClinics || 0),
      totalRewardsAccrued: Number(stats?.totalRewardsAccrued || 0),
    },
  };
}

/**
 * Регистрация заявки на вступление в партнёрскую программу
 */
export async function registerPartner(db, {
  accountId,
  companyName,
  partnerType = "developer",
  contactPhone = "",
  contactMessenger = "",
  websiteUrl = "",
  integrationGoals = "",
  payoutInn = "",
  payoutDetails = {},
  customReferralCode = null,
}) {
  if (!accountId) {
    throw problem(401, "unauthorized", "Требуется авторизация");
  }

  if (!companyName || typeof companyName !== "string" || !companyName.trim()) {
    throw problem(400, "invalid_company_name", "Укажите название компании, студии или имя разработчика");
  }

  if (!contactPhone || typeof contactPhone !== "string" || !contactPhone.trim()) {
    throw problem(400, "invalid_contact_phone", "Укажите контактный номер телефона");
  }

  if (!contactMessenger || typeof contactMessenger !== "string" || !contactMessenger.trim()) {
    throw problem(400, "invalid_contact_messenger", "Укажите контактные данные для быстрой связи (Telegram или VK)");
  }

  if (!integrationGoals || typeof integrationGoals !== "string" || !integrationGoals.trim()) {
    throw problem(400, "invalid_integration_goals", "Опишите планируемые интеграции и решения");
  }

  const existing = await db.get("SELECT id, status, rejection_reason FROM platform_partners WHERE account_id = ?", [accountId]);
  if (existing) {
    if (existing.status === "pending_review") {
      throw problem(409, "partner_pending_review", "Ваша заявка уже отправлена и находится на модерации службой безопасности");
    }
    if (existing.status === "active") {
      throw problem(409, "partner_already_registered", "Вы уже являетесь верифицированным партнёром платформы");
    }
    if (existing.status === "rejected") {
      // Позволяем обновить заявку при отклонении
      await db.run(
        `UPDATE platform_partners
         SET company_name = ?, partner_type = ?, contact_phone = ?, contact_messenger = ?,
             website_url = ?, integration_goals = ?, status = 'pending_review',
             rejection_reason = NULL, reviewed_at = NULL, reviewed_by_account_id = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          companyName.trim(),
          partnerType,
          contactPhone.trim(),
          contactMessenger.trim(),
          (websiteUrl || "").trim(),
          integrationGoals.trim(),
          existing.id,
        ]
      );
      return await getPartnerProfile(db, accountId);
    }
    throw problem(409, "partner_exists", `Ваш партнёрский аккаунт находится в статусе «${existing.status}»`);
  }

  // Генерация уникального referral_code
  let code = "";
  if (customReferralCode && typeof customReferralCode === "string" && customReferralCode.trim()) {
    code = customReferralCode.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    if (code.length < 3 || code.length > 24) {
      throw problem(400, "invalid_referral_code", "Промокод должен быть от 3 до 24 символов (латиница и цифры)");
    }
    const dup = await db.get("SELECT id FROM platform_partners WHERE referral_code = ?", [code]);
    if (dup) {
      throw problem(409, "referral_code_taken", "Этот промокод / реферальный код уже занят");
    }
  } else {
    // Генерация случайного красивого промокода
    const randSuffix = crypto.randomBytes(3).toString("hex");
    code = `partner-${randSuffix}`;
  }

  await db.run(
    `INSERT INTO platform_partners (
       account_id, partner_type, company_name, contact_phone, contact_messenger,
       website_url, integration_goals, payout_inn, payout_details_json,
       commission_rate, referral_code, balance_rub, total_earned_rub, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0.20, ?, 0.0, 0.0, 'pending_review')`,
    [
      accountId,
      partnerType,
      companyName.trim(),
      contactPhone.trim(),
      contactMessenger.trim(),
      (websiteUrl || "").trim(),
      integrationGoals.trim(),
      payoutInn.trim(),
      JSON.stringify(payoutDetails || {}),
      code,
    ]
  );

  return await getPartnerProfile(db, accountId);
}

/**
 * Обновление профиля партнёра/разработчика.
 * Статус заявки не меняется: отклоненным для повторной подачи по-прежнему нужен /register.
 * Смена реферального кода прокидывается в атрибутированные клиники для консистентности.
 */
export async function updatePartnerProfile(db, {
  accountId,
  companyName,
  contactPhone,
  contactMessenger,
  websiteUrl,
  integrationGoals,
  payoutInn,
  payoutDetails,
  customReferralCode,
}) {
  if (!accountId) {
    throw problem(401, "unauthorized", "Требуется авторизация");
  }

  const partner = await db.get("SELECT * FROM platform_partners WHERE account_id = ?", [accountId]);
  if (!partner) {
    throw problem(404, "partner_not_found", "Профиль партнёра не найден");
  }

  const sets = [];
  const params = [];
  const need = (v) => v !== undefined && v !== null;

  if (need(companyName)) {
    const clean = String(companyName).trim();
    if (!clean) throw problem(400, "invalid_company_name", "Укажите название компании, студии или имя разработчика");
    sets.push("company_name = ?");
    params.push(clean);
  }
  if (need(contactPhone)) {
    const clean = String(contactPhone).trim();
    if (!clean) throw problem(400, "invalid_contact_phone", "Укажите контактный номер телефона");
    sets.push("contact_phone = ?");
    params.push(clean);
  }
  if (need(contactMessenger)) {
    const clean = String(contactMessenger).trim();
    if (!clean) throw problem(400, "invalid_contact_messenger", "Укажите контактные данные для быстрой связи (Telegram или VK)");
    sets.push("contact_messenger = ?");
    params.push(clean);
  }
  if (need(websiteUrl)) {
    sets.push("website_url = ?");
    params.push(String(websiteUrl || "").trim());
  }
  if (need(integrationGoals)) {
    const clean = String(integrationGoals).trim();
    if (!clean) throw problem(400, "invalid_integration_goals", "Опишите планируемые интеграции и решения");
    sets.push("integration_goals = ?");
    params.push(clean);
  }
  if (need(payoutInn)) {
    sets.push("payout_inn = ?");
    params.push(String(payoutInn || "").trim());
  }
  if (need(payoutDetails) && typeof payoutDetails === "object") {
    sets.push("payout_details_json = ?");
    params.push(JSON.stringify(payoutDetails));
  }

  let codeChanged = null;
  if (need(customReferralCode) && String(customReferralCode).trim()) {
    const code = String(customReferralCode).trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    if (code.length < 3 || code.length > 24) {
      throw problem(400, "invalid_referral_code", "Промокод должен быть от 3 до 24 символов (латиница и цифры)");
    }
    const dup = await db.get("SELECT id FROM platform_partners WHERE referral_code = ? AND id != ?", [code, partner.id]);
    if (dup) {
      throw problem(409, "referral_code_taken", "Этот промокод / реферальный код уже занят");
    }
    if (code !== partner.referral_code) {
      sets.push("referral_code = ?");
      params.push(code);
      codeChanged = { from: partner.referral_code, to: code };
    }
  }

  if (sets.length === 0) {
    throw problem(400, "nothing_to_update", "Нет полей для обновления");
  }

  sets.push("updated_at = CURRENT_TIMESTAMP");
  await db.run(`UPDATE platform_partners SET ${sets.join(", ")} WHERE id = ?`, [...params, partner.id]);

  if (codeChanged) {
    await db.run("UPDATE platform_partner_referrals SET referral_code = ? WHERE partner_id = ?", [codeChanged.to, partner.id]);
    await db.run("UPDATE clinics SET referral_code = ? WHERE referral_code = ?", [codeChanged.to, codeChanged.from]);
  }

  return await getPartnerProfile(db, accountId);
}

/**
 * Список приложений разработчика
 */export async function listDeveloperApps(db, accountId) {
  const apps = await db.all(
    `SELECT pe.*, oc.client_id, oc.redirect_uris_json, oc.allowed_scopes_json, oc.is_active as oauth_active
     FROM platform_extensions pe
     LEFT JOIN oauth_clients oc ON oc.name = pe.id OR oc.client_id = pe.id
     WHERE pe.owner_account_id = ?
     ORDER BY pe.created_at DESC`,
    [accountId]
  );

  return apps.map((app) => {
    let manifest = {};
    try {
      manifest = JSON.parse(app.manifest_json || "{}");
    } catch {
      manifest = {};
    }

    let redirectUris = [];
    try {
      redirectUris = JSON.parse(app.redirect_uris_json || "[]");
    } catch {
      redirectUris = [];
    }

    let allowedScopes = [];
    try {
      allowedScopes = JSON.parse(app.allowed_scopes_json || "[]");
    } catch {
      allowedScopes = [];
    }

    return {
      id: app.id,
      version: app.version,
      name: app.name,
      description: app.description,
      reviewStatus: app.review_status || "approved",
      isVerifiedPublisher: Boolean(app.is_verified_publisher),
      isOfficial: Boolean(app.is_official),
      reviewNotes: app.review_notes,
      rejectionReason: app.rejection_reason,
      reviewedAt: app.reviewed_at,
      oauthClientId: app.client_id || null,
      oauthActive: Boolean(app.oauth_active),
      redirectUris,
      allowedScopes,
      manifest,
      createdAt: app.created_at,
    };
  });
}

/**
 * Регистрация нового приложения разработчиком (создание расширения + выпуск OAuth Client ID / Secret)
 */
export async function createDeveloperApp(db, {
  accountId,
  appId,
  name,
  description = "",
  version = "1.0.0",
  redirectUris = [],
  scopes = ["medical_records.view", "pets.view"],
}) {
  if (!accountId) {
    throw problem(401, "unauthorized", "Требуется авторизация");
  }

  // Проверка статуса партнёра
  const partner = await db.get("SELECT id, status FROM platform_partners WHERE account_id = ?", [accountId]);
  if (!partner) {
    throw problem(403, "partner_not_registered", "Вы не зарегистрированы в партнёрской программе");
  }
  if (partner.status !== "active") {
    throw problem(
      403,
      "partner_not_approved",
      partner.status === "pending_review"
        ? "Ваша заявка партнёра находится на рассмотрении. Выпуск API-ключей и создание приложений станет доступно после одобрения."
        : `Создание приложений недоступно в статусе «${partner.status}»`
    );
  }

  if (!appId || !/^[a-z0-9]+(\.[a-z0-9-]+)+$/.test(appId)) {
    throw problem(400, "invalid_app_id", "Идентификатор приложения должен быть в формате обратного DNS (например: com.partner.myapp)");
  }

  if (!name || typeof name !== "string" || !name.trim()) {
    throw problem(400, "invalid_name", "Укажите название приложения");
  }

  const existing = await db.get("SELECT id FROM platform_extensions WHERE id = ?", [appId]);
  if (existing) {
    throw problem(409, "app_already_exists", `Приложение с идентификатором «${appId}» уже зарегистрировано`);
  }

  // Валидация базового манифеста
  const baseManifest = {
    id: appId,
    name: name.trim(),
    description: description.trim(),
    version,
    permissions: scopes,
    declarations: {},
  };

  const validation = validateExtensionManifest(baseManifest);
  if (!validation.valid) {
    throw problem(400, "invalid_manifest", `Ошибка манифеста: ${validation.errors.join("; ")}`);
  }

  // Генерация OAuth 2.0 Client Credentials
  const rawSecret = `hsec_${crypto.randomBytes(24).toString("hex")}`;
  const salt = await bcrypt.genSalt(10);
  const secretHash = await bcrypt.hash(rawSecret, salt);

  // Создаем OAuth client
  await db.run(
    `INSERT INTO oauth_clients (client_id, client_secret_hash, name, redirect_uris_json, allowed_scopes_json, is_trusted, is_active)
     VALUES (?, ?, ?, ?, ?, 0, 1)`,
    [
      appId,
      secretHash,
      name.trim(),
      JSON.stringify(redirectUris || []),
      JSON.stringify(scopes || []),
    ]
  );

  // Создаем platform_extension
  await db.run(
    `INSERT INTO platform_extensions (
       id, name, description, version, manifest_json, is_official, review_status, owner_account_id
     ) VALUES (?, ?, ?, ?, ?, 0, 'in_review', ?)`,
    [
      appId,
      name.trim(),
      description.trim(),
      version,
      JSON.stringify(baseManifest),
      accountId,
    ]
  );

  // Создаем начальную версию в platform_extension_versions
  await db.run(
    `INSERT INTO platform_extension_versions (
       extension_id, version, manifest_json, review_status
     ) VALUES (?, ?, ?, 'in_review')`,
    [appId, version, JSON.stringify(baseManifest)]
  );

  return {
    appId,
    name: name.trim(),
    version,
    reviewStatus: "in_review",
    oauthClientId: appId,
    // Секрет возвращается только ОДИН раз при создании!
    oauthClientSecret: rawSecret,
    redirectUris,
    scopes,
  };
}

/**
 * Атрибуция регистрации клиники по реферальному промокоду
 */
export async function attributeClinicReferral(db, { clinicId, referralCode }) {
  if (!referralCode || typeof referralCode !== "string" || !referralCode.trim()) {
    return null;
  }

  const cleanCode = referralCode.trim().toLowerCase();
  const partner = await db.get(
    "SELECT id, referral_code, status FROM platform_partners WHERE referral_code = ? AND status = 'active'",
    [cleanCode]
  );

  if (!partner) {
    return null;
  }

  const existingRef = await db.get(
    "SELECT id FROM platform_partner_referrals WHERE clinic_id = ?",
    [clinicId]
  );

  if (existingRef) {
    return null; // Клиника уже атрибутирована
  }

  await db.run(
    `INSERT INTO platform_partner_referrals (partner_id, clinic_id, referral_code, status)
     VALUES (?, ?, ?, 'registered')`,
    [partner.id, clinicId, partner.referral_code]
  );

  await db.run("UPDATE clinics SET referral_code = ? WHERE id = ?", [partner.referral_code, clinicId]);

  return { partnerId: partner.id, clinicId, referralCode: partner.referral_code };
}

/**
 * Автоматическое начисление партнерского вознаграждения при успешной оплате подписки
 */
export async function processPartnerRewardForPayment(db, { payment, invoice }) {
  if (!payment || !invoice) return null;

  const referral = await db.get(
    "SELECT * FROM platform_partner_referrals WHERE clinic_id = ?",
    [payment.clinic_id]
  );

  if (!referral) return null; // Оплата не по реферальной программе

  const partner = await db.get("SELECT * FROM platform_partners WHERE id = ?", [referral.partner_id]);
  if (!partner || partner.status !== "active") return null;

  const amountRub = Number(payment.amount_rub) || 0;
  if (amountRub <= 0) return null;

  const rate = partner.commission_rate || 0.20;
  const rewardRub = Math.round(amountRub * rate * 100) / 100;

  // Запись в журнал начислений
  const result = await db.run(
    `INSERT INTO platform_partner_rewards (
       partner_id, clinic_id, payment_id, invoice_id, payment_amount_rub, reward_rate, reward_amount_rub, status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'accrued')`,
    [
      partner.id,
      payment.clinic_id,
      payment.id,
      invoice.id,
      amountRub,
      rate,
      rewardRub,
    ]
  );

  // Обновление баланса партнёра
  await db.run(
    `UPDATE platform_partners
     SET balance_rub = balance_rub + ?,
         total_earned_rub = total_earned_rub + ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [rewardRub, rewardRub, partner.id]
  );

  // Обновление статуса реферала на 'subscribed'
  await db.run(
    "UPDATE platform_partner_referrals SET status = 'subscribed' WHERE id = ?",
    [referral.id]
  );

  return {
    rewardId: result.lastID,
    partnerId: partner.id,
    rewardRub,
    rate,
  };
}

/**
 * Запрос на вывод партнерского вознаграждения
 */
export async function requestPartnerPayout(db, { accountId, amountRub, payoutDetails = null }) {
  const partner = await db.get("SELECT * FROM platform_partners WHERE account_id = ?", [accountId]);
  if (!partner) {
    throw problem(404, "partner_not_found", "Профиль партнёра не найден");
  }

  if (partner.status !== "active") {
    throw problem(403, "partner_not_active", `Заказ выплат доступен только для верифицированных партнёров. Текущий статус: «${partner.status}»`);
  }

  const amt = Number(amountRub);
  if (isNaN(amt) || amt < 1000) {
    throw problem(400, "invalid_amount", "Минимальная сумма заявки на вывод — 1 000 руб.");
  }

  if (amt > partner.balance_rub) {
    throw problem(400, "insufficient_balance", `Недостаточно средств на балансе. Доступно: ${partner.balance_rub} руб.`);
  }

  const detailsToUse = payoutDetails || JSON.parse(partner.payout_details_json || "{}");
  if (!detailsToUse || !Object.keys(detailsToUse).length) {
    throw problem(400, "missing_payout_details", "Укажите платежные реквизиты (банк, БИК, расчетный счет или номер карты)");
  }

  const result = await db.run(
    `INSERT INTO platform_partner_payout_requests (
       partner_id, amount_rub, status, payout_details_json
     ) VALUES (?, ?, 'pending', ?)`,
    [partner.id, amt, JSON.stringify(detailsToUse)]
  );

  // Замораживаем баланс партнёра
  await db.run(
    "UPDATE platform_partners SET balance_rub = balance_rub - ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
    [amt, partner.id]
  );

  return {
    payoutRequestId: result.lastID,
    amountRub: amt,
    status: "pending",
  };
}

/**
 * Список привлечённых клиник партнёра
 */
export async function listPartnerReferrals(db, accountId) {
  const partner = await db.get("SELECT id FROM platform_partners WHERE account_id = ?", [accountId]);
  if (!partner) return [];

  const rows = await db.all(
    `SELECT 
       r.id, r.clinic_id, r.referral_code, r.status, r.attributed_at,
       c.name as clinic_name, c.city as clinic_city,
       COALESCE(SUM(rew.reward_amount_rub), 0.0) as total_reward_rub
     FROM platform_partner_referrals r
     JOIN clinics c ON c.id = r.clinic_id
     LEFT JOIN platform_partner_rewards rew ON rew.clinic_id = r.clinic_id AND rew.partner_id = r.partner_id AND rew.status != 'cancelled'
     WHERE r.partner_id = ?
     GROUP BY r.id
     ORDER BY r.attributed_at DESC`,
    [partner.id]
  );

  return rows.map((r) => ({
    id: r.id,
    clinicId: r.clinic_id,
    clinicName: r.clinic_name,
    clinicCity: r.clinic_city,
    referralCode: r.referral_code,
    status: r.status,
    attributedAt: r.attributed_at,
    totalRewardRub: Number(r.total_reward_rub || 0),
  }));
}

/**
 * Административный список всех заявок на вывод (бэкофис)
 */
export async function listAdminPayoutRequests(db) {
  const rows = await db.all(
    `SELECT 
       pr.*, p.company_name, p.payout_inn, p.contact_phone, a.email as partner_email
     FROM platform_partner_payout_requests pr
     JOIN platform_partners p ON p.id = pr.partner_id
     JOIN accounts a ON a.id = p.account_id
     ORDER BY pr.requested_at DESC`
  );

  return rows.map((r) => {
    let details = {};
    try {
      details = JSON.parse(r.payout_details_json || "{}");
    } catch {
      details = {};
    }
    return {
      id: r.id,
      partnerId: r.partner_id,
      companyName: r.company_name,
      partnerEmail: r.partner_email,
      contactPhone: r.contact_phone,
      payoutInn: r.payout_inn,
      amountRub: r.amount_rub,
      status: r.status,
      payoutDetails: details,
      adminNotes: r.admin_notes,
      requestedAt: r.requested_at,
      processedAt: r.processed_at,
    };
  });
}

/**
 * Обработка заявки на вывод администратором (одобрение или отклонение с возвратом на баланс)
 */
export async function processAdminPayoutRequest(db, {
  payoutId,
  action, // 'approve' | 'reject'
  adminNotes = "",
  adminAccountId = null,
}) {
  const req = await db.get("SELECT * FROM platform_partner_payout_requests WHERE id = ?", [payoutId]);
  if (!req) {
    throw problem(404, "payout_not_found", "Заявка на вывод не найдена");
  }

  if (req.status !== "pending") {
    throw problem(400, "already_processed", `Заявка уже обработана со статусом «${req.status}»`);
  }

  if (action === "approve") {
    await db.run(
      `UPDATE platform_partner_payout_requests
       SET status = 'paid', admin_notes = ?, processed_at = CURRENT_TIMESTAMP, processed_by_account_id = ?
       WHERE id = ?`,
      [adminNotes, adminAccountId, payoutId]
    );
    return { payoutId, status: "paid" };
  } else if (action === "reject") {
    // Отклоняем и возвращаем средства на баланс партнёра
    await db.run(
      `UPDATE platform_partner_payout_requests
       SET status = 'rejected', admin_notes = ?, processed_at = CURRENT_TIMESTAMP, processed_by_account_id = ?
       WHERE id = ?`,
      [adminNotes, adminAccountId, payoutId]
    );

    await db.run(
      "UPDATE platform_partners SET balance_rub = balance_rub + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [req.amount_rub, req.partner_id]
    );

    return { payoutId, status: "rejected", refundedBalance: req.amount_rub };
  } else {
    throw problem(400, "invalid_action", "Действие должно быть 'approve' или 'reject'");
  }
}

/**
 * Административный список всех партнёров и кандидатов на модерацию (бэкофис)
 */
export async function listAdminPartnerApplications(db) {
  const rows = await db.all(
    `SELECT 
       p.*, a.email as partner_email, a.name as account_name,
       COUNT(DISTINCT r.clinic_id) as total_referrals,
       COUNT(DISTINCT CASE WHEN r.status = 'subscribed' THEN r.clinic_id END) as active_paying_clinics
     FROM platform_partners p
     JOIN accounts a ON a.id = p.account_id
     LEFT JOIN platform_partner_referrals r ON r.partner_id = p.id
     GROUP BY p.id
     ORDER BY 
       CASE p.status 
         WHEN 'pending_review' THEN 1 
         WHEN 'active' THEN 2 
         WHEN 'suspended' THEN 3 
         ELSE 4 
       END,
       p.created_at DESC`
  );

  return rows.map((r) => {
    let details = {};
    try {
      details = JSON.parse(r.payout_details_json || "{}");
    } catch {
      details = {};
    }
    return {
      id: r.id,
      accountId: r.account_id,
      companyName: r.company_name,
      partnerType: r.partner_type,
      contactPhone: r.contact_phone,
      contactMessenger: r.contact_messenger,
      websiteUrl: r.website_url,
      integrationGoals: r.integration_goals,
      partnerEmail: r.partner_email,
      accountName: r.account_name,
      payoutInn: r.payout_inn,
      commissionRate: r.commission_rate,
      commissionPercent: Math.round(r.commission_rate * 100),
      referralCode: r.referral_code,
      balanceRub: r.balance_rub,
      totalEarnedRub: r.total_earned_rub,
      status: r.status,
      rejectionReason: r.rejection_reason,
      reviewedAt: r.reviewed_at,
      payoutDetails: details,
      totalReferrals: Number(r.total_referrals || 0),
      activePayingClinics: Number(r.active_paying_clinics || 0),
      createdAt: r.created_at,
    };
  });
}

/**
 * Одобрение заявки партнёра администратором
 */
export async function approveAdminPartnerApplication(db, {
  partnerId,
  commissionPercent = 20,
  adminAccountId = null,
}) {
  const partner = await db.get("SELECT * FROM platform_partners WHERE id = ?", [partnerId]);
  if (!partner) {
    throw problem(404, "partner_not_found", "Партнёр не найден");
  }

  const rate = Math.max(0.05, Math.min(0.50, Number(commissionPercent) / 100)) || 0.20;

  await db.run(
    `UPDATE platform_partners
     SET status = 'active', commission_rate = ?, rejection_reason = NULL,
         reviewed_at = CURRENT_TIMESTAMP, reviewed_by_account_id = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [rate, adminAccountId, partnerId]
  );

  return { partnerId, status: "active", commissionRate: rate };
}

/**
 * Отклонение заявки партнёра администратором
 */
export async function rejectAdminPartnerApplication(db, {
  partnerId,
  reason = "",
  adminAccountId = null,
}) {
  const partner = await db.get("SELECT * FROM platform_partners WHERE id = ?", [partnerId]);
  if (!partner) {
    throw problem(404, "partner_not_found", "Партнёр не найден");
  }

  const cleanReason = String(reason || "").trim() || "Заявка отклонена службой безопасности платформы";

  await db.run(
    `UPDATE platform_partners
     SET status = 'rejected', rejection_reason = ?,
         reviewed_at = CURRENT_TIMESTAMP, reviewed_by_account_id = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [cleanReason, adminAccountId, partnerId]
  );

  return { partnerId, status: "rejected", reason: cleanReason };
}

/**
 * Блокировка/приостановка партнёра администратором
 */
export async function suspendAdminPartner(db, {
  partnerId,
  reason = "",
  adminAccountId = null,
}) {
  const partner = await db.get("SELECT * FROM platform_partners WHERE id = ?", [partnerId]);
  if (!partner) {
    throw problem(404, "partner_not_found", "Партнёр не найден");
  }

  await db.run(
    `UPDATE platform_partners
     SET status = 'suspended', rejection_reason = ?,
         reviewed_at = CURRENT_TIMESTAMP, reviewed_by_account_id = ?, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [reason.trim() || "Партнёрский профиль заблокирован администратором", adminAccountId, partnerId]
  );

  // Деактивируем все OAuth-клиенты данного разработчика
  // (в oauth_clients нет колонки updated_at — обновляем только is_active)
  await db.run(
    `UPDATE oauth_clients
     SET is_active = 0
     WHERE client_id IN (SELECT id FROM platform_extensions WHERE owner_account_id = ?)`,
    [partner.account_id]
  );

  return { partnerId, status: "suspended" };
}
