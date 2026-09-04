import { DIALECTS } from '../db/dialect.js';
import { dispatchAlertMultiChannel } from '../telemetry/alerts.js';
import { enqueueJob } from './job-queue.js';

/**
 * Dead Letter Queue (DLQ) & Poison Pill Isolation
 * Implements D5.3.2: Persistent DLQ, poison pill quarantine, SRE alerts & Circuit Breaker
 */

export const DLQ_REPLAY_STATUS = {
  UNRESOLVED: 'unresolved',
  REPLAYED: 'replayed',
  DISCARDED: 'discarded',
  ARCHIVED: 'archived',
};

export const POISON_SEVERITY = {
  CRITICAL: 'critical',
  HIGH: 'high',
  WARNING: 'warning',
};

export const FAILURE_REASON = {
  EXHAUSTED_MAX_ATTEMPTS: 'EXHAUSTED_MAX_ATTEMPTS',
  POISON_PILL_CRASH: 'POISON_PILL_CRASH',
  MALFORMED_PAYLOAD: 'MALFORMED_PAYLOAD',
  SECURITY_VIOLATION: 'SECURITY_VIOLATION',
  MANUAL_ISOLATION: 'MANUAL_ISOLATION',
};

/**
 * Normalizes a raw DLQ database row
 */
export function normalizeDlqRow(row) {
  if (!row) return null;

  let parsedPayload = null;
  if (row.payload) {
    try {
      parsedPayload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
    } catch {
      parsedPayload = row.payload;
    }
  }

  return {
    id: row.id,
    originalJobId: row.original_job_id,
    clinicId: row.clinic_id,
    jobType: row.job_type,
    payload: parsedPayload,
    failureReason: row.failure_reason,
    errorDetails: row.error_details || '',
    attempts: Number(row.attempts || 1),
    workerId: row.worker_id || null,
    poisonSeverity: row.poison_severity || POISON_SEVERITY.HIGH,
    correlationId: row.correlation_id || null,
    isolatedAt: row.isolated_at,
    replayStatus: row.replay_status,
    replayedJobId: row.replayed_job_id || null,
    replayedAt: row.replayed_at || null,
    replayedByAccountId: row.replayed_by_account_id || null,
    resolutionNotes: row.resolution_notes || '',
  };
}

/**
 * Evaluates whether an error constitutes a poison pill requiring immediate isolation
 */
export function isPoisonPill(error, job = null) {
  if (!error) return { isPoison: false };

  const errorStr = error instanceof Error ? `${error.message}\n${error.stack || ''}` : String(error);
  const errorCode = error?.code || '';

  // 1. Explicit poison pill markers or codes
  if (error?.isPoisonPill === true || errorCode === 'POISON_PILL') {
    return {
      isPoison: true,
      severity: POISON_SEVERITY.CRITICAL,
      reason: FAILURE_REASON.POISON_PILL_CRASH,
    };
  }

  // 2. Syntax / Malformed payload corruptions
  if (
    errorCode === 'MALFORMED_PAYLOAD' ||
    errorStr.includes('Unexpected token') ||
    errorStr.includes('JSON.parse') ||
    errorStr.includes('Malformed JSON')
  ) {
    return {
      isPoison: true,
      severity: POISON_SEVERITY.CRITICAL,
      reason: FAILURE_REASON.MALFORMED_PAYLOAD,
    };
  }

  // 3. Security violations
  if (
    errorCode === 'SECURITY_VIOLATION' ||
    errorStr.includes('Directory traversal') ||
    errorStr.includes('Cross-tenant access forbidden') ||
    errorStr.includes('EICAR')
  ) {
    return {
      isPoison: true,
      severity: POISON_SEVERITY.CRITICAL,
      reason: FAILURE_REASON.SECURITY_VIOLATION,
    };
  }

  // 4. Exhausted attempts
  if (job && job.attempts >= job.maxAttempts) {
    return {
      isPoison: true,
      severity: POISON_SEVERITY.HIGH,
      reason: FAILURE_REASON.EXHAUSTED_MAX_ATTEMPTS,
    };
  }

  return { isPoison: false };
}

/**
 * Circuit Breaker per job type to isolate cascading failures
 */
export class JobCircuitBreaker {
  constructor(options = {}) {
    this.threshold = options.threshold || 5;
    this.cooldownMs = options.cooldownMs || 30000;
    this.circuits = new Map();
  }

  _getKey(clinicId, jobType) {
    return `${clinicId || 'global'}:${jobType}`;
  }

