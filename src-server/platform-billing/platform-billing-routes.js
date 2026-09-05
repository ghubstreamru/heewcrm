import {
  getPlans,
  getClinicSubscription,
  getClinicInvoices,
  createSubscriptionInvoice,
  processSubscriptionPayment,
  refundSubscriptionPayment,
  checkClinicLimit,
} from "./platform-subscription-service.js";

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

export function registerPlatformBillingRoutes({ app, db, requireClinicUser, _requirePermission, _requireSuperAdmin }) {
  // 1. Публичный список доступных тарифов (для лендинга, сайта и калькулятора)
  app.get(
    "/api/platform/plans",
    route(async (req, res) => {
      const plans = await getPlans(db);
      res.json({ plans });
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

      const invoice = await createSubscriptionInvoice(db, {
        clinicId,
        planCode,
        billingPeriod: billingPeriod || "monthly",
        paymentMethod: paymentMethod || "card",
        accountId: req.currentUser.account_id,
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
      const { invoiceId, paymentProvider, providerPaymentId } = req.body || {};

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
      const idempotencyKey = req.headers["idempotency-key"] || payload?.event_id || payload?.id;

      if (!idempotencyKey) {
        return res.status(400).json({ error: "Webhook requires unique event identifier", code: "missing_event_id" });
      }

      // Обработка уведомления провайдера
      const invoiceId = payload.object?.metadata?.invoice_id || payload.invoice_id;
      const clinicId = Number(payload.object?.metadata?.clinic_id || payload.clinic_id);
      const status = payload.event === "payment.succeeded" || payload.status === "succeeded" ? "succeeded" : "failed";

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
