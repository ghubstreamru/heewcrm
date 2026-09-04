import crypto from 'node:crypto';
import { DIALECTS } from '../db/dialect.js';
import { getCorrelationId } from '../telemetry/trace-context.js';
import {
  isPoisonPill,
  moveToDeadLetterQueue,
  FAILURE_REASON,
  POISON_SEVERITY,
} from './dead-letter-queue.js';
import { recordJobExecution } from '../telemetry/metrics.js';

/**
 * Enterprise Job Queue
 * Implements D5.3.1: Persistent queue, priority, attempts, progress & cancellation
 */

export const JOB_STATUS = {
  PENDING: 'pending',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELED: 'canceled',
  RETRYING: 'retrying',
};

export const PRIORITY = {
  MIN: 1,
  LOW: 25,
  DEFAULT: 50,
  HIGH: 75,
  CRITICAL: 100,
  MAX: 100,
};

/**
 * Normalizes a raw database row into a typed Job object
 * @param {object} row
 * @returns {object|null}
 */
export function normalizeJobRow(row) {
  if (!row) return null;

  let parsedPayload = null;
  if (row.payload) {
    try {
      parsedPayload = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
    } catch {
      parsedPayload = row.payload;
    }
  }

  let parsedResult = null;
  if (row.result_payload) {
    try {
      parsedResult = typeof row.result_payload === 'string' ? JSON.parse(row.result_payload) : row.result_payload;
    } catch {
      parsedResult = row.result_payload;
    }
  }

  return {
    id: row.id,
    clinicId: row.clinic_id,
    jobType: row.job_type,
    payload: parsedPayload,
    status: row.status,
    priority: Number(row.priority ?? PRIORITY.DEFAULT),
    attempts: Number(row.attempts ?? 0),
    maxAttempts: Number(row.max_attempts ?? 3),
    progressPercent: Number(row.progress_percent ?? 0),
    progressMessage: row.progress_message || '',
    resultPayload: parsedResult,
    lastError: row.last_error || null,
    idempotencyKey: row.idempotency_key || null,
    cancellationRequested: Boolean(row.cancellation_requested),
    cancelReason: row.cancel_reason || '',
    lockedBy: row.locked_by || null,
    lockedAt: row.locked_at || null,
    scheduledFor: row.scheduled_for || null,
    startedAt: row.started_at || null,
    completedAt: row.completed_at || null,
    createdByAccountId: row.created_by_account_id || null,
    correlationId: row.correlation_id || null,
    parentJobId: row.parent_job_id || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Initializes the persistent job_queue table and indexes
 * @param {import('../db/database-client.js').DatabaseClient} client
 */
export async function initializeJobQueueSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const idType = isPg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const boolType = isPg ? 'BOOLEAN DEFAULT false' : 'BOOLEAN DEFAULT 0';

  await client.exec(`
    CREATE TABLE IF NOT EXISTS job_queue (
      id ${idType},
      clinic_id INTEGER NOT NULL,
      job_type TEXT NOT NULL,
      payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'running', 'completed', 'failed', 'canceled', 'retrying')),
      priority INTEGER NOT NULL DEFAULT 50 CHECK(priority >= 1 AND priority <= 100),
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 3,
      progress_percent INTEGER NOT NULL DEFAULT 0 CHECK(progress_percent >= 0 AND progress_percent <= 100),
      progress_message TEXT DEFAULT '',
      result_payload TEXT DEFAULT NULL,
      last_error TEXT DEFAULT NULL,
      idempotency_key TEXT DEFAULT NULL,
      cancellation_requested ${boolType},
      cancel_reason TEXT DEFAULT '',
      locked_by TEXT DEFAULT NULL,
      locked_at DATETIME DEFAULT NULL,
      scheduled_for DATETIME DEFAULT CURRENT_TIMESTAMP,
      started_at DATETIME DEFAULT NULL,
      completed_at DATETIME DEFAULT NULL,
      created_by_account_id INTEGER DEFAULT NULL,
      correlation_id TEXT DEFAULT NULL,
      parent_job_id INTEGER DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_job_queue_claim ON job_queue(status, priority, id);
    CREATE INDEX IF NOT EXISTS idx_job_queue_tenant ON job_queue(clinic_id, status);
    CREATE INDEX IF NOT EXISTS idx_job_queue_idempotency ON job_queue(clinic_id, idempotency_key);
    CREATE INDEX IF NOT EXISTS idx_job_queue_cleanup ON job_queue(status, completed_at);
    CREATE INDEX IF NOT EXISTS idx_job_queue_correlation ON job_queue(clinic_id, correlation_id);
  `);

  try {
    await client.exec(`ALTER TABLE job_queue ADD COLUMN correlation_id TEXT DEFAULT NULL`);
  } catch {
    // Column may already exist
  }
  try {
    await client.exec(`ALTER TABLE job_queue ADD COLUMN parent_job_id INTEGER DEFAULT NULL`);
  } catch {
    // Column may already exist
  }
}

/**
 * Enqueues a new background job with optional priority and idempotency key
 */
export async function enqueueJob({
  client,
  clinicId,
  jobType,
  payload = {},
  priority = PRIORITY.DEFAULT,
  maxAttempts = 3,
  scheduledFor = null,
  idempotencyKey = null,
  accountId = null,
  correlationId = null,
  parentJobId = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for tenant isolation');
  if (!jobType || typeof jobType !== 'string') throw new Error('[CRITICAL] jobType must be a non-empty string');

  const resolvedCorrelationId = String(correlationId || getCorrelationId() || crypto.randomUUID());
  const resolvedParentJobId = parentJobId !== null && parentJobId !== undefined ? Number(parentJobId) : null;
  const parsedPriority = Math.max(PRIORITY.MIN, Math.min(PRIORITY.MAX, Math.round(Number(priority) || PRIORITY.DEFAULT)));
  const parsedMaxAttempts = Math.max(1, Math.round(Number(maxAttempts) || 3));
  const isPg = client.dialect === DIALECTS.POSTGRES;

  // Idempotency check
  if (idempotencyKey) {
    const existingSql = isPg
      ? 'SELECT * FROM job_queue WHERE clinic_id = $1 AND idempotency_key = $2'
      : 'SELECT * FROM job_queue WHERE clinic_id = ? AND idempotency_key = ?';
    const existing = await client.get(existingSql, [clinicId, idempotencyKey]);
    if (existing) {
      return normalizeJobRow(existing);
    }
  }

  const payloadStr = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
  const scheduledIso = scheduledFor ? new Date(scheduledFor).toISOString() : new Date().toISOString();

  const insertSql = isPg
    ? `INSERT INTO job_queue (
        clinic_id, job_type, payload, status, priority, attempts, max_attempts,
        progress_percent, progress_message, result_payload, last_error, idempotency_key,
        cancellation_requested, cancel_reason, locked_by, locked_at, scheduled_for,
        started_at, completed_at, created_by_account_id, correlation_id, parent_job_id
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`
    : `INSERT INTO job_queue (
        clinic_id, job_type, payload, status, priority, attempts, max_attempts,
        progress_percent, progress_message, result_payload, last_error, idempotency_key,
        cancellation_requested, cancel_reason, locked_by, locked_at, scheduled_for,
        started_at, completed_at, created_by_account_id, correlation_id, parent_job_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const params = [
    clinicId,
    jobType,
    payloadStr,
    JOB_STATUS.PENDING,
    parsedPriority,
    0,
    parsedMaxAttempts,
    0,
    '',
    null,
    null,
    idempotencyKey || null,
    isPg ? false : 0,
    '',
    null,
    null,
    scheduledIso,
    null,
    null,
    accountId || null,
    resolvedCorrelationId,
    resolvedParentJobId,
  ];

  const res = await client.run(insertSql, params);
  const jobId = res.id;

  const selectSql = isPg
    ? 'SELECT * FROM job_queue WHERE clinic_id = $1 AND id = $2'
    : 'SELECT * FROM job_queue WHERE clinic_id = ? AND id = ?';
  const row = await client.get(selectSql, [clinicId, jobId]);

  return normalizeJobRow(row);
}

/**
 * Atomically claims the next highest-priority eligible job for execution
 */
export async function claimNextJob({
  client,
  workerId = 'worker-default',
  supportedJobTypes = null,
  clinicId = null,
  concurrencyLimits = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  return client.withTransaction(async (tx) => {
    // 1. Check Global Concurrency Cap
    if (concurrencyLimits?.maxGlobal && concurrencyLimits.maxGlobal > 0) {
      const globalRunning = await tx.get("SELECT COUNT(*) as count FROM job_queue WHERE status = 'running'");
      if (Number(globalRunning?.count || 0) >= concurrencyLimits.maxGlobal) {
        return null;
      }
    }

    // Build candidate selection query
    const nowIso = new Date().toISOString();
    const params = [nowIso];
    let whereConditions = [
      "status IN ('pending', 'retrying')",
      isPg ? 'cancellation_requested = false' : 'cancellation_requested = 0',
      isPg ? '(scheduled_for IS NULL OR scheduled_for <= $1)' : '(scheduled_for IS NULL OR scheduled_for <= ?)',
    ];

    if (clinicId) {
      params.push(clinicId);
      whereConditions.push(`clinic_id = ${isPg ? `$${params.length}` : '?'}`);
    }

    if (Array.isArray(supportedJobTypes) && supportedJobTypes.length > 0) {
      const typePlaceholders = supportedJobTypes.map((type) => {
        params.push(type);
        return isPg ? `$${params.length}` : '?';
      }).join(', ');
      whereConditions.push(`job_type IN (${typePlaceholders})`);
    }

    const whereClause = whereConditions.join(' AND ');
    const candidateLimit = concurrencyLimits ? 50 : 1;
    const candidateSql = `SELECT id, clinic_id, job_type, priority, status FROM job_queue WHERE ${whereClause} ORDER BY priority DESC, id ASC LIMIT ${candidateLimit}`;

    const candidates = await tx.all(candidateSql, params);
    if (!candidates || candidates.length === 0) {
      return null;
    }

    let candidate = null;
    if (concurrencyLimits) {
      // Fetch active running jobs grouped by clinic and by job type
      const runningClinicRows = await tx.all("SELECT clinic_id, COUNT(*) as cnt FROM job_queue WHERE status = 'running' GROUP BY clinic_id");
      const clinicRunningMap = new Map((runningClinicRows || []).map((r) => [r.clinic_id, Number(r.cnt || 0)]));

      const runningTypeRows = await tx.all("SELECT job_type, COUNT(*) as cnt FROM job_queue WHERE status = 'running' GROUP BY job_type");
      const typeRunningMap = new Map((runningTypeRows || []).map((r) => [r.job_type, Number(r.cnt || 0)]));

      for (const c of candidates) {
        if (concurrencyLimits.maxPerClinic && (clinicRunningMap.get(c.clinic_id) || 0) >= concurrencyLimits.maxPerClinic) {
          continue; // Fair Share: clinic concurrency cap reached, yield to other clinics
        }
        if (concurrencyLimits.maxPerType && concurrencyLimits.maxPerType[c.job_type] && (typeRunningMap.get(c.job_type) || 0) >= concurrencyLimits.maxPerType[c.job_type]) {
          continue; // Job type cap reached, skip
        }
        candidate = c;
        break;
      }

      if (!candidate) {
        return null;
      }
    } else {
      candidate = candidates[0];
    }

    // Atomically transition candidate to running
    const updateSql = isPg
      ? `UPDATE job_queue SET status = 'running', locked_by = $1, locked_at = CURRENT_TIMESTAMP, started_at = COALESCE(started_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND status IN ('pending', 'retrying')`
      : `UPDATE job_queue SET status = 'running', locked_by = ?, locked_at = CURRENT_TIMESTAMP, started_at = COALESCE(started_at, CURRENT_TIMESTAMP), updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('pending', 'retrying')`;

    const updateRes = await tx.run(updateSql, [workerId, candidate.id]);
    if (updateRes.changes === 0) {
      return null; // Race condition with another worker
    }

    const selectSql = isPg
      ? 'SELECT * FROM job_queue WHERE id = $1'
      : 'SELECT * FROM job_queue WHERE id = ?';
    const row = await tx.get(selectSql, [candidate.id]);

    return normalizeJobRow(row);
  });
}

/**
 * Updates job execution progress and cooperatively reports cancellation status
 */
export async function updateJobProgress({
  client,
  jobId,
  progressPercent,
  progressMessage = '',
  clinicId = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!jobId) throw new Error('[CRITICAL] jobId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const selectSql = isPg
    ? 'SELECT id, clinic_id, status, cancellation_requested, cancel_reason, progress_percent, progress_message FROM job_queue WHERE id = $1'
    : 'SELECT id, clinic_id, status, cancellation_requested, cancel_reason, progress_percent, progress_message FROM job_queue WHERE id = ?';

  const job = await client.get(selectSql, [jobId]);
  if (!job) {
    throw new Error(`[WARNING] Job ${jobId} not found`);
  }

  if (clinicId && Number(job.clinic_id) !== Number(clinicId)) {
    throw new Error(`[CRITICAL] Cross-tenant access forbidden: job ${jobId} does not belong to clinic ${clinicId}`);
  }

  const isCanceled = Boolean(job.cancellation_requested) || job.status === JOB_STATUS.CANCELED;

  if (isCanceled) {
    if (job.status !== JOB_STATUS.CANCELED) {
      const cancelSql = isPg
        ? `UPDATE job_queue SET status = 'canceled', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1`
        : `UPDATE job_queue SET status = 'canceled', completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
      await client.run(cancelSql, [jobId]);
    }
    return {
      success: true,
      canceled: true,
      progressPercent: Number(job.progress_percent || 0),
      progressMessage: job.progress_message || '',
      cancelReason: job.cancel_reason || '',
    };
  }

  const clampedPercent = Math.max(0, Math.min(100, Math.round(Number(progressPercent) || 0)));

  const updateSql = isPg
    ? 'UPDATE job_queue SET progress_percent = $1, progress_message = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3'
    : 'UPDATE job_queue SET progress_percent = ?, progress_message = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?';

  await client.run(updateSql, [clampedPercent, progressMessage, jobId]);

  return {
    success: true,
    canceled: false,
    progressPercent: clampedPercent,
    progressMessage,
  };
}

/**
 * Marks a job as completed with its final result payload
 */
export async function completeJob({
  client,
  jobId,
  resultPayload = null,
  clinicId = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!jobId) throw new Error('[CRITICAL] jobId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const currentJob = await getJob({ client, jobId, clinicId });
  if (!currentJob) {
    throw new Error(`[WARNING] Job ${jobId} not found`);
  }

  if (currentJob.status === JOB_STATUS.CANCELED) {
    throw new Error(`[WARNING] Cannot complete canceled job ${jobId}`);
  }
  if (currentJob.status === JOB_STATUS.FAILED) {
    throw new Error(`[WARNING] Cannot complete failed job ${jobId}`);
  }

  const resultStr = typeof resultPayload === 'string' ? resultPayload : JSON.stringify(resultPayload ?? {});

  const updateSql = isPg
    ? `UPDATE job_queue SET status = 'completed', progress_percent = 100, result_payload = $1, completed_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $2`
    : `UPDATE job_queue SET status = 'completed', progress_percent = 100, result_payload = ?, completed_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;

  await client.run(updateSql, [resultStr, jobId]);

  const durationSec = currentJob.startedAt
    ? Math.max(0, (Date.now() - new Date(currentJob.startedAt).getTime()) / 1000)
    : (currentJob.lockedAt ? Math.max(0, (Date.now() - new Date(currentJob.lockedAt).getTime()) / 1000) : 0);

  recordJobExecution({
    jobType: currentJob.jobType,
    status: 'completed',
    durationSec,
    clinicId: currentJob.clinicId,
  });

  return getJob({ client, jobId, clinicId });
}

/**
 * Handles job failure with attempt counting and exponential backoff retry
 */
export async function failJob({
  client,
  jobId,
  error,
  retryDelayMs = null,
  clinicId = null,
  autoDlq = false,
  alertDispatcher = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!jobId) throw new Error('[CRITICAL] jobId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const currentJob = await getJob({ client, jobId, clinicId });
  if (!currentJob) {
    throw new Error(`[WARNING] Job ${jobId} not found`);
  }

  if (currentJob.status === JOB_STATUS.COMPLETED) {
    throw new Error(`[WARNING] Cannot fail completed job ${jobId}`);
  }
  if (currentJob.status === JOB_STATUS.CANCELED) {
    throw new Error(`[WARNING] Cannot fail canceled job ${jobId}`);
  }

  const errorStr = error instanceof Error ? `${error.message}\n${error.stack || ''}`.trim() : String(error);
  const nextAttempts = (currentJob.attempts || 0) + 1;
  const durationSec = currentJob.startedAt
    ? Math.max(0, (Date.now() - new Date(currentJob.startedAt).getTime()) / 1000)
    : (currentJob.lockedAt ? Math.max(0, (Date.now() - new Date(currentJob.lockedAt).getTime()) / 1000) : 0);

  // Check for immediate poison pill condition
  const poisonCheck = isPoisonPill(error, currentJob);
  if (autoDlq && poisonCheck.isPoison && poisonCheck.reason !== FAILURE_REASON.EXHAUSTED_MAX_ATTEMPTS) {
    recordJobExecution({
      jobType: currentJob.jobType,
      status: 'failed',
      durationSec,
      clinicId: currentJob.clinicId,
    });
    const dlqRecord = await moveToDeadLetterQueue({
      client,
      jobId,
      clinicId,
      failureReason: poisonCheck.reason,
      errorDetails: errorStr,
      poisonSeverity: poisonCheck.severity,
      alertDispatcher,
    });
    return {
      status: JOB_STATUS.FAILED,
      attempts: nextAttempts,
      maxAttempts: currentJob.maxAttempts,
      finalError: errorStr,
      isPoisonPill: true,
      dlq: dlqRecord,
    };
  }

  if (nextAttempts < currentJob.maxAttempts) {
    // Exponential backoff: 1s, 2s, 4s, 8s... capped at 60s
    const delay = retryDelayMs !== null ? retryDelayMs : Math.min(1000 * Math.pow(2, nextAttempts - 1), 60000);
    const scheduledFor = new Date(Date.now() + delay).toISOString();

    const retrySql = isPg
      ? `UPDATE job_queue SET status = 'retrying', attempts = $1, last_error = $2, scheduled_for = $3, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $4`
      : `UPDATE job_queue SET status = 'retrying', attempts = ?, last_error = ?, scheduled_for = ?, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;

    await client.run(retrySql, [nextAttempts, errorStr, scheduledFor, jobId]);

    recordJobExecution({
      jobType: currentJob.jobType,
      status: 'retrying',
      durationSec,
      clinicId: currentJob.clinicId,
    });

    return {
      status: JOB_STATUS.RETRYING,
      attempts: nextAttempts,
      maxAttempts: currentJob.maxAttempts,
      retryDelayMs: delay,
      scheduledFor,
      lastError: errorStr,
    };
  }

  // Exhausted all retry attempts
  const failSql = isPg
    ? `UPDATE job_queue SET status = 'failed', attempts = $1, last_error = $2, completed_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $3`
    : `UPDATE job_queue SET status = 'failed', attempts = ?, last_error = ?, completed_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;

  await client.run(failSql, [nextAttempts, errorStr, jobId]);

  recordJobExecution({
    jobType: currentJob.jobType,
    status: 'failed',
    durationSec,
    clinicId: currentJob.clinicId,
  });

  let dlqRecord = null;
  if (autoDlq) {
    dlqRecord = await moveToDeadLetterQueue({
      client,
      jobId,
      clinicId,
      failureReason: FAILURE_REASON.EXHAUSTED_MAX_ATTEMPTS,
      errorDetails: errorStr,
      poisonSeverity: POISON_SEVERITY.HIGH,
      alertDispatcher,
    });
  }

  return {
    status: JOB_STATUS.FAILED,
    attempts: nextAttempts,
    maxAttempts: currentJob.maxAttempts,
    finalError: errorStr,
    dlq: dlqRecord,
  };
}

/**
 * Cancels a job immediately if pending/retrying, or requests graceful cancellation if running
 */
export async function cancelJob({
  client,
  jobId,
  clinicId = null,
  reason = 'Canceled by user',
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!jobId) throw new Error('[CRITICAL] jobId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const currentJob = await getJob({ client, jobId, clinicId });
  if (!currentJob) {
    throw new Error(`[WARNING] Job ${jobId} not found`);
  }

  if (currentJob.status === JOB_STATUS.COMPLETED) {
    return { success: false, reason: 'Cannot cancel already completed job' };
  }
  if (currentJob.status === JOB_STATUS.FAILED) {
    return { success: false, reason: 'Cannot cancel already failed job' };
  }
  if (currentJob.status === JOB_STATUS.CANCELED) {
    return { success: true, immediate: true, reason: 'Job is already canceled' };
  }

  if (currentJob.status === JOB_STATUS.PENDING || currentJob.status === JOB_STATUS.RETRYING) {
    const cancelSql = isPg
      ? `UPDATE job_queue SET status = 'canceled', cancellation_requested = $1, cancel_reason = $2, completed_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $3`
      : `UPDATE job_queue SET status = 'canceled', cancellation_requested = ?, cancel_reason = ?, completed_at = CURRENT_TIMESTAMP, locked_by = NULL, locked_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;

    await client.run(cancelSql, [isPg ? true : 1, reason, jobId]);

    return {
      success: true,
      immediate: true,
      status: JOB_STATUS.CANCELED,
      cancelReason: reason,
    };
  }

  // If job is currently RUNNING, mark cancellation_requested for graceful worker termination
  const requestSql = isPg
    ? `UPDATE job_queue SET cancellation_requested = $1, cancel_reason = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`
    : `UPDATE job_queue SET cancellation_requested = ?, cancel_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;

  await client.run(requestSql, [isPg ? true : 1, reason, jobId]);

  return {
    success: true,
    immediate: false,
    requested: true,
    status: JOB_STATUS.RUNNING,
    cancelReason: reason,
  };
}

/**
 * Retrieves a single job by id with tenant isolation
 */
export async function getJob({ client, jobId, clinicId = null }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!jobId) return null;

  const isPg = client.dialect === DIALECTS.POSTGRES;

  let sql;
  let params;

  if (clinicId) {
    sql = isPg
      ? 'SELECT * FROM job_queue WHERE clinic_id = $1 AND id = $2'
      : 'SELECT * FROM job_queue WHERE clinic_id = ? AND id = ?';
    params = [clinicId, jobId];
  } else {
    sql = isPg
      ? 'SELECT * FROM job_queue WHERE id = $1'
      : 'SELECT * FROM job_queue WHERE id = ?';
    params = [jobId];
  }

  const row = await client.get(sql, params);
  return normalizeJobRow(row);
}

/**
 * Lists jobs for a tenant with optional status and jobType filtering
 */
export async function listJobs({
  client,
  clinicId,
  status = null,
  jobType = null,
  limit = 50,
  offset = 0,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for tenant isolation');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const whereParts = [`clinic_id = ${isPg ? '$1' : '?'}`];
  const params = [clinicId];

  if (status) {
    params.push(status);
    whereParts.push(`status = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (jobType) {
    params.push(jobType);
    whereParts.push(`job_type = ${isPg ? `$${params.length}` : '?'}`);
  }

  const safeLimit = Math.max(1, Math.min(200, Number(limit) || 50));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const sql = `SELECT * FROM job_queue WHERE ${whereParts.join(' AND ')} ORDER BY id DESC LIMIT ${safeLimit} OFFSET ${safeOffset}`;

  const rows = await client.all(sql, params);
  return (rows || []).map(normalizeJobRow);
}

