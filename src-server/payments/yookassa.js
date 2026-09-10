const YOOKASSA_API_BASE = 'https://api.yookassa.ru/v3';

function problem(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

/**
 * Полноценный клиент YooKassa (API v3).
 * Авторизация: Basic (shopId:secretKey). Каждый запрос обязан иметь Idempotence-Key.
 * Секреты приходят только из server-side env/vault и никогда не попадают в DTO/логи.
 */
export function createYooKassaClient({ shopId, secretKey, baseUrl = YOOKASSA_API_BASE, fetchImpl = globalThis.fetch }) {
  if (!shopId || !secretKey) {
    throw problem(503, 'yookassa_not_configured', 'YooKassa не настроена: укажите HEEW_YOOKASSA_SHOP_ID и HEEW_YOOKASSA_SECRET_KEY');
  }

  const authHeader = 'Basic ' + Buffer.from(`${shopId}:${secretKey}`).toString('base64');

  // Helper: привести строку суммы к формату 123.45
  const normalizeAmount = (value) => {
    if (typeof value === 'number') return value.toFixed(2);
    return String(value).replace(/,/g, '.').trim();
  };

  // Helper: построить объект receipt из пользовательского описания
  const buildReceipt = (receipt) => {
    if (!receipt) return undefined;
    const { items = [], customer } = receipt;
    const builtItems = items.map((it) => {
      const amount = {
        value: normalizeAmount(it.amount?.value ?? 0),
        currency: it.amount?.currency ?? 'RUB',
      };
      return {
        description: it.description,
        quantity: it.quantity ?? 1,
        amount,
        vat_code: it.vat_code ?? 1,
        payment_mode: it.payment_mode ?? 'full_payment',
      };
    });
    const res = { items: builtItems };
    if (customer) res.customer = customer;
    return res;
  };

  async function request(method, path, body, idempotencyKey) {
    // Idempotence‑Key обязателен для всех запросов, кроме GET.
    if (method !== 'GET' && !idempotencyKey) {
      throw problem(400, 'idempotency_required', 'Заголовок Idempotence-Key обязателен для запроса к YooKassa');
    }
    if (body && typeof body === 'object') {
      // Пройтись рекурсивно и нормализовать любые поля value (строки‑суммы).
      const walk = (obj) => {
        for (const key in obj) {
          if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
          const val = obj[key];
          if (val && typeof val === 'object') {
            walk(val);
          } else if (key === 'value' && typeof val === 'string') {
            obj[key] = normalizeAmount(val);
          }
        }
      };
      walk(body);
    }
    const url = `${baseUrl}${path}`;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: authHeader,
    };
    if (method !== 'GET') {
      headers['Idempotence-Key'] = String(idempotencyKey);
    }
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw problem(502, 'yookassa_unreachable', 'YooKassa временно недоступна, повторите позже');
    }
    const text = await response.text().catch(() => '');
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch {}
    if (response.status >= 200 && response.status < 300) return data;
    const message = data?.description || `YooKassa ответила статусом ${response.status}`;
    const status = response.status === 401 || response.status === 403 ? 502 : (response.status >= 400 && response.status < 500 ? 400 : 502);
    const code = typeof data?.code === 'string' ? data.code : 'yookassa_error';
    throw problem(status, code, message);
  }

  return {
    /** Создание платежа */
    async createPayment({ amountRub, currency = 'RUB', description, metadata, returnUrl, idempotencyKey, receipt }) {
      const body = {
        amount: { value: normalizeAmount(amountRub), currency },
        payment_method_data: { type: 'bank_card' },
        confirmation: { type: 'redirect', return_url: returnUrl },
        capture: true,
        description: description ? String(description).slice(0, 128) : undefined,
        metadata,
        receipt: buildReceipt(receipt),
      };
      const data = await request('POST', '/payments', body, idempotencyKey);
      return { providerPaymentId: data.id, status: data.status, paymentUrl: data.confirmation?.confirmation_url || null };
    },
    /** Подтверждение (capture) платежа */
    async capturePayment({ providerPaymentId, amountRub, currency = 'RUB', idempotencyKey }) {
      const body = { amount: { value: normalizeAmount(amountRub), currency } };
      const data = await request('POST', `/payments/${providerPaymentId}/capture`, body, idempotencyKey);
      return { status: data.status, providerPaymentId: data.id };
    },
    /** Создание возврата */
    async createRefund({ providerPaymentId, amountRub, currency = 'RUB', reason, idempotencyKey }) {
      const body = {
        payment_id: providerPaymentId,
        amount: { value: normalizeAmount(amountRub), currency },
        description: reason ? String(reason).slice(0, 255) : undefined,
      };
      const data = await request('POST', '/refunds', body, idempotencyKey);
      return { providerRefundId: data.id, status: data.status, providerPaymentId: data.payment_id };
    },
    /** Получить информацию о платеже */
    async getPayment({ providerPaymentId }) {
      // Для GET используем фиктивный idempotency‑key, т.к. он не обязателен.
      const data = await request('GET', `/payments/${providerPaymentId}`, undefined, 'dummy-key');
      return { providerPaymentId: data.id, status: data.status, paid: data.paid === true, amountValue: Number(data.amount?.value || 0) };
    },
  };
}

export const YOOKASSA_IP_RANGES = [
  '185.71.76.0/27',
  '185.71.77.0/27',
  '77.75.153.0/25',
  '77.75.156.11',
  '77.75.156.35',
  '77.75.154.128/25',
  '2a02:5180::/32',
];

export function isYooKassaIp(ip, ranges = YOOKASSA_IP_RANGES) {
  if (!ip) return false;
  const normalized = ip.replace(/^::ffff:/, '');
  for (const range of ranges) {
    if (ipMatchesRange(normalized, range)) return true;
  }
  return false;
}

function ipMatchesRange(ip, range) {
  if (ip.includes('.')) {
    // IPv4
    const [cidr, prefixStr] = range.split('/');
    if (!prefixStr) return ip === cidr;
    const prefix = Number(prefixStr);
    const ipInt = ipv4ToInt(ip);
    const cidrInt = ipv4ToInt(cidr);
    if (ipInt === null || cidrInt === null) return false;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (ipInt & mask) === (cidrInt & mask);
  }
  if (!ip.includes(':')) return false;
  // IPv6 – сравниваем первые N 16‑битных блоков, где N = ceil(prefix/16)
  const [cidr, prefixStr] = range.split('/');
  if (!prefixStr) return ip === cidr;
  const prefix = Number(prefixStr);
  const neededBlocks = Math.ceil(prefix / 16);
  const ipBlocks = ip.split(':').filter(Boolean);
  const cidrBlocks = cidr.split(':').filter(Boolean);
  for (let i = 0; i < neededBlocks; i++) {
    if ((ipBlocks[i] || '0') !== (cidrBlocks[i] || '0')) return false;
  }
  return true;
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(p => !Number.isInteger(p) || p < 0 || p > 255)) return null;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}
