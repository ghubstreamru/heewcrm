import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { open } from "sqlite";
import sqlite3 from "sqlite3";

const root=path.resolve(import.meta.dirname,".."); const temp=await mkdtemp(path.join(os.tmpdir(),"heew-ai-platform-")); const port=5335; const base=`http://127.0.0.1:${port}`; const key="platform-smoke-secret-key";
const server=spawn(process.execPath,[path.join(root,"server.js")],{cwd:temp,env:{...process.env,HOST:"127.0.0.1",PORT:String(port),NODE_ENV:"test",HEEW_DEMO_MODE:"1",HEEW_AI_ENCRYPTION_KEY:"test-ai-vault-master-key",IMPORT_STAGING_DIR:path.join(temp,"imports")},stdio:["ignore","pipe","pipe"],windowsHide:true});let stderr="";server.stderr.on("data",x=>stderr+=x);
const req=async(url,options={},cookie="")=>{const headers=new Headers(options.headers||{});if(cookie)headers.set("cookie",cookie);const response=await fetch(base+url,{...options,headers});return{response,body:await response.json().catch(()=>({}))}};const json=(method,body)=>({method,headers:{"content-type":"application/json"},body:JSON.stringify(body)});
async function login(identifier,password){const x=await req("/api/auth/login",json("POST",{identifier,password}));assert.equal(x.response.status,200,JSON.stringify(x.body));return(x.response.headers.get("set-cookie")||"").split(";")[0]}
for(let i=0;i<120;i++){try{if((await fetch(base+"/api/settings")).ok)break}catch{}await new Promise(r=>setTimeout(r,100));if(i===119)throw new Error(stderr)}
try{
 const admin=await login("admin@heew.com","admin123"),owner=await login("owner@ibolit.ru","owner123"),doctor=await login("anna@ibolit.ru","doctor123");
 assert.equal((await req("/api/admin/ai/catalog",{},owner)).response.status,403,"clinic owner must not access platform secrets");
 const rejectedType=await req("/api/admin/ai/providers",json("POST",{code:"legacy_openai",name:"OpenAI platform",type:"openai",apiKey:key}),admin);assert.equal(rejectedType.response.status,400,JSON.stringify(rejectedType.body));
 const rejectedUrl=await req("/api/admin/ai/providers",json("POST",{code:"custom_proxy",name:"Custom",type:"proxyapi",baseUrl:"https://example.com/v1",apiKey:key}),admin);assert.equal(rejectedUrl.response.status,400,JSON.stringify(rejectedUrl.body));
 const created=await req("/api/admin/ai/providers",json("POST",{code:"proxyapi_main",name:"ProxyAPI",type:"proxyapi",apiKey:key}),admin);assert.equal(created.response.status,201,JSON.stringify(created.body));assert.equal(created.body.provider.hasCredential,true);assert.equal(created.body.provider.type,"proxyapi");assert.equal(created.body.provider.baseUrl,"https://api.proxyapi.ru/v1");assert.ok(!JSON.stringify(created.body).includes(key));
 const providerId=created.body.provider.id;const model=await req("/api/admin/ai/models",json("POST",{providerId,code:"assistant_balanced",modelId:"gpt-test",name:"Balanced assistant",capabilities:["text","tools","structured_output"],dataClasses:["general","operational","personal","medical"],qualityTier:"balanced",speedTier:"fast",status:"published",inputPrice:750000,outputPrice:4500000,creditMultiplierBps:12500}),admin);assert.equal(model.response.status,201,JSON.stringify(model.body));
 const catalog=await req("/api/ai/catalog",{},owner);assert.equal(catalog.response.status,200,JSON.stringify(catalog.body));assert.equal(catalog.body.models.length,1);assert.equal(catalog.body.models[0].modelId,undefined);assert.equal(catalog.body.models[0].inputPrice,undefined);assert.ok(!JSON.stringify(catalog.body).includes("baseUrl"));
 assert.equal((await req("/api/ai/settings",json("PUT",{routingMode:"manual",defaultModelId:model.body.model.id,monthlyCreditLimit:500,retentionDays:14,enabled:true}),doctor)).response.status,403);
 const configured=await req("/api/ai/settings",json("PUT",{routingMode:"manual",defaultModelId:model.body.model.id,monthlyCreditLimit:500,retentionDays:14,enabled:true}),owner);assert.equal(configured.response.status,200);assert.equal(configured.body.settings.monthlyCreditLimit,500);
 assert.equal((await req("/api/ai/registry",{},owner)).response.status,410,"legacy tenant credential API must stay disabled");
 const evaluation=await req("/api/ai/evaluations",json("POST",{}),owner);assert.equal(evaluation.response.status,201);assert.equal(evaluation.body.passed,true);
 const db=await open({filename:path.join(temp,"database.sqlite"),driver:sqlite3.Database});const stored=await db.get("SELECT secret_encrypted,key_hint FROM ai_platform_credentials WHERE provider_id=?",[providerId]);assert.ok(stored.secret_encrypted.startsWith("v1."));assert.ok(!stored.secret_encrypted.includes(key));const leak=await db.get("SELECT COUNT(*) total FROM audit_log WHERE payload LIKE ?",[`%${key}%`]);assert.equal(leak.total,0);const tables=await db.all("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'ai_%'");for(const required of ["ai_runs","ai_credit_ledger","ai_agents","ai_clinical_drafts","ai_builder_drafts","ai_evaluation_results"])assert.ok(tables.some(x=>x.name===required),required);await db.close();
 console.log("AI platform smoke passed: super-admin vault, tenant-safe catalog, versioned pricing, quota controls, legacy API shutdown, safety evaluation and audit secrecy.");
}finally{server.kill("SIGTERM");await new Promise(r=>server.once("exit",r));await rm(temp,{recursive:true,force:true,maxRetries:2,retryDelay:100}).catch(e=>{if(e.code!=="EBUSY")throw e})}
