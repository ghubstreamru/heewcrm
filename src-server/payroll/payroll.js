import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";

const RULE_BASES=new Set(["service","product","category","profit"]);
const SELECTOR_TYPES=new Set(["all","service","product","service_group","inventory_category"]);
function problem(status,code,message){return Object.assign(new Error(message),{status,code});}
function route(handler){return async(req,res,next)=>{try{await handler(req,res);}catch(error){if(error?.status&&error?.code)return res.status(error.status).json({error:error.message,code:error.code});next(error);}};}
function actor(req){return{clinicId:req.currentUser.clinic_id,accountId:req.currentUser.account_id,membershipId:req.currentUser.id,subdomain:req.currentUser.subdomain};}
function integer(value,label,{min=0,max=1000000000}={}){const result=Number(value);if(!Number.isInteger(result)||result<min||result>max)throw problem(400,"invalid_input",`${label}: некорректное значение`);return result;}
function money(value,label){const result=Number(value);if(!Number.isFinite(result)||result<0||result>100000000)throw problem(400,"invalid_input",`${label}: некорректная сумма`);return Math.round(result*100);}
function requiredText(value,label,limit=1000){const result=String(value||"").trim();if(!result)throw problem(400,"invalid_input",`${label}: заполните поле`);return result.slice(0,limit);}
function iso(value,label){const date=new Date(value);if(!Number.isFinite(date.getTime()))throw problem(400,"invalid_input",`${label}: некорректная дата`);return date.toISOString();}
function dateOnly(value,label){const result=String(value||"");if(!/^\d{4}-\d{2}-\d{2}$/.test(result)||!Number.isFinite(new Date(`${result}T00:00:00Z`).getTime()))throw problem(400,"invalid_input",`${label}: некорректная дата`);return result;}
function json(value,fallback){try{return JSON.parse(value||"");}catch{return fallback;}}
async function audit(db,req,action,entityType,entityId,payload={}){const a=actor(req);await db.run("INSERT INTO audit_log (clinic_id,account_id,membership_id,action,entity_type,entity_id,payload) VALUES (?,?,?,?,?,?,?)",[a.clinicId,a.accountId,a.membershipId,action,entityType,String(entityId),JSON.stringify(payload)]);}
async function staff(db,current,membershipId){const row=await db.get("SELECT m.id,m.role,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.id=? AND m.clinic_id=? AND m.role!='client' AND m.is_banned=0 AND a.is_banned=0",[integer(membershipId,"Сотрудник",{min:1}),current.clinicId]);if(!row)throw problem(404,"staff_not_found","Активный сотрудник не найден");return row;}
async function runRow(db,current,id){const run=await db.get("SELECT * FROM payroll_runs WHERE id=? AND clinic_id=?",[String(id),current.clinicId]);if(!run)throw problem(404,"payroll_run_not_found","Расчёт не найден");return run;}

