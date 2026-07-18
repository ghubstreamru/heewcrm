import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-client-operations-"));
await copyFile(process.env.CLIENT_OPERATIONS_SMOKE_DATABASE || path.join(root, "database.sqlite"), path.join(temp, "database.sqlite"));
const port = 5291;
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], { cwd: temp, env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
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

  ok(await request(`/api/client-operations/clients/${client.id}/consents`, json("POST", { purpose: "service", channel: "sms", granted: true, source: "smoke", version: "v1" }), cookie), "consent");
  const consentExport = await fetch(`${origin}/api/client-operations/clients/${client.id}/consents/export`, { headers: { Cookie: cookie } });
  if (!consentExport.ok || !(await consentExport.text()).includes("purpose")) throw new Error("Consent export failed");
  const template = ok(await request("/api/client-operations/templates", json("POST", { name: "D1 smoke", purpose: "service", channel: "sms", body: "Здравствуйте, {{client.name}}. Питомец: {{pet.name}}" }), cookie), "template");
  const preview = ok(await request("/api/client-operations/messages/preview", json("POST", { clientId: client.id, petId: pet.id, templateId: template.id }), cookie), "message preview").preview;
  if (!preview.body.includes(pet.name || pet.alias)) throw new Error("Message context was not rendered");
  const queued = ok(await request("/api/client-operations/messages/send", json("POST", { previewId: preview.id, idempotencyKey: "d1-smoke-message" }), cookie), "message queue");
  if (queued.delivery.status !== "queued" || queued.delivery.delivered) throw new Error("Queued delivery was treated as delivered");
  ok(await request(`/api/client-operations/messages/${queued.delivery.id}/status`, json("PATCH", { status: "delivered", provider: "smoke", providerId: "provider-1" }), cookie), "delivery update");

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
  const clientDetails = ok(await request(`/api/clients/${client.id}`, {}, cookie), "client details");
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
  await rm(temp, { recursive: true, force: true });
}
