import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
const dir = await mkdtemp(path.join(os.tmpdir(), "heew-billing-smoke-"));
await copyFile(
  process.env.BILLING_SMOKE_DATABASE || path.join(root, "database.sqlite"),
  path.join(dir, "database.sqlite"),
);
const port = 5204,
  base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: dir,
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    PORT: String(port),
    NODE_ENV: "test",
  },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (c) => (stderr += c));
async function req(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(base + url, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  return { response, body };
}
const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
async function login(identifier, password) {
  const r = await req(
    "/api/auth/login",
    json("POST", { identifier, password }),
  );
  if (!r.response.ok) throw new Error("Login failed");
  return (r.response.headers.get("set-cookie") || "").split(";")[0];
}
try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base + "/api/settings")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  if (!stderr.includes("Сервер") && stderr) throw new Error(stderr);
  const owner = await login("owner@ibolit.ru", "owner123"),
    doctor = await login("anna@ibolit.ru", "doctor123");
  const options = await req("/api/appointments/options", {}, owner);
  const branch = options.body.branches[0],
    client = options.body.clients.find((c) => c.pets.length),
    pet = client.pets[0];
  const service = await req(
    "/api/services",
    json("POST", {
      name: "Smoke УЗИ",
      group: "Диагностика",
      basePrice: 1500,
      durationMinutes: 40,
      specialization: "Диагност",
      branchPrices: [{ branchId: branch.id, price: 1700 }],
      allowedDoctorIds: [options.body.doctors[0].id],
      requiredResourceIds: [],
      appointmentReasonIds: [],
    }),
    owner,
  );
  if (service.response.status !== 201)
    throw new Error(`Service create failed ${JSON.stringify(service.body)}`);
  const serviceId = service.body.id;
  const serviceList = await req("/api/services", {}, owner);
  if (
    !serviceList.response.ok ||
    !serviceList.body.items.some(
      (s) => s.id === serviceId && s.branchPrices[0].price === 1700,
    )
  )
    throw new Error("Service list/branch price failed");
  const forbiddenService = await req(
    "/api/services",
    json("POST", { name: "Forbidden", basePrice: 1, durationMinutes: 30 }),
    doctor,
  );
  if (forbiddenService.response.status !== 403)
    throw new Error("Service permission failed");
  const invoice = await req(
    "/api/billing/invoices",
    json("POST", {
      branchId: branch.id,
      clientId: client.id,
      petId: pet.id,
      items: [
        {
          itemType: "service",
          referenceId: serviceId,
          name: "Smoke УЗИ",
          quantity: 2,
          unitPrice: 1700,
        },
        { itemType: "discount", name: "Скидка", quantity: 1, unitPrice: 400 },
      ],
      notes: "Smoke invoice",
    }),
    owner,
  );
  if (invoice.response.status !== 201 || invoice.body.amount !== 3000)
    throw new Error(`Invoice create failed ${JSON.stringify(invoice.body)}`);
  const invoiceId = invoice.body.id;
  const forbiddenPayment = await req(
    `/api/billing/invoices/${invoiceId}/payments`,
    json("POST", { amount: 100, method: "card" }),
    doctor,
  );
  if (forbiddenPayment.response.status !== 403)
    throw new Error("Doctor payment permission failed");
  const issued = await req(
    `/api/billing/invoices/${invoiceId}/issue`,
    json("POST", {}),
    owner,
  );
  if (!issued.response.ok) throw new Error("Invoice issue failed");
  const shift = await req(
    "/api/billing/cash-shifts/open",
    json("POST", { branchId: branch.id, openingBalance: 1000 }),
    owner,
  );
  if (shift.response.status !== 201) throw new Error("Cash shift open failed");
  const shiftHeaders = { "Idempotency-Key": "smoke-pay-cash-1" };
  const pay1 = await req(
    `/api/billing/invoices/${invoiceId}/payments`,
    { ...json("POST", { amount: 1000, method: "cash", cashShiftId: shift.body.id }), headers: { ...json("POST", {}).headers, ...shiftHeaders } },
    owner,
  );
  const pay2 = await req(
    `/api/billing/invoices/${invoiceId}/payments`,
    { ...json("POST", { amount: 2000, method: "card", cashShiftId: shift.body.id }), headers: { "Content-Type": "application/json", "Idempotency-Key": "smoke-pay-card-1" } },
    owner,
  );
  if (pay1.response.status !== 201 || pay2.response.status !== 201)
    throw new Error("Multiple/partial payment failed");
  const paid = await req(`/api/billing/invoices/${invoiceId}`, {}, owner);
  if (
    !paid.response.ok ||
    paid.body.invoice.status !== "paid" ||
    paid.body.operations.length !== 2 || !pay1.body.receipt?.fiscalNumber
  )
    throw new Error("Paid invoice/history failed");
  const duplicatePay = await req(
    `/api/billing/invoices/${invoiceId}/payments`,
    { ...json("POST", { amount: 2000, method: "card", cashShiftId: shift.body.id }), headers: { "Content-Type": "application/json", "Idempotency-Key": "smoke-pay-card-1" } },
    owner,
  );
  if (!duplicatePay.response.ok || duplicatePay.body.paymentId !== pay2.body.paymentId) throw new Error("Payment idempotency replay failed");
  const conflictPay = await req(`/api/billing/invoices/${invoiceId}/payments`,{ ...json("POST", { amount: 1999, method: "card", cashShiftId: shift.body.id }), headers: { "Content-Type": "application/json", "Idempotency-Key": "smoke-pay-card-1" } },owner);
  if (conflictPay.response.status !== 409) throw new Error("Payment idempotency conflict failed");
  const refund = await req(
    `/api/billing/payments/${pay2.body.paymentId}/refunds`,
    { ...json("POST", { amount: 500, reason: "Smoke refund" }), headers: { "Content-Type": "application/json", "Idempotency-Key": "smoke-refund-1" } },
    owner,
  );
  if (!refund.response.ok) throw new Error("Refund failed");
  const afterRefund = await req(
    `/api/billing/invoices/${invoiceId}`,
    {},
    owner,
  );
  if (
    Number(afterRefund.body.invoice.paid_amount) !== 2500 ||
    !afterRefund.body.operations.some((o) => o.operationType === "refund")
  )
    throw new Error("Refund immutable operation failed");
  const excessiveRefund = await req(`/api/billing/payments/${pay2.body.paymentId}/refunds`,{ ...json("POST", { amount: 1600, reason: "Too much" }), headers: { "Content-Type": "application/json", "Idempotency-Key": "smoke-refund-too-much" } },owner);
  if (excessiveRefund.response.status !== 409) throw new Error("Refund original payment balance guard failed");
  const fullRefund = await req(`/api/billing/payments/${pay2.body.paymentId}/refunds`,{ ...json("POST", { amount: 1500, reason: "Full remaining refund" }), headers: { "Content-Type": "application/json", "Idempotency-Key": "smoke-refund-full" } },owner);
  if(fullRefund.response.status!==201||fullRefund.body.receipt?.status!=="succeeded")throw new Error("Full refund of original payment failed");
  const forbiddenRefund = await req(`/api/billing/payments/${pay2.body.paymentId}/refunds`,{ ...json("POST", { amount: 10, reason: "Forbidden" }), headers: { "Content-Type": "application/json", "Idempotency-Key": "doctor-refund" } },doctor);
  if (forbiddenRefund.response.status !== 403) throw new Error("Refund permission failed");

  const advance = await req("/api/billing/advances",{ ...json("POST", { clientId: client.id, branchId: branch.id, amount: 700, method: "card" }), headers: { "Content-Type": "application/json", "Idempotency-Key": "smoke-advance-1" } },owner);
  if (advance.response.status !== 201 || !advance.body.receipt?.fiscalNumber) throw new Error(`Advance receive failed ${JSON.stringify(advance.body)}`);
  const advanceInvoice = await req("/api/billing/invoices",json("POST",{branchId:branch.id,clientId:client.id,petId:pet.id,items:[{itemType:"service",name:"Авансовая услуга",quantity:1,unitPrice:600,taxCode:"vat20"}]}),owner);
  await req(`/api/billing/invoices/${advanceInvoice.body.id}/issue`,json("POST",{}),owner);
  const applied = await req("/api/billing/advances/apply",{ ...json("POST", { invoiceId: advanceInvoice.body.id, amount: 600 }), headers: { "Content-Type": "application/json", "Idempotency-Key": "smoke-advance-apply-1" } },owner);
  if (applied.response.status !== 201) throw new Error(`Advance apply failed ${JSON.stringify(applied.body)}`);
  const advances = await req("/api/billing/advances",{},owner);
  if (!advances.response.ok || Number(advances.body.items.find(item=>item.clientId===client.id)?.balance)!==100) throw new Error("Advance balance failed");
  const advanceRefund = await req(`/api/billing/advances/${advance.body.advanceEntryId}/refund`,{...json("POST",{amount:100,reason:"Возврат остатка"}),headers:{"Content-Type":"application/json","Idempotency-Key":"smoke-advance-refund-1"}},owner);
  if(advanceRefund.response.status!==201||advanceRefund.body.receipt?.status!=="succeeded")throw new Error(`Advance refund failed ${JSON.stringify(advanceRefund.body)}`);

  const deposit = await req(`/api/billing/cash-shifts/${shift.body.id}/adjustments`,json("POST",{type:"deposit",amount:200,note:"Размен"}),owner);
  const withdrawal = await req(`/api/billing/cash-shifts/${shift.body.id}/adjustments`,json("POST",{type:"withdraw",amount:50,note:"Инкассация"}),owner);
  if (deposit.response.status!==201||withdrawal.response.status!==201) throw new Error("Cash deposit/withdrawal failed");
  const reconciliation = await req(`/api/billing/cash-shifts/${shift.body.id}/reconciliation`,{},owner);
  if (!reconciliation.response.ok || Number(reconciliation.body.expectedCash)!==2150 || !reconciliation.body.methods.some(item=>item.method==="card")) throw new Error(`Cash reconciliation methods failed ${JSON.stringify(reconciliation.body)}`);
  const draft = await req(
    "/api/billing/invoices",
    json("POST", {
      branchId: branch.id,
      clientId: client.id,
      petId: pet.id,
      items: [
        { itemType: "service", name: "Отмена", quantity: 1, unitPrice: 100 },
      ],
    }),
    owner,
  );
  const cancelled = await req(
    `/api/billing/invoices/${draft.body.id}/cancel`,
    json("POST", { note: "Ошибка" }),
    owner,
  );
  if (!cancelled.response.ok) throw new Error("Invoice cancellation failed");
  const closed = await req(
    `/api/billing/cash-shifts/${shift.body.id}/close`,
    json("POST", { closingBalance: 2150 }),
    owner,
  );
  if (!closed.response.ok) throw new Error("Cash shift close failed");
  const audit = await req("/api/clinic/audit", {}, owner);
  if (
    !audit.response.ok ||
    !audit.body.items.some(
      (i) => i.entityType === "payment" && i.action === "refund",
    )
  )
    throw new Error("Billing audit failed");
  const closedReconciliation = await req(`/api/billing/cash-shifts/${shift.body.id}/reconciliation`,{},owner);
  if (!closedReconciliation.body.snapshot || Number(closedReconciliation.body.snapshot.difference)!==0) throw new Error("Immutable reconciliation snapshot failed");
  const receipts = await req("/api/billing/fiscal/receipts",{},owner);
  if (!receipts.response.ok || receipts.body.items.length<6) throw new Error("Fiscal receipt register failed");
  console.log("Billing smoke passed: 31 checks.");
} finally {
  if (stderr) console.error(stderr);
  server.kill();
  await new Promise((r) => server.once("exit", r));
  await rm(dir, { recursive: true, force: true });
}