export async function initializePayroll(db){
  await db.exec(`
    CREATE TABLE IF NOT EXISTS payroll_rate_versions (
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      version INTEGER NOT NULL,effective_from DATETIME NOT NULL,effective_to DATETIME,hourly_rate_minor INTEGER NOT NULL DEFAULT 0 CHECK(hourly_rate_minor>=0),shift_rate_minor INTEGER NOT NULL DEFAULT 0 CHECK(shift_rate_minor>=0),
      night_start TEXT NOT NULL DEFAULT '22:00',night_end TEXT NOT NULL DEFAULT '06:00',night_multiplier_bps INTEGER NOT NULL DEFAULT 10000 CHECK(night_multiplier_bps BETWEEN 0 AND 100000),holiday_multiplier_bps INTEGER NOT NULL DEFAULT 10000 CHECK(holiday_multiplier_bps BETWEEN 0 AND 100000),
      created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(clinic_id,membership_id,version)
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_rates_effective ON payroll_rate_versions(clinic_id,membership_id,effective_from,effective_to);
    CREATE TABLE IF NOT EXISTS payroll_commission_rule_versions (
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      version INTEGER NOT NULL,basis TEXT NOT NULL CHECK(basis IN ('service','product','category','profit')),selector_type TEXT NOT NULL CHECK(selector_type IN ('all','service','product','service_group','inventory_category')),selector_value TEXT NOT NULL DEFAULT '',rate_bps INTEGER NOT NULL CHECK(rate_bps BETWEEN 0 AND 10000),
      effective_from DATETIME NOT NULL,effective_to DATETIME,created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(clinic_id,membership_id,version)
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_rules_effective ON payroll_commission_rule_versions(clinic_id,membership_id,effective_from,effective_to);
    CREATE TABLE IF NOT EXISTS payroll_holidays (
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,holiday_date DATE NOT NULL,name TEXT NOT NULL,created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(clinic_id,holiday_date)
    );
    CREATE TABLE IF NOT EXISTS payroll_invoice_item_attributions (
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,invoice_id INTEGER NOT NULL REFERENCES clinic_invoices(id) ON DELETE RESTRICT,invoice_item_id INTEGER NOT NULL REFERENCES clinic_invoice_items(id) ON DELETE RESTRICT,
      membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,share_bps INTEGER NOT NULL CHECK(share_bps BETWEEN 1 AND 10000),created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,UNIQUE(clinic_id,invoice_item_id,membership_id)
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_attribution_invoice ON payroll_invoice_item_attributions(clinic_id,invoice_id,invoice_item_id);
    CREATE TABLE IF NOT EXISTS payroll_runs (
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,period_start DATETIME NOT NULL,period_end DATETIME NOT NULL,status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved','locked')),
      snapshot_json TEXT NOT NULL,snapshot_hash TEXT NOT NULL,total_minor INTEGER NOT NULL DEFAULT 0,created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,approved_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,locked_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,approved_at DATETIME,locked_at DATETIME
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_runs_period ON payroll_runs(clinic_id,period_start,period_end,status);
    CREATE TABLE IF NOT EXISTS payroll_run_employees (
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE RESTRICT,membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      employee_name_snapshot TEXT NOT NULL,shift_minor INTEGER NOT NULL DEFAULT 0,commission_minor INTEGER NOT NULL DEFAULT 0,subtotal_minor INTEGER NOT NULL DEFAULT 0,detail_json TEXT NOT NULL,
      UNIQUE(clinic_id,run_id,membership_id)
    );
    CREATE TABLE IF NOT EXISTS payroll_adjustments (
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT,run_id TEXT NOT NULL REFERENCES payroll_runs(id) ON DELETE RESTRICT,membership_id INTEGER NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
      amount_minor INTEGER NOT NULL CHECK(amount_minor!=0),reason TEXT NOT NULL,created_by_membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_payroll_adjustments_run ON payroll_adjustments(clinic_id,run_id,membership_id,created_at);
    CREATE TRIGGER IF NOT EXISTS trg_payroll_rates_no_update BEFORE UPDATE ON payroll_rate_versions BEGIN SELECT RAISE(ABORT,'payroll rate versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payroll_rates_no_delete BEFORE DELETE ON payroll_rate_versions BEGIN SELECT RAISE(ABORT,'payroll rate versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payroll_rules_no_update BEFORE UPDATE ON payroll_commission_rule_versions BEGIN SELECT RAISE(ABORT,'payroll commission versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payroll_rules_no_delete BEFORE DELETE ON payroll_commission_rule_versions BEGIN SELECT RAISE(ABORT,'payroll commission versions are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payroll_run_employees_no_update BEFORE UPDATE ON payroll_run_employees BEGIN SELECT RAISE(ABORT,'payroll employee snapshots are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payroll_run_employees_no_delete BEFORE DELETE ON payroll_run_employees BEGIN SELECT RAISE(ABORT,'payroll employee snapshots are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payroll_adjustments_no_update BEFORE UPDATE ON payroll_adjustments BEGIN SELECT RAISE(ABORT,'payroll adjustments are immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payroll_adjustments_no_delete BEFORE DELETE ON payroll_adjustments BEGIN SELECT RAISE(ABORT,'payroll adjustments are immutable'); END;
    DROP TRIGGER IF EXISTS trg_payroll_runs_guard;
    CREATE TRIGGER trg_payroll_runs_guard BEFORE UPDATE ON payroll_runs WHEN
      NEW.id!=OLD.id OR NEW.clinic_id!=OLD.clinic_id OR NEW.period_start!=OLD.period_start OR NEW.period_end!=OLD.period_end OR NEW.snapshot_json!=OLD.snapshot_json OR NEW.snapshot_hash!=OLD.snapshot_hash OR NEW.total_minor!=OLD.total_minor
      OR NOT ((OLD.status='draft' AND NEW.status='approved') OR (OLD.status='approved' AND NEW.status='locked'))
      BEGIN SELECT RAISE(ABORT,'payroll run transition is immutable'); END;
    CREATE TRIGGER IF NOT EXISTS trg_payroll_runs_no_delete BEFORE DELETE ON payroll_runs BEGIN SELECT RAISE(ABORT,'payroll runs are immutable'); END;
  `);
}

function localParts(date,timeZone){const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date).filter(p=>p.type!=="literal").map(p=>[p.type,p.value]));return{date:`${parts.year}-${parts.month}-${parts.day}`,minutes:Number(parts.hour)*60+Number(parts.minute)};}
function clockMinutes(value){const [h,m]=String(value).split(":").map(Number);return h*60+m;}
function inNight(minutes,start,end){return start<end?minutes>=start&&minutes<end:minutes>=start||minutes<end;}
function pickEffective(rows, at) {
  const time = new Date(at).getTime();
  return (
    rows
      .filter(
        (row) =>
          new Date(row.effective_from).getTime() <= time &&
          (!row.effective_to || time < new Date(row.effective_to).getTime()),
      )
      .sort(
        (a, b) =>
          new Date(b.effective_from) - new Date(a.effective_from) ||
          Number(b.version) - Number(a.version),
      )[0] || null
  );
}
function calculateShift(interval, rate, holidays, timeZone, start, end) {
  const from = Math.max(new Date(interval.starts_at).getTime(), start.getTime());
  const to = Math.min(new Date(interval.ends_at).getTime(), end.getTime());
  if (to <= from) return null;
  let weightedMinutes = 0;
  const nightStart = clockMinutes(rate.night_start);
  const nightEnd = clockMinutes(rate.night_end);
  for (let cursor = from; cursor < to; ) {
    const next = Math.min(to, cursor + 15 * 60000);
    const parts = localParts(new Date(cursor), timeZone);
    let multiplier = 1;
    if (inNight(parts.minutes, nightStart, nightEnd)) {
      multiplier *= Number(rate.night_multiplier_bps) / 10000;
    }
    if (holidays.has(parts.date)) {
      multiplier *= Number(rate.holiday_multiplier_bps) / 10000;
    }
    weightedMinutes += ((next - cursor) / 60000) * multiplier;
    cursor = next;
  }
  const amount = Math.round(
    Number(rate.shift_rate_minor) + (Number(rate.hourly_rate_minor) * weightedMinutes) / 60,
  );
  return {
    intervalId: interval.id,
    startsAt: new Date(from).toISOString(),
    endsAt: new Date(to).toISOString(),
    hours: (to - from) / 3600000,
    weightedHours: weightedMinutes / 60,
    rateVersionId: rate.id,
    amountMinor: amount,
  };
}
function selectorMatches(rule, item) {
  if (rule.selector_type === "all") {
    if (rule.basis === "service") return item.item_type === "service";
    if (rule.basis === "product") return item.item_type === "product";
    if (rule.basis === "profit") return item.item_type === "service" || item.item_type === "product";
    return false;
  }
  if (rule.selector_type === "service") {
    return item.item_type === "service" && String(item.reference_id) === rule.selector_value;
  }
  if (rule.selector_type === "product") {
    return item.item_type === "product" && String(item.reference_id) === rule.selector_value;
  }
  if (rule.selector_type === "service_group") {
    return item.item_type === "service" && String(item.service_group || "") === rule.selector_value;
  }
  if (rule.selector_type === "inventory_category") {
    return (
      item.item_type === "product" &&
      String(item.inventory_category_id || "") === rule.selector_value
    );
  }
  return false;
}
function pickRule(rules, item, at) {
  const matches = rules.filter((rule) => pickEffective([rule], at) && selectorMatches(rule, item));
  const weight = { service: 5, product: 5, service_group: 4, inventory_category: 4, all: 1 };
  return (
    matches.sort(
      (a, b) =>
        (weight[b.selector_type] || 0) - (weight[a.selector_type] || 0) ||
        new Date(b.effective_from) - new Date(a.effective_from) ||
        Number(b.version) - Number(a.version),
    )[0] || null
  );
}

