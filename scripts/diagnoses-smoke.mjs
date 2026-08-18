import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-diagnoses-"));
const databasePath = path.join(temp, "database.sqlite");
await copyFile(process.env.DIAGNOSES_SMOKE_DATABASE || path.join(root, "database.sqlite"), databasePath);
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const context = await fixture.get(`SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE a.email='owner@ibolit.ru' LIMIT 1`);
const branch = context && await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' LIMIT 1", [context.subdomain]);
const patient = context && await fixture.get("SELECT c.id clientId,p.id petId,COALESCE(NULLIF(p.type,''),'other') petType FROM clients c JOIN pets p ON p.client_id=c.id AND p.clinic_id=c.clinic_id WHERE c.clinic_id=? AND c.status='active' AND p.status='active' LIMIT 1", [context.clinicId]);
const doctor = context && await fixture.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' LIMIT 1", [context.clinicId]);
if (!context || !branch || !patient || !doctor) throw new Error("Diagnosis fixture is incomplete");
const appointmentAt = new Date(Date.now() + 86400000).toISOString();
const appointment = await fixture.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason,status,channel,amount) SELECT ?,?,?,?,?,a.name,c.full_name,p.alias,?,30,'Диагноз D2.2','planned','other',0 FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN clients c ON c.id=? JOIN pets p ON p.id=? WHERE m.id=?`, [context.subdomain,branch.id,patient.clientId,patient.petId,doctor.id,appointmentAt,patient.clientId,patient.petId,doctor.id]);
await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,staff_size) VALUES ('foreign-diagnosis-smoke','Чужая клиника','','','')");
const foreignClinic = await fixture.get("SELECT id FROM clinics WHERE subdomain='foreign-diagnosis-smoke'");
await fixture.close();

const port = 5524;
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], { cwd: temp, env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
let stderr = "";
server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function request(url, options = {}, cookie = "") { const headers = new Headers(options.headers || {}); if (cookie) headers.set("Cookie", cookie); const response = await fetch(`${origin}${url}`, { ...options, headers }); return { response, body: await response.json().catch(() => ({})) }; }
function ok(result, label) { if (!result.response.ok) throw new Error(`${label}: ${result.response.status} ${JSON.stringify(result.body)}`); return result.body; }
async function login(identifier, password) { const result = await request("/api/auth/login", json("POST", { identifier, password })); return { cookie: (result.response.headers.get("set-cookie") || "").split(";")[0], user: result.body.user }; }
async function waitForServer() { for (let attempt = 0; attempt < 120; attempt += 1) { try { if ((await fetch(`${origin}/api/settings`)).ok) return; } catch { /* starting */ } await new Promise((resolve) => setTimeout(resolve, 100)); } throw new Error(`Server did not start: ${stderr}`); }

try {
  await waitForServer();
  const owner = await login("owner@ibolit.ru", "owner123");
  const doctorUser = await login("anna@ibolit.ru", "doctor123");
  const client = await login("maria@mail.ru", "client123");
  if (!owner.cookie || !doctorUser.cookie || !client.cookie) throw new Error("Diagnosis role login failed");
  for (const permission of ["diagnoses.view", "diagnoses.use"])
    if (!doctorUser.user.permissions.includes(permission)) throw new Error(`Existing doctor role is missing ${permission}`);
  if (doctorUser.user.permissions.includes("diagnoses.manage")) throw new Error("Doctor unexpectedly manages diagnosis catalog");

  const catalog = ok(await request("/api/diagnoses", json("POST", { code: "acute_gastritis", label: "Острый гастрит", synonyms: ["гастрит", "острое воспаление желудка"], speciesScope: [patient.petType] }), owner.cookie), "create diagnosis").diagnosis;
  if (catalog.code !== "acute_gastritis" || catalog.speciesScope[0] !== patient.petType) throw new Error("Diagnosis catalog normalization failed");
  const duplicate = await request("/api/diagnoses", json("POST", { code: "acute_gastritis", label: "Дубль", speciesScope: ["all"] }), owner.cookie);
  if (duplicate.response.status !== 409) throw new Error("Duplicate diagnosis code was accepted");
  const immutable = await request(`/api/diagnoses/${catalog.id}`, json("PUT", { code: "changed_code", label: catalog.label }), owner.cookie);
  if (immutable.response.status !== 409) throw new Error("Diagnosis code was changed");
  const synonymSearch = ok(await request("/api/diagnoses?query=воспаление", {}, doctorUser.cookie), "synonym search");
  if (!synonymSearch.items.some((item) => item.id === catalog.id)) throw new Error("Diagnosis synonym search failed");
  const deniedManage = await request("/api/diagnoses", json("POST", { code: "doctor_write", label: "Нельзя", speciesScope: ["all"] }), doctorUser.cookie);
  if (deniedManage.response.status !== 403) throw new Error("Doctor managed the shared diagnosis catalog");

  ok(await request(`/api/diagnoses/${catalog.id}/favorite`, json("POST", {}), doctorUser.cookie), "favorite diagnosis");
  const doctorCatalog = ok(await request("/api/diagnoses", {}, doctorUser.cookie), "doctor catalog");
  const ownerCatalog = ok(await request("/api/diagnoses", {}, owner.cookie), "owner catalog");
  if (!doctorCatalog.items.find((item) => item.id === catalog.id)?.favorite || ownerCatalog.items.find((item) => item.id === catalog.id)?.favorite) throw new Error("Diagnosis favorite is not personal");

  const started = ok(await request(`/api/appointments/${appointment.lastID}/start`, json("POST", {}), doctorUser.cookie), "start appointment");
  const recordId = started.medicalRecordId;
  ok(await request(`/api/appointments/${appointment.lastID}/workspace`, json("PUT", { complaint: "Рвота", description: "Осмотр", diagnosis: "Свободный текст сохранён", recommendation: "Наблюдение", recordType: "consultation" }), doctorUser.cookie), "save legacy-compatible diagnosis");
  const structured = ok(await request(`/api/medical-records/${recordId}/diagnoses`, json("POST", { diagnosisId: catalog.id, status: "preliminary", clinicalNote: "Требует подтверждения" }), doctorUser.cookie), "add preliminary diagnosis");
  if (structured.status !== "preliminary" || structured.label !== "Острый гастрит") throw new Error("Preliminary diagnosis is invalid");
  const duplicateRecordDiagnosis = await request(`/api/medical-records/${recordId}/diagnoses`, json("POST", { diagnosisId: catalog.id, status: "confirmed" }), doctorUser.cookie);
  if (duplicateRecordDiagnosis.response.status !== 409) throw new Error("Duplicate record diagnosis was accepted");
  const episode = ok(await request(`/api/clinical-episodes/appointments/${appointment.lastID}`, {}, doctorUser.cookie), "episode diagnoses");
  if (episode.structuredDiagnoses[0]?.id !== structured.id || !episode.readiness.steps.find((item) => item.code === "diagnosis")?.complete) throw new Error("Structured diagnosis did not complete episode readiness");
  const confirmed = ok(await request(`/api/medical-record-diagnoses/${structured.id}/confirm`, json("POST", {}), doctorUser.cookie), "confirm diagnosis");
  if (confirmed.status !== "confirmed") throw new Error("Diagnosis was not confirmed");
  const confirmReplay = ok(await request(`/api/medical-record-diagnoses/${structured.id}/confirm`, json("POST", {}), doctorUser.cookie), "confirm replay");
  if (!confirmReplay.replayed) throw new Error("Diagnosis confirmation is not replay-safe");

  const otherSpecies = patient.petType === "cat" ? "dog" : "cat";
  const mismatchCatalog = ok(await request("/api/diagnoses", json("POST", { code: "species_mismatch", label: "Чужой вид", synonyms: [], speciesScope: [otherSpecies] }), owner.cookie), "species diagnosis").diagnosis;
  const mismatch = await request(`/api/medical-records/${recordId}/diagnoses`, json("POST", { diagnosisId: mismatchCatalog.id, status: "preliminary" }), doctorUser.cookie);
  if (mismatch.response.status !== 409) throw new Error("Species-incompatible diagnosis was added");
  const secondCatalog = ok(await request("/api/diagnoses", json("POST", { code: "followup_required", label: "Требуется наблюдение", synonyms: [], speciesScope: ["all"] }), owner.cookie), "second diagnosis").diagnosis;
  const second = ok(await request(`/api/medical-records/${recordId}/diagnoses`, json("POST", { diagnosisId: secondCatalog.id, status: "preliminary" }), doctorUser.cookie), "second preliminary diagnosis");

  const renamed = ok(await request(`/api/diagnoses/${catalog.id}`, json("PUT", { label: "Гастрит острый", synonyms: ["гастрит"], speciesScope: [patient.petType] }), owner.cookie), "rename diagnosis").diagnosis;
  if (renamed.label !== "Гастрит острый") throw new Error("Diagnosis label update failed");
  const deactivated = ok(await request(`/api/diagnoses/${catalog.id}/deactivate`, json("POST", {}), owner.cookie), "deactivate diagnosis").diagnosis;
  if (deactivated.status !== "deactivated") throw new Error("Diagnosis deactivation failed");
  const hidden = ok(await request("/api/diagnoses?query=acute_gastritis", {}, doctorUser.cookie), "active catalog after deactivate");
  if (hidden.items.length) throw new Error("Deactivated diagnosis remains selectable");
  const deniedArchiveList = await request("/api/diagnoses?includeDeactivated=true", {}, doctorUser.cookie);
  if (deniedArchiveList.response.status !== 403) throw new Error("Doctor listed deactivated catalog entries");
  const archived = ok(await request("/api/diagnoses?includeDeactivated=true", {}, owner.cookie), "deactivated catalog");
  if (!archived.items.find((item) => item.id === catalog.id && item.status === "deactivated")) throw new Error("Manager cannot inspect deactivated diagnosis");
  const record = ok(await request(`/api/medical-records/${recordId}`, {}, doctorUser.cookie), "record diagnosis snapshot");
  const historical = record.structuredDiagnoses.find((item) => item.id === structured.id);
  if (historical?.label !== "Острый гастрит" || historical?.catalogStatus !== "deactivated" || record.record.diagnosis !== "Свободный текст сохранён") throw new Error("Diagnosis snapshot or legacy text was rewritten");
  ok(await request(`/api/diagnoses/${catalog.id}/restore`, json("POST", {}), owner.cookie), "restore diagnosis");

  const directDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const foreignId = crypto.randomUUID();
  await directDb.run("INSERT INTO diagnosis_catalog (id,clinic_id,code,label,synonyms_json,species_scope_json) VALUES (?,?,?,'Чужой диагноз','[]','[\"all\"]')", [foreignId, foreignClinic.id, "foreign_diagnosis"]);
  await directDb.close();
  const foreignFavorite = await request(`/api/diagnoses/${foreignId}/favorite`, json("POST", {}), doctorUser.cookie);
  if (foreignFavorite.response.status !== 404) throw new Error("Cross-tenant diagnosis was disclosed");
  const clientRead = await request("/api/diagnoses", {}, client.cookie);
  if (clientRead.response.status !== 403) throw new Error("Role without permission read diagnosis catalog");
  const hardDelete = await request(`/api/diagnoses/${catalog.id}`, { method: "DELETE" }, owner.cookie);
  if (hardDelete.response.status !== 404) throw new Error("Diagnosis hard-delete route exists");

  const options = ok(await request("/api/appointments/options", {}, doctorUser.cookie), "appointment options");
  ok(await request(`/api/appointments/${appointment.lastID}/status`, json("POST", { status: "completed", resultCode: options.visitResults[0]?.value, note: "Диагноз подтверждён" }), doctorUser.cookie), "complete appointment");
  const lockedConfirm = await request(`/api/medical-record-diagnoses/${second.id}/confirm`, json("POST", {}), doctorUser.cookie);
  if (lockedConfirm.response.status !== 409) throw new Error("Completed medical record diagnosis was silently changed");

  const verification = await open({ filename: databasePath, driver: sqlite3.Database });
  const history = await verification.get("SELECT COUNT(*) count FROM medical_record_diagnosis_history WHERE clinic_id=? AND medical_record_diagnosis_id=?", [context.clinicId, structured.id]);
  const audit = await verification.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type IN ('diagnosis_catalog','medical_record_diagnosis')", [context.clinicId]);
  const roleCounts = await verification.all("SELECT cr.code,COUNT(*) count FROM clinic_roles cr JOIN role_permissions rp ON rp.role_id=cr.id WHERE cr.clinic_id=? AND cr.is_system=1 AND rp.permission LIKE 'diagnoses.%' GROUP BY cr.code", [context.clinicId]);
  await verification.close();
  if (Number(history.count) !== 2 || Number(audit.count) < 8) throw new Error("Diagnosis history or audit is incomplete");
  const counts = Object.fromEntries(roleCounts.map((item) => [item.code, Number(item.count)]));
  if (counts.doctor !== 2 || counts.owner !== 3 || counts.manager !== 3 || counts.assistant !== 1 || counts.laboratory !== 1) throw new Error(`Existing system role migration is incomplete: ${JSON.stringify(counts)}`);
  console.log("Diagnosis catalog D2.2 smoke passed: 34 checks.");
} finally {
  server.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => server.once("exit", resolve)), new Promise((resolve) => setTimeout(resolve, 2000))]);
  await rm(temp, { recursive: true, force: true });
}
