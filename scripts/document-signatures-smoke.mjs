import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-signatures-"));
const databasePath = path.join(temp, "database.sqlite");
await copyFile(process.env.DOCUMENT_SIGNATURES_SMOKE_DATABASE || path.join(root, "database.sqlite"), databasePath);
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const context = await fixture.get(`SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE a.email='owner@ibolit.ru' LIMIT 1`);
const branch = context && await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' LIMIT 1", [context.subdomain]);
const patient = context && await fixture.get("SELECT c.id clientId,p.id petId FROM clients c JOIN pets p ON p.client_id=c.id AND p.clinic_id=c.clinic_id WHERE c.clinic_id=? AND c.status='active' AND p.status='active' LIMIT 1", [context.clinicId]);
const doctor = context && await fixture.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' LIMIT 1", [context.clinicId]);
if (!context || !branch || !patient || !doctor) throw new Error("Document signature fixture is incomplete");
const appointmentAt = new Date(Date.now() + 86400000).toISOString();
const appointment = await fixture.run(`INSERT INTO clinic_appointments
  (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason,status,channel,amount)
  SELECT ?,?,?,?,?,a.name,c.full_name,p.alias,?,30,'Подпись D2.6','planned','other',0
  FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN clients c ON c.id=? JOIN pets p ON p.id=? WHERE m.id=?`,
  [context.subdomain,branch.id,patient.clientId,patient.petId,doctor.id,appointmentAt,patient.clientId,patient.petId,doctor.id]);
const ownerAccount = await fixture.get("SELECT id FROM accounts WHERE email='owner@ibolit.ru'");
const issuedHtml = "<h1>Памятка D2.6</h1><p>Проверяемый неизменяемый экземпляр</p>";
const issuedDocument = await fixture.run(`INSERT INTO issued_documents
  (clinic_id,template_id,template_version,client_id,pet_id,form_type,title,format,rendered_html,rendered_docx_base64,variables_json,content_hash,issued_by_account_id)
  VALUES (?,NULL,1,?,?,'other','Памятка D2.6','html',?,'','{}',?,?)`,
  [context.clinicId,patient.clientId,patient.petId,issuedHtml,crypto.createHash("sha256").update(issuedHtml).digest("hex"),ownerAccount.id]);
await fixture.close();