async function calculateRun(db,current,start,end,membershipIds){
  const clinic=await db.get("SELECT timezone FROM clinics WHERE id=?",[current.clinicId]),timeZone=clinic?.timezone||"Europe/Moscow";
  const params=[current.clinicId];let memberClause="";if(membershipIds.length){memberClause=` AND m.id IN (${membershipIds.map(()=>"?").join(",")})`;params.push(...membershipIds);}
  const members=await db.all(`SELECT m.id,a.name FROM memberships m JOIN accounts a ON a.id=m.account_id WHERE m.clinic_id=? AND m.role!='client' AND m.is_banned=0 AND a.is_banned=0${memberClause} ORDER BY a.name`,params);
  const [rates,rules,holidayRows,intervals,items,attributions]=await Promise.all([
    db.all("SELECT * FROM payroll_rate_versions WHERE clinic_id=? AND datetime(effective_from)<datetime(?) AND (effective_to IS NULL OR datetime(effective_to)>datetime(?))",[current.clinicId,end.toISOString(),start.toISOString()]),
    db.all("SELECT * FROM payroll_commission_rule_versions WHERE clinic_id=? AND datetime(effective_from)<datetime(?) AND (effective_to IS NULL OR datetime(effective_to)>datetime(?))",[current.clinicId,end.toISOString(),start.toISOString()]),
    db.all("SELECT holiday_date FROM payroll_holidays WHERE clinic_id=?",[current.clinicId]),
    db.all("SELECT * FROM doctor_schedule_intervals WHERE clinic_id=? AND interval_type IN ('work','on_call') AND datetime(starts_at)<datetime(?) AND datetime(ends_at)>datetime(?)",[current.clinicId,end.toISOString(),start.toISOString()]),
    db.all(`SELECT ii.*,i.invoice_date,i.status invoice_status,i.doctor_membership_id,i.amount invoice_amount,
      COALESCE((SELECT SUM(CASE WHEN operation_type IN ('payment','advance','refund') THEN amount ELSE 0 END) FROM clinic_finance_operations o WHERE o.clinic_id=? AND o.invoice_id=i.id AND datetime(o.created_at)>=datetime(?) AND datetime(o.created_at)<datetime(?)),0) period_paid,
      COALESCE((SELECT SUM(CASE WHEN x.item_type NOT IN ('discount') AND x.total>0 THEN x.total ELSE 0 END) FROM clinic_invoice_items x WHERE x.invoice_id=i.id),0) positive_total,
      s.service_group,inv.category_id inventory_category_id,COALESCE(occ.cost_amount,0) cost_amount,COALESCE(cons.status,'') consumption_status
      FROM clinic_invoice_items ii JOIN clinic_invoices i ON i.id=ii.invoice_id AND i.subdomain=?
      LEFT JOIN clinic_services s ON s.id=ii.reference_id AND s.clinic_id=? AND ii.item_type='service'
      LEFT JOIN inventory_items inv ON CAST(inv.id AS TEXT)=CAST(ii.reference_id AS TEXT) AND inv.clinic_id=? AND ii.item_type='product'
      LEFT JOIN inventory_service_consumption_occurrences occ ON occ.invoice_item_id=ii.id AND occ.clinic_id=?
      LEFT JOIN inventory_service_consumptions cons ON cons.id=occ.consumption_id AND cons.clinic_id=occ.clinic_id
      WHERE i.status!='cancelled' AND ii.total>0`,[current.clinicId,start.toISOString(),end.toISOString(),current.subdomain,current.clinicId,current.clinicId,current.clinicId]),
    db.all("SELECT * FROM payroll_invoice_item_attributions WHERE clinic_id=?",[current.clinicId]),
  ]);
  const holidays=new Set(holidayRows.map(row=>row.holiday_date));
  const results=[];
  for(const member of members){
    const memberRates=rates.filter(row=>Number(row.membership_id)===Number(member.id)),memberRules=rules.filter(row=>Number(row.membership_id)===Number(member.id));
    const shiftDetails=[];for(const interval of intervals.filter(row=>Number(row.doctor_membership_id)===Number(member.id))){const rate=pickEffective(memberRates,interval.starts_at);if(rate){const detail=calculateShift(interval,rate,holidays,timeZone,start,end);if(detail)shiftDetails.push(detail);}}
    const commissionDetails=[];
    for(const item of items){const explicit=attributions.filter(row=>Number(row.invoice_item_id)===Number(item.id));let share=explicit.find(row=>Number(row.membership_id)===Number(member.id))?.share_bps||0;if(!explicit.length&&Number(item.doctor_membership_id)===Number(member.id)&&item.item_type==="service")share=10000;if(!share||Number(item.period_paid)<=0||Number(item.positive_total)<=0)continue;const rule=pickRule(memberRules,item,item.invoice_date);if(!rule)continue;const paidLineMinor=Math.round(Number(item.total)*100*Number(item.period_paid)/Number(item.positive_total));let basisMinor=paidLineMinor;if(rule.basis==="profit"){if(item.consumption_status!=="posted")continue;const costShare=Math.round(Number(item.cost_amount)*100*Math.min(1,Number(item.period_paid)/Math.max(Number(item.invoice_amount),0.01)));basisMinor=Math.max(0,paidLineMinor-costShare);}const amountMinor=Math.round(basisMinor*Number(share)/10000*Number(rule.rate_bps)/10000);if(amountMinor)commissionDetails.push({invoiceId:item.invoice_id,invoiceItemId:item.id,itemName:item.name,itemType:item.item_type,shareBps:Number(share),ruleVersionId:rule.id,basis:rule.basis,basisMinor,amountMinor});}
    const shiftMinor=shiftDetails.reduce((sum,row)=>sum+row.amountMinor,0),commissionMinor=commissionDetails.reduce((sum,row)=>sum+row.amountMinor,0);
    results.push({membershipId:Number(member.id),employeeName:member.name,shiftMinor,commissionMinor,subtotalMinor:shiftMinor+commissionMinor,detail:{shiftDetails,commissionDetails}});
  }
  return{version:1,timeZone,periodStart:start.toISOString(),periodEnd:end.toISOString(),employees:results};
}

