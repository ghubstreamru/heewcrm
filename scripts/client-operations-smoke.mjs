import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-client-operations-"));
await copyFile(process.env.CLIENT_OPERATIONS_SMOKE_DATABASE || path.join(root, "database.sqlite"), path.join(temp, "database.sqlite"));
const port = 5291;
const providerPort = 5292;
const origin = `http://127.0.0.1:${port}`;
const providerCalls = [];
const provider = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const parameters = new URLSearchParams(raw);
  const method = new URL(req.url, `http://127.0.0.1:${providerPort}`).pathname.split("/").pop();
  providerCalls.push({ method, authenticated: parameters.get("api_key") === "unisender-smoke-key" });
  res.setHeader("Content-Type", "application/json");
  if (parameters.get("api_key") !== "unisender-smoke-key") return res.end(JSON.stringify({ error: "invalid_api_key", code: "invalid_api_key" }));
  const result = method === "getLists" ? []
    : method === "sendSms" ? { sms_id: "sms-smoke-1", price: "2.75", currency: "RUB" }
      : method === "checkSms" ? { status: "ok_delivered" }
        : method === "sendEmail" ? [{ id: "email-smoke-1" }]
          : method === "checkEmail" ? { status: "ok_delivered" }
            : null;
  res.end(JSON.stringify(result === null ? { error: "unknown_method" } : { result }));
});
await new Promise((resolve) => provider.listen(providerPort, "127.0.0.1", resolve));
const server = spawn(process.execPath, [path.join(root, "server.js")], { cwd: temp, env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test", HEEW_INTEGRATION_KEY: "client-operations-smoke-key", UNISENDER_API_BASE_URL: `http://127.0.0.1:${providerPort}/ru/api` }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
let output = "";
server.stdout.on("data", (chunk) => { output += chunk.toString(); });
server.stderr.on("data", (chunk) => { output += chunk.toString(); });

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {}); if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${origin}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const ok = (result, label, statuses = [200, 201, 202]) => { if (!statuses.includes(result.response.status)) throw new Error(`${label}: ${result.response.status} ${JSON.stringify(result.body)}`); return result.body; };

try {
  for (let attempt = 0; attempt < 80; attempt += 1) { try { if ((await fetch(`${origin}/api/settings`)).ok) break; } catch { /* starting */ } await new Promise((resolve) => setTimeout(resolve, 100)); if (attempt === 79) throw new Error(`Server did not start: ${output}`); }
  const login = ok(await request("/api/auth/login", json("POST", { identifier: "owner@ibolit.ru", password: "owner123" })), "login");
  if (!login.user?.permissions?.includes("communications.send")) throw new Error("D1 permissions are missing");
  const cookie = (await request("/api/auth/login", json("POST", { identifier: "owner@ibolit.ru", password: "owner123" }))).response.headers.get("set-cookie").split(";")[0];
  const options = ok(await request("/api/appointments/options", {}, cookie), "options");
  const client = options.clients.find((item) => item.pets?.length); const branch = options.branches[0]; const doctor = options.doctors[0];
  if (!client || !branch || !doctor) throw new Error("Appointment fixtures are missing");
  const pet = client.pets[0]; const start = "2035-06-10T09:00:00.000Z";
  const clientDetails = ok(await request(`/api/clients/${client.id}`, {}, cookie), "client details");

  const integration = ok(await request("/api/communication-integrations/unisender", json("PUT", { enabled: true, smsEnabled: true, emailEnabled: true, apiKey: "unisender-smoke-key", smsSender: "HeewTest", emailSenderName: "Айболит", emailSenderEmail: "clinic@example.test", emailListId: "123456" }), cookie), "UniSender settings");
  if (!integration.configured || "apiKey" in integration || !integration.apiKeyHint.endsWith("-key")) throw new Error("UniSender secret was exposed or not stored");
  const integrationStatus = ok(await request("/api/communication-integrations/unisender/status", {}, cookie), "UniSender status");
  if (!integrationStatus.active || "apiKeyHint" in integrationStatus) throw new Error("UniSender report visibility status is unsafe or inactive");
  ok(await request("/api/communication-integrations/unisender/test", { method: "POST" }, cookie), "UniSender test");

  ok(await request(`/api/client-operations/clients/${client.id}/consents`, json("POST", { purpose: "service", channel: "sms", granted: true, source: "smoke", version: "v1" }), cookie), "consent");
  const consentExport = await fetch(`${origin}/api/client-operations/clients/${client.id}/consents/export`, { headers: { Cookie: cookie } });
  if (!consentExport.ok || !(await consentExport.text()).includes("purpose")) throw new Error("Consent export failed");
  const template = ok(await request("/api/client-operations/templates", json("POST", { name: "D1 smoke", purpose: "service", channel: "sms", body: "Здравствуйте, {{client.name}}. Питомец: {{pet.name}}" }), cookie), "template");
  const preview = ok(await request("/api/client-operations/messages/preview", json("POST", { clientId: client.id, petId: pet.id, templateId: template.id }), cookie), "message preview").preview;
  if (!preview.body.includes(pet.name || pet.alias)) throw new Error("Message context was not rendered");
  const sent = ok(await request("/api/client-operations/messages/send", json("POST", { previewId: preview.id, idempotencyKey: "d1-smoke-message" }), cookie), "message send");
  if (sent.delivery.status !== "sent" || sent.delivery.delivered || sent.delivery.price !== 2.75) throw new Error("UniSender acceptance or price was not recorded");
  const delivered = ok(await request(`/api/client-operations/messages/${sent.delivery.id}/refresh`, { method: "POST" }, cookie), "delivery refresh");
  if (!delivered.delivered || delivered.providerStatus !== "ok_delivered") throw new Error("UniSender delivery status was not refreshed");
  if (!clientDetails.client?.email) ok(await request(`/api/clients/${client.id}`, json("PUT", { fullName: clientDetails.client.fullName, phone: clientDetails.client.phone, email: "client-operations@heew.test" }), cookie), "email fixture update");
  ok(await request(`/api/client-operations/clients/${client.id}/consents`, json("POST", { purpose: "service", channel: "email", granted: true, source: "smoke", version: "v1" }), cookie), "email consent");
  const emailTemplate = ok(await request("/api/client-operations/templates", json("POST", { name: "D1 email smoke", purpose: "service", channel: "email", subject: "Визит {{pet.name}}", body: "Здравствуйте, {{client.name}}" }), cookie), "email template");
  const emailPreview = ok(await request("/api/client-operations/messages/preview", json("POST", { clientId: client.id, petId: pet.id, templateId: emailTemplate.id }), cookie), "email preview").preview;
  const emailSent = ok(await request("/api/client-operations/messages/send", json("POST", { previewId: emailPreview.id, idempotencyKey: "d1-smoke-email" }), cookie), "email send");
  ok(await request(`/api/client-operations/messages/${emailSent.delivery.id}/refresh`, { method: "POST" }, cookie), "email delivery refresh");
  const reports = ok(await request("/api/communication-integrations/unisender/reports?days=30", {}, cookie), "UniSender reports");
  if (reports.totals.total < 2 || reports.totals.delivered < 2 || reports.channels.sms < 1 || reports.channels.email < 1 || reports.daily.length !== 30) throw new Error("UniSender report aggregation is incomplete");
  const invalidReports = await request("/api/communication-integrations/unisender/reports?days=31", {}, cookie);
  if (invalidReports.response.status !== 400) throw new Error("UniSender report period validation failed");
  const doctorCookie = (await request("/api/auth/login", json("POST", { identifier: "anna@ibolit.ru", password: "doctor123" }))).response.headers.get("set-cookie").split(";")[0];
  const forbiddenReports = await request("/api/communication-integrations/unisender/reports?days=7", {}, doctorCookie);
  const forbiddenSettings = await request("/api/communication-integrations/unisender", {}, doctorCookie);
  if (forbiddenReports.response.status !== 403 || forbiddenSettings.response.status !== 403) throw new Error("Limited role accessed UniSender reports or settings");
  if (!providerCalls.every((call) => call.authenticated) || !["sendSms", "sendEmail", "checkSms", "checkEmail"].every((method) => providerCalls.some((call) => call.method === method))) throw new Error("UniSender mock was not called securely for both channels");

  const waitlist = ok(await request("/api/client-operations/waitlist", json("POST", { clientId: client.id, petId: pet.id, reason: "Осмотр", branchIds: [branch.id], doctorIds: [doctor.id], windowFrom: "2035-06-01T00:00:00.000Z", windowTo: "2035-06-30T00:00:00.000Z", priority: 50 }), cookie), "waitlist");
  const offer = ok(await request(`/api/client-operations/waitlist/${waitlist.id}/offers`, json("POST", { branchId: branch.id, doctorId: doctor.id, appointmentAt: "2035-06-11T09:00:00.000Z", durationMinutes: 30, expiresMinutes: 30 }), cookie), "waitlist offer");
  const accepted = ok(await request(`/api/client-operations/waitlist/offers/${offer.id}/accept`, json("POST", {}), cookie), "waitlist accept");
  if (!accepted.appointmentId) throw new Error("Waitlist did not create appointment");

  const series = ok(await request("/api/client-operations/appointment-series", json("POST", { frequency: "weekly", count: 2, interval: 1, appointmentAt: start, branchId: branch.id, doctorId: doctor.id, durationMinutes: 30, reason: "Повторный осмотр", participants: [{ clientId: client.id, petId: pet.id }] }), cookie), "series");
  if (series.appointmentIds.length !== 2) throw new Error("Series occurrences are missing");
  ok(await request(`/api/client-operations/appointments/${series.appointmentIds[0]}/confirmation`, json("POST", { status: "confirmed", provider: "smoke", note: "Ответ клиента" }), cookie), "confirmation");
  const history = ok(await request(`/api/client-operations/appointments/${series.appointmentIds[0]}/confirmations`, {}, cookie), "confirmation history");
  if (!history.items.some((item) => item.toStatus === "confirmed")) throw new Error("Confirmation history is missing");
  const movedSeries = ok(await request(`/api/client-operations/appointment-series/${series.id}/reschedule`, json("POST", { scope: "future", from: start, shiftMinutes: 60 }), cookie), "series reschedule");
  if (movedSeries.appointmentIds.length !== 2) throw new Error("Series future scope is incomplete");
  ok(await request(`/api/client-operations/appointment-series/${series.id}`, json("PATCH", { scope: "future", from: start, status: "cancelled" }), cookie), "series future cancellation");

  ok(await request("/api/client-operations/booking-policy", json("PUT", { enabled: true, horizonDays: 60, leadHours: 1, cancellationHours: 24, depositReasonIds: [], depositAmount: 0 }), cookie), "booking policy");
  const identifier = clientDetails.client?.email || clientDetails.email || clientDetails.client?.phone || clientDetails.phone;
  if (!identifier) throw new Error("Client has no booking identity");
  const challenge = ok(await request("/api/public/booking/challenges", json("POST", { subdomain: login.user.subdomain, identifier })), "booking challenge");
  const verified = ok(await request(`/api/public/booking/challenges/${challenge.id}/verify`, json("POST", { code: challenge.testCode })), "booking identity");
  ok(await request("/api/public/booking/options", { headers: { Authorization: `Bearer ${verified.token}` } }), "booking options");

  ok(await request("/api/client-operations/duplicates", {}, cookie), "duplicate scan");
  ok(await request(`/api/client-operations/loyalty/${client.id}/entries`, json("POST", { entryType: "earn", points: 25, reason: "Smoke" }), cookie), "loyalty ledger");
  ok(await request(`/api/client-operations/balance/${client.id}/entries`, json("POST", { entryType: "advance", amount: 100, reason: "Smoke" }), cookie), "balance ledger");
  const loyalty = ok(await request(`/api/client-operations/loyalty/${client.id}`, {}, cookie), "loyalty read");
  if (loyalty.points < 25 || loyalty.balance < 100) throw new Error("Ledger totals are invalid");

  const followUp = ok(await request("/api/client-operations/follow-ups", json("POST", { clientId: client.id, petId: pet.id, reason: "Контроль", dueFrom: "2035-07-01T00:00:00.000Z", dueTo: "2035-07-10T00:00:00.000Z", preferredBranchId: branch.id, preferredDoctorId: doctor.id }), cookie), "follow-up");
  const replay = ok(await request("/api/client-operations/follow-ups", json("POST", { clientId: client.id, petId: pet.id, reason: "Контроль", dueFrom: "2035-07-01T00:00:00.000Z", dueTo: "2035-07-10T00:00:00.000Z" }), cookie), "follow-up replay");
  if (!replay.replayed || replay.id !== followUp.id) throw new Error("Follow-up is not idempotent");
  const fallback = ok(await request(`/api/client-operations/follow-ups/${followUp.id}/schedule`, json("POST", {}), cookie), "follow-up fallback");
  if (!fallback.fallbackTaskId || fallback.scheduled) throw new Error("Follow-up fallback task is missing");
  ok(await request(`/api/client-operations/follow-ups/${followUp.id}/status`, json("POST", { status: "contacted", reason: "Дозвонились" }), cookie), "follow-up transition");
  const overview = ok(await request("/api/client-operations/overview", {}, cookie), "overview");
  if (!overview.deliveries.length || !overview.waitlist.length || !overview.followUps.length) throw new Error("Operations overview is incomplete");
  console.log("Client operations D1 smoke passed: messages, confirmations, waitlist, series, booking identity, duplicates, ledgers, follow-ups.");
} finally {
  server.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 2_000))]);
  await new Promise((resolve) => provider.close(resolve));
  await rm(temp, { recursive: true, force: true });
}
