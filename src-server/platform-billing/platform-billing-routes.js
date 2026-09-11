import {
  getPlans,
  getClinicSubscription,
  getClinicInvoices,
  createSubscriptionInvoice,
  processSubscriptionPayment,
  refundSubscriptionPayment,
  checkClinicLimit,
  grantClinicTrust,
  getClinicTrustHistory,
  changeClinicPlan,
  getClinicPlanHistory,
  getClinicsOnPlan,
  getSubscriptionInvoicePdf,
  getSubscriptionActPdf,
  confirmBankTransferPayment,
  initiateCheckoutForInvoice,
} from "./platform-subscription-service.js";
import {
  listNpdReceipts,
  registerNpdReceipt,
  cancelNpdReceipt,
  getNpdTaxSummary,
} from "./npd-receipt-service.js";
import {
  listSubscriptions,
  getSubscriptionDetail,
  listInvoicesAdmin,
  listPaymentsAdmin,
  getUsageAdmin,
  getBillingOverviewMetrics,
  createPlanAdminStrict,
  updatePlanAdminStrict,
  deactivatePlanAdminStrict,
  restorePlanAdminStrict,
  restartClinicTrialAdmin,
  extendClinicSubscriptionAdmin,
  changeClinicPlanAdmin,
  refundClinicPaymentAdmin,
} from "./platform-admin-service.js";
import { generateSubscriptionOfferPdf } from "../documents/tax-docs.js";
import { getOfferContractText } from "../documents/offer-text.js";
import { isYooKassaIp } from "../payments/yookassa.js";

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

