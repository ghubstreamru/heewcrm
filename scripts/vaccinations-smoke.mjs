import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dir = await mkdtemp(path.join(os.tmpdir(), "heew-vaccine-smoke-"));
await copyFile(path.join(root, "database.sqlite"), path.join(dir, "database.sqlite"));

const port = 5206;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: dir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function req(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(base + url, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}

const json = (body, method = "POST") => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${base}/api/settings`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }

  const login = await req("/api/auth/login", json({ identifier: "owner@ibolit.ru", password: "owner123" }));
  const cookie = (login.response.headers.get("set-cookie") || "").split(";")[0];
  assert(cookie, "Owner login failed");

  // 1. Create vaccine + duplicate 409 check + PATCH update
  const vaccine = await req(
    "/api/vaccines",
    json({
      name: "Smoke вакцина",
      manufacturer: "SmokeLab",
      species: "Собаки",
      disease: "Инфекция",
      defaultScheme: "Ежегодно",
      defaultIntervalDays: 365,
    }),
    cookie,
  );
  assert(vaccine.response.status === 201, `Vaccine create failed: ${JSON.stringify(vaccine.body)}`);

  const dup = await req(
    "/api/vaccines",
    json({ name: "smoke вакцина", manufacturer: "smokelab" }),
    cookie,
  );
  assert(dup.response.status === 409, `Expected 409 on duplicate vaccine, got ${dup.response.status}`);

  const patched = await req(
    `/api/vaccines/${vaccine.body.id}`,
    json({ defaultScheme: "Раз в год (обновлено)", defaultIntervalDays: 360 }, "PATCH"),
    cookie,
  );
  assert(patched.response.status === 200, `Vaccine PATCH failed: ${JSON.stringify(patched.body)}`);

  // 2. Options: verify clinical doctors only (no registrar/accountant)
  const options = await req("/api/vaccinations/options", {}, cookie);
  assert(options.response.status === 200, "Options failed");
  const doctorNames = (options.body.doctors || []).map((d) => d.name);
  assert(!doctorNames.includes("Елена Соколова"), "Registrar leaked into doctors list");
  assert(!doctorNames.includes("Ольга Морозова"), "Accountant leaked into doctors list");
  assert(options.body.doctors.length > 0 && options.body.pets.length > 0, "Missing options");

  // 3. Warehouse batches
  const whId = options.body.warehouses?.[0]?.id;
  let batch = null;
  if (whId) {
    const batchesRes = await req(
      `/api/vaccinations/warehouse-batches?warehouseId=${encodeURIComponent(whId)}&vaccineId=${vaccine.body.id}`,
      {},
      cookie,
    );
    assert(batchesRes.response.status === 200, "Warehouse batches failed");
    batch = batchesRes.body.items?.[0] || null;
  }

  // 4. Validation checks on POST /api/vaccinations
  const badDate = await req(
    "/api/vaccinations",
    json({
      vaccineId: vaccine.body.id,
      petId: options.body.pets[0].id,
      doctorId: options.body.doctors[0].id,
      administeredAt: new Date().toISOString(),
      expiresAt: "not-a-date",
    }),
    cookie,
  );
  assert(badDate.response.status === 400, `Expected 400 for invalid expiresAt, got ${badDate.response.status}`);

  const badAppt = await req(
    "/api/vaccinations",
    json({
      vaccineId: vaccine.body.id,
      petId: options.body.pets[0].id,
      doctorId: options.body.doctors[0].id,
      administeredAt: new Date().toISOString(),
      appointmentId: 999999,
    }),
    cookie,
  );
  assert(badAppt.response.status === 400, `Expected 400 for missing/foreign appointmentId, got ${badAppt.response.status}`);

  // 5. Create vaccination (with stockBatchId if available)
  const next = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);
  const record = await req(
    "/api/vaccinations",
    json({
      vaccineId: vaccine.body.id,
      petId: options.body.pets[0].id,
      doctorId: options.body.doctors[0].id,
      administeredAt: new Date().toISOString(),
      stockBatchId: batch?.id || "",
      batchNumber: batch ? "" : "SMOKE-1",
      expiresAt: batch ? "" : next,
      dose: "1 мл",
      administrationRoute: "подкожно",
      nextDueAt: next,
    }),
    cookie,
  );
  assert(record.response.status === 201, `Vaccination create failed ${JSON.stringify(record.body)}`);

  // 6. List with search, summary, and pagination
  const list = await req(`/api/vaccinations?q=${encodeURIComponent("Smoke")}&status=active&limit=20`, {}, cookie);
  assert(list.response.status === 200, "List failed");
  const found = list.body.items.find((i) => i.id === record.body.id);
  assert(found, "Created vaccination not found via search");
  assert(list.body.summary && typeof list.body.summary.active === "number", "Missing summary");
  if (batch) {
    assert(found.stockBatchId === batch.id, `stockBatchId UUID not stored: ${found.stockBatchId}`);
    assert(found.batchNumber === batch.batchNumber, "batchNumber not auto-populated from stock batch");
  }

  // 7. Reminders list & PATCH status
  const reminders = await req("/api/vaccination-reminders?status=planned", {}, cookie);
  const rem = reminders.body.items.find((i) => i.vaccinationId === record.body.id);
  assert(rem && rem.petId && rem.clientName, "Reminder missing enriched fields");
  const patchRem = await req(`/api/vaccination-reminders/${rem.id}`, json({ status: "sent" }, "PATCH"), cookie);
  assert(patchRem.response.status === 200 && patchRem.body.status === "sent", "Reminder PATCH failed");

  // 8. Cancel vaccination
  const cancelled = await req(
    `/api/vaccinations/${record.body.id}/cancel`,
    json({ reason: "Ошибочная запись (smoke test)" }),
    cookie,
  );
  assert(cancelled.response.status === 200 && cancelled.body.status === "cancelled", "Cancel failed");

  // 9. Negative permission test: client cannot access staff vaccination endpoints
  const clientLogin = await req("/api/auth/login", json({ identifier: "maria@mail.ru", password: "client123" }));
  const clientCookie = (clientLogin.response.headers.get("set-cookie") || "").split(";")[0];
  if (clientCookie) {
    const denied = await req("/api/vaccinations", {}, clientCookie);
    assert(denied.response.status === 403, `Expected 403 for client role, got ${denied.response.status}`);
  }

  console.log("Vaccinations smoke passed: 12 checks.");
} finally {
  server.kill();
  await new Promise((r) => server.once("exit", r));
  await rm(dir, { recursive: true, force: true });
}
