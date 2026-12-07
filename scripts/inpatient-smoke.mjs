import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root=path.resolve(import.meta.dirname,".."),temp=await mkdtemp(path.join(os.tmpdir(),"heew-inpatient-")),databasePath=path.join(temp,"database.sqlite");
await copyFile(process.env.INPATIENT_SMOKE_DATABASE||path.join(root,"database.sqlite"),databasePath);
const fixture=await open({filename:databasePath,driver:sqlite3.Database});
const context=await fixture.get("SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE lower(a.email)='owner@ibolit.ru' LIMIT 1");
if(!context)throw new Error("Inpatient fixture is incomplete: owner@ibolit.ru not found in database.sqlite");
const branch=await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' ORDER BY id LIMIT 1",[context.subdomain]);
const patient=await fixture.get(`SELECT p.id petId,p.client_id clientId FROM pets p JOIN clients c ON c.id=p.client_id AND c.clinic_id=p.clinic_id WHERE p.clinic_id=? AND p.status='active' AND NOT EXISTS(SELECT 1 FROM inpatient_admissions a WHERE a.clinic_id=p.clinic_id AND a.pet_id=p.id AND a.status IN ('admitted','discharge_ready')) LIMIT 1`,[context.clinicId]);
const doctor=await fixture.get("SELECT m.id FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' AND m.is_banned=0 LIMIT 1",[context.clinicId]);
if(!context||!branch||!patient||!doctor)throw new Error("Inpatient fixture is incomplete");
await fixture.close();

