import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { buildSmartCondition } from "../search.js";

const ORDER_PRIORITIES = new Set(["routine", "urgent"]);
const SAMPLE_STATUSES = new Set(["collected", "sent", "received", "rejected"]);
const SAMPLE_TRANSITIONS = {
  planned: new Set(["collected", "rejected"]),
  collected: new Set(["sent", "received", "rejected"]),
  sent: new Set(["received", "rejected"]),
};
const VALUE_TYPES = new Set(["number", "text", "qualitative"]);
const RESULT_FLAGS = new Set(["normal", "abnormal_low", "abnormal_high", "abnormal", "critical_low", "critical_high", "critical"]);

function problem(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function route(handler) { return async (req, res, next) => { try { await handler(req, res); } catch (error) { next(error); } }; }
function actor(req) { return { clinicId: req.currentUser.clinic_id, accountId: req.currentUser.account_id, membershipId: req.currentUser.id, subdomain: req.currentUser.subdomain }; }
function requiredText(value, label, limit = 500) { const normalized = String(value || "").trim(); if (!normalized) throw problem(400, "invalid_input", `${label}: заполните поле`); return normalized.slice(0, limit); }
function optionalText(value, limit = 2000) { return String(value || "").trim().slice(0, limit); }
function positiveId(value, label) { const id = Number(value); if (!Number.isInteger(id) || id < 1) throw problem(400, "invalid_input", `${label}: некорректный ID`); return id; }
function uuid(value, label = "ID") { const normalized = String(value || "").toLowerCase(); if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalized)) throw problem(400, "invalid_input", `${label}: некорректный UUID`); return normalized; }
function json(value, fallback = []) { try { const parsed = JSON.parse(value || ""); return parsed ?? fallback; } catch { return fallback; } }
function finiteOrNull(value, label) { if (value === "" || value === null || value === undefined) return null; const number = Number(value); if (!Number.isFinite(number)) throw problem(400, "invalid_input", `${label}: укажите число`); return number; }
function canonicalCode(value, label = "Код") { const code = String(value || "").trim().toLowerCase(); if (!/^[a-z][a-z0-9_]{1,63}$/.test(code)) throw problem(400, "invalid_code", `${label}: латиница, цифры и _, начиная с буквы`); return code; }

