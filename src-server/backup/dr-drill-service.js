import crypto from 'node:crypto';
import path from 'node:path';
import { DIALECTS } from '../db/dialect.js';
import { dispatchAlertMultiChannel } from '../telemetry/alerts.js';
import { getBackupDetails } from './backup-service.js';
import { restoreToIsolatedSandbox } from './restore-service.js';

export const DRILL_STATUS = {
  SUCCESS: 'success',
  SLA_BREACHED: 'sla_breached',
  FAILED: 'failed',
};

export const DEFAULT_SLA_THRESHOLDS = {
  RPO_SECONDS: 3600, // 1 hour max data loss window
  RTO_MS: 300000,    // 5 minutes max recovery time window
};

/**
 * Initializes the dr_drills_log table
 * @param {import('../db/database-client.js').DatabaseClient} client
 */
export async function initializeDrDrillsSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  if (isPg) {
    await client.exec(`
      CREATE TABLE IF NOT EXISTS dr_drills_log (
        id SERIAL PRIMARY KEY,
        drill_id TEXT UNIQUE NOT NULL,
        backup_id TEXT NOT NULL,
        status TEXT NOT NULL,
        actual_rpo_seconds INTEGER NOT NULL DEFAULT 0,
        actual_rto_ms INTEGER NOT NULL DEFAULT 0,
        rpo_sla_breached BOOLEAN NOT NULL DEFAULT FALSE,
        rto_sla_breached BOOLEAN NOT NULL DEFAULT FALSE,
        rpo_threshold_seconds INTEGER NOT NULL DEFAULT 3600,
        rto_threshold_ms INTEGER NOT NULL DEFAULT 300000,
        error_message TEXT,
        drill_report_json TEXT DEFAULT '{}',
        conducted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_dr_drills_backup ON dr_drills_log(backup_id);
      CREATE INDEX IF NOT EXISTS idx_dr_drills_status ON dr_drills_log(status);
      CREATE INDEX IF NOT EXISTS idx_dr_drills_conducted ON dr_drills_log(conducted_at);
    `);
    return;
  }

  // SQLite schema
  await client.exec(`
    CREATE TABLE IF NOT EXISTS dr_drills_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      drill_id TEXT UNIQUE NOT NULL,
      backup_id TEXT NOT NULL,
      status TEXT NOT NULL,
      actual_rpo_seconds INTEGER NOT NULL DEFAULT 0,
      actual_rto_ms INTEGER NOT NULL DEFAULT 0,
      rpo_sla_breached INTEGER NOT NULL DEFAULT 0,
      rto_sla_breached INTEGER NOT NULL DEFAULT 0,
      rpo_threshold_seconds INTEGER NOT NULL DEFAULT 3600,
      rto_threshold_ms INTEGER NOT NULL DEFAULT 300000,
      error_message TEXT,
      drill_report_json TEXT DEFAULT '{}',
      conducted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_dr_drills_backup ON dr_drills_log(backup_id);
    CREATE INDEX IF NOT EXISTS idx_dr_drills_status ON dr_drills_log(status);
    CREATE INDEX IF NOT EXISTS idx_dr_drills_conducted ON dr_drills_log(conducted_at);
  `);
}

function normalizeDrillRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    drillId: row.drill_id,
    backupId: row.backup_id,
    status: row.status,
    actualRpoSeconds: Number(row.actual_rpo_seconds || 0),
    actualRtoMs: Number(row.actual_rto_ms || 0),
    rpoSlaBreached: row.rpo_sla_breached === true || row.rpo_sla_breached === 1,
    rtoSlaBreached: row.rto_sla_breached === true || row.rto_sla_breached === 1,
    rpoThresholdSeconds: Number(row.rpo_threshold_seconds || DEFAULT_SLA_THRESHOLDS.RPO_SECONDS),
    rtoThresholdMs: Number(row.rto_threshold_ms || DEFAULT_SLA_THRESHOLDS.RTO_MS),
    errorMessage: row.error_message || null,
    report: typeof row.drill_report_json === 'string'
      ? JSON.parse(row.drill_report_json || '{}')
      : (row.drill_report_json || {}),
    conductedAt: row.conducted_at,
    createdAt: row.created_at,
  };
}

/**
 * Calculates current actual RPO relative to reference time
 * @param {object} options
 * @param {import('../db/database-client.js').DatabaseClient} options.client
 * @param {Date} [options.now=new Date()]
 * @param {string} [options.tier=null]
 * @returns {Promise<object>}
 */
