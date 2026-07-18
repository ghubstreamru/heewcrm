import crypto from "node:crypto";
import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const OFFICIAL_API_BASE = "https://api.unisender.com/ru/api";

function secretFilePath() {
  return process.env.HEEW_INTEGRATION_KEY_FILE || path.join(process.cwd(), ".heew-integration-key");
}

async function encryptionKey() {
  if (process.env.HEEW_INTEGRATION_KEY) return crypto.createHash("sha256").update(process.env.HEEW_INTEGRATION_KEY).digest();
  const file = secretFilePath();
  try { return Buffer.from((await readFile(file, "utf8")).trim(), "base64"); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    const key = crypto.randomBytes(32); await writeFile(file, key.toString("base64"), { mode: 0o600, flag: "wx" }); await chmod(file, 0o600); return key;
  }
}

async function encrypt(value) {
  const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv("aes-256-gcm",await encryptionKey(),iv);const encrypted=Buffer.concat([cipher.update(String(value),"utf8"),cipher.final()]);
  return ["v1",iv.toString("base64url"),cipher.getAuthTag().toString("base64url"),encrypted.toString("base64url")].join(".");
}

async function decrypt(value) {
  const [version,iv,tag,payload]=String(value||"").split(".");if(version!=="v1"||!payload)throw new Error("Некорректный формат секрета UniSender");const decipher=crypto.createDecipheriv("aes-256-gcm",await encryptionKey(),Buffer.from(iv,"base64url"));decipher.setAuthTag(Buffer.from(tag,"base64url"));return Buffer.concat([decipher.update(Buffer.from(payload,"base64url")),decipher.final()]).toString("utf8");
}

function clean(value, limit=200) { return String(value??"").trim().slice(0,limit); }
function problem(status, code, message) { return Object.assign(new Error(message), { status, code }); }
function providerError(payload, fallback="UniSender отклонил запрос") { return clean(String(payload?.error||fallback).replace(/<[^>]*>/g," ").replace(/\s+/g," "),500); }
function apiBase() { return process.env.UNISENDER_API_BASE_URL || OFFICIAL_API_BASE; }