const port = 5532, origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], { cwd: temp, env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
let stderr = ""; server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
const json = (body, method = "POST") => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function request(url, options = {}, cookie = "") { const headers = new Headers(options.headers || {}); if (cookie) headers.set("Cookie", cookie); const response = await fetch(`${origin}${url}`, { ...options, headers }); return { response, body: await response.json().catch(() => ({})) }; }
async function login(identifier, password) { const result = await request("/api/auth/login", json({ identifier, password })); if (!result.response.ok) throw new Error(`Login failed: ${JSON.stringify(result.body)}`); return { cookie: (result.response.headers.get("set-cookie") || "").split(";")[0], user: result.body.user }; }
async function wait() { for (let i = 0; i < 240; i += 1) { try { if ((await fetch(`${origin}/api/settings`)).ok) return; } catch { /* starting */ } await new Promise((resolve) => setTimeout(resolve, 100)); } throw new Error(`Server did not start: ${stderr}`); }
let checks = 0; function check(condition, message) { checks += 1; if (!condition) throw new Error(message); } function ok(result, label) { check(result.response.ok, `${label}: ${result.response.status} ${JSON.stringify(result.body)}`); return result.body; }

try {
  await wait();
  const owner = await login("owner@ibolit.ru", "owner123");
  const doctorUser = await login("anna@ibolit.ru", "doctor123");
  const client = await login("maria@mail.ru", "client123");
  check(doctorUser.user.permissions.includes("document_signatures.view") && doctorUser.user.permissions.includes("document_signatures.sign"), "Doctor signature permissions are missing");
  const issuedRead = ok(await request(`/api/issued-documents/${issuedDocument.lastID}`, {}, owner.cookie), "read verified issued document");
  check(issuedRead.verification.status === "valid" && issuedRead.document.html === issuedHtml, "Issued document was not read from a verified immutable snapshot");
  const issuedEnvelope = ok(await request(`/api/legal-documents/issued_document/${issuedDocument.lastID}`, {}, owner.cookie), "read issued envelope");
  check(issuedEnvelope.versions.length === 1 && issuedEnvelope.versions[0].snapshot.document.title === "Памятка D2.6", "Issued document backfill snapshot is invalid");
  const issuedSigned = ok(await request(`/api/legal-documents/issued_document/${issuedDocument.lastID}/sign`, json({ password: "owner123", purpose: "document_issue", confirmed: true }), owner.cookie), "sign issued document");
  check(issuedSigned.envelope.integrity === "valid" && issuedSigned.envelope.versions[0].signatures.length === 1, "Issued document signature is invalid");
  const issuedForbidden = await request(`/api/legal-documents/issued_document/${issuedDocument.lastID}`, {}, client.cookie);
  check(issuedForbidden.response.status === 403, "Client accessed staff signature envelope for issued document");
  const started = ok(await request(`/api/appointments/${appointment.lastID}/start`, json({}), owner.cookie), "start appointment");
  ok(await request(`/api/appointments/${appointment.lastID}/workspace`, json({ complaint: "Кашель два дня", description: "Состояние стабильное", diagnosis: "Трахеит", recommendation: "Контроль через неделю", weight: 8.2, temperature: 38.4, recordType: "consultation" }, "PUT"), owner.cookie), "save medical record");
  ok(await request(`/api/appointments/${appointment.lastID}/status`, json({ status: "completed", resultCode: "follow_up", note: "Контроль через неделю" }), owner.cookie), "complete appointment");

  const forbidden = await request(`/api/legal-documents/medical_record/${started.medicalRecordId}`, {}, client.cookie);
  check(forbidden.response.status === 403, "Client accessed medical signature envelope");
  const initial = ok(await request(`/api/legal-documents/medical_record/${started.medicalRecordId}`, {}, doctorUser.cookie), "read initial envelope");
  check(initial.integrity === "valid" && initial.versions.length === 1, "Initial immutable version is invalid");
  check(initial.versions[0].snapshot.record.diagnosis.includes("Трахеит") && initial.versions[0].snapshotHash.length === 64, "Signed snapshot content or hash is invalid");

  const noConfirmation = await request(`/api/legal-documents/medical_record/${started.medicalRecordId}/sign`, json({ password: "doctor123", purpose: "author_approval", confirmed: false }), doctorUser.cookie);
  check(noConfirmation.response.status === 400, "Signature without explicit confirmation was accepted");
  const wrongPassword = await request(`/api/legal-documents/medical_record/${started.medicalRecordId}/sign`, json({ password: "wrong", purpose: "author_approval", confirmed: true }), doctorUser.cookie);
  check(wrongPassword.response.status === 401, "Signature with wrong password was accepted");
  const signed = ok(await request(`/api/legal-documents/medical_record/${started.medicalRecordId}/sign`, json({ password: "doctor123", purpose: "author_approval", confirmed: true }), doctorUser.cookie), "sign initial version");
  check(signed.envelope.integrity === "valid" && signed.envelope.versions[0].signatures[0].signer.name, "Signer identity or proof is missing");
  const duplicate = await request(`/api/legal-documents/medical_record/${started.medicalRecordId}/sign`, json({ password: "doctor123", purpose: "author_approval", confirmed: true }), doctorUser.cookie);
  check(duplicate.response.status === 409, "Duplicate signature was accepted");

  ok(await request(`/api/medical-records/${started.medicalRecordId}/addenda`, json({ content: "Дополнение: контрольный осмотр без ухудшения" }), owner.cookie), "create correction addendum");
  const corrected = ok(await request(`/api/legal-documents/medical_record/${started.medicalRecordId}`, {}, doctorUser.cookie), "read correction envelope");
  check(corrected.versions.length === 2 && corrected.versions[0].versionKind === "correction" && corrected.versions[0].previousVersionId === corrected.versions[1].id, "Correction did not create a chained version");
  check(corrected.versions[1].signatures.length === 1 && corrected.versions[0].signatures.length === 0, "Prior signature was incorrectly moved to correction");
  const correctionSignature = ok(await request(`/api/legal-documents/medical_record/${started.medicalRecordId}/sign`, json({ password: "doctor123", purpose: "clinical_correction", confirmed: true }), doctorUser.cookie), "sign correction");
  check(correctionSignature.envelope.integrity === "valid", "Correction signature proof is invalid");
  const exported = ok(await request(`/api/legal-documents/medical_record/${started.medicalRecordId}/export`, {}, owner.cookie), "verified export");
  check(exported.verification.status === "valid" && exported.versions.length === 2, "Export did not verify every version");

  const verification = await open({ filename: databasePath, driver: sqlite3.Database });
  const row = await verification.get("SELECT id FROM legal_document_versions WHERE clinic_id=? AND source_type='medical_record' AND source_id=? ORDER BY version_number DESC LIMIT 1", [context.clinicId, String(started.medicalRecordId)]);
  let versionImmutable = false; try { await verification.run("UPDATE legal_document_versions SET snapshot_hash=? WHERE id=?", ["0".repeat(64), row.id]); } catch { versionImmutable = true; }
  let signatureImmutable = false; try { await verification.run("DELETE FROM legal_document_signatures WHERE version_id=?", [row.id]); } catch { signatureImmutable = true; }
  const auditCount = await verification.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type='legal_document_version'", [context.clinicId]);
  await verification.close();
  check(versionImmutable && signatureImmutable, "Database allowed mutation of a legal version or signature");
  check(Number(auditCount.count) >= 3, "Signature and export audit trail is incomplete");
  console.log(`Document signatures D2.6 smoke passed: ${checks} checks.`);
} finally {
  server.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 2000))]);
  await rm(temp, { recursive: true, force: true });
}
