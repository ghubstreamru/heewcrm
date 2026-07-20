import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-episodes-"));
const databasePath = path.join(temp, "database.sqlite");
await copyFile(process.env.CLINICAL_EPISODES_SMOKE_DATABASE || path.join(root, "database.sqlite"), databasePath);
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const context = await fixture.get(`SELECT m.clinic_id clinicId,c.subdomain,m.id ownerMembershipId FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE a.email='owner@ibolit.ru' LIMIT 1`);
const branch = context && await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' LIMIT 1", [context.subdomain]);
const patient = context && await fixture.get("SELECT c.id clientId,p.id petId FROM clients c JOIN pets p ON p.client_id=c.id AND p.clinic_id=c.clinic_id WHERE c.clinic_id=? AND c.status='active' AND p.status='active' LIMIT 1", [context.clinicId]);
const doctor = context && await fixture.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' LIMIT 1", [context.clinicId]);
if (!context || !branch || !patient || !doctor) throw new Error("Clinical episode fixture is incomplete");
let service = await fixture.get("SELECT id,name,base_price price FROM clinic_services WHERE clinic_id=? AND status='active' AND base_price>0 LIMIT 1", [context.clinicId]);
if (!service) {
  const created = await fixture.run("INSERT INTO clinic_services (clinic_id,name,service_group,base_price,duration_minutes,status) VALUES (?,'Осмотр D2.1','Приём',1500,30,'active')", [context.clinicId]);
  service = { id: created.lastID, name: "Осмотр D2.1", price: 1500 };
}
const appointmentAt = new Date(Date.now() + 86400000).toISOString();
const createdAppointment = await fixture.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason,status,channel,amount) SELECT ?,?,?,?,?,a.name,c.full_name,p.alias,?,30,'Контроль D2.1','planned','other',0 FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN clients c ON c.id=? JOIN pets p ON p.id=? WHERE m.id=?`, [context.subdomain,branch.id,patient.clientId,patient.petId,doctor.id,appointmentAt,patient.clientId,patient.petId,doctor.id]);
await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,staff_size) VALUES ('foreign-episode-smoke','Чужая клиника','','','')");
const foreignBranch = await fixture.run("INSERT INTO clinic_branches (subdomain,name,status) VALUES ('foreign-episode-smoke','Чужой филиал','active')");
const foreignAppointment = await fixture.run("INSERT INTO clinic_appointments (subdomain,clinic_id,doctor_name,client_name,pet_name,appointment_at,status,channel,amount) VALUES ('foreign-episode-smoke',?,'','','',?,'planned','other',0)", [foreignBranch.lastID,appointmentAt]);
await fixture.close();

const port = 5523;
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(root, "server.js")], { cwd: temp, env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), NODE_ENV: "test" }, stdio: ["ignore","pipe","pipe"], windowsHide: true });
let stderr = ""; server.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
const json = (method, body, headers = {}) => ({ method, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
async function request(url, options = {}, cookie = "") { const headers = new Headers(options.headers || {}); if (cookie) headers.set("Cookie", cookie); const response = await fetch(`${origin}${url}`, { ...options, headers }); return { response, body: await response.json().catch(() => ({})) }; }
function ok(result, label) { if (!result.response.ok) throw new Error(`${label}: ${result.response.status} ${JSON.stringify(result.body)}`); return result.body; }
async function waitForServer() { for (let attempt=0;attempt<120;attempt+=1) { try { if ((await fetch(`${origin}/api/settings`)).ok) return; } catch { /* starting */ } await new Promise((resolve)=>setTimeout(resolve,100)); } throw new Error(`Server did not start: ${stderr}`); }

try {
  await waitForServer();
  const login = await request("/api/auth/login", json("POST", { identifier: "owner@ibolit.ru", password: "owner123" }));
  const cookie = (login.response.headers.get("set-cookie") || "").split(";")[0];
  if (!cookie) throw new Error("Owner login failed");
  const doctorLogin = await request("/api/auth/login", json("POST", { identifier: "anna@ibolit.ru", password: "doctor123" }));
  const doctorPermissions = doctorLogin.body.user?.permissions || [];
  for (const permission of ["clinical_episodes.view", "clinical_episodes.bill_services", "clinical_episodes.control", "treatment_plans.view", "treatment_plans.manage"])
    if (!doctorPermissions.includes(permission)) throw new Error(`Existing doctor role is missing ${permission}`);

  const initial = ok(await request(`/api/clinical-episodes/appointments/${createdAppointment.lastID}`, {}, cookie), "episode backfill");
  if (!initial.episode.id || initial.episode.appointmentId !== createdAppointment.lastID || initial.readiness.total !== 6) throw new Error("Episode correlation/backfill is invalid");
  const crossTenant = await request(`/api/clinical-episodes/appointments/${foreignAppointment.lastID}`, {}, cookie);
  if (crossTenant.response.status !== 404) throw new Error("Cross-tenant episode was disclosed");
  const tenantProbeDb = await open({ filename: databasePath, driver: sqlite3.Database });
  const foreignEpisode = await tenantProbeDb.get("SELECT id FROM clinical_episodes WHERE appointment_id=?", [foreignAppointment.lastID]);
  await tenantProbeDb.close();
  const crossTenantPlan = await request(`/api/clinical-episodes/${foreignEpisode.id}/treatment-plans`, json("POST", { problem: "Чужой план", goal: "Не раскрывать", intervention: "Не создавать", schedule: "Никогда", ownerId: doctor.id, priority: "required", plannedCost: 0 }), cookie);
  if (crossTenantPlan.response.status !== 404) throw new Error("Cross-tenant treatment plan endpoint disclosed an episode");

  const started = ok(await request(`/api/appointments/${createdAppointment.lastID}/start`, json("POST", {}), cookie), "start appointment");
  const recordId = started.medicalRecordId;
  ok(await request(`/api/appointments/${createdAppointment.lastID}/workspace`, json("PUT", { complaint: "Снижение аппетита", description: "Осмотр выполнен", diagnosis: "Гастрит", recommendation: "Диета и контроль", recordType: "consultation", weight: 4.2, temperature: 38.4 }), cookie), "save workspace");
  ok(await request(`/api/medical-records/${recordId}/items`, json("POST", { itemType: "prescription", name: "Диета", details: "7 дней" }), cookie), "prescription");

  const createdPlan = ok(await request(`/api/clinical-episodes/${initial.episode.id}/treatment-plans`, json("POST", { problem: "Обезвоживание", goal: "Восстановить гидратацию", intervention: "Инфузионная терапия", schedule: "Дважды в сутки 2 дня", dueAt: new Date(Date.now()+2*86400000).toISOString(), ownerId: doctor.id, priority: "required", plannedCost: 1250.5 }), cookie), "create treatment plan");
  const addedIntervention = ok(await request(`/api/treatment-plans/${createdPlan.id}/interventions`, json("POST", { intervention: "Контроль электролитов", schedule: "Через 24 часа", ownerId: doctor.id, priority: "recommended", plannedCost: 800 }), cookie), "add treatment checkpoint");
  const missingDeviation = await request(`/api/treatment-plans/${createdPlan.id}/interventions/${addedIntervention.id}/status`, json("PATCH", { status: "deviated", actualCost: 0 }), cookie);
  if (missingDeviation.response.status !== 400) throw new Error("Deviation without a reason was accepted");
  ok(await request(`/api/treatment-plans/${createdPlan.id}/interventions/${createdPlan.interventionId}/status`, json("PATCH", { status: "in_progress" }), cookie), "start treatment checkpoint");
  ok(await request(`/api/treatment-plans/${createdPlan.id}/interventions/${createdPlan.interventionId}/status`, json("PATCH", { status: "completed", actualCost: 1300 }), cookie), "complete treatment checkpoint");
  ok(await request(`/api/treatment-plans/${createdPlan.id}/interventions/${addedIntervention.id}/status`, json("PATCH", { status: "deviated", actualCost: 200, deviationReason: "Владелец отказался от повторного забора" }), cookie), "deviate treatment checkpoint");
  const planned = ok(await request(`/api/clinical-episodes/appointments/${createdAppointment.lastID}`, {}, cookie), "treatment plan payload");
  const treatmentPlan = planned.treatmentPlans.find((item) => item.id === createdPlan.id);
  const primaryIntervention = treatmentPlan?.interventions.find((item) => item.id === createdPlan.interventionId);
  const controlIntervention = treatmentPlan?.interventions.find((item) => item.id === addedIntervention.id);
  if (!treatmentPlan || treatmentPlan.status !== "deviated" || treatmentPlan.interventions.length !== 2 || treatmentPlan.plannedCost !== 2050.5 || treatmentPlan.actualCost !== 1500 || primaryIntervention?.priority !== "required" || controlIntervention?.deviationReason !== "Владелец отказался от повторного забора") throw new Error(`Treatment plan contract is invalid: ${JSON.stringify(treatmentPlan)}`);

  const serviceKey = "episode-service-smoke";
  const billed = ok(await request(`/api/clinical-episodes/${initial.episode.id}/services`, json("POST", { serviceId: service.id, quantity: 2 }, { "Idempotency-Key": serviceKey }), cookie), "performed service");
  if (billed.invoiceStatus !== "draft" || billed.amountAdded !== Number(service.price) * 2) throw new Error("Catalog price or draft invoice contract is invalid");
  const replayService = ok(await request(`/api/clinical-episodes/${initial.episode.id}/services`, json("POST", { serviceId: service.id, quantity: 2 }, { "Idempotency-Key": serviceKey }), cookie), "service replay");
  if (!replayService.replayed || replayService.invoiceId !== billed.invoiceId) throw new Error("Service action is not idempotent");
  const hiddenInvoiceRewrite = await request(`/api/billing/invoices/${billed.invoiceId}`, json("PUT", { items: [{ itemType: "service", referenceId: service.id, name: service.name, quantity: 1, unitPrice: Number(service.price) }] }), cookie);
  if (hiddenInvoiceRewrite.response.status !== 409) throw new Error("Episode service was silently replaced through generic invoice editing");

  const followKey = "episode-control-followup";
  const follow = ok(await request(`/api/clinical-episodes/${initial.episode.id}/control`, json("POST", { kind: "follow_up", reason: "Оценить эффект терапии", dueFrom: new Date(Date.now()+7*86400000).toISOString(), dueTo: new Date(Date.now()+14*86400000).toISOString() }, { "Idempotency-Key": followKey }), cookie), "follow-up control");
  const replayFollow = ok(await request(`/api/clinical-episodes/${initial.episode.id}/control`, json("POST", { kind: "follow_up", reason: "Повтор", dueFrom: new Date(Date.now()+7*86400000).toISOString(), dueTo: new Date(Date.now()+14*86400000).toISOString() }, { "Idempotency-Key": followKey }), cookie), "follow-up replay");
  if (!replayFollow.replayed || replayFollow.entityId !== follow.entityId) throw new Error("Control action is not idempotent");
  ok(await request(`/api/clinical-episodes/${initial.episode.id}/control`, json("POST", { kind: "task", reason: "Проверить состояние по телефону", dueAt: new Date(Date.now()+8*86400000).toISOString(), assigneeId: doctor.id }), cookie), "task control");

  const ready = ok(await request(`/api/clinical-episodes/appointments/${createdAppointment.lastID}`, {}, cookie), "episode readiness");
  if (ready.readiness.completed !== ready.readiness.total || ready.performedServices.length !== 1 || ready.invoices[0]?.status !== "draft" || Number(ready.invoices[0]?.paidAmount) !== 0 || ready.controls.length !== 2) throw new Error(`Episode readiness is incomplete: ${JSON.stringify(ready)}`);

  const options = ok(await request("/api/appointments/options", {}, cookie), "appointment options");
  const resultCode = options.visitResults[0]?.value;
  ok(await request(`/api/appointments/${createdAppointment.lastID}/status`, json("POST", { status: "completed", resultCode, note: "Smoke завершён" }), cookie), "complete episode");
  const completed = ok(await request(`/api/clinical-episodes/appointments/${createdAppointment.lastID}`, {}, cookie), "completed episode");
  if (completed.episode.status !== "completed" || completed.medicalRecord.status !== "completed") throw new Error("Episode completion did not propagate");
  const serviceAfterCompletion = await request(`/api/clinical-episodes/${initial.episode.id}/services`, json("POST", { serviceId: service.id, quantity: 1 }), cookie);
  if (serviceAfterCompletion.response.status !== 409) throw new Error("Service was added after episode completion");
  const planAfterCompletion = await request(`/api/clinical-episodes/${initial.episode.id}/treatment-plans`, json("POST", { problem: "Поздний план", goal: "Запрещён", intervention: "Не создавать", schedule: "Никогда", ownerId: doctor.id, priority: "optional", plannedCost: 0 }), cookie);
  if (planAfterCompletion.response.status !== 409) throw new Error("Treatment plan was created after episode completion");

  const clientLogin = await request("/api/auth/login", json("POST", { identifier: "maria@mail.ru", password: "client123" }));
  const clientCookie = (clientLogin.response.headers.get("set-cookie") || "").split(";")[0];
  const forbidden = await request(`/api/clinical-episodes/appointments/${createdAppointment.lastID}`, {}, clientCookie);
  if (forbidden.response.status !== 403) throw new Error("Role without permission accessed clinical episode");
  const forbiddenPlan = await request(`/api/clinical-episodes/${initial.episode.id}/treatment-plans`, json("POST", { problem: "Нет доступа" }), clientCookie);
  if (forbiddenPlan.response.status !== 403) throw new Error("Role without permission created a treatment plan");

  const db = await open({ filename: databasePath, driver: sqlite3.Database });
  const links = await db.get(`SELECT a.episode_id appointmentEpisode,m.episode_id recordEpisode,i.episode_id invoiceEpisode,t.episode_id taskEpisode,f.episode_id followEpisode,i.status invoiceStatus,i.paid_amount paidAmount FROM clinic_appointments a JOIN medical_records m ON m.admission_id=a.id JOIN clinic_invoices i ON i.appointment_id=a.id JOIN clinic_tasks t ON t.appointment_id=a.id JOIN follow_up_plans f ON f.source_appointment_id=a.id WHERE a.id=? LIMIT 1`, [createdAppointment.lastID]);
  const auditCount = await db.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type='clinical_episode' AND entity_id=?", [context.clinicId,initial.episode.id]);
  const treatmentAudit = await db.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type='treatment_plan' AND entity_id=?", [context.clinicId,createdPlan.id]);
  const treatmentHistory = await db.get("SELECT COUNT(*) count FROM treatment_plan_history WHERE clinic_id=? AND treatment_plan_id=?", [context.clinicId,createdPlan.id]);
  await db.close();
  if (!links || new Set([links.appointmentEpisode,links.recordEpisode,links.invoiceEpisode,links.taskEpisode,links.followEpisode]).size !== 1 || links.invoiceStatus !== "draft" || Number(links.paidAmount) !== 0) throw new Error("Episode correlation did not propagate to every entity");
  if (Number(auditCount.count) < 3) throw new Error("Episode writes were not audited");
  if (Number(treatmentAudit.count) < 5 || Number(treatmentHistory.count) !== 6) throw new Error("Treatment plan history or audit is incomplete");
  console.log("Clinical episode D2.1 and treatment plan D2.3 smoke passed: 43 checks.");
} finally {
  server.kill("SIGTERM");
  await Promise.race([new Promise((resolve)=>server.once("exit",resolve)),new Promise((resolve)=>setTimeout(resolve,2000))]);
  await rm(temp,{recursive:true,force:true});
}