async function callUnisender(method, apiKey, parameters={}) {
  const body=new URLSearchParams({format:"json",api_key:apiKey,...Object.fromEntries(Object.entries(parameters).filter(([,value])=>value!==null&&value!==undefined&&value!==""))});
  let response;
  try { response=await fetch(`${apiBase()}/${method}`,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded;charset=UTF-8"},body,signal:AbortSignal.timeout(12_000)}); }
  catch { throw problem(502,"provider_unavailable","UniSender временно недоступен"); }
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.error)throw problem(422,clean(payload.code||"provider_error",80),providerError(payload));
  return payload.result;
}

async function integrationFor(db, clinicId) {
  return db.get("SELECT * FROM communication_integrations WHERE clinic_id=? AND provider='unisender'",[clinicId]);
}

function settingsDto(row) {
  return {provider:"unisender",providerLabel:"UniSender",enabled:Boolean(row?.enabled),smsEnabled:Boolean(row?.sms_enabled),emailEnabled:Boolean(row?.email_enabled),configured:Boolean(row?.api_key_encrypted),apiKeyHint:row?.api_key_hint||"",smsSender:row?.sms_sender||"",emailSenderName:row?.email_sender_name||"",emailSenderEmail:row?.email_sender_email||"",emailListId:row?.email_list_id||"",lastTestedAt:row?.last_tested_at||null,lastError:row?.last_error||"",accountManagedExternally:true,billingManagedByProvider:true};
}

function statusDto(row) {
  const configured = Boolean(row?.api_key_encrypted);
  return {
    provider: "unisender",
    active: Boolean(row?.enabled) && configured,
    configured,
    smsEnabled: Boolean(row?.enabled && row?.sms_enabled),
    emailEnabled: Boolean(row?.enabled && row?.email_enabled),
  };
}

function isoDay(date) { return date.toISOString().slice(0, 10); }

async function reportsFor(db, clinicId, days) {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - days + 1);
  const sinceIso = `${isoDay(since)} 00:00:00`;
  const rows = await db.all(`SELECT date(queued_at) day,channel,status,COUNT(*) count,
      COALESCE(SUM(provider_price),0) cost,COALESCE(NULLIF(provider_currency,''),'RUB') currency
    FROM communication_deliveries
    WHERE clinic_id=? AND provider='unisender' AND queued_at>=?
    GROUP BY date(queued_at),channel,status,COALESCE(NULLIF(provider_currency,''),'RUB')
    ORDER BY day`, [clinicId, sinceIso]);
  const failures = await db.all(`SELECT d.id,d.channel,d.status,d.provider_status providerStatus,d.error,
      d.queued_at queuedAt,c.full_name clientName
    FROM communication_deliveries d
    JOIN clients c ON c.id=d.client_id AND c.clinic_id=d.clinic_id
    WHERE d.clinic_id=? AND d.provider='unisender' AND d.status='failed' AND d.queued_at>=?
    ORDER BY d.queued_at DESC LIMIT 20`, [clinicId, sinceIso]);
  const byDay = new Map();
  for (let offset = 0; offset < days; offset += 1) {
    const day = new Date(since); day.setUTCDate(since.getUTCDate() + offset);
    byDay.set(isoDay(day), { day: isoDay(day), sms: 0, email: 0, delivered: 0, failed: 0, cost: 0 });
  }
  const totals = { total: 0, sent: 0, delivered: 0, failed: 0, cost: 0 };
  const channels = { sms: 0, email: 0 };
  const currencies = new Set();
  for (const row of rows) {
    const count = Number(row.count) || 0, cost = Number(row.cost) || 0;
    const point = byDay.get(row.day); if (!point) continue;
    totals.total += count; totals.cost += cost; point.cost += cost;
    if (row.status === "delivered") { totals.delivered += count; point.delivered += count; }
    else if (row.status === "failed") { totals.failed += count; point.failed += count; }
    else totals.sent += count;
    if (row.channel === "sms" || row.channel === "email") { channels[row.channel] += count; point[row.channel] += count; }
    if (cost > 0 && row.currency) currencies.add(row.currency);
  }
  const resolved = totals.delivered + totals.failed;
  return {
    periodDays: days,
    generatedAt: new Date().toISOString(),
    totals: { ...totals, deliveryRate: resolved ? Math.round((totals.delivered / resolved) * 1000) / 10 : null },
    channels,
    currency: currencies.size === 1 ? [...currencies][0] : currencies.size ? "MULTI" : "RUB",
    daily: [...byDay.values()],
    failures,
  };
}

export async function initUnisenderSchema(db) {
  await db.exec(`CREATE TABLE IF NOT EXISTS communication_integrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'unisender',enabled INTEGER NOT NULL DEFAULT 0,sms_enabled INTEGER NOT NULL DEFAULT 0,email_enabled INTEGER NOT NULL DEFAULT 0,
    api_key_encrypted TEXT NOT NULL DEFAULT '',api_key_hint TEXT NOT NULL DEFAULT '',sms_sender TEXT NOT NULL DEFAULT '',
    email_sender_name TEXT NOT NULL DEFAULT '',email_sender_email TEXT NOT NULL DEFAULT '',email_list_id TEXT NOT NULL DEFAULT '',
    last_tested_at DATETIME,last_error TEXT NOT NULL DEFAULT '',created_by_account_id INTEGER REFERENCES accounts(id),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(clinic_id,provider)
  );
  CREATE INDEX IF NOT EXISTS idx_unisender_deliveries_report
    ON communication_deliveries(clinic_id,provider,queued_at);`);
}

