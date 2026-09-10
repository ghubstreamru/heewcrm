import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-payments-"));
const databasePath = path.join(temp, "database.sqlite");

console.log("======================================================================");
console.log("D6.8.1/D6.8.2 SMOKE: PAYMENT PROVIDER ABSTRACTION & YOOKASSA INTEGRATION");
console.log("======================================================================");

await copyFile(process.env.PAYMENTS_SMOKE_DATABASE || path.join(root, "database.sqlite"), databasePath);

const db = await open({ filename: databasePath, driver: sqlite3.Database });
const owner = await db.get(
  "SELECT a.id AS account_id, m.id AS membership_id, m.clinic_id FROM accounts a JOIN memberships m ON m.account_id = a.id WHERE lower(a.email) = 'owner@ibolit.ru'"
);
if (!owner) {
  await db.close();
  throw new Error("[CRITICAL] Fixture owner@ibolit.ru not found");
}
await db.close();

const port = 5612;
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "test",
    COOKIE_SECRET: "payments_smoke_secret_for_cookies",
    HEEW_PAYMENT_PROVIDER: "mock",
    // ЮKassa-ключи НЕ заданы — провайдер работает в режиме mock-песочницы.
  },
  stdio: ["ignore", "pipe", "pipe"],
});
let serverErr = "";
server.stderr.on("data", (c) => (serverErr += c));