const port=5541,origin=`http://127.0.0.1:${port}`,server=spawn(process.execPath,[path.join(root,"server.js")],{cwd:temp,env:{...process.env,HOST:"127.0.0.1",PORT:String(port),NODE_ENV:"test"},stdio:["ignore","pipe","pipe"],windowsHide:true});
let stderr="";server.stderr.on("data",chunk=>{stderr+=chunk.toString()});
const json=(body,method="POST")=>({method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function request(url,options={},cookie=""){const headers=new Headers(options.headers||{});if(cookie)headers.set("Cookie",cookie);const response=await fetch(`${origin}${url}`,{...options,headers});return{response,body:await response.json().catch(()=>({}))};}
async function login(identifier,password){const result=await request("/api/auth/login",json({identifier,password}));if(!result.response.ok)throw new Error(`Login failed: ${JSON.stringify(result.body)}`);return{cookie:(result.response.headers.get("set-cookie")||"").split(";")[0],user:result.body.user};}
async function wait(){for(let i=0;i<240;i+=1){try{if((await fetch(`${origin}/api/settings`)).ok)return;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}throw new Error(`Server did not start: ${stderr}`);}
let checks=0;function check(condition,message){checks+=1;if(!condition)throw new Error(message);}function ok(result,label){check(result.response.ok,`${label}: ${result.response.status} ${JSON.stringify(result.body)}`);return result.body;}

try{
  await wait();
  const owner=(await login("owner@ibolit.ru","owner123")).cookie,doctorUser=await login("anna@ibolit.ru","doctor123"),client=(await login("maria@mail.ru","client123")).cookie;
  for(const permission of ["hospital.census.view","hospital.view","hospital.orders.manage","hospital.execute","hospital.observe","hospital.handover","hospital.discharge"])check(doctorUser.user.permissions.includes(permission),`Doctor missing ${permission}`);
  check((await request("/api/inpatient/board",{},client)).response.status===403,"Client accessed inpatient census");
  const ward=ok(await request("/api/inpatient/wards",json({branchId:branch.id,name:"ОРИТ smoke",wardType:"intensive"}),owner),"create ward");
  const placeOne=ok(await request("/api/inpatient/places",json({wardId:ward.id,name:"Бокс 1",placeType:"oxygen_box",hasOxygen:true}),owner),"create place one");
  const placeTwo=ok(await request("/api/inpatient/places",json({wardId:ward.id,name:"Бокс 2",placeType:"box"}),owner),"create place two");
  check(/^ward_[a-z0-9_]+_[0-9a-f]{8}$/.test(ward.code)&&/^place_[a-z0-9_]+_[0-9a-f]{8}$/.test(placeOne.code),"Internal inpatient codes were not generated");
  const board=ok(await request("/api/inpatient/board",{},owner),"board");
  const boardWard=board.wards.find(item=>item.id===ward.id);
  check(boardWard&&boardWard.capacity===2&&boardWard.occupied===0,"Ward capacity is not derived from places");
  const startsAt=new Date(Date.now()-2*3600000).toISOString(),endsAt=new Date(Date.now()+86400000).toISOString();
  const reservation=ok(await request("/api/inpatient/reservations",json({branchId:branch.id,placeId:placeOne.id,petId:patient.petId,clientId:patient.clientId,startsAt,endsAt,reason:"Плановое наблюдение"}),owner),"reserve");
  const conflict=await request("/api/inpatient/reservations",json({branchId:branch.id,placeId:placeOne.id,petId:patient.petId,clientId:patient.clientId,startsAt,endsAt,reason:"Дубль"}),owner);
  check(conflict.response.status===409,"Overlapping reservation was accepted");
  const inventoryOptions=ok(await request("/api/inventory/options",{},owner),"inventory options"),category=inventoryOptions.categories.find(item=>item.status==="active"),unit=inventoryOptions.units.find(item=>item.code==="piece")||inventoryOptions.units[0];
  const warehouse=ok(await request("/api/inventory/warehouses",json({code:"inpatient_smoke",name:"Склад стационара smoke",branchId:branch.id,responsibleMembershipIds:[doctor.id]}),owner),"warehouse");
  const item=ok(await request("/api/inventory/items",json({code:"inpatient_syringe",name:"Шприц стационара",categoryId:category.id,storageUnitId:unit.id,saleUnitId:unit.id,saleToStorageFactor:1,taxRate:0,trackBatches:true,minStock:0}),owner),"item");
  ok(await request("/api/inventory/opening-balances",json({itemId:item.id,warehouseId:warehouse.id,quantity:10,unitCost:12,batchNumber:"INPATIENT-SMOKE",expiresAt:"2099-12-31"}),owner),"opening");
  const service=ok(await request("/api/services",json({name:`Инъекция стационара ${Date.now()}`,group:"Стационар",basePrice:500,durationMinutes:15,branchPrices:[{branchId:branch.id,price:500}],allowedDoctorIds:[],requiredResourceIds:[],appointmentReasonIds:[]}),owner),"service");
  const recipe=ok(await request("/api/inventory/service-recipes",json({serviceId:service.id,note:"Стационар smoke",lines:[{itemId:item.id,quantity:1,isRequired:true,allowSubstitution:false,note:"Шприц"}]}),owner),"recipe draft");
  ok(await request(`/api/inventory/service-recipes/${recipe.id}/publish`,json({}),owner),"publish recipe");
  const tariff=ok(await request("/api/inpatient/tariffs",json({branchId:branch.id,name:"ОРИТ почасовой smoke",careLevel:"intensive",serviceId:service.id,billingMode:"hourly",unitPrice:100,minimumUnits:1,graceMinutes:0}),owner),"tariff");
  const setup=await open({filename:databasePath,driver:sqlite3.Database});
  const invoice=await setup.run("INSERT INTO clinic_invoices (subdomain,clinic_id,canonical_client_id,pet_id,invoice_date,status,amount,paid_amount) VALUES (?,?,?,?,CURRENT_TIMESTAMP,'draft',0,0)",[context.subdomain,branch.id,patient.clientId,patient.petId]);await setup.close();
  const admitted=ok(await request("/api/inpatient/admissions",json({branchId:branch.id,placeId:placeOne.id,petId:patient.petId,clientId:patient.clientId,responsibleId:doctor.id,admittedAt:startsAt,expectedDischargeAt:endsAt,reservationId:reservation.id,invoiceId:invoice.lastID,tariffId:tariff.id,reason:"Наблюдение после операции",diagnosisSummary:"Послеоперационное состояние",careLevel:"intensive",admissionWeight:12.4}),owner),"admit");
  check((await request("/api/inpatient/admissions",json({branchId:branch.id,placeId:placeTwo.id,petId:patient.petId,clientId:patient.clientId,responsibleId:doctor.id,reason:"Дубль"}),owner)).response.status===409,"Patient was admitted twice");
  const detail=ok(await request(`/api/inpatient/admissions/${admitted.id}`,{},doctorUser.cookie),"doctor detail");
  check(detail.admission.currentPlaceId===placeOne.id&&detail.placements.length===1,"Initial placement history is invalid");
  check((await request(`/api/inpatient/admissions/${admitted.id}`,{},client)).response.status===403,"Client accessed clinical admission");
  ok(await request(`/api/inpatient/admissions/${admitted.id}/handovers`,json({recipientId:doctor.id,conditionSummary:"Стабилен",risks:"Контроль боли",changes:"Проснулся",pending:"Инъекция"}),doctorUser.cookie),"handover");
  const observation=ok(await request(`/api/inpatient/admissions/${admitted.id}/observations`,json({observationType:"vitals",temperature:38.4,heartRate:110,respiratoryRate:24,spo2:98,weight:12.4,note:"Стабильно"}),doctorUser.cookie),"observation");
  check((await request(`/api/inpatient/admissions/${admitted.id}/observations`,json({observationType:"vitals"}),doctorUser.cookie)).response.status===400,"Empty observation was accepted");
  const order=ok(await request(`/api/inpatient/admissions/${admitted.id}/orders`,json({orderType:"medication",title:"Инъекция",medicationName:"Препарат",doseValue:1,doseUnit:"мл",route:"в/м",serviceId:service.id,serviceQuantity:1,scheduleKind:"one_time",startsAt:new Date().toISOString(),priority:"required",ownerId:doctor.id}),owner),"order");
  const ordered=ok(await request(`/api/inpatient/admissions/${admitted.id}`,{},owner),"ordered detail"),occurrence=ordered.occurrences.find(entry=>entry.order_id===order.id);
  check(Boolean(occurrence),"Order occurrence was not materialized");
  const deniedConsumption=await request(`/api/inpatient/occurrences/${occurrence.id}/complete`,json({warehouseId:warehouse.id}),doctorUser.cookie);
  check(deniedConsumption.response.status===403,"Doctor without inventory.manage consumed stock");
  ok(await request(`/api/inpatient/occurrences/${occurrence.id}/complete`,json({warehouseId:warehouse.id,actualValue:1,actualUnit:"мл",note:"Введено"}),owner),"execute with stock");
  const consumption=ok(await request(`/api/inventory/service-consumptions?sourceType=inpatient`,{},owner),"inpatient consumption list");
  check(consumption.items.some(entry=>entry.sourceId===occurrence.id&&entry.status==="posted"),"Inpatient execution did not post inventory consumption");
  ok(await request(`/api/inpatient/admissions/${admitted.id}/transfer`,json({placeId:placeTwo.id,reason:"Наблюдение завершено в ОРИТ"}),owner),"transfer");
  const transferred=ok(await request(`/api/inpatient/admissions/${admitted.id}`,{},owner),"transferred detail");
  check(transferred.admission.currentPlaceId===placeTwo.id&&transferred.placements.length===2&&transferred.placements[0].ended_at,"Transfer did not preserve occupancy timeline");
  const estimate=ok(await request(`/api/inpatient/admissions/${admitted.id}/estimate`,{},owner),"estimate");
  check(estimate.accommodation.units>=2&&estimate.currentTotal>=700,"Current inpatient estimate is incomplete");
  const charged=ok(await request(`/api/inpatient/admissions/${admitted.id}/charges/sync`,json({}),owner),"sync charges");
  check(charged.addedUnits>=2,"Accommodation charges were not synced");
  ok(await request(`/api/inpatient/admissions/${admitted.id}/discharge-ready`,json({}),owner),"discharge ready");
  const followUpAt=new Date(Date.now()+3*86400000).toISOString();
  const discharged=ok(await request(`/api/inpatient/admissions/${admitted.id}/discharge`,json({finalDiagnosis:"Состояние после операции",courseSummary:"Без осложнений",conditionAtDischarge:"Стабильное",medications:"По схеме",recommendations:"Контрольный осмотр",warningSigns:"Отказ от еды",followUpAt,outcome:"home",ownerInformed:true}),owner),"discharge");
  check(discharged.status==="discharged"&&/^[0-9a-f]{64}$/.test(discharged.snapshotHash),"Discharge snapshot is invalid");
  const locked=await request(`/api/inpatient/admissions/${admitted.id}/observations`,json({observationType:"nursing_note",note:"Поздно"}),doctorUser.cookie);
  check(locked.response.status===409,"Discharged admission accepted observation");
  const verify=await open({filename:databasePath,driver:sqlite3.Database});
  const rows=await Promise.all([verify.get("SELECT COUNT(*) count FROM inpatient_placements WHERE clinic_id=? AND admission_id=? AND ended_at IS NULL",[context.clinicId,admitted.id]),verify.get("SELECT COUNT(*) count FROM follow_up_plans WHERE clinic_id=? AND pet_id=? AND datetime(due_from)=datetime(?)",[context.clinicId,patient.petId,followUpAt]),verify.get("SELECT quantity_delta FROM inventory_stock_movements WHERE clinic_id=? AND source_type='service_consumption' ORDER BY created_at DESC LIMIT 1",[context.clinicId])]);
  let observationImmutable=false,dischargeImmutable=false;try{await verify.run("UPDATE inpatient_observations SET note='changed' WHERE id=?",[observation.id]);}catch{observationImmutable=true}try{await verify.run("DELETE FROM inpatient_discharges WHERE id=?",[discharged.id]);}catch{dischargeImmutable=true}await verify.close();
  check(Number(rows[0].count)===0,"Discharge left active placement");check(Number(rows[1].count)===1,"Discharge did not create follow-up");check(Number(rows[2].quantity_delta)===-1,"Inpatient stock movement is invalid");check(observationImmutable&&dischargeImmutable,"Clinical inpatient facts are mutable");
  console.log(`Inpatient D3.4 smoke passed: ${checks} checks.`);
}finally{server.kill("SIGTERM");await Promise.race([new Promise(resolve=>server.once("exit",resolve)),new Promise(resolve=>setTimeout(resolve,2000))]);await rm(temp,{recursive:true,force:true});}
