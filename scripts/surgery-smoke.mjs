import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root = path.resolve(import.meta.dirname, "..");
const temp = await mkdtemp(path.join(os.tmpdir(), "heew-surgery-"));
const databasePath = path.join(temp, "database.sqlite");
await copyFile(process.env.SURGERY_SMOKE_DATABASE || path.join(root, "database.sqlite"), databasePath);
const fixture = await open({ filename: databasePath, driver: sqlite3.Database });
const context = await fixture.get(`SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE a.email='owner@ibolit.ru' LIMIT 1`);
const branch = context && await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' LIMIT 1", [context.subdomain]);
const patient = context && await fixture.get("SELECT c.id clientId,p.id petId FROM clients c JOIN pets p ON p.client_id=c.id AND p.clinic_id=c.clinic_id WHERE c.clinic_id=? AND c.status='active' AND p.status='active' LIMIT 1", [context.clinicId]);
const doctor = context && await fixture.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' LIMIT 1", [context.clinicId]);
if (!context || !branch || !patient || !doctor) throw new Error("Surgery fixture is incomplete");
const appointmentAt = new Date(Date.now() + 86400000).toISOString();
const appointment = await fixture.run(`INSERT INTO clinic_appointments
  (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason,status,channel,amount)
  SELECT ?,?,?,?,?,a.name,c.full_name,p.alias,?,60,'Хирургия D2.5','planned','other',0
  FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN clients c ON c.id=? JOIN pets p ON p.id=? WHERE m.id=?`,
  [context.subdomain,branch.id,patient.clientId,patient.petId,doctor.id,appointmentAt,patient.clientId,patient.petId,doctor.id]);
await fixture.close();

