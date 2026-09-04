import { DIALECTS } from '../db/dialect.js';
import { moveToDeadLetterQueue, POISON_SEVERITY } from './dead-letter-queue.js';

/**
 * Distributed Worker Locking & Graceful Shutdown
 * Implements D5.3.3: Distributed locking, heartbeats, stalled job recovery, and graceful shutdown
 */

export const WORKER_STATUS = {
  ALIVE: 'alive',
  DRAINING: 'draining',
  STOPPED: 'stopped',
  DEAD: 'dead',
};

/**
 * Normalizes raw worker heartbeat row
 */
export function normalizeWorkerRow(row) {
  if (!row) return null;
  return {
    workerId: row.worker_id,
    hostname: row.hostname,
    pid: Number(row.pid),
    status: row.status,
    activeJobsCount: Number(row.active_jobs_count || 0),
    lastHeartbeatAt: row.last_heartbeat_at,
    startedAt: row.started_at,
    stoppedAt: row.stopped_at || null,
  };
}

/**
 * Initializes the worker heartbeats table and indexes
 */
export async function initializeWorkerLockingSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  await client.exec(`
    CREATE TABLE IF NOT EXISTS worker_heartbeats (
      worker_id TEXT PRIMARY KEY,
      hostname TEXT NOT NULL,
      pid INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'alive' CHECK(status IN ('alive', 'draining', 'stopped', 'dead')),
      active_jobs_count INTEGER NOT NULL DEFAULT 0,
      last_heartbeat_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      stopped_at DATETIME DEFAULT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_worker_heartbeats_status ON worker_heartbeats(status, last_heartbeat_at);
  `);
}

/**
 * Registers a worker node in the heartbeats registry
 */