export async function calculateCurrentRpo({
  client,
  now = new Date(),
  tier = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  let sql = "SELECT * FROM database_backups WHERE status = 'completed'";
  const params = [];

  if (tier) {
    params.push(tier);
    sql += ` AND tier = ${isPg ? '$1' : '?'}`;
  }

  sql += ' ORDER BY id DESC LIMIT 1';
  const row = await client.get(sql, params);

  if (!row) {
    return {
      hasValidBackup: false,
      currentRpoSeconds: Infinity,
      lastBackupCompletedAt: null,
      backupId: null,
      tier: null,
    };
  }

  const completedAtIso = row.completed_at;
  const completedAtMs = new Date(completedAtIso).getTime();
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const currentRpoSeconds = Math.max(0, Math.floor((nowMs - completedAtMs) / 1000));

  return {
    hasValidBackup: true,
    currentRpoSeconds,
    lastBackupCompletedAt: completedAtIso,
    backupId: row.backup_id,
    tier: row.tier,
  };
}

/**
 * Executes an automated Disaster Recovery Drill (DR-учение):
 * 1. Identifies latest backup and measures actual RPO.
 * 2. Runs isolated test restore in staging sandbox and measures actual RTO.
 * 3. Compares metrics against SLA thresholds.
 * 4. Records structured drill report in dr_drills_log.
 * 5. Dispatches SRE alert on SLA breach or drill failure.
 *
 * @param {object} options
 * @param {import('../db/database-client.js').DatabaseClient} options.client
 * @param {string} [options.backupId=null] - Specific backup ID to drill (or latest if omitted)
 * @param {number} [options.rpoThresholdSeconds=3600] - SLA threshold for RPO (seconds)
 * @param {number} [options.rtoThresholdMs=300000] - SLA threshold for RTO (milliseconds)
 * @param {string} [options.stagingDir] - Path for temporary staging sandbox
 * @param {Buffer|string} [options.key=null] - Backup decryption key
 * @param {Function} [options.alertDispatcher=null] - SRE alert callback
 * @param {Date} [options.now=new Date()] - Reference timestamp
 * @param {boolean} [options.cleanupAfter=true] - Clean up temporary sandbox database
 * @returns {Promise<object>}
 */
export async function executeDisasterRecoveryDrill({
  client,
  backupId = null,
  rpoThresholdSeconds = DEFAULT_SLA_THRESHOLDS.RPO_SECONDS,
  rtoThresholdMs = DEFAULT_SLA_THRESHOLDS.RTO_MS,
  stagingDir = path.resolve(process.cwd(), 'backups', 'sandbox'),
  key = null,
  alertDispatcher = null,
  now = new Date(),
  cleanupAfter = true,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const startTime = Date.now();
  const drillId = `drill_${crypto.randomBytes(8).toString('hex')}`;
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const nowRef = now instanceof Date ? now : new Date(now);

  // 1. Locate target backup
  let targetBackup = null;
  if (backupId) {
    targetBackup = await getBackupDetails({ client, backupId });
  } else {
    const latestRow = await client.get("SELECT * FROM database_backups WHERE status = 'completed' ORDER BY id DESC LIMIT 1");
    if (latestRow) {
      targetBackup = await getBackupDetails({ client, backupId: latestRow.backup_id });
    }
  }

  if (!targetBackup) {
    throw new Error('[CRITICAL] No completed backup found to conduct disaster recovery drill');
  }

  const effectiveBackupId = targetBackup.backupId;

  // 2. Measure actual RPO
  const completedAtMs = new Date(targetBackup.completedAt).getTime();
  const actualRpoSeconds = Math.max(0, Math.floor((nowRef.getTime() - completedAtMs) / 1000));
  const rpoSlaBreached = actualRpoSeconds > rpoThresholdSeconds;

  let actualRtoMs = 0;
  let rtoSlaBreached = false;
  let restoreReport = null;
  let errorMessage = null;
  let drillStatus = DRILL_STATUS.SUCCESS;

  try {
    // 3. Perform test restoration in isolated sandbox
    const restoreResult = await restoreToIsolatedSandbox({
      client,
      backupId: effectiveBackupId,
      stagingDir,
      key,
      cleanupAfter,
      targetEnvironment: 'dr_drill_sandbox',
    });

    actualRtoMs = restoreResult.durationMs;
    rtoSlaBreached = actualRtoMs > rtoThresholdMs;
    restoreReport = restoreResult.details;

    if (rpoSlaBreached || rtoSlaBreached) {
      drillStatus = DRILL_STATUS.SLA_BREACHED;
    } else {
      drillStatus = DRILL_STATUS.SUCCESS;
    }
  } catch (err) {
    drillStatus = DRILL_STATUS.FAILED;
    errorMessage = err.message;
    actualRtoMs = Date.now() - startTime;
    rtoSlaBreached = actualRtoMs > rtoThresholdMs;
  }

  const drillReport = {
    drillId,
    backupId: effectiveBackupId,
    status: drillStatus,
    metrics: {
      actualRpoSeconds,
      rpoThresholdSeconds,
      rpoSlaBreached,
      actualRtoMs,
      rtoThresholdMs,
      rtoSlaBreached,
    },
    restoreReport,
    errorMessage,
    conductedAt: nowRef.toISOString(),
  };

  // 4. Save drill outcome to dr_drills_log
  const insertSql = isPg
    ? `INSERT INTO dr_drills_log (
        drill_id, backup_id, status, actual_rpo_seconds, actual_rto_ms,
        rpo_sla_breached, rto_sla_breached, rpo_threshold_seconds,
        rto_threshold_ms, error_message, drill_report_json, conducted_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`
    : `INSERT INTO dr_drills_log (
        drill_id, backup_id, status, actual_rpo_seconds, actual_rto_ms,
        rpo_sla_breached, rto_sla_breached, rpo_threshold_seconds,
        rto_threshold_ms, error_message, drill_report_json, conducted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const insertParams = [
    drillId,
    effectiveBackupId,
    drillStatus,
    actualRpoSeconds,
    actualRtoMs,
    isPg ? rpoSlaBreached : (rpoSlaBreached ? 1 : 0),
    isPg ? rtoSlaBreached : (rtoSlaBreached ? 1 : 0),
    rpoThresholdSeconds,
    rtoThresholdMs,
    errorMessage,
    JSON.stringify(drillReport),
    nowRef.toISOString(),
  ];

  await client.run(insertSql, insertParams);

  // 5. Dispatch SRE Alerts when appropriate (Zero-Emoji compliance)
  const dispatcher = alertDispatcher || dispatchAlertMultiChannel;

  if (drillStatus === DRILL_STATUS.FAILED) {
    const alertPayload = {
      ruleId: 'dr_drill_failed',
      name: `[CRITICAL] Аварийное завершение DR-учений для бэкапа ${effectiveBackupId}`,
      severity: 'critical',
      message: `Учения катастрофоустойчивости #${drillId} завершились критическим сбоем: ${errorMessage}`,
      localization: 'src-server/backup/dr-drill-service.js:executeDisasterRecoveryDrill',
      rootCause: `Сбой восстановления или повреждение контейнера резервной копии: ${errorMessage}`,
      actionRequired: 'Проверить целостность хранилища бэкапов и журнал restore_verifications',
      deepLink: 'http://crm.localhost/backoffice2?tab=backups',
      startedAt: nowRef.toISOString(),
    };
    try {
      await dispatcher(alertPayload);
    } catch {
      // alert failure must not abort drill logging
    }
  } else if (drillStatus === DRILL_STATUS.SLA_BREACHED) {
    const breachReasons = [];
    if (rpoSlaBreached) {
      breachReasons.push(`RPO превышен: ${actualRpoSeconds}s (порог: ${rpoThresholdSeconds}s)`);
    }
    if (rtoSlaBreached) {
      breachReasons.push(`RTO превышен: ${actualRtoMs}ms (порог: ${rtoThresholdMs}ms)`);
    }

    const alertPayload = {
      ruleId: 'dr_drill_sla_breach',
      name: `[WARNING] DR-учения #${drillId} выявили нарушение SLA катастрофоустойчивости`,
      severity: 'warning',
      message: `Нарушение порогов SLA: ${breachReasons.join('; ')}`,
      localization: 'src-server/backup/dr-drill-service.js:executeDisasterRecoveryDrill',
      rootCause: 'Задержка создания резервных копий или деградация времени развёртывания',
      actionRequired: 'Проверить периодичность создания бэкапов и вычислительные ресурсы сервера',
      deepLink: 'http://crm.localhost/backoffice2?tab=backups',
      startedAt: nowRef.toISOString(),
    };
    try {
      await dispatcher(alertPayload);
    } catch {
      // alert failure must not abort drill logging
    }
  }

  return {
    drillId,
    backupId: effectiveBackupId,
    status: drillStatus,
    actualRpoSeconds,
    actualRtoMs,
    rpoSlaBreached,
    rtoSlaBreached,
    rpoThresholdSeconds,
    rtoThresholdMs,
    errorMessage,
    details: drillReport,
    conductedAt: nowRef.toISOString(),
  };
}

/**
 * Lists DR drill records with optional status filtering
 */
export async function listDrDrills({
  client,
  status = null,
  limit = 50,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const whereClauses = [];
  const params = [];

  if (status) {
    params.push(status);
    whereClauses.push(`status = ${isPg ? `$${params.length}` : '?'}`);
  }

  let sql = 'SELECT * FROM dr_drills_log';
  if (whereClauses.length > 0) {
    sql += ` WHERE ${whereClauses.join(' AND ')}`;
  }
  sql += ` ORDER BY id DESC LIMIT ${Number(limit) || 50}`;

  const rows = await client.all(sql, params);
  return (rows || []).map(normalizeDrillRow);
}

/**
 * Gets details of a specific DR drill
 */
export async function getDrDrillDetails({ client, drillId }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!drillId) throw new Error('[CRITICAL] drillId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? 'SELECT * FROM dr_drills_log WHERE drill_id = $1'
    : 'SELECT * FROM dr_drills_log WHERE drill_id = ?';

  const row = await client.get(sql, [drillId]);
  return normalizeDrillRow(row);
}
