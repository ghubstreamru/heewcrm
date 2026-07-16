import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import PizZip from "pizzip";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tempDir = await mkdtemp(path.join(os.tmpdir(), "heew-import-jobs-smoke-"));
const port = 5331;
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(projectRoot, "server.js")], {
  cwd: tempDir,
  env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test", HEEW_DEMO_MODE: "1", IMPORT_STAGING_DIR: path.join(tempDir, "imports") },
  stdio: ["ignore", "pipe", "pipe"],
  windowsHide: true,
});
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });

async function request(url, options = {}, cookie = "") {
  const headers = new Headers(options.headers || {});
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
  return { response, body: await response.json().catch(() => ({})) };
}

async function login(identifier, password) {
  const result = await request("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier, password }) });
  assert.equal(result.response.status, 200, `Login failed: ${JSON.stringify(result.body)}`);
  return (result.response.headers.get("set-cookie") || "").split(";")[0];
}
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function waitForServer() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { if ((await fetch(`${baseUrl}/api/settings`)).ok) return; } catch { /* starting */ }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start: ${stderr}`);
}

async function upload(cookie, name, type, body) {
  return request("/api/import-jobs", { method: "POST", headers: { "Content-Type": type, "X-File-Name": encodeURIComponent(name) }, body }, cookie);
}

async function waitForJob(cookie, id, expected = "completed") {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const result = await request(`/api/import-jobs/${id}`, {}, cookie);
    if (result.body.job?.status === expected) return result.body.job;
    if (result.body.job?.status === "failed" && expected !== "failed") throw new Error(`Job failed: ${JSON.stringify(result.body.job.error)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Job ${id} did not reach ${expected}`);
}

try {
  await waitForServer();
  const ownerCookie = await login("owner@ibolit.ru", "owner123");
  const doctorCookie = await login("anna@ibolit.ru", "doctor123");

  const importObject = await request("/api/custom-objects", json("POST", {
    singularLabel: "Импортируемый случай",
    pluralLabel: "Импортируемые случаи",
    code: "import_case",
    icon: "clipboard-list",
    reason: "Import smoke object",
    fields: [
      { code: "external_id", label: "Внешний ID", dataType: "text", isRequired: true, isUnique: true },
      { code: "description", label: "Описание", dataType: "long_text" },
    ],
    relations: [{ code: "client", label: "Клиент", reverseLabel: "Импортируемые случаи", targetObjectCode: "client", isRequired: true }],
  }), ownerCookie);
  assert.equal(importObject.response.status, 201, JSON.stringify(importObject.body));
  const clientList = await request("/api/clients?limit=1", {}, ownerCookie);
  const clientId = String(clientList.body.items[0].id);

  const denied = await upload(doctorCookie, "clients.csv", "text/csv", Buffer.from("name\nDenied", "utf8"));
  assert.equal(denied.response.status, 403);
  assert.equal(denied.body.permission, "imports.manage");

  const csv = await upload(ownerCookie, "клиенты.csv", "text/csv", Buffer.from("Имя;Телефон\r\nАнна;+79990000000\r\n\"Иван; Петров\";+79991111111", "utf8"));
  assert.equal(csv.response.status, 202, JSON.stringify(csv.body));
  assert.equal(csv.body.job.status, "queued");
  assert.equal("storedPath" in csv.body.job, false);
  const completedCsv = await waitForJob(ownerCookie, csv.body.job.id);
  assert.equal(completedCsv.progress, 100);
  assert.deepEqual(completedCsv.result.sheets[0].headers, ["Имя", "Телефон"]);
  assert.equal(completedCsv.result.sheets[0].rowCount, 2);
  assert.equal(completedCsv.result.delimiter, ";");

  const importCsv = await upload(ownerCookie, "cases.csv", "text/csv", Buffer.from(`external_id,description,client_id\nCASE-1,Первое описание,${clientId}`, "utf8"));
  assert.equal(importCsv.response.status, 202);
  await waitForJob(ownerCookie, importCsv.body.job.id);
  const schemas = await request("/api/import-schemas", {}, ownerCookie);
  assert.ok(schemas.body.items.some((item) => item.code === "client"));
  assert.ok(schemas.body.items.some((item) => item.code === "import_case"));
  const configured = await request(`/api/import-jobs/${importCsv.body.job.id}/configure`, json("POST", {
    targetObjectCode: "import_case",
    selectedSheet: "CSV",
    mode: "create",
    mapping: [
      { columnIndex: 0, kind: "field", fieldCode: "external_id" },
      { columnIndex: 1, kind: "field", fieldCode: "description" },
      { columnIndex: 2, kind: "relation", relationCode: "client", targetMatchField: "id" },
    ],
  }), ownerCookie);
  assert.equal(configured.response.status, 200, JSON.stringify(configured.body));
  assert.equal(configured.body.job.phase, "configured");
  const preview = await request(`/api/import-jobs/${importCsv.body.job.id}/preview`, json("POST", {}), ownerCookie);
  assert.equal(preview.response.status, 200, JSON.stringify(preview.body));
  assert.deepEqual(preview.body.job.preview, { totalRows: 1, validRows: 1, createCount: 1, updateCount: 0, errorCount: 0, errors: [] });
  const confirmed = await request(`/api/import-jobs/${importCsv.body.job.id}/confirm`, json("POST", { confirmationToken: preview.body.confirmationToken }), ownerCookie);
  assert.equal(confirmed.response.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.created, 1);
  const importedRecords = await request("/api/custom-objects/import_case/records", {}, ownerCookie);
  assert.equal(importedRecords.body.items.length, 1);
  assert.equal(importedRecords.body.items[0].relations.client, clientId);
  assert.equal(importedRecords.body.items[0].values.description, "Первое описание");

  const upsertCsv = await upload(ownerCookie, "cases-upsert.csv", "text/csv", Buffer.from(`external_id,description,client_id\nCASE-1,Обновлено импортом,${clientId}`, "utf8"));
  await waitForJob(ownerCookie, upsertCsv.body.job.id);
  const configuredUpsert = await request(`/api/import-jobs/${upsertCsv.body.job.id}/configure`, json("POST", {
    targetObjectCode: "import_case", selectedSheet: "CSV", mode: "upsert", matchFieldCode: "external_id",
    mapping: [
      { columnIndex: 0, kind: "field", fieldCode: "external_id" },
      { columnIndex: 1, kind: "field", fieldCode: "description" },
      { columnIndex: 2, kind: "relation", relationCode: "client", targetMatchField: "id" },
    ],
  }), ownerCookie);
  assert.equal(configuredUpsert.response.status, 200);
  const upsertPreview = await request(`/api/import-jobs/${upsertCsv.body.job.id}/preview`, json("POST", {}), ownerCookie);
  assert.equal(upsertPreview.body.job.preview.updateCount, 1);
  const upsertConfirm = await request(`/api/import-jobs/${upsertCsv.body.job.id}/confirm`, json("POST", { confirmationToken: upsertPreview.body.confirmationToken }), ownerCookie);
  assert.equal(upsertConfirm.body.updated, 1);
  let currentRecord = (await request("/api/custom-objects/import_case/records", {}, ownerCookie)).body.items[0];
  assert.equal(currentRecord.values.description, "Обновлено импортом");
  const upsertRollback = await request(`/api/import-batches/${upsertConfirm.body.batchId}/rollback`, json("POST", { confirm: true }), ownerCookie);
  assert.equal(upsertRollback.response.status, 200);
  currentRecord = (await request("/api/custom-objects/import_case/records", {}, ownerCookie)).body.items[0];
  assert.equal(currentRecord.values.description, "Первое описание");

  const bulkPreview = await request("/api/bulk-operations/preview", json("POST", { objectCode: "import_case", recordIds: [currentRecord.id], changes: { description: "Массовое изменение" } }), ownerCookie);
  assert.equal(bulkPreview.response.status, 200, JSON.stringify(bulkPreview.body));
  assert.ok(bulkPreview.body.operationId);
  const bulkConfirm = await request(`/api/bulk-operations/${bulkPreview.body.operationId}/confirm`, json("POST", { confirmationToken: bulkPreview.body.confirmationToken }), ownerCookie);
  assert.equal(bulkConfirm.body.updated, 1);
  currentRecord = (await request("/api/custom-objects/import_case/records", {}, ownerCookie)).body.items[0];
  assert.equal(currentRecord.values.description, "Массовое изменение");
  const bulkRollback = await request(`/api/import-batches/${bulkConfirm.body.batchId}/rollback`, json("POST", { confirm: true }), ownerCookie);
  assert.equal(bulkRollback.response.status, 200);
  currentRecord = (await request("/api/custom-objects/import_case/records", {}, ownerCookie)).body.items[0];
  assert.equal(currentRecord.values.description, "Первое описание");

  const clientCsv = await upload(ownerCookie, "new-clients.csv", "text/csv", Buffer.from("full_name,email\nИмпорт Клиент,import-client@example.test", "utf8"));
  await waitForJob(ownerCookie, clientCsv.body.job.id);
  const clientConfigure = await request(`/api/import-jobs/${clientCsv.body.job.id}/configure`, json("POST", {
    targetObjectCode: "client", selectedSheet: "CSV", mode: "create",
    mapping: [{ columnIndex: 0, kind: "field", fieldCode: "full_name" }, { columnIndex: 1, kind: "field", fieldCode: "email" }],
  }), ownerCookie);
  assert.equal(clientConfigure.response.status, 200);
  const clientPreview = await request(`/api/import-jobs/${clientCsv.body.job.id}/preview`, json("POST", {}), ownerCookie);
  assert.equal(clientPreview.body.job.preview.createCount, 1);
  const clientConfirm = await request(`/api/import-jobs/${clientCsv.body.job.id}/confirm`, json("POST", { confirmationToken: clientPreview.body.confirmationToken }), ownerCookie);
  assert.equal(clientConfirm.body.created, 1);
  const importedClientList = await request("/api/clients?search=import-client@example.test", {}, ownerCookie);
  assert.ok(importedClientList.body.items.some((item) => item.email === "import-client@example.test"));
  const clientRollback = await request(`/api/import-batches/${clientConfirm.body.batchId}/rollback`, json("POST", { confirm: true }), ownerCookie);
  assert.equal(clientRollback.response.status, 200);

  const initialRollback = await request(`/api/import-batches/${confirmed.body.batchId}/rollback`, json("POST", { confirm: true }), ownerCookie);
  assert.equal(initialRollback.response.status, 200);
  const activeAfterRollback = await request("/api/custom-objects/import_case/records", {}, ownerCookie);
  assert.equal(activeAfterRollback.body.items.length, 0);
  const archivedAfterRollback = await request("/api/custom-objects/import_case/records?status=deactivated", {}, ownerCookie);
  assert.equal(archivedAfterRollback.body.items.length, 1);

  const workbook = new PizZip();
  workbook.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
  workbook.file("xl/workbook.xml", '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Клиенты" sheetId="1" r:id="rId1"/><sheet name="Питомцы" sheetId="2" r:id="rId2"/></sheets></workbook>');
  workbook.file("xl/_rels/workbook.xml.rels", '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>');
  workbook.file("xl/sharedStrings.xml", '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Имя</t></si><si><t>Email</t></si><si><t>Мария</t></si><si><t>maria@example.test</t></si><si><t>Кличка</t></si><si><t>Вид</t></si><si><t>Владелец</t></si><si><t>Барсик</t></si><si><t>Кошка</t></si></sst>');
  workbook.file("xl/worksheets/sheet1.xml", '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2" t="s"><v>3</v></c></row></sheetData></worksheet>');
  workbook.file("xl/worksheets/sheet2.xml", '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>4</v></c><c r="B1" t="s"><v>5</v></c><c r="C1" t="s"><v>6</v></c></row><row r="2"><c r="A2" t="s"><v>7</v></c><c r="B2" t="s"><v>8</v></c><c r="C2" t="s"><v>2</v></c></row></sheetData></worksheet>');
  const xlsxBuffer = workbook.generate({ type: "nodebuffer", compression: "DEFLATE" });
  const xlsx = await upload(ownerCookie, "данные.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", xlsxBuffer);
  assert.equal(xlsx.response.status, 202, JSON.stringify(xlsx.body));
  const completedXlsx = await waitForJob(ownerCookie, xlsx.body.job.id);
  assert.deepEqual(completedXlsx.result.sheets.map((sheet) => sheet.name), ["Клиенты", "Питомцы"]);
  assert.deepEqual(completedXlsx.result.sheets[1].headers, ["Кличка", "Вид", "Владелец"]);

  const malformed = await upload(ownerCookie, "broken.csv", "text/csv", Buffer.from('name\n"not closed', "utf8"));
  assert.equal(malformed.response.status, 202);
  const failed = await waitForJob(ownerCookie, malformed.body.job.id, "failed");
  assert.equal(failed.error.code, "malformed_csv");
  assert.match(failed.error.message, /кавычка/);

  const invalidXlsx = await upload(ownerCookie, "fake.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", Buffer.from("not a zip"));
  assert.equal(invalidXlsx.response.status, 415);
  assert.equal(invalidXlsx.body.error, "Файл не является корректным XLSX");

  const isolatedDb = await open({ filename: path.join(tempDir, "database.sqlite"), driver: sqlite3.Database });
  await isolatedDb.run("INSERT INTO clinics (subdomain, name) VALUES ('other-import', 'Other clinic')");
  const otherClinic = await isolatedDb.get("SELECT id FROM clinics WHERE subdomain='other-import'");
  const otherJobId = crypto.randomUUID();
  await isolatedDb.run(
    `INSERT INTO import_jobs (id, clinic_id, status, progress, file_name, stored_path, media_type, size_bytes, checksum_sha256, format, expires_at)
     VALUES (?, ?, 'completed', 100, 'other.csv', 'private-other-path', 'text/csv', 8, ?, 'csv', datetime('now', '+7 days'))`,
    [otherJobId, otherClinic.id, "0".repeat(64)],
  );
  const audit = await isolatedDb.get("SELECT payload FROM audit_log WHERE action='import.uploaded' AND entity_id=?", [csv.body.job.id]);
  assert.ok(audit);
  assert.equal(audit.payload.includes("+79990000000"), false);
  await isolatedDb.close();

  const crossTenant = await request(`/api/import-jobs/${otherJobId}`, {}, ownerCookie);
  assert.equal(crossTenant.response.status, 404);
  const list = await request("/api/import-jobs?limit=2", {}, ownerCookie);
  assert.equal(list.response.status, 200);
  assert.equal(list.body.items.length, 2);
  assert.equal(list.body.items.some((job) => job.id === otherJobId), false);

  console.log("Import jobs smoke passed: CSV/XLSX background processing, safe validation, audit, permission denial and tenant isolation.");
} finally {
  server.kill("SIGTERM");
  await new Promise((resolve) => server.once("exit", resolve));
  await rm(tempDir, { recursive: true, force: true });
}
