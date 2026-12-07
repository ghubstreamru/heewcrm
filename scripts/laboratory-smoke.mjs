import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root=path.resolve(import.meta.dirname,".."),temp=await mkdtemp(path.join(os.tmpdir(),"heew-laboratory-")),databasePath=path.join(temp,"database.sqlite");
await copyFile(process.env.LABORATORY_SMOKE_DATABASE||path.join(root,"database.sqlite"),databasePath);
const fixture=await open({filename:databasePath,driver:sqlite3.Database});
const context=await fixture.get(`SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE a.email='owner@ibolit.ru' LIMIT 1`);
const branch=context&&await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' LIMIT 1",[context.subdomain]);
const patient=context&&await fixture.get("SELECT c.id clientId,p.id petId,p.type petType,p.sex petSex FROM clients c JOIN pets p ON p.client_id=c.id AND p.clinic_id=c.clinic_id WHERE c.clinic_id=? AND c.status='active' AND p.status='active' LIMIT 1",[context.clinicId]);
const doctor=context&&await fixture.get("SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role='doctor' LIMIT 1",[context.clinicId]);
let service=context&&await fixture.get("SELECT id,name,base_price price FROM clinic_services WHERE clinic_id=? AND status='active' LIMIT 1",[context.clinicId]);
if(context&&!service){const createdService=await fixture.run("INSERT INTO clinic_services (clinic_id,name,service_group,base_price,status) VALUES (?,'Лабораторное исследование','Лаборатория',1250,'active')",[context.clinicId]);service={id:createdService.lastID,name:"Лабораторное исследование",price:1250};}
const laboratoryRole=context&&await fixture.get("SELECT id FROM clinic_roles WHERE clinic_id=? AND code='laboratory'",[context.clinicId]);
if(!context||!branch||!patient||!doctor||!service||!laboratoryRole)throw new Error("Laboratory fixture is incomplete");
const labAccount=await fixture.run("INSERT INTO accounts (username,email,password_hash,name) VALUES ('lab-smoke','lab-smoke@heew.test',?,'Лаборант Smoke')",[await bcrypt.hash("lab12345",4)]);
const labMembership=await fixture.run("INSERT INTO memberships (account_id,clinic_id,username,role) VALUES (?,?,'lab-smoke','doctor')",[labAccount.lastID,context.clinicId]);
await fixture.run("INSERT INTO membership_role_assignments (membership_id,role_id) VALUES (?,?)",[labMembership.lastID,laboratoryRole.id]);
const appointmentAt=new Date(Date.now()+86400000).toISOString();
const appointment=await fixture.run(`INSERT INTO clinic_appointments (subdomain,clinic_id,canonical_client_id,pet_id,doctor_membership_id,doctor_name,client_name,pet_name,appointment_at,duration_minutes,reason,status,channel,amount) SELECT ?,?,?,?,?,a.name,c.full_name,p.alias,?,30,'Лаборатория D2.4','planned','other',0 FROM accounts a JOIN memberships m ON m.account_id=a.id JOIN clients c ON c.id=? JOIN pets p ON p.id=? WHERE m.id=?`,[context.subdomain,branch.id,patient.clientId,patient.petId,doctor.id,appointmentAt,patient.clientId,patient.petId,doctor.id]);
await fixture.run("INSERT OR IGNORE INTO clinics (subdomain,name,city,address,staff_size) VALUES ('foreign-laboratory-smoke','Чужая лаборатория','','','')");
const foreignClinic=await fixture.get("SELECT id FROM clinics WHERE subdomain='foreign-laboratory-smoke'");
await fixture.run("DELETE FROM laboratory_reports WHERE clinic_id=?",[context.clinicId]);
await fixture.run("DELETE FROM laboratory_samples WHERE clinic_id=?",[context.clinicId]);
await fixture.run("DELETE FROM laboratory_history WHERE clinic_id=?",[context.clinicId]);
await fixture.run("DELETE FROM laboratory_order_tests WHERE clinic_id=?",[context.clinicId]);
await fixture.run("DELETE FROM laboratory_orders WHERE clinic_id=?",[context.clinicId]);
await fixture.close();