export async function initializeLaboratory(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS laboratory_providers (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL, name TEXT NOT NULL, provider_type TEXT NOT NULL CHECK(provider_type IN ('internal','external','instrument')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,code)
    );
    CREATE TABLE IF NOT EXISTS laboratory_tests (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'test' CHECK(kind IN ('test','panel')),
      discipline TEXT NOT NULL DEFAULT '', specimen_type TEXT NOT NULL, container TEXT NOT NULL,
      minimum_volume TEXT NOT NULL DEFAULT '', preparation TEXT NOT NULL DEFAULT '', storage_instructions TEXT NOT NULL DEFAULT '',
      turnaround_minutes INTEGER NOT NULL DEFAULT 1440 CHECK(turnaround_minutes>0),
      service_id INTEGER REFERENCES clinic_services(id) ON DELETE RESTRICT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','deactivated')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,code)
    );
    CREATE INDEX IF NOT EXISTS idx_laboratory_tests_catalog ON laboratory_tests(clinic_id,status,name);
    CREATE TABLE IF NOT EXISTS laboratory_test_analytes (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      test_id TEXT NOT NULL REFERENCES laboratory_tests(id) ON DELETE RESTRICT,
      code TEXT NOT NULL, name TEXT NOT NULL, value_type TEXT NOT NULL CHECK(value_type IN ('number','text','qualitative')),
      unit TEXT NOT NULL DEFAULT '', method TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,test_id,code)
    );
    CREATE TABLE IF NOT EXISTS laboratory_reference_ranges (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      analyte_id TEXT NOT NULL REFERENCES laboratory_test_analytes(id) ON DELETE RESTRICT,
      version INTEGER NOT NULL, species TEXT NOT NULL DEFAULT 'all', sex TEXT NOT NULL DEFAULT 'all',
      min_age_days INTEGER, max_age_days INTEGER, reference_low REAL, reference_high REAL,
      critical_low REAL, critical_high REAL, qualitative_normal TEXT NOT NULL DEFAULT '',
      effective_from DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','superseded')),
      created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,analyte_id,version)
    );
    CREATE INDEX IF NOT EXISTS idx_laboratory_ranges_match ON laboratory_reference_ranges(clinic_id,analyte_id,status,species,sex);
    CREATE TABLE IF NOT EXISTS laboratory_orders (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      episode_id TEXT NOT NULL REFERENCES clinical_episodes(id) ON DELETE RESTRICT,
      appointment_id INTEGER NOT NULL REFERENCES clinic_appointments(id) ON DELETE RESTRICT,
      medical_record_id INTEGER NOT NULL REFERENCES medical_records(id) ON DELETE RESTRICT,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
      pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE RESTRICT,
      provider_id TEXT REFERENCES laboratory_providers(id) ON DELETE RESTRICT,
      priority TEXT NOT NULL DEFAULT 'routine' CHECK(priority IN ('routine','urgent')),
      clinical_question TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'ordered' CHECK(status IN ('ordered','cancelled')),
      idempotency_key TEXT NOT NULL,
      invoice_id INTEGER REFERENCES clinic_invoices(id) ON DELETE RESTRICT,
      created_by_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      cancelled_reason TEXT NOT NULL DEFAULT '', cancelled_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_laboratory_orders_queue ON laboratory_orders(clinic_id,status,priority,created_at);
    CREATE INDEX IF NOT EXISTS idx_laboratory_orders_episode ON laboratory_orders(clinic_id,episode_id,created_at);
    CREATE TABLE IF NOT EXISTS laboratory_order_tests (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      order_id TEXT NOT NULL REFERENCES laboratory_orders(id) ON DELETE RESTRICT,
      test_id TEXT NOT NULL REFERENCES laboratory_tests(id) ON DELETE RESTRICT,
      test_code_snapshot TEXT NOT NULL, test_name_snapshot TEXT NOT NULL,
      specimen_type_snapshot TEXT NOT NULL, container_snapshot TEXT NOT NULL,
      turnaround_minutes_snapshot INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'ordered' CHECK(status IN ('ordered','in_progress','ready','confirmed','cancelled')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,order_id,test_id)
    );
    CREATE TABLE IF NOT EXISTS laboratory_order_billing_links (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      order_id TEXT NOT NULL REFERENCES laboratory_orders(id) ON DELETE RESTRICT,
      order_test_id TEXT NOT NULL REFERENCES laboratory_order_tests(id) ON DELETE RESTRICT,
      invoice_id INTEGER NOT NULL REFERENCES clinic_invoices(id) ON DELETE RESTRICT,
      invoice_item_id INTEGER NOT NULL REFERENCES clinic_invoice_items(id) ON DELETE RESTRICT,
      service_id INTEGER NOT NULL REFERENCES clinic_services(id) ON DELETE RESTRICT,
      unit_price REAL NOT NULL, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,order_test_id)
    );
    CREATE TABLE IF NOT EXISTS laboratory_samples (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      order_id TEXT NOT NULL REFERENCES laboratory_orders(id) ON DELETE RESTRICT,
      parent_sample_id TEXT REFERENCES laboratory_samples(id) ON DELETE RESTRICT,
      barcode TEXT NOT NULL, specimen_type TEXT NOT NULL, container TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'planned' CHECK(status IN ('planned','collected','sent','received','rejected')),
      volume TEXT NOT NULL DEFAULT '', quality_flags_json TEXT NOT NULL DEFAULT '[]', rejection_reason TEXT NOT NULL DEFAULT '',
      collected_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE RESTRICT, collected_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,barcode)
    );
    CREATE INDEX IF NOT EXISTS idx_laboratory_samples_order ON laboratory_samples(clinic_id,order_id,created_at);
    CREATE TABLE IF NOT EXISTS laboratory_sample_events (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      sample_id TEXT NOT NULL REFERENCES laboratory_samples(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL, from_status TEXT, to_status TEXT, location TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      actor_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS laboratory_reports (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      order_test_id TEXT NOT NULL REFERENCES laboratory_order_tests(id) ON DELETE RESTRICT,
      version INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'preliminary' CHECK(status IN ('preliminary','final','superseded')),
      source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','file','instrument')),
      conclusion TEXT NOT NULL DEFAULT '', correction_reason TEXT NOT NULL DEFAULT '', corrected_from_id TEXT REFERENCES laboratory_reports(id) ON DELETE RESTRICT,
      attachment_name TEXT NOT NULL DEFAULT '', attachment_mime TEXT NOT NULL DEFAULT '', attachment_blob BLOB,
      created_by_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      verified_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE RESTRICT, verified_at DATETIME,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,order_test_id,version)
    );
    CREATE INDEX IF NOT EXISTS idx_laboratory_reports_test ON laboratory_reports(clinic_id,order_test_id,version);
    CREATE TABLE IF NOT EXISTS laboratory_results (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      report_id TEXT NOT NULL REFERENCES laboratory_reports(id) ON DELETE RESTRICT,
      analyte_id TEXT REFERENCES laboratory_test_analytes(id) ON DELETE RESTRICT,
      analyte_code_snapshot TEXT NOT NULL, analyte_name_snapshot TEXT NOT NULL, value_type_snapshot TEXT NOT NULL,
      numeric_value REAL, text_value TEXT NOT NULL DEFAULT '', unit_snapshot TEXT NOT NULL DEFAULT '', method_snapshot TEXT NOT NULL DEFAULT '',
      reference_range_id TEXT REFERENCES laboratory_reference_ranges(id) ON DELETE RESTRICT,
      reference_version INTEGER, reference_low REAL, reference_high REAL, critical_low REAL, critical_high REAL,
      flag TEXT NOT NULL CHECK(flag IN ('normal','abnormal_low','abnormal_high','abnormal','critical_low','critical_high','critical')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS laboratory_report_acknowledgments (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      report_id TEXT NOT NULL REFERENCES laboratory_reports(id) ON DELETE RESTRICT,
      actor_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      action_code TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,report_id)
    );
    CREATE TABLE IF NOT EXISTS laboratory_history (
      id TEXT PRIMARY KEY, clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,
      order_id TEXT NOT NULL REFERENCES laboratory_orders(id) ON DELETE RESTRICT,
      entity_type TEXT NOT NULL, entity_id TEXT NOT NULL, event_type TEXT NOT NULL, payload_json TEXT NOT NULL DEFAULT '{}',
      actor_membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_laboratory_history_order ON laboratory_history(clinic_id,order_id,created_at);
  `);
}

async function audit(db, req, action, entityType, entityId, payload = {}) {
  const current = actor(req);
  await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)", [current.clinicId,current.accountId,current.membershipId,action,entityType,entityId,JSON.stringify(payload)]);
}
async function history(db, current, orderId, entityType, entityId, eventType, payload = {}) {
  await db.run("INSERT INTO laboratory_history (id,clinic_id,order_id,entity_type,entity_id,event_type,payload_json,actor_membership_id) VALUES (?,?,?,?,?,?,?,?)", [crypto.randomUUID(),current.clinicId,orderId,entityType,entityId,eventType,JSON.stringify(payload),current.membershipId]);
}

async function providerForClinic(db, clinicId, value) {
  if (!value) return null;
  const row = await db.get("SELECT * FROM laboratory_providers WHERE id=? AND clinic_id=? AND status='active'", [uuid(value,"Лаборатория"),clinicId]);
  if (!row) throw problem(404,"provider_not_found","Лаборатория недоступна");
  return row;
}
async function testForClinic(db, clinicId, value) {
  const row = await db.get("SELECT * FROM laboratory_tests WHERE id=? AND clinic_id=? AND status='active'", [uuid(value,"Исследование"),clinicId]);
  if (!row) throw problem(404,"test_not_found","Исследование недоступно");
  return row;
}
async function orderForClinic(db, current, value) {
  const row = await db.get(`SELECT o.*,p.alias pet_name,p.type pet_type,p.sex pet_sex,p.birthday pet_birthday,c.full_name client_name,a.subdomain,lp.name provider_name
    FROM laboratory_orders o JOIN clinic_appointments a ON a.id=o.appointment_id
    JOIN pets p ON p.id=o.pet_id AND p.clinic_id=o.clinic_id JOIN clients c ON c.id=o.client_id AND c.clinic_id=o.clinic_id
    LEFT JOIN laboratory_providers lp ON lp.id=o.provider_id AND lp.clinic_id=o.clinic_id
    WHERE o.id=? AND o.clinic_id=? AND a.subdomain=?`, [uuid(value,"Заявка"),current.clinicId,current.subdomain]);
  if (!row) throw problem(404,"laboratory_order_not_found","Лабораторная заявка не найдена");
  return row;
}

async function rangeForPatient(db, clinicId, analyteId, pet, at = new Date()) {
  const ageDays = pet.pet_birthday ? Math.max(0, Math.floor((at.getTime() - new Date(pet.pet_birthday).getTime()) / 86400000)) : null;
  const rows = await db.all(`SELECT * FROM laboratory_reference_ranges WHERE clinic_id=? AND analyte_id=? AND status='active'
    AND species IN (?, 'all') AND sex IN (?, 'all') ORDER BY (species!='all') DESC,(sex!='all') DESC,version DESC`, [clinicId,analyteId,pet.pet_type || "other",pet.pet_sex || "unknown"]);
  return rows.find((row) => (row.min_age_days === null || (ageDays !== null && ageDays >= row.min_age_days)) && (row.max_age_days === null || (ageDays !== null && ageDays <= row.max_age_days))) || null;
}
function calculateFlag(analyte, range, input) {
  if (analyte.value_type === "number") {
    const value = finiteOrNull(input.value,"Результат");
    if (value === null) throw problem(400,"invalid_result","Числовой результат не заполнен");
    if (range?.critical_low !== null && range?.critical_low !== undefined && value < range.critical_low) return { numericValue:value,textValue:"",flag:"critical_low" };
    if (range?.critical_high !== null && range?.critical_high !== undefined && value > range.critical_high) return { numericValue:value,textValue:"",flag:"critical_high" };
    if (range?.reference_low !== null && range?.reference_low !== undefined && value < range.reference_low) return { numericValue:value,textValue:"",flag:"abnormal_low" };
    if (range?.reference_high !== null && range?.reference_high !== undefined && value > range.reference_high) return { numericValue:value,textValue:"",flag:"abnormal_high" };
    return { numericValue:value,textValue:"",flag:"normal" };
  }
  const value = requiredText(input.value,"Результат",4000);
  const explicit = RESULT_FLAGS.has(input.flag) ? input.flag : null;
  const normal = String(range?.qualitative_normal || "").trim();
  return { numericValue:null,textValue:value,flag:explicit || (normal && normal.toLocaleLowerCase("ru") !== value.toLocaleLowerCase("ru") ? "abnormal" : "normal") };
}

async function reportDto(db, clinicId, report) {
  const [results, acknowledgment] = await Promise.all([
    db.all("SELECT id,analyte_code_snapshot code,analyte_name_snapshot name,value_type_snapshot valueType,numeric_value numericValue,text_value textValue,unit_snapshot unit,method_snapshot method,reference_low referenceLow,reference_high referenceHigh,critical_low criticalLow,critical_high criticalHigh,flag FROM laboratory_results WHERE clinic_id=? AND report_id=? ORDER BY created_at,id", [clinicId,report.id]),
    db.get(`SELECT a.*,acc.name actor_name FROM laboratory_report_acknowledgments a JOIN memberships m ON m.id=a.actor_membership_id AND m.clinic_id=a.clinic_id JOIN accounts acc ON acc.id=m.account_id WHERE a.clinic_id=? AND a.report_id=?`,[clinicId,report.id]),
  ]);
  return { id:report.id,version:report.version,status:report.status,source:report.source,conclusion:report.conclusion,correctionReason:report.correction_reason,correctedFromId:report.corrected_from_id,attachment:report.attachment_name ? {name:report.attachment_name,mimeType:report.attachment_mime} : null,verifiedAt:report.verified_at,createdAt:report.created_at,critical:results.some((item)=>item.flag.startsWith("critical")),results,acknowledgment:acknowledgment ? {actionCode:acknowledgment.action_code,note:acknowledgment.note,actorName:acknowledgment.actor_name,createdAt:acknowledgment.created_at} : null };
}

async function orderDto(db, current, order) {
  const tests = await db.all(`SELECT ot.*,t.kind,t.discipline FROM laboratory_order_tests ot JOIN laboratory_tests t ON t.id=ot.test_id AND t.clinic_id=ot.clinic_id WHERE ot.clinic_id=? AND ot.order_id=? ORDER BY ot.created_at`,[current.clinicId,order.id]);
  const samples = await db.all(`SELECT s.*,a.name collector_name FROM laboratory_samples s LEFT JOIN memberships m ON m.id=s.collected_by_membership_id AND m.clinic_id=s.clinic_id LEFT JOIN accounts a ON a.id=m.account_id WHERE s.clinic_id=? AND s.order_id=? ORDER BY s.created_at`,[current.clinicId,order.id]);
  for (const sample of samples) sample.events = await db.all(`SELECT e.*,a.name actor_name FROM laboratory_sample_events e JOIN memberships m ON m.id=e.actor_membership_id AND m.clinic_id=e.clinic_id JOIN accounts a ON a.id=m.account_id WHERE e.clinic_id=? AND e.sample_id=? ORDER BY e.created_at,e.id`,[current.clinicId,sample.id]);
  for (const test of tests) {
    test.analytes = await db.all("SELECT id,code,name,value_type,unit,method,position FROM laboratory_test_analytes WHERE clinic_id=? AND test_id=? ORDER BY position,name",[current.clinicId,test.test_id]);
    for (const analyte of test.analytes) {
      const range = await rangeForPatient(db, current.clinicId, analyte.id, order);
      analyte.range = range ? {version:range.version,referenceLow:range.reference_low,referenceHigh:range.reference_high,criticalLow:range.critical_low,criticalHigh:range.critical_high,qualitativeNormal:range.qualitative_normal} : null;
    }
    const reportRows = await db.all("SELECT * FROM laboratory_reports WHERE clinic_id=? AND order_test_id=? ORDER BY version",[current.clinicId,test.id]);
    test.reports=[]; for (const report of reportRows) test.reports.push(await reportDto(db,current.clinicId,report));
  }
  const activeReports=tests.map((item)=>item.reports.findLast((report)=>report.status!=="superseded")).filter(Boolean);
  let displayStatus="ordered";
  if (tests.length && tests.every((item)=>item.status==="confirmed")) displayStatus="confirmed";
  else if (tests.some((item)=>["ready","confirmed"].includes(item.status))) displayStatus="ready";
  else if (tests.some((item)=>item.status==="in_progress") || samples.some((item)=>item.status==="received")) displayStatus="in_progress";
  else if (samples.some((item)=>item.status==="sent")) displayStatus="sent";
  else if (samples.some((item)=>item.status==="collected")) displayStatus="collected";
  if (order.status==="cancelled") displayStatus="cancelled";
  return { id:order.id,episodeId:order.episode_id,appointmentId:order.appointment_id,medicalRecordId:order.medical_record_id,clientId:order.client_id,clientName:order.client_name,petId:order.pet_id,petName:order.pet_name,petType:order.pet_type,priority:order.priority,clinicalQuestion:order.clinical_question,status:order.status,displayStatus,providerId:order.provider_id,providerName:order.provider_name||"",invoiceId:order.invoice_id,createdAt:order.created_at,tests:tests.map((test)=>({id:test.id,testId:test.test_id,code:test.test_code_snapshot,name:test.test_name_snapshot,specimenType:test.specimen_type_snapshot,container:test.container_snapshot,turnaroundMinutes:test.turnaround_minutes_snapshot,status:test.status,kind:test.kind,discipline:test.discipline,analytes:test.analytes.map((analyte)=>({id:analyte.id,code:analyte.code,name:analyte.name,valueType:analyte.value_type,unit:analyte.unit,method:analyte.method,position:analyte.position,range:analyte.range})),reports:test.reports})),samples:samples.map((sample)=>({id:sample.id,parentSampleId:sample.parent_sample_id,barcode:sample.barcode,specimenType:sample.specimen_type,container:sample.container,status:sample.status,volume:sample.volume,qualityFlags:json(sample.quality_flags_json),rejectionReason:sample.rejection_reason,collectorName:sample.collector_name||"",collectedAt:sample.collected_at,createdAt:sample.created_at,events:sample.events.map((event)=>({id:event.id,eventType:event.event_type,fromStatus:event.from_status,toStatus:event.to_status,location:event.location,note:event.note,actorName:event.actor_name,createdAt:event.created_at}))})),criticalPending:activeReports.some((report)=>report.critical&&!report.acknowledgment) };
}

async function catalogPayload(db, current, includeAdmin = false) {
  const [providers, tests, services] = await Promise.all([
    db.all(`SELECT id,code,name,provider_type providerType,status FROM laboratory_providers WHERE clinic_id=? ${includeAdmin?"":"AND status='active'"} ORDER BY name`,[current.clinicId]),
    db.all(`SELECT id,code,name,kind,discipline,specimen_type specimenType,container,minimum_volume minimumVolume,preparation,storage_instructions storageInstructions,turnaround_minutes turnaroundMinutes,service_id serviceId,status FROM laboratory_tests WHERE clinic_id=? ${includeAdmin?"":"AND status='active'"} ORDER BY name`,[current.clinicId]),
    includeAdmin ? db.all("SELECT id,name,service_group serviceGroup,base_price basePrice FROM clinic_services WHERE clinic_id=? AND status='active' ORDER BY name",[current.clinicId]) : [],
  ]);
  for (const test of tests) {
    test.analytes=await db.all("SELECT id,code,name,value_type valueType,unit,method,position FROM laboratory_test_analytes WHERE clinic_id=? AND test_id=? ORDER BY position,name",[current.clinicId,test.id]);
    for (const analyte of test.analytes) analyte.ranges=await db.all("SELECT id,version,species,sex,min_age_days minAgeDays,max_age_days maxAgeDays,reference_low referenceLow,reference_high referenceHigh,critical_low criticalLow,critical_high criticalHigh,qualitative_normal qualitativeNormal,effective_from effectiveFrom,status FROM laboratory_reference_ranges WHERE clinic_id=? AND analyte_id=? ORDER BY version DESC",[current.clinicId,analyte.id]);
  }
  return {providers,tests,services};
}

export async function laboratoryOrdersForEpisode(db, req, episodeId) {
  if (!req.currentUser.permissions.includes("laboratory.view")) return [];
  const current=actor(req);
  const rows=await db.all(`SELECT o.*,p.alias pet_name,p.type pet_type,p.sex pet_sex,p.birthday pet_birthday,c.full_name client_name,lp.name provider_name FROM laboratory_orders o JOIN pets p ON p.id=o.pet_id AND p.clinic_id=o.clinic_id JOIN clients c ON c.id=o.client_id AND c.clinic_id=o.clinic_id LEFT JOIN laboratory_providers lp ON lp.id=o.provider_id AND lp.clinic_id=o.clinic_id WHERE o.clinic_id=? AND o.episode_id=? ORDER BY o.created_at DESC`,[current.clinicId,episodeId]);
  const result=[]; for(const row of rows) result.push(await orderDto(db,current,row)); return result;
}

export function registerLaboratoryRoutes({ app, db, requirePermission }) {
  app.get("/api/laboratory/catalog",...requirePermission("laboratory.view"),route(async(req,res)=>res.json(await catalogPayload(db,actor(req),req.currentUser.permissions.includes("laboratory.catalog.manage")))));
  app.post("/api/laboratory/providers",...requirePermission("laboratory.catalog.manage"),route(async(req,res)=>{
    const current=actor(req),type=["internal","external","instrument"].includes(req.body.providerType)?req.body.providerType:null;if(!type)throw problem(400,"invalid_provider_type","Выберите тип лаборатории");
    const code=canonicalCode(req.body.code);if(await db.get("SELECT id FROM laboratory_providers WHERE clinic_id=? AND code=?",[current.clinicId,code]))throw problem(409,"provider_code_conflict","Код лаборатории уже используется");const id=crypto.randomUUID();await db.run("INSERT INTO laboratory_providers (id,clinic_id,code,name,provider_type,created_by_account_id) VALUES (?,?,?,?,?,?)",[id,current.clinicId,code,requiredText(req.body.name,"Название",200),type,current.accountId]);await audit(db,req,"laboratory_provider_create","laboratory_provider",id,{type});res.status(201).json({id});
  }));
  app.post("/api/laboratory/tests",...requirePermission("laboratory.catalog.manage"),route(async(req,res)=>{
    const current=actor(req),kind=["test","panel"].includes(req.body.kind)?req.body.kind:null;if(!kind)throw problem(400,"invalid_test_kind","Выберите тип: исследование или панель");
    const analytes=Array.isArray(req.body.analytes)?req.body.analytes:[];if(!analytes.length)throw problem(400,"invalid_analytes","Добавьте хотя бы один показатель");
    const serviceId=req.body.serviceId?positiveId(req.body.serviceId,"Услуга"):null;if(serviceId&&!await db.get("SELECT id FROM clinic_services WHERE id=? AND clinic_id=? AND status='active'",[serviceId,current.clinicId]))throw problem(404,"service_not_found","Услуга клиники не найдена");const code=canonicalCode(req.body.code);if(await db.get("SELECT id FROM laboratory_tests WHERE clinic_id=? AND code=?",[current.clinicId,code]))throw problem(409,"test_code_conflict","Код исследования уже используется");
    const analyteCodes=new Set();
    for(const item of analytes){
      const itemCode=canonicalCode(item.code,"Код показателя");
      if(analyteCodes.has(itemCode))throw problem(400,"duplicate_analyte_code","Коды показателей внутри исследования не должны повторяться");
      analyteCodes.add(itemCode);
    }
    const id=crypto.randomUUID();await withTransaction(db,async(tx)=>{await tx.run(`INSERT INTO laboratory_tests (id,clinic_id,code,name,kind,discipline,specimen_type,container,minimum_volume,preparation,storage_instructions,turnaround_minutes,service_id,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[id,current.clinicId,code,requiredText(req.body.name,"Название",200),kind,optionalText(req.body.discipline,100),requiredText(req.body.specimenType,"Биоматериал",100),requiredText(req.body.container,"Контейнер",100),optionalText(req.body.minimumVolume,100),optionalText(req.body.preparation,1000),optionalText(req.body.storageInstructions,1000),Math.max(1,Math.min(525600,Number(req.body.turnaroundMinutes)||1440)),serviceId,current.accountId]);for(let index=0;index<analytes.length;index++){const item=analytes[index],valueType=VALUE_TYPES.has(item.valueType)?item.valueType:null;if(!valueType)throw problem(400,"invalid_value_type","Некорректный тип показателя");await tx.run("INSERT INTO laboratory_test_analytes (id,clinic_id,test_id,code,name,value_type,unit,method,position) VALUES (?,?,?,?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,id,canonicalCode(item.code,"Код показателя"),requiredText(item.name,"Показатель",200),valueType,optionalText(item.unit,40),optionalText(item.method,200),index]);}});await audit(db,req,"laboratory_test_create","laboratory_test",id,{kind,analytes:analytes.length});res.status(201).json({id});
  }));
  app.post("/api/laboratory/analytes/:id/reference-ranges",...requirePermission("laboratory.catalog.manage"),route(async(req,res)=>{
    const current=actor(req),analyteId=uuid(req.params.id,"Показатель"),analyte=await db.get("SELECT id FROM laboratory_test_analytes WHERE id=? AND clinic_id=?",[analyteId,current.clinicId]);if(!analyte)throw problem(404,"analyte_not_found","Показатель не найден");
    const low=finiteOrNull(req.body.referenceLow,"Нижняя граница"),high=finiteOrNull(req.body.referenceHigh,"Верхняя граница"),criticalLow=finiteOrNull(req.body.criticalLow,"Критический минимум"),criticalHigh=finiteOrNull(req.body.criticalHigh,"Критический максимум");if(low!==null&&high!==null&&low>high)throw problem(400,"invalid_range","Нижняя граница выше верхней");
    const minAge=finiteOrNull(req.body.minAgeDays,"Возраст от"),maxAge=finiteOrNull(req.body.maxAgeDays,"Возраст до"),species=optionalText(req.body.species,30)||"all",sex=optionalText(req.body.sex,20)||"all";if(minAge!==null&&maxAge!==null&&minAge>maxAge)throw problem(400,"invalid_age_range","Начало возрастного диапазона позже конца");
    const id=crypto.randomUUID();await withTransaction(db,async(tx)=>{const latest=await tx.get("SELECT COALESCE(MAX(version),0) version FROM laboratory_reference_ranges WHERE clinic_id=? AND analyte_id=?",[current.clinicId,analyteId]);await tx.run("UPDATE laboratory_reference_ranges SET status='superseded' WHERE clinic_id=? AND analyte_id=? AND status='active' AND species=? AND sex=? AND COALESCE(min_age_days,-1)=COALESCE(?,-1) AND COALESCE(max_age_days,-1)=COALESCE(?,-1)",[current.clinicId,analyteId,species,sex,minAge,maxAge]);await tx.run(`INSERT INTO laboratory_reference_ranges (id,clinic_id,analyte_id,version,species,sex,min_age_days,max_age_days,reference_low,reference_high,critical_low,critical_high,qualitative_normal,created_by_account_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[id,current.clinicId,analyteId,Number(latest.version)+1,species,sex,minAge,maxAge,low,high,criticalLow,criticalHigh,optionalText(req.body.qualitativeNormal,200),current.accountId]);});await audit(db,req,"laboratory_reference_range_publish","laboratory_analyte",analyteId,{rangeId:id});res.status(201).json({id});
  }));
  app.patch("/api/laboratory/tests/:id",...requirePermission("laboratory.catalog.manage"),route(async(req,res)=>{
    const current=actor(req),id=uuid(req.params.id,"Исследование"),test=await db.get("SELECT * FROM laboratory_tests WHERE id=? AND clinic_id=?",[id,current.clinicId]);if(!test)throw problem(404,"test_not_found","Исследование не найдено");
    const name=req.body.name===undefined?test.name:requiredText(req.body.name,"Название",200),discipline=req.body.discipline===undefined?test.discipline:optionalText(req.body.discipline,100),specimenType=req.body.specimenType===undefined?test.specimen_type:requiredText(req.body.specimenType,"Биоматериал",100),container=req.body.container===undefined?test.container:requiredText(req.body.container,"Контейнер",100),minimumVolume=req.body.minimumVolume===undefined?test.minimum_volume:optionalText(req.body.minimumVolume,100),preparation=req.body.preparation===undefined?test.preparation:optionalText(req.body.preparation,1000),storageInstructions=req.body.storageInstructions===undefined?test.storage_instructions:optionalText(req.body.storageInstructions,1000),turnaround=req.body.turnaroundMinutes===undefined?test.turnaround_minutes:Math.max(1,Math.min(525600,Number(req.body.turnaroundMinutes)||1440));
    let serviceId=test.service_id;if(req.body.serviceId!==undefined){serviceId=req.body.serviceId?positiveId(req.body.serviceId,"Услуга"):null;if(serviceId&&!await db.get("SELECT id FROM clinic_services WHERE id=? AND clinic_id=? AND status='active'",[serviceId,current.clinicId]))throw problem(404,"service_not_found","Услуга клиники не найдена");}
    await db.run("UPDATE laboratory_tests SET name=?,discipline=?,specimen_type=?,container=?,minimum_volume=?,preparation=?,storage_instructions=?,turnaround_minutes=?,service_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[name,discipline,specimenType,container,minimumVolume,preparation,storageInstructions,turnaround,serviceId,id,current.clinicId]);
    await audit(db,req,"laboratory_test_update","laboratory_test",id,{name,turnaround,serviceId});res.json({id});
  }));
  app.patch("/api/laboratory/tests/:id/status",...requirePermission("laboratory.catalog.manage"),route(async(req,res)=>{
    const current=actor(req),id=uuid(req.params.id,"Исследование"),status=String(req.body.status||"");if(!["active","deactivated"].includes(status))throw problem(400,"invalid_status","Статус может быть active или deactivated");
    const test=await db.get("SELECT id,status FROM laboratory_tests WHERE id=? AND clinic_id=?",[id,current.clinicId]);if(!test)throw problem(404,"test_not_found","Исследование не найдено");if(test.status===status)return res.json({id,status,replayed:true});
    await db.run("UPDATE laboratory_tests SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[status,id,current.clinicId]);await audit(db,req,"laboratory_test_status","laboratory_test",id,{status});res.json({id,status});
  }));
  app.post("/api/laboratory/tests/:id/analytes",...requirePermission("laboratory.catalog.manage"),route(async(req,res)=>{
    const current=actor(req),id=uuid(req.params.id,"Исследование"),test=await db.get("SELECT id FROM laboratory_tests WHERE id=? AND clinic_id=?",[id,current.clinicId]);if(!test)throw problem(404,"test_not_found","Исследование не найдено");
    const valueType=VALUE_TYPES.has(req.body.valueType)?req.body.valueType:null;if(!valueType)throw problem(400,"invalid_value_type","Некорректный тип показателя");
    const code=canonicalCode(req.body.code,"Код показателя");if(await db.get("SELECT id FROM laboratory_test_analytes WHERE clinic_id=? AND test_id=? AND code=?",[current.clinicId,id,code]))throw problem(409,"analyte_code_conflict","Код показателя уже используется в исследовании");
    const analyteId=crypto.randomUUID(),position=await db.get("SELECT COALESCE(MAX(position),-1)+1 position FROM laboratory_test_analytes WHERE clinic_id=? AND test_id=?",[current.clinicId,id]);
    await db.run("INSERT INTO laboratory_test_analytes (id,clinic_id,test_id,code,name,value_type,unit,method,position) VALUES (?,?,?,?,?,?,?,?,?)",[analyteId,current.clinicId,id,code,requiredText(req.body.name,"Показатель",200),valueType,optionalText(req.body.unit,40),optionalText(req.body.method,200),Number(position.position)]);await audit(db,req,"laboratory_analyte_add","laboratory_test",id,{analyteId,code});res.status(201).json({id:analyteId});
  }));
  app.patch("/api/laboratory/providers/:id",...requirePermission("laboratory.catalog.manage"),route(async(req,res)=>{
    const current=actor(req),id=uuid(req.params.id,"Лаборатория"),provider=await db.get("SELECT * FROM laboratory_providers WHERE id=? AND clinic_id=?",[id,current.clinicId]);if(!provider)throw problem(404,"provider_not_found","Лаборатория не найдена");
    const name=req.body.name===undefined?provider.name:requiredText(req.body.name,"Название",200);let type=provider.provider_type;if(req.body.providerType!==undefined){type=["internal","external","instrument"].includes(req.body.providerType)?req.body.providerType:null;if(!type)throw problem(400,"invalid_provider_type","Выберите тип лаборатории");}
    await db.run("UPDATE laboratory_providers SET name=?,provider_type=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[name,type,id,current.clinicId]);await audit(db,req,"laboratory_provider_update","laboratory_provider",id,{name,type});res.json({id});
  }));
  app.patch("/api/laboratory/providers/:id/status",...requirePermission("laboratory.catalog.manage"),route(async(req,res)=>{
    const current=actor(req),id=uuid(req.params.id,"Лаборатория"),status=String(req.body.status||"");if(!["active","deactivated"].includes(status))throw problem(400,"invalid_status","Статус может быть active или deactivated");
    const provider=await db.get("SELECT id,status FROM laboratory_providers WHERE id=? AND clinic_id=?",[id,current.clinicId]);if(!provider)throw problem(404,"provider_not_found","Лаборатория не найдена");if(provider.status===status)return res.json({id,status,replayed:true});
    await db.run("UPDATE laboratory_providers SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[status,id,current.clinicId]);await audit(db,req,"laboratory_provider_status","laboratory_provider",id,{status});res.json({id,status});
  }));

  const hasReady="EXISTS(SELECT 1 FROM laboratory_order_tests rt WHERE rt.clinic_id=o.clinic_id AND rt.order_id=o.id AND rt.status IN ('ready','confirmed'))";
  const hasPendingVerify="EXISTS(SELECT 1 FROM laboratory_order_tests pv WHERE pv.clinic_id=o.clinic_id AND pv.order_id=o.id AND pv.status='ready')";
  const allConfirmed="NOT EXISTS(SELECT 1 FROM laboratory_order_tests ct WHERE ct.clinic_id=o.clinic_id AND ct.order_id=o.id AND ct.status<>'confirmed')";
  const isOverdue="EXISTS(SELECT 1 FROM laboratory_order_tests ov WHERE ov.clinic_id=o.clinic_id AND ov.order_id=o.id AND ov.status NOT IN ('confirmed','ready','cancelled') AND ov.turnaround_minutes_snapshot>0 AND (CAST(strftime('%s','now') AS INTEGER)-CAST(strftime('%s',o.created_at) AS INTEGER))>ov.turnaround_minutes_snapshot*60)";
  const criticalOpen=`EXISTS(SELECT 1 FROM laboratory_order_tests kt JOIN laboratory_reports kr ON kr.clinic_id=kt.clinic_id AND kr.order_test_id=kt.id AND kr.status='final' JOIN laboratory_results ks ON ks.clinic_id=kr.clinic_id AND ks.report_id=kr.id AND ks.flag LIKE 'critical%' WHERE kt.clinic_id=o.clinic_id AND kt.order_id=o.id AND NOT EXISTS(SELECT 1 FROM laboratory_report_acknowledgments ka WHERE ka.clinic_id=o.clinic_id AND ka.report_id=kr.id))`;

  app.get("/api/laboratory/summary",...requirePermission("laboratory.view"),route(async(req,res)=>{
    const current=actor(req);
    const row=await db.get(`SELECT
      SUM(CASE WHEN o.status='ordered' AND NOT (${allConfirmed}) THEN 1 ELSE 0 END) active,
      SUM(CASE WHEN o.status='ordered' AND ${hasPendingVerify} THEN 1 ELSE 0 END) pendingVerification,
      SUM(CASE WHEN o.status='ordered' AND ${criticalOpen} THEN 1 ELSE 0 END) critical,
      SUM(CASE WHEN o.status='ordered' AND NOT (${allConfirmed}) AND ${isOverdue} THEN 1 ELSE 0 END) overdue,
      SUM(CASE WHEN o.status='ordered' AND ${allConfirmed} THEN 1 ELSE 0 END) confirmed,
      COUNT(*) total
      FROM laboratory_orders o JOIN clinic_appointments a ON a.id=o.appointment_id
      WHERE o.clinic_id=? AND a.subdomain=?`,[current.clinicId,current.subdomain]);
    res.json({
      active:Number(row?.active)||0,
      pendingVerification:Number(row?.pendingVerification)||0,
      critical:Number(row?.critical)||0,
      overdue:Number(row?.overdue)||0,
      confirmed:Number(row?.confirmed)||0,
      total:Number(row?.total)||0,
    });
  }));

  app.get("/api/laboratory/orders",...requirePermission("laboratory.view"),route(async(req,res)=>{
    const current=actor(req);
    const where=["o.clinic_id=?","a.subdomain=?"],params=[current.clinicId,current.subdomain];
    const scope=String(req.query.scope||"active");
    if(scope==="active")where.push("o.status='ordered'",`NOT (${allConfirmed})`);
    else if(scope==="ready")where.push("o.status='ordered'",hasReady);
    else if(scope==="pending_verification")where.push("o.status='ordered'",hasPendingVerify);
    else if(scope==="overdue")where.push("o.status='ordered'",`NOT (${allConfirmed})`,isOverdue);
    else if(scope==="critical")where.push("o.status='ordered'",criticalOpen);
    else if(scope==="confirmed")where.push("o.status='ordered'",allConfirmed);
    else if(scope==="cancelled")where.push("o.status='cancelled'");
    if(req.query.query){
      const query=String(req.query.query).trim();
      const sampleSmart=buildSmartCondition(["sq.barcode"],query);
      const testSmart=buildSmartCondition(["tq.test_name_snapshot"],query);
      const petSmart=buildSmartCondition(["p.alias","c.full_name"],query);
      where.push(`(EXISTS(SELECT 1 FROM laboratory_samples sq WHERE sq.clinic_id=o.clinic_id AND sq.order_id=o.id AND (${sampleSmart.sql})) OR EXISTS(SELECT 1 FROM laboratory_order_tests tq WHERE tq.clinic_id=o.clinic_id AND tq.order_id=o.id AND (${testSmart.sql})) OR (${petSmart.sql}))`);
      params.push(...sampleSmart.params,...testSmart.params,...petSmart.params);
    }
    if(req.query.providerId){where.push("o.provider_id=?");params.push(uuid(req.query.providerId,"Лаборатория"));}
    if(req.query.petId){where.push("o.pet_id=?");params.push(positiveId(req.query.petId,"Питомец"));}
    if(req.query.medicalRecordId){where.push("o.medical_record_id=?");params.push(positiveId(req.query.medicalRecordId,"Медкарта"));}
    if(req.query.from){where.push("date(o.created_at)>=date(?)");params.push(String(req.query.from));}
    if(req.query.to){where.push("date(o.created_at)<=date(?)");params.push(String(req.query.to));}
    const limit=Math.min(200,Math.max(1,Number(req.query.limit)||50)),offset=Math.max(0,Number(req.query.offset)||0);
    const condition=`FROM laboratory_orders o JOIN clinic_appointments a ON a.id=o.appointment_id JOIN pets p ON p.id=o.pet_id AND p.clinic_id=o.clinic_id JOIN clients c ON c.id=o.client_id AND c.clinic_id=o.clinic_id LEFT JOIN laboratory_providers lp ON lp.id=o.provider_id AND lp.clinic_id=o.clinic_id WHERE ${where.join(" AND ")}`;
    const [{total}]=await db.all(`SELECT COUNT(*) total ${condition}`,params);
    const rows=await db.all(`SELECT o.*,p.alias pet_name,p.type pet_type,p.sex pet_sex,p.birthday pet_birthday,c.full_name client_name,lp.name provider_name ${condition} ORDER BY CASE o.priority WHEN 'urgent' THEN 0 ELSE 1 END,o.created_at DESC LIMIT ? OFFSET ?`,[...params,limit,offset]);
    const items=[];for(const row of rows)items.push(await orderDto(db,current,row));res.json({items,total,limit,offset});
  }));
  app.get("/api/laboratory/orders/:id",...requirePermission("laboratory.view"),route(async(req,res)=>{const current=actor(req),order=await orderForClinic(db,current,req.params.id);res.json(await orderDto(db,current,order));}));
  app.post("/api/laboratory/orders/:id/cancel",...requirePermission("laboratory.order"),route(async(req,res)=>{const current=actor(req),order=await orderForClinic(db,current,req.params.id);if(order.status==="cancelled")return res.json({id:order.id,status:"cancelled",replayed:true});if(await db.get("SELECT r.id FROM laboratory_reports r JOIN laboratory_order_tests ot ON ot.id=r.order_test_id AND ot.clinic_id=r.clinic_id WHERE ot.order_id=? AND r.clinic_id=? LIMIT 1",[order.id,current.clinicId]))throw problem(409,"order_has_results","Заявку с результатами нельзя отменить; оформите исправление результата");const reason=requiredText(req.body.reason,"Причина отмены",1000);await withTransaction(db,async(tx)=>{await tx.run("UPDATE laboratory_orders SET status='cancelled',cancelled_reason=?,cancelled_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[reason,order.id,current.clinicId]);await tx.run("UPDATE laboratory_order_tests SET status='cancelled' WHERE order_id=? AND clinic_id=?",[order.id,current.clinicId]);if(order.invoice_id){const invoice=await tx.get("SELECT status,paid_amount FROM clinic_invoices WHERE id=?",[order.invoice_id]);if(invoice?.status==="draft"&&Number(invoice.paid_amount)===0){const links=await tx.all("SELECT invoice_item_id invoiceItemId FROM laboratory_order_billing_links WHERE clinic_id=? AND order_id=?",[current.clinicId,order.id]);await tx.run("DELETE FROM laboratory_order_billing_links WHERE clinic_id=? AND order_id=?",[current.clinicId,order.id]);for(const link of links)await tx.run("DELETE FROM clinic_invoice_items WHERE id=? AND invoice_id=?",[link.invoiceItemId,order.invoice_id]);await tx.run("UPDATE clinic_invoices SET amount=(SELECT COALESCE(SUM(total),0) FROM clinic_invoice_items WHERE invoice_id=?),updated_at=CURRENT_TIMESTAMP WHERE id=?",[order.invoice_id,order.invoice_id]);}}await history(tx,current,order.id,"order",order.id,"cancelled",{reason,invoiceId:order.invoice_id});});await audit(db,req,"laboratory_order_cancel","laboratory_order",order.id,{reason,invoiceId:order.invoice_id});res.json({id:order.id,status:"cancelled"});}));

  app.post("/api/clinical-episodes/:id/laboratory-orders",...requirePermission("laboratory.order"),route(async(req,res)=>{
    const current=actor(req),episodeId=uuid(req.params.id,"Эпизод"),priority=ORDER_PRIORITIES.has(req.body.priority)?req.body.priority:null;if(!priority)throw problem(400,"invalid_priority","Выберите срочность");
    const episode=await db.get(`SELECT e.*,a.subdomain,a.status appointment_status,m.id medical_record_id,m.status medical_status FROM clinical_episodes e JOIN clinic_appointments a ON a.id=e.appointment_id LEFT JOIN medical_records m ON m.clinic_id=e.clinic_id AND m.episode_id=e.id WHERE e.id=? AND e.clinic_id=? AND a.subdomain=? ORDER BY m.id DESC LIMIT 1`,[episodeId,current.clinicId,current.subdomain]);if(!episode)throw problem(404,"episode_not_found","Клинический эпизод не найден");if(episode.status!=="active"||!episode.medical_record_id||episode.medical_status!=="draft")throw problem(409,"laboratory_order_locked","Исследование назначается из открытой медкарты активного эпизода");if(!episode.client_id||!episode.pet_id||!episode.branch_id)throw problem(409,"episode_identity_incomplete","Для заявки нужны филиал, клиент и питомец");
    const provider=await providerForClinic(db,current.clinicId,req.body.providerId),ids=[...new Set(Array.isArray(req.body.testIds)?req.body.testIds:[])];if(!ids.length)throw problem(400,"invalid_tests","Выберите исследования");const tests=[];for(const id of ids)tests.push(await testForClinic(db,current.clinicId,id));
    const idempotencyKey=String(req.get("Idempotency-Key")||req.body.idempotencyKey||crypto.randomUUID()).trim().slice(0,200),replay=await db.get("SELECT id,episode_id episodeId,invoice_id invoiceId FROM laboratory_orders WHERE clinic_id=? AND idempotency_key=?",[current.clinicId,idempotencyKey]);if(replay&&replay.episodeId!==episodeId)throw problem(409,"idempotency_conflict","Idempotency-Key уже использован для другого эпизода");if(replay)return res.json({id:replay.id,invoiceId:replay.invoiceId,replayed:true});
    const orderId=crypto.randomUUID(),bill=Boolean(req.body.addToInvoice);let invoiceId=null;
    await withTransaction(db,async(tx)=>{if(bill){const unbillable=tests.find((item)=>!item.service_id);if(unbillable)throw problem(409,"laboratory_service_missing",`Для «${unbillable.name}» не привязана услуга`);let invoice=await tx.get("SELECT * FROM clinic_invoices WHERE subdomain=? AND episode_id=? AND status='draft' AND paid_amount=0 ORDER BY id DESC LIMIT 1",[current.subdomain,episodeId]);if(!invoice){const created=await tx.run(`INSERT INTO clinic_invoices (subdomain,clinic_id,canonical_client_id,pet_id,appointment_id,doctor_membership_id,invoice_date,status,amount,paid_amount,notes,episode_id,updated_at) VALUES (?,?,?,?,?,?,CURRENT_TIMESTAMP,'draft',0,0,?,?,CURRENT_TIMESTAMP)`,[current.subdomain,episode.branch_id,episode.client_id,episode.pet_id,episode.appointment_id,episode.doctor_membership_id,"Создан из лабораторной заявки",episodeId]);invoice={id:created.lastID};}invoiceId=invoice.id;}
      await tx.run(`INSERT INTO laboratory_orders (id,clinic_id,episode_id,appointment_id,medical_record_id,client_id,pet_id,provider_id,priority,clinical_question,idempotency_key,invoice_id,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,[orderId,current.clinicId,episodeId,episode.appointment_id,episode.medical_record_id,episode.client_id,episode.pet_id,provider?.id||null,priority,optionalText(req.body.clinicalQuestion,2000),idempotencyKey,invoiceId,current.membershipId]);
      for(const test of tests){const orderTestId=crypto.randomUUID();await tx.run(`INSERT INTO laboratory_order_tests (id,clinic_id,order_id,test_id,test_code_snapshot,test_name_snapshot,specimen_type_snapshot,container_snapshot,turnaround_minutes_snapshot) VALUES (?,?,?,?,?,?,?,?,?)`,[orderTestId,current.clinicId,orderId,test.id,test.code,test.name,test.specimen_type,test.container,test.turnaround_minutes]);if(invoiceId){const service=await tx.get("SELECT s.id,s.name,s.base_price,COALESCE(bp.price,s.base_price) price FROM clinic_services s LEFT JOIN clinic_service_branch_prices bp ON bp.service_id=s.id AND bp.branch_id=? WHERE s.id=? AND s.clinic_id=? AND s.status='active'",[episode.branch_id,test.service_id,current.clinicId]);if(!service)throw problem(404,"service_not_found",`Услуга для «${test.name}» недоступна`);const invoiceItem=await tx.run("INSERT INTO clinic_invoice_items (invoice_id,item_type,reference_id,name,quantity,unit_price,total) VALUES (?,'service',?,?,?,?,?)",[invoiceId,service.id,service.name,1,service.price,service.price]);await tx.run("INSERT INTO laboratory_order_billing_links (id,clinic_id,order_id,order_test_id,invoice_id,invoice_item_id,service_id,unit_price) VALUES (?,?,?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,orderId,orderTestId,invoiceId,invoiceItem.lastID,service.id,service.price]);}}
      if(invoiceId){await tx.run("UPDATE clinic_invoices SET amount=(SELECT COALESCE(SUM(total),0) FROM clinic_invoice_items WHERE invoice_id=?),updated_at=CURRENT_TIMESTAMP WHERE id=?",[invoiceId,invoiceId]);await tx.run("UPDATE medical_records SET invoice_id=COALESCE(invoice_id,?) WHERE id=? AND clinic_id=?",[invoiceId,episode.medical_record_id,current.clinicId]);}
      await history(tx,current,orderId,"order",orderId,"ordered",{testIds:tests.map((item)=>item.id),invoiceId});});await audit(db,req,"laboratory_order_create","laboratory_order",orderId,{episodeId,testCount:tests.length,invoiceId});res.status(201).json({id:orderId,invoiceId});
  }));

  app.post("/api/laboratory/orders/:id/samples",...requirePermission("laboratory.collect"),route(async(req,res)=>{
    const current=actor(req),order=await orderForClinic(db,current,req.params.id);if(order.status!=="ordered")throw problem(409,"order_locked","Отменённая заявка не принимает образцы");const parent=req.body.parentSampleId?uuid(req.body.parentSampleId,"Исходная проба"):null;if(parent&&!await db.get("SELECT id FROM laboratory_samples WHERE id=? AND order_id=? AND clinic_id=?",[parent,order.id,current.clinicId]))throw problem(404,"sample_not_found","Исходная проба не найдена");
    const id=crypto.randomUUID(),barcode=optionalText(req.body.barcode,80)||`H${new Date().toISOString().slice(2,10).replaceAll("-","")}${crypto.randomBytes(4).toString("hex").toUpperCase()}`;if(await db.get("SELECT id FROM laboratory_samples WHERE clinic_id=? AND barcode=?",[current.clinicId,barcode]))throw problem(409,"barcode_conflict","Этот штрих-код уже используется в другой пробе");await withTransaction(db,async(tx)=>{await tx.run(`INSERT INTO laboratory_samples (id,clinic_id,order_id,parent_sample_id,barcode,specimen_type,container,status,volume,quality_flags_json,collected_by_membership_id,collected_at) VALUES (?,?,?,?,?,?,?,'collected',?,?,?,CURRENT_TIMESTAMP)`,[id,current.clinicId,order.id,parent,barcode,requiredText(req.body.specimenType,"Биоматериал",100),requiredText(req.body.container,"Контейнер",100),optionalText(req.body.volume,100),JSON.stringify(Array.isArray(req.body.qualityFlags)?req.body.qualityFlags.slice(0,20):[]),current.membershipId]);await tx.run("INSERT INTO laboratory_sample_events (id,clinic_id,sample_id,event_type,from_status,to_status,location,note,actor_membership_id) VALUES (?,?,?,'collection','planned','collected',?,?,?)",[crypto.randomUUID(),current.clinicId,id,optionalText(req.body.location,200),optionalText(req.body.note,1000),current.membershipId]);await history(tx,current,order.id,"sample",id,"collected",{barcode,parentSampleId:parent});});await audit(db,req,"laboratory_sample_collect","laboratory_sample",id,{orderId:order.id,barcode});res.status(201).json({id,barcode,status:"collected"});
  }));
  app.patch("/api/laboratory/samples/:id/status",...requirePermission("laboratory.collect"),route(async(req,res)=>{
    const current=actor(req),id=uuid(req.params.id,"Проба"),sample=await db.get(`SELECT s.*,o.status order_status FROM laboratory_samples s JOIN laboratory_orders o ON o.id=s.order_id AND o.clinic_id=s.clinic_id WHERE s.id=? AND s.clinic_id=?`,[id,current.clinicId]);if(!sample)throw problem(404,"sample_not_found","Проба не найдена");const next=String(req.body.status||"");if(!SAMPLE_STATUSES.has(next)||!SAMPLE_TRANSITIONS[sample.status]?.has(next))throw problem(409,"invalid_sample_transition","Этот переход пробы запрещён");const reason=next==="rejected"?requiredText(req.body.reason,"Причина отклонения",1000):optionalText(req.body.reason,1000);
    await withTransaction(db,async(tx)=>{await tx.run("UPDATE laboratory_samples SET status=?,rejection_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[next,reason,id,current.clinicId]);await tx.run("INSERT INTO laboratory_sample_events (id,clinic_id,sample_id,event_type,from_status,to_status,location,note,actor_membership_id) VALUES (?,?,?,?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,id,next,sample.status,next,optionalText(req.body.location,200),reason,current.membershipId]);if(next==="received")await tx.run("UPDATE laboratory_order_tests SET status='in_progress' WHERE clinic_id=? AND order_id=? AND status='ordered'",[current.clinicId,sample.order_id]);await history(tx,current,sample.order_id,"sample",id,next,{from:sample.status,reason});});await audit(db,req,`laboratory_sample_${next}`,"laboratory_sample",id,{orderId:sample.order_id,from:sample.status,reason});res.json({id,status:next});
  }));
  app.post("/api/laboratory/samples/:id/label",...requirePermission("laboratory.collect"),route(async(req,res)=>{const current=actor(req),id=uuid(req.params.id,"Проба"),sample=await db.get(`SELECT s.*,o.pet_id,p.alias pet_name,o.id order_id FROM laboratory_samples s JOIN laboratory_orders o ON o.id=s.order_id AND o.clinic_id=s.clinic_id JOIN pets p ON p.id=o.pet_id AND p.clinic_id=o.clinic_id WHERE s.id=? AND s.clinic_id=?`,[id,current.clinicId]);if(!sample)throw problem(404,"sample_not_found","Проба не найдена");const reason=optionalText(req.body.reason,500);const previous=await db.get("SELECT COUNT(*) count FROM laboratory_sample_events WHERE clinic_id=? AND sample_id=? AND event_type='label_printed'",[current.clinicId,id]);if(Number(previous.count)>0&&!reason)throw problem(400,"reprint_reason_required","Для повторной печати укажите причину");await db.run("INSERT INTO laboratory_sample_events (id,clinic_id,sample_id,event_type,from_status,to_status,note,actor_membership_id) VALUES (?,?,?,'label_printed',?,?,?,?)",[crypto.randomUUID(),current.clinicId,id,sample.status,sample.status,reason,current.membershipId]);await history(db,current,sample.order_id,"sample",id,"label_printed",{reprint:Number(previous.count)>0,reason});await audit(db,req,"laboratory_sample_label","laboratory_sample",id,{orderId:sample.order_id,reprint:Number(previous.count)>0,reason});res.json({barcode:sample.barcode,petName:sample.pet_name,specimenType:sample.specimen_type,container:sample.container,collectedAt:sample.collected_at});}));

  const createReport=async(req,res,correctedFrom=null)=>{const current=actor(req),orderTestId=uuid(req.params.id,"Исследование"),orderTest=await db.get(`SELECT ot.*,o.pet_id,o.id order_id,o.status order_status,p.type pet_type,p.sex pet_sex,p.birthday pet_birthday,a.subdomain FROM laboratory_order_tests ot JOIN laboratory_orders o ON o.id=ot.order_id AND o.clinic_id=ot.clinic_id JOIN clinic_appointments a ON a.id=o.appointment_id JOIN pets p ON p.id=o.pet_id AND p.clinic_id=o.clinic_id WHERE ot.id=? AND ot.clinic_id=? AND a.subdomain=?`,[orderTestId,current.clinicId,current.subdomain]);if(!orderTest)throw problem(404,"order_test_not_found","Исследование не найдено");if(orderTest.order_status!=="ordered")throw problem(409,"order_locked","Заявка закрыта");if(!await db.get("SELECT id FROM laboratory_samples WHERE clinic_id=? AND order_id=? AND status='received' LIMIT 1",[current.clinicId,orderTest.order_id]))throw problem(409,"sample_not_received","Результат вводится после получения пробы лабораторией");if(!correctedFrom&&await db.get("SELECT id FROM laboratory_reports WHERE clinic_id=? AND order_test_id=? AND status!='superseded' LIMIT 1",[current.clinicId,orderTestId]))throw problem(409,"report_exists","Для исследования уже существует активная версия результата");const analytes=await db.all("SELECT * FROM laboratory_test_analytes WHERE clinic_id=? AND test_id=? ORDER BY position",[current.clinicId,orderTest.test_id]),inputs=Array.isArray(req.body.results)?req.body.results:[];if(!inputs.length)throw problem(400,"invalid_results","Заполните результаты");const byId=new Map(inputs.map((item)=>[String(item.analyteId),item]));
    let attachment=null;if(req.body.attachment?.data){const mime=String(req.body.attachment.mimeType||"");if(!["application/pdf","image/png","image/jpeg"].includes(mime))throw problem(400,"invalid_attachment_type","Разрешены PDF, PNG и JPEG");const buffer=Buffer.from(String(req.body.attachment.data),"base64");if(!buffer.length||buffer.length>8*1024*1024)throw problem(400,"invalid_attachment_size","Файл должен быть не больше 8 МБ");attachment={name:requiredText(req.body.attachment.name,"Имя файла",240),mime,buffer};}
    const id=crypto.randomUUID();await withTransaction(db,async(tx)=>{const latest=await tx.get("SELECT COALESCE(MAX(version),0) version FROM laboratory_reports WHERE clinic_id=? AND order_test_id=?",[current.clinicId,orderTestId]);const version=Number(latest.version)+1;await tx.run(`INSERT INTO laboratory_reports (id,clinic_id,order_test_id,version,source,conclusion,correction_reason,corrected_from_id,attachment_name,attachment_mime,attachment_blob,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,[id,current.clinicId,orderTestId,version,attachment?"file":(req.body.source==="instrument"?"instrument":"manual"),optionalText(req.body.conclusion,10000),correctedFrom?requiredText(req.body.correctionReason,"Причина исправления",1000):"",correctedFrom?.id||null,attachment?.name||"",attachment?.mime||"",attachment?.buffer||null,current.membershipId]);for(const analyte of analytes){const input=byId.get(analyte.id);if(!input)continue;const range=await rangeForPatient(tx,current.clinicId,analyte.id,orderTest,new Date()),value=calculateFlag(analyte,range,input);await tx.run(`INSERT INTO laboratory_results (id,clinic_id,report_id,analyte_id,analyte_code_snapshot,analyte_name_snapshot,value_type_snapshot,numeric_value,text_value,unit_snapshot,method_snapshot,reference_range_id,reference_version,reference_low,reference_high,critical_low,critical_high,flag) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,[crypto.randomUUID(),current.clinicId,id,analyte.id,analyte.code,analyte.name,analyte.value_type,value.numericValue,value.textValue,analyte.unit,analyte.method,range?.id||null,range?.version||null,range?.reference_low??null,range?.reference_high??null,range?.critical_low??null,range?.critical_high??null,value.flag]);}if(!await tx.get("SELECT id FROM laboratory_results WHERE clinic_id=? AND report_id=? LIMIT 1",[current.clinicId,id]))throw problem(400,"invalid_results","Нет результатов из выбранного исследования");if(correctedFrom){await tx.run("UPDATE laboratory_reports SET status='superseded' WHERE id=? AND clinic_id=?",[correctedFrom.id,current.clinicId]);}await tx.run("UPDATE laboratory_order_tests SET status='ready' WHERE id=? AND clinic_id=?",[orderTestId,current.clinicId]);await history(tx,current,orderTest.order_id,"report",id,correctedFrom?"corrected":"result_entered",{version,correctedFromId:correctedFrom?.id||null});});await audit(db,req,correctedFrom?"laboratory_report_correct":"laboratory_result_enter","laboratory_report",id,{orderId:orderTest.order_id,orderTestId,correctedFromId:correctedFrom?.id||null});res.status(201).json({id,status:"preliminary"});};
  app.post("/api/laboratory/order-tests/:id/reports",...requirePermission("laboratory.result"),route((req,res)=>createReport(req,res)));
  app.post("/api/laboratory/reports/:reportId/corrections",...requirePermission("laboratory.result"),route(async(req,res)=>{const current=actor(req),reportId=uuid(req.params.reportId,"Результат"),old=await db.get(`SELECT r.*,ot.id order_test_id FROM laboratory_reports r JOIN laboratory_order_tests ot ON ot.id=r.order_test_id AND ot.clinic_id=r.clinic_id WHERE r.id=? AND r.clinic_id=? AND r.status='final'`,[reportId,current.clinicId]);if(!old)throw problem(409,"report_not_final","Исправить можно только подтверждённый результат");req.params.id=old.order_test_id;await createReport(req,res,old);}));
  app.post("/api/laboratory/reports/:id/verify",...requirePermission("laboratory.verify"),route(async(req,res)=>{const current=actor(req),id=uuid(req.params.id,"Результат"),report=await db.get(`SELECT r.*,ot.order_id FROM laboratory_reports r JOIN laboratory_order_tests ot ON ot.id=r.order_test_id AND ot.clinic_id=r.clinic_id WHERE r.id=? AND r.clinic_id=?`,[id,current.clinicId]);if(!report)throw problem(404,"report_not_found","Результат не найден");if(report.status!=="preliminary")throw problem(409,"report_locked","Результат уже подтверждён или заменён");await withTransaction(db,async(tx)=>{await tx.run("UPDATE laboratory_reports SET status='final',verified_by_membership_id=?,verified_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=?",[current.membershipId,id,current.clinicId]);await tx.run("UPDATE laboratory_order_tests SET status='confirmed' WHERE id=? AND clinic_id=?",[report.order_test_id,current.clinicId]);await history(tx,current,report.order_id,"report",id,"verified",{});});const critical=Boolean(await db.get("SELECT id FROM laboratory_results WHERE clinic_id=? AND report_id=? AND flag LIKE 'critical%' LIMIT 1",[current.clinicId,id]));await audit(db,req,"laboratory_report_verify","laboratory_report",id,{orderId:report.order_id,critical});res.json({id,status:"final",critical});}));
  app.post("/api/laboratory/reports/:id/acknowledge",...requirePermission("laboratory.acknowledge"),route(async(req,res)=>{const current=actor(req),id=uuid(req.params.id,"Результат"),report=await db.get(`SELECT r.*,ot.order_id FROM laboratory_reports r JOIN laboratory_order_tests ot ON ot.id=r.order_test_id AND ot.clinic_id=r.clinic_id WHERE r.id=? AND r.clinic_id=? AND r.status='final'`,[id,current.clinicId]);if(!report)throw problem(404,"report_not_found","Подтверждённый результат не найден");if(!await db.get("SELECT id FROM laboratory_results WHERE clinic_id=? AND report_id=? AND flag LIKE 'critical%' LIMIT 1",[current.clinicId,id]))throw problem(409,"report_not_critical","Ознакомление требуется только для критического результата");const existing=await db.get("SELECT id FROM laboratory_report_acknowledgments WHERE clinic_id=? AND report_id=?",[current.clinicId,id]);if(existing)return res.json({id:existing.id,status:"acknowledged",replayed:true});const action=requiredText(req.body.actionCode,"Клиническое действие",80),note=requiredText(req.body.note,"Комментарий или причина",2000);await withTransaction(db,async(tx)=>{await tx.run("INSERT INTO laboratory_report_acknowledgments (id,clinic_id,report_id,actor_membership_id,action_code,note) VALUES (?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,id,current.membershipId,action,note]);await history(tx,current,report.order_id,"report",id,"critical_acknowledged",{actionCode:action});});await audit(db,req,"laboratory_critical_acknowledge","laboratory_report",id,{orderId:report.order_id,actionCode:action});res.status(201).json({id,status:"acknowledged"});}));
  app.get("/api/laboratory/reports/:id/attachment",...requirePermission("laboratory.view"),route(async(req,res)=>{const current=actor(req),row=await db.get(`SELECT r.attachment_name,r.attachment_mime,r.attachment_blob FROM laboratory_reports r JOIN laboratory_order_tests ot ON ot.id=r.order_test_id AND ot.clinic_id=r.clinic_id JOIN laboratory_orders o ON o.id=ot.order_id AND o.clinic_id=ot.clinic_id JOIN clinic_appointments a ON a.id=o.appointment_id WHERE r.id=? AND r.clinic_id=? AND a.subdomain=?`,[uuid(req.params.id,"Результат"),current.clinicId,current.subdomain]);if(!row?.attachment_blob)throw problem(404,"attachment_not_found","Файл результата не найден");res.setHeader("Content-Type",row.attachment_mime);res.setHeader("Content-Disposition",`inline; filename*=UTF-8''${encodeURIComponent(row.attachment_name)}`);res.send(row.attachment_blob);}));
}
