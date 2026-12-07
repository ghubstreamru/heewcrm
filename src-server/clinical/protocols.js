import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

const PRIORITIES = new Set(["required", "recommended"]);
const STEP_STATES = new Set(["completed", "deviated"]);
const CODE_PATTERN = /^[a-z][a-z0-9_]{1,63}$/;

function problem(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function route(handler) { return async (req, res, next) => { try { await handler(req, res); } catch (error) { next(error); } }; }
function actor(req) { return { clinicId: req.currentUser.clinic_id, accountId: req.currentUser.account_id, membershipId: req.currentUser.id, subdomain: req.currentUser.subdomain }; }
function requiredText(value, label, limit = 1000) { const result = String(value || "").trim(); if (!result) throw problem(400, "invalid_input", `${label}: заполните поле`); return result.slice(0, limit); }
function optionalText(value, limit = 1000) { return String(value || "").trim().slice(0, limit); }
function uuid(value, label = "ID") { const result = String(value || "").toLowerCase(); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(result)) throw problem(400, "invalid_input", `${label}: некорректный UUID`); return result; }
function jsonArray(value) { try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed : []; } catch { return []; } }
function normalizeCode(value, label = "Код") { const result = String(value || "").trim().toLowerCase(); if (!CODE_PATTERN.test(result)) throw problem(400, "invalid_code", `${label}: 2–64 латинских символа, цифры или подчёркивание; первый символ — буква`); return result; }
function stringList(value, label, { fallback = [], limit = 30 } = {}) { if (value === undefined || value === null) return fallback; if (!Array.isArray(value)) throw problem(400, "invalid_input", `${label}: ожидается список`); return [...new Set(value.map((item) => String(item || "").trim().toLowerCase()).filter(Boolean))].slice(0, limit); }

function validateVersion(body) {
  const speciesScope = stringList(body.speciesScope, "Виды", { fallback: ["all"], limit: 20 });
  if (!speciesScope.length) throw problem(400, "invalid_species_scope", "Выберите хотя бы один вид или «Все виды»");
  const contextTerms = stringList(body.contextTerms, "Контекстные термины", { limit: 30 });
  if (!Array.isArray(body.steps) || !body.steps.length || body.steps.length > 100) throw problem(400, "invalid_steps", "Добавьте от 1 до 100 шагов протокола");
  const seen = new Set();
  const steps = body.steps.map((item, index) => {
    const code = normalizeCode(item?.code, `Код шага ${index + 1}`);
    if (seen.has(code)) throw problem(400, "duplicate_step_code", `Код шага «${code}» повторяется`);
    seen.add(code);
    const priority = String(item?.priority || "");
    if (!PRIORITIES.has(priority)) throw problem(400, "invalid_priority", `Шаг ${index + 1}: выберите «обязательно» или «рекомендовано»`);
    return { code, label: requiredText(item?.label, `Шаг ${index + 1}`, 500), priority, position: index + 1 };
  });
  return { speciesScope, contextTerms, steps };
}