const port = 5531, origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath,[path.join(root,"server.js")],{cwd:temp,env:{...process.env,HOST:"127.0.0.1",PORT:String(port),NODE_ENV:"test"},stdio:["ignore","pipe","pipe"],windowsHide:true});
let stderr=""; server.stderr.on("data",chunk=>{stderr+=chunk.toString();});
const json=(body,method="POST")=>({method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function request(url,options={},cookie=""){const headers=new Headers(options.headers||{});if(cookie)headers.set("Cookie",cookie);const response=await fetch(`${origin}${url}`,{...options,headers});return{response,body:await response.json().catch(()=>({}))};}
async function login(identifier,password){const result=await request("/api/auth/login",json({identifier,password}));if(!result.response.ok)throw new Error(`Login failed: ${JSON.stringify(result.body)}`);return{cookie:(result.response.headers.get("set-cookie")||"").split(";")[0],user:result.body.user};}
async function wait(){for(let i=0;i<240;i+=1){try{if((await fetch(`${origin}/api/settings`)).ok)return;}catch{/* starting */}await new Promise(resolve=>setTimeout(resolve,100));}throw new Error(`Server did not start: ${stderr}`);}
let checks=0;function check(condition,message){checks+=1;if(!condition)throw new Error(message);}function ok(result,label){check(result.response.ok,`${label}: ${result.response.status} ${JSON.stringify(result.body)}`);return result.body;}

try{
  await wait();
  const owner=await login("owner@ibolit.ru","owner123"),doctorUser=await login("anna@ibolit.ru","doctor123"),client=await login("maria@mail.ru","client123");
  for(const permission of ["surgery.view","surgery.manage","surgery.materials","surgery.complete"])check(doctorUser.user.permissions.includes(permission),`Doctor missing ${permission}`);
  check(!doctorUser.user.permissions.includes("inventory.manage"),"Doctor unexpectedly manages inventory");
  const started=ok(await request(`/api/appointments/${appointment.lastID}/start`,json({}),owner.cookie),"start appointment");
  check(Boolean(started.medicalRecordId),"Medical record was not created");
  const episode=ok(await request(`/api/clinical-episodes/appointments/${appointment.lastID}`,{},owner.cookie),"episode");
  check(episode.capabilities.canViewSurgery&&episode.capabilities.canManageSurgery&&episode.capabilities.canManageSurgeryMaterials,"Owner surgery capabilities are incomplete");
  const forbidden=await request(`/api/clinical-episodes/${episode.episode.id}/surgery-protocol`,{},client.cookie);
  check(forbidden.response.status===403,"Client accessed surgery protocol");
  const created=ok(await request(`/api/clinical-episodes/${episode.episode.id}/surgery-protocol`,json({procedureName:"Остеосинтез",preopAssessment:"Стабилен, анализы оценены",riskClass:"asa_2"}),owner.cookie),"create protocol");
  const replay=ok(await request(`/api/clinical-episodes/${episode.episode.id}/surgery-protocol`,json({procedureName:"Дубль",riskClass:"asa_1"}),owner.cookie),"create replay");
  check(replay.replayed&&replay.id===created.id,"Protocol create is not idempotent by episode");
  const initial=ok(await request(`/api/clinical-episodes/${episode.episode.id}/surgery-protocol`,{},doctorUser.cookie),"doctor read");
  check(initial.protocol.checklist.length===7&&initial.protocol.status==="draft","Default checklist is invalid");
  const earlyStart=await request(`/api/surgery-protocols/${created.id}/start`,json({}),owner.cookie);
  check(earlyStart.response.status===409,"Protocol started without consent/checklist/team");
  const required=initial.protocol.checklist.filter(item=>item.required);
  const noReason=await request(`/api/surgery-protocols/${created.id}/checklist/${required[0].id}/resolve`,json({status:"deviated"}),owner.cookie);
  check(noReason.response.status===400,"Checklist deviation without reason was accepted");
  for(const [index,item] of required.entries())ok(await request(`/api/surgery-protocols/${created.id}/checklist/${item.id}/resolve`,json(index===0?{status:"deviated",reason:"Экстренное вмешательство, голодная диета неполная"}:{status:"completed"}),owner.cookie),"resolve checklist");
  ok(await request(`/api/surgery-protocols/${created.id}/consent`,json({reference:"CONSENT-D2.5-001",purpose:"Операция и общая анестезия"}),owner.cookie),"confirm consent");
  ok(await request(`/api/surgery-protocols/${created.id}/team`,json({role:"surgeon",membershipId:doctor.id}),owner.cookie),"add surgeon");
  ok(await request(`/api/surgery-protocols/${created.id}/team`,json({role:"anesthetist",membershipId:doctor.id}),owner.cookie),"add anesthetist");
  const active=ok(await request(`/api/surgery-protocols/${created.id}/start`,json({}),doctorUser.cookie),"start surgery");
  check(active.status==="in_progress","Surgery did not start");
  const invalidDose=await request(`/api/surgery-protocols/${created.id}/medications`,json({drugName:"Пропофол",dose:-1,doseUnit:"мг",route:"в/в"}),doctorUser.cookie);
  check(invalidDose.response.status===400,"Negative dose was accepted");
  ok(await request(`/api/surgery-protocols/${created.id}/medications`,json({drugName:"Пропофол",dose:20,doseUnit:"мг",route:"в/в",note:"Индукция"}),doctorUser.cookie),"add medication");
  const emptyMonitoring=await request(`/api/surgery-protocols/${created.id}/monitoring`,json({}),doctorUser.cookie);
  check(emptyMonitoring.response.status===400,"Empty monitoring observation was accepted");
  ok(await request(`/api/surgery-protocols/${created.id}/monitoring`,json({heartRate:96,respiratoryRate:18,temperature:37.8,spo2:98,systolicPressure:110,diastolicPressure:70,etco2:38,note:"Стабильно"}),doctorUser.cookie),"add monitoring");
  ok(await request(`/api/surgery-protocols/${created.id}/events`,json({eventType:"complication",severity:"warning",description:"Кратковременная гипотензия, скорректирована"}),doctorUser.cookie),"add event");

  ok(await request("/api/inventory/options",{},owner.cookie),"inventory options");
  const category=ok(await request("/api/inventory/categories",json({code:"surgery_implants",name:"Импланты хирургии",depletionStrategy:"fefo"}),owner.cookie),"category");
  const unit=ok(await request("/api/inventory/units",json({code:"surgery_piece",name:"Штука хирургии",symbol:"шт",precision:0}),owner.cookie),"unit");
  const warehouse=ok(await request("/api/inventory/warehouses",json({code:"surgery_room",name:"Операционная",branchId:branch.id,responsibleMembershipIds:[doctor.id]}),owner.cookie),"warehouse");
  const item=ok(await request("/api/inventory/items",json({code:"implant_plate",name:"Титановая пластина",categoryId:category.id,storageUnitId:unit.id,saleUnitId:unit.id,saleToStorageFactor:1,taxRate:0,trackBatches:true,trackSerials:true,minStock:0}),owner.cookie),"implant item");
  ok(await request("/api/inventory/opening-balances",json({itemId:item.id,warehouseId:warehouse.id,quantity:1,unitCost:5000,batchNumber:"LOT-D25",serialNumber:"SER-D25",expiresAt:"2099-12-31"}),owner.cookie),"implant opening");
  const deniedMaterial=await request(`/api/surgery-protocols/${created.id}/materials`,json({itemId:item.id,warehouseId:warehouse.id,quantity:1,implantIdentifier:"UDI-D25"}),doctorUser.cookie);
  check(deniedMaterial.response.status===403,"Doctor without inventory.manage consumed material");
  const material=ok(await request(`/api/surgery-protocols/${created.id}/materials`,json({itemId:item.id,warehouseId:warehouse.id,quantity:1,implantIdentifier:"UDI-D25"}),owner.cookie),"consume implant");
  check(material.usages[0]?.serialNumber==="SER-D25","Implant serial traceability was lost");
  const shortage=await request(`/api/surgery-protocols/${created.id}/materials`,json({itemId:item.id,warehouseId:warehouse.id,quantity:1,implantIdentifier:"UDI-D25-2"}),owner.cookie);
  check(shortage.response.status===409,"Insufficient implant stock was accepted");

  const recovery=ok(await request(`/api/surgery-protocols/${created.id}/recovery/start`,json({}),doctorUser.cookie),"start recovery");
  check(recovery.status==="recovery","Recovery did not start");
  const earlyComplete=await request(`/api/surgery-protocols/${created.id}/complete`,json({complicationsSummary:"Нет",dischargePlan:"Домой"}),doctorUser.cookie);
  check(earlyComplete.response.status===409,"Protocol completed without recovery observation");
  ok(await request(`/api/surgery-protocols/${created.id}/recovery`,json({consciousness:"Сознание ясное, глотательный рефлекс восстановлен",painScore:2,temperature:38.1,note:"Самостоятельное дыхание"}),doctorUser.cookie),"recovery observation");
  const completed=ok(await request(`/api/surgery-protocols/${created.id}/complete`,json({complicationsSummary:"Кратковременная гипотензия устранена, иных осложнений нет",dischargePlan:"Контроль боли, ограничение активности 14 дней, осмотр через 3 дня"}),doctorUser.cookie),"complete protocol");
  check(completed.status==="completed","Protocol did not complete");
  const lockedMedication=await request(`/api/surgery-protocols/${created.id}/medications`,json({drugName:"Поздний",dose:1,doseUnit:"мг",route:"в/в"}),doctorUser.cookie);
  check(lockedMedication.response.status===409,"Completed protocol accepted medication");
  const finalPayload=ok(await request(`/api/clinical-episodes/${episode.episode.id}/surgery-protocol`,{},owner.cookie),"final payload").protocol;
  check(finalPayload.status==="completed"&&finalPayload.medications.length===1&&finalPayload.monitoring.length===1&&finalPayload.events.length===1&&finalPayload.materials.length===1&&finalPayload.recovery.length===1,"Completed protocol payload is incomplete");
  check(finalPayload.history.length===4&&finalPayload.dischargePlan.includes("14 дней"),"Protocol lifecycle or discharge snapshot is invalid");

  const verification=await open({filename:databasePath,driver:sqlite3.Database});
  const movement=await verification.get("SELECT quantity_delta delta,source_type sourceType FROM inventory_stock_movements WHERE id=?",[material.usages[0].movementId]);
  const auditCount=await verification.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type='surgical_protocol' AND entity_id=?",[context.clinicId,created.id]);
  let immutable=false;try{await verification.run("UPDATE surgical_medications SET dose=999 WHERE protocol_id=?",[created.id]);}catch{immutable=true;}
  await verification.close();
  check(Number(movement.delta)===-1&&movement.sourceType==="surgery_protocol","Inventory ledger movement is invalid");
  check(Number(auditCount.count)>=15,"Surgery audit trail is incomplete");
  check(immutable,"Medication snapshot was mutable");
  console.log(`Surgery protocol D2.5 smoke passed: ${checks} checks.`);
}finally{
  server.kill("SIGTERM");
  await Promise.race([new Promise(resolve=>server.once("exit",resolve)),new Promise(resolve=>setTimeout(resolve,2000))]);
  await rm(temp,{recursive:true,force:true});
}
