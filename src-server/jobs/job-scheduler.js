import { DIALECTS } from '../db/dialect.js';
import { enqueueJob } from './job-queue.js';

export const MISSED_RUN_POLICY = {
  RUN_ONCE: 'run_once',
  SKIP: 'skip',
  CATCH_UP: 'catch_up',
};

/**
 * Normalizes cron expression shortcuts (@daily, @hourly, etc.)
 */
export function normalizeCronExpression(expr) {
  if (!expr || typeof expr !== 'string') {
    throw new Error('[CRITICAL] Cron expression must be a non-empty string');
  }
  const trimmed = expr.trim().toLowerCase();
  switch (trimmed) {
    case '@yearly':
    case '@annually':
      return '0 0 1 1 *';
    case '@monthly':
      return '0 0 1 * *';
    case '@weekly':
      return '0 0 * * 0';
    case '@daily':
    case '@midnight':
      return '0 0 * * *';
    case '@hourly':
      return '0 * * * *';
    default:
      return expr.trim();
  }
}

/**
 * Parses an individual cron field (minutes, hours, days, months, weekdays)
 */
export function parseCronField(fieldStr, minVal, maxVal) {
  const allowed = new Set();
  const parts = fieldStr.split(',');

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    if (trimmed === '*') {
      for (let i = minVal; i <= maxVal; i++) allowed.add(i);
      continue;
    }

    if (trimmed.startsWith('*/')) {
      const step = parseInt(trimmed.slice(2), 10);
      if (isNaN(step) || step <= 0) {
        throw new Error(`[CRITICAL] Invalid cron step: "${trimmed}"`);
      }
      for (let i = minVal; i <= maxVal; i += step) allowed.add(i);
      continue;
    }

    const rangeMatch = trimmed.match(/^(\d+)-(\d+)(?:\/(\d+))?$/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      const step = rangeMatch[3] ? parseInt(rangeMatch[3], 10) : 1;
      if (start > end || step <= 0) {
        throw new Error(`[CRITICAL] Invalid cron range: "${trimmed}"`);
      }
      for (let i = start; i <= end; i += step) {
        if (i >= minVal && i <= maxVal) allowed.add(i);
      }
      continue;
    }

    const num = parseInt(trimmed, 10);
    if (!isNaN(num)) {
      if (num >= minVal && num <= maxVal) {
        allowed.add(num);
      } else if (minVal === 0 && maxVal === 6 && num === 7) {
        // Standard cron allows 7 for Sunday (same as 0)
        allowed.add(0);
      } else {
        throw new Error(`[CRITICAL] Cron value ${num} out of bounds [${minVal}-${maxVal}] in "${trimmed}"`);
      }
      continue;
    }

    throw new Error(`[CRITICAL] Unrecognized cron field format: "${trimmed}"`);
  }

  return allowed;
}

/**
 * Parses full 5-field cron expression
 */
export function parseCronExpression(rawExpr) {
  const expr = normalizeCronExpression(rawExpr);
  const fields = expr.split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(`[CRITICAL] Cron expression must have 5 fields, received ${fields.length}: "${rawExpr}"`);
  }

  const minutes = parseCronField(fields[0], 0, 59);
  const hours = parseCronField(fields[1], 0, 23);
  const daysOfMonth = parseCronField(fields[2], 1, 31);
  const months = parseCronField(fields[3], 1, 12);
  const daysOfWeek = parseCronField(fields[4], 0, 6);

  return {
    rawExpr,
    normalizedExpr: expr,
    fields,
    minutes,
    hours,
    daysOfMonth,
    months,
    daysOfWeek,
    hasDayOfMonthWildcard: fields[2] === '*',
    hasDayOfWeekWildcard: fields[4] === '*',
  };
}

/**
 * Extracts date components in the specified timezone
 */