function optionalMultiplier(value, label, fallback = 1) {
  const raw = value === undefined || value === null || value === "" ? fallback : Number(value);
  if (!Number.isFinite(raw)) throw problem(400, "invalid_input", `${label}: некорректное значение`);
  return integer(Math.round(raw * 10000), label, { min: 0, max: 100000 });
}

async function detail(db, current, runId, { self = false } = {}) {
  const run = await runRow(db, current, runId);
  if (self && run.status === "draft") {
    throw problem(404, "payroll_run_not_found", "Расчёт не найден");
  }
  const params = [current.clinicId, run.id];
  let filter = "";
  if (self) {
    filter = " AND e.membership_id=?";
    params.push(current.membershipId);
  }
  const employees = await db.all(
    `SELECT e.*,
      COALESCE((SELECT SUM(amount_minor) FROM payroll_adjustments a WHERE a.clinic_id=e.clinic_id AND a.run_id=e.run_id AND a.membership_id=e.membership_id),0) adjustment_minor
     FROM payroll_run_employees e
     WHERE e.clinic_id=? AND e.run_id=?${filter}
     ORDER BY e.employee_name_snapshot`,
    params,
  );
  if (self && employees.length === 0) {
    throw problem(404, "payroll_run_not_found", "Расчёт не найден");
  }
  const adjustments = await db.all(
    `SELECT a.id,a.membership_id,a.amount_minor,a.reason,a.created_at,ac.name created_by
     FROM payroll_adjustments a
     LEFT JOIN memberships m ON m.id=a.created_by_membership_id
     LEFT JOIN accounts ac ON ac.id=m.account_id
     WHERE a.clinic_id=? AND a.run_id=?${self ? " AND a.membership_id=?" : ""}
     ORDER BY a.created_at`,
    params,
  );
  const payableMinor = employees.reduce(
    (sum, row) => sum + Number(row.subtotal_minor) + Number(row.adjustment_minor),
    0,
  );
  return {
    run: {
      id: run.id,
      periodStart: run.period_start,
      periodEnd: run.period_end,
      status: run.status,
      total: payableMinor / 100,
      createdAt: run.created_at,
      approvedAt: run.approved_at,
      lockedAt: run.locked_at,
    },
    employees: employees.map((row) => ({
      membershipId: Number(row.membership_id),
      employeeName: row.employee_name_snapshot,
      shift: Number(row.shift_minor) / 100,
      commission: Number(row.commission_minor) / 100,
      subtotal: Number(row.subtotal_minor) / 100,
      adjustment: Number(row.adjustment_minor) / 100,
      total: (Number(row.subtotal_minor) + Number(row.adjustment_minor)) / 100,
      detail: json(row.detail_json, {}),
    })),
    adjustments: adjustments.map((row) => ({
      ...row,
      membershipId: Number(row.membership_id),
      amount: Number(row.amount_minor) / 100,
    })),
  };
}

