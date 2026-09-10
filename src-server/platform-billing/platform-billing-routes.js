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
  createPlanAdmin,
  updatePlanAdmin,
  archivePlanAdmin,
  getClinicsOnPlan,
  getSubscriptionInvoicePdf,
  confirmBankTransferPayment,
} from "./platform-subscription-service.js";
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

  // 1.1 Административный список ВСЕХ тарифов платформы (включая скрытые и архивные)
  app.get(
    "/api/admin/billing/plans",
    ...staffGuard,
    route(async (req, res) => {
      const plans = await getPlans(db, { includeAll: true });
      res.json({ plans });
    })
  );

  // 1.2 Создание нового тарифа (Super Admin)
  app.post(
    "/api/admin/billing/plans",
    ...adminGuard,
    route(async (req, res) => {
      const plan = await createPlanAdmin(db, req.body || {});
      res.status(201).json({ success: true, plan });
    })
  );

  // 1.3 Редактирование существующего тарифа (Super Admin)
  app.patch(
    "/api/admin/billing/plans/:code",
    ...adminGuard,
    route(async (req, res) => {
      const plan = await updatePlanAdmin(db, req.params.code, req.body || {});
      res.json({ success: true, plan });
    })
  );

  // 1.4 Архивация тарифа (Super Admin)
  app.post(
    "/api/admin/billing/plans/:code/archive",
    ...adminGuard,
    route(async (req, res) => {
      const result = await archivePlanAdmin(db, req.params.code);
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

  // 1.5.1 Общий реестр выставленных счетов и оплат подписок для бэк-офиса
  app.get(
    "/api/admin/billing/invoices",
    ...supportGuard,
    route(async (req, res) => {
      const limit = Math.min(100, Math.max(1, Number(req.query.limit || 50)));
      const offset = Math.max(0, Number(req.query.offset || 0));
      const statusFilter = req.query.status ? String(req.query.status).trim() : '';

      const params = [];
      let whereClause = '';
      if (statusFilter && ['pending', 'paid', 'canceled', 'refunded'].includes(statusFilter)) {
        whereClause = 'WHERE i.status = ?';
        params.push(statusFilter);
      }

      const totalRow = await db.get(
        `SELECT COUNT(*) AS count FROM clinic_subscription_invoices i ${whereClause}`,
        params
      );

      const invoices = await db.all(
        `SELECT i.*, p.name AS plan_name, c.name AS clinic_name, c.subdomain AS clinic_subdomain,
                pay.id AS payment_id, pay.provider_payment_id, pay.status AS payment_status,
                pay.payment_provider, pay.payment_url, pay.paid_by
         FROM clinic_subscription_invoices i
         LEFT JOIN platform_subscription_plans p ON p.code = i.plan_code
         LEFT JOIN clinics c ON c.id = i.clinic_id
         LEFT JOIN clinic_subscription_payments pay ON pay.invoice_id = i.id
         ${whereClause}
         ORDER BY i.created_at DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset]
      );

      res.json({
        invoices,
        total: totalRow?.count || 0,
        limit,
        offset,
      });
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
}