export function registerPlatformBillingRoutes({
  app,
  db,
  requireClinicUser,
  requirePermission: _requirePermission,
  requireSuperAdmin,
  requireSupportL2,
  requirePlatformStaff,
}) {
  const staffGuard = Array.isArray(requirePlatformStaff) ? requirePlatformStaff : [requirePlatformStaff];
  const supportGuard = Array.isArray(requireSupportL2) ? requireSupportL2 : [requireSupportL2];
  const adminGuard = Array.isArray(requireSuperAdmin) ? requireSuperAdmin : [requireSuperAdmin];

  // 1. Публичный список доступных тарифов (для лендинга, сайта и калькулятора)
  app.get(
    "/api/platform/plans",
    route(async (req, res) => {
      const plans = await getPlans(db);
      res.json({ plans });
    })
  );

function getActor(req) {
  return {
    accountId: req.currentUser?.account_id || req.currentUser?.accountId || null,
    membershipId: req.currentUser?.id || req.currentUser?.membershipId || null,
    name: req.currentUser?.name || req.currentUser?.email || "Администратор",
    email: req.currentUser?.email || "",
  };
}

  // 1.1 Административный список ВСЕХ тарифов платформы (включая скрытые и архивные)
  app.get(
    "/api/admin/billing/plans",
    ...staffGuard,
    route(async (req, res) => {
      const plans = await getPlans(db, { includeAll: true });
      res.json({ plans });
    })
  );

  // 1.2 Создание нового тарифа с жесткой валидацией лимитов и цен (Super Admin)
  app.post(
    "/api/admin/billing/plans",
    ...adminGuard,
    route(async (req, res) => {
      const plan = await createPlanAdminStrict(db, req.body || {}, getActor(req));
      res.status(201).json({ success: true, plan });
    })
  );

  // 1.3 Редактирование существующего тарифа (Super Admin)
  const updatePlanHandler = route(async (req, res) => {
    const plan = await updatePlanAdminStrict(db, req.params.code, req.body || {}, getActor(req));
    res.json({ success: true, plan });
  });
  app.patch("/api/admin/billing/plans/:code", ...adminGuard, updatePlanHandler);
  app.put("/api/admin/billing/plans/:code", ...adminGuard, updatePlanHandler);

  // 1.4 Деактивация тарифа с проверкой занятости клиниками (409 Conflict при активных тенантах)
  app.post(
    "/api/admin/billing/plans/:code/deactivate",
    ...adminGuard,
    route(async (req, res) => {
      const result = await deactivatePlanAdminStrict(db, req.params.code, getActor(req));
      res.json(result);
    })
  );

  // 1.4.1 Восстановление деактивированного тарифа (Super Admin)
  app.post(
    "/api/admin/billing/plans/:code/restore",
    ...adminGuard,
    route(async (req, res) => {
      const result = await restorePlanAdminStrict(db, req.params.code, getActor(req));
      res.json(result);
    })
  );

  // 1.4.2 Обратная совместимость: legacy archive
  app.post(
    "/api/admin/billing/plans/:code/archive",
    ...adminGuard,
    route(async (req, res) => {
      const result = await deactivatePlanAdminStrict(db, req.params.code, getActor(req));
      res.json(result);
    })
  );

  // 1.5 Список клиник на конкретном тарифе
  app.get(
    "/api/admin/billing/plans/:code/clinics",
    ...staffGuard,
    route(async (req, res) => {
      const clinics = await getClinicsOnPlan(db, req.params.code);
      res.json({ clinics });
    })
  );

  // D6.1.1: Платформенный реестр подписок всех клиник
  app.get(
    "/api/admin/billing/subscriptions",
    ...supportGuard,
    route(async (req, res) => {
      const result = await listSubscriptions(db, req.query);
      res.json(result);
    })
  );

  // D6.1.1: Детальная информация по подписке клиники для бэкофиса
  app.get(
    "/api/admin/billing/subscriptions/:clinicId",
    ...supportGuard,
    route(async (req, res) => {
      const result = await getSubscriptionDetail(db, req.params.clinicId);
      res.json(result);
    })
  );

  // D6.1.1: Общий реестр выставленных счетов
  app.get(
    "/api/admin/billing/invoices",
    ...supportGuard,
    route(async (req, res) => {
      const result = await listInvoicesAdmin(db, req.query);
      res.json(result);
    })
  );

  // D6.1.1: Реестр фактических платежей (idempotency_key скрыт, provider_payment_id только для super_admin)
  app.get(
    "/api/admin/billing/payments",
    ...supportGuard,
    route(async (req, res) => {
      const isSuperAdmin = req.currentUser?.role === "super_admin";
      const result = await listPaymentsAdmin(db, { ...req.query, isSuperAdmin });
      res.json(result);
    })
  );

  // D6.1.1: Использование ресурсов клиники (usage vs limits)
  app.get(
    "/api/admin/billing/usage",
    ...supportGuard,
    route(async (req, res) => {
      if (!req.query.clinicId) {
        return res.status(400).json({ error: "Параметр clinicId обязателен", code: "missing_clinic_id" });
      }
      const result = await getUsageAdmin(db, req.query.clinicId);
      res.json(result);
    })
  );

  // D6.1.4: Финансовые KPI сводки платформы (MRR/ARR/триалы/просрочки)
  app.get(
    "/api/admin/billing/overview-metrics",
    ...supportGuard,
    route(async (req, res) => {
      const result = await getBillingOverviewMetrics(db);
      res.json(result);
    })
  );

  // D6.1.5: Перезапуск пробного периода клиники (Super Admin)
  app.post(
    "/api/admin/billing/subscriptions/:clinicId/trial",
    ...adminGuard,
    route(async (req, res) => {
      const result = await restartClinicTrialAdmin(db, {
        clinicId: req.params.clinicId,
        days: req.body?.days,
        actor: getActor(req),
      });
      res.json(result);
    })
  );

  // D6.1.5: Продление текущей подписки клиники (Super Admin)
  app.post(
    "/api/admin/billing/subscriptions/:clinicId/extend",
    ...adminGuard,
    route(async (req, res) => {
      const result = await extendClinicSubscriptionAdmin(db, {
        clinicId: req.params.clinicId,
        days: req.body?.days,
        reason: req.body?.reason,
        actor: getActor(req),
      });
      res.json(result);
    })
  );

  // D6.1.5: Принудительная смена тарифа клиники с обоснованием (Super Admin)
  app.post(
    "/api/admin/billing/subscriptions/:clinicId/plan",
    ...adminGuard,
    route(async (req, res) => {
      const result = await changeClinicPlanAdmin(db, {
        clinicId: req.params.clinicId,
        planCode: req.body?.planCode,
        reason: req.body?.reason,
        actor: getActor(req),
      });
      res.json(result);
    })
  );

  // D6.1.5: Возврат платежа клиники (Super Admin)
  app.post(
    "/api/admin/billing/subscriptions/:clinicId/refund",
    ...adminGuard,
    route(async (req, res) => {
      const result = await refundClinicPaymentAdmin(db, {
        paymentId: req.body?.paymentId,
        reason: req.body?.reason,
        actor: getActor(req),
      });
      res.json(result);
    })
  );

  // 1.6 Выдача обещанного платежа (траста) клинике (Super Admin + Support L2/L3)
  app.post(
    "/api/admin/billing/clinics/:clinicId/trust",
    ...supportGuard,
    route(async (req, res) => {
      const { days, comment } = req.body || {};
      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
        name: req.currentUser.name || req.currentUser.email,
        email: req.currentUser.email,
      };

      const result = await grantClinicTrust(db, {
        clinicId: req.params.clinicId,
        days,
        comment,
        actor,
      });

      res.status(201).json(result);
    })
  );

  // 1.7 История выдачи траста клинике
  app.get(
    "/api/admin/billing/clinics/:clinicId/trust-history",
    ...staffGuard,
    route(async (req, res) => {
      const history = await getClinicTrustHistory(db, req.params.clinicId);
      res.json({ history });
    })
  );

  // 1.8 Принудительный перевод клиники на другой тариф (Super Admin + Support L2/L3)
  app.post(
    "/api/admin/billing/clinics/:clinicId/change-plan",
    ...supportGuard,
    route(async (req, res) => {
      const { planCode, reason, migrationPolicy } = req.body || {};
      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
        name: req.currentUser.name || req.currentUser.email,
        email: req.currentUser.email,
      };

      const result = await changeClinicPlan(db, {
        clinicId: req.params.clinicId,
        planCode,
        reason,
        migrationPolicy,
        actor,
      });

      res.json(result);
    })
  );

  // 1.9 История смены тарифов клиники
  app.get(
    "/api/admin/billing/clinics/:clinicId/plan-history",
    ...staffGuard,
    route(async (req, res) => {
      const history = await getClinicPlanHistory(db, req.params.clinicId);
      res.json({ history });
    })
  );

  // 2. Текущее состояние подписки и использование квот клиники
  app.get(
    "/api/platform/subscription",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const subscription = await getClinicSubscription(db, clinicId);
      const allPlans = await getPlans(db);
      res.json({
        subscription,
        availablePlans: allPlans,
      });
    })
  );

  // 2.1 История счетов клиники
  app.get(
    "/api/platform/subscription/invoices",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const invoices = await getClinicInvoices(db, clinicId);
      res.json({ invoices });
    })
  );

  // 2.2 Скачивание счёта на оплату подписки в PDF (D6.8.3)
  app.get(
    "/api/platform/subscription/invoices/:id/pdf",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const invoiceId = req.params.id;

      const pdfBuffer = await getSubscriptionInvoicePdf(db, {
        invoiceId,
        clinicId,
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="invoice-${invoiceId}.pdf"`);
      res.send(pdfBuffer);
    })
  );

  // 2.2.1 Скачивание акта об оказании услуг в PDF (D6.8.4)
  app.get(
    "/api/platform/subscription/invoices/:id/act",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const invoiceId = req.params.id;

      const pdfBuffer = await getSubscriptionActPdf(db, {
        invoiceId,
        clinicId,
      });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="act-${invoiceId}.pdf"`);
      res.send(pdfBuffer);
    })
  );

  // 2.2.2 Публичный текст лицензионной оферты Heew CRM (JSON) (D6.8.4)
  app.get(
    "/api/platform/documents/offer",
    route(async (req, res) => {
      const settingsRows = await db.all(
        "SELECT key, value FROM settings WHERE key LIKE 'platform_tax_%' OR key LIKE 'taxpayer_%'"
      );
      const platformSettings = {};
      for (const row of settingsRows) {
        platformSettings[row.key] = row.value;
      }
      const offer = getOfferContractText(platformSettings);
      res.json({ offer });
    })
  );

  // 2.2.3 Скачивание официальной лицензионной оферты Heew CRM в PDF (D6.8.4)
  app.get(
    "/api/platform/documents/offer/pdf",
    route(async (req, res) => {
      const settingsRows = await db.all(
        "SELECT key, value FROM settings WHERE key LIKE 'platform_tax_%' OR key LIKE 'taxpayer_%'"
      );
      const platformSettings = {};
      for (const row of settingsRows) {
        platformSettings[row.key] = row.value;
      }
      const pdfBuffer = await generateSubscriptionOfferPdf({ platformSettings });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", 'inline; filename="heew-saas-offer.pdf"');
      res.send(pdfBuffer);
    })
  );

  // 2.3 Ручное подтверждение оплаты по счёту (bank_transfer) (D6.8.3)
  // В продакшне — только super_admin; в песочнице/dev — доступно клинике для тестирования
  app.post(
    "/api/platform/subscription/invoices/:id/confirm-payment",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const invoiceId = req.params.id;
      const isSuperAdmin = req.currentUser.role === "super_admin";

      if (process.env.NODE_ENV === "production" && !isSuperAdmin) {
        return res.status(403).json({
          error: "Подтверждение безналичных платежей на проде доступно только администратору платформы",
          code: "super_admin_required",
        });
      }

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await confirmBankTransferPayment(db, {
        invoiceId,
        clinicId: isSuperAdmin ? null : clinicId,
        actor,
        note: req.body?.note || "Ручное подтверждение поступления средств на расчётный счёт",
      });

      res.json(result);
    })
  );

  // 2.4 Инициация оплаты по существующему счёту (получение ссылки ЮKassa)
  app.post(
    "/api/platform/subscription/invoices/:id/checkout",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const invoiceId = req.params.id;

      const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
      const host = req.headers["x-forwarded-host"] || req.headers.host || "heew.ru";
      const returnUrl = `${proto}://${host}/settings/subscription`;

      const result = await initiateCheckoutForInvoice(db, {
        invoiceId,
        clinicId,
        returnUrl,
        accountId: req.currentUser.account_id,
        actor: {
          accountId: req.currentUser.account_id,
          membershipId: req.currentUser.id,
        },
      });

      res.json(result);
    })
  );

  // 3. Выставление счета на оплату подписки (продление или смена тарифа)
  app.post(
    "/api/platform/subscription/invoice",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const { planCode, billingPeriod, paymentMethod } = req.body || {};

      if (!planCode) {
        return res.status(400).json({ error: "Укажите код тарифа (planCode)", code: "invalid_input" });
      }

      // return_url после оплаты ведёт обратно на страницу подписки клиники
      const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
      const host = req.headers["x-forwarded-host"] || req.headers.host || "heew.ru";
      const returnUrl = `${proto}://${host}/settings/subscription`;

      const invoice = await createSubscriptionInvoice(db, {
        clinicId,
        planCode,
        billingPeriod: billingPeriod || "monthly",
        paymentMethod: paymentMethod || "card",
        accountId: req.currentUser.account_id,
        returnUrl,
        actor: {
          accountId: req.currentUser.account_id,
          membershipId: req.currentUser.id,
        },
      });

      res.status(201).json({ invoice });
    })
  );

  // 4. Оплата счета подписки (с поддержкой Idempotency-Key)
  app.post(
    "/api/platform/subscription/pay",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const idempotencyKey = req.headers["idempotency-key"] || req.body?.idempotencyKey;
      const { invoiceId, paymentProvider, providerPaymentId, paymentMethod, paidBy } = req.body || {};

      if (!invoiceId) {
        return res.status(400).json({ error: "Укажите ID счета (invoiceId)", code: "invalid_input" });
      }

      if (!idempotencyKey) {
        return res.status(400).json({
          error: "Заголовок Idempotency-Key обязателен для предотвращения двойных списаний",
          code: "idempotency_required",
        });
      }

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await processSubscriptionPayment(db, {
        clinicId,
        invoiceId,
        paymentProvider: paymentProvider || "mock_provider",
        providerPaymentId,
        idempotencyKey,
        status: "succeeded",
        paymentMethod,
        paidBy: paidBy === "legal" ? "legal" : "physical",
        actor,
      });

      res.status(result.isDuplicate ? 200 : 201).json({
        success: true,
        payment: result.payment,
        isDuplicate: result.isDuplicate,
      });
    })
  );

  // 5. Возврат средств по платежу за подписку (Refund)
  app.post(
    "/api/platform/subscription/refund",
    requireClinicUser,
    route(async (req, res) => {
      const { paymentId, amountRub, reason } = req.body || {};
      if (!paymentId) {
        return res.status(400).json({ error: "Укажите ID платежа (paymentId)", code: "invalid_input" });
      }

      const actor = {
        accountId: req.currentUser.account_id,
        membershipId: req.currentUser.id,
      };

      const result = await refundSubscriptionPayment(db, {
        paymentId,
        amountRub,
        reason: reason || "Возврат по согласованию сторон",
        actor,
      });

      res.json(result);
    })
  );

  // 6. Вебхук платежного шлюза (YooKassa / CloudPayments / Т-Банк)
  app.post(
    "/api/platform/subscription/webhook/:provider",
    route(async (req, res) => {
      const provider = req.params.provider;
      const payload = req.body || {};
      const idempotencyKey = req.headers["idempotency-key"] || payload?.event_id || payload?.id || payload?.object?.id;

      if (!idempotencyKey) {
        return res.status(400).json({ error: "Webhook requires unique event identifier", code: "missing_event_id" });
      }

      // D6.8: для ЮKassa проверяем, что запрос пришёл с документированных адресов провайдера.
      if (provider === "yookassa" && process.env.NODE_ENV === "production") {
        const ip = String(
          req.headers["x-real-ip"] ||
          (req.headers["x-forwarded-for"] || "").toString().split(",")[0] ||
          req.ip || ""
        ).trim();
        if (ip && !isYooKassaIp(ip)) {
          return res.status(403).json({ error: "Webhook origin rejected", code: "invalid_origin" });
        }
      }

      // Обработка уведомления провайдера
      const invoiceId = payload.object?.metadata?.invoice_id || payload.invoice_id;
      const clinicId = Number(payload.object?.metadata?.clinic_id || payload.clinic_id);
      const event = payload.event || "";
      const status = event === "payment.succeeded" || payload.status === "succeeded" ? "succeeded" : "failed";

      if (invoiceId && clinicId) {
        await processSubscriptionPayment(db, {
          clinicId,
          invoiceId,
          amountRub: Number(payload.object?.amount?.value || payload.amount),
          paymentProvider: provider,
          providerPaymentId: payload.object?.id || payload.payment_id,
          idempotencyKey,
          status,
        });
      }

      res.json({ received: true });
    })
  );

  // 7. Проверка квот клиники (вспомогательный API)
  app.get(
    "/api/platform/subscription/check-limit",
    requireClinicUser,
    route(async (req, res) => {
      const clinicId = req.currentUser.clinic_id;
      const resourceType = req.query.resource || "doctor_seats";
      const check = await checkClinicLimit(db, clinicId, resourceType, 1);
      res.json(check);
    })
  );

  // 8.1 Реестр чеков НПД самозанятого (D6.8.5) (SuperAdmin)
  app.get(
    "/api/admin/npd-receipts",
    ...adminGuard,
    route(async (req, res) => {
      const { status, year, limit = 50, offset = 0 } = req.query;
      const receipts = await listNpdReceipts(db, {
        status: status || undefined,
        year: year ? Number(year) : undefined,
        limit: Number(limit) || 50,
        offset: Number(offset) || 0,
      });
      res.json(receipts);
    })
  );

  // 8.2 Регистрация номера чека из «Мой налог» (D6.8.5) (SuperAdmin)
  app.post(
    "/api/admin/npd-receipts/:id/register",
    ...adminGuard,
    route(async (req, res) => {
      const { npdReceiptNumber, npdReceiptUrl, notes } = req.body || {};
      const updated = await registerNpdReceipt(db, req.params.id, {
        npdReceiptNumber,
        npdReceiptUrl,
        notes,
      });
      res.json({ receipt: updated });
    })
  );

  // 8.3 Аннулирование чека НПД (D6.8.5) (SuperAdmin)
  app.post(
    "/api/admin/npd-receipts/:id/cancel",
    ...adminGuard,
    route(async (req, res) => {
      const { cancellationReason } = req.body || {};
      const updated = await cancelNpdReceipt(db, req.params.id, {
        cancellationReason,
      });
      res.json({ receipt: updated });
    })
  );

  // 8.4 Сводка по налогам НПД и лимит 2.4 млн руб. (D6.8.6) (SuperAdmin)
  app.get(
    "/api/admin/npd-tax-summary",
    ...adminGuard,
    route(async (req, res) => {
      const year = req.query.year ? Number(req.query.year) : new Date().getFullYear();
      const summary = await getNpdTaxSummary(db, { year });
      res.json(summary);
    })
  );
}

