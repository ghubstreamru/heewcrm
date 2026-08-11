import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root=path.resolve(import.meta.dirname,".."),temp=await mkdtemp(path.join(os.tmpdir(),"heew-safety-")),databasePath=path.join(temp,"database.sqlite");
await copyFile(process.env.CLINICAL_SAFETY_SMOKE_DATABASE||path.join(root,"database.sqlite"),databasePath);
const fixture=await open({filename:databasePath,driver:sqlite3.Database});
const context=await fixture.get(`SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE a.email='owner@ibolit.ru' LIMIT 1`);
const branch=context&&await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' LIMIT 1",[context.subdomain]);
const patient=context&&await fixture.get("SELECT c.id clientId,p.id petId FROM clients c JOIN pets p ON p.client_id=c.id AND p.clinic_id=c.clinic_id WHERE c.clinic_id=? AND c.status='active' AND p.status='active' LIMIT 1",[context.clinicId]);
const doctor=context&&await fixture.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' LIMIT 1",[context.clinicId]);
if(!context||!branch||!patient||!doctor)throw new Error("Clinical safety fixture is incomplete");
await fixture.run("INSERT INTO medical_records (clinic_id,client_id,pet_id,doctor_name,weight,status,created_at) VALUES (?,?,?,?,10,'completed',datetime('now','-1 day'))",[context.clinicId,patient.clientId,patient.petId,doctor.name]);
const appointmentAt=new Date(Date.now()+86400000).toISOString();
const appointment=await fixture.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason,status,channel,amount) SELECT ?,?,?,?,?,a.name,c.full_name,p.alias,?,30,'Проверка клинической безопасности','planned','other',0 FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN clients c ON c.id=? JOIN pets p ON p.id=? WHERE m.id=?`,[context.subdomain,branch.id,patient.clientId,patient.petId,doctor.id,appointmentAt,patient.clientId,patient.petId,doctor.id]);
const insertedAppointment=await fixture.get("SELECT id,subdomain FROM clinic_appointments WHERE id=?",[appointment.lastID]);
if(!insertedAppointment)throw new Error(`Clinical safety appointment insert failed: ${JSON.stringify(appointment)}`);
await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,staff_size) VALUES ('foreign-safety-smoke','Чужая клиника','','','')");
const foreignClinic=await fixture.get("SELECT id FROM clinics WHERE subdomain='foreign-safety-smoke'");
const foreignBranch=await fixture.run("INSERT INTO clinic_branches (subdomain,name,status) VALUES ('foreign-safety-smoke','Чужой филиал','active')");
const foreignAppointment=await fixture.run("INSERT INTO clinic_appointments (subdomain,clinic_id,doctor_name,client_name,pet_name,appointment_at,status,channel,amount) VALUES ('foreign-safety-smoke',?,'','','',?,'planned','other',0)",[foreignBranch.lastID,appointmentAt]);
await fixture.close();

const port=5530,origin=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,[path.join(root,"server.js")],{cwd:temp,env:{...process.env,HOST:"127.0.0.1",PORT:String(port),NODE_ENV:"test"},stdio:["ignore","pipe","pipe"],windowsHide:true});
let stderr="",stdout="";server.stderr.on("data",(chunk)=>{stderr+=chunk.toString();});server.stdout.on("data",(chunk)=>{stdout+=chunk.toString();});
const json=(method,body)=>({method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function request(url,options={},cookie=""){const headers=new Headers(options.headers||{});if(cookie)headers.set("Cookie",cookie);const response=await fetch(`${origin}${url}`,{...options,headers});return{response,body:await response.json().catch(()=>({}))};}
function ok(result,label){if(!result.response.ok)throw new Error(`${label}: ${result.response.status} ${JSON.stringify(result.body)}`);return result.body;}
async function login(identifier,password){const result=await request("/api/auth/login",json("POST",{identifier,password}));return{cookie:(result.response.headers.get("set-cookie")||"").split(";")[0],user:result.body.user};}
async function waitForServer(){for(let attempt=0;attempt<300;attempt+=1){try{if((await fetch(`${origin}/api/settings`)).ok)return;}catch{/* starting */}await new Promise((resolve)=>setTimeout(resolve,100));}throw new Error(`Server did not start: ${stderr || stdout}`);}

try{
  await waitForServer();
  const doctorUser=await login("anna@ibolit.ru","doctor123"),client=await login("maria@mail.ru","client123");
  if(!doctorUser.cookie||!client.cookie)throw new Error("Clinical safety role login failed");
  for(const permission of ["clinical_safety.view","clinical_safety.acknowledge"])if(!doctorUser.user.permissions.includes(permission))throw new Error(`Doctor is missing ${permission}`);

  const started=ok(await request(`/api/appointments/${appointment.lastID}/start`,json("POST",{}),doctorUser.cookie),"start appointment");
  ok(await request(`/api/appointments/${appointment.lastID}/workspace`,json("PUT",{complaint:"Снижение веса",description:"Осмотр",diagnosis:"Уточняется",recommendation:"Контроль",recordType:"consultation",weight:8,temperature:38.3}),doctorUser.cookie),"save weight");
  ok(await request(`/api/medical-records/${started.medicalRecordId}/conditions`,json("POST",{conditionType:"allergy",name:"D2SafetyPenicillin",details:"Реакция зарегистрирована"}),doctorUser.cookie),"add allergy");
  ok(await request(`/api/medical-records/${started.medicalRecordId}/conditions`,json("POST",{conditionType:"chronic",name:"Хроническое состояние D2.8",details:"Постоянное наблюдение"}),doctorUser.cookie),"add chronic condition");
  ok(await request(`/api/medical-records/${started.medicalRecordId}/items`,json("POST",{itemType:"medication",name:"D2SafetyPenicillin",details:"Тестовое назначение"}),doctorUser.cookie),"add incomplete medication");
  const episode=ok(await request(`/api/clinical-episodes/appointments/${appointment.lastID}`,{},doctorUser.cookie),"episode");
  if(!episode.capabilities.canViewClinicalSafety)throw new Error("Clinical safety capability is missing");
  const initial=ok(await request(`/api/clinical-episodes/${episode.episode.id}/safety`,{},doctorUser.cookie),"safety snapshot");
  for(const code of ["allergy_medication_name_match","medication_schedule_incomplete","weight_change_ge_10_percent"])if(!initial.warnings.some((item)=>item.code===code))throw new Error(`Safety rule ${code} did not fire: ${JSON.stringify(initial.warnings)}`);
  if(!initial.summary.allergies.some((item)=>item.name==="D2SafetyPenicillin")||!initial.summary.chronicConditions.some((item)=>item.name==="Хроническое состояние D2.8")||!initial.summary.activeMedications.some((item)=>item.name==="D2SafetyPenicillin"))throw new Error("Persistent safety header summary is incomplete");
  const conflict=initial.warnings.find((item)=>item.code==="allergy_medication_name_match");
  if(conflict.severity!=="critical"||conflict.ruleVersion!==1||conflict.sources.length!==2||!conflict.explanation.includes("D2SafetyPenicillin"))throw new Error("Warning provenance is not explainable");
  const missingReason=await request(`/api/clinical-episodes/${episode.episode.id}/safety-decisions`,json("POST",{warningFingerprint:conflict.fingerprint,decision:"overridden"}),doctorUser.cookie);if(missingReason.response.status!==400)throw new Error("Override without clinical reason was accepted");
  const stale=await request(`/api/clinical-episodes/${episode.episode.id}/safety-decisions`,json("POST",{warningFingerprint:"a".repeat(64),decision:"acknowledged"}),doctorUser.cookie);if(stale.response.status!==409)throw new Error("Stale warning fingerprint was accepted");
  ok(await request(`/api/clinical-episodes/${episode.episode.id}/safety-decisions`,json("POST",{warningFingerprint:conflict.fingerprint,decision:"overridden",reason:"Действующее вещество сверено врачом; назначение скорректировано вне тестового сценария"}),doctorUser.cookie),"override warning");
  const decided=ok(await request(`/api/clinical-episodes/${episode.episode.id}/safety`,{},doctorUser.cookie),"decided snapshot");
  const decidedConflict=decided.warnings.find((item)=>item.fingerprint===conflict.fingerprint);if(decidedConflict?.decision?.decision!=="overridden"||decided.counts.unresolved!==initial.counts.unresolved-1)throw new Error("Safety decision state was not retained");
  const duplicate=await request(`/api/clinical-episodes/${episode.episode.id}/safety-decisions`,json("POST",{warningFingerprint:conflict.fingerprint,decision:"acknowledged"}),doctorUser.cookie);if(duplicate.response.status!==409)throw new Error("Duplicate decision was accepted");

  const foreignDb=await open({filename:databasePath,driver:sqlite3.Database});
  const foreignEpisode=await foreignDb.get("SELECT id FROM clinical_episodes WHERE clinic_id=? AND appointment_id=?",[foreignClinic.id,foreignAppointment.lastID]);
  const decisionRow=await foreignDb.get("SELECT id FROM clinical_safety_decisions WHERE clinic_id=? AND episode_id=?",[context.clinicId,episode.episode.id]);
  let immutableUpdate=false,immutableDelete=false,tenantGuard=false;
  try{await foreignDb.run("UPDATE clinical_safety_decisions SET reason='rewrite' WHERE id=?",[decisionRow.id]);}catch{immutableUpdate=true;}
  try{await foreignDb.run("DELETE FROM clinical_safety_decisions WHERE id=?",[decisionRow.id]);}catch{immutableDelete=true;}
  try{await foreignDb.run("INSERT INTO clinical_safety_decisions (id,clinic_id,episode_id,warning_fingerprint,warning_code,warning_snapshot_json,decision,actor_membership_id) VALUES ('00000000-0000-4000-8000-000000000001',?,?,?,'cross_tenant','{}','acknowledged',?)",[context.clinicId,foreignEpisode.id,"b".repeat(64),doctor.id]);}catch{tenantGuard=true;}
  const audit=await foreignDb.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type='clinical_safety_decision' AND entity_id=?",[context.clinicId,episode.episode.id]);
  const roles=await foreignDb.all("SELECT cr.code,COUNT(*) count FROM clinic_roles cr JOIN role_permissions rp ON rp.role_id=cr.id WHERE cr.clinic_id=? AND cr.is_system=1 AND rp.permission LIKE 'clinical_safety.%' GROUP BY cr.code",[context.clinicId]);
  await foreignDb.close();
  if(!immutableUpdate||!immutableDelete||!tenantGuard)throw new Error("Clinical safety decision history or tenant guard failed");
  if(Number(audit.count)!==1)throw new Error("Clinical safety override was not audited exactly once");
  const roleCounts=Object.fromEntries(roles.map((item)=>[item.code,Number(item.count)]));
  if(roleCounts.owner!==2||roleCounts.manager!==2||roleCounts.doctor!==2||roleCounts.assistant!==1)throw new Error(`Clinical safety permission migration is incomplete: ${JSON.stringify(roleCounts)}`);
  const crossTenant=await request(`/api/clinical-episodes/${foreignEpisode.id}/safety`,{},doctorUser.cookie);if(crossTenant.response.status!==404)throw new Error("Cross-tenant safety context was disclosed");
  const forbidden=await request(`/api/clinical-episodes/${episode.episode.id}/safety`,{},client.cookie);if(forbidden.response.status!==403)throw new Error("Role without permission read clinical safety data");

  const options=ok(await request("/api/appointments/options",{},doctorUser.cookie),"appointment options");
  ok(await request(`/api/appointments/${appointment.lastID}/status`,json("POST",{status:"completed",resultCode:options.visitResults[0]?.value,note:"Safety smoke завершён"}),doctorUser.cookie),"complete appointment");
  const locked=ok(await request(`/api/clinical-episodes/${episode.episode.id}/safety`,{},doctorUser.cookie),"locked safety read");if(!locked.capabilities.locked)throw new Error("Completed safety snapshot is not read-only");
  const late=await request(`/api/clinical-episodes/${episode.episode.id}/safety-decisions`,json("POST",{warningFingerprint:locked.warnings.find((item)=>!item.decision).fingerprint,decision:"acknowledged"}),doctorUser.cookie);if(late.response.status!==409)throw new Error("Safety decision was recorded after episode completion");
  console.log("Clinical safety D2.8 smoke passed: 25 checks.");
}finally{
  server.kill("SIGTERM");await Promise.race([new Promise((resolve)=>server.once("exit",resolve)),new Promise((resolve)=>setTimeout(resolve,2000))]);await rm(temp,{recursive:true,force:true});
}