export function registerPayrollRoutes({ app, db, requirePermission }) {
  app.get(
    "/api/payroll/context",
    ...requirePermission("payroll.view"),
    route(async (req, res) => {
      const current = actor(req);
      const [
        clinicRow,
        staffRows,
        rates,
        rules,
        holidays,
        invoices,
        runs,
        services,
        inventoryItems,
        legacyProducts,
        categories,
        attributions,
      ] = await Promise.all([
        db.get("SELECT timezone FROM clinics WHERE id=?", [current.clinicId]),
        db.all(
          `SELECT m.id,a.name,m.role,
            COALESCE((SELECT cr.name FROM membership_role_assignments mra JOIN clinic_roles cr ON cr.id=mra.role_id WHERE mra.membership_id=m.id ORDER BY cr.is_system DESC, cr.id LIMIT 1), '') role_label,
            (CASE WHEN m.is_banned=0 AND a.is_banned=0 THEN 1 ELSE 0 END) active
           FROM memberships m
           JOIN accounts a ON a.id=m.account_id
           WHERE m.clinic_id=? AND m.role!='client'
           ORDER BY a.name`,
          [current.clinicId],
        ),
        db.all(
          "SELECT * FROM payroll_rate_versions WHERE clinic_id=? ORDER BY membership_id,version DESC",
          [current.clinicId],
        ),
        db.all(
          "SELECT * FROM payroll_commission_rule_versions WHERE clinic_id=? ORDER BY membership_id,version DESC",
          [current.clinicId],
        ),
        db.all(
          "SELECT * FROM payroll_holidays WHERE clinic_id=? ORDER BY holiday_date DESC",
          [current.clinicId],
        ),
        db.all(
          `SELECT i.id invoice_id,i.status,i.invoice_date,ii.id invoice_item_id,ii.item_type,ii.reference_id,ii.name,ii.total,
            COALESCE((SELECT SUM(share_bps) FROM payroll_invoice_item_attributions a WHERE a.clinic_id=? AND a.invoice_item_id=ii.id),0) attributed_bps
           FROM clinic_invoices i
           JOIN clinic_invoice_items ii ON ii.invoice_id=i.id
           WHERE i.subdomain=? AND i.status!='draft' AND i.status!='cancelled'
           ORDER BY i.id DESC,ii.id LIMIT 300`,
          [current.clinicId, current.subdomain],
        ),
        db.all(
          `SELECT r.id,r.period_start,r.period_end,r.status,r.total_minor,r.created_at,r.approved_at,r.locked_at,
            COALESCE((SELECT COUNT(*) FROM payroll_run_employees e WHERE e.clinic_id=r.clinic_id AND e.run_id=r.id),0) employee_count,
            COALESCE((SELECT SUM(e.shift_minor) FROM payroll_run_employees e WHERE e.clinic_id=r.clinic_id AND e.run_id=r.id),0) shift_minor,
            COALESCE((SELECT SUM(e.commission_minor) FROM payroll_run_employees e WHERE e.clinic_id=r.clinic_id AND e.run_id=r.id),0) commission_minor,
            COALESCE((SELECT SUM(amount_minor) FROM payroll_adjustments a WHERE a.clinic_id=r.clinic_id AND a.run_id=r.id),0) adjustment_minor
           FROM payroll_runs r
           WHERE r.clinic_id=?
           ORDER BY datetime(r.period_start) DESC LIMIT 100`,
          [current.clinicId],
        ),
        db.all(
          "SELECT id,name,service_group FROM clinic_services WHERE clinic_id=? AND status='active' ORDER BY name",
          [current.clinicId],
        ),
        db.all(
          "SELECT id,name,category_id FROM inventory_items WHERE clinic_id=? AND status='active' ORDER BY name",
          [current.clinicId],
        ),
        db.all(
          "SELECT id,title name FROM clinic_stock_items WHERE subdomain=? ORDER BY title",
          [current.subdomain],
        ),
        db.all(
          "SELECT id,name FROM inventory_categories WHERE clinic_id=? AND status='active' ORDER BY name",
          [current.clinicId],
        ),
        db.all(
          `SELECT a.id,a.invoice_id,a.invoice_item_id,a.membership_id,a.share_bps,ii.name item_name,ac.name employee_name
           FROM payroll_invoice_item_attributions a
           JOIN clinic_invoice_items ii ON ii.id=a.invoice_item_id
           JOIN memberships m ON m.id=a.membership_id AND m.clinic_id=a.clinic_id
           JOIN accounts ac ON ac.id=m.account_id
           WHERE a.clinic_id=?
           ORDER BY a.invoice_id DESC,ii.id,ac.name`,
          [current.clinicId],
        ),
      ]);
      res.json({
        clinicTimezone: clinicRow?.timezone || "Europe/Moscow",
        staff: staffRows.map((row) => ({ ...row, active: Boolean(row.active) })),
        rates: rates.map((row) => ({
          ...row,
          hourlyRate: Number(row.hourly_rate_minor) / 100,
          shiftRate: Number(row.shift_rate_minor) / 100,
        })),
        rules: rules.map((row) => ({
          ...row,
          ratePercent: Number(row.rate_bps) / 100,
        })),
        holidays,
        invoices,
        runs: runs.map((row) => ({
          ...row,
          employeeCount: Number(row.employee_count || 0),
          shiftTotal: Number(row.shift_minor || 0) / 100,
          commissionTotal: Number(row.commission_minor || 0) / 100,
          adjustmentTotal: Number(row.adjustment_minor || 0) / 100,
          total: (Number(row.total_minor) + Number(row.adjustment_minor)) / 100,
        })),
        services,
        products: [...inventoryItems, ...legacyProducts],
        categories,
        serviceGroups: [...new Set(services.map((row) => row.service_group).filter(Boolean))],
        attributions,
      });
    }),
  );
  app.post(
    "/api/payroll/rates",
    ...requirePermission("payroll.manage"),
    route(async (req, res) => {
      const current = actor(req);
      const member = await staff(db, current, req.body.membershipId);
      const from = iso(req.body.effectiveFrom, "Начало действия");
      const to = req.body.effectiveTo ? iso(req.body.effectiveTo, "Окончание действия") : null;
      if (to && to <= from) {
        throw problem(400, "invalid_period", "Окончание должно быть позже начала");
      }
      const hourly = money(req.body.hourlyRate || 0, "Ставка за час");
      const shift = money(req.body.shiftRate || 0, "Ставка за смену");
      if (!hourly && !shift) {
        throw problem(400, "empty_rate", "Укажите ставку за час или смену");
      }
      const nightStart = String(req.body.nightStart || "22:00");
      const nightEnd = String(req.body.nightEnd || "06:00");
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(nightStart) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(nightEnd)) {
        throw problem(400, "invalid_clock", "Некорректный ночной интервал");
      }
      const overlap = await db.get(
        `SELECT id FROM payroll_rate_versions
         WHERE clinic_id=? AND membership_id=?
           AND datetime(effective_from)<datetime(COALESCE(?,'9999-12-31'))
           AND datetime(COALESCE(effective_to,'9999-12-31'))>datetime(?)
           AND NOT (effective_to IS NULL AND ? IS NULL AND datetime(effective_from)<datetime(?))`,
        [current.clinicId, member.id, to, from, to, from],
      );
      if (overlap) {
        throw problem(409, "rate_overlap", "Периоды ставок сотрудника пересекаются");
      }
      const nightMultiplierBps = optionalMultiplier(req.body.nightMultiplier, "Ночной коэффициент", 1);
      const holidayMultiplierBps = optionalMultiplier(
        req.body.holidayMultiplier,
        "Праздничный коэффициент",
        1,
      );
      const version = (
        await db.get(
          "SELECT COALESCE(MAX(version),0)+1 value FROM payroll_rate_versions WHERE clinic_id=? AND membership_id=?",
          [current.clinicId, member.id],
        )
      ).value;
      const id = crypto.randomUUID();
      await db.run(
        "INSERT INTO payroll_rate_versions (id,clinic_id,membership_id,version,effective_from,effective_to,hourly_rate_minor,shift_rate_minor,night_start,night_end,night_multiplier_bps,holiday_multiplier_bps,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        [
          id,
          current.clinicId,
          member.id,
          version,
          from,
          to,
          hourly,
          shift,
          nightStart,
          nightEnd,
          nightMultiplierBps,
          holidayMultiplierBps,
          current.membershipId,
        ],
      );
      await audit(db, req, "payroll_rate_create", "payroll_rate_version", id, {
        membershipId: member.id,
        version,
      });
      res.status(201).json({ id, version });
    }),
  );
  app.post(
    "/api/payroll/rules",
    ...requirePermission("payroll.manage"),
    route(async (req, res) => {
      const current = actor(req);
      const member = await staff(db, current, req.body.membershipId);
      const basis = String(req.body.basis || "");
      const selectorType = String(req.body.selectorType || "all");
      const selectorValue = String(req.body.selectorValue || "").trim();
      const from = iso(req.body.effectiveFrom, "Начало действия");
      const to = req.body.effectiveTo ? iso(req.body.effectiveTo, "Окончание действия") : null;
      if (to && to <= from) {
        throw problem(400, "invalid_period", "Окончание должно быть позже начала");
      }
      if (!RULE_BASES.has(basis) || !SELECTOR_TYPES.has(selectorType)) {
        throw problem(400, "invalid_rule", "Некорректный тип правила");
      }
      if (selectorType !== "all" && !selectorValue) {
        throw problem(400, "selector_required", "Укажите объект правила");
      }
      if (
        (basis === "service" && !["all", "service", "service_group"].includes(selectorType)) ||
        (basis === "product" && !["all", "product", "inventory_category"].includes(selectorType)) ||
        (basis === "category" && !["service_group", "inventory_category"].includes(selectorType))
      ) {
        throw problem(400, "invalid_selector", "Тип выбора не соответствует базе комиссии");
      }
      if (
        selectorType === "service" &&
        !(await db.get("SELECT id FROM clinic_services WHERE id=? AND clinic_id=?", [
          Number(selectorValue),
          current.clinicId,
        ]))
      ) {
        throw problem(404, "service_not_found", "Услуга не найдена");
      }
      if (
        selectorType === "service_group" &&
        !(await db.get(
          "SELECT id FROM clinic_services WHERE service_group=? AND clinic_id=? LIMIT 1",
          [selectorValue, current.clinicId],
        ))
      ) {
        throw problem(404, "service_group_not_found", "Группа услуг не найдена");
      }
      if (
        selectorType === "product" &&
        !(await db.get(
          "SELECT id FROM inventory_items WHERE CAST(id AS TEXT)=? AND clinic_id=? UNION ALL SELECT id FROM clinic_stock_items WHERE CAST(id AS TEXT)=? AND subdomain=? LIMIT 1",
          [selectorValue, current.clinicId, selectorValue, current.subdomain],
        ))
      ) {
        throw problem(404, "product_not_found", "Товар не найден");
      }
      if (
        selectorType === "inventory_category" &&
        !(await db.get("SELECT id FROM inventory_categories WHERE id=? AND clinic_id=?", [
          selectorValue,
          current.clinicId,
        ]))
      ) {
        throw problem(404, "category_not_found", "Категория не найдена");
      }
      const rateBps = integer(Math.round(Number(req.body.ratePercent) * 100), "Процент", {
        min: 1,
        max: 10000,
      });
      const version = (
        await db.get(
          "SELECT COALESCE(MAX(version),0)+1 value FROM payroll_commission_rule_versions WHERE clinic_id=? AND membership_id=?",
          [current.clinicId, member.id],
        )
      ).value;
      const id = crypto.randomUUID();
      await db.run(
        "INSERT INTO payroll_commission_rule_versions (id,clinic_id,membership_id,version,basis,selector_type,selector_value,rate_bps,effective_from,effective_to,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [
          id,
          current.clinicId,
          member.id,
          version,
          basis,
          selectorType,
          selectorValue,
          rateBps,
          from,
          to,
          current.membershipId,
        ],
      );
      await audit(db, req, "payroll_rule_create", "payroll_commission_rule_version", id, {
        membershipId: member.id,
        version,
        basis,
        selectorType,
      });
      res.status(201).json({ id, version });
    }),
  );
  app.post(
    "/api/payroll/holidays",
    ...requirePermission("payroll.manage"),
    route(async (req, res) => {
      const current = actor(req);
      const id = crypto.randomUUID();
      const holidayDate = dateOnly(req.body.date, "Дата");
      const name = requiredText(req.body.name, "Название", 200);
      if (
        await db.get("SELECT id FROM payroll_holidays WHERE clinic_id=? AND holiday_date=?", [
          current.clinicId,
          holidayDate,
        ])
      ) {
        throw problem(409, "holiday_exists", "Эта дата уже отмечена как праздничная");
      }
      await db.run(
        "INSERT INTO payroll_holidays (id,clinic_id,holiday_date,name,created_by_membership_id) VALUES (?,?,?,?,?)",
        [id, current.clinicId, holidayDate, name, current.membershipId],
      );
      await audit(db, req, "payroll_holiday_create", "payroll_holiday", id, { holidayDate });
      res.status(201).json({ id });
    }),
  );
  app.delete(
    "/api/payroll/holidays/:id",
    ...requirePermission("payroll.manage"),
    route(async (req, res) => {
      const current = actor(req);
      const existing = await db.get(
        "SELECT id,holiday_date,name FROM payroll_holidays WHERE id=? AND clinic_id=?",
        [String(req.params.id), current.clinicId],
      );
      if (!existing) throw problem(404, "holiday_not_found", "Праздничная дата не найдена");
      await db.run("DELETE FROM payroll_holidays WHERE id=? AND clinic_id=?", [
        existing.id,
        current.clinicId,
      ]);
      await audit(db, req, "payroll_holiday_delete", "payroll_holiday", existing.id, {
        holidayDate: existing.holiday_date,
        name: existing.name,
      });
      res.json({ id: existing.id, deleted: true });
    }),
  );
  app.post(
    "/api/payroll/attributions",
    ...requirePermission("payroll.manage"),
    route(async (req, res) => {
      const current = actor(req);
      const member = await staff(db, current, req.body.membershipId);
      const item = await db.get(
        "SELECT ii.id,ii.invoice_id,i.status FROM clinic_invoice_items ii JOIN clinic_invoices i ON i.id=ii.invoice_id WHERE ii.id=? AND i.subdomain=?",
        [integer(req.body.invoiceItemId, "Строка счёта", { min: 1 }), current.subdomain],
      );
      if (!item || item.status === "draft" || item.status === "cancelled") {
        throw problem(409, "invoice_item_unavailable", "Нужна стабильная строка выставленного счёта");
      }
      const existing = await db.get(
        "SELECT id FROM payroll_invoice_item_attributions WHERE clinic_id=? AND invoice_item_id=? AND membership_id=?",
        [current.clinicId, item.id, member.id],
      );
      if (existing) {
        throw problem(
          409,
          "attribution_exists",
          "Этот сотрудник уже назначен на данную строку счёта",
        );
      }
      const shareBps = integer(Math.round(Number(req.body.sharePercent) * 100), "Доля", {
        min: 1,
        max: 10000,
      });
      const sum = await db.get(
        "SELECT COALESCE(SUM(share_bps),0) value FROM payroll_invoice_item_attributions WHERE clinic_id=? AND invoice_item_id=?",
        [current.clinicId, item.id],
      );
      if (Number(sum.value) + shareBps > 10000) {
        throw problem(409, "share_overflow", "Сумма долей исполнителей превышает 100%");
      }
      const id = crypto.randomUUID();
      await db.run(
        "INSERT INTO payroll_invoice_item_attributions (id,clinic_id,invoice_id,invoice_item_id,membership_id,share_bps,created_by_membership_id) VALUES (?,?,?,?,?,?,?)",
        [id, current.clinicId, item.invoice_id, item.id, member.id, shareBps, current.membershipId],
      );
      await audit(db, req, "payroll_attribution_create", "payroll_invoice_item_attribution", id, {
        invoiceId: item.invoice_id,
        invoiceItemId: item.id,
        membershipId: member.id,
        shareBps,
      });
      res.status(201).json({ id });
    }),
  );
  app.delete(
    "/api/payroll/attributions/:id",
    ...requirePermission("payroll.manage"),
    route(async (req, res) => {
      const current = actor(req);
      const existing = await db.get(
        "SELECT id,invoice_id,invoice_item_id,membership_id,share_bps FROM payroll_invoice_item_attributions WHERE id=? AND clinic_id=?",
        [String(req.params.id), current.clinicId],
      );
      if (!existing) throw problem(404, "attribution_not_found", "Доля исполнителя не найдена");
      await db.run("DELETE FROM payroll_invoice_item_attributions WHERE id=? AND clinic_id=?", [
        existing.id,
        current.clinicId,
      ]);
      await audit(
        db,
        req,
        "payroll_attribution_delete",
        "payroll_invoice_item_attribution",
        existing.id,
        {
          invoiceId: existing.invoice_id,
          invoiceItemId: existing.invoice_item_id,
          membershipId: existing.membership_id,
          shareBps: existing.share_bps,
        },
      );
      res.json({ id: existing.id, deleted: true });
    }),
  );
  app.post("/api/payroll/runs",...requirePermission("payroll.manage"),route(async(req,res)=>{const current=actor(req),start=new Date(iso(req.body.periodStart,"Начало периода")),end=new Date(iso(req.body.periodEnd,"Окончание периода"));if(end<=start||end-start>370*86400000)throw problem(400,"invalid_period","Период должен быть положительным и не длиннее 370 дней");if(end.getTime()>Date.now())throw problem(400,"period_not_closed","Расчёт доступен только после окончания периода");const membershipIds=[...new Set((Array.isArray(req.body.membershipIds)?req.body.membershipIds:[]).map(Number).filter(Number.isInteger))];for(const id of membershipIds)await staff(db,current,id);const locked=await db.get("SELECT id FROM payroll_runs WHERE clinic_id=? AND status='locked' AND datetime(period_start)<datetime(?) AND datetime(period_end)>datetime(?)",[current.clinicId,end.toISOString(),start.toISOString()]);if(locked)throw problem(409,"period_locked","Период пересекается с закрытым расчётом");const snapshot=await calculateRun(db,current,start,end,membershipIds),snapshotJson=JSON.stringify(snapshot),hash=crypto.createHash("sha256").update(snapshotJson).digest("hex"),id=crypto.randomUUID(),total=snapshot.employees.reduce((sum,row)=>sum+row.subtotalMinor,0);await withTransaction(db,async tx=>{await tx.run("INSERT INTO payroll_runs (id,clinic_id,period_start,period_end,snapshot_json,snapshot_hash,total_minor,created_by_membership_id) VALUES (?,?,?,?,?,?,?,?)",[id,current.clinicId,start.toISOString(),end.toISOString(),snapshotJson,hash,total,current.membershipId]);for(const row of snapshot.employees)await tx.run("INSERT INTO payroll_run_employees (id,clinic_id,run_id,membership_id,employee_name_snapshot,shift_minor,commission_minor,subtotal_minor,detail_json) VALUES (?,?,?,?,?,?,?,?,?)",[crypto.randomUUID(),current.clinicId,id,row.membershipId,row.employeeName,row.shiftMinor,row.commissionMinor,row.subtotalMinor,JSON.stringify(row.detail)]);});await audit(db,req,"payroll_run_create","payroll_run",id,{periodStart:start.toISOString(),periodEnd:end.toISOString(),employeeCount:snapshot.employees.length,totalMinor:total,snapshotHash:hash});res.status(201).json({id,total:total/100});}));
  app.get("/api/payroll/runs/:id",...requirePermission("payroll.view"),route(async(req,res)=>res.json(await detail(db,actor(req),req.params.id))));
  app.post("/api/payroll/runs/:id/adjustments",...requirePermission("payroll.manage"),route(async(req,res)=>{const current=actor(req),run=await runRow(db,current,req.params.id);if(run.status==="locked")throw problem(409,"run_locked","Закрытый расчёт нельзя корректировать");const member=await staff(db,current,req.body.membershipId),exists=await db.get("SELECT id FROM payroll_run_employees WHERE clinic_id=? AND run_id=? AND membership_id=?",[current.clinicId,run.id,member.id]);if(!exists)throw problem(404,"employee_not_in_run","Сотрудник не входит в расчёт");const amount=Number(req.body.amount);if(!Number.isFinite(amount)||amount===0||Math.abs(amount)>100000000)throw problem(400,"invalid_amount","Укажите ненулевую сумму корректировки");const amountMinor=Math.round(amount*100),reason=requiredText(req.body.reason,"Причина",1000),id=crypto.randomUUID();await db.run("INSERT INTO payroll_adjustments (id,clinic_id,run_id,membership_id,amount_minor,reason,created_by_membership_id) VALUES (?,?,?,?,?,?,?)",[id,current.clinicId,run.id,member.id,amountMinor,reason,current.membershipId]);await audit(db,req,"payroll_adjustment_create","payroll_adjustment",id,{runId:run.id,membershipId:member.id,amountMinor,reason});res.status(201).json({id});}));
  app.post("/api/payroll/runs/:id/approve",...requirePermission("payroll.approve"),route(async(req,res)=>{const current=actor(req),run=await runRow(db,current,req.params.id);if(run.status!=="draft")throw problem(409,"invalid_transition","Подтвердить можно только черновик");await db.run("UPDATE payroll_runs SET status='approved',approved_by_membership_id=?,approved_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='draft'",[current.membershipId,run.id,current.clinicId]);await audit(db,req,"payroll_run_approve","payroll_run",run.id,{});res.json({id:run.id,status:"approved"});}));
  app.post("/api/payroll/runs/:id/lock",...requirePermission("payroll.approve"),route(async(req,res)=>{const current=actor(req),run=await runRow(db,current,req.params.id);if(run.status!=="approved")throw problem(409,"invalid_transition","Закрыть можно только подтверждённый расчёт");const overlap=await db.get("SELECT id FROM payroll_runs WHERE clinic_id=? AND id!=? AND status='locked' AND datetime(period_start)<datetime(?) AND datetime(period_end)>datetime(?)",[current.clinicId,run.id,run.period_end,run.period_start]);if(overlap)throw problem(409,"period_locked","Период уже закрыт другим расчётом");await db.run("UPDATE payroll_runs SET status='locked',locked_by_membership_id=?,locked_at=CURRENT_TIMESTAMP WHERE id=? AND clinic_id=? AND status='approved'",[current.membershipId,run.id,current.clinicId]);await audit(db,req,"payroll_run_lock","payroll_run",run.id,{});res.json({id:run.id,status:"locked"});}));
  app.get("/api/payroll/me",...requirePermission("payroll.self.view"),route(async(req,res)=>{const current=actor(req),runs=await db.all("SELECT r.id,r.period_start,r.period_end,r.status,r.created_at,e.subtotal_minor,COALESCE((SELECT SUM(amount_minor) FROM payroll_adjustments a WHERE a.clinic_id=r.clinic_id AND a.run_id=r.id AND a.membership_id=?),0) adjustment_minor FROM payroll_runs r JOIN payroll_run_employees e ON e.run_id=r.id AND e.clinic_id=r.clinic_id AND e.membership_id=? WHERE r.clinic_id=? AND r.status IN ('approved','locked') ORDER BY datetime(r.period_start) DESC LIMIT 50",[current.membershipId,current.membershipId,current.clinicId]);res.json({items:runs.map(row=>({id:row.id,periodStart:row.period_start,periodEnd:row.period_end,status:row.status,total:(Number(row.subtotal_minor)+Number(row.adjustment_minor))/100}))});}));
  app.get("/api/payroll/me/:id",...requirePermission("payroll.self.view"),route(async(req,res)=>res.json(await detail(db,actor(req),req.params.id,{self:true}))));
}
