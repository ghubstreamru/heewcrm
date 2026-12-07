import { spawn } from "node:child_process";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sqlite3 from "sqlite3";
import { open } from "sqlite";

const root=path.resolve(import.meta.dirname,".."),temp=await mkdtemp(path.join(os.tmpdir(),"heew-payroll-")),databasePath=path.join(temp,"database.sqlite");
await copyFile(process.env.PAYROLL_SMOKE_DATABASE||path.join(root,"database.sqlite"),databasePath);
const fixture=await open({filename:databasePath,driver:sqlite3.Database});
const context=await fixture.get("SELECT m.clinic_id clinicId,c.subdomain FROM memberships m JOIN accounts a ON a.id=m.account_id JOIN clinics c ON c.id=m.clinic_id WHERE lower(a.email)='owner@ibolit.ru'");
const branch=await fixture.get("SELECT id FROM clinic_branches WHERE subdomain=? AND status='active' ORDER BY id LIMIT 1",[context.subdomain]);
const patient=await fixture.get("SELECT p.id petId,p.client_id clientId FROM pets p WHERE p.clinic_id=? AND p.status='active' LIMIT 1",[context.clinicId]);
const staff=await fixture.all("SELECT m.id,m.role,a.email FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role!='client'",[context.clinicId]);
const doctor=staff.find(row=>row.role==="doctor"),second=staff.find(row=>row.role!=="doctor"&&row.role!=="owner")||staff.find(row=>row.id!==doctor.id);
await fixture.close();if(!context||!branch||!patient||!doctor||!second)throw new Error("Payroll fixture is incomplete");