  recordFailure(clinicId, jobType) {
    const key = this._getKey(clinicId, jobType);
    const current = this.circuits.get(key) || { failureCount: 0, state: 'CLOSED', openedAt: null };
    current.failureCount += 1;

    if (current.failureCount >= this.threshold) {
      current.state = 'OPEN';
      current.openedAt = Date.now();
    }

    this.circuits.set(key, current);
    return current;
  }

  recordSuccess(clinicId, jobType) {
    const key = this._getKey(clinicId, jobType);
    this.circuits.set(key, { failureCount: 0, state: 'CLOSED', openedAt: null });
  }

  isCircuitOpen(clinicId, jobType) {
    const key = this._getKey(clinicId, jobType);
    const circuit = this.circuits.get(key);
    if (!circuit || circuit.state === 'CLOSED') {
      return false;
    }

    if (circuit.state === 'OPEN') {
      const elapsed = Date.now() - (circuit.openedAt || 0);
      if (elapsed >= this.cooldownMs) {
        // Cooldown passed: transition to HALF_OPEN to allow canary attempt
        circuit.state = 'HALF_OPEN';
        return false;
      }
      return true;
    }

    return false;
  }

  reset(clinicId, jobType) {
    const key = this._getKey(clinicId, jobType);
    this.circuits.delete(key);
  }

  clear() {
    this.circuits.clear();
  }
}

export const globalJobCircuitBreaker = new JobCircuitBreaker();

/**
 * Initializes the Dead Letter Queue table and indexes
 */
export async function initializeDeadLetterQueueSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const idType = isPg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

  await client.exec(`
    CREATE TABLE IF NOT EXISTS job_dead_letter_queue (
      id ${idType},
      original_job_id INTEGER NOT NULL,
      clinic_id INTEGER NOT NULL,
      job_type TEXT NOT NULL,
      payload TEXT NOT NULL,
      failure_reason TEXT NOT NULL,
      error_details TEXT DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 1,
      worker_id TEXT DEFAULT NULL,
      poison_severity TEXT NOT NULL DEFAULT 'high' CHECK(poison_severity IN ('critical', 'high', 'warning')),
      isolated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      replay_status TEXT NOT NULL DEFAULT 'unresolved' CHECK(replay_status IN ('unresolved', 'replayed', 'discarded', 'archived')),
      replayed_job_id INTEGER DEFAULT NULL,
      replayed_at DATETIME DEFAULT NULL,
      replayed_by_account_id INTEGER DEFAULT NULL,
      resolution_notes TEXT DEFAULT '',
      correlation_id TEXT DEFAULT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_dlq_clinic ON job_dead_letter_queue(clinic_id, isolated_at);
    CREATE INDEX IF NOT EXISTS idx_dlq_status ON job_dead_letter_queue(replay_status, poison_severity);
    CREATE INDEX IF NOT EXISTS idx_dlq_original_job ON job_dead_letter_queue(original_job_id);
    CREATE INDEX IF NOT EXISTS idx_dlq_correlation ON job_dead_letter_queue(clinic_id, correlation_id);
  `);

  try {
    await client.exec(`ALTER TABLE job_dead_letter_queue ADD COLUMN correlation_id TEXT DEFAULT NULL`);
  } catch {
    // Column may already exist
  }
}

/**
 * Isolates a job into the Dead Letter Queue and triggers SRE alerts
 */