async function req(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(origin + url, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}
const json = (method, body, extraHeaders = {}) => ({
  method,
  headers: { "Content-Type": "application/json", ...extraHeaders },
  body: JSON.stringify(body),
});

let passed = 0;
let failed = 0;
function assert(cond, name, detail = "") {
  if (cond) {
    console.log(`[PASS] ${name}`);
    passed++;
  } else {
    console.error(`[FAIL] ${name} ${detail ? "- " + detail : ""}`);
    failed++;
  }
}

try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${origin}/api/platform/plans`)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!ready) throw new Error("Server did not start");

  const login = await req(
    "/api/auth/login",
    json("POST", { identifier: "owner@ibolit.ru", password: "owner123" })
  );
  const cookie = (login.response.headers.get("set-cookie") || "").split(";")[0];
  assert(login.response.status === 200, "Owner login");

  // -------------------------------------------------------------
  // SUITE 1: Invoice with paymentMethod = yookassa (mock sandbox)
  // -------------------------------------------------------------
  console.log("\n--- SUITE 1: ЮKassa invoice (mock sandbox auto-activate) ---");
  const invYk = await req(
    "/api/platform/subscription/invoice",
    json("POST", { planCode: "hospital", billingPeriod: "monthly", paymentMethod: "yookassa" }),
    cookie
  );
  assert(invYk.response.status === 201, "Yookassa invoice created HTTP 201");
  assert(invYk.body.invoice?.payment_method === "yookassa", "Invoice payment_method is yookassa");
  assert(invYk.body.invoice?.amount_rub === 7990, "Invoice amount 7990 RUB");
  assert(invYk.body.invoice?.payment?.status === "succeeded", "Mock payment auto-succeeded");
  assert(invYk.body.invoice?.payment?.provider === "mock_provider", "Provider is mock in sandbox");
  assert(invYk.body.invoice?.status === "paid", "Invoice marked paid after mock success");

  const subAfterYk = await req("/api/platform/subscription", {}, cookie);
  assert(subAfterYk.body.subscription?.status === "active", "Subscription active after YK payment");
  assert(subAfterYk.body.subscription?.planCode === "hospital", "Subscription plan hospital");

  // -------------------------------------------------------------
  // SUITE 2: Invalid payment method -> 400 (Zero 500)
  // -------------------------------------------------------------
  console.log("\n--- SUITE 2: Invalid payment method ---");
  const invBad = await req(
    "/api/platform/subscription/invoice",
    json("POST", { planCode: "clinic", billingPeriod: "monthly", paymentMethod: "crypto" }),
    cookie
  );
  assert(invBad.response.status === 400, "Invalid payment method -> HTTP 400");
  assert(invBad.body.code === "invalid_payment_method", "Error code invalid_payment_method");

  // -------------------------------------------------------------
  // SUITE 3: Invoice with paymentMethod = bank_transfer
  // -------------------------------------------------------------
  console.log("\n--- SUITE 3: Оплата по счёту (bank_transfer) ---");
  const invBt = await req(
    "/api/platform/subscription/invoice",
    json("POST", { planCode: "clinic", billingPeriod: "monthly", paymentMethod: "bank_transfer" }),
    cookie
  );
  assert(invBt.response.status === 201, "Bank transfer invoice created HTTP 201");
  assert(invBt.body.invoice?.payment_method === "bank_transfer", "Invoice payment_method bank_transfer");
  assert(invBt.body.invoice?.status === "pending", "Invoice stays pending");
  assert(invBt.body.invoice?.payment === null, "No payment row for bank_transfer yet");

  // D6.8.3: Скачивание сформированного PDF-счёта
  const pdfRes = await fetch(`${origin}/api/platform/subscription/invoices/${invBt.body.invoice.id}/pdf`, {
    headers: { Cookie: cookie },
  });
  assert(pdfRes.status === 200, "Invoice PDF download HTTP 200");
  const contentType = pdfRes.headers.get("content-type") || "";
  assert(contentType.includes("application/pdf"), "Content-Type is application/pdf");
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert(pdfBuf.subarray(0, 5).toString() === "%PDF-", "PDF begins with %PDF- header");
  assert(pdfBuf.length > 5000, `PDF size is realistic (${pdfBuf.length} bytes)`);

  // Cross-tenant защита: анонимный запрос или запрос без кук отклоняется (401)
  const anonPdf = await fetch(`${origin}/api/platform/subscription/invoices/${invBt.body.invoice.id}/pdf`);
  assert(anonPdf.status === 401, "Anonymous PDF access blocked with HTTP 401");

  // D6.8.3: Подтверждение оплаты через специализированный эндпоинт confirm-payment
  const confirmRes = await req(
    `/api/platform/subscription/invoices/${invBt.body.invoice.id}/confirm-payment`,
    json("POST", { note: "Оплата получена по выписке банка" }),
    cookie
  );
  assert(confirmRes.response.status === 200, "Confirm bank transfer payment HTTP 200");
  assert(confirmRes.body.success === true, "Confirm result success true");
  assert(confirmRes.body.invoice?.status === "paid", "Invoice status marked paid");
  assert(confirmRes.body.payment?.payment_method === "bank_transfer", "Payment method bank_transfer");
  assert(confirmRes.body.payment?.status === "succeeded", "Payment status succeeded");

  // Повторное подтверждение уже оплаченного счёта -> 409 Conflict (Zero 500)
  const confirmDuplicate = await req(
    `/api/platform/subscription/invoices/${invBt.body.invoice.id}/confirm-payment`,
    json("POST", { note: "Повторная попытка" }),
    cookie
  );
  assert(confirmDuplicate.response.status === 409, "Duplicate payment confirmation rejected with HTTP 409");
  assert(confirmDuplicate.body.code === "invoice_already_paid", "Error code invoice_already_paid");

  // -------------------------------------------------------------
  // SUITE 4: Confirm bank transfer (manual /pay with mock)
  // -------------------------------------------------------------
  console.log("\n--- SUITE 4: Confirm bank transfer payment ---");
  const invBt2 = await req(
    "/api/platform/subscription/invoice",
    json("POST", { planCode: "clinic", billingPeriod: "monthly", paymentMethod: "bank_transfer" }),
    cookie
  );
  assert(invBt2.response.status === 201, "Second bank transfer invoice created HTTP 201");

  const btKey = `bt_confirm_${Date.now()}`;
  const btPay = await req(
    "/api/platform/subscription/pay",
    {
      ...json("POST", {
        invoiceId: invBt2.body.invoice.id,
        paymentProvider: "bank_transfer",
        providerPaymentId: `bt_txn_${Date.now()}`,
        paymentMethod: "bank_transfer",
        paidBy: "legal",
      }),
      headers: { "Content-Type": "application/json", "Idempotency-Key": btKey },
    },
    cookie
  );
  assert(btPay.response.status === 201, "Bank transfer payment HTTP 201");
  assert(btPay.body.payment?.payment_method === "bank_transfer", "Payment method recorded");
  assert(btPay.body.payment?.paid_by === "legal", "paid_by legal recorded");

  const subAfterBt = await req("/api/platform/subscription", {}, cookie);
  assert(subAfterBt.body.subscription?.planCode === "clinic", "Subscription plan clinic after bank transfer");

  // Replay same bank transfer key -> idempotent
  const btReplay = await req(
    "/api/platform/subscription/pay",
    {
      ...json("POST", {
        invoiceId: invBt2.body.invoice.id,
        paymentProvider: "bank_transfer",
        providerPaymentId: `bt_txn_${Date.now()}_r`,
        paymentMethod: "bank_transfer",
      }),
      headers: { "Content-Type": "application/json", "Idempotency-Key": btKey },
    },
    cookie
  );
  assert(btReplay.response.status === 200 && btReplay.body.isDuplicate === true, "Bank transfer replay idempotent");

  // -------------------------------------------------------------
  // SUITE 5: Webhook YooKassa updates pre-created pending payment
  // -------------------------------------------------------------
  console.log("\n--- SUITE 5: YooKassa webhook (payment.succeeded) ---");
  // Берём свежий pending-счёт bank_transfer и добавляем к нему «пришедший от ЮKassa» pending-платёж
  // с уникальным idempotency_key, затем присылаем webhook payment.succeeded.
  const invBt3 = await req(
    "/api/platform/subscription/invoice",
    json("POST", { planCode: "clinic", billingPeriod: "monthly", paymentMethod: "bank_transfer" }),
    cookie
  );
  assert(invBt3.response.status === 201, "Third bank transfer invoice created HTTP 201");

  const wbDb = await open({ filename: databasePath, driver: sqlite3.Database });
  let providerPaymentId = "yk_test_webhook_001";
  try {
    providerPaymentId = `yk_test_webhook_${Date.now()}`;
    await wbDb.run(
      `INSERT INTO clinic_subscription_payments (
        id, clinic_id, invoice_id, amount_rub, currency, payment_provider, provider_payment_id,
        idempotency_key, status, payment_method
      ) VALUES (?, ?, ?, ?, 'RUB', 'yookassa', ?, ?, 'pending', 'yookassa')`,
      [`pay_wh_${Date.now()}`, owner.clinic_id, invBt3.body.invoice.id, invBt3.body.invoice.amount_rub, providerPaymentId, `sub_wh_${Date.now()}`]
    );
  } finally {
    await wbDb.close();
  }

  const whPayload = {
    type: "notification",
    event: "payment.succeeded",
    object: {
      id: providerPaymentId,
      status: "succeeded",
      amount: { value: String(invBt3.body.invoice.amount_rub), currency: "RUB" },
      metadata: { clinic_id: String(owner.clinic_id), invoice_id: invBt3.body.invoice.id },
    },
  };
  const wh = await req(
    "/api/platform/subscription/webhook/yookassa",
    json("POST", whPayload)
  );
  assert(wh.response.status === 200, "Webhook accepted HTTP 200");
  assert(wh.body.received === true, "Webhook received flag");

  const checkDb = await open({ filename: databasePath, driver: sqlite3.Database });
  try {
    const updatedPayment = await checkDb.get(
      "SELECT * FROM clinic_subscription_payments WHERE provider_payment_id = ?",
      [providerPaymentId]
    );
    const updatedInvoice = await checkDb.get("SELECT * FROM clinic_subscription_invoices WHERE id = ?", [invBt3.body.invoice.id]);
    assert(updatedPayment?.status === "succeeded", "Webhook updated existing payment to succeeded");
    assert(updatedInvoice?.status === "paid", "Webhook marked invoice paid");
  } finally {
    await checkDb.close();
  }

  // Webhook replay with same event id -> idempotent (no duplicate, no 500)
  const wh2 = await req(
    "/api/platform/subscription/webhook/yookassa",
    json("POST", whPayload)
  );
  assert(wh2.response.status === 200, "Webhook replay HTTP 200");

  // Webhook without event id -> 400
  const whBad = await req(
    "/api/platform/subscription/webhook/yookassa",
    json("POST", { type: "notification", object: {} })
  );
  assert(whBad.response.status === 400, "Webhook without event id -> 400");

  // -------------------------------------------------------------
  // SUITE 6: Refund of mock yookassa payment (no keys -> local only)
  // -------------------------------------------------------------
  console.log("\n--- SUITE 6: Refund lifecycle ---");
  const refund = await req(
    "/api/platform/subscription/refund",
    json("POST", { paymentId: invYk.body.invoice.payment.id, reason: "Тест возврата" }),
    cookie
  );
  assert(refund.response.status === 200, "Refund HTTP 200");
  assert(refund.body.status === "refunded", "Refund status refunded");

  const refundBad = await req(
    "/api/platform/subscription/refund",
    json("POST", { paymentId: "pay_does_not_exist", reason: "x" }),
    cookie
  );
  assert(refundBad.response.status === 404, "Refund unknown payment -> 404");

  // -------------------------------------------------------------
  // SUITE 7: Zero 500 — no SQLITE_CONSTRAINT in logs
  // -------------------------------------------------------------
  console.log("\n--- SUITE 7: Zero 500 mandate ---");
  const hasConstraint = serverErr.includes("SQLITE_CONSTRAINT") || serverErr.includes("Необработанная ошибка API");
  assert(!hasConstraint, "No SQLITE_CONSTRAINT / unhandled API error in server logs");
} catch (err) {
  console.error("[CRITICAL UNCAUGHT ERROR]:", err);
  failed++;
} finally {
  if (serverErr) console.error(serverErr.slice(-4000));
  server.kill();
  await new Promise((r) => server.once("exit", r));
  await rm(temp, { recursive: true, force: true });
}

console.log("\n======================================================================");
console.log(`PASSED: ${passed} | FAILED: ${failed}`);
console.log("======================================================================");
if (failed > 0) process.exit(1);
console.log("[STATUS] Payment provider & YooKassa integration checks PASSED.");
process.exit(0);