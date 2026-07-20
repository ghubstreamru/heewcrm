import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

const PRIORITIES = new Set(["required", "recommended", "optional"]);
const STATES = new Set(["planned", "in_progress", "completed", "deviated"]);

function problem(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function route(handler) { return async (req, res, next) => { try { await handler(req, res); } catch (error) { next(error); } }; }
function actor(req) { return { clinicId: req.currentUser.clinic_id, accountId: req.currentUser.account_id, membershipId: req.currentUser.id, subdomain: req.currentUser.subdomain }; }
function text(value, label, limit = 2000) { const normalized = String(value || "").trim(); if (!normalized) throw problem(400, "invalid_input", `${label}: заполните поле`); return normalized.slice(0, limit); }
function optionalText(value, limit = 2000) { return String(value || "").trim().slice(0, limit); }
function uuid(value, label = "ID") { const normalized = String(value || "").toLowerCase(); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalized)) throw problem(400, "invalid_input", `${label}: некорректный UUID`); return normalized; }
function moneyMinor(value, label, { optional = false } = {}) { if ((value === null || value === undefined || value === "") && optional) return null; const number = Number(value); if (!Number.isFinite(number) || number < 0 || number > 100000000) throw problem(400, "invalid_input", `${label}: укажите сумму от 0 до 100 000 000`); return Math.round(number * 100); }
function iso(value, label, { optional = false } = {}) { if (!value && optional) return null; const date = new Date(value); if (!Number.isFinite(date.getTime())) throw problem(400, "invalid_input", `${label}: некорректная дата`); return date.toISOString(); }

