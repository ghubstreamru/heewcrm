import crypto from "node:crypto";
import { createYooKassaClient } from "./yookassa.js";

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

export const PAYMENT_METHODS = ["card", "sbp", "bank_transfer", "yookassa"];

/** Нормализация способа оплаты из UI в каноническое значение. */
export function normalizePaymentMethod(value) {
  const raw = String(value || "").toLowerCase().trim();
  // legacy-значения из старого UI
  if (raw === "invoice" || raw === "beznal") return "bank_transfer";
  if (raw === "online" || raw === "kassa") return "yookassa";
  if (!PAYMENT_METHODS.includes(raw)) return null;
  return raw;
}

/**
 * Единая абстракция платёжных провайдеров. Позволяет переключать приём
 * платежей между mock (песочница/тесты), ЮKassa (онлайн) и оплатой по счёту.
 * Все реализации возвращают одинаковый контракт:
 *   { providerPaymentId, status, paymentUrl }
 * Секреты провайдеров никогда не возвращаются наружу.
 */
export function createPaymentProvider(db, options = {}) {
  // Настройки ЮKassa: база данных (таблица settings) имеет приоритет над переменными окружения
  let dbShopId = "";
  let dbSecretKey = "";
  if (db && typeof db.all === "function") {
    try {
      // Синхронно берем из кеша или предварительно загруженных настроек, либо options
      if (options.settings) {
        dbShopId = options.settings.yookassa_shop_id || "";
        dbSecretKey = options.settings.yookassa_secret_key || "";
      }
    } catch {
      // fallback
    }
  }

  const shopId = (options.shopId || dbShopId || process.env.HEEW_YOOKASSA_SHOP_ID || "").trim();
  const secretKey = (options.secretKey || dbSecretKey || process.env.HEEW_YOOKASSA_SECRET_KEY || "").trim();
  const defaultMode = shopId && secretKey ? "yookassa" : "mock";
  const mode = (options.provider || process.env.HEEW_PAYMENT_PROVIDER || defaultMode).toLowerCase();

  if (mode === "yookassa") {
    const client = createYooKassaClient({ shopId, secretKey });
    return {
      provider: "yookassa",
      configured: true,
      /** Создание платежа: для ЮKassa — реальный вызов API v3. */
      async createPayment({ amountRub, description, returnUrl, metadata, idempotencyKey, receipt }) {
        const result = await client.createPayment({
          amountRub,
          description,
          returnUrl,
          metadata,
          idempotencyKey,
          receipt,
        });
        return {
          providerPaymentId: result.providerPaymentId,
          paymentUrl: result.paymentUrl,
          status: result.status,
        };
      },
      async createRefund({ providerPaymentId, amountRub, reason, idempotencyKey }) {
        const result = await client.createRefund({
          providerPaymentId,
          amountRub,
          reason,
          idempotencyKey,
        });
        return { providerRefundId: result.providerRefundId, status: result.status };
      },
      async getPayment({ providerPaymentId }) {
        return client.getPayment({ providerPaymentId });
      },
    };
  }

  if (mode === "bank_transfer") {
    return {
      provider: "bank_transfer",
      configured: true,
      /** Оплата по счёту: внешний вызов не требуется, платёж остаётся pending до подтверждения. */
      async createPayment() {
        return {
          providerPaymentId: `bt_${crypto.randomUUID()}`,
          paymentUrl: null,
          status: "pending",
        };
      },
      async createRefund() {
        throw problem(400, "bank_transfer_refund_manual", "Возврат по оплате счётом выполняется вручную после возврата средств на счёт");
      },
      async getPayment() {
        return { status: "pending" };
      },
    };
  }

  // mock — песочница и тесты: платеж мгновенно успешен
  return {
    provider: "mock_provider",
    configured: true,
    async createPayment({ amountRub, metadata, idempotencyKey }) {
      return {
        providerPaymentId: idempotencyKey ? `mock_${idempotencyKey}` : `mock_${Date.now()}`,
        paymentUrl: null,
        status: "succeeded",
        _mockAmountRub: amountRub,
        _mockMetadata: metadata,
      };
    },
    async createRefund() {
      return { providerRefundId: `refund_${crypto.randomUUID()}`, status: "succeeded" };
    },
    async getPayment() {
      return { status: "succeeded" };
    },
  };
}