export async function dispatchUnisenderDelivery(db, delivery) {
  const integration=await integrationFor(db,delivery.clinic_id);
  if(!integration?.enabled||!integration.api_key_encrypted)throw problem(409,"provider_not_configured","Подключите UniSender в настройках коммуникаций");
  if(delivery.channel==="sms"&&!integration.sms_enabled)throw problem(409,"sms_disabled","SMS отключены в настройках UniSender");
  if(delivery.channel==="email"&&!integration.email_enabled)throw problem(409,"email_disabled","Email отключён в настройках UniSender");
  if(!["sms","email"].includes(delivery.channel))throw problem(409,"channel_not_supported","UniSender не поддерживает выбранный канал");
  const apiKey=await decrypt(integration.api_key_encrypted);
  if(delivery.channel==="sms") {
    if(!integration.sms_sender)throw problem(409,"sms_sender_missing","Укажите зарегистрированное имя SMS-отправителя");
    const result=await callUnisender("sendSms",apiKey,{phone:String(delivery.recipient).replace(/\D/g,""),sender:integration.sms_sender,text:delivery.body});
    const item=Array.isArray(result)?result[0]:result;
    if(!item?.sms_id)throw problem(502,"provider_rejected",providerError(item));
    return {provider:"unisender",providerId:String(item.sms_id),status:"sent",price:Number(item.price)||0,currency:clean(item.currency||"",8)};
  }
  if(!integration.email_sender_email||!integration.email_list_id)throw problem(409,"email_sender_missing","Укажите подтверждённый email отправителя и ID списка");
  const result=await callUnisender("sendEmail",apiKey,{email:delivery.recipient,sender_name:integration.email_sender_name||"Клиника",sender_email:integration.email_sender_email,subject:delivery.subject||"Сообщение из клиники",body:delivery.body,list_id:integration.email_list_id,error_checking:"1",ref_key:delivery.id,"metadata[heew_delivery_id]":delivery.id});
  const item=Array.isArray(result)?result[0]:result;
  if(!item?.id)throw problem(502,"provider_rejected",clean(item?.errors?.map((error)=>error.message).join("; ")||"UniSender не принял письмо",500));
  return {provider:"unisender",providerId:String(item.id),status:"sent",price:0,currency:""};
}

export async function refreshUnisenderDelivery(db, delivery) {
  if(delivery.provider!=="unisender"||!delivery.provider_id)throw problem(409,"provider_status_unavailable","Для доставки нет UniSender ID");
  const integration=await integrationFor(db,delivery.clinic_id);if(!integration?.api_key_encrypted)throw problem(409,"provider_not_configured","UniSender отключён");const apiKey=await decrypt(integration.api_key_encrypted);
  const result=await callUnisender(delivery.channel==="sms"?"checkSms":"checkEmail",apiKey,delivery.channel==="sms"?{sms_id:delivery.provider_id}:{email_id:delivery.provider_id});
  const providerStatus=clean(result?.status||result,100);let status="sent";if(providerStatus==="not_sent")status="queued";else if(providerStatus==="ok_delivered"||providerStatus==="ok_read"||providerStatus==="ok_link_visited")status="delivered";else if(providerStatus.startsWith("err_"))status="failed";
  return {status,providerStatus,error:status==="failed"?providerStatus:""};
}