// Re-export Dead Letter Queue functionality for unified entry point
export {
  initializeDeadLetterQueueSchema,
  moveToDeadLetterQueue,
  replayDeadLetterJob,
  discardDeadLetterJob,
  getDeadLetterJob,
  listDeadLetterJobs,
  isPoisonPill,
  JobCircuitBreaker,
  globalJobCircuitBreaker,
  DLQ_REPLAY_STATUS,
  POISON_SEVERITY,
  FAILURE_REASON,
} from './dead-letter-queue.js';

// Re-export Distributed Worker Locking & Graceful Shutdown functionality
export {
  initializeWorkerLockingSchema,
  registerWorker,
  sendWorkerHeartbeat,
  renewJobLock,
  reclaimStalledJobs,
  GracefulShutdownManager,
  WORKER_STATUS,
} from './worker-locking.js';

// Re-export Job Scheduler, Rate Limits & Concurrency functionality
export {
  initializeJobSchedulerSchema,
  createJobSchedule,
  getJobSchedule,
  listJobSchedules,
  updateJobSchedule,
  deleteJobSchedule,
  checkJobRateLimit,
  checkConcurrencyLimits,
  tickScheduler,
  computeNextCronRun,
  parseCronExpression,
  parseCronField,
  normalizeCronExpression,
  getDatePartsInTimezone,
  MISSED_RUN_POLICY,
} from './job-scheduler.js';

