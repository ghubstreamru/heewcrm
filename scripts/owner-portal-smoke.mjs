import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-owner-portal-"));
const port = 5198;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], {
  cwd: temp,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
let stdout = "";
let exitCode = null;
server.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
server.on("exit", (code) => { exitCode = code; });

const request = async (url, options = {}, cookie = "") => {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${base}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
};
const login = async (identifier, password) => {
  const result = await request("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier, password }) });
  if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
};
const waitForServer = async () => {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    try { if ((await fetch(`${base}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start (exit ${exitCode}). stdout: ${stdout}\nstderr: ${stderr}`);
};

try {
  await waitForServer();
  const clientCookie = await login("maria@mail.ru", "client123");
  const db = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  const member = await db.get("SELECT id,clinic_id,account_id FROM memberships WHERE account_id=(SELECT id FROM accounts WHERE email=?) AND role='client'", ["maria@mail.ru"]);
  if (!member) throw new Error("Client membership fixture is missing");
  const owned = await db.run("INSERT INTO clients (clinic_id,full_name,email,status) VALUES (?,?,?,'active')", [member.clinic_id, "Мария Портал", "portal-owner@heew.test"]);
  const pet = await db.run("INSERT INTO pets (clinic_id,client_id,alias,type,breed,sex,status) VALUES (?,?,?,'cat','Британская','female','active')", [member.clinic_id, owned.lastID, "Луна"]);
  const foreignClient = await db.run("INSERT INTO clients (clinic_id,full_name,status) VALUES (?,?,'active')", [member.clinic_id, "Чужой владелец"]);
  await db.run("INSERT INTO pets (clinic_id,client_id,alias,type,status) VALUES (?,?,?,'dog','active')", [member.clinic_id, foreignClient.lastID, "Чужой"]);
  await db.run("INSERT INTO client_portal_bindings (clinic_id,membership_id,client_id,role_in_family,status,accepted_at) VALUES (?,?,?,'primary','active',CURRENT_TIMESTAMP)", [member.clinic_id, member.id, owned.lastID]);
  await db.close();

  const bootstrap = await request("/api/portal/bootstrap", {}, clientCookie);
  if (!bootstrap.response.ok || bootstrap.body.pets.length !== 1 || bootstrap.body.pets[0].id !== pet.lastID || bootstrap.body.binding.roleInFamily !== "primary") throw new Error(`Portal bootstrap failed: ${JSON.stringify(bootstrap.body)}`);
  const detail = await request(`/api/portal/pets/${pet.lastID}`, {}, clientCookie);
  if (!detail.response.ok || detail.body.pet.alias !== "Луна") throw new Error("Portal pet detail failed");
  const hidden = await request(`/api/portal/pets/${foreignClient.lastID + 1}`, {}, clientCookie);
  if (hidden.response.status !== 404) throw new Error("Portal exposed an unavailable pet");
  const ownerCookie = await login("owner@ibolit.ru", "owner123");
  const denied = await request("/api/portal/bootstrap", {}, ownerCookie);
  if (denied.response.status !== 403) throw new Error("Employee role entered owner portal");

  const photoUpdate = await request(`/api/portal/pets/${pet.lastID}/photo`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ photoDataUrl: "data:image/webp;base64,UklGRkAAAABXRUJQVlA4IDQAAADwAQCdASoBAAEAAQAcJaACdLoAAP7/2QAA" }),
  }, clientCookie);
  if (!photoUpdate.response.ok || !photoUpdate.body.photoDataUrl) throw new Error("Photo update failed");

  const prefUpdate = await request(`/api/portal/pets/${pet.lastID}/preferences`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accent: "peach", primaryFocus: "health", showWeight: false }),
  }, clientCookie);
  if (!prefUpdate.response.ok || prefUpdate.body.preferences.accent !== "peach") throw new Error("Preferences update failed");

  const updatedDetail = await request(`/api/portal/pets/${pet.lastID}`, {}, clientCookie);
  if (updatedDetail.body.pet.preferences.accent !== "peach" || !updatedDetail.body.pet.photoDataUrl) throw new Error("Detail did not reflect updated preferences or photo");

  // Check 8: Врачебная карточка питомца в клинике не должна содержать персональное фото владельца
  const dbCheck = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  const rawPet = await dbCheck.get("SELECT photo_data_url FROM pets WHERE id=?", [pet.lastID]);
  if (rawPet.photo_data_url) throw new Error("Owner photo leaked into clinical pets table!");

  // Fixtures for D4.5.2: Medical records, prescriptions, vaccinations, and issued documents
  const completedRec = await dbCheck.run(
    `INSERT INTO medical_records
       (clinic_id, client_id, pet_id, doctor_name, complaint, diagnosis, recommendation, description, weight, temperature, status)
     VALUES (?, ?, ?, 'Д-р Айболит', 'Вялость и снижение аппетита', 'Острый гастрит', 'Диетическое питание Purina EN на 14 дней', 'Живот мягкий, болезненный в эпигастрии', 4.2, 38.6, 'completed')`,
    [member.clinic_id, owned.lastID, pet.lastID],
  );

  await dbCheck.run(
    `INSERT INTO medical_records
       (clinic_id, client_id, pet_id, doctor_name, complaint, diagnosis, status)
     VALUES (?, ?, ?, 'Д-р Черновик', 'Черновик жалобы', 'Черновик диагноза', 'draft')`,
    [member.clinic_id, owned.lastID, pet.lastID],
  );

  await dbCheck.run(
    `INSERT INTO medical_record_items
       (clinic_id, medical_record_id, item_type, name, dosage, frequency, duration, details, status)
     VALUES (?, ?, 'medication', 'Омепразол 10 мг', '1/4 капсулы', '1 раз в день утром', '10 дней', 'За 30 минут до еды', 'active')`,
    [member.clinic_id, completedRec.lastID],
  );

  const vaccineCat = await dbCheck.run(
    `INSERT INTO vaccine_catalog (clinic_id, name, manufacturer, disease, status)
     VALUES (?, 'Пуревакс RCP', 'Boehringer Ingelheim', 'Панлейкопения, калицивироз, ринотрахеит', 'active')`,
    [member.clinic_id],
  );

  await dbCheck.run(
    `INSERT INTO vaccination_records
       (clinic_id, vaccine_id, pet_id, client_id, administered_at, batch_number, next_due_at, status)
     VALUES (?, ?, ?, ?, '2026-06-15 11:00:00', 'BCH-9921', '2027-06-15', 'active')`,
    [member.clinic_id, vaccineCat.lastID, pet.lastID, owned.lastID],
  );

  const doc = await dbCheck.run(
    `INSERT INTO issued_documents
       (clinic_id, template_version, client_id, pet_id, form_type, title, rendered_html, content_hash)
     VALUES (?, 1, ?, ?, 'discharge_summary', 'Выписка из истории болезни №42', '<html><body><h1>Выписка Луны</h1><p>Острый гастрит</p></body></html>', 'hash-123')`,
    [member.clinic_id, owned.lastID, pet.lastID],
  );
  await dbCheck.close();

  // Check 9: GET /api/portal/pets/:id/health returns sanitized health data
  const healthRes = await request(`/api/portal/pets/${pet.lastID}/health`, {}, clientCookie);
  if (!healthRes.response.ok) throw new Error(`Health fetch failed: ${JSON.stringify(healthRes.body)}`);
  if (healthRes.body.timeline.length < 3) throw new Error(`Timeline incomplete: expected >=3 events, got ${healthRes.body.timeline.length}`);
  if (healthRes.body.prescriptions.length !== 1 || healthRes.body.prescriptions[0].name !== "Омепразол 10 мг") throw new Error("Prescription not found in health data");
  if (healthRes.body.vaccinations.length !== 1 || healthRes.body.vaccinations[0].batchNumber !== "BCH-9921") throw new Error("Vaccination not found in health data");
  if (healthRes.body.documents.length !== 1 || healthRes.body.documents[0].id !== doc.lastID) throw new Error("Document not found in health data");

  // Check 10: Redaction Boundary: Draft medical records MUST NOT be returned in timeline
  const leakedDraft = healthRes.body.timeline.find((e) => e.title.includes("Черновик"));
  if (leakedDraft) throw new Error("Draft medical record leaked into owner portal!");

  // Check 11: GET /api/portal/documents/:id returns document and HTML view
  const docRes = await request(`/api/portal/documents/${doc.lastID}`, {}, clientCookie);
  if (!docRes.response.ok || !docRes.body.document.html.includes("Выписка Луны")) throw new Error("Document detail failed");
  const htmlRes = await request(`/api/portal/documents/${doc.lastID}?view=html`, {}, clientCookie);
  if (!htmlRes.response.ok || !htmlRes.response.headers.get("content-type")?.includes("text/html")) throw new Error("Document HTML view failed");

  // Check 12: Negative test: view_medical=0 blocks access to health data
  const dbAccess = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  await dbAccess.run(
    "UPDATE pet_access SET view_medical=0 WHERE clinic_id=? AND pet_id=? AND membership_id=?",
    [member.clinic_id, pet.lastID, member.id],
  );
  await dbAccess.close();

  const deniedHealth = await request(`/api/portal/pets/${pet.lastID}/health`, {}, clientCookie);
  if (deniedHealth.response.status !== 403) throw new Error("Health endpoint did not enforce view_medical permission");

  // Check 13: Negative test: accessing foreign pet document returns 403
  const foreignDocRes = await request(`/api/portal/documents/${doc.lastID}`, {}, ownerCookie);
  if (foreignDocRes.response.status !== 403) throw new Error("Document endpoint allowed access to employee/foreign user");

  // D4.5.3: Check 14: Create invoice with items and payments
  const dbFin = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  const clinicRow = await dbFin.get("SELECT subdomain FROM clinics WHERE id=? LIMIT 1", [member.clinic_id]);
  const subdomain = clinicRow?.subdomain || "ibolit";
  const branchRow = await dbFin.get("SELECT id FROM clinic_branches WHERE subdomain=? LIMIT 1", [subdomain]);
  const branchId = branchRow ? branchRow.id : 1;
  const inv = await dbFin.run(
    `INSERT INTO clinic_invoices (subdomain, clinic_id, client_id, canonical_client_id, pet_id, invoice_date, status, amount, paid_amount)
     VALUES (?, ?, ?, ?, ?, '2026-08-15 12:00:00', 'paid', 4500, 4500)`,
    [subdomain, branchId, owned.lastID, owned.lastID, pet.lastID],
  );
  await dbFin.run(
    `INSERT INTO clinic_invoice_items (invoice_id, item_type, name, quantity, unit_price, total)
     VALUES (?, 'service', 'Комплексный осмотр', 1, 2000, 2000),
            (?, 'product', 'Омепразол вет 20мг', 1, 1500, 1500),
            (?, 'service', 'Вакцинация Нобивак', 1, 1000, 1000)`,
    [inv.lastID, inv.lastID, inv.lastID],
  );
  await dbFin.run(
    `INSERT INTO clinic_finance_operations (clinic_id, branch_id, invoice_id, operation_type, amount, method)
     VALUES (?, ?, ?, 'payment', 4500, 'card')`,
    [member.clinic_id, branchId, inv.lastID],
  );
  await dbFin.close();

  // Check 15: GET /api/portal/finances returns structured analytics
  const finRes = await request("/api/portal/finances", {}, clientCookie);
  if (!finRes.response.ok) throw new Error(`Finances endpoint failed: ${finRes.response.status}`);
  if (finRes.body.summary.totalSpent < 4500) throw new Error(`Expected totalSpent >= 4500, got ${finRes.body.summary.totalSpent}`);
  if (!Array.isArray(finRes.body.monthlyTrends) || finRes.body.monthlyTrends.length !== 6) throw new Error("Monthly trends invalid");
  if (!Array.isArray(finRes.body.categoryBreakdown) || finRes.body.categoryBreakdown.length !== 4) throw new Error("Category breakdown invalid");
  const pharmacyCat = finRes.body.categoryBreakdown.find((c) => c.category.includes("Медикаменты"));
  if (!pharmacyCat || pharmacyCat.amount !== 1500) throw new Error("Pharmacy category calculation incorrect");

  // Check 16: Redaction Boundary: ensure no internal cost, margin or accounting leakage
  const returnedInv = finRes.body.invoices.find((i) => i.id === inv.lastID);
  if (!returnedInv || returnedInv.items.length !== 3) throw new Error("Invoice items missing or malformed");
  for (const item of returnedInv.items) {
    if ("cost" in item || "margin" in item || "supplier" in item) {
      throw new Error("Consumer Redaction Boundary breached: cost/margin leaked!");
    }
  }

  // Check 17: GET /api/portal/invoices/:id/receipt?view=html returns clean receipt HTML
  const receiptRes = await request(`/api/portal/invoices/${inv.lastID}/receipt?view=html`, {}, clientCookie);
  if (!receiptRes.response.ok || !receiptRes.response.headers.get("content-type")?.includes("text/html")) {
    throw new Error("Invoice receipt HTML view failed");
  }

  // Check 18: Negative test: pet_access.finance = 0 restricts access with 403
  const dbFinRestricted = await open({ filename: path.join(temp, "database.sqlite"), driver: sqlite3.Database });
  await dbFinRestricted.run(
    "UPDATE pet_access SET finance=0 WHERE clinic_id=? AND pet_id=? AND membership_id=?",
    [member.clinic_id, pet.lastID, member.id],
  );
  await dbFinRestricted.close();

  const deniedFinance = await request(`/api/portal/finances?petId=${pet.lastID}`, {}, clientCookie);
  if (deniedFinance.response.status !== 403) throw new Error("Finances endpoint did not enforce pet finance permission");

  console.log("owner-portal smoke: 18 checks passed");
} finally {
  server.kill("SIGTERM");
  await new Promise((resolve) => server.once("exit", resolve)).catch(() => {});
  await rm(temp, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }).catch(() => {});
}
