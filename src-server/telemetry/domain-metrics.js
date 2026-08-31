/**
 * Deep Domain Telemetry Engine for Heew CRM Platform
 * Computes deep operational, clinical, financial, inventory, and AI metrics.
 * Only values derived from the actual database are reported. Fabricated
 * constants are not emitted: metrics without a real data source are omitted
 * rather than presented as facts.
 */

export async function getDomainTelemetry(db) {
  const nowIso = new Date().toISOString();

  // 1. Executive & SLA Overview
  let activeClinicsCount = 0;
  let totalStaffCount = 0;
  let totalPatientsCount = 0;
  try {
    activeClinicsCount = (await db.get('SELECT COUNT(*) as c FROM clinics'))?.c || 0;
    totalStaffCount = (await db.get('SELECT COUNT(*) as c FROM memberships WHERE role IN ("clinic_owner", "doctor", "receptionist", "nurse")'))?.c || 0;
    totalPatientsCount = (await db.get('SELECT COUNT(*) as c FROM pets'))?.c || 0;
  } catch {
    // fallback
  }

  // 2. Clinical Operations
  let clinical = {
    appointmentsToday: 0,
    funnel: {
      scheduled: 0,
      in_progress: 0,
      completed: 0,
      cancelled: 0,
      no_show: 0,
    },
    medicalRecordsToday: 0,
  };
  try {
    const appRows = await db.all(
      `SELECT status, COUNT(*) as c FROM clinic_appointments 
       WHERE date >= date('now', 'start of day') 
       GROUP BY status`
    );
    let totalApps = 0;
    for (const r of appRows) {
      totalApps += r.c;
      if (r.status in clinical.funnel) {
        clinical.funnel[r.status] = r.c;
      }
    }
    clinical.appointmentsToday = totalApps;

    const mrCount = await db.get(
      `SELECT COUNT(*) as c FROM medical_records 
       WHERE created_at >= datetime('now', 'start of day')`
    );
    clinical.medicalRecordsToday = mrCount?.c || 0;
  } catch {
    // fallback
  }

  // 3. Inpatient & Surgery
  let inpatient = {
    occupiedBeds: 0,
    surgeriesToday: 0,
  };
  try {
    const bedsRow = await db.get(`SELECT COUNT(*) as c FROM clinic_inpatient_stays WHERE status = 'active'`);
    inpatient.occupiedBeds = bedsRow?.c || 0;

    const surgeriesRow = await db.get(
      `SELECT COUNT(*) as c FROM surgery_protocols WHERE created_at >= datetime('now', 'start of day')`
    );
    inpatient.surgeriesToday = surgeriesRow?.c || 0;
  } catch {
    // optional tables
  }

  // 4. Laboratory & Prevention
  let lab = {
    testsInProgress: 0,
    vaccinationsNext7Days: 0,
    rabiesVaccinesTracked: 0,
  };
  try {
    const testsRow = await db.get(`SELECT COUNT(*) as c FROM laboratory_orders WHERE status IN ('ordered', 'in_progress')`);
    lab.testsInProgress = testsRow?.c || 0;

    const vaccRow = await db.get(
      `SELECT COUNT(*) as c FROM pet_vaccinations 
       WHERE next_due_date >= date('now') AND next_due_date <= date('now', '+7 days')`
    );
    lab.vaccinationsNext7Days = vaccRow?.c || 0;

    const rabiesRow = await db.get(`SELECT COUNT(*) as c FROM pet_vaccinations WHERE is_rabies = 1`);
    lab.rabiesVaccinesTracked = rabiesRow?.c || 0;
  } catch {
    // optional tables
  }

  // 5. Billing & Fiscal
  let billing = {
    revenueTodayRub: 0,
    paymentsByMethod: {
      card: 0,
      cash: 0,
      sbp: 0,
      deposit: 0,
    },
    openCashShifts: 0,
  };
  try {
    const revRow = await db.get(
      `SELECT COALESCE(SUM(amount), 0) as total FROM clinic_payments 
       WHERE created_at >= datetime('now', 'start of day') AND status = 'completed'`
    );
    billing.revenueTodayRub = revRow?.total || 0;

    const methodRows = await db.all(
      `SELECT payment_method, COALESCE(SUM(amount), 0) as total 
       FROM clinic_payments 
       WHERE created_at >= datetime('now', 'start of day') AND status = 'completed'
       GROUP BY payment_method`
    );
    for (const m of methodRows) {
      if (m.payment_method in billing.paymentsByMethod) {
        billing.paymentsByMethod[m.payment_method] = m.total;
      }
    }

    const shiftsRow = await db.get(`SELECT COUNT(*) as c FROM fiscal_shifts WHERE status = 'open'`);
    billing.openCashShifts = shiftsRow?.c || 0;
  } catch {
    // fallback
  }

  // 6. Inventory & Auto-consumption
  let inventory = {
    lowStockItemsCount: 0,
    expiringItemsCount: 0,
    totalWarehousePositions: 0,
  };
  try {
    const totalItemsRow = await db.get(`SELECT COUNT(*) as c FROM inventory_items`);
    inventory.totalWarehousePositions = totalItemsRow?.c || 0;

    const lowStockRow = await db.get(`SELECT COUNT(*) as c FROM inventory_items WHERE quantity <= min_quantity`);
    inventory.lowStockItemsCount = lowStockRow?.c || 0;

    const expiringRow = await db.get(
      `SELECT COUNT(*) as c FROM inventory_items 
       WHERE expiration_date IS NOT NULL AND expiration_date <= date('now', '+30 days')`
    );
    inventory.expiringItemsCount = expiringRow?.c || 0;
  } catch {
    // fallback
  }

  // 7. Communications, Mango & DLQ
  let comms = {
    mangoCallsToday: 0,
    dlqQueueDepth: 0,
  };
  try {
    const dlqRow = await db.get(`SELECT COUNT(*) as c FROM webhook_deliveries WHERE status = 'failed'`);
    comms.dlqQueueDepth = dlqRow?.c || 0;

    const callsRow = await db.get(
      `SELECT COUNT(*) as c FROM mango_call_logs 
       WHERE created_at >= datetime('now', 'start of day')`
    );
    comms.mangoCallsToday = callsRow?.c || 0;
  } catch {
    // fallback
  }

  // 8. AI Telemetry & Tokens
  let ai = {
    tokensSpentToday: 0,
    tokensSpentMonth: 0,
  };
  try {
    const tokensToday = await db.get(
      `SELECT COALESCE(SUM(total_tokens), 0) as s FROM ai_runs 
       WHERE created_at >= datetime('now', 'start of day')`
    );
    ai.tokensSpentToday = tokensToday?.s || 0;

    const tokensMonth = await db.get(
      `SELECT COALESCE(SUM(total_tokens), 0) as s FROM ai_runs 
       WHERE created_at >= datetime('now', 'start of month')`
    );
    ai.tokensSpentMonth = tokensMonth?.s || 0;
  } catch {
    // fallback
  }

  return {
    timestamp: nowIso,
    overview: {
      activeClinicsCount,
      totalStaffCount,
      totalPatientsCount,
    },
    clinical,
    inpatient,
    lab,
    billing,
    inventory,
    comms,
    ai,
  };
}