const port=5526,origin=`http://127.0.0.1:${port}`;
const server=spawn(process.execPath,[path.join(root,"server.js")],{cwd:temp,env:{...process.env,HOST:"127.0.0.1",PORT:String(port),NODE_ENV:"test"},stdio:["ignore","pipe","pipe"],windowsHide:true});
let stderr="";server.stderr.on("data",chunk=>{stderr+=chunk.toString()});
const json=(method,body,extra={})=>({method,headers:{"Content-Type":"application/json",...extra},body:JSON.stringify(body)});
async function request(url,options={},cookie=""){const headers=new Headers(options.headers||{});if(cookie)headers.set("Cookie",cookie);const response=await fetch(`${origin}${url}`,{...options,headers});return{response,body:await response.json().catch(()=>({}))};}
function ok(result,label){if(!result.response.ok)throw new Error(`${label}: ${result.response.status} ${JSON.stringify(result.body)}`);return result.body;}
async function login(identifier,password){const result=await request("/api/auth/login",json("POST",{identifier,password}));return{cookie:(result.response.headers.get("set-cookie")||"").split(";")[0],user:result.body.user};}
async function waitForServer(){for(let attempt=0;attempt<150;attempt++){try{if((await fetch(`${origin}/api/settings`)).ok)return;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}throw new Error(`Server did not start: ${stderr}`);}

try{
  await waitForServer();
  const owner=await login("owner@ibolit.ru","owner123"),doctorUser=await login("anna@ibolit.ru","doctor123"),lab=await login("lab-smoke@heew.test","lab12345"),client=await login("maria@mail.ru","client123");
  if(!owner.cookie||!doctorUser.cookie||!lab.cookie||!client.cookie)throw new Error("Laboratory role login failed");
  for(const permission of ["laboratory.view","laboratory.order","laboratory.acknowledge"])if(!doctorUser.user.permissions.includes(permission))throw new Error(`Doctor misses ${permission}`);
  for(const permission of ["laboratory.view","laboratory.collect","laboratory.result","laboratory.verify"])if(!lab.user.permissions.includes(permission))throw new Error(`Laboratory role misses ${permission}`);
  if(lab.user.permissions.includes("laboratory.catalog.manage")||lab.user.permissions.includes("laboratory.acknowledge"))throw new Error("Laboratory role exceeds intended permissions");

  const provider=ok(await request("/api/laboratory/providers",json("POST",{code:"smoke_internal_lab",name:"Внутренняя лаборатория",providerType:"internal"}),owner.cookie),"create provider");
  const test=ok(await request("/api/laboratory/tests",json("POST",{code:"smoke_glucose_panel",name:"Глюкоза крови",kind:"test",discipline:"Биохимия",specimenType:"Сыворотка",container:"Красная пробирка",minimumVolume:"1 мл",preparation:"Натощак",storageInstructions:"2–8 °C",turnaroundMinutes:60,serviceId:service.id,analytes:[{code:"glucose",name:"Глюкоза",valueType:"number",unit:"ммоль/л",method:"Ферментативный"}]}),owner.cookie),"create test");
  const duplicate=await request("/api/laboratory/tests",json("POST",{code:"smoke_glucose_panel",name:"Дубль",kind:"test",specimenType:"Кровь",container:"Пробирка",analytes:[{code:"x",name:"X",valueType:"number"}]}),owner.cookie);if(duplicate.response.status!==409)throw new Error("Duplicate laboratory code was accepted");
  const catalog=ok(await request("/api/laboratory/catalog",{},owner.cookie),"catalog");const catalogTest=catalog.tests.find(item=>item.id===test.id),analyte=catalogTest?.analytes[0];if(!analyte||catalogTest.serviceId!==service.id)throw new Error("Laboratory catalog contract is incomplete");
  ok(await request(`/api/laboratory/analytes/${analyte.id}/reference-ranges`,json("POST",{species:patient.petType,sex:"all",referenceLow:3.5,referenceHigh:6.5,criticalLow:2,criticalHigh:12}),owner.cookie),"publish range");
  const secondRange=ok(await request(`/api/laboratory/analytes/${analyte.id}/reference-ranges`,json("POST",{species:patient.petType,sex:"all",minAgeDays:0,maxAgeDays:180,referenceLow:4,referenceHigh:7,criticalLow:2,criticalHigh:13}),owner.cookie),"publish age range");if(!secondRange.id)throw new Error("Age-specific range was not published");
  const deniedCatalog=await request("/api/laboratory/providers",json("POST",{code:"forbidden",name:"Нельзя",providerType:"internal"}),lab.cookie);if(deniedCatalog.response.status!==403)throw new Error("Laboratory employee managed catalog");

  const started=ok(await request(`/api/appointments/${appointment.lastID}/start`,json("POST",{}),doctorUser.cookie),"start appointment");
  ok(await request(`/api/appointments/${appointment.lastID}/workspace`,json("PUT",{complaint:"Слабость",description:"Осмотр",diagnosis:"",recommendation:"Лабораторная диагностика",recordType:"laboratory"}),doctorUser.cookie),"save laboratory record");
  const episode=ok(await request(`/api/clinical-episodes/appointments/${appointment.lastID}`,{},doctorUser.cookie),"episode");
  const idem="laboratory-order-smoke";
  const created=ok(await request(`/api/clinical-episodes/${episode.episode.id}/laboratory-orders`,json("POST",{providerId:provider.id,testIds:[test.id],priority:"urgent",clinicalQuestion:"Исключить гипогликемию",addToInvoice:true},{"Idempotency-Key":idem}),doctorUser.cookie),"create order");
  if(!created.invoiceId)throw new Error("Laboratory order was not linked to draft invoice");
  const replay=ok(await request(`/api/clinical-episodes/${episode.episode.id}/laboratory-orders`,json("POST",{providerId:provider.id,testIds:[test.id],priority:"urgent",addToInvoice:true},{"Idempotency-Key":idem}),doctorUser.cookie),"order replay");if(!replay.replayed||replay.id!==created.id)throw new Error("Laboratory order is not idempotent");
  const afterOrder=ok(await request(`/api/clinical-episodes/appointments/${appointment.lastID}`,{},doctorUser.cookie),"episode laboratory order");if(afterOrder.laboratoryOrders[0]?.id!==created.id||!afterOrder.readiness.steps.find(item=>item.code==="diagnosis")?.complete)throw new Error("Laboratory order did not complete episode diagnostic readiness");
  const invoice=ok(await request(`/api/billing/invoices/${created.invoiceId}`,{},owner.cookie),"laboratory invoice");if(invoice.items.length!==1||invoice.items[0].referenceId!==service.id)throw new Error("Laboratory billing link is invalid");
  const editLocked=await request(`/api/billing/invoices/${created.invoiceId}`,json("PUT",{items:invoice.items,notes:"rewrite"}),owner.cookie);if(editLocked.response.status!==409)throw new Error("Laboratory invoice items were silently replaceable");

  const beforeSample=await request(`/api/laboratory/order-tests/${afterOrder.laboratoryOrders[0].tests[0].id}/reports`,json("POST",{results:[{analyteId:analyte.id,value:15}]}),lab.cookie);if(beforeSample.response.status!==409)throw new Error("Result was accepted before sample receipt");
  const sample=ok(await request(`/api/laboratory/orders/${created.id}/samples`,json("POST",{specimenType:"Сыворотка",container:"Красная пробирка",volume:"2 мл",barcode:"LAB-SMOKE-001"}),lab.cookie),"collect sample");if(sample.status!=="collected")throw new Error("Sample collection failed");
  ok(await request(`/api/laboratory/samples/${sample.id}/label`,json("POST",{}),lab.cookie),"first label");
  const reprintWithoutReason=await request(`/api/laboratory/samples/${sample.id}/label`,json("POST",{}),lab.cookie);if(reprintWithoutReason.response.status!==400)throw new Error("Label reprint did not require a reason");
  ok(await request(`/api/laboratory/samples/${sample.id}/label`,json("POST",{reason:"Этикетка повреждена"}),lab.cookie),"label reprint");
  ok(await request(`/api/laboratory/samples/${sample.id}/status`,json("PATCH",{status:"sent",location:"Курьерская зона"}),lab.cookie),"send sample");
  ok(await request(`/api/laboratory/samples/${sample.id}/status`,json("PATCH",{status:"received",location:"Биохимия"}),lab.cookie),"receive sample");
  const order=ok(await request(`/api/laboratory/orders/${created.id}`,{},lab.cookie),"order detail"),orderTest=order.tests[0];if(order.displayStatus!=="in_progress"||order.samples[0].events.length<4)throw new Error("Sample chain of custody is incomplete");
  const doctorResult=await request(`/api/laboratory/order-tests/${orderTest.id}/reports`,json("POST",{results:[{analyteId:analyte.id,value:15}]}),doctorUser.cookie);if(doctorResult.response.status!==403)throw new Error("Doctor entered laboratory result without permission");
  const attachment=Buffer.from("%PDF-1.4 smoke").toString("base64");
  const report=ok(await request(`/api/laboratory/order-tests/${orderTest.id}/reports`,json("POST",{results:[{analyteId:analyte.id,value:15}],conclusion:"Критическая гипергликемия",attachment:{name:"result.pdf",mimeType:"application/pdf",data:attachment}}),lab.cookie),"enter result");
  const duplicateReport=await request(`/api/laboratory/order-tests/${orderTest.id}/reports`,json("POST",{results:[{analyteId:analyte.id,value:5}]}),lab.cookie);if(duplicateReport.response.status!==409)throw new Error("Second active preliminary report was accepted");
  const verified=ok(await request(`/api/laboratory/reports/${report.id}/verify`,json("POST",{}),lab.cookie),"verify critical report");if(!verified.critical)throw new Error("Critical threshold was not detected");
  const criticalOrder=ok(await request(`/api/laboratory/orders/${created.id}`,{},doctorUser.cookie),"critical queue");const firstReport=criticalOrder.tests[0].reports[0];if(!criticalOrder.criticalPending||firstReport.results[0].flag!=="critical_high"||firstReport.results[0].referenceHigh!==6.5)throw new Error("Critical result or reference snapshot is invalid");
  const clientRead=await request("/api/laboratory/orders",{},client.cookie);if(clientRead.response.status!==403)throw new Error("Client read laboratory queue");
  const labAck=await request(`/api/laboratory/reports/${report.id}/acknowledge`,json("POST",{actionCode:"contacted_owner",note:"Позвонил"}),lab.cookie);if(labAck.response.status!==403)throw new Error("Laboratory employee acknowledged clinical action");
  ok(await request(`/api/laboratory/reports/${report.id}/acknowledge`,json("POST",{actionCode:"urgent_visit",note:"Владелец приглашён на срочный повторный приём"}),doctorUser.cookie),"acknowledge critical result");
  const acknowledged=ok(await request(`/api/laboratory/orders/${created.id}`,{},doctorUser.cookie),"acknowledged order");if(acknowledged.criticalPending||!acknowledged.tests[0].reports[0].acknowledgment)throw new Error("Critical acknowledgment did not close alert");

  ok(await request(`/api/laboratory/analytes/${analyte.id}/reference-ranges`,json("POST",{species:patient.petType,sex:"all",referenceLow:4,referenceHigh:10,criticalLow:2,criticalHigh:13}),owner.cookie),"publish changed range");
  const correction=ok(await request(`/api/laboratory/reports/${report.id}/corrections`,json("POST",{correctionReason:"Ошибка переноса с анализатора",results:[{analyteId:analyte.id,value:14}],conclusion:"Исправленное значение"}),lab.cookie),"correct report");
  ok(await request(`/api/laboratory/reports/${correction.id}/verify`,json("POST",{}),lab.cookie),"verify correction");
  const corrected=ok(await request(`/api/laboratory/orders/${created.id}`,{},doctorUser.cookie),"corrected order");if(corrected.tests[0].reports.length!==2||corrected.tests[0].reports[0].status!=="superseded"||corrected.tests[0].reports[1].version!==2||!corrected.criticalPending)throw new Error("Corrected result version lifecycle failed");
  if(corrected.tests[0].reports[0].results[0].referenceHigh!==6.5||corrected.tests[0].reports[1].results[0].referenceHigh!==10)throw new Error("Reference range snapshots were rewritten");
  ok(await request(`/api/laboratory/reports/${correction.id}/acknowledge`,json("POST",{actionCode:"repeat_test",note:"Назначено контрольное исследование"}),doctorUser.cookie),"acknowledge corrected critical result");
  const summaryWithLab=ok(await request(`/api/medical-records/${started.medicalRecordId}`,{},doctorUser.cookie),"pet lab summary");const labSummary=summaryWithLab.clinicalSummary.laboratory;if(!labSummary?.length||labSummary[0].testName!=="Глюкоза крови"||labSummary[0].criticalCount<1)throw new Error("Pet clinical laboratory summary is incomplete");
  const clinicalOnlyRole=ok(await request("/api/clinic/roles",json("POST",{name:"Smoke врач без лаборатории",description:"Проверка изоляции лабораторной сводки",permissions:["medical_records.view"]}),owner.cookie),"clinical-only role create");
  ok(await request(`/api/clinic/members/${labMembership.lastID}/role`,json("PUT",{roleId:clinicalOnlyRole.id}),owner.cookie),"clinical-only role assign");
  const summaryWithoutLab=ok(await request(`/api/medical-records/${started.medicalRecordId}`,{},lab.cookie),"pet summary without laboratory permission");if(summaryWithoutLab.clinicalSummary.laboratory!==undefined)throw new Error("Laboratory summary leaked without laboratory.view");
  ok(await request(`/api/clinic/members/${labMembership.lastID}/role`,json("PUT",{roleId:laboratoryRole.id}),owner.cookie),"laboratory role restore");
  const cancelWithResults=await request(`/api/laboratory/orders/${created.id}/cancel`,json("POST",{reason:"Поздняя отмена"}),doctorUser.cookie);if(cancelWithResults.response.status!==409)throw new Error("Order with results was cancelled");
  const fileResponse=await fetch(`${origin}/api/laboratory/reports/${report.id}/attachment`,{headers:{Cookie:doctorUser.cookie}});if(!fileResponse.ok||fileResponse.headers.get("content-type")!=="application/pdf"||!(await fileResponse.text()).includes("PDF-1.4"))throw new Error("Validated report attachment is unavailable");

  const recollectOrder=ok(await request(`/api/clinical-episodes/${episode.episode.id}/laboratory-orders`,json("POST",{providerId:provider.id,testIds:[test.id],priority:"routine",clinicalQuestion:"Контроль преаналитики",addToInvoice:false},{"Idempotency-Key":"laboratory-recollect-smoke"}),doctorUser.cookie),"create recollection order");
  const rejectedSample=ok(await request(`/api/laboratory/orders/${recollectOrder.id}/samples`,json("POST",{specimenType:"Сыворотка",container:"Красная пробирка",volume:"0,2 мл",barcode:"LAB-SMOKE-REJECT"}),lab.cookie),"collect rejected sample");
  ok(await request(`/api/laboratory/samples/${rejectedSample.id}/status`,json("PATCH",{status:"rejected",reason:"Недостаточный объём"}),lab.cookie),"reject sample");
  const recollected=ok(await request(`/api/laboratory/orders/${recollectOrder.id}/samples`,json("POST",{parentSampleId:rejectedSample.id,specimenType:"Сыворотка",container:"Красная пробирка",volume:"2 мл",barcode:"LAB-SMOKE-RECOLLECT"}),lab.cookie),"recollect sample");if(!recollected.id)throw new Error("Recollection was not created");
  ok(await request(`/api/laboratory/orders/${recollectOrder.id}/cancel`,json("POST",{reason:"Исследование больше не требуется"}),doctorUser.cookie),"cancel order without results");
  const cancelledOrder=ok(await request(`/api/laboratory/orders/${recollectOrder.id}`,{},doctorUser.cookie),"cancelled order");if(cancelledOrder.displayStatus!=="cancelled"||cancelledOrder.samples.find(item=>item.id===recollected.id)?.parentSampleId!==rejectedSample.id)throw new Error("Reject/recollect or cancellation lifecycle failed");

  const registry=ok(await request("/api/laboratory/orders?scope=all",{},doctorUser.cookie),"orders registry");if(registry.total!==2||registry.items.length!==2)throw new Error("Orders registry total is invalid");
  const registryPage=ok(await request("/api/laboratory/orders?scope=all&limit=1&offset=1",{},doctorUser.cookie),"orders pagination");if(registryPage.total!==2||registryPage.items.length!==1||registryPage.items[0].id===registry.items[0].id)throw new Error("Orders pagination offset failed");
  const byBarcode=ok(await request(`/api/laboratory/orders?scope=all&query=${encodeURIComponent("LAB-SMOKE-001")}`,{},lab.cookie),"orders barcode search");if(byBarcode.items[0]?.id!==created.id)throw new Error("Orders barcode search failed");
  const activeScope=ok(await request("/api/laboratory/orders?scope=active",{},doctorUser.cookie),"orders active scope");if(activeScope.total!==0)throw new Error("Closed orders leaked into active scope");
  const confirmedScope=ok(await request("/api/laboratory/orders?scope=confirmed",{},doctorUser.cookie),"orders confirmed scope");if(!confirmedScope.items.some(item=>item.id===created.id)||confirmedScope.items.some(item=>item.id===recollectOrder.id))throw new Error("Orders confirmed scope failed");
  const cancelledScope=ok(await request("/api/laboratory/orders?scope=cancelled",{},doctorUser.cookie),"orders cancelled scope");if(!cancelledScope.items.some(item=>item.id===recollectOrder.id))throw new Error("Orders cancelled scope failed");
  const byPet=ok(await request(`/api/laboratory/orders?petId=${patient.petId}&scope=all`,{},doctorUser.cookie),"orders pet filter");if(byPet.total!==2||byPet.items.some(item=>item.petId!==patient.petId))throw new Error("Orders pet filter failed");
  const byRecord=ok(await request(`/api/laboratory/orders?medicalRecordId=${started.medicalRecordId}&scope=all`,{},doctorUser.cookie),"orders record filter");if(!byRecord.items.some(item=>item.id===created.id))throw new Error("Orders medical record filter failed");
  const withAnalytes=ok(await request(`/api/laboratory/orders/${created.id}`,{},doctorUser.cookie),"order analytes");const orderAnalyte=withAnalytes.tests[0].analytes.find(item=>item.id===analyte.id);if(!orderAnalyte||!orderAnalyte.range||typeof orderAnalyte.range.referenceHigh!=="number")throw new Error("Order analyte reference range is missing");if(typeof withAnalytes.tests[0].turnaroundMinutes!=="number")throw new Error("Order test turnaround snapshot is missing");

  const multiTest=ok(await request("/api/laboratory/tests",json("POST",{code:"hematology_mini",name:"Мини-гемограмма",kind:"panel",discipline:"Гематология",specimenType:"Кровь с ЭДТА",container:"Фиолетовая пробирка",turnaroundMinutes:120,analytes:[{code:"wbc",name:"Лейкоциты",valueType:"number",unit:"10⁹/л"},{code:"rbc",name:"Эритроциты",valueType:"number",unit:"10¹²/л"}]}),owner.cookie),"create multi-analyte panel");
  const multiCatalog=ok(await request("/api/laboratory/catalog",{},owner.cookie),"multi-analyte catalog");const multiRow=multiCatalog.tests.find(item=>item.id===multiTest.id);if(multiRow?.analytes.length!==2)throw new Error("Multi-analyte panel creation failed");
  ok(await request(`/api/laboratory/tests/${multiTest.id}/analytes`,json("POST",{code:"plt",name:"Тромбоциты",valueType:"number",unit:"10⁹/л"}),owner.cookie),"add analyte to test");
  const duplicateAnalyte=await request(`/api/laboratory/tests/${multiTest.id}/analytes`,json("POST",{code:"wbc",name:"Дубль",valueType:"number"}),owner.cookie);if(duplicateAnalyte.response.status!==409)throw new Error("Duplicate analyte code was accepted");
  ok(await request(`/api/laboratory/tests/${multiTest.id}`,json("PATCH",{name:"Мини-гемограмма (расширенная)",turnaroundMinutes:90}),owner.cookie),"rename test");
  const afterRename=ok(await request("/api/laboratory/catalog",{},owner.cookie),"catalog after rename");const renamedRow=afterRename.tests.find(item=>item.id===multiTest.id);if(renamedRow?.name!=="Мини-гемограмма (расширенная)"||renamedRow?.analytes.length!==3||renamedRow?.turnaroundMinutes!==90)throw new Error("Test edit did not apply");
  const deniedEdit=await request(`/api/laboratory/tests/${multiTest.id}`,json("PATCH",{name:"Взлом"}),lab.cookie);if(deniedEdit.response.status!==403)throw new Error("Laboratory employee edited catalog");
  ok(await request(`/api/laboratory/tests/${multiTest.id}/status`,json("PATCH",{status:"deactivated"}),owner.cookie),"deactivate test");
  const orderDeactivated=await request(`/api/clinical-episodes/${episode.episode.id}/laboratory-orders`,json("POST",{providerId:provider.id,testIds:[multiTest.id],priority:"routine"},{"Idempotency-Key":"laboratory-deactivated-smoke"}),doctorUser.cookie);if(orderDeactivated.response.status!==404)throw new Error("Deactivated test was orderable");
  ok(await request(`/api/laboratory/tests/${multiTest.id}/status`,json("PATCH",{status:"active"}),owner.cookie),"restore test");
  ok(await request(`/api/laboratory/providers/${provider.id}`,json("PATCH",{name:"Внутренняя лаборатория (переименована)"}),owner.cookie),"rename provider");
  ok(await request(`/api/laboratory/providers/${provider.id}/status`,json("PATCH",{status:"deactivated"}),owner.cookie),"deactivate provider");
  const orderDeactivatedProvider=await request(`/api/clinical-episodes/${episode.episode.id}/laboratory-orders`,json("POST",{providerId:provider.id,testIds:[multiTest.id],priority:"routine"},{"Idempotency-Key":"laboratory-deactivated-provider-smoke"}),doctorUser.cookie);if(orderDeactivatedProvider.response.status!==404)throw new Error("Deactivated provider was orderable");
  ok(await request(`/api/laboratory/providers/${provider.id}/status`,json("PATCH",{status:"active"}),owner.cookie),"restore provider");

  const direct=await open({filename:databasePath,driver:sqlite3.Database});const foreignOrder=crypto.randomUUID();await direct.run("INSERT INTO laboratory_orders (id,clinic_id,episode_id,appointment_id,medical_record_id,client_id,pet_id,priority,idempotency_key,created_by_membership_id) SELECT ?,?,episode_id,id,?,canonical_client_id,pet_id,'routine','foreign-order',? FROM clinic_appointments WHERE id=?",[foreignOrder,foreignClinic.id,started.medicalRecordId,labMembership.lastID,appointment.lastID]).catch(()=>{});const history=await direct.get("SELECT COUNT(*) count FROM laboratory_history WHERE clinic_id=? AND order_id=?",[context.clinicId,created.id]);const audits=await direct.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type LIKE 'laboratory_%'",[context.clinicId]);const versions=await direct.get("SELECT COUNT(*) count FROM laboratory_reports WHERE clinic_id=? AND order_test_id=?",[context.clinicId,orderTest.id]);const roleCounts=await direct.all("SELECT cr.code,COUNT(*) count FROM clinic_roles cr JOIN role_permissions rp ON rp.role_id=cr.id WHERE cr.clinic_id=? AND cr.is_system=1 AND rp.permission LIKE 'laboratory.%' GROUP BY cr.code",[context.clinicId]);await direct.close();
  if(Number(history.count)<10||Number(audits.count)<12||Number(versions.count)!==2)throw new Error("Laboratory history, audit or versions are incomplete");
  const counts=Object.fromEntries(roleCounts.map(item=>[item.code,Number(item.count)]));if(counts.owner!==7||counts.manager!==7||counts.doctor!==3||counts.assistant!==3||counts.laboratory!==4)throw new Error(`Laboratory role migration is incomplete: ${JSON.stringify(counts)}`);
  const summaryData=ok(await request("/api/laboratory/summary",{},doctorUser.cookie),"laboratory summary");
  if(typeof summaryData.active!=="number"||typeof summaryData.pendingVerification!=="number"||typeof summaryData.critical!=="number"||typeof summaryData.overdue!=="number"||summaryData.total!==2)throw new Error(`Laboratory summary contract failed: ${JSON.stringify(summaryData)}`);
  const dupBarcode=await request(`/api/laboratory/orders/${created.id}/samples`,json("POST",{specimenType:"Сыворотка",container:"Пробирка",barcode:"LAB-SMOKE-001"}),lab.cookie);
  if(dupBarcode.response.status!==409)throw new Error(`Duplicate barcode returned ${dupBarcode.response.status} instead of 409`);
  const dupAnalyteInCreate=await request("/api/laboratory/tests",json("POST",{code:"dup_analyte_test",name:"Дубль показателей",kind:"test",specimenType:"Кровь",container:"Пробирка",analytes:[{code:"hb",name:"Гемоглобин 1",valueType:"number"},{code:"hb",name:"Гемоглобин 2",valueType:"number"}]}),owner.cookie);
  if(dupAnalyteInCreate.response.status!==400)throw new Error(`Duplicate analyte code in create returned ${dupAnalyteInCreate.response.status} instead of 400`);
  const ackReplay=ok(await request(`/api/laboratory/reports/${correction.id}/acknowledge`,json("POST",{actionCode:"repeat_test",note:"Повтор"}),doctorUser.cookie),"idempotent acknowledge");
  if(!ackReplay.replayed)throw new Error("Acknowledge replay did not return replayed=true");
  ok(await request(`/api/laboratory/providers/${provider.id}/status`,json("PATCH",{status:"deactivated"}),owner.cookie),"deactivate provider for historical order check");
  const historicalWithDeactivatedProvider=ok(await request(`/api/laboratory/orders/${created.id}`,{},doctorUser.cookie),"historical order with deactivated provider");
  if(!historicalWithDeactivatedProvider.providerName)throw new Error("Historical order lost providerName when provider was deactivated");
  ok(await request(`/api/laboratory/providers/${provider.id}/status`,json("PATCH",{status:"active"}),owner.cookie),"restore provider after historical check");
  console.log("Laboratory D2.4 smoke passed: 82 checks.");
}finally{
  server.kill("SIGTERM");await Promise.race([new Promise(resolve=>server.once("exit",resolve)),new Promise(resolve=>setTimeout(resolve,2000))]);await rm(temp,{recursive:true,force:true});
}