export async function registerWorker({
  client,
  workerId,
  hostname = 'localhost',
  pid = process.pid || 1,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!workerId) throw new Error('[CRITICAL] workerId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const sql = isPg
    ? `INSERT INTO worker_heartbeats (worker_id, hostname, pid, status, active_jobs_count, last_heartbeat_at, started_at)
       VALUES ($1, $2, $3, $4, $5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT (worker_id) DO UPDATE SET hostname = $2, pid = $3, status = $4, last_heartbeat_at = CURRENT_TIMESTAMP, stopped_at = NULL`
    : `INSERT INTO worker_heartbeats (worker_id, hostname, pid, status, active_jobs_count, last_heartbeat_at, started_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT(worker_id) DO UPDATE SET hostname = excluded.hostname, pid = excluded.pid, status = 'alive', last_heartbeat_at = CURRENT_TIMESTAMP, stopped_at = NULL`;

  await client.run(sql, [workerId, hostname, pid, WORKER_STATUS.ALIVE, 0]);

  const selectSql = isPg
    ? 'SELECT * FROM worker_heartbeats WHERE worker_id = $1'
    : 'SELECT * FROM worker_heartbeats WHERE worker_id = ?';
  const row = await client.get(selectSql, [workerId]);

  return normalizeWorkerRow(row);
}

/**
 * Sends a periodic heartbeat for an active worker node
 */
export async function sendWorkerHeartbeat({
  client,
  workerId,
  activeJobsCount = 0,
  status = WORKER_STATUS.ALIVE,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!workerId) throw new Error('[CRITICAL] workerId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const sql = isPg
    ? `UPDATE worker_heartbeats SET last_heartbeat_at = CURRENT_TIMESTAMP, active_jobs_count = $1, status = $2 WHERE worker_id = $3`
    : `UPDATE worker_heartbeats SET last_heartbeat_at = CURRENT_TIMESTAMP, active_jobs_count = ?, status = ? WHERE worker_id = ?`;

  const res = await client.run(sql, [Number(activeJobsCount) || 0, status, workerId]);
  return res.changes > 0;
}

/**
 * Renews the execution lock on a running job to prevent lease expiration
 */
export async function renewJobLock({
  client,
  jobId,
  workerId,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!jobId) throw new Error('[CRITICAL] jobId is required');
  if (!workerId) throw new Error('[CRITICAL] workerId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  const sql = isPg
    ? `UPDATE job_queue SET locked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND locked_by = $2 AND status = 'running'`
    : `UPDATE job_queue SET locked_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND locked_by = ? AND status = 'running'`;

  const res = await client.run(sql, [jobId, workerId]);
  return { success: res.changes > 0 };
}

/**
 * Reclaims orphaned or stalled jobs left by crashed/dead workers or expired locks
 */
export async function reclaimStalledJobs({
  client,
  lockTimeoutSeconds = 300,
  workerHeartbeatTimeoutSeconds = 60,
  autoDlq = true,
  alertDispatcher = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const now = Date.now();
  const lockCutoffIso = new Date(now - lockTimeoutSeconds * 1000).toISOString();
  const heartbeatCutoffIso = new Date(now - workerHeartbeatTimeoutSeconds * 1000).toISOString();

  // 1. Fetch currently running jobs
  const runningSql = isPg
    ? `SELECT id, clinic_id, job_type, attempts, max_attempts, locked_by, locked_at FROM job_queue WHERE status = 'running'`
    : `SELECT id, clinic_id, job_type, attempts, max_attempts, locked_by, locked_at FROM job_queue WHERE status = 'running'`;

  const runningJobs = await client.all(runningSql);
  if (!runningJobs || runningJobs.length === 0) {
    return [];
  }

  // 2. Fetch active workers to evaluate worker liveness
  const workersSql = isPg
    ? `SELECT worker_id, status, last_heartbeat_at FROM worker_heartbeats`
    : `SELECT worker_id, status, last_heartbeat_at FROM worker_heartbeats`;
  const workers = await client.all(workersSql);
  const workerMap = new Map((workers || []).map((w) => [w.worker_id, w]));

  const reclaimed = [];

  for (const job of runningJobs) {
    let isStalled = false;
    let stallReason = '';

    // Check lock expiration
    if (job.locked_at && job.locked_at < lockCutoffIso) {
      isStalled = true;
      stallReason = `Lock expired (locked_at: ${job.locked_at} < cutoff: ${lockCutoffIso})`;
    }

    // Check worker liveness
    if (!isStalled && job.locked_by) {
      const worker = workerMap.get(job.locked_by);
      if (!worker) {
        isStalled = true;
        stallReason = `Worker ${job.locked_by} not registered in heartbeats`;
      } else if (worker.status === WORKER_STATUS.DEAD || worker.status === WORKER_STATUS.STOPPED) {
        isStalled = true;
        stallReason = `Worker ${job.locked_by} is ${worker.status}`;
      } else if (worker.last_heartbeat_at && worker.last_heartbeat_at < heartbeatCutoffIso) {
        isStalled = true;
        stallReason = `Worker ${job.locked_by} heartbeat ceased (${worker.last_heartbeat_at} < cutoff: ${heartbeatCutoffIso})`;
      }
    }

    if (!isStalled) continue;

    const currentAttempts = Number(job.attempts || 0);
    const nextAttempts = currentAttempts + 1;
    const maxAttempts = Number(job.max_attempts || 3);

    if (nextAttempts < maxAttempts) {
      // Reclaim back to retrying
      const retrySql = isPg
        ? `UPDATE job_queue SET status = 'retrying', attempts = $1, locked_by = NULL, locked_at = NULL, last_error = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3 AND status = 'running'`
        : `UPDATE job_queue SET status = 'retrying', attempts = ?, locked_by = NULL, locked_at = NULL, last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'running'`;

      const errorMsg = `[WARNING] Stalled job reclaimed: ${stallReason}`;
      await client.run(retrySql, [nextAttempts, errorMsg, job.id]);

      reclaimed.push({
        jobId: job.id,
        clinicId: job.clinic_id,
        action: 'reclaimed_to_retrying',
        previousWorker: job.locked_by,
        reason: stallReason,
        attempts: nextAttempts,
      });
    } else {
      // Exhausted attempts due to repeated worker crash -> Dead Letter Queue
      if (autoDlq) {
        const errorMsg = `[CRITICAL] Orphaned job failed: crashed worker or lock expired after ${nextAttempts} attempts (${stallReason})`;
        await moveToDeadLetterQueue({
          client,
          jobId: job.id,
          clinicId: job.clinic_id,
          failureReason: 'ORPHANED_WORKER_CRASH',
          errorDetails: errorMsg,
          workerId: job.locked_by,
          poisonSeverity: POISON_SEVERITY.CRITICAL,
          alertDispatcher,
        });

        reclaimed.push({
          jobId: job.id,
          clinicId: job.clinic_id,
          action: 'moved_to_dlq',
          previousWorker: job.locked_by,
          reason: stallReason,
          attempts: nextAttempts,
        });
      } else {
        const failSql = isPg
          ? `UPDATE job_queue SET status = 'failed', attempts = $1, locked_by = NULL, locked_at = NULL, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND status = 'running'`
          : `UPDATE job_queue SET status = 'failed', attempts = ?, locked_by = NULL, locked_at = NULL, completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'running'`;
        await client.run(failSql, [nextAttempts, job.id]);

        reclaimed.push({
          jobId: job.id,
          clinicId: job.clinic_id,
          action: 'marked_failed',
          previousWorker: job.locked_by,
          reason: stallReason,
          attempts: nextAttempts,
        });
      }
    }
  }

  return reclaimed;
}

/**
 * Manages graceful worker shutdown, draining, and job lock release
 */
export class GracefulShutdownManager {
  constructor({
    client,
    workerId,
    shutdownTimeoutMs = 5000,
    onDrain = null,
    onStop = null,
  }) {
    if (!client) throw new Error('[CRITICAL] Database client is required');
    if (!workerId) throw new Error('[CRITICAL] workerId is required');

    this.client = client;
    this.workerId = workerId;
    this.shutdownTimeoutMs = shutdownTimeoutMs;
    this.onDrain = onDrain;
    this.onStop = onStop;
    this.state = WORKER_STATUS.ALIVE;
    this.activeJobs = new Set();
    this.shutdownPromise = null;
  }

  isDraining() {
    return this.state === WORKER_STATUS.DRAINING || this.state === WORKER_STATUS.STOPPED;
  }

  trackJob(jobId) {
    if (this.isDraining()) {
      throw new Error(`[WARNING] Cannot track new job ${jobId}: worker is ${this.state}`);
    }
    this.activeJobs.add(jobId);
  }

  untrackJob(jobId) {
    this.activeJobs.delete(jobId);
  }

  async beginDrain() {
    if (this.state === WORKER_STATUS.DRAINING || this.state === WORKER_STATUS.STOPPED) {
      return;
    }
    this.state = WORKER_STATUS.DRAINING;

    await sendWorkerHeartbeat({
      client: this.client,
      workerId: this.workerId,
      activeJobsCount: this.activeJobs.size,
      status: WORKER_STATUS.DRAINING,
    }).catch(() => {});

    if (typeof this.onDrain === 'function') {
      try {
        await this.onDrain();
      } catch {}
    }
  }

  async shutdown() {
    if (this.shutdownPromise) {
      return this.shutdownPromise;
    }

    this.shutdownPromise = (async () => {
      await this.beginDrain();

      // Wait for in-flight jobs up to shutdownTimeoutMs
      const startTime = Date.now();
      while (this.activeJobs.size > 0 && Date.now() - startTime < this.shutdownTimeoutMs) {
        await new Promise((resolve) => setTimeout(resolve, 30));
      }

      // If any jobs remain in-flight after timeout, release their locks back to retrying
      if (this.activeJobs.size > 0) {
        const isPg = this.client.dialect === DIALECTS.POSTGRES;
        for (const jobId of this.activeJobs) {
          try {
            const releaseSql = isPg
              ? `UPDATE job_queue SET status = 'retrying', locked_by = NULL, locked_at = NULL, last_error = '[INFO] Released during graceful worker shutdown', updated_at = CURRENT_TIMESTAMP WHERE id = $1 AND locked_by = $2 AND status = 'running'`
              : `UPDATE job_queue SET status = 'retrying', locked_by = NULL, locked_at = NULL, last_error = '[INFO] Released during graceful worker shutdown', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND locked_by = ? AND status = 'running'`;
            await this.client.run(releaseSql, [jobId, this.workerId]);
          } catch {}
        }
      }

      this.state = WORKER_STATUS.STOPPED;
      const isPg = this.client.dialect === DIALECTS.POSTGRES;
      const stopSql = isPg
        ? `UPDATE worker_heartbeats SET status = 'stopped', active_jobs_count = 0, stopped_at = CURRENT_TIMESTAMP WHERE worker_id = $1`
        : `UPDATE worker_heartbeats SET status = 'stopped', active_jobs_count = 0, stopped_at = CURRENT_TIMESTAMP WHERE worker_id = ?`;
      await this.client.run(stopSql, [this.workerId]).catch(() => {});

      if (typeof this.onStop === 'function') {
        try {
          await this.onStop();
        } catch {}
      }

      return {
        success: true,
        drainedCleanly: this.activeJobs.size === 0,
        workerId: this.workerId,
      };
    })();

    return this.shutdownPromise;
  }
}