export async function initializeTreatmentPlans(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS treatment_plans (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      episode_id TEXT NOT NULL REFERENCES clinical_episodes(id) ON DELETE RESTRICT,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE RESTRICT,
      problem TEXT NOT NULL, goal TEXT NOT NULL,
      owner_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','completed','deviated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      completed_at DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_treatment_plans_episode ON treatment_plans(clinic_id,episode_id,created_at);
    CREATE TABLE IF NOT EXISTS treatment_plan_interventions (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      treatment_plan_id TEXT NOT NULL REFERENCES treatment_plans(id) ON DELETE RESTRICT,
      description TEXT NOT NULL, schedule_text TEXT NOT NULL, due_at DATETIME,
      owner_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      priority TEXT NOT NULL CHECK(priority IN ('required','recommended','optional')),
      planned_cost_minor INTEGER NOT NULL DEFAULT 0 CHECK(planned_cost_minor>=0),
      actual_cost_minor INTEGER CHECK(actual_cost_minor IS NULL OR actual_cost_minor>=0),
      status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','in_progress','completed','deviated')),
      deviation_reason TEXT NOT NULL DEFAULT '', completed_at DATETIME,
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_treatment_interventions_plan ON treatment_plan_interventions(clinic_id,treatment_plan_id,created_at);
    CREATE TABLE IF NOT EXISTS treatment_plan_history (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      treatment_plan_id TEXT NOT NULL REFERENCES treatment_plans(id) ON DELETE RESTRICT,
      intervention_id TEXT REFERENCES treatment_plan_interventions(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL CHECK(event_type IN ('plan_created','intervention_added','status_changed')),
      from_status TEXT, to_status TEXT, actual_cost_minor INTEGER, reason TEXT NOT NULL DEFAULT '',
      actor_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_treatment_history_plan ON treatment_plan_history(clinic_id,treatment_plan_id,created_at);
  `);
}

async function staff(db, clinicId, membershipId) {
  const id = Number(membershipId);
  if (!Number.isInteger(id) || id < 1) throw problem(400, "invalid_input", "Ответственный: некорректный ID");
  const row = await db.get("SELECT m.id,a.name,m.role FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.id=? AND m.clinic_id=? AND m.role!='client' AND m.is_banned=0 AND a.is_banned=0", [id, clinicId]);
  if (!row) throw problem(404, "assignee_not_found", "Активный ответственный этой клиники не найден");
  return row;
}

function interventionDto(row) { return { id: row.id, description: row.description, schedule: row.schedule_text, dueAt: row.due_at || null, ownerId: row.owner_membership_id, ownerName: row.owner_name || "", priority: row.priority, plannedCost: row.planned_cost_minor / 100, actualCost: row.actual_cost_minor === null ? null : row.actual_cost_minor / 100, status: row.status, deviationReason: row.deviation_reason || "", completedAt: row.completed_at || null, createdAt: row.created_at }; }

export async function treatmentPlansForEpisode(db, clinicId, episodeId) {
  const plans = await db.all(`SELECT p.*,a.name owner_name FROM treatment_plans p JOIN memberships m ON m.id=p.owner_membership_id AND m.clinic_id=p.clinic_id JOIN accounts a ON a.id=m.account_id WHERE p.clinic_id=? AND p.episode_id=? ORDER BY datetime(p.created_at),p.id`, [clinicId, episodeId]);
  for (const plan of plans) {
    const rows = await db.all(`SELECT i.*,a.name owner_name FROM treatment_plan_interventions i JOIN memberships m ON m.id=i.owner_membership_id AND m.clinic_id=i.clinic_id JOIN accounts a ON a.id=m.account_id WHERE i.clinic_id=? AND i.treatment_plan_id=? ORDER BY datetime(i.created_at),i.id`, [clinicId, plan.id]);
    plan.interventions = rows.map(interventionDto);
  }
  return plans.map((plan) => ({ id: plan.id, medicalRecordId: plan.medical_record_id, problem: plan.problem, goal: plan.goal, ownerId: plan.owner_membership_id, ownerName: plan.owner_name, status: plan.status, plannedCost: plan.interventions.reduce((sum, item) => sum + item.plannedCost, 0), actualCost: plan.interventions.reduce((sum, item) => sum + (item.actualCost || 0), 0), completedAt: plan.completed_at || null, createdAt: plan.created_at, interventions: plan.interventions }));
}

async function planForWrite(db, current, planId) {
  const plan = await db.get(`SELECT p.*,e.status episode_status,m.status medical_status,a.subdomain FROM treatment_plans p JOIN clinical_episodes e ON e.id=p.episode_id AND e.clinic_id=p.clinic_id JOIN medical_records m ON m.id=p.medical_record_id AND m.clinic_id=p.clinic_id JOIN clinic_appointments a ON a.id=e.appointment_id WHERE p.id=? AND p.clinic_id=? AND a.subdomain=?`, [uuid(planId, "План"), current.clinicId, current.subdomain]);
  if (!plan) throw problem(404, "treatment_plan_not_found", "План лечения не найден");
  if (plan.status !== "active" || plan.episode_status !== "active" || plan.medical_status !== "draft") throw problem(409, "treatment_plan_locked", "Завершённый план, эпизод или медкарта не изменяются");
  return plan;
}

async function audit(db, req, action, entityId, payload) { const current = actor(req); await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [current.clinicId,current.accountId,current.membershipId,action,"treatment_plan",entityId,JSON.stringify(payload)]); }

export function registerTreatmentPlanRoutes({ app, db, requirePermission }) {
  app.post("/api/clinical-episodes/:id/treatment-plans", ...requirePermission("treatment_plans.manage"), route(async (req, res) => {
    const current = actor(req), episodeId = uuid(req.params.id, "Эпизод");
    const episode = await db.get(`SELECT e.id,e.status,a.subdomain,m.id medical_record_id,m.status medical_status FROM clinical_episodes e JOIN clinic_appointments a ON a.id=e.appointment_id LEFT JOIN medical_records m ON m.clinic_id=e.clinic_id AND m.episode_id=e.id WHERE e.id=? AND e.clinic_id=? AND a.subdomain=? ORDER BY m.id DESC LIMIT 1`, [episodeId,current.clinicId,current.subdomain]);
    if (!episode) throw problem(404, "episode_not_found", "Клинический эпизод не найден");
    if (episode.status !== "active" || !episode.medical_record_id || episode.medical_status !== "draft") throw problem(409, "treatment_plan_locked", "План создаётся только в draft-медкарте активного эпизода");
    const owner = await staff(db, current.clinicId, req.body.ownerId);
    const priority = PRIORITIES.has(req.body.priority) ? req.body.priority : null;
    if (!priority) throw problem(400, "invalid_priority", "Выберите важность intervention");
    const planId = crypto.randomUUID(), interventionId = crypto.randomUUID();
    await withTransaction(db, async (tx) => {
      await tx.run("INSERT INTO treatment_plans (id,clinic_id,episode_id,medical_record_id,problem,goal,owner_membership_id,created_by_account_id) VALUES (?,?,?,?,?,?,?,?)", [planId,current.clinicId,episodeId,episode.medical_record_id,text(req.body.problem,"Проблема"),text(req.body.goal,"Цель"),owner.id,current.accountId]);
      await tx.run("INSERT INTO treatment_plan_interventions (id,clinic_id,treatment_plan_id,description,schedule_text,due_at,owner_membership_id,priority,planned_cost_minor,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?)", [interventionId,current.clinicId,planId,text(req.body.intervention,"Intervention"),text(req.body.schedule,"Расписание",1000),iso(req.body.dueAt,"Срок",{optional:true}),owner.id,priority,moneyMinor(req.body.plannedCost,"Плановая стоимость"),current.accountId]);
      await tx.run("INSERT INTO treatment_plan_history (id,clinic_id,treatment_plan_id,event_type,to_status,actor_account_id) VALUES (?,?,?,'plan_created','active',?)", [crypto.randomUUID(),current.clinicId,planId,current.accountId]);
      await tx.run("INSERT INTO treatment_plan_history (id,clinic_id,treatment_plan_id,intervention_id,event_type,to_status,actor_account_id) VALUES (?,?,?,?,'intervention_added','planned',?)", [crypto.randomUUID(),current.clinicId,planId,interventionId,current.accountId]);
    });
    await audit(db, req, "treatment_plan_create", planId, { episodeId, medicalRecordId: episode.medical_record_id, interventionId, ownerId: owner.id });
    res.status(201).json({ id: planId, interventionId, status: "active" });
  }));

  app.post("/api/treatment-plans/:id/interventions", ...requirePermission("treatment_plans.manage"), route(async (req, res) => {
    const current = actor(req), plan = await planForWrite(db, current, req.params.id), owner = await staff(db,current.clinicId,req.body.ownerId);
    const priority = PRIORITIES.has(req.body.priority) ? req.body.priority : null; if (!priority) throw problem(400,"invalid_priority","Выберите важность intervention");
    const id = crypto.randomUUID();
    await withTransaction(db, async (tx) => {
      await tx.run("INSERT INTO treatment_plan_interventions (id,clinic_id,treatment_plan_id,description,schedule_text,due_at,owner_membership_id,priority,planned_cost_minor,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?)", [id,current.clinicId,plan.id,text(req.body.intervention,"Intervention"),text(req.body.schedule,"Расписание",1000),iso(req.body.dueAt,"Срок",{optional:true}),owner.id,priority,moneyMinor(req.body.plannedCost,"Плановая стоимость"),current.accountId]);
      await tx.run("INSERT INTO treatment_plan_history (id,clinic_id,treatment_plan_id,intervention_id,event_type,to_status,actor_account_id) VALUES (?,?,?,?,'intervention_added','planned',?)", [crypto.randomUUID(),current.clinicId,plan.id,id,current.accountId]);
    });
    await audit(db,req,"treatment_intervention_add",plan.id,{ interventionId:id, ownerId:owner.id }); res.status(201).json({ id, status:"planned" });
  }));

  app.patch("/api/treatment-plans/:planId/interventions/:id/status", ...requirePermission("treatment_plans.manage"), route(async (req, res) => {
    const current=actor(req), plan=await planForWrite(db,current,req.params.planId), id=uuid(req.params.id,"Контрольная точка");
    const item=await db.get("SELECT * FROM treatment_plan_interventions WHERE id=? AND treatment_plan_id=? AND clinic_id=?",[id,plan.id,current.clinicId]); if(!item) throw problem(404,"intervention_not_found","Контрольная точка не найдена");
    const next=String(req.body.status||""); if(!STATES.has(next)) throw problem(400,"invalid_status","Некорректный статус контрольной точки");
    const allowed={planned:new Set(["in_progress","completed","deviated"]),in_progress:new Set(["completed","deviated"])}; if(!allowed[item.status]?.has(next)) throw problem(409,"invalid_transition","Этот переход контрольной точки запрещён");
    const reason=next==="deviated"?text(req.body.deviationReason,"Причина отклонения",1000):optionalText(req.body.deviationReason,1000);
    const actual=moneyMinor(req.body.actualCost,"Фактическая стоимость",{optional:next==="in_progress"}); if(["completed","deviated"].includes(next)&&actual===null) throw problem(400,"invalid_input","Фактическая стоимость: заполните поле");
    await withTransaction(db,async(tx)=>{
      await tx.run("UPDATE treatment_plan_interventions SET status=?,actual_cost_minor=COALESCE(?,actual_cost_minor),deviation_reason=?,completed_at=CASE WHEN ? IN ('completed','deviated') THEN CURRENT_TIMESTAMP ELSE NULL END,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[next,actual,reason,next,id,current.clinicId]);
      await tx.run("INSERT INTO treatment_plan_history (id,clinic_id,treatment_plan_id,intervention_id,event_type,from_status,to_status,actual_cost_minor,reason,actor_account_id) VALUES (?,?,?,?,'status_changed',?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,plan.id,id,item.status,next,actual,reason,current.accountId]);
      const remaining=await tx.get("SELECT COUNT(*) count FROM treatment_plan_interventions WHERE clinic_id=? AND treatment_plan_id=? AND status NOT IN ('completed','deviated')",[current.clinicId,plan.id]);
      if(Number(remaining.count)===0) await tx.run("UPDATE treatment_plans SET status=CASE WHEN EXISTS(SELECT 1 FROM treatment_plan_interventions WHERE clinic_id=? AND treatment_plan_id=? AND status='deviated') THEN 'deviated' ELSE 'completed' END,completed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[current.clinicId,plan.id,plan.id,current.clinicId]);
    });
    await audit(db,req,"treatment_intervention_status",plan.id,{ interventionId:id, fromStatus:item.status, toStatus:next, reason }); res.json({ id, status:next });
  }));
}