export function getDatePartsInTimezone(date, timezone = 'UTC') {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }

  const year = parseInt(map.year, 10);
  const month = parseInt(map.month, 10);
  const day = parseInt(map.day, 10);
  let hour = parseInt(map.hour, 10);
  if (hour === 24) hour = 0;
  const minute = parseInt(map.minute, 10);
  const second = parseInt(map.second, 10);

  // Day of week (0 = Sunday ... 6 = Saturday)
  const d = new Date(Date.UTC(year, month - 1, day));
  const dayOfWeek = d.getUTCDay();

  return { year, month, day, hour, minute, second, dayOfWeek };
}

function matchesDay(dayOfMonth, dayOfWeek, parsed) {
  if (parsed.hasDayOfMonthWildcard && parsed.hasDayOfWeekWildcard) {
    return true;
  }
  if (!parsed.hasDayOfMonthWildcard && !parsed.hasDayOfWeekWildcard) {
    return parsed.daysOfMonth.has(dayOfMonth) || parsed.daysOfWeek.has(dayOfWeek);
  }
  if (!parsed.hasDayOfMonthWildcard) {
    return parsed.daysOfMonth.has(dayOfMonth);
  }
  return parsed.daysOfWeek.has(dayOfWeek);
}

/**
 * Computes the next occurrence of a cron expression strictly after fromDate in timezone
 */
export function computeNextCronRun(cronExpr, fromDate = new Date(), timezone = 'UTC') {
  const parsed = parseCronExpression(cronExpr);
  const fromMs = fromDate instanceof Date ? fromDate.getTime() : new Date(fromDate).getTime();

  // Round up to next minute boundary
  let currentMs = Math.floor(fromMs / 60000) * 60000 + 60000;
  const maxMs = currentMs + (5 * 366 * 24 * 3600000); // 5 years upper limit

  while (currentMs <= maxMs) {
    const candidateDate = new Date(currentMs);
    const { month, day, hour, minute, dayOfWeek } = getDatePartsInTimezone(candidateDate, timezone);

    if (!parsed.months.has(month) || !matchesDay(day, dayOfWeek, parsed)) {
      // Jump to 00:00 of the next day
      const advanceMinutes = (24 - hour) * 60 - minute;
      currentMs += Math.max(advanceMinutes, 60) * 60000;
      continue;
    }

    if (!parsed.hours.has(hour)) {
      // Jump to :00 of the next hour
      const advanceMinutes = 60 - minute;
      currentMs += Math.max(advanceMinutes, 1) * 60000;
      continue;
    }

    if (!parsed.minutes.has(minute)) {
      // Advance by 1 minute
      currentMs += 60000;
      continue;
    }

    return candidateDate.toISOString();
  }

  throw new Error(`[CRITICAL] No matching cron execution found within 5 years for "${cronExpr}"`);
}

/**
 * Initializes the job_schedules schema for SQLite and PostgreSQL
 */
export async function initializeJobSchedulerSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  if (isPg) {
    await client.exec(`
      CREATE TABLE IF NOT EXISTS job_schedules (
        id SERIAL PRIMARY KEY,
        clinic_id INTEGER NOT NULL,
        schedule_name TEXT NOT NULL,
        job_type TEXT NOT NULL,
        cron_expression TEXT NOT NULL,
        timezone TEXT NOT NULL DEFAULT 'UTC',
        payload TEXT NOT NULL DEFAULT '{}',
        priority INTEGER NOT NULL DEFAULT 50,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        missed_run_policy TEXT NOT NULL DEFAULT 'run_once',
        last_run_at TIMESTAMP WITH TIME ZONE,
        next_run_at TIMESTAMP WITH TIME ZONE NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_job_schedules_next_run ON job_schedules(is_active, next_run_at);
      CREATE INDEX IF NOT EXISTS idx_job_schedules_clinic ON job_schedules(clinic_id);
    `);
    return;
  }

  // SQLite schema
  await client.exec(`
    CREATE TABLE IF NOT EXISTS job_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL,
      schedule_name TEXT NOT NULL,
      job_type TEXT NOT NULL,
      cron_expression TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'UTC',
      payload TEXT NOT NULL DEFAULT '{}',
      priority INTEGER NOT NULL DEFAULT 50,
      is_active INTEGER NOT NULL DEFAULT 1,
      missed_run_policy TEXT NOT NULL DEFAULT 'run_once',
      last_run_at DATETIME,
      next_run_at DATETIME NOT NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_job_schedules_next_run ON job_schedules(is_active, next_run_at);
    CREATE INDEX IF NOT EXISTS idx_job_schedules_clinic ON job_schedules(clinic_id);
  `);
}

function normalizeScheduleRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    clinicId: row.clinic_id,
    scheduleName: row.schedule_name,
    jobType: row.job_type,
    cronExpression: row.cron_expression,
    timezone: row.timezone || 'UTC',
    payload: typeof row.payload === 'string' ? JSON.parse(row.payload || '{}') : (row.payload || {}),
    priority: Number(row.priority ?? 50),
    isActive: row.is_active === true || row.is_active === 1,
    missedRunPolicy: row.missed_run_policy || MISSED_RUN_POLICY.RUN_ONCE,
    lastRunAt: row.last_run_at || null,
    nextRunAt: row.next_run_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Creates a recurring job schedule
 */
export async function createJobSchedule({
  client,
  clinicId,
  scheduleName,
  jobType,
  cronExpression,
  timezone = 'UTC',
  payload = {},
  priority = 50,
  missedRunPolicy = MISSED_RUN_POLICY.RUN_ONCE,
  isActive = true,
  startDate = new Date(),
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');
  if (!scheduleName) throw new Error('[CRITICAL] scheduleName is required');
  if (!jobType) throw new Error('[CRITICAL] jobType is required');
  if (!cronExpression) throw new Error('[CRITICAL] cronExpression is required');

  // Validate cron expression and compute initial next_run_at
  const normalizedCron = normalizeCronExpression(cronExpression);
  parseCronExpression(normalizedCron);
  const nextRunAt = computeNextCronRun(normalizedCron, startDate, timezone);

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const payloadStr = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
  const activeVal = isPg ? Boolean(isActive) : (isActive ? 1 : 0);

  const insertSql = isPg
    ? `INSERT INTO job_schedules (clinic_id, schedule_name, job_type, cron_expression, timezone, payload, priority, is_active, missed_run_policy, next_run_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`
    : `INSERT INTO job_schedules (clinic_id, schedule_name, job_type, cron_expression, timezone, payload, priority, is_active, missed_run_policy, next_run_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const params = [
    clinicId,
    scheduleName,
    jobType,
    normalizedCron,
    timezone,
    payloadStr,
    Number(priority) || 50,
    activeVal,
    missedRunPolicy,
    nextRunAt,
  ];

  const res = await client.run(insertSql, params);
  const scheduleId = res.id;

  const selectSql = isPg
    ? 'SELECT * FROM job_schedules WHERE clinic_id = $1 AND id = $2'
    : 'SELECT * FROM job_schedules WHERE clinic_id = ? AND id = ?';
  const row = await client.get(selectSql, [clinicId, scheduleId]);

  return normalizeScheduleRow(row);
}

/**
 * Retrieves a job schedule by ID
 */
export async function getJobSchedule({ client, scheduleId, clinicId }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!scheduleId) throw new Error('[CRITICAL] scheduleId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? 'SELECT * FROM job_schedules WHERE id = $1 AND clinic_id = $2'
    : 'SELECT * FROM job_schedules WHERE id = ? AND clinic_id = ?';

  const row = await client.get(sql, [scheduleId, clinicId]);
  return normalizeScheduleRow(row);
}

/**
 * Lists job schedules for a clinic
 */
export async function listJobSchedules({ client, clinicId, isActive = null }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  let sql = isPg
    ? 'SELECT * FROM job_schedules WHERE clinic_id = $1'
    : 'SELECT * FROM job_schedules WHERE clinic_id = ?';
  const params = [clinicId];

  if (isActive !== null) {
    const activeVal = isPg ? Boolean(isActive) : (isActive ? 1 : 0);
    params.push(activeVal);
    sql += ` AND is_active = ${isPg ? '$2' : '?'}`;
  }

  sql += ' ORDER BY id ASC';
  const rows = await client.all(sql, params);
  return (rows || []).map(normalizeScheduleRow);
}

/**
 * Updates a job schedule
 */
export async function updateJobSchedule({
  client,
  scheduleId,
  clinicId,
  scheduleName = null,
  cronExpression = null,
  timezone = null,
  payload = null,
  priority = null,
  isActive = null,
  missedRunPolicy = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!scheduleId) throw new Error('[CRITICAL] scheduleId is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');

  const existing = await getJobSchedule({ client, scheduleId, clinicId });
  if (!existing) {
    throw new Error(`[WARNING] Schedule ${scheduleId} not found for clinic ${clinicId}`);
  }

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const setClauses = [];
  const params = [];

  if (scheduleName !== null) {
    params.push(scheduleName);
    setClauses.push(`schedule_name = ${isPg ? `$${params.length}` : '?'}`);
  }

  let cronChanged = false;
  let effectiveCron = existing.cronExpression;
  let effectiveTz = existing.timezone;

  if (cronExpression !== null) {
    effectiveCron = normalizeCronExpression(cronExpression);
    parseCronExpression(effectiveCron);
    cronChanged = true;
    params.push(effectiveCron);
    setClauses.push(`cron_expression = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (timezone !== null) {
    effectiveTz = timezone;
    cronChanged = true;
    params.push(timezone);
    setClauses.push(`timezone = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (cronChanged) {
    const nextRun = computeNextCronRun(effectiveCron, new Date(), effectiveTz);
    params.push(nextRun);
    setClauses.push(`next_run_at = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (payload !== null) {
    const payloadStr = typeof payload === 'string' ? payload : JSON.stringify(payload);
    params.push(payloadStr);
    setClauses.push(`payload = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (priority !== null) {
    params.push(Number(priority) || 50);
    setClauses.push(`priority = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (isActive !== null) {
    const activeVal = isPg ? Boolean(isActive) : (isActive ? 1 : 0);
    params.push(activeVal);
    setClauses.push(`is_active = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (missedRunPolicy !== null) {
    params.push(missedRunPolicy);
    setClauses.push(`missed_run_policy = ${isPg ? `$${params.length}` : '?'}`);
  }

  setClauses.push(`updated_at = CURRENT_TIMESTAMP`);

  params.push(scheduleId, clinicId);
  const idPlaceholder = isPg ? `$${params.length - 1}` : '?';
  const clinicPlaceholder = isPg ? `$${params.length}` : '?';

  const sql = `UPDATE job_schedules SET ${setClauses.join(', ')} WHERE id = ${idPlaceholder} AND clinic_id = ${clinicPlaceholder}`;
  await client.run(sql, params);

  return getJobSchedule({ client, scheduleId, clinicId });
}

/**
 * Deletes a job schedule
 */
export async function deleteJobSchedule({ client, scheduleId, clinicId }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!scheduleId) throw new Error('[CRITICAL] scheduleId is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? 'DELETE FROM job_schedules WHERE id = $1 AND clinic_id = $2'
    : 'DELETE FROM job_schedules WHERE id = ? AND clinic_id = ?';

  const res = await client.run(sql, [scheduleId, clinicId]);
  return res.changes > 0;
}

/**
 * Checks rate limits for job enqueueing or execution
 */
export async function checkJobRateLimit({
  client,
  clinicId,
  jobType = null,
  windowSeconds = 60,
  maxJobs = 100,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const cutoffDate = new Date(Date.now() - (windowSeconds * 1000));
  const cutoffIso = cutoffDate.toISOString();
  const cutoffSqlite = cutoffIso.replace('T', ' ').replace(/\..+/, '');

  let sql;
  let params;

  if (isPg) {
    sql = 'SELECT COUNT(*) as count FROM job_queue WHERE clinic_id = $1 AND created_at >= $2';
    params = [clinicId, cutoffIso];
    if (jobType) {
      params.push(jobType);
      sql += ' AND job_type = $3';
    }
  } else {
    sql = 'SELECT COUNT(*) as count FROM job_queue WHERE clinic_id = ? AND (created_at >= ? OR created_at >= ?)';
    params = [clinicId, cutoffSqlite, cutoffIso];
    if (jobType) {
      params.push(jobType);
      sql += ' AND job_type = ?';
    }
  }

  const row = await client.get(sql, params);
  const currentCount = Number(row?.count || 0);

  if (currentCount >= maxJobs) {
    return {
      allowed: false,
      currentCount,
      limit: maxJobs,
      windowSeconds,
      retryAfterSeconds: Math.ceil(windowSeconds),
      reason: `Rate limit of ${maxJobs} jobs per ${windowSeconds}s exceeded for clinic ${clinicId}${jobType ? ` (${jobType})` : ''}`,
    };
  }

  return {
    allowed: true,
    currentCount,
    limit: maxJobs,
    windowSeconds,
    retryAfterSeconds: 0,
    reason: null,
  };
}

/**
 * Evaluates concurrency limits against active running jobs
 */
export async function checkConcurrencyLimits({
  client,
  clinicId = null,
  jobType = null,
  concurrencyLimits = null,
}) {
  if (!concurrencyLimits) {
    return { allowed: true, reason: null };
  }

  const { maxGlobal, maxPerClinic, maxPerType } = concurrencyLimits;
  const isPg = client.dialect === DIALECTS.POSTGRES;

  // 1. Global cap
  if (typeof maxGlobal === 'number' && maxGlobal > 0) {
    const globalCountRow = await client.get(
      "SELECT COUNT(*) as count FROM job_queue WHERE status = 'running'"
    );
    const activeGlobal = Number(globalCountRow?.count || 0);
    if (activeGlobal >= maxGlobal) {
      return {
        allowed: false,
        reason: `Global concurrency limit of ${maxGlobal} reached (${activeGlobal} running)`,
        activeGlobal,
      };
    }
  }

  // 2. Per-clinic cap (Fair Share)
  if (clinicId && typeof maxPerClinic === 'number' && maxPerClinic > 0) {
    const clinicSql = isPg
      ? "SELECT COUNT(*) as count FROM job_queue WHERE clinic_id = $1 AND status = 'running'"
      : "SELECT COUNT(*) as count FROM job_queue WHERE clinic_id = ? AND status = 'running'";
    const clinicCountRow = await client.get(clinicSql, [clinicId]);
    const activeClinic = Number(clinicCountRow?.count || 0);
    if (activeClinic >= maxPerClinic) {
      return {
        allowed: false,
        reason: `Clinic ${clinicId} concurrency limit of ${maxPerClinic} reached (${activeClinic} running)`,
        activeClinic,
      };
    }
  }

  // 3. Per-job-type cap
  if (jobType && maxPerType && typeof maxPerType[jobType] === 'number' && maxPerType[jobType] > 0) {
    const typeLimit = maxPerType[jobType];
    const typeSql = isPg
      ? "SELECT COUNT(*) as count FROM job_queue WHERE job_type = $1 AND status = 'running'"
      : "SELECT COUNT(*) as count FROM job_queue WHERE job_type = ? AND status = 'running'";
    const typeCountRow = await client.get(typeSql, [jobType]);
    const activeType = Number(typeCountRow?.count || 0);
    if (activeType >= typeLimit) {
      return {
        allowed: false,
        reason: `Job type "${jobType}" concurrency limit of ${typeLimit} reached (${activeType} running)`,
        activeType,
      };
    }
  }

  return { allowed: true, reason: null };
}

/**
 * Runs one scheduler tick: discovers due schedules, handles missed runs, and enqueues jobs
 */
export async function tickScheduler({
  client,
  now = new Date(),
  maxSchedules = 50,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const nowIso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();

  // 1. Fetch active due schedules
  const dueSql = isPg
    ? `SELECT * FROM job_schedules WHERE is_active = true AND next_run_at <= $1 ORDER BY next_run_at ASC LIMIT $2`
    : `SELECT * FROM job_schedules WHERE is_active = 1 AND next_run_at <= ? ORDER BY next_run_at ASC LIMIT ?`;

  const dueRows = await client.all(dueSql, [nowIso, maxSchedules]);
  if (!dueRows || dueRows.length === 0) {
    return { enqueuedJobs: [], processedSchedulesCount: 0 };
  }

  const enqueuedJobs = [];

  for (const rawSchedule of dueRows) {
    const schedule = normalizeScheduleRow(rawSchedule);
    const missedPolicy = schedule.missedRunPolicy || MISSED_RUN_POLICY.RUN_ONCE;

    if (missedPolicy === MISSED_RUN_POLICY.SKIP) {
      // Skip past executions: compute next future run strictly after now
      const nextFutureRun = computeNextCronRun(schedule.cronExpression, now, schedule.timezone);
      const updateSql = isPg
        ? `UPDATE job_schedules SET last_run_at = $1, next_run_at = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`
        : `UPDATE job_schedules SET last_run_at = ?, next_run_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
      await client.run(updateSql, [schedule.nextRunAt, nextFutureRun, schedule.id]);
      continue;
    }

    if (missedPolicy === MISSED_RUN_POLICY.RUN_ONCE) {
      // Enqueue exactly 1 job for the overdue slot
      const idempotencyKey = `cron_${schedule.id}_${schedule.nextRunAt}`;
      const enqueued = await enqueueJob({
        client,
        clinicId: schedule.clinicId,
        jobType: schedule.jobType,
        payload: schedule.payload,
        priority: schedule.priority,
        scheduledFor: schedule.nextRunAt,
        idempotencyKey,
      });
      enqueuedJobs.push(enqueued);

      // Advance next_run_at strictly to the future
      const nextFutureRun = computeNextCronRun(schedule.cronExpression, now, schedule.timezone);
      const updateSql = isPg
        ? `UPDATE job_schedules SET last_run_at = $1, next_run_at = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`
        : `UPDATE job_schedules SET last_run_at = ?, next_run_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
      await client.run(updateSql, [nowIso, nextFutureRun, schedule.id]);
      continue;
    }

    if (missedPolicy === MISSED_RUN_POLICY.CATCH_UP) {
      // Sequentially catch up all missed intervals up to now (max 10 to prevent DoS)
      let slotIso = schedule.nextRunAt;
      let catchUpCount = 0;
      const MAX_CATCH_UP = 10;

      while (slotIso <= nowIso && catchUpCount < MAX_CATCH_UP) {
        const idempotencyKey = `cron_${schedule.id}_${slotIso}`;
        const enqueued = await enqueueJob({
          client,
          clinicId: schedule.clinicId,
          jobType: schedule.jobType,
          payload: schedule.payload,
          priority: schedule.priority,
          scheduledFor: slotIso,
          idempotencyKey,
        });
        enqueuedJobs.push(enqueued);
        catchUpCount++;

        // Next slot
        slotIso = computeNextCronRun(schedule.cronExpression, new Date(slotIso), schedule.timezone);
      }

      // If slotIso is still in the past (exceeded MAX_CATCH_UP), jump to future
      const finalNextRun = slotIso <= nowIso
        ? computeNextCronRun(schedule.cronExpression, now, schedule.timezone)
        : slotIso;

      const updateSql = isPg
        ? `UPDATE job_schedules SET last_run_at = $1, next_run_at = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3`
        : `UPDATE job_schedules SET last_run_at = ?, next_run_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
      await client.run(updateSql, [nowIso, finalNextRun, schedule.id]);
    }
  }

  return {
    enqueuedJobs,
    processedSchedulesCount: dueRows.length,
  };
}