export async function initializeClinicalProtocols(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinical_protocol_definitions (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL, label TEXT NOT NULL, problem TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      current_version_id TEXT, created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      updated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      deactivated_at DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,code)
    );
    CREATE INDEX IF NOT EXISTS idx_clinical_protocol_definitions_lookup ON clinical_protocol_definitions(clinic_id,status,label);
    CREATE TABLE IF NOT EXISTS clinical_protocol_versions (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES clinical_protocol_definitions(id) ON DELETE RESTRICT,
      version_number INTEGER NOT NULL CHECK(version_number>0), label_snapshot TEXT NOT NULL,
      problem_snapshot TEXT NOT NULL, species_scope_json TEXT NOT NULL,
      context_terms_json TEXT NOT NULL, steps_json TEXT NOT NULL,
      published_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      published_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,protocol_id,version_number)
    );
    CREATE INDEX IF NOT EXISTS idx_clinical_protocol_versions_protocol ON clinical_protocol_versions(clinic_id,protocol_id,version_number DESC);
    CREATE TABLE IF NOT EXISTS clinical_protocol_runs (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      episode_id TEXT NOT NULL REFERENCES clinical_episodes(id) ON DELETE RESTRICT,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE RESTRICT,
      protocol_id TEXT NOT NULL REFERENCES clinical_protocol_definitions(id) ON DELETE RESTRICT,
      protocol_version_id TEXT NOT NULL REFERENCES clinical_protocol_versions(id) ON DELETE RESTRICT,
      applicability TEXT NOT NULL CHECK(applicability IN ('applicable','not_applicable')),
      applicability_reason TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK(status IN ('active','completed','not_applicable')),
      started_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      completed_at DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,episode_id,protocol_id)
    );
    CREATE INDEX IF NOT EXISTS idx_clinical_protocol_runs_episode ON clinical_protocol_runs(clinic_id,episode_id,created_at);
    CREATE INDEX IF NOT EXISTS idx_clinical_protocol_runs_analytics ON clinical_protocol_runs(clinic_id,protocol_id,applicability,created_at);
    CREATE TABLE IF NOT EXISTS clinical_protocol_run_steps (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      run_id TEXT NOT NULL REFERENCES clinical_protocol_runs(id) ON DELETE RESTRICT,
      step_code TEXT NOT NULL, label_snapshot TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('required','recommended')),
      position INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','deviated')),
      deviation_reason TEXT NOT NULL DEFAULT '', decided_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      decided_at DATETIME, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,run_id,step_code)
    );
    CREATE INDEX IF NOT EXISTS idx_clinical_protocol_run_steps_run ON clinical_protocol_run_steps(clinic_id,run_id,position);
    CREATE TABLE IF NOT EXISTS clinical_protocol_history (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      run_id TEXT NOT NULL REFERENCES clinical_protocol_runs(id) ON DELETE RESTRICT,
      step_code TEXT, event_type TEXT NOT NULL CHECK(event_type IN ('applicability_decided','step_decided','run_completed')),
      from_status TEXT, to_status TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
      actor_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_clinical_protocol_history_run ON clinical_protocol_history(clinic_id,run_id,created_at);
    CREATE TRIGGER IF NOT EXISTS trg_clinical_protocol_versions_no_update BEFORE UPDATE ON clinical_protocol_versions BEGIN SELECT RAISE(ABORT,'published protocol versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_clinical_protocol_versions_no_delete BEFORE DELETE ON clinical_protocol_versions BEGIN SELECT RAISE(ABORT,'published protocol versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_clinical_protocol_runs_no_delete BEFORE DELETE ON clinical_protocol_runs BEGIN SELECT RAISE(ABORT,'clinical protocol runs are protected'); END;
    CREATE TRIGGER IF NOT EXISTS trg_clinical_protocol_steps_no_delete BEFORE DELETE ON clinical_protocol_run_steps BEGIN SELECT RAISE(ABORT,'clinical protocol steps are protected'); END;
    CREATE TRIGGER IF NOT EXISTS trg_clinical_protocol_history_no_update BEFORE UPDATE ON clinical_protocol_history BEGIN SELECT RAISE(ABORT,'clinical protocol history is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS trg_clinical_protocol_history_no_delete BEFORE DELETE ON clinical_protocol_history BEGIN SELECT RAISE(ABORT,'clinical protocol history is append-only'); END;
  `);
}

function versionDto(row) { return { id: row.version_id || row.id, version: row.version_number, speciesScope: jsonArray(row.species_scope_json), contextTerms: jsonArray(row.context_terms_json), steps: jsonArray(row.steps_json), publishedAt: row.published_at }; }
function definitionDto(row) { return { id: row.id, code: row.code, label: row.label, problem: row.problem, status: row.status, currentVersion: versionDto(row), createdAt: row.created_at, updatedAt: row.updated_at }; }

async function protocolRows(db, clinicId, includeDeactivated = false) {
  return db.all(`SELECT d.*,v.id version_id,v.version_number,v.species_scope_json,v.context_terms_json,v.steps_json,v.published_at
    FROM clinical_protocol_definitions d JOIN clinical_protocol_versions v ON v.id=d.current_version_id AND v.clinic_id=d.clinic_id
    WHERE d.clinic_id=? ${includeDeactivated ? "" : "AND d.status='active'"} ORDER BY d.label COLLATE NOCASE,d.code`, [clinicId]);
}

async function episodeForRead(db, current, episodeId) {
  const row = await db.get(`SELECT e.id,e.status,e.pet_id,a.reason,a.subdomain,p.type pet_type,m.id medical_record_id,m.status medical_status,
      COALESCE(m.complaint,'') complaint,COALESCE(m.diagnosis,'') diagnosis
    FROM clinical_episodes e JOIN clinic_appointments a ON a.id=e.appointment_id
    LEFT JOIN pets p ON p.id=e.pet_id AND p.clinic_id=e.clinic_id
    LEFT JOIN medical_records m ON m.clinic_id=e.clinic_id AND m.episode_id=e.id
    WHERE e.id=? AND e.clinic_id=? AND a.subdomain=? ORDER BY m.id DESC LIMIT 1`, [uuid(episodeId, "Эпизод"),current.clinicId,current.subdomain]);
  if (!row) throw problem(404, "episode_not_found", "Клинический эпизод не найден");
  return row;
}

async function episodeForWrite(db, current, episodeId) {
  const row = await episodeForRead(db, current, episodeId);
  if (row.status !== "active" || !row.medical_record_id || row.medical_status !== "draft") throw problem(409, "clinical_protocol_locked", "Протокол исполняется только в draft-медкарте активного эпизода");
  return row;
}

async function runDtos(db, clinicId, episodeId) {
  const runs = await db.all(`SELECT r.*,d.code protocol_code,v.label_snapshot,v.problem_snapshot,v.version_number
    FROM clinical_protocol_runs r JOIN clinical_protocol_definitions d ON d.id=r.protocol_id AND d.clinic_id=r.clinic_id
    JOIN clinical_protocol_versions v ON v.id=r.protocol_version_id AND v.clinic_id=r.clinic_id
    WHERE r.clinic_id=? AND r.episode_id=? ORDER BY datetime(r.created_at),r.id`, [clinicId,episodeId]);
  for (const run of runs) run.steps = await db.all(`SELECT step_code code,label_snapshot label,priority,position,status,deviation_reason deviationReason,decided_at decidedAt
    FROM clinical_protocol_run_steps WHERE clinic_id=? AND run_id=? ORDER BY position`, [clinicId,run.id]);
  return runs.map((run) => ({ id: run.id, protocolId: run.protocol_id, code: run.protocol_code, label: run.label_snapshot, problem: run.problem_snapshot, version: run.version_number, applicability: run.applicability, applicabilityReason: run.applicability_reason, status: run.status, createdAt: run.created_at, completedAt: run.completed_at, steps: run.steps }));
}

async function audit(db, req, action, entityType, entityId, payload) { const current=actor(req); await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [current.clinicId,current.accountId,current.membershipId,action,entityType,entityId,JSON.stringify(payload)]); }

function suggestion(protocol, episode, diagnosisCodes) {
  const version = protocol.currentVersion;
  const species = String(episode.pet_type || "other").toLowerCase();
  const speciesMatched = version.speciesScope.includes("all") || version.speciesScope.includes(species);
  const haystack = [episode.reason, episode.complaint, episode.diagnosis, ...diagnosisCodes].join(" ").toLowerCase();
  const matchedTerms = version.contextTerms.filter((term) => haystack.includes(term));
  return { ...protocol, match: { speciesMatched, matchedTerms, suggested: speciesMatched && (!version.contextTerms.length || matchedTerms.length > 0) } };
}

function analyticsFor(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = row.protocol_id;
    if (!groups.has(key)) groups.set(key, { protocolId:key, code:row.code, label:row.label, applicableRuns:0, notApplicableRuns:0, completedApplicableRuns:0, required:{total:0,completed:0,deviated:0}, recommended:{total:0,completed:0,deviated:0}, countedRuns:new Set() });
    const item=groups.get(key);
    if (!item.countedRuns.has(row.run_id)) {
      item.countedRuns.add(row.run_id);
      if (row.applicability === "not_applicable") item.notApplicableRuns += 1;
      else { item.applicableRuns += 1; if (row.run_status === "completed") item.completedApplicableRuns += 1; }
    }
    if (row.applicability === "applicable" && row.step_priority) { item[row.step_priority].total += 1; item[row.step_priority][row.step_status] += 1; }
  }
  return [...groups.values()].map(({countedRuns: _countedRuns,...item}) => ({ ...item, required:{...item.required,rate:item.required.total ? Math.round(item.required.completed*1000/item.required.total)/10 : null}, recommended:{...item.recommended,rate:item.recommended.total ? Math.round(item.recommended.completed*1000/item.recommended.total)/10 : null} }));
}

export function registerClinicalProtocolRoutes({ app, db, requirePermission }) {
  app.get("/api/clinical-protocols", ...requirePermission("clinical_protocols.view"), route(async (req,res) => {
    const current=actor(req), includeDeactivated=req.query.includeDeactivated === "true";
    if (includeDeactivated && !req.currentUser.permissions.includes("clinical_protocols.manage")) throw problem(403,"forbidden","Недостаточно прав для просмотра деактивированных протоколов");
    res.json({ items:(await protocolRows(db,current.clinicId,includeDeactivated)).map(definitionDto), capabilities:{ canUse:req.currentUser.permissions.includes("clinical_protocols.use"), canManage:req.currentUser.permissions.includes("clinical_protocols.manage"), canViewAnalytics:req.currentUser.permissions.includes("clinical_protocols.analytics") } });
  }));

  app.post("/api/clinical-protocols", ...requirePermission("clinical_protocols.manage"), route(async (req,res) => {
    const current=actor(req), code=normalizeCode(req.body.code), label=requiredText(req.body.label,"Название",300), protocolProblem=requiredText(req.body.problem,"Проблема",1000), version=validateVersion(req.body);
    if (await db.get("SELECT id FROM clinical_protocol_definitions WHERE clinic_id=? AND code=?",[current.clinicId,code])) throw problem(409,"protocol_code_exists","Протокол с таким внутренним кодом уже существует");
    const id=crypto.randomUUID(), versionId=crypto.randomUUID();
    await withTransaction(db,async(tx)=>{ await tx.run("INSERT INTO clinical_protocol_definitions (id,clinic_id,code,label,problem,current_version_id,created_by_account_id,updated_by_account_id) VALUES (?,?,?,?,?,?,?,?)",[id,current.clinicId,code,label,protocolProblem,versionId,current.accountId,current.accountId]); await tx.run("INSERT INTO clinical_protocol_versions (id,clinic_id,protocol_id,version_number,label_snapshot,problem_snapshot,species_scope_json,context_terms_json,steps_json,published_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?)",[versionId,current.clinicId,id,1,label,protocolProblem,JSON.stringify(version.speciesScope),JSON.stringify(version.contextTerms),JSON.stringify(version.steps),current.accountId]); });
    await audit(db,req,"clinical_protocol_create","clinical_protocol",id,{code,version:1,stepCodes:version.steps.map((item)=>item.code)}); res.status(201).json({id,versionId,version:1});
  }));

  app.post("/api/clinical-protocols/:id/versions", ...requirePermission("clinical_protocols.manage"), route(async (req,res) => {
    const current=actor(req), id=uuid(req.params.id,"Протокол"), existing=await db.get("SELECT * FROM clinical_protocol_definitions WHERE id=? AND clinic_id=?",[id,current.clinicId]); if(!existing) throw problem(404,"protocol_not_found","Протокол не найден");
    const version=validateVersion(req.body), latest=await db.get("SELECT MAX(version_number) number FROM clinical_protocol_versions WHERE clinic_id=? AND protocol_id=?",[current.clinicId,id]), number=Number(latest.number)+1, versionId=crypto.randomUUID(), label=requiredText(req.body.label || existing.label,"Название",300), protocolProblem=requiredText(req.body.problem || existing.problem,"Проблема",1000);
    await withTransaction(db,async(tx)=>{ await tx.run("INSERT INTO clinical_protocol_versions (id,clinic_id,protocol_id,version_number,label_snapshot,problem_snapshot,species_scope_json,context_terms_json,steps_json,published_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?)",[versionId,current.clinicId,id,number,label,protocolProblem,JSON.stringify(version.speciesScope),JSON.stringify(version.contextTerms),JSON.stringify(version.steps),current.accountId]); await tx.run("UPDATE clinical_protocol_definitions SET label=?,problem=?,current_version_id=?,updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[label,protocolProblem,versionId,current.accountId,id,current.clinicId]); });
    await audit(db,req,"clinical_protocol_publish","clinical_protocol",id,{version:number,stepCodes:version.steps.map((item)=>item.code)}); res.status(201).json({id,versionId,version:number});
  }));

  for (const [path,status] of [["deactivate","deactivated"],["restore","active"]]) app.post(`/api/clinical-protocols/:id/${path}`, ...requirePermission("clinical_protocols.manage"), route(async(req,res)=>{ const current=actor(req),id=uuid(req.params.id,"Протокол"),existing=await db.get("SELECT id,code,status FROM clinical_protocol_definitions WHERE id=? AND clinic_id=?",[id,current.clinicId]); if(!existing) throw problem(404,"protocol_not_found","Протокол не найден"); if(existing.status===status) return res.json({id,status,replayed:true}); await db.run(`UPDATE clinical_protocol_definitions SET status=?,deactivated_at=${status === "deactivated" ? "CURRENT_TIMESTAMP" : "NULL"},updated_by_account_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?`,[status,current.accountId,id,current.clinicId]); await audit(db,req,`clinical_protocol_${path}`,"clinical_protocol",id,{code:existing.code,historicalRunsPreserved:true}); res.json({id,status}); }));

  app.get("/api/clinical-protocol-analytics", ...requirePermission("clinical_protocols.analytics"), route(async(req,res)=>{ const current=actor(req),days=Math.min(365,Math.max(1,Number(req.query.days)||30)); const rows=await db.all(`SELECT r.id run_id,r.protocol_id,r.applicability,r.status run_status,d.code,d.label,s.priority step_priority,s.status step_status FROM clinical_protocol_runs r JOIN clinical_protocol_definitions d ON d.id=r.protocol_id AND d.clinic_id=r.clinic_id LEFT JOIN clinical_protocol_run_steps s ON s.run_id=r.id AND s.clinic_id=r.clinic_id WHERE r.clinic_id=? AND datetime(r.created_at)>=datetime('now',?)`,[current.clinicId,`-${days} days`]); res.json({days,items:analyticsFor(rows),method:"В знаменатель включены только исполнения с подтверждённой применимостью; решения «не применим» показаны отдельно."}); }));

  app.get("/api/clinical-episodes/:id/protocol-runs", ...requirePermission("clinical_protocols.view"), route(async(req,res)=>{ const current=actor(req),episode=await episodeForRead(db,current,req.params.id), protocols=(await protocolRows(db,current.clinicId,false)).map(definitionDto), diagnosisRows=await db.all("SELECT diagnosis_code_snapshot code FROM medical_record_diagnoses WHERE clinic_id=? AND episode_id=?",[current.clinicId,episode.id]); const locked=episode.status!=="active"||!episode.medical_record_id||episode.medical_status!=="draft"; const lockReason=!episode.medical_record_id&&episode.status==="active"?"not_started":locked?"completed":null; res.json({items:await runDtos(db,current.clinicId,episode.id),suggestions:protocols.map((item)=>suggestion(item,episode,diagnosisRows.map((row)=>row.code))).sort((a,b)=>Number(b.match.suggested)-Number(a.match.suggested)||a.label.localeCompare(b.label,"ru")),locked,lockReason,capabilities:{canUse:!locked&&req.currentUser.permissions.includes("clinical_protocols.use"),canManage:req.currentUser.permissions.includes("clinical_protocols.manage"),canViewAnalytics:req.currentUser.permissions.includes("clinical_protocols.analytics")}}); }));

  app.post("/api/clinical-episodes/:id/protocol-runs", ...requirePermission("clinical_protocols.use"), route(async(req,res)=>{ const current=actor(req),episode=await episodeForWrite(db,current,req.params.id),protocolId=uuid(req.body.protocolId,"Протокол"),applicability=String(req.body.applicability||""); if(!["applicable","not_applicable"].includes(applicability)) throw problem(400,"invalid_applicability","Укажите, применим ли протокол"); const reason=applicability==="not_applicable"?requiredText(req.body.reason,"Клиническая причина",1000):optionalText(req.body.reason,1000); const protocol=await db.get(`SELECT d.id,d.status,d.current_version_id,v.steps_json FROM clinical_protocol_definitions d JOIN clinical_protocol_versions v ON v.id=d.current_version_id AND v.clinic_id=d.clinic_id WHERE d.id=? AND d.clinic_id=?`,[protocolId,current.clinicId]); if(!protocol||protocol.status!=="active") throw problem(404,"protocol_not_found","Активный протокол не найден"); if(await db.get("SELECT id FROM clinical_protocol_runs WHERE clinic_id=? AND episode_id=? AND protocol_id=?",[current.clinicId,episode.id,protocolId])) throw problem(409,"protocol_run_exists","Применимость этого протокола уже зафиксирована для эпизода"); const steps=jsonArray(protocol.steps_json),runId=crypto.randomUUID(),status=applicability==="applicable"?"active":"not_applicable"; await withTransaction(db,async(tx)=>{ await tx.run("INSERT INTO clinical_protocol_runs (id,clinic_id,episode_id,medical_record_id,protocol_id,protocol_version_id,applicability,applicability_reason,status,started_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?)",[runId,current.clinicId,episode.id,episode.medical_record_id,protocol.id,protocol.current_version_id,applicability,reason,status,current.accountId]); if(applicability==="applicable") for(const step of steps) await tx.run("INSERT INTO clinical_protocol_run_steps (id,clinic_id,run_id,step_code,label_snapshot,priority,position) VALUES (?,?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,runId,step.code,step.label,step.priority,step.position]); await tx.run("INSERT INTO clinical_protocol_history (id,clinic_id,run_id,event_type,to_status,reason,actor_account_id) VALUES (?,?,?,'applicability_decided',?,?,?)",[crypto.randomUUID(),current.clinicId,runId,applicability,reason,current.accountId]); }); await audit(db,req,"clinical_protocol_applicability","clinical_protocol_run",runId,{episodeId:episode.id,protocolId,protocolVersionId:protocol.current_version_id,applicability,reason}); res.status(201).json({id:runId,status}); }));

  app.patch("/api/clinical-protocol-runs/:runId/steps/:stepCode", ...requirePermission("clinical_protocols.use"), route(async(req,res)=>{ const current=actor(req),runId=uuid(req.params.runId,"Исполнение"),stepCode=normalizeCode(req.params.stepCode,"Код шага"),next=String(req.body.status||""); if(!STEP_STATES.has(next)) throw problem(400,"invalid_status","Шаг можно выполнить или отклонить"); const reason=next==="deviated"?requiredText(req.body.reason,"Клиническая причина",1000):optionalText(req.body.reason,1000); const run=await db.get(`SELECT r.*,e.status episode_status,m.status medical_status,a.subdomain FROM clinical_protocol_runs r JOIN clinical_episodes e ON e.id=r.episode_id AND e.clinic_id=r.clinic_id JOIN medical_records m ON m.id=r.medical_record_id AND m.clinic_id=r.clinic_id JOIN clinic_appointments a ON a.id=e.appointment_id WHERE r.id=? AND r.clinic_id=? AND a.subdomain=?`,[runId,current.clinicId,current.subdomain]); if(!run) throw problem(404,"protocol_run_not_found","Исполнение протокола не найдено"); if(run.status!=="active"||run.episode_status!=="active"||run.medical_status!=="draft") throw problem(409,"clinical_protocol_locked","Завершённый протокол, эпизод или медкарта не изменяются"); const step=await db.get("SELECT * FROM clinical_protocol_run_steps WHERE clinic_id=? AND run_id=? AND step_code=?",[current.clinicId,runId,stepCode]); if(!step) throw problem(404,"protocol_step_not_found","Шаг протокола не найден"); if(step.status!=="pending") throw problem(409,"protocol_step_decided","Решение по шагу уже зафиксировано"); let completed=false; await withTransaction(db,async(tx)=>{ await tx.run("UPDATE clinical_protocol_run_steps SET status=?,deviation_reason=?,decided_by_account_id=?,decided_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[next,reason,current.accountId,step.id,current.clinicId]); await tx.run("INSERT INTO clinical_protocol_history (id,clinic_id,run_id,step_code,event_type,from_status,to_status,reason,actor_account_id) VALUES (?,?,?,?, 'step_decided','pending',?,?,?)",[crypto.randomUUID(),current.clinicId,runId,stepCode,next,reason,current.accountId]); const pending=await tx.get("SELECT COUNT(*) count FROM clinical_protocol_run_steps WHERE clinic_id=? AND run_id=? AND status='pending'",[current.clinicId,runId]); completed=Number(pending.count)===0; if(completed){ await tx.run("UPDATE clinical_protocol_runs SET status='completed',completed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[runId,current.clinicId]); await tx.run("INSERT INTO clinical_protocol_history (id,clinic_id,run_id,event_type,to_status,actor_account_id) VALUES (?,?,?,'run_completed','completed',?)",[crypto.randomUUID(),current.clinicId,runId,current.accountId]); } }); await audit(db,req,"clinical_protocol_step_decide","clinical_protocol_run",runId,{stepCode,fromStatus:"pending",toStatus:next,reason,runCompleted:completed}); res.json({id:runId,stepCode,status:next,runCompleted:completed}); }));
}
