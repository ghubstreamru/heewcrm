import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadMetadataFeatureFlags } from '../features/metadata-flags.js';
import { getRedisStatus } from '../cache/redis.js';
import {
  getClinicSubscription,
  getClinicTrustHistory,
  getClinicPlanHistory,
} from '../platform-billing/platform-subscription-service.js';
import { getBillingOverviewMetrics } from '../platform-billing/platform-admin-service.js';

/**
 * Get aggregated platform overview metrics.
 */
export async function getPlatformOverview(db) {
  const totalClinics = (await db.get('SELECT COUNT(*) as count FROM clinics WHERE is_sandbox = 0 OR is_sandbox IS NULL'))?.count || 0;
  
  const usersByRoleRows = await db.all(`
    SELECT m.role, COUNT(*) as count 
    FROM memberships m
    LEFT JOIN clinics c ON c.id = m.clinic_id
    WHERE (c.is_sandbox = 0 OR c.is_sandbox IS NULL OR m.clinic_id IS NULL)
    GROUP BY m.role
  `);
  const usersByRole = {
    super_admin: 0,
    tech_support_l1: 0,
    tech_support_l2: 0,
    tech_support_l3: 0,
    clinic_owner: 0,
    doctor: 0,
    client: 0,
  };
  let totalUsers = 0;
  for (const row of usersByRoleRows) {
    if (row.role in usersByRole) {
      usersByRole[row.role] = row.count;
    }
    totalUsers += row.count;
  }

  const bannedUsers = (await db.get(`
    SELECT COUNT(*) as count 
    FROM memberships m
    LEFT JOIN clinics c ON c.id = m.clinic_id
    WHERE m.is_banned = 1 AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL OR m.clinic_id IS NULL)
  `))?.count || 0;

  const activeSessions = (await db.get('SELECT COUNT(*) as count FROM sessions WHERE expires_at > datetime("now")'))?.count || 0;

  // 24h activity (исключаем песочницы)
  const appointments24h = (await db.get(`
    SELECT COUNT(*) as count 
    FROM clinic_appointments a
    JOIN clinics c ON c.id = a.clinic_id
    WHERE a.appointment_at >= datetime("now", "-24 hours") AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL)
  `))?.count || 0;

  const invoices24h = (await db.get(`
    SELECT COUNT(*) as count 
    FROM clinic_invoices i
    JOIN clinics c ON c.id = i.clinic_id
    WHERE i.invoice_date >= datetime("now", "-24 hours") AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL)
  `))?.count || 0;

  const medicalRecords24h = (await db.get(`
    SELECT COUNT(*) as count 
    FROM medical_records m
    JOIN clinics c ON c.id = m.clinic_id
    WHERE m.created_at >= datetime("now", "-24 hours") AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL)
  `))?.count || 0;

  // AI usage summary (исключаем песочницы)
  let aiTotalRuns = 0;
  let aiTotalCreditsSpent = 0;
  try {
    const aiRunsRow = await db.get(`
      SELECT COUNT(*) as count 
      FROM ai_runs r
      JOIN clinics c ON c.id = r.clinic_id
      WHERE (c.is_sandbox = 0 OR c.is_sandbox IS NULL)
    `);
    aiTotalRuns = aiRunsRow?.count || 0;
    const aiLedgerRow = await db.get(`
      SELECT COALESCE(SUM(l.credits), 0) as total 
      FROM ai_credit_ledger l
      JOIN clinics c ON c.id = l.clinic_id
      WHERE l.credits < 0 AND (c.is_sandbox = 0 OR c.is_sandbox IS NULL)
    `);
    aiTotalCreditsSpent = Math.abs(aiLedgerRow?.total || 0);
  } catch {
    // Tables might not exist in some minimal setups
  }

  // Quick DB status
  const quickCheck = (await db.get('PRAGMA quick_check;'))?.quick_check || 'unknown';

  // Billing overview metrics (D6.1.4)
  let billingMetrics = null;
  try {
    billingMetrics = await getBillingOverviewMetrics(db);
  } catch {
    // Billing tables might not exist in minimal test setup
  }

  return {
    clinics: {
      total: totalClinics,
    },
    users: {
      total: totalUsers,
      banned: bannedUsers,
      activeSessions,
      byRole: usersByRole,
    },
    activity24h: {
      appointments: appointments24h,
      invoices: invoices24h,
      medicalRecords: medicalRecords24h,
    },
    ai: {
      totalRuns: aiTotalRuns,
      totalCreditsSpent: aiTotalCreditsSpent,
    },
    billing: billingMetrics,
    system: {
      quickCheck,
      timestamp: new Date().toISOString(),
    },
  };
}

