import bcrypt from "bcryptjs";
import {
  getPartnerProfile,
  registerPartner,
  updatePartnerProfile,
  listDeveloperApps,
  createDeveloperApp,
  requestPartnerPayout,
  listPartnerReferrals,
  listAdminPayoutRequests,
  processAdminPayoutRequest,
  listAdminPartnerApplications,
  approveAdminPartnerApplication,
  rejectAdminPartnerApplication,
  suspendAdminPartner,
} from "./partner-service.js";

function route(handler) {
  return async (req, res, next) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (error?.status && error?.code) {
        return res.status(error.status).json({ error: error.message, code: error.code });
      }
      next(error);
    }
  };
}

export function registerPartnerRoutes({
  app,
  db,
  requireSession,
  requireClinicUser,
  requireSuperAdmin,
  createSession,
  setSessionCookie,
}) {
  const adminGuard = requireSuperAdmin || requireClinicUser;

  // 0. Публичная подача заявки в партнёрскую программу
  app.post(
    "/api/partner/apply-public",
    route(async (req, res) => {
      const {
        email,
        password,
        companyName,
        contactPhone,
        contactMessenger,
        websiteUrl,
        integrationGoals,
        partnerType = "developer",
      } = req.body || {};

      const cleanEmail = String(email || "").trim().toLowerCase();
      const cleanPassword = String(password || "").trim();
      const cleanCompanyName = String(companyName || "").trim();
      const cleanPhone = String(contactPhone || "").trim();
      const cleanMessenger = String(contactMessenger || "").trim();
      const cleanWebsite = String(websiteUrl || "").trim();
      const cleanGoals = String(integrationGoals || "").trim();

      if (!cleanEmail || !cleanEmail.includes("@")) {
        return res.status(400).json({ error: "Укажите корректный контактный email", code: "invalid_email" });
      }
      if (!cleanPassword || cleanPassword.length < 6) {
        return res.status(400).json({ error: "Пароль должен содержать минимум 6 символов", code: "invalid_password" });
      }
      if (!cleanCompanyName) {
        return res.status(400).json({ error: "Укажите название компании или имя разработчика", code: "invalid_company_name" });
      }
      if (!cleanPhone) {
        return res.status(400).json({ error: "Укажите контактный номер телефона", code: "invalid_phone" });
      }
      if (!cleanMessenger) {
        return res.status(400).json({ error: "Укажите Telegram или VK для оперативной связи", code: "invalid_messenger" });
      }
      if (!cleanGoals) {
        return res.status(400).json({ error: "Опишите планируемые интеграции или сценарии использования API", code: "invalid_goals" });
      }

      // Проверка на существующий аккаунт (Zero 500 on constraints)
      const existingAccount = await db.get(
        "SELECT id FROM accounts WHERE lower(email) = ? OR lower(username) = ?",
        [cleanEmail, cleanEmail]
      );
      if (existingAccount) {
        return res.status(409).json({
          error: "Пользователь с таким email уже зарегистрирован. Пожалуйста, войдите в кабинет для подачи заявки.",
          code: "account_exists",
        });
      }

      // Хешируем пароль и создаем аккаунт
      const passwordHash = await bcrypt.hash(cleanPassword, 12);
      const insertResult = await db.run(
        "INSERT INTO accounts (username, email, phone, password_hash, name) VALUES (?, ?, ?, ?, ?)",
        [cleanEmail, cleanEmail, cleanPhone, passwordHash, cleanCompanyName]
      );
      const accountId = insertResult.lastID;

      // Регистрируем партнёра в статусе pending_review
      const profile = await registerPartner(db, {
        accountId,
        companyName: cleanCompanyName,
        partnerType,
        contactPhone: cleanPhone,
        contactMessenger: cleanMessenger,
        websiteUrl: cleanWebsite,
        integrationGoals: cleanGoals,
      });

      // Если переданы функции сессии — сразу авторизуем пользователя
      if (typeof createSession === "function" && typeof setSessionCookie === "function") {
        const token = await createSession(accountId, null);
        setSessionCookie(res, token);
      }

      res.status(201).json({
        success: true,
        profile,
        message: "Заявка успешно принята на рассмотрение",
      });
    })
  );

  // 1. Профиль партнёра текущего авторизованного пользователя
  app.get(
    "/api/partner/profile",
    requireSession,
    route(async (req, res) => {
      const accountId = req.currentUser.account_id;
      const profile = await getPartnerProfile(db, accountId);
      res.json({ profile });
    })
  );

  // 2. Регистрация заявки в партнёрской программе
  app.post(
    "/api/partner/register",
    requireSession,
    route(async (req, res) => {
      const accountId = req.currentUser.account_id;
      const {
        companyName,
        partnerType,
        contactPhone,
        contactMessenger,
        websiteUrl,
        integrationGoals,
        payoutInn,
        payoutDetails,
        customReferralCode,
      } = req.body || {};

      const profile = await registerPartner(db, {
        accountId,
        companyName,
        partnerType,
        contactPhone,
        contactMessenger,
        websiteUrl,
        integrationGoals,
        payoutInn,
        payoutDetails,
        customReferralCode,
      });

      res.status(201).json({ profile });
    })
  );

  // 2.1. Обновление профиля партнёра (контакты, реквизиты, промокод; статус не меняется)
  app.patch(
    "/api/partner/profile",
    requireSession,
    route(async (req, res) => {
      const accountId = req.currentUser.account_id;
      const {
        companyName,
        contactPhone,
        contactMessenger,
        websiteUrl,
        integrationGoals,
        payoutInn,
        payoutDetails,
        customReferralCode,
      } = req.body || {};

      const profile = await updatePartnerProfile(db, {
        accountId,
        companyName,
        contactPhone,
        contactMessenger,
        websiteUrl,
        integrationGoals,
        payoutInn,
        payoutDetails,
        customReferralCode,
      });

      res.json({ profile });
    })
  );

  // 3. Список приложений разработчика
  app.get(
    "/api/partner/apps",
    requireSession,
    route(async (req, res) => {
      const accountId = req.currentUser.account_id;
      const apps = await listDeveloperApps(db, accountId);
      res.json({ apps });
    })
  );

  // 4. Регистрация нового приложения разработчика (+ выпуск OAuth Client ID / Secret)
  app.post(
    "/api/partner/apps",
    requireSession,
    route(async (req, res) => {
      const accountId = req.currentUser.account_id;
      const {
        appId,
        name,
        description,
        version,
        redirectUris,
        scopes,
      } = req.body || {};

      const appData = await createDeveloperApp(db, {
        accountId,
        appId,
        name,
        description,
        version,
        redirectUris,
        scopes,
      });

      res.status(201).json(appData);
    })
  );

  // 5. Список привлечённых клиник партнёра
  app.get(
    "/api/partner/referrals",
    requireSession,
    route(async (req, res) => {
      const accountId = req.currentUser.account_id;
      const referrals = await listPartnerReferrals(db, accountId);
      res.json({ referrals });
    })
  );

  // 6. Заявка на вывод средств (вознаграждения)
  app.post(
    "/api/partner/payouts",
    requireSession,
    route(async (req, res) => {
      const accountId = req.currentUser.account_id;
      const { amountRub, payoutDetails } = req.body || {};

      const result = await requestPartnerPayout(db, {
        accountId,
        amountRub,
        payoutDetails,
      });

      res.status(201).json(result);
    })
  );

  // 7. [Бэкофис] Список всех заявок на вывод средств
  app.get(
    "/api/admin/partners/payouts",
    ...adminGuard,
    route(async (req, res) => {
      const payouts = await listAdminPayoutRequests(db);
      res.json({ payouts });
    })
  );

  // 8. [Бэкофис] Обработка заявки на вывод (одобрение или отклонение)
  app.post(
    "/api/admin/partners/payouts/:id/process",
    ...adminGuard,
    route(async (req, res) => {
      const payoutId = req.params.id;
      const { action, adminNotes } = req.body || {};

      const result = await processAdminPayoutRequest(db, {
        payoutId,
        action,
        adminNotes,
        adminAccountId: req.currentUser.account_id,
      });

      res.json(result);
    })
  );

  // 9. [Бэкофис] Список всех партнёров и заявок на регистрацию
  app.get(
    "/api/admin/partners/applications",
    ...adminGuard,
    route(async (req, res) => {
      const applications = await listAdminPartnerApplications(db);
      res.json({ applications });
    })
  );

  // 10. [Бэкофис] Одобрение заявки кандидата
  app.post(
    "/api/admin/partners/applications/:id/approve",
    ...adminGuard,
    route(async (req, res) => {
      const partnerId = req.params.id;
      const { commissionPercent } = req.body || {};

      const result = await approveAdminPartnerApplication(db, {
        partnerId,
        commissionPercent,
        adminAccountId: req.currentUser.account_id,
      });

      res.json(result);
    })
  );

  // 11. [Бэкофис] Отклонение заявки кандидата
  app.post(
    "/api/admin/partners/applications/:id/reject",
    ...adminGuard,
    route(async (req, res) => {
      const partnerId = req.params.id;
      const { reason } = req.body || {};

      const result = await rejectAdminPartnerApplication(db, {
        partnerId,
        reason,
        adminAccountId: req.currentUser.account_id,
      });

      res.json(result);
    })
  );

  // 12. [Бэкофис] Блокировка/приостановка партнёра
  app.post(
    "/api/admin/partners/:id/suspend",
    ...adminGuard,
    route(async (req, res) => {
      const partnerId = req.params.id;
      const { reason } = req.body || {};

      const result = await suspendAdminPartner(db, {
        partnerId,
        reason,
        adminAccountId: req.currentUser.account_id,
      });

      res.json(result);
    })
  );
}