export function registerUnisenderRoutes({app,db,requirePermission,audit}) {
  const route=(handler)=>async(req,res,next)=>{try{await handler(req,res);}catch(error){next(error);}};
  app.get("/api/communication-integrations/unisender/status",...requirePermission("communications.view"),route(async(req,res)=>res.json(statusDto(await integrationFor(db,req.currentUser.clinic_id)))));
  app.get("/api/communication-integrations/unisender/reports",...requirePermission("communications.view"),route(async(req,res)=>{const integration=await integrationFor(db,req.currentUser.clinic_id);if(!statusDto(integration).active)throw problem(409,"integration_inactive","Отчеты UniSender доступны только при активной интеграции");const days=Number(req.query.days||30);if(![7,30,90].includes(days))throw problem(400,"invalid_period","Доступны периоды 7, 30 или 90 дней");res.json(await reportsFor(db,req.currentUser.clinic_id,days));}));
  app.get("/api/communication-integrations/unisender",...requirePermission("communications.manage"),route(async(req,res)=>res.json(settingsDto(await integrationFor(db,req.currentUser.clinic_id)))));
  app.put("/api/communication-integrations/unisender",...requirePermission("communications.manage"),route(async(req,res)=>{const clinicId=req.currentUser.clinic_id,existing=await integrationFor(db,clinicId),rawKey=clean(req.body.apiKey,500),enabled=Boolean(req.body.enabled),smsEnabled=Boolean(req.body.smsEnabled),emailEnabled=Boolean(req.body.emailEnabled);if((enabled||smsEnabled||emailEnabled)&&!rawKey&&!existing?.api_key_encrypted)throw problem(400,"api_key_required","Укажите API-ключ UniSender");const encrypted=rawKey?await encrypt(rawKey):existing?.api_key_encrypted||"",hint=rawKey?`••••${rawKey.slice(-4)}`:existing?.api_key_hint||"";const smsSender=clean(req.body.smsSender,32),emailSenderName=clean(req.body.emailSenderName,120),emailSenderEmail=clean(req.body.emailSenderEmail,200).toLowerCase(),emailListId=clean(req.body.emailListId,80);if(smsEnabled&&!smsSender)throw problem(400,"sms_sender_required","Укажите зарегистрированное имя SMS-отправителя");if(emailEnabled&&(!emailSenderEmail||!emailListId))throw problem(400,"email_settings_required","Укажите подтверждённый email и ID списка UniSender");await db.run(`INSERT INTO communication_integrations (clinic_id,provider,enabled,sms_enabled,email_enabled,api_key_encrypted,api_key_hint,sms_sender,email_sender_name,email_sender_email,email_list_id,created_by_account_id) VALUES (?,'unisender',?,?,?,?,?,?,?,?,?,?) ON CONFLICT(clinic_id,provider) DO UPDATE SET enabled=excluded.enabled,sms_enabled=excluded.sms_enabled,email_enabled=excluded.email_enabled,api_key_encrypted=excluded.api_key_encrypted,api_key_hint=excluded.api_key_hint,sms_sender=excluded.sms_sender,email_sender_name=excluded.email_sender_name,email_sender_email=excluded.email_sender_email,email_list_id=excluded.email_list_id,updated_at=CURRENT_TIMESTAMP`,[clinicId,Number(enabled),Number(smsEnabled),Number(emailEnabled),encrypted,hint,smsSender,emailSenderName,emailSenderEmail,emailListId,req.currentUser.account_id]);await audit(req,"integration.update","communication_integration","unisender",{enabled,smsEnabled,emailEnabled,keyChanged:Boolean(rawKey)});res.json(settingsDto(await integrationFor(db,clinicId)));}));
  app.post("/api/communication-integrations/unisender/test",...requirePermission("communications.manage"),route(async(req,res)=>{const clinicId=req.currentUser.clinic_id,integration=await integrationFor(db,clinicId);if(!integration?.api_key_encrypted)throw problem(409,"provider_not_configured","Сначала сохраните API-ключ");try{await callUnisender("getLists",await decrypt(integration.api_key_encrypted),{});await db.run("UPDATE communication_integrations SET last_tested_at=CURRENT_TIMESTAMP,last_error='',updated_at=CURRENT_TIMESTAMP WHERE clinic_id=?",[clinicId]);await audit(req,"integration.test","communication_integration","unisender",{success:true});res.json({success:true,testedAt:new Date().toISOString()});}catch(error){await db.run("UPDATE communication_integrations SET last_tested_at=CURRENT_TIMESTAMP,last_error=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=?",[clean(error.message,500),clinicId]);await audit(req,"integration.test","communication_integration","unisender",{success:false});throw error;}}));
  app.delete("/api/communication-integrations/unisender",...requirePermission("communications.manage"),route(async(req,res)=>{await db.run("UPDATE communication_integrations SET enabled=0,sms_enabled=0,email_enabled=0,api_key_encrypted='',api_key_hint='',last_error='',updated_at=CURRENT_TIMESTAMP WHERE clinic_id=?",[req.currentUser.clinic_id]);await audit(req,"integration.disconnect","communication_integration","unisender");res.json({success:true});}));
}