/**
 * List clinics with search, stats and pagination.
 */
export async function listClinics(db, { search = '', limit = 50, offset = 0, includeSandboxes = false } = {}) {
  const cleanSearch = String(search || '').trim().toLowerCase();
  const params = [];
  const conditions = [];

  if (!includeSandboxes) {
    conditions.push('(c.is_sandbox = 0 OR c.is_sandbox IS NULL)');
  }

  if (cleanSearch) {
    conditions.push('(LOWER(c.name) LIKE ? OR LOWER(c.subdomain) LIKE ?)');
    params.push(`%${cleanSearch}%`, `%${cleanSearch}%`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRow = await db.get(
    `SELECT COUNT(*) as count FROM clinics c ${whereSql}`,
    params,
  );
  const total = countRow?.count || 0;

  const clinics = await db.all(
    `SELECT 
       c.id, 
       c.subdomain, 
       c.name, 
       c.city, 
       c.address, 
       c.created_at,
       cs.plan_code,
       p.name AS plan_name,
       cs.status AS subscription_status,
       cs.current_period_ends_at,
       cs.grace_period_ends_at,
       (SELECT COUNT(*) FROM clinic_branches WHERE subdomain = c.subdomain AND (status IS NULL OR status = 'active')) AS branches_count,
       (SELECT COUNT(*) FROM memberships WHERE clinic_id = c.id AND role IN ('clinic_owner', 'doctor')) AS staff_count,
       (SELECT COUNT(*) FROM memberships WHERE clinic_id = c.id AND role = 'client') AS clients_count,
       (SELECT COUNT(*) FROM clinic_appointments WHERE clinic_id = c.id) AS appointments_count,
       (SELECT COALESCE(SUM(credits), 0) FROM ai_credit_ledger WHERE clinic_id = c.id) AS ai_balance,
       (
         SELECT json_object(
           'id', m.id,
           'username', m.username,
           'name', a.name,
           'email', a.email,
           'phone', a.phone,
           'is_banned', m.is_banned
         )
         FROM memberships m
         JOIN accounts a ON a.id = m.account_id
         WHERE m.clinic_id = c.id AND m.role = 'clinic_owner'
         ORDER BY m.id ASC
         LIMIT 1
       ) AS owner_json
     FROM clinics c
     LEFT JOIN clinic_subscriptions cs ON cs.clinic_id = c.id
     LEFT JOIN platform_subscription_plans p ON p.code = cs.plan_code
     ${whereSql}
     ORDER BY c.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );

  const now = new Date();

  const parsedClinics = clinics.map((clinic) => {
    let owner = null;
    if (clinic.owner_json) {
      try {
        owner = typeof clinic.owner_json === 'string' ? JSON.parse(clinic.owner_json) : clinic.owner_json;
      } catch {
        owner = null;
      }
    }

    const periodEnd = clinic.current_period_ends_at ? new Date(clinic.current_period_ends_at) : null;
    const daysRemaining = periodEnd ? Math.ceil((periodEnd.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)) : 0;
    const isPastDue = clinic.subscription_status === 'past_due' || (periodEnd && now > periodEnd);

    return {
      id: clinic.id,
      subdomain: clinic.subdomain,
      name: clinic.name,
      city: clinic.city || '',
      address: clinic.address || '',
      created_at: clinic.created_at,
      branchesCount: clinic.branches_count || 0,
      staffCount: clinic.staff_count || 0,
      clientsCount: clinic.clients_count || 0,
      appointmentsCount: clinic.appointments_count || 0,
      aiBalance: clinic.ai_balance || 0,
      planCode: clinic.plan_code || 'start',
      planName: clinic.plan_name || 'Старт',
      subscriptionStatus: clinic.subscription_status || 'trialing',
      daysRemaining,
      isPastDue,
      owner,
    };
  });

  return {
    items: parsedClinics,
    total,
    limit,
    offset,
  };
}

/**
 * Get comprehensive details for a single clinic.
 */
export async function getClinicDetails(db, clinicId) {
  const clinic = await db.get(
    'SELECT * FROM clinics WHERE id = ? OR LOWER(subdomain) = ?',
    [clinicId, String(clinicId).toLowerCase()],
  );
  if (!clinic) return null;

  const actualId = clinic.id;

  // Branches
  const branches = await db.all(
    'SELECT id, name, city, address, phone, email, status, created_at FROM clinic_branches WHERE subdomain = ? ORDER BY id ASC',
    [clinic.subdomain],
  );

  // Memberships & staff
  const members = await db.all(
    `SELECT 
       m.id, 
       m.username, 
       m.role, 
       m.is_banned, 
       m.created_at,
       a.id as account_id,
       a.name, 
       a.email, 
       a.phone
     FROM memberships m
     JOIN accounts a ON a.id = m.account_id
     WHERE m.clinic_id = ?
     ORDER BY 
       CASE m.role 
         WHEN 'clinic_owner' THEN 1 
         WHEN 'doctor' THEN 2 
         ELSE 3 
       END, 
       m.id ASC`,
    [actualId],
  );

  // Feature flags
  let featureFlags = null;
  try {
    featureFlags = await loadMetadataFeatureFlags(db, actualId);
  } catch {
    featureFlags = null;
  }

  // AI settings
  let aiSettings = null;
  try {
    const aiTenant = await db.get('SELECT * FROM ai_tenant_settings WHERE clinic_id = ?', [actualId]);
    const balanceRow = await db.get('SELECT COALESCE(SUM(credits), 0) as balance FROM ai_credit_ledger WHERE clinic_id = ?', [actualId]);
    aiSettings = {
      monthlyBudget: aiTenant?.monthly_credit_limit || 0,
      balance: balanceRow?.balance || 0,
      selectedModel: aiTenant?.selected_model_id || 'auto',
    };
  } catch {
    aiSettings = null;
  }

  // Subscription & Billing Details
  let subscription = null;
  let trustHistory = [];
  let planHistory = [];
  try {
    subscription = await getClinicSubscription(db, actualId);
    trustHistory = await getClinicTrustHistory(db, actualId, 20);
    planHistory = await getClinicPlanHistory(db, actualId, 20);
  } catch {
    subscription = null;
    trustHistory = [];
    planHistory = [];
  }

  // Stats calculation
  let appointmentsCount = 0;
  let invoicesCount = 0;
  let clientsCount = 0;
  let petsCount = 0;
  try {
    const appRow = await db.get('SELECT COUNT(*) AS count FROM clinic_appointments WHERE clinic_id = ?', [actualId]);
    appointmentsCount = appRow?.count || 0;
  } catch {
    appointmentsCount = 0;
  }
  try {
    const invRow = await db.get('SELECT COUNT(*) AS count FROM clinic_invoices WHERE clinic_id = ?', [actualId]);
    invoicesCount = invRow?.count || 0;
  } catch {
    invoicesCount = 0;
  }
  try {
    const clientRow = await db.get('SELECT COUNT(*) AS count FROM clients WHERE clinic_id = ?', [actualId]);
    clientsCount = clientRow?.count || 0;
  } catch {
    clientsCount = 0;
  }
  try {
    const petRow = await db.get('SELECT COUNT(*) AS count FROM pets WHERE clinic_id = ?', [actualId]);
    petsCount = petRow?.count || 0;
  } catch {
    petsCount = 0;
  }

  return {
    clinic,
    branches,
    members,
    featureFlags,
    aiSettings,
    subscription,
    trustHistory,
    planHistory,
    stats: {
      appointmentsCount,
      invoicesCount,
      clientsCount,
      petsCount,
      staffCount: members.filter((m) => m.role === 'clinic_owner' || m.role === 'doctor').length,
    },
  };
}

/**
 * Update clinic details.
 */
export async function updateClinic(db, clinicId, { name, city, address }) {
  const clinic = await db.get('SELECT id FROM clinics WHERE id = ?', [clinicId]);
  if (!clinic) return null;

  const cleanName = String(name || '').trim();
  if (!cleanName) {
    throw new Error('Название клиники не может быть пустым');
  }

  await db.run(
    'UPDATE clinics SET name = ?, city = ?, address = ? WHERE id = ?',
    [cleanName, String(city || '').trim(), String(address || '').trim(), clinicId],
  );

  return db.get('SELECT * FROM clinics WHERE id = ?', [clinicId]);
}

/**
 * Get technical system health and SQLite diagnostics.
 */
export async function getSystemHealth(db, { dbPath = 'database.sqlite' } = {}) {
  const quickCheckResult = (await db.get('PRAGMA quick_check;'))?.quick_check || 'unknown';
  const foreignKeyIssues = await db.all('PRAGMA foreign_key_check;');
  
  let dbSizeBytes = 0;
  let walSizeBytes = 0;
  try {
    const resolvedPath = path.resolve(dbPath);
    if (fs.existsSync(resolvedPath)) {
      dbSizeBytes = fs.statSync(resolvedPath).size;
    }
    const walPath = `${resolvedPath}-wal`;
    if (fs.existsSync(walPath)) {
      walSizeBytes = fs.statSync(walPath).size;
    }
  } catch {
    // Ignore FS errors
  }

  const tableList = [
    'clinics',
    'clinic_branches',
    'accounts',
    'memberships',
    'sessions',
    'clinic_appointments',
    'medical_records',
    'clinic_invoices',
    'clinic_payments',
    'inventory_items',
    'audit_log',
    'import_jobs',
    'workflow_runs',
    'webhook_deliveries',
    'ai_runs',
  ];

  const tableStats = {};
  for (const table of tableList) {
    try {
      const row = await db.get(`SELECT COUNT(*) as count FROM ${table}`);
      tableStats[table] = row?.count ?? 0;
    } catch {
      tableStats[table] = null;
    }
  }

  // Queue status
  let queueStats = {
    pendingImports: 0,
    runningWorkflows: 0,
    failedWorkflows: 0,
    failedWebhooks: 0,
  };
  try {
    const importsRow = await db.get('SELECT COUNT(*) as count FROM import_jobs WHERE status IN ("queued", "processing")');
    queueStats.pendingImports = importsRow?.count || 0;
    const wfRunningRow = await db.get('SELECT COUNT(*) as count FROM workflow_runs WHERE status IN ("queued", "running")');
    queueStats.runningWorkflows = wfRunningRow?.count || 0;
    const wfFailedRow = await db.get('SELECT COUNT(*) as count FROM workflow_runs WHERE status = "failed"');
    queueStats.failedWorkflows = wfFailedRow?.count || 0;
    const webhooksFailedRow = await db.get('SELECT COUNT(*) as count FROM webhook_deliveries WHERE status = "failed"');
    queueStats.failedWebhooks = webhooksFailedRow?.count || 0;
  } catch {
    // optional tables
  }

  return {
    status: quickCheckResult === 'ok' && foreignKeyIssues.length === 0 ? 'healthy' : 'warning',
    sqlite: {
      quickCheck: quickCheckResult,
      foreignKeyIssuesCount: foreignKeyIssues.length,
      dbSizeBytes,
      walSizeBytes,
      dbSizeFormatted: `${(dbSizeBytes / (1024 * 1024)).toFixed(2)} MB`,
      walSizeFormatted: `${(walSizeBytes / (1024 * 1024)).toFixed(2)} MB`,
    },
    redis: getRedisStatus(),
    tableStats,
    queueStats,
    timestamp: new Date().toISOString(),
  };
}

/**
 * List global platform audit logs with filters and pagination.
 */
export async function listAuditLogs(db, { clinicId, action, entityType, search, limit = 50, offset = 0 } = {}) {
  const conditions = [];
  const params = [];

  if (clinicId) {
    conditions.push('a.clinic_id = ?');
    params.push(Number(clinicId));
  }
  if (action) {
    conditions.push('a.action = ?');
    params.push(action);
  }
  if (entityType) {
    conditions.push('a.entity_type = ?');
    params.push(entityType);
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim().toLowerCase()}%`;
    conditions.push('(LOWER(a.action) LIKE ? OR LOWER(a.entity_type) LIKE ? OR LOWER(a.payload) LIKE ? OR LOWER(acc.name) LIKE ? OR LOWER(acc.email) LIKE ?)');
    params.push(q, q, q, q, q);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRow = await db.get(
    `SELECT COUNT(*) as count 
     FROM audit_log a
     LEFT JOIN accounts acc ON acc.id = a.account_id
     ${whereClause}`,
    params
  );
  const total = countRow?.count || 0;

  const rows = await db.all(
    `SELECT 
       a.id, 
       a.clinic_id, 
       a.account_id, 
       a.membership_id, 
       a.action, 
       a.entity_type, 
       a.entity_id, 
       a.payload, 
       a.created_at,
       c.name as clinic_name,
       c.subdomain,
       acc.name as actor_name,
       acc.email as actor_email,
       m.username as actor_username,
       m.role as actor_role
     FROM audit_log a
     LEFT JOIN clinics c ON c.id = a.clinic_id
     LEFT JOIN accounts acc ON acc.id = a.account_id
     LEFT JOIN memberships m ON m.id = a.membership_id
     ${whereClause}
     ORDER BY a.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const items = rows.map((r) => {
    let parsedPayload = null;
    try {
      parsedPayload = typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload;
    } catch {
      parsedPayload = r.payload;
    }
    return {
      id: r.id,
      clinicId: r.clinic_id,
      clinicName: r.clinic_name || 'Платформа',
      subdomain: r.subdomain || null,
      actor: {
        id: r.account_id,
        membershipId: r.membership_id,
        name: r.actor_name || 'Система',
        email: r.actor_email || null,
        username: r.actor_username || null,
        role: r.actor_role || null,
      },
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      payload: parsedPayload,
      createdAt: r.created_at,
    };
  });

  return { items, total, limit, offset };
}

/**
 * List workflow runs.
 */
export async function listWorkflowRuns(db, { clinicId, status, limit = 50, offset = 0 } = {}) {
  const conditions = [];
  const params = [];

  if (clinicId) {
    conditions.push('wr.clinic_id = ?');
    params.push(Number(clinicId));
  }
  if (status) {
    conditions.push('wr.status = ?');
    params.push(status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRow = await db.get(
    `SELECT COUNT(*) as count FROM workflow_runs wr ${whereClause}`,
    params
  );
  const total = countRow?.count || 0;

  const rows = await db.all(
    `SELECT 
       wr.id, 
       wr.clinic_id, 
       wr.workflow_definition_id, 
       wr.workflow_version_number, 
       wr.trigger_type, 
       wr.status, 
       wr.error_message, 
       wr.attempt, 
       wr.started_at, 
       wr.finished_at, 
       wr.created_at,
       c.name as clinic_name,
       c.subdomain
     FROM workflow_runs wr
     LEFT JOIN clinics c ON c.id = wr.clinic_id
     ${whereClause}
     ORDER BY wr.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, total, limit, offset };
}

/**
 * Retry a failed workflow run.
 */
export async function retryWorkflowRun(db, runId) {
  const run = await db.get('SELECT * FROM workflow_runs WHERE id = ?', [runId]);
  if (!run) return null;

  await db.run(
    `UPDATE workflow_runs 
     SET status = 'queued', attempt = 0, error_message = NULL, next_attempt_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP 
     WHERE id = ?`,
    [runId]
  );

  return db.get('SELECT * FROM workflow_runs WHERE id = ?', [runId]);
}

/**
 * List import jobs.
 */
export async function listImportJobs(db, { clinicId, status, limit = 50, offset = 0 } = {}) {
  const conditions = [];
  const params = [];

  if (clinicId) {
    conditions.push('ij.clinic_id = ?');
    params.push(Number(clinicId));
  }
  if (status) {
    conditions.push('ij.status = ?');
    params.push(status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRow = await db.get(
    `SELECT COUNT(*) as count FROM import_jobs ij ${whereClause}`,
    params
  );
  const total = countRow?.count || 0;

  const rows = await db.all(
    `SELECT 
       ij.id, 
       ij.clinic_id, 
       ij.status, 
       ij.progress, 
       ij.file_name, 
       ij.format, 
       ij.target_object_code, 
       ij.error_code, 
       ij.error_message, 
       ij.created_at, 
       ij.started_at, 
       ij.finished_at,
       c.name as clinic_name,
       c.subdomain,
       acc.name as author_name
     FROM import_jobs ij
     LEFT JOIN clinics c ON c.id = ij.clinic_id
     LEFT JOIN accounts acc ON acc.id = ij.created_by_account_id
     ${whereClause}
     ORDER BY ij.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, total, limit, offset };
}

/**
 * List webhook deliveries.
 */
export async function listWebhookDeliveries(db, { clinicId, status, limit = 50, offset = 0 } = {}) {
  const conditions = [];
  const params = [];

  if (clinicId) {
    conditions.push('wh.clinic_id = ?');
    params.push(Number(clinicId));
  }
  if (status) {
    conditions.push('wh.status = ?');
    params.push(status);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countRow = await db.get(
    `SELECT COUNT(*) as count FROM webhook_deliveries wh ${whereClause}`,
    params
  );
  const total = countRow?.count || 0;

  const rows = await db.all(
    `SELECT 
       wh.id, 
       wh.clinic_id, 
       wh.subscription_id, 
       wh.event_type, 
       wh.object_code, 
       wh.record_id, 
       wh.status, 
       wh.attempts, 
       wh.response_status, 
       wh.last_error, 
       wh.created_at, 
       wh.delivered_at,
       c.name as clinic_name,
       c.subdomain
     FROM webhook_deliveries wh
     LEFT JOIN clinics c ON c.id = wh.clinic_id
     ${whereClause}
     ORDER BY wh.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, total, limit, offset };
}

/**
 * Retry a failed webhook delivery.
 */
export async function retryWebhookDelivery(db, deliveryId) {
  const delivery = await db.get('SELECT * FROM webhook_deliveries WHERE id = ?', [deliveryId]);
  if (!delivery) return null;

  await db.run(
    `UPDATE webhook_deliveries 
     SET status = 'queued', attempts = 0, last_error = NULL, next_attempt_at = CURRENT_TIMESTAMP 
     WHERE id = ?`,
    [deliveryId]
  );

  return db.get('SELECT * FROM webhook_deliveries WHERE id = ?', [deliveryId]);
}

/**
 * Get AI settings, balance and recent ledger transactions for a clinic.
 */
export async function getClinicAiDetails(db, clinicId) {
  const clinic = await db.get(
    'SELECT id, subdomain, name FROM clinics WHERE id = ? OR LOWER(subdomain) = ?',
    [clinicId, String(clinicId).toLowerCase()]
  );
  if (!clinic) return null;

  const actualId = clinic.id;

  let settings = await db.get('SELECT * FROM ai_tenant_settings WHERE clinic_id = ?', [actualId]);
  if (!settings) {
    settings = {
      clinic_id: actualId,
      routing_mode: 'auto',
      default_model_id: null,
      monthly_credit_limit: 10000,
      retention_days: 30,
      enabled: 1,
    };
  }

  const balanceRow = await db.get(
    'SELECT COALESCE(SUM(credits), 0) as balance FROM ai_credit_ledger WHERE clinic_id = ?',
    [actualId]
  );
  const balance = balanceRow?.balance || 0;

  let models = [];
  try {
    models = await db.all(
      'SELECT id, model_name, provider_id, status FROM ai_platform_models WHERE status = "published" ORDER BY model_name ASC'
    );
  } catch {
    models = [];
  }

  let recentTransactions = [];
  try {
    recentTransactions = await db.all(
      `SELECT id, run_id, entry_type, credits, idempotency_key, created_at
       FROM ai_credit_ledger
       WHERE clinic_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 20`,
      [actualId]
    );
  } catch {
    recentTransactions = [];
  }

  return {
    clinic,
    settings,
    balance,
    models,
    recentTransactions,
  };
}

/**
 * Update AI settings for a clinic.
 */
export async function updateClinicAiSettings(db, clinicId, payload, actor = {}) {
  const clinic = await db.get(
    'SELECT id FROM clinics WHERE id = ? OR LOWER(subdomain) = ?',
    [clinicId, String(clinicId).toLowerCase()]
  );
  if (!clinic) return null;

  const actualId = clinic.id;

  await db.run(
    `INSERT INTO ai_tenant_settings (clinic_id, routing_mode, default_model_id, monthly_credit_limit, retention_days, enabled, updated_by_membership_id, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(clinic_id) DO UPDATE SET
       routing_mode = excluded.routing_mode,
       default_model_id = excluded.default_model_id,
       monthly_credit_limit = excluded.monthly_credit_limit,
       retention_days = excluded.retention_days,
       enabled = excluded.enabled,
       updated_by_membership_id = excluded.updated_by_membership_id,
       updated_at = CURRENT_TIMESTAMP`,
    [
      actualId,
      payload.routing_mode || 'auto',
      payload.default_model_id || null,
      Number(payload.monthly_credit_limit) || 10000,
      Number(payload.retention_days) || 30,
      payload.enabled === false || payload.enabled === 0 ? 0 : 1,
      actor?.membershipId || null,
    ]
  );

  try {
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'ai_settings_update', 'clinic', ?, ?)`,
      [
        actualId,
        actor?.accountId || null,
        actor?.membershipId || null,
        actualId,
        JSON.stringify(payload),
      ]
    );
  } catch {
    // Ignore audit insert errors
  }

  return getClinicAiDetails(db, actualId);
}

/**
 * Top-up AI credits for a clinic.
 */
export async function topupClinicAiCredits(db, clinicId, { amount, comment }, actor = {}) {
  const clinic = await db.get(
    'SELECT id FROM clinics WHERE id = ? OR LOWER(subdomain) = ?',
    [clinicId, String(clinicId).toLowerCase()]
  );
  if (!clinic) return null;

  const actualId = clinic.id;
  const numAmount = Number(amount);
  if (!numAmount || numAmount <= 0) {
    throw new Error('Количество кредитов должно быть положительным числом');
  }

  const entryId = crypto.randomUUID();
  const idempotencyKey = `topup:${actualId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

  await db.run(
    `INSERT INTO ai_credit_ledger (id, clinic_id, run_id, entry_type, credits, idempotency_key)
     VALUES (?, ?, NULL, 'grant', ?, ?)`,
    [entryId, actualId, numAmount, idempotencyKey]
  );

  try {
    await db.run(
      `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'ai_credits_topup', 'clinic', ?, ?)`,
      [
        actualId,
        actor?.accountId || null,
        actor?.membershipId || null,
        actualId,
        JSON.stringify({ amount: numAmount, comment: String(comment || '') }),
      ]
    );
  } catch {
    // Ignore audit errors
  }

  return getClinicAiDetails(db, actualId);
}

/**
 * Sanitize foreign key violations by removing orphaned records and preserving triggers.
 */
export async function sanitizeForeignKeysInDb(db) {
  // 1. Fetch triggers
  const triggers = await db.all("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'");
  for (const trg of triggers) {
    try {
      await db.run(`DROP TRIGGER IF EXISTS "${trg.name}"`);
    } catch {
      // ignore
    }
  }

  await db.run('PRAGMA foreign_keys = OFF;');

  let totalDeleted = 0;
  try {
    for (let iter = 0; iter < 100; iter++) {
      const issues = await db.all('PRAGMA foreign_key_check;');
      if (issues.length === 0) break;

      for (const issue of issues) {
        try {
          const res = await db.run(`DELETE FROM "${issue.table}" WHERE rowid = ?`, [issue.rowid]);
          totalDeleted += res?.changes || 1;
        } catch {
          // ignore
        }
      }
    }
  } finally {
    for (const trg of triggers) {
      if (trg.sql) {
        try {
          await db.run(trg.sql);
        } catch {
          // ignore
        }
      }
    }
    await db.run('PRAGMA foreign_keys = ON;');
  }

  const remaining = await db.all('PRAGMA foreign_key_check;');
  return { totalDeleted, remainingCount: remaining.length };
}