export async function moveToDeadLetterQueue({
  client,
  jobId,
  clinicId = null,
  failureReason = FAILURE_REASON.EXHAUSTED_MAX_ATTEMPTS,
  errorDetails = '',
  workerId = null,
  poisonSeverity = POISON_SEVERITY.HIGH,
  alertDispatcher = null,
  circuitBreaker = globalJobCircuitBreaker,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!jobId) throw new Error('[CRITICAL] jobId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  // 1. Fetch original job details
  const selectSql = isPg
    ? 'SELECT * FROM job_queue WHERE id = $1'
    : 'SELECT * FROM job_queue WHERE id = ?';
  const rawJob = await client.get(selectSql, [jobId]);
  if (!rawJob) {
    throw new Error(`[WARNING] Original job ${jobId} not found`);
  }

  if (clinicId && Number(rawJob.clinic_id) !== Number(clinicId)) {
    throw new Error(`[CRITICAL] Cross-tenant access forbidden: job ${jobId} does not belong to clinic ${clinicId}`);
  }

  const effectiveClinicId = rawJob.clinic_id;
  const jobType = rawJob.job_type;
  const payloadStr = typeof rawJob.payload === 'string' ? rawJob.payload : JSON.stringify(rawJob.payload ?? {});
  const attempts = Number(rawJob.attempts || 1);
  const errorStr = String(errorDetails || rawJob.last_error || 'Unknown failure').trim();

  // 2. Mark original job as failed in job_queue
  const updateSql = isPg
    ? `UPDATE job_queue SET status = 'failed', last_error = $1, completed_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $2`
    : `UPDATE job_queue SET status = 'failed', last_error = ?, completed_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
  await client.run(updateSql, [errorStr, jobId]);

  const correlationId = rawJob.correlation_id || null;

  // 3. Insert into job_dead_letter_queue
  const insertSql = isPg
    ? `INSERT INTO job_dead_letter_queue (
        original_job_id, clinic_id, job_type, payload, failure_reason, error_details,
        attempts, worker_id, poison_severity, replay_status, correlation_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`
    : `INSERT INTO job_dead_letter_queue (
        original_job_id, clinic_id, job_type, payload, failure_reason, error_details,
        attempts, worker_id, poison_severity, replay_status, correlation_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const insertParams = [
    jobId,
    effectiveClinicId,
    jobType,
    payloadStr,
    failureReason,
    errorStr,
    attempts,
    workerId || rawJob.locked_by || null,
    poisonSeverity,
    DLQ_REPLAY_STATUS.UNRESOLVED,
    correlationId,
  ];

  const insertRes = await client.run(insertSql, insertParams);
  const dlqId = insertRes.id;

  // 4. Update circuit breaker tracking
  if (circuitBreaker) {
    circuitBreaker.recordFailure(effectiveClinicId, jobType);
  }

  // 5. Dispatch SRE Alert
  const severityBadge = poisonSeverity === POISON_SEVERITY.CRITICAL ? '[CRITICAL]' : '[WARNING]';
  const alertPayload = {
    ruleId: 'job_dlq_poison_pill',
    name: `${severityBadge} Фоновая задача #${jobId} (${jobType}) изолирована в DLQ`,
    severity: poisonSeverity === POISON_SEVERITY.CRITICAL ? 'critical' : 'warning',
    message: `Задача #${jobId} [${jobType}] клиники #${effectiveClinicId} переведена в Dead Letter Queue. Причина: ${failureReason}. Ошибка: ${errorStr.slice(0, 200)}`,
    localization: 'src-server/jobs/dead-letter-queue.js:moveToDeadLetterQueue',
    rootCause: `Неустранимый сбой задачи: ${failureReason}`,
    actionRequired: 'Исследовать инцидент в Backoffice, проверить payload или запустить replay после исправления',
    deepLink: 'http://crm.localhost/backoffice2?tab=telemetry',
    startedAt: new Date().toISOString(),
  };

  try {
    const dispatcher = alertDispatcher || dispatchAlertMultiChannel;
    await dispatcher(alertPayload);
  } catch {
    // SRE alert dispatch errors must not roll back DLQ quarantine
  }

  const selectDlqSql = isPg
    ? 'SELECT * FROM job_dead_letter_queue WHERE id = $1'
    : 'SELECT * FROM job_dead_letter_queue WHERE id = ?';
  const dlqRow = await client.get(selectDlqSql, [dlqId]);

  return normalizeDlqRow(dlqRow);
}

/**
 * Replays a dead-lettered job by creating a fresh job in job_queue
 */
export async function replayDeadLetterJob({
  client,
  dlqId,
  clinicId = null,
  accountId = null,
  customPayload = null,
  circuitBreaker = globalJobCircuitBreaker,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!dlqId) throw new Error('[CRITICAL] dlqId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const selectSql = isPg
    ? 'SELECT * FROM job_dead_letter_queue WHERE id = $1'
    : 'SELECT * FROM job_dead_letter_queue WHERE id = ?';
  const rawDlq = await client.get(selectSql, [dlqId]);
  if (!rawDlq) {
    throw new Error(`[WARNING] Dead letter queue entry ${dlqId} not found`);
  }

  if (clinicId && Number(rawDlq.clinic_id) !== Number(clinicId)) {
    throw new Error(`[CRITICAL] Cross-tenant access forbidden: DLQ ${dlqId} does not belong to clinic ${clinicId}`);
  }

  if (rawDlq.replay_status === DLQ_REPLAY_STATUS.REPLAYED) {
    throw new Error(`[WARNING] Dead letter queue entry ${dlqId} has already been replayed (job #${rawDlq.replayed_job_id})`);
  }

  const normalizedDlq = normalizeDlqRow(rawDlq);
  const replayedPayload = customPayload !== null ? customPayload : normalizedDlq.payload;

  // Enqueue new job in regular job_queue
  const newJob = await enqueueJob({
    client,
    clinicId: normalizedDlq.clinicId,
    jobType: normalizedDlq.jobType,
    payload: replayedPayload,
    priority: 50,
    maxAttempts: 3,
    accountId,
  });

  // Mark DLQ entry as replayed
  const updateSql = isPg
    ? `UPDATE job_dead_letter_queue SET replay_status = $1, replayed_job_id = $2, replayed_at = CURRENT_TIMESTAMP, replayed_by_account_id = $3 WHERE id = $4`
    : `UPDATE job_dead_letter_queue SET replay_status = ?, replayed_job_id = ?, replayed_at = CURRENT_TIMESTAMP, replayed_by_account_id = ? WHERE id = ?`;

  await client.run(updateSql, [
    DLQ_REPLAY_STATUS.REPLAYED,
    newJob.id,
    accountId || null,
    dlqId,
  ]);

  if (circuitBreaker) {
    circuitBreaker.recordSuccess(normalizedDlq.clinicId, normalizedDlq.jobType);
  }

  const updatedRow = await client.get(selectSql, [dlqId]);
  return {
    success: true,
    replayedJob: newJob,
    dlqEntry: normalizeDlqRow(updatedRow),
  };
}

/**
 * Discards a dead-lettered job with resolution notes
 */
export async function discardDeadLetterJob({
  client,
  dlqId,
  clinicId = null,
  accountId = null,
  notes = '',
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!dlqId) throw new Error('[CRITICAL] dlqId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const selectSql = isPg
    ? 'SELECT * FROM job_dead_letter_queue WHERE id = $1'
    : 'SELECT * FROM job_dead_letter_queue WHERE id = ?';
  const rawDlq = await client.get(selectSql, [dlqId]);
  if (!rawDlq) {
    throw new Error(`[WARNING] Dead letter queue entry ${dlqId} not found`);
  }

  if (clinicId && Number(rawDlq.clinic_id) !== Number(clinicId)) {
    throw new Error(`[CRITICAL] Cross-tenant access forbidden: DLQ ${dlqId} does not belong to clinic ${clinicId}`);
  }

  const updateSql = isPg
    ? `UPDATE job_dead_letter_queue SET replay_status = $1, resolution_notes = $2, replayed_by_account_id = $3 WHERE id = $4`
    : `UPDATE job_dead_letter_queue SET replay_status = ?, resolution_notes = ?, replayed_by_account_id = ? WHERE id = ?`;

  await client.run(updateSql, [
    DLQ_REPLAY_STATUS.DISCARDED,
    notes,
    accountId || null,
    dlqId,
  ]);

  const updatedRow = await client.get(selectSql, [dlqId]);
  return normalizeDlqRow(updatedRow);
}

/**
 * Retrieves a single DLQ entry
 */
export async function getDeadLetterJob({ client, dlqId, clinicId = null }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!dlqId) return null;

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = clinicId
    ? (isPg
        ? 'SELECT * FROM job_dead_letter_queue WHERE clinic_id = $1 AND id = $2'
        : 'SELECT * FROM job_dead_letter_queue WHERE clinic_id = ? AND id = ?')
    : (isPg
        ? 'SELECT * FROM job_dead_letter_queue WHERE id = $1'
        : 'SELECT * FROM job_dead_letter_queue WHERE id = ?');

  const params = clinicId ? [clinicId, dlqId] : [dlqId];
  const row = await client.get(sql, params);
  return normalizeDlqRow(row);
}

/**
 * Lists dead letter queue entries with filtering and tenant isolation
 */
export async function listDeadLetterJobs({
  client,
  clinicId,
  replayStatus = null,
  poisonSeverity = null,
  limit = 50,
  offset = 0,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for tenant isolation');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const whereParts = [`clinic_id = ${isPg ? '$1' : '?'}`];
  const params = [clinicId];

  if (replayStatus) {
    params.push(replayStatus);
    whereParts.push(`replay_status = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (poisonSeverity) {
    params.push(poisonSeverity);
    whereParts.push(`poison_severity = ${isPg ? `$${params.length}` : '?'}`);
  }

  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const sql = `SELECT * FROM job_dead_letter_queue WHERE ${whereParts.join(' AND ')} ORDER BY id DESC LIMIT ${safeLimit} OFFSET ${safeOffset}`;
  const rows = await client.all(sql, params);

  return (rows || []).map(normalizeDlqRow);
}
