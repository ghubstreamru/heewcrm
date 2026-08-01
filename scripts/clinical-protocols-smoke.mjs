import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root=path.resolve(import.meta.dirname,".."),temp=await mkdtemp(path.join(os.tmpdir(),"heew-protocols-")),databasePath=path.join(temp,"database.sqlite");
await copyFile(process.env.CLINICAL_PROTOCOLS_SMOKE_DATABASE||path.join(root,"database.sqlite"),databasePath);
const fixture=await open({filename:databasePath,driver:sqlite3.Database});
const context=await fixture.get(`SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE a.email='owner@ibolit.ru' LIMIT 1`);
const branch=context&&await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' LIMIT 1",[context.subdomain]);
const patient=context&&await fixture.get("SELECT c.id clientId,p.id petId,COALESCE(NULLIF(p.type,''),'other') petType FROM clients c JOIN pets p ON p.client_id=c.id AND p.clinic_id=c.clinic_id WHERE c.clinic_id=? AND c.status='active' AND p.status='active' LIMIT 1",[context.clinicId]);
const doctor=context&&await fixture.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' LIMIT 1",[context.clinicId]);
if(!context||!branch||!patient||!doctor)throw new Error("Clinical protocol fixture is incomplete");
const appointmentAt=new Date(Date.now()+86400000).toISOString();
const appointment=await fixture.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason,status,channel,amount) SELECT ?,?,?,?,?,a.name,c.full_name,p.alias,?,30,'Повторная рвота','planned','other',0 FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN clients c ON c.id=? JOIN pets p ON p.id=? WHERE m.id=?`,[context.subdomain,branch.id,patient.clientId,patient.petId,doctor.id,appointmentAt,patient.clientId,patient.petId,doctor.id]);
await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,staff_size) VALUES ('foreign-protocol-smoke','Чужая клиника','','','')");
const foreignClinic=await fixture.get("SELECT id FROM clinics WHERE subdomain='foreign-protocol-smoke'");
await fixture.close();

const port=5528,origin=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,[path.join(root,"server.js")],{cwd:temp,env:{...process.env,HOST:"127.0.0.1",PORT:String(port),NODE_ENV:"test"},stdio:["ignore","pipe","pipe"],windowsHide:true});
let stderr="";server.stderr.on("data",(chunk)=>{stderr+=chunk.toString();});
const json=(method,body)=>({method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function request(url,options={},cookie=""){const headers=new Headers(options.headers||{});if(cookie)headers.set("Cookie",cookie);const response=await fetch(`${origin}${url}`,{...options,headers});return{response,body:await response.json().catch(()=>({}))};}
function ok(result,label){if(!result.response.ok)throw new Error(`${label}: ${result.response.status} ${JSON.stringify(result.body)}`);return result.body;}
async function login(identifier,password){const result=await request("/api/auth/login",json("POST",{identifier,password}));return{cookie:(result.response.headers.get("set-cookie")||"").split(";")[0],user:result.body.user};}
async function waitForServer(){for(let attempt=0;attempt<120;attempt+=1){try{if((await fetch(`${origin}/api/settings`)).ok)return;}catch{/* starting */}await new Promise((resolve)=>setTimeout(resolve,100));}throw new Error(`Server did not start: ${stderr}`);}

try{
  await waitForServer();
  const owner=await login("owner@ibolit.ru","owner123"),doctorUser=await login("anna@ibolit.ru","doctor123"),client=await login("maria@mail.ru","client123");
  if(!owner.cookie||!doctorUser.cookie||!client.cookie)throw new Error("Clinical protocol role login failed");
  for(const permission of ["clinical_protocols.view","clinical_protocols.use"])if(!doctorUser.user.permissions.includes(permission))throw new Error(`Existing doctor role is missing ${permission}`);
  if(doctorUser.user.permissions.includes("clinical_protocols.manage")||doctorUser.user.permissions.includes("clinical_protocols.analytics"))throw new Error("Doctor unexpectedly manages protocol catalog or analytics");

  const versionOne={code:"acute_vomiting",label:"Острая рвота",problem:"Безопасная первичная оценка рвоты",speciesScope:[patient.petType],contextTerms:["рвота"],steps:[{code:"hydration",label:"Оценить гидратацию",priority:"required"},{code:"imaging",label:"Рассмотреть визуальную диагностику",priority:"recommended"}]};
  const created=ok(await request("/api/clinical-protocols",json("POST",versionOne),owner.cookie),"create protocol");
  if(created.version!==1)throw new Error("First published protocol version is invalid");
  const duplicate=await request("/api/clinical-protocols",json("POST",versionOne),owner.cookie);if(duplicate.response.status!==409)throw new Error("Duplicate protocol code was accepted");
  const deniedManage=await request("/api/clinical-protocols",json("POST",{...versionOne,code:"doctor_protocol"}),doctorUser.cookie);if(deniedManage.response.status!==403)throw new Error("Doctor managed shared protocol definitions");

  const started=ok(await request(`/api/appointments/${appointment.lastID}/start`,json("POST",{}),doctorUser.cookie),"start appointment");
  ok(await request(`/api/appointments/${appointment.lastID}/workspace`,json("PUT",{complaint:"Повторная рвота",description:"Осмотр",diagnosis:"Причина уточняется",recommendation:"Наблюдение",recordType:"consultation"}),doctorUser.cookie),"save protocol context");
  const episode=ok(await request(`/api/clinical-episodes/appointments/${appointment.lastID}`,{},doctorUser.cookie),"episode");
  if(!episode.capabilities.canViewClinicalProtocols)throw new Error("Episode capability is missing");
  const suggested=ok(await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,{},doctorUser.cookie),"protocol suggestions");
  const suggestion=suggested.suggestions.find((item)=>item.id===created.id);if(!suggestion?.match.suggested||!suggestion.match.matchedTerms.includes("рвота"))throw new Error("Species/context protocol matching failed");
  const run=ok(await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,json("POST",{protocolId:created.id,applicability:"applicable"}),doctorUser.cookie),"start applicable protocol");
  const duplicateRun=await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,json("POST",{protocolId:created.id,applicability:"applicable"}),doctorUser.cookie);if(duplicateRun.response.status!==409)throw new Error("Duplicate episode protocol run was accepted");

  const versionTwo=ok(await request(`/api/clinical-protocols/${created.id}/versions`,json("POST",{...versionOne,label:"Острая рвота — обновлено",steps:[{code:"triage",label:"Провести триаж",priority:"required"}]}),owner.cookie),"publish protocol v2");
  if(versionTwo.version!==2)throw new Error("Protocol version did not increment");
  const snapshotted=ok(await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,{},doctorUser.cookie),"version snapshot").items.find((item)=>item.id===run.id);
  if(snapshotted?.version!==1||snapshotted.steps[0]?.code!=="hydration"||snapshotted.label!=="Острая рвота")throw new Error(`Run version/step snapshot failed: ${JSON.stringify(snapshotted)}`);
  const missingReason=await request(`/api/clinical-protocol-runs/${run.id}/steps/imaging`,json("PATCH",{status:"deviated"}),doctorUser.cookie);if(missingReason.response.status!==400)throw new Error("Protocol deviation without reason was accepted");
  ok(await request(`/api/clinical-protocol-runs/${run.id}/steps/hydration`,json("PATCH",{status:"completed"}),doctorUser.cookie),"complete required step");
  const deviated=ok(await request(`/api/clinical-protocol-runs/${run.id}/steps/imaging`,json("PATCH",{status:"deviated",reason:"Визуализация сейчас не изменит тактику"}),doctorUser.cookie),"deviate recommended step");if(!deviated.runCompleted)throw new Error("Terminal checklist did not close");

  const secondary=ok(await request("/api/clinical-protocols",json("POST",{...versionOne,code:"foreign_body",label:"Подозрение на инородное тело"}),owner.cookie),"create applicability protocol");
  const missingApplicabilityReason=await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,json("POST",{protocolId:secondary.id,applicability:"not_applicable"}),doctorUser.cookie);if(missingApplicabilityReason.response.status!==400)throw new Error("Not-applicable decision without reason was accepted");
  ok(await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,json("POST",{protocolId:secondary.id,applicability:"not_applicable",reason:"Нет признаков инородного тела"}),doctorUser.cookie),"record not applicable");
  const analytics=ok(await request("/api/clinical-protocol-analytics?days=30",{},owner.cookie),"protocol analytics");
  const primaryAnalytics=analytics.items.find((item)=>item.protocolId===created.id),secondaryAnalytics=analytics.items.find((item)=>item.protocolId===secondary.id);
  if(primaryAnalytics?.applicableRuns!==1||primaryAnalytics.required.rate!==100||primaryAnalytics.recommended.rate!==0||secondaryAnalytics?.applicableRuns!==0||secondaryAnalytics.notApplicableRuns!==1)throw new Error(`Applicability-aware analytics failed: ${JSON.stringify(analytics.items)}`);
  const deniedAnalytics=await request("/api/clinical-protocol-analytics",{},doctorUser.cookie);if(deniedAnalytics.response.status!==403)throw new Error("Doctor accessed protocol analytics");

  const direct=await open({filename:databasePath,driver:sqlite3.Database});
  const foreignProtocolId=crypto.randomUUID(),foreignVersionId=crypto.randomUUID();
  await direct.run("INSERT INTO clinical_protocol_definitions (id,clinic_id,code,label,problem,current_version_id) VALUES (?,?,?,'Чужой протокол','Не раскрывать',?)",[foreignProtocolId,foreignClinic.id,"foreign_protocol",foreignVersionId]);
  await direct.run("INSERT INTO clinical_protocol_versions (id,clinic_id,protocol_id,version_number,label_snapshot,problem_snapshot,species_scope_json,context_terms_json,steps_json) VALUES (?,?,?,1,'Чужой протокол','Не раскрывать','[\"all\"]','[]','[{\"code\":\"step_one\",\"label\":\"Чужой шаг\",\"priority\":\"required\",\"position\":1}]')",[foreignVersionId,foreignClinic.id,foreignProtocolId]);
  let immutableUpdate=false,immutableDelete=false,historyUpdate=false;
  try{await direct.run("UPDATE clinical_protocol_versions SET version_number=9 WHERE id=?",[created.versionId]);}catch{immutableUpdate=true;}
  try{await direct.run("DELETE FROM clinical_protocol_versions WHERE id=?",[created.versionId]);}catch{immutableDelete=true;}
  try{await direct.run("UPDATE clinical_protocol_history SET reason='rewrite' WHERE run_id=?",[run.id]);}catch{historyUpdate=true;}
  const audit=await direct.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type IN ('clinical_protocol','clinical_protocol_run')",[context.clinicId]);
  const roleRows=await direct.all("SELECT cr.code,COUNT(*) count FROM clinic_roles cr JOIN role_permissions rp ON rp.role_id=cr.id WHERE cr.clinic_id=? AND cr.is_system=1 AND rp.permission LIKE 'clinical_protocols.%' GROUP BY cr.code",[context.clinicId]);
  await direct.close();
  if(!immutableUpdate||!immutableDelete||!historyUpdate)throw new Error("Published protocol version or history is mutable");
  if(Number(audit.count)<7)throw new Error("Protocol writes were not audited");
  const roleCounts=Object.fromEntries(roleRows.map((item)=>[item.code,Number(item.count)]));if(roleCounts.owner!==4||roleCounts.manager!==4||roleCounts.doctor!==2||roleCounts.assistant!==2)throw new Error(`Protocol permission migration is incomplete: ${JSON.stringify(roleCounts)}`);
  const crossTenant=await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,json("POST",{protocolId:foreignProtocolId,applicability:"applicable"}),doctorUser.cookie);if(crossTenant.response.status!==404)throw new Error("Cross-tenant protocol was disclosed");
  const clientRead=await request("/api/clinical-protocols",{},client.cookie);if(clientRead.response.status!==403)throw new Error("Role without permission read protocols");

  ok(await request(`/api/clinical-protocols/${created.id}/deactivate`,json("POST",{}),owner.cookie),"deactivate protocol");
  const activeCatalog=ok(await request("/api/clinical-protocols",{},doctorUser.cookie),"active protocol catalog");if(activeCatalog.items.some((item)=>item.id===created.id))throw new Error("Deactivated protocol remains selectable");
  const options=ok(await request("/api/appointments/options",{},doctorUser.cookie),"appointment options");
  ok(await request(`/api/appointments/${appointment.lastID}/status`,json("POST",{status:"completed",resultCode:options.visitResults[0]?.value,note:"Протокол завершён"}),doctorUser.cookie),"complete appointment");
  const readOnly=ok(await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,{},doctorUser.cookie),"completed protocol read");if(!readOnly.locked||readOnly.items.length!==2||readOnly.capabilities.canUse)throw new Error("Completed protocol read-only state failed");
  const lateRun=await request(`/api/clinical-episodes/${episode.episode.id}/protocol-runs`,json("POST",{protocolId:secondary.id,applicability:"applicable"}),doctorUser.cookie);if(lateRun.response.status!==409)throw new Error("Protocol was started after episode completion");
  if(started.medicalRecordId<1)throw new Error("Medical record fixture failed");
  console.log("Executable clinical protocols D2.7 smoke passed: 31 checks.");
}finally{
  server.kill("SIGTERM");await Promise.race([new Promise((resolve)=>server.once("exit",resolve)),new Promise((resolve)=>setTimeout(resolve,2000))]);await rm(temp,{recursive:true,force:true});
}
