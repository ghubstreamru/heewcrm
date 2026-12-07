import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { acquireLock, releaseLock } from "../cache/redis.js";

const METHODS=new Set(["cash","card","sbp","bank","other"]);
function problem(status,code,message){return Object.assign(new Error(message),{status,code});}
function route(handler){return async(req,res,next)=>{try{await handler(req,res);}catch(error){if(error?.status&&error?.code)return res.status(error.status).json({error:error.message,code:error.code});next(error);}};}
function cents(value,label,{positive=true}={}){const number=Number(value);if(!Number.isFinite(number)||(positive?number<=0:number<0)||number>100000000)throw problem(400,"invalid_amount",`${label}: некорректная сумма`);return Math.round(number*100);}
function money(minor){return minor/100;}
function text(value,limit=500){return String(value||"").trim().slice(0,limit);}
function stable(value){if(Array.isArray(value))return `[${value.map(stable).join(",")}]`;if(value&&typeof value==="object")return `{${Object.keys(value).sort().map(key=>`${JSON.stringify(key)}:${stable(value[key])}`).join(",")}}`;return JSON.stringify(value);}
function hash(value){return crypto.createHash("sha256").update(stable(value)).digest("hex");}
function actor(req){return{clinicId:req.currentUser.clinic_id,accountId:req.currentUser.account_id,membershipId:req.currentUser.id,subdomain:req.currentUser.subdomain};}
async function audit(db,req,action,entityType,entityId,payload={}){const a=actor(req);await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",[a.clinicId,a.accountId,a.membershipId,action,entityType,String(entityId),JSON.stringify(payload)]);}
async function invoice(db,current,id){const row=await db.get("SELECT * FROM clinic_invoices WHERE id=? AND subdomain=?",[Number(id),current.subdomain]);if(!row)throw problem(404,"invoice_not_found","Счёт не найден");return row;}
async function branch(db,current,id){const row=await db.get("SELECT id FROM clinic_branches WHERE id=? AND subdomain=? AND status='active'",[Number(id),current.subdomain]);if(!row)throw problem(404,"branch_not_found","Филиал не найден");return row;}
async function client(db,current,id){const row=await db.get("SELECT id,full_name FROM clients WHERE id=? AND clinic_id=? AND status='active'",[Number(id),current.clinicId]);if(!row)throw problem(404,"client_not_found","Клиент не найден");return row;}
async function openShift(db,current,shiftId,branchId){const row=await db.get("SELECT * FROM clinic_cash_shifts WHERE id=? AND clinic_id=? AND branch_id=? AND status='open'",[Number(shiftId),current.clinicId,Number(branchId)]);if(!row)throw problem(409,"cash_shift_required","Для наличной операции выберите открытую смену этого филиала");return row;}
async function idempotent(db,current,key,kind,payload,execute){
  const clean=text(key,120);
  if(!clean)throw problem(400,"idempotency_key_required","Передайте заголовок Idempotency-Key");
  const payloadHash=hash(payload);
  return withTransaction(db,async tx=>{
    const existing=await tx.get("SELECT * FROM fiscal_provider_requests WHERE clinic_id=? AND request_key=?",[current.clinicId,clean]);
    if(existing){
      if(existing.request_kind!==kind||existing.payload_hash!==payloadHash)throw problem(409,"idempotency_conflict","Idempotency-Key уже использован с другим запросом");
      return JSON.parse(existing.response_json);
    }
    const response=await execute(tx,clean,payloadHash);
    await tx.run("INSERT INTO fiscal_provider_requests (id,clinic_id,request_key,request_kind,payload_hash,status,response_json,created_at,completed_at) VALUES (?,?,?,?,?,'succeeded',?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",[crypto.randomUUID(),current.clinicId,clean,kind,payloadHash,JSON.stringify(response)]);
    return response;
  });
}
async function createReceipt(tx,current,{operationId,invoiceId=null,receiptType,amountMinor,method,payload}){const id=crypto.randomUUID(),number=`L-${Date.now().toString(36).toUpperCase()}-${id.slice(0,6).toUpperCase()}`,rates={vat10:10/110,vat20:20/120},gross=Array.isArray(payload.items)?payload.items.reduce((sum,item)=>sum+Math.max(0,Number(item.total)||0),0):0,taxMinor=Array.isArray(payload.items)&&gross>0?Math.round(payload.items.reduce((sum,item)=>sum+Math.max(0,Number(item.total)||0)*(rates[item.taxCode]||0),0)*100*(amountMinor/Math.round(gross*100))):0;await tx.run("INSERT INTO fiscal_receipts (id,clinic_id,branch_id,invoice_id,finance_operation_id,receipt_type,status,provider_code,provider_receipt_id,fiscal_number,amount_minor,payment_method,tax_total_minor,payload_json,created_by_account_id,succeeded_at) VALUES (?,?,?,?,?,?,'succeeded','local',?,?,?,?,?,?,?,CURRENT_TIMESTAMP)",[id,current.clinicId,payload.branchId,invoiceId,operationId,receiptType,id,number,amountMinor,method,taxMinor,JSON.stringify(payload),current.accountId]);return{id,status:"succeeded",fiscalNumber:number,amount:money(amountMinor),taxAmount:money(taxMinor)};}

export async function initializeFiscalization(db){
  await db.exec(`
    CREATE TABLE IF NOT EXISTS fiscal_provider_requests (id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,request_key TEXT NOT NULL,request_kind TEXT NOT NULL,payload_hash TEXT NOT NULL,status TEXT NOT NULL CHECK(status IN ('pending','succeeded','failed')),response_json TEXT NOT NULL DEFAULT '{}',error_code TEXT,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,completed_at DATETIME,UNIQUE(clinic_id,request_key));
    CREATE TABLE IF NOT EXISTS fiscal_receipts (id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE RESTRICT,invoice_id INTEGER REFERENCES clinic_invoices(id) ON DELETE RESTRICT,finance_operation_id INTEGER NOT NULL REFERENCES clinic_finance_operations(id) ON DELETE RESTRICT,receipt_type TEXT NOT NULL CHECK(receipt_type IN ('sale','refund','advance','advance_refund')),status TEXT NOT NULL CHECK(status IN ('pending','succeeded','failed')),provider_code TEXT NOT NULL,provider_receipt_id TEXT,fiscal_number TEXT,amount_minor INTEGER NOT NULL CHECK(amount_minor>0),payment_method TEXT NOT NULL,tax_total_minor INTEGER NOT NULL DEFAULT 0,payload_json TEXT NOT NULL,created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,succeeded_at DATETIME,failed_at DATETIME,UNIQUE(clinic_id,finance_operation_id));
    CREATE TABLE IF NOT EXISTS billing_refunds (id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,original_payment_id INTEGER NOT NULL REFERENCES clinic_payments(id) ON DELETE RESTRICT,refund_payment_id INTEGER NOT NULL REFERENCES clinic_payments(id) ON DELETE RESTRICT,finance_operation_id INTEGER NOT NULL REFERENCES clinic_finance_operations(id) ON DELETE RESTRICT,amount_minor INTEGER NOT NULL CHECK(amount_minor>0),reason TEXT NOT NULL,created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(clinic_id,refund_payment_id));
    CREATE TABLE IF NOT EXISTS client_advance_entries (id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,branch_id INTEGER NOT NULL REFERENCES clinic_branches(id) ON DELETE RESTRICT,entry_type TEXT NOT NULL CHECK(entry_type IN ('received','applied','refunded')),amount_minor INTEGER NOT NULL CHECK(amount_minor!=0),invoice_id INTEGER REFERENCES clinic_invoices(id) ON DELETE RESTRICT,payment_id INTEGER REFERENCES clinic_payments(id) ON DELETE RESTRICT,finance_operation_id INTEGER NOT NULL REFERENCES clinic_finance_operations(id) ON DELETE RESTRICT,source_entry_id TEXT REFERENCES client_advance_entries(id) ON DELETE RESTRICT,note TEXT NOT NULL DEFAULT '',created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS idx_client_advances_balance ON client_advance_entries(clinic_id,client_id,created_at);
    CREATE TABLE IF NOT EXISTS cash_shift_reconciliations (id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,cash_shift_id INTEGER NOT NULL REFERENCES clinic_cash_shifts(id) ON DELETE RESTRICT,opening_minor INTEGER NOT NULL,expected_cash_minor INTEGER NOT NULL,counted_cash_minor INTEGER NOT NULL,difference_minor INTEGER NOT NULL,methods_json TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',created_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(clinic_id,cash_shift_id));
    CREATE TRIGGER IF NOT EXISTS trg_fiscal_receipts_no_update BEFORE UPDATE ON fiscal_receipts BEGIN SELECT RAISE(ABORT,'fiscal receipts are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_fiscal_receipts_no_delete BEFORE DELETE ON fiscal_receipts BEGIN SELECT RAISE(ABORT,'fiscal receipts are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_fiscal_requests_no_update BEFORE UPDATE ON fiscal_provider_requests BEGIN SELECT RAISE(ABORT,'fiscal provider requests are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_fiscal_requests_no_delete BEFORE DELETE ON fiscal_provider_requests BEGIN SELECT RAISE(ABORT,'fiscal provider requests are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_billing_refunds_no_update BEFORE UPDATE ON billing_refunds BEGIN SELECT RAISE(ABORT,'refunds are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_billing_refunds_no_delete BEFORE DELETE ON billing_refunds BEGIN SELECT RAISE(ABORT,'refunds are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_client_advances_no_update BEFORE UPDATE ON client_advance_entries BEGIN SELECT RAISE(ABORT,'advance entries are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_client_advances_no_delete BEFORE DELETE ON client_advance_entries BEGIN SELECT RAISE(ABORT,'advance entries are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_cash_reconciliation_no_update BEFORE UPDATE ON cash_shift_reconciliations BEGIN SELECT RAISE(ABORT,'cash reconciliations are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_cash_reconciliation_no_delete BEFORE DELETE ON cash_shift_reconciliations BEGIN SELECT RAISE(ABORT,'cash reconciliations are immutable'); END;
  `);
  const columns=await db.all("PRAGMA table_info(clinic_invoice_items)");if(!columns.some(row=>row.name==="tax_code"))await db.run("ALTER TABLE clinic_invoice_items ADD COLUMN tax_code TEXT NOT NULL DEFAULT 'none'");
  const shiftColumns=await db.all("PRAGMA table_info(clinic_cash_shifts)");if(!shiftColumns.some(row=>row.name==="difference_note"))await db.run("ALTER TABLE clinic_cash_shifts ADD COLUMN difference_note TEXT NOT NULL DEFAULT ''");
}

export async function processInvoicePayment(db,req,invoiceRow){
  const lockKey = `billing_invoice_${invoiceRow.id}`;
  const token = await acquireLock(lockKey, 5);
  if (!token) throw problem(429, "concurrent_payment_in_progress", "Счёт уже обрабатывается другой кассовой операцией. Пожалуйста, подождите.");

  try {
    const current=actor(req),amountMinor=cents(req.body.amount,"Сумма оплаты"),method=text(req.body.method,20),note=text(req.body.note);
    if(!METHODS.has(method))throw problem(400,"invalid_method","Выберите способ оплаты");
    const shift=(method==="cash"||req.body.cashShiftId)?await openShift(db,current,req.body.cashShiftId,invoiceRow.clinic_id):null;
    const items=await db.all("SELECT name,quantity,unit_price unitPrice,total,tax_code taxCode FROM clinic_invoice_items WHERE invoice_id=? ORDER BY id",[invoiceRow.id]);
    const payload={invoiceId:invoiceRow.id,branchId:invoiceRow.clinic_id,amountMinor,method,cashShiftId:shift?.id||null,note,items};
    const result=await idempotent(db,current,req.get("Idempotency-Key"),"payment",payload,async tx=>{
      const fresh=await tx.get("SELECT status,paid_amount,amount FROM clinic_invoices WHERE id=? AND subdomain=?",[invoiceRow.id,current.subdomain]);
      if(!fresh||["draft","cancelled","paid"].includes(fresh.status))throw problem(409,"invoice_unavailable","Счёт недоступен для оплаты");
      if(money(amountMinor)+Number(fresh.paid_amount)>Number(fresh.amount))throw problem(409,"invoice_overpayment","Сумма превышает остаток счёта");
      const payment=await tx.run("INSERT INTO clinic_payments (subdomain,clinic_id,invoice_id,payment_date,amount,method,operation_type,note,account_id,cash_shift_id) VALUES (?,?,?,CURRENT_TIMESTAMP,?,?,?,?,?,?)",[current.subdomain,invoiceRow.clinic_id,invoiceRow.id,money(amountMinor),method,"payment",note,current.accountId,shift?.id||null]);
      const paid=Number(fresh.paid_amount)+money(amountMinor);await tx.run("UPDATE clinic_invoices SET paid_amount=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[paid,paid>=Number(fresh.amount)?"paid":"partial",invoiceRow.id]);
      const operation=await tx.run("INSERT INTO clinic_finance_operations (clinic_id,branch_id,invoice_id,payment_id,cash_shift_id,operation_type,amount,method,note,account_id) VALUES (?,?,?,?,?,'payment',?,?,?,?)",[current.clinicId,invoiceRow.clinic_id,invoiceRow.id,payment.lastID,shift?.id||null,money(amountMinor),method,note,current.accountId]);
      const receipt=await createReceipt(tx,current,{operationId:operation.lastID,invoiceId:invoiceRow.id,receiptType:"sale",amountMinor,method,payload});return{paymentId:payment.lastID,receipt};
    });
    await audit(db,req,"payment","invoice",invoiceRow.id,{paymentId:result.paymentId,amount:money(amountMinor),method,receiptId:result.receipt.id});return result;
  } finally {
    await releaseLock(lockKey, token);
  }
}

export function registerFiscalizationRoutes({app,db,requirePermission}){
  app.get("/api/billing/fiscal/receipts",requirePermission("billing.payments.view"),route(async(req,res)=>{const items=await db.all(`SELECT r.id,r.invoice_id invoiceId,r.receipt_type receiptType,r.status,r.fiscal_number fiscalNumber,r.amount_minor/100.0 amount,r.payment_method paymentMethod,r.created_at createdAt,b.name branchName FROM fiscal_receipts r JOIN clinic_branches b ON b.id=r.branch_id WHERE r.clinic_id=? ORDER BY datetime(r.created_at) DESC LIMIT 200`,[req.currentUser.clinic_id]);res.json({items});}));
  app.get("/api/billing/advances",requirePermission("billing.advances.view"),route(async(req,res)=>{
    const rows=await db.all(`SELECT c.id clientId,c.full_name clientName,COALESCE(SUM(a.amount_minor),0)/100.0 balance,MAX(a.created_at) updatedAt FROM client_advance_entries a JOIN clients c ON c.id=a.client_id AND c.clinic_id=a.clinic_id WHERE a.clinic_id=? GROUP BY c.id HAVING SUM(a.amount_minor)!=0 ORDER BY c.full_name`,[req.currentUser.clinic_id]);
    const received=rows.length
      ? await db.all(`SELECT a.id,a.client_id clientId,a.branch_id branchId,b.name branchName,a.amount_minor/100.0 amount,COALESCE(p.method,'other') method,a.created_at createdAt FROM client_advance_entries a JOIN clinic_branches b ON b.id=a.branch_id LEFT JOIN clinic_payments p ON p.id=a.payment_id WHERE a.clinic_id=? AND a.entry_type='received' AND a.client_id IN (${rows.map(()=>"?").join(",")}) ORDER BY datetime(a.created_at) DESC`,[req.currentUser.clinic_id,...rows.map(r=>r.clientId)])
      : [];
    const byClient=new Map();
    for(const entry of received){
      const list=byClient.get(entry.clientId)||[];
      list.push({id:entry.id,branchId:entry.branchId,branchName:entry.branchName,amount:Number(entry.amount||0),method:entry.method,createdAt:entry.createdAt});
      byClient.set(entry.clientId,list);
    }
    res.json({items:rows.map(row=>({...row,balance:Number(row.balance||0),entries:byClient.get(row.clientId)||[]}))});
  }));
  app.post("/api/billing/advances",requirePermission("billing.advances.manage"),route(async(req,res)=>{
    const current=actor(req),clientRow=await client(db,current,req.body.clientId),branchRow=await branch(db,current,req.body.branchId),amountMinor=cents(req.body.amount,"Сумма аванса"),method=text(req.body.method,20),note=text(req.body.note);
    if(!METHODS.has(method))throw problem(400,"invalid_method","Выберите способ оплаты");
    const lockKey=`billing_advance_${clientRow.id}`;
    const token=await acquireLock(lockKey,5);
    if(!token)throw problem(429,"concurrent_advance_in_progress","Аванс клиента уже обрабатывается другой операцией. Пожалуйста, подождите.");
    try{
      const shift=method==="cash"?await openShift(db,current,req.body.cashShiftId,branchRow.id):null;
      const payload={clientId:clientRow.id,branchId:branchRow.id,amountMinor,method,cashShiftId:shift?.id||null,note};
      const result=await idempotent(db,current,req.get("Idempotency-Key"),"advance",payload,async tx=>{
        const payment=await tx.run("INSERT INTO clinic_payments (subdomain,clinic_id,invoice_id,payment_date,amount,method,operation_type,note,account_id,cash_shift_id) VALUES (?,?,NULL,CURRENT_TIMESTAMP,?,?,?,?,?,?)",[current.subdomain,branchRow.id,money(amountMinor),method,"advance",note,current.accountId,shift?.id||null]);
        const operation=await tx.run("INSERT INTO clinic_finance_operations (clinic_id,branch_id,invoice_id,payment_id,cash_shift_id,operation_type,amount,method,note,account_id) VALUES (?,?,NULL,?,?, 'advance',?,?,?,?)",[current.clinicId,branchRow.id,payment.lastID,shift?.id||null,money(amountMinor),method,note,current.accountId]);
        const entryId=crypto.randomUUID();
        await tx.run("INSERT INTO client_advance_entries (id,clinic_id,client_id,branch_id,entry_type,amount_minor,payment_id,finance_operation_id,note,created_by_account_id) VALUES (?,?,?,?,'received',?,?,?,?,?)",[entryId,current.clinicId,clientRow.id,branchRow.id,amountMinor,payment.lastID,operation.lastID,note,current.accountId]);
        const receipt=await createReceipt(tx,current,{operationId:operation.lastID,receiptType:"advance",amountMinor,method,payload:{...payload,clientName:clientRow.full_name}});
        return{advanceEntryId:entryId,paymentId:payment.lastID,receipt};
      });
      await audit(db,req,"receive","client_advance",result.advanceEntryId,{clientId:clientRow.id,amount:money(amountMinor),method});
      res.status(201).json(result);
    }finally{
      await releaseLock(lockKey,token);
    }
  }));
  app.post("/api/billing/advances/apply",requirePermission("billing.advances.manage"),route(async(req,res)=>{
    const current=actor(req),inv=await invoice(db,current,req.body.invoiceId),amountMinor=cents(req.body.amount,"Сумма применения");
    const lockKey=`billing_invoice_${inv.id}`;
    const token=await acquireLock(lockKey,5);
    if(!token)throw problem(429,"concurrent_payment_in_progress","Счёт уже обрабатывается другой кассовой операцией. Пожалуйста, подождите.");
    try{
      const payload={invoiceId:inv.id,clientId:inv.canonical_client_id,branchId:inv.clinic_id,amountMinor};
      const result=await idempotent(db,current,req.get("Idempotency-Key"),"advance_apply",payload,async tx=>{
        const fresh=await tx.get("SELECT id,clinic_id,canonical_client_id,status,paid_amount,amount FROM clinic_invoices WHERE id=? AND subdomain=?",[inv.id,current.subdomain]);
        if(!fresh||["draft","cancelled","paid"].includes(fresh.status))throw problem(409,"invoice_unavailable","Счёт недоступен для оплаты");
        const available=Number((await tx.get("SELECT COALESCE(SUM(amount_minor),0) balance FROM client_advance_entries WHERE clinic_id=? AND client_id=?",[current.clinicId,fresh.canonical_client_id])).balance);
        if(amountMinor>available)throw problem(409,"advance_insufficient","Недостаточно аванса");
        if(money(amountMinor)+Number(fresh.paid_amount)>Number(fresh.amount))throw problem(409,"invoice_overpayment","Сумма превышает остаток счёта");
        const payment=await tx.run("INSERT INTO clinic_payments (subdomain,clinic_id,invoice_id,payment_date,amount,method,operation_type,note,account_id) VALUES (?,?,?,CURRENT_TIMESTAMP,?,'advance','payment','Оплата авансом',?)",[current.subdomain,fresh.clinic_id,fresh.id,money(amountMinor),current.accountId]);
        const paid=Number(fresh.paid_amount)+money(amountMinor);
        await tx.run("UPDATE clinic_invoices SET paid_amount=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[paid,paid>=Number(fresh.amount)?"paid":"partial",fresh.id]);
        const operation=await tx.run("INSERT INTO clinic_finance_operations (clinic_id,branch_id,invoice_id,payment_id,operation_type,amount,method,note,account_id) VALUES (?,?,?,?,'payment',?,'advance','Оплата авансом',?)",[current.clinicId,fresh.clinic_id,fresh.id,payment.lastID,money(amountMinor),current.accountId]);
        const entryId=crypto.randomUUID();
        await tx.run("INSERT INTO client_advance_entries (id,clinic_id,client_id,branch_id,entry_type,amount_minor,invoice_id,payment_id,finance_operation_id,note,created_by_account_id) VALUES (?,?,?,?,'applied',?,?,?,?,?,?)",[entryId,current.clinicId,fresh.canonical_client_id,fresh.clinic_id,-amountMinor,fresh.id,payment.lastID,operation.lastID,"Оплата авансом",current.accountId]);
        const receipt=await createReceipt(tx,current,{operationId:operation.lastID,invoiceId:fresh.id,receiptType:"sale",amountMinor,method:"advance",payload});
        return{advanceEntryId:entryId,paymentId:payment.lastID,receipt};
      });
      await audit(db,req,"apply","client_advance",result.advanceEntryId,{invoiceId:inv.id,amount:money(amountMinor)});
      res.status(201).json(result);
    }finally{
      await releaseLock(lockKey,token);
    }
  }));
  app.post("/api/billing/advances/:id/refund",requirePermission("billing.advances.manage"),route(async(req,res)=>{
    const current=actor(req),source=await db.get("SELECT * FROM client_advance_entries WHERE id=? AND clinic_id=? AND entry_type='received'",[String(req.params.id),current.clinicId]);
    if(!source)throw problem(404,"advance_not_found","Исходный аванс не найден");
    const amountMinor=cents(req.body.amount,"Сумма возврата"),reason=text(req.body.reason);
    if(!reason)throw problem(400,"refund_reason_required","Укажите причину возврата");
    const lockKey=`billing_advance_${source.client_id}`;
    const token=await acquireLock(lockKey,5);
    if(!token)throw problem(429,"concurrent_advance_in_progress","Аванс клиента уже обрабатывается другой операцией. Пожалуйста, подождите.");
    try{
      const originalPayment=await db.get("SELECT method FROM clinic_payments WHERE id=? AND subdomain=?",[source.payment_id,current.subdomain]),method=originalPayment?.method;
      if(!METHODS.has(method))throw problem(409,"advance_payment_missing","Исходная оплата аванса недоступна");
      const shift=method==="cash"?await openShift(db,current,req.body.cashShiftId,source.branch_id):null;
      const payload={sourceEntryId:source.id,clientId:source.client_id,branchId:source.branch_id,amountMinor,method,cashShiftId:shift?.id||null,reason};
      const result=await idempotent(db,current,req.get("Idempotency-Key"),"advance_refund",payload,async tx=>{
        const balance=Number((await tx.get("SELECT COALESCE(SUM(amount_minor),0) balance FROM client_advance_entries WHERE clinic_id=? AND client_id=?",[current.clinicId,source.client_id])).balance);
        if(amountMinor>balance)throw problem(409,"advance_insufficient","Сумма превышает доступный остаток аванса");
        const payment=await tx.run("INSERT INTO clinic_payments (subdomain,clinic_id,invoice_id,payment_date,amount,method,operation_type,note,account_id,cash_shift_id) VALUES (?,?,NULL,CURRENT_TIMESTAMP,?,?,?,?,?,?)",[current.subdomain,source.branch_id,-money(amountMinor),method,"refund",reason,current.accountId,shift?.id||null]);
        const operation=await tx.run("INSERT INTO clinic_finance_operations (clinic_id,branch_id,payment_id,cash_shift_id,operation_type,amount,method,note,account_id) VALUES (?,?,?,?,'refund',?,?,?,?)",[current.clinicId,source.branch_id,payment.lastID,shift?.id||null,-money(amountMinor),method,reason,current.accountId]);
        const entryId=crypto.randomUUID();
        await tx.run("INSERT INTO client_advance_entries (id,clinic_id,client_id,branch_id,entry_type,amount_minor,payment_id,finance_operation_id,source_entry_id,note,created_by_account_id) VALUES (?,?,?,?,'refunded',?,?,?,?,?,?)",[entryId,current.clinicId,source.client_id,source.branch_id,-amountMinor,payment.lastID,operation.lastID,source.id,reason,current.accountId]);
        const receipt=await createReceipt(tx,current,{operationId:operation.lastID,receiptType:"advance_refund",amountMinor,method,payload});
        return{advanceEntryId:entryId,paymentId:payment.lastID,receipt};
      });
      await audit(db,req,"refund","client_advance",source.id,{refundEntryId:result.advanceEntryId,amount:money(amountMinor)});
      res.status(201).json(result);
    }finally{
      await releaseLock(lockKey,token);
    }
  }));
  app.post("/api/billing/payments/:id/refunds",requirePermission("billing.payments.refund"),route(async(req,res)=>{
    const current=actor(req),original=await db.get(`SELECT p.*,i.canonical_client_id client_id,i.status invoice_status FROM clinic_payments p JOIN clinic_invoices i ON i.id=p.invoice_id AND i.subdomain=p.subdomain WHERE p.id=? AND p.subdomain=? AND p.operation_type IN ('payment') AND p.amount>0`,[Number(req.params.id),current.subdomain]);
    if(!original)throw problem(404,"payment_not_found","Исходная оплата не найдена");
    const amountMinor=cents(req.body.amount,"Сумма возврата"),reason=text(req.body.reason);
    if(!reason)throw problem(400,"refund_reason_required","Укажите причину возврата");
    const lockKey=`billing_invoice_${original.invoice_id}`;
    const token=await acquireLock(lockKey,5);
    if(!token)throw problem(429,"concurrent_payment_in_progress","Счёт уже обрабатывается другой кассовой операцией. Пожалуйста, подождите.");
    try{
      const method=original.method,shift=method==="cash"?await openShift(db,current,req.body.cashShiftId,original.clinic_id):null;
      const payload={originalPaymentId:original.id,invoiceId:original.invoice_id,branchId:original.clinic_id,amountMinor,method,cashShiftId:shift?.id||null,reason};
      const result=await idempotent(db,current,req.get("Idempotency-Key"),"refund",payload,async tx=>{
        const refunded=Number((await tx.get("SELECT COALESCE(SUM(amount_minor),0) total FROM billing_refunds WHERE clinic_id=? AND original_payment_id=?",[current.clinicId,original.id])).total);
        if(amountMinor>Math.round(Number(original.amount)*100)-refunded)throw problem(409,"refund_exceeds_payment","Сумма превышает доступный остаток исходной оплаты");
        const payment=await tx.run("INSERT INTO clinic_payments (subdomain,clinic_id,invoice_id,payment_date,amount,method,operation_type,note,account_id,cash_shift_id) VALUES (?,?,?,CURRENT_TIMESTAMP,?,?,?,?,?,?)",[current.subdomain,original.clinic_id,original.invoice_id,-money(amountMinor),method,"refund",reason,current.accountId,shift?.id||null]);
        const inv=await tx.get("SELECT paid_amount,amount FROM clinic_invoices WHERE id=?",[original.invoice_id]),paid=Math.max(0,Math.round((Number(inv.paid_amount)-money(amountMinor))*100)/100);
        await tx.run("UPDATE clinic_invoices SET paid_amount=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[paid,paid>0?"partial":"open",original.invoice_id]);
        const operation=await tx.run("INSERT INTO clinic_finance_operations (clinic_id,branch_id,invoice_id,payment_id,cash_shift_id,operation_type,amount,method,note,account_id) VALUES (?,?,?,?,?,'refund',?,?,?,?)",[current.clinicId,original.clinic_id,original.invoice_id,payment.lastID,shift?.id||null,-money(amountMinor),method,reason,current.accountId]);
        const refundId=crypto.randomUUID();
        await tx.run("INSERT INTO billing_refunds (id,clinic_id,original_payment_id,refund_payment_id,finance_operation_id,amount_minor,reason,created_by_account_id) VALUES (?,?,?,?,?,?,?,?)",[refundId,current.clinicId,original.id,payment.lastID,operation.lastID,amountMinor,reason,current.accountId]);
        if(method==="advance"&&original.client_id){
          await tx.run("INSERT INTO client_advance_entries (id,clinic_id,client_id,branch_id,entry_type,amount_minor,invoice_id,payment_id,finance_operation_id,note,created_by_account_id) VALUES (?,?,?,?,'received',?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,original.client_id,original.clinic_id,amountMinor,original.invoice_id,payment.lastID,operation.lastID,`Возврат на аванс: ${reason}`,current.accountId]);
        }
        const receipt=await createReceipt(tx,current,{operationId:operation.lastID,invoiceId:original.invoice_id,receiptType:"refund",amountMinor,method,payload});
        return{refundId,paymentId:payment.lastID,receipt};
      });
      await audit(db,req,"refund","payment",original.id,{refundId:result.refundId,amount:money(amountMinor),method});
      res.status(201).json(result);
    }finally{
      await releaseLock(lockKey,token);
    }
  }));
  app.post("/api/billing/cash-shifts/:id/adjustments",requirePermission("billing.cash.view"),route(async(req,res)=>{const current=actor(req),type=req.body.type==="deposit"?"deposit":req.body.type==="withdraw"?"withdraw":null;if(!type)throw problem(400,"invalid_adjustment","Выберите внесение или изъятие");const permission=type==="deposit"?"billing.cash.deposit":"billing.cash.withdraw";if(!req.currentUser.permissions.includes(permission))throw problem(403,"forbidden","Недостаточно прав для этой кассовой операции");const shift=await db.get("SELECT * FROM clinic_cash_shifts WHERE id=? AND clinic_id=? AND status='open'",[Number(req.params.id),current.clinicId]);if(!shift)throw problem(404,"cash_shift_not_found","Открытая смена не найдена");const amountMinor=cents(req.body.amount,"Сумма"),note=text(req.body.note);if(!note)throw problem(400,"adjustment_note_required","Укажите основание операции");const signed=type==="deposit"?amountMinor:-amountMinor;const operation=await db.run("INSERT INTO clinic_finance_operations (clinic_id,branch_id,cash_shift_id,operation_type,amount,method,note,account_id) VALUES (?,?,?,'adjustment',?,'cash',?,?)",[current.clinicId,shift.branch_id,shift.id,money(signed),note,current.accountId]);await audit(db,req,type,"cash_shift",shift.id,{operationId:operation.lastID,amount:money(amountMinor)});res.status(201).json({operationId:operation.lastID});}));
  app.get("/api/billing/cash-shifts/:id/reconciliation",requirePermission("billing.cash.view"),route(async(req,res)=>{const current=actor(req),ownOnly=!req.currentUser.permissions.includes("billing.cash.view_all_shifts"),shift=await db.get(`SELECT * FROM clinic_cash_shifts WHERE id=? AND clinic_id=? ${ownOnly?"AND opened_by_account_id=?":""}`,ownOnly?[Number(req.params.id),current.clinicId,current.accountId]:[Number(req.params.id),current.clinicId]);if(!shift)throw problem(404,"cash_shift_not_found","Кассовая смена не найдена");const methods=await db.all("SELECT method,ROUND(SUM(amount),2) amount FROM clinic_finance_operations WHERE cash_shift_id=? GROUP BY method ORDER BY method",[shift.id]),cash=methods.find(row=>row.method==="cash")?.amount||0,snapshot=await db.get("SELECT expected_cash_minor/100.0 expectedCash,counted_cash_minor/100.0 countedCash,difference_minor/100.0 difference,methods_json methodsJson,note,created_at createdAt FROM cash_shift_reconciliations WHERE clinic_id=? AND cash_shift_id=?",[current.clinicId,shift.id]);res.json({shiftId:shift.id,status:shift.status,openingBalance:Number(shift.opening_balance),expectedCash:Math.round((Number(shift.opening_balance)+Number(cash))*100)/100,methods:methods.map(row=>({...row,amount:Number(row.amount)})),snapshot:snapshot?{...snapshot,methods:JSON.parse(snapshot.methodsJson),methodsJson:undefined}:null});}));
}