const port=5565,origin=`http://127.0.0.1:${port}`,server=spawn(process.execPath,[path.join(root,"server.js")],{cwd:temp,env:{...process.env,HOST:"127.0.0.1",PORT:String(port),NODE_ENV:"test"},stdio:["ignore","pipe","pipe"],windowsHide:true});
let stderr="";server.stderr.on("data",chunk=>{stderr+=chunk.toString()});
const json=body=>({method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
async function request(url,options={},cookie=""){const headers=new Headers(options.headers||{});if(cookie)headers.set("Cookie",cookie);const response=await fetch(`${origin}${url}`,{...options,headers});return{response,body:await response.json().catch(()=>({}))};}
async function login(identifier,password){const result=await request("/api/auth/login",json({identifier,password}));if(!result.response.ok)throw new Error(`Login failed ${identifier}: ${JSON.stringify(result.body)}`);return{cookie:(result.response.headers.get("set-cookie")||"").split(";")[0],user:result.body.user};}
async function wait(){for(let i=0;i<240;i+=1){try{if((await fetch(`${origin}/api/settings`)).ok)return;}catch{}await new Promise(resolve=>setTimeout(resolve,100));}throw new Error(`Server did not start: ${stderr}`);}
let checks=0;function check(condition,message){checks+=1;if(!condition)throw new Error(message);}function ok(result,label){check(result.response.ok,`${label}: ${result.response.status} ${JSON.stringify(result.body)}`);return result.body;}

try{
  await wait();
  const ownerUser=await login("owner@ibolit.ru","owner123"),doctorUser=await login("anna@ibolit.ru","doctor123"),client=await login("maria@mail.ru","client123");
  for(const permission of ["payroll.view","payroll.manage","payroll.approve","payroll.self.view"])check(ownerUser.user.permissions.includes(permission),`Owner missing ${permission}`);
  check(doctorUser.user.permissions.includes("payroll.self.view"),"Doctor is missing payroll self-view");
  check((await request("/api/payroll/context",{},doctorUser.cookie)).response.status===403,"Doctor accessed colleague payroll context");
  check((await request("/api/payroll/me",{},client.cookie)).response.status===403,"Client accessed payroll self view");

  const now=Date.now(),periodStart=new Date(now-2*86400000).toISOString(),nightDay=new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(now-86400000)),shiftStart=new Date(`${nightDay}T00:00:00+03:00`).toISOString(),shiftEnd=new Date(`${nightDay}T02:00:00+03:00`).toISOString();
  const setup=await open({filename:databasePath,driver:sqlite3.Database});
  const smokeInterval=await setup.run("INSERT INTO doctor_schedule_intervals (clinic_id,branch_id,doctor_membership_id,starts_at,ends_at,interval_type,note) VALUES (?,?,?,?,?,'work','Payroll smoke')",[context.clinicId,branch.id,doctor.id,shiftStart,shiftEnd]);await setup.close();
  const tenantSetup=await open({filename:databasePath,driver:sqlite3.Database});let otherClinic=await tenantSetup.get("SELECT id FROM clinics WHERE id!=? ORDER BY id LIMIT 1",[context.clinicId]);const doctorAccount=await tenantSetup.get("SELECT account_id FROM memberships WHERE id=?",[doctor.id]);
  if(!otherClinic){const createdClinic=await tenantSetup.run("INSERT INTO clinics (subdomain,name) VALUES (?,?)",[`payroll-cross-${Date.now()}`,"Cross tenant payroll"]);otherClinic={id:createdClinic.lastID};}
  const crossMembership=await tenantSetup.run("INSERT INTO memberships (account_id,clinic_id,username,role) VALUES (?,?,?,'doctor')",[doctorAccount.account_id,otherClinic.id,`cross-payroll-${Date.now()}`]);await tenantSetup.close();
  check((await request("/api/payroll/rates",json({membershipId:crossMembership.lastID,effectiveFrom:periodStart,hourlyRate:100}),ownerUser.cookie)).response.status===404,"Cross-tenant membership was accepted in payroll");
  const localDay=value=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Moscow",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(value));
  for(const holidayDate of new Set([localDay(shiftStart),localDay(shiftEnd)]))ok(await request("/api/payroll/holidays",json({date:holidayDate,name:`Payroll smoke holiday ${holidayDate}`}),ownerUser.cookie),"holiday");
  ok(await request("/api/payroll/rates",json({membershipId:doctor.id,effectiveFrom:periodStart,hourlyRate:100,shiftRate:50,nightStart:"22:00",nightEnd:"06:00",nightMultiplier:2,holidayMultiplier:1.5}),ownerUser.cookie),"doctor rate");
  const overlapping=await request("/api/payroll/rates",json({membershipId:doctor.id,effectiveFrom:periodStart,hourlyRate:50}),ownerUser.cookie);check(overlapping.response.status===409,"Overlapping rate was accepted");
  ok(await request("/api/payroll/rates",json({membershipId:second.id,effectiveFrom:periodStart,hourlyRate:10}),ownerUser.cookie),"second rate");
  ok(await request("/api/payroll/rules",json({membershipId:doctor.id,basis:"service",selectorType:"all",ratePercent:10,effectiveFrom:periodStart}),ownerUser.cookie),"doctor commission rule");
  ok(await request("/api/payroll/rules",json({membershipId:second.id,basis:"service",selectorType:"all",ratePercent:10,effectiveFrom:periodStart}),ownerUser.cookie),"second commission rule");

  const service=ok(await request("/api/services",json({name:`Payroll smoke ${Date.now()}`,group:"Payroll",basePrice:1000,durationMinutes:30,branchPrices:[{branchId:branch.id,price:1000}],allowedDoctorIds:[],requiredResourceIds:[],appointmentReasonIds:[]}),ownerUser.cookie),"service");
  const invoice=ok(await request("/api/billing/invoices",json({branchId:branch.id,clientId:patient.clientId,petId:patient.petId,doctorId:doctor.id,items:[{itemType:"service",referenceId:service.id,name:"Payroll service",quantity:1,unitPrice:1000},{itemType:"discount",name:"Скидка",quantity:1,unitPrice:100}]}),ownerUser.cookie),"invoice");
  ok(await request(`/api/billing/invoices/${invoice.id}/issue`,json({}),ownerUser.cookie),"issue");
  const payment=ok(await request(`/api/billing/invoices/${invoice.id}/payments`,{...json({amount:900,method:"card"}),headers:{"Content-Type":"application/json","Idempotency-Key":`payroll-pay-${invoice.id}`}},ownerUser.cookie),"payment");
  ok(await request(`/api/billing/payments/${payment.paymentId}/refunds`,{...json({amount:100,reason:"Payroll refund"}),headers:{"Content-Type":"application/json","Idempotency-Key":`payroll-ref-${invoice.id}`}},ownerUser.cookie),"refund");
  const invoiceDetail=ok(await request(`/api/billing/invoices/${invoice.id}`,{},ownerUser.cookie),"invoice detail"),serviceLine=invoiceDetail.items.find(item=>item.itemType==="service");
  ok(await request("/api/payroll/attributions",json({invoiceItemId:serviceLine.id,membershipId:doctor.id,sharePercent:60}),ownerUser.cookie),"doctor attribution");
  const dupAttr=await request("/api/payroll/attributions",json({invoiceItemId:serviceLine.id,membershipId:doctor.id,sharePercent:10}),ownerUser.cookie);check(dupAttr.response.status===409,"Duplicate employee attribution did not return 409");
  const secondAttr=ok(await request("/api/payroll/attributions",json({invoiceItemId:serviceLine.id,membershipId:second.id,sharePercent:40}),ownerUser.cookie),"second attribution");
  check((await request("/api/payroll/attributions",json({invoiceItemId:serviceLine.id,membershipId:second.id,sharePercent:1}),ownerUser.cookie)).response.status===409,"Duplicate/overflow attribution was accepted");
  ok(await request(`/api/payroll/attributions/${secondAttr.id}`,{method:"DELETE"},ownerUser.cookie),"delete attribution");
  ok(await request("/api/payroll/attributions",json({invoiceItemId:serviceLine.id,membershipId:second.id,sharePercent:40}),ownerUser.cookie),"re-add attribution");

  const tempHoliday=ok(await request("/api/payroll/holidays",json({date:"2099-01-01",name:"Temp smoke holiday"}),ownerUser.cookie),"temp holiday");
  ok(await request(`/api/payroll/holidays/${tempHoliday.id}`,{method:"DELETE"},ownerUser.cookie),"delete holiday");

  const badRulePeriod=await request("/api/payroll/rules",json({membershipId:doctor.id,basis:"service",selectorType:"all",ratePercent:5,effectiveFrom:periodStart,effectiveTo:periodStart}),ownerUser.cookie);
  check(badRulePeriod.response.status===400,"Rule with effectiveTo <= effectiveFrom was accepted");

  const futureRun=await request("/api/payroll/runs",json({periodStart,periodEnd:new Date(Date.now()+3600000).toISOString()}),ownerUser.cookie);check(futureRun.response.status===400,"Future payroll period was accepted");
  await new Promise(resolve=>setTimeout(resolve,1100));
  const periodEnd=new Date().toISOString();
  const run=ok(await request("/api/payroll/runs",json({periodStart,periodEnd}),ownerUser.cookie),"draft run"),detail=ok(await request(`/api/payroll/runs/${run.id}`,{},ownerUser.cookie),"run detail");
  check((await request(`/api/payroll/me/${run.id}`,{},doctorUser.cookie)).response.status===404,"Draft payroll run leaked to /api/payroll/me/:id");
  const doctorResult=detail.employees.find(row=>row.membershipId===doctor.id),secondResult=detail.employees.find(row=>row.membershipId===second.id);
  const smokeShiftDetail=doctorResult.detail.shiftDetails.find(row=>Number(row.intervalId)===Number(smokeInterval.lastID));
  check(smokeShiftDetail&&smokeShiftDetail.amountMinor/100>=649&&smokeShiftDetail.amountMinor/100<=651,`Night/holiday-weighted shift calculation is invalid: ${JSON.stringify(smokeShiftDetail)}`);
  const smokeDoctorComm=doctorResult.detail.commissionDetails.find(row=>Number(row.invoiceId)===Number(invoice.id));
  const smokeSecondComm=secondResult.detail.commissionDetails.find(row=>Number(row.invoiceId)===Number(invoice.id));
  check(smokeDoctorComm?.amountMinor===4800&&smokeSecondComm?.amountMinor===3200,"Discount/refund/share commission calculation is invalid");
  ok(await request(`/api/payroll/runs/${run.id}/adjustments`,json({membershipId:doctor.id,amount:-10,reason:"Подтверждённая корректировка smoke"}),ownerUser.cookie),"adjustment");
  ok(await request(`/api/payroll/runs/${run.id}/approve`,json({}),ownerUser.cookie),"approve");
  ok(await request(`/api/payroll/runs/${run.id}/lock`,json({}),ownerUser.cookie),"lock");
  check((await request(`/api/payroll/runs/${run.id}/adjustments`,json({membershipId:doctor.id,amount:1,reason:"Поздно"}),ownerUser.cookie)).response.status===409,"Locked run accepted adjustment");
  const selfList=ok(await request("/api/payroll/me",{},doctorUser.cookie),"doctor self list");check(selfList.items.some(item=>item.id===run.id),"Doctor cannot see own locked payroll");
  const selfDetail=ok(await request(`/api/payroll/me/${run.id}`,{},doctorUser.cookie),"doctor self detail");check(selfDetail.employees.length===1&&selfDetail.employees[0].membershipId===doctor.id&&selfDetail.adjustments.every(item=>item.membershipId===doctor.id),"Self DTO exposed colleague payroll");
  const lockedOverlap=await request("/api/payroll/runs",json({periodStart:new Date(now-3600000).toISOString(),periodEnd}),ownerUser.cookie);check(lockedOverlap.response.status===409,"Locked period accepted overlapping run");
  const verify=await open({filename:databasePath,driver:sqlite3.Database});let snapshotImmutable=false,adjustmentImmutable=false;try{await verify.run("UPDATE payroll_run_employees SET subtotal_minor=0 WHERE run_id=?",[run.id]);}catch{snapshotImmutable=true}try{await verify.run("DELETE FROM payroll_adjustments WHERE run_id=?",[run.id]);}catch{adjustmentImmutable=true}const audits=await verify.get("SELECT COUNT(*) count FROM audit_log WHERE clinic_id=? AND entity_type IN ('payroll_run','payroll_adjustment','payroll_invoice_item_attribution')",[context.clinicId]);await verify.close();
  check(snapshotImmutable&&adjustmentImmutable,"Payroll snapshots or adjustments are mutable");check(Number(audits.count)>=6,"Payroll actions were not audited");
  console.log(`Payroll D3.5 smoke passed: ${checks} checks.`);
}finally{server.kill("SIGTERM");await Promise.race([new Promise(resolve=>server.once("exit",resolve)),new Promise(resolve=>setTimeout(resolve,5000))]);await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:200});}
