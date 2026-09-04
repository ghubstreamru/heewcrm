import os from 'os';
import fs from 'fs';
import { performance } from 'perf_hooks';
import { getRedisTelemetry, isRedisConnected } from '../cache/redis.js';

/**
 * Enterprise Prometheus & Control Plane Metrics Engine for Heew CRM
 * Implements D5.5.2:
 * 1. Error rate (HTTP 4xx/5xx, Job failure rate, DLQ poison rate, Workflow errors, AI failures)
 * 2. Latency (HTTP P50/P90/P95/P99, DB query duration P50/P95, Job execution duration, AI duration)
 * 3. Queue depth (Job queue pending/running/retrying, queue lag, DLQ depth, worker heartbeats, Redis)
 * 4. Resource metrics (Differential CPU %, Memory RSS/Heap, Event Loop Lag & ELU, Host load avg, DB size)
 */

// Стандартные бакеты гистограммы задержек HTTP и задач (в секундах)
export const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];
export const DB_LATENCY_BUCKETS = [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5];

// In-memory хранилище метрик Prometheus
const counters = new Map(); // key -> number
const histograms = new Map(); // key -> { name, labels, count, sum, buckets: Map<number, number> }
const gauges = new Map(); // key -> number

// Кольцевые буферы сэмплов для расчета точных квантилей
const MAX_RECENT_SAMPLES = 2000;
const recentLatencySamples = []; // { timestamp, durationMs, statusCode, route, method, clinicId }
const recentDbQuerySamples = []; // { timestamp, durationMs, isSlow, dialect }
const recentJobSamples = []; // { timestamp, durationSec, jobType, status, clinicId }
const recentWorkflowSamples = []; // { timestamp, durationSec, nodeType, status, clinicId }
const recentAiSamples = []; // { timestamp, durationSec, action, model, status, clinicId }

// Кольцевой буфер исторических срезов метрик (для тайм-серий дашбордов)
const MAX_SNAPSHOT_HISTORY = 60;
const metricSnapshotsHistory = []; // { timestamp, errorRate, rps, httpP50Ms, httpP95Ms, dbP50Ms, dbP95Ms, cpuPercent, heapUsedMb, pendingJobs, runningJobs, queueLagSeconds }

// Скользящее 5-секундное окно RPS и ошибок
const rpsWindow = {
  windowStart: Date.now(),
  requestCount: 0,
  errorCount: 0,
  recentRpsHistory: [], // [{ timestamp, rps, errorRate }]
};

// --- Дифференциальный расчёт CPU и Event Loop Utilization ---
let lastCpuUsage = process.cpuUsage();
let lastCpuTime = process.hrtime.bigint();
let currentCpuPercent = 0;
let currentUserCpuPercent = 0;
let currentSystemCpuPercent = 0;

let lastElu = performance?.eventLoopUtilization ? performance.eventLoopUtilization() : null;
let currentEluRatio = 0;

// Замер лага Event Loop
let eventLoopLagMs = 0;
const EVENT_LOOP_SAMPLE_INTERVAL = 1000;
setInterval(() => {
  const start = process.hrtime.bigint();
  setImmediate(() => {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    eventLoopLagMs = Math.round(elapsedMs);
  });
}, EVENT_LOOP_SAMPLE_INTERVAL).unref();

/**
 * Вычисляет дифференциальное потребление CPU процессом Node.js
 */
export function calculateCpuUsagePercent() {
  const currentUsage = process.cpuUsage();
  const currentTime = process.hrtime.bigint();

  const elapsedUs = Number(currentTime - lastCpuTime) / 1000;
  if (elapsedUs > 1000) {
    const userDiffUs = currentUsage.user - lastCpuUsage.user;
    const systemDiffUs = currentUsage.system - lastCpuUsage.system;

    const numCpus = Math.max(1, os.cpus().length);
    currentUserCpuPercent = Number(((userDiffUs / elapsedUs) * 100 / numCpus).toFixed(1));
    currentSystemCpuPercent = Number(((systemDiffUs / elapsedUs) * 100 / numCpus).toFixed(1));
    currentCpuPercent = Number((currentUserCpuPercent + currentSystemCpuPercent).toFixed(1));

    lastCpuUsage = currentUsage;
    lastCpuTime = currentTime;
  }

  // Event Loop Utilization
  if (performance?.eventLoopUtilization && lastElu) {
    try {
      const eluDelta = performance.eventLoopUtilization(lastElu);
      currentEluRatio = Number(eluDelta.utilization.toFixed(4));
    } catch {
      // fallback
    }
  }

  return {
    totalPercent: Math.min(100, Math.max(0, currentCpuPercent)),
    userPercent: Math.min(100, Math.max(0, currentUserCpuPercent)),
    systemPercent: Math.min(100, Math.max(0, currentSystemCpuPercent)),
    eluRatio: currentEluRatio,
  };
}

export function getEventLoopLagMs() {
  return eventLoopLagMs;
}

export function getEventLoopUtilization() {
  return currentEluRatio;
}

// Счётчики запросов к БД
let dbSlowQueriesTotal = 0;
let dbWarnQueriesTotal = 0;
export function recordSlowQuery() {
  dbSlowQueriesTotal += 1;
}

function sanitizeMetricName(name) {
  return name.replace(/[^a-zA-Z0-9_]/g, '_');
}

function formatLabels(labels = {}) {
  const entries = Object.entries(labels).filter(([_, v]) => v !== undefined && v !== null);
  if (entries.length === 0) return '';
  const formatted = entries
    .map(([k, v]) => `${sanitizeMetricName(k)}="${String(v).replace(/"/g, '\\"')}"`)
    .join(',');
  return `{${formatted}}`;
}

export function incrementCounter(name, labels = {}, value = 1) {
  const key = `${name}${formatLabels(labels)}`;
  const current = counters.get(key) || 0;
  counters.set(key, current + value);
}

export function setGauge(name, labels = {}, value = 0) {
  const key = `${name}${formatLabels(labels)}`;
  gauges.set(key, value);
}

export function observeHistogram(name, labels = {}, valueSec = 0, buckets = LATENCY_BUCKETS) {
  const baseKey = `${name}${formatLabels(labels)}`;
  let hist = histograms.get(baseKey);
  if (!hist) {
    hist = {
      name,
      labels,
      count: 0,
      sum: 0,
      buckets: new Map(buckets.map((b) => [b, 0])),
      bucketList: buckets,
    };
    histograms.set(baseKey, hist);
  }

  hist.count += 1;
  hist.sum += valueSec;

  for (const bucket of hist.bucketList) {
    if (valueSec <= bucket) {
      hist.buckets.set(bucket, (hist.buckets.get(bucket) || 0) + 1);
    }
  }
}

/**
 * 1. Запись факта входящего HTTP-запроса
 */
export function recordHttpRequest({
  method = 'GET',
  route = '/unknown',
  statusCode = 200,
  durationSec = 0,
  clinicId = null,
}) {
  const statusStr = String(statusCode);
  const is4xx = statusCode >= 400 && statusCode < 500;
  const is5xx = statusCode >= 500;
  const isError = is4xx || is5xx;

  // 1. Инкремент общего счетчика запросов
  incrementCounter('heew_http_requests_total', {
    method,
    route,
    status: statusStr,
    clinic_id: clinicId ? String(clinicId) : 'none',
  });

  if (is4xx) {
    incrementCounter('heew_http_errors_total', { type: '4xx', route, method });
  } else if (is5xx) {
    incrementCounter('heew_http_errors_total', { type: '5xx', route, method });
  }

  // 2. Наблюдение гистограммы задержек
  observeHistogram('heew_http_request_duration_seconds', { method, route, status: statusStr }, durationSec, LATENCY_BUCKETS);

  // 3. Запись в скользящий буфер квантилей
  const durationMs = Math.round(durationSec * 1000);
  recentLatencySamples.push({
    timestamp: Date.now(),
    durationMs,
    statusCode,
    route,
    method,
    clinicId: clinicId ? Number(clinicId) : null,
  });
  if (recentLatencySamples.length > MAX_RECENT_SAMPLES) {
    recentLatencySamples.shift();
  }

  // 4. Обновление минутного окна RPS
  const now = Date.now();
  if (now - rpsWindow.windowStart >= 5000) {
    const elapsedSec = (now - rpsWindow.windowStart) / 1000;
    const currentRps = Number((rpsWindow.requestCount / elapsedSec).toFixed(1));
    const currentErrorRate =
      rpsWindow.requestCount > 0
        ? Number(((rpsWindow.errorCount / rpsWindow.requestCount) * 100).toFixed(1))
        : 0;

    rpsWindow.recentRpsHistory.push({
      timestamp: new Date().toISOString(),
      rps: currentRps,
      errorRate: currentErrorRate,
    });
    if (rpsWindow.recentRpsHistory.length > 24) {
      rpsWindow.recentRpsHistory.shift();
    }

    rpsWindow.windowStart = now;
    rpsWindow.requestCount = 0;
    rpsWindow.errorCount = 0;
  }

  rpsWindow.requestCount += 1;
  if (isError) rpsWindow.errorCount += 1;
}

/**
 * 2. Запись выполнения SQL-запроса к базе данных
 */
export function recordDbQuery({
  durationMs = 0,
  isSlow = false,
  isError = false,
  dialect = 'sqlite',
}) {
  const durationSec = durationMs / 1000;
  const statusStr = isError ? 'error' : 'ok';
  const effectiveSlow = isSlow || durationMs >= 100;

  incrementCounter('heew_db_queries_total', { dialect, status: statusStr });

  if (durationMs >= 500) {
    recordSlowQuery();
    incrementCounter('heew_db_slow_queries_total', { dialect, severity: 'critical' });
  } else if (effectiveSlow) {
    dbWarnQueriesTotal += 1;
    incrementCounter('heew_db_slow_queries_total', { dialect, severity: 'warning' });
  }

  observeHistogram('heew_db_query_duration_seconds', { dialect }, durationSec, DB_LATENCY_BUCKETS);

  recentDbQuerySamples.push({
    timestamp: Date.now(),
    durationMs,
    isSlow: effectiveSlow,
    dialect,
  });
  if (recentDbQuerySamples.length > MAX_RECENT_SAMPLES) {
    recentDbQuerySamples.shift();
  }
}

/**
 * 3. Запись выполнения фоновой задачи (Worker Job)
 */
export function recordJobExecution({
  jobType = 'unknown',
  status = 'completed',
  durationSec = 0,
  clinicId = null,
}) {
  incrementCounter('heew_job_executions_total', {
    job_type: jobType,
    status,
    clinic_id: clinicId ? String(clinicId) : 'none',
  });

  observeHistogram('heew_job_execution_duration_seconds', { job_type: jobType }, durationSec, LATENCY_BUCKETS);

  recentJobSamples.push({
    timestamp: Date.now(),
    durationSec,
    jobType,
    status,
    clinicId: clinicId ? Number(clinicId) : null,
  });
  if (recentJobSamples.length > MAX_RECENT_SAMPLES) {
    recentJobSamples.shift();
  }
}

/**
 * Запись устаревшего вызова воркера (обратная совместимость)
 */
export function recordWorkerExecution({ workerId, status, durationSec, itemsProcessed }) {
  incrementCounter('heew_worker_runs_total', { worker_id: workerId, status });
  observeHistogram('heew_worker_duration_seconds', { worker_id: workerId }, durationSec, LATENCY_BUCKETS);
  if (itemsProcessed) {
    incrementCounter('heew_worker_items_processed_total', { worker_id: workerId }, itemsProcessed);
  }
}

/**
 * 4. Запись исполнения шага Workflow
 */
export function recordWorkflowStepExecution({
  nodeType = 'unknown',
  status = 'succeeded',
  durationSec = 0,
  clinicId = null,
}) {
  incrementCounter('heew_workflow_step_executions_total', {
    node_type: nodeType,
    status,
    clinic_id: clinicId ? String(clinicId) : 'none',
  });

  observeHistogram('heew_workflow_step_duration_seconds', { node_type: nodeType }, durationSec, LATENCY_BUCKETS);

  recentWorkflowSamples.push({
    timestamp: Date.now(),
    durationSec,
    nodeType,
    status,
    clinicId: clinicId ? Number(clinicId) : null,
  });
  if (recentWorkflowSamples.length > MAX_RECENT_SAMPLES) {
    recentWorkflowSamples.shift();
  }
}

/**
 * Запись полного запуска Workflow
 */
export function recordWorkflowRunExecution({
  status = 'completed',
  durationSec = 0,
  clinicId = null,
}) {
  incrementCounter('heew_workflow_runs_total', {
    status,
    clinic_id: clinicId ? String(clinicId) : 'none',
  });

  observeHistogram('heew_workflow_run_duration_seconds', {}, durationSec, LATENCY_BUCKETS);
}

/**
 * 5. Запись исполнения AI-агентов
 */
export function recordAiExecution({
  action = 'agent_run',
  model = 'default',
  status = 'completed',
  durationSec = 0,
  clinicId = null,
  tokens = 0,
}) {
  incrementCounter('heew_ai_executions_total', {
    action,
    model,
    status,
    clinic_id: clinicId ? String(clinicId) : 'none',
  });

  observeHistogram('heew_ai_duration_seconds', { action, model }, durationSec, LATENCY_BUCKETS);

  if (tokens > 0) {
    incrementCounter('heew_ai_tokens_total', {
      clinic_id: clinicId ? String(clinicId) : 'global',
      model,
    }, tokens);
  }

  recentAiSamples.push({
    timestamp: Date.now(),
    durationSec,
    action,
    model,
    status,
    clinicId: clinicId ? Number(clinicId) : null,
  });
  if (recentAiSamples.length > MAX_RECENT_SAMPLES) {
    recentAiSamples.shift();
  }
}

export function recordAiTokenUsage({ clinicId, model, tokensUsed }) {
  incrementCounter('heew_ai_tokens_total', { clinic_id: clinicId || 'global', model: model || 'default' }, tokensUsed);
}

/**
 * 6. Запись метрик событий безопасности (Security Events, D5.5.3)
 */
export function recordSecurityEventMetric({ category = 'auth', severity = 'info', status = 'success' } = {}) {
  incrementCounter('heew_security_events_total', { category, severity, status });
}

/**
 * 7. Запись метрик алертов, маршрутизации и дедупликации (D5.5.4)
 */
export function recordAlertFiredMetric({ severity = 'warning', status = 'firing' } = {}) {
  incrementCounter('heew_alerts_total', { severity, status });
}

export function recordAlertDeduplicatedMetric({ ruleId = 'unknown' } = {}) {
  incrementCounter('heew_alerts_deduplicated_total', { rule_id: ruleId });
}

export function recordAlertFlappingMetric({ ruleId = 'unknown' } = {}) {
  incrementCounter('heew_alerts_flapping_total', { rule_id: ruleId });
}

export function recordAlertRoutedMetric({ channel = 'loop', tier = 'L2' } = {}) {
  incrementCounter('heew_alerts_routed_total', { channel, tier });
}

/**
 * 6. Сбор метрик очередей из базы данных (SQLite & PostgreSQL)
 */
export async function collectQueueMetrics(db, { clinicId = null } = {}) {
  const result = {
    jobQueue: {
      pending: 0,
      running: 0,
      retrying: 0,
      completed: 0,
      failed: 0,
      canceled: 0,
      total: 0,
      queueLagSeconds: 0,
      queueLagMs: 0,
    },
    byJobType: {},
    deadLetterQueue: {
      total: 0,
      poisonPills: 0,
    },
    activeWorkers: 0,
    workflowRuns: {
      pending: 0,
      running: 0,
    },
    redis: {
      connected: false,
      webhooksDlq: 0,
      delayedReminders: 0,
      activeSessions: 0,
    },
  };

  if (!db) return result;

  const isPg = (db && db.dialect === 'postgres') || (db && typeof db.dialect === 'string' && db.dialect.toLowerCase().includes('postgres'));
  const p = (idx) => (isPg ? `$${idx}` : '?');

  // 1. Запрос счетчиков job_queue по статусам
  try {
    const statusSql = clinicId
      ? `SELECT status, COUNT(*) as c FROM job_queue WHERE clinic_id = ${p(1)} GROUP BY status`
      : `SELECT status, COUNT(*) as c FROM job_queue GROUP BY status`;
    const statusRows = await db.all(statusSql, clinicId ? [clinicId] : []);
    if (Array.isArray(statusRows)) {
      for (const r of statusRows) {
        const count = Number(r.c || 0);
        result.jobQueue.total += count;
        if (r.status in result.jobQueue) {
          result.jobQueue[r.status] = count;
        }
      }
    }
  } catch {
    // Таблица job_queue может еще не существовать
  }

  // 2. Детализация job_queue по job_type
  try {
    const typeSql = clinicId
      ? `SELECT job_type, status, COUNT(*) as c FROM job_queue WHERE clinic_id = ${p(1)} GROUP BY job_type, status`
      : `SELECT job_type, status, COUNT(*) as c FROM job_queue GROUP BY job_type, status`;
    const typeRows = await db.all(typeSql, clinicId ? [clinicId] : []);
    if (Array.isArray(typeRows)) {
      for (const r of typeRows) {
        const type = r.job_type || 'unknown';
        if (!result.byJobType[type]) {
          result.byJobType[type] = { pending: 0, running: 0, failed: 0, total: 0 };
        }
        const count = Number(r.c || 0);
        result.byJobType[type].total += count;
        if (r.status in result.byJobType[type]) {
          result.byJobType[type][r.status] = count;
        }
      }
    }
  } catch {
    // fallback
  }

  // 3. Замер лага очереди (время ожидания старейшей pending задачи)
  try {
    const lagSql = clinicId
      ? `SELECT scheduled_for, created_at FROM job_queue WHERE clinic_id = ${p(1)} AND status = 'pending' ORDER BY scheduled_for ASC, created_at ASC LIMIT 1`
      : `SELECT scheduled_for, created_at FROM job_queue WHERE status = 'pending' ORDER BY scheduled_for ASC, created_at ASC LIMIT 1`;
    const lagRow = await db.get(lagSql, clinicId ? [clinicId] : []);
    const scheduledVal = lagRow?.oldest_scheduled || lagRow?.scheduled_for || lagRow?.created_at;
    if (scheduledVal) {
      const scheduledTime = new Date(scheduledVal).getTime();
      if (!Number.isNaN(scheduledTime)) {
        const diffMs = Math.max(0, Date.now() - scheduledTime);
        result.jobQueue.queueLagMs = diffMs;
        result.jobQueue.queueLagSeconds = Number((diffMs / 1000).toFixed(2));
      }
    }
  } catch {
    // fallback
  }

  // 4. Dead Letter Queue
  try {
    const dlqTotalSql = clinicId
      ? `SELECT COUNT(*) as cnt FROM job_dead_letter_queue WHERE clinic_id = ${p(1)}`
      : `SELECT COUNT(*) as cnt FROM job_dead_letter_queue`;
    const dlqTotalRow = await db.get(dlqTotalSql, clinicId ? [clinicId] : []);
    result.deadLetterQueue.total = Number(dlqTotalRow?.cnt || dlqTotalRow?.count || 0);

    const dlqPoisonSql = clinicId
      ? `SELECT COUNT(*) as cnt FROM job_dead_letter_queue WHERE clinic_id = ${p(1)} AND (poison_severity IN ('critical', 'high') OR failure_reason LIKE 'poison%')`
      : `SELECT COUNT(*) as cnt FROM job_dead_letter_queue WHERE (poison_severity IN ('critical', 'high') OR failure_reason LIKE 'poison%')`;
    const dlqPoisonRow = await db.get(dlqPoisonSql, clinicId ? [clinicId] : []);
    result.deadLetterQueue.poisonPills = Number(dlqPoisonRow?.cnt || dlqPoisonRow?.count || 0);
  } catch {
    // fallback
  }

  // 5. Active Workers (только глобально)
  if (!clinicId) {
    try {
      const workerSql = `SELECT COUNT(*) as c FROM worker_heartbeats WHERE status IN ('alive', 'draining')`;
      const workerRow = await db.get(workerSql);
      result.activeWorkers = Number(workerRow?.c || 0);
    } catch {
      // fallback
    }
  }

  // 6. Workflow Runs
  try {
    const wfSql = clinicId
      ? `SELECT status, COUNT(*) as c FROM workflow_runs WHERE clinic_id = ${p(1)} AND status IN ('pending', 'running') GROUP BY status`
      : `SELECT status, COUNT(*) as c FROM workflow_runs WHERE status IN ('pending', 'running') GROUP BY status`;
    const wfRows = await db.all(wfSql, clinicId ? [clinicId] : []);
    if (Array.isArray(wfRows)) {
      for (const r of wfRows) {
        if (r.status in result.workflowRuns) {
          result.workflowRuns[r.status] = Number(r.c || 0);
        }
      }
    }
  } catch {
    // fallback
  }

  // 7. Redis Queues
  try {
    const redisTel = await getRedisTelemetry();
    result.redis.connected = Boolean(redisTel.connected);
    result.redis.webhooksDlq = redisTel.queues?.webhooksDlq || 0;
    result.redis.delayedReminders = redisTel.queues?.delayedReminders || 0;
    result.redis.activeSessions = redisTel.queues?.activeSessions || 0;
  } catch {
    result.redis.connected = isRedisConnected();
  }

  // Обновление gauges для Prometheus
  if (!clinicId) {
    setGauge('heew_job_queue_depth', { status: 'pending' }, result.jobQueue.pending);
    setGauge('heew_job_queue_depth', { status: 'running' }, result.jobQueue.running);
    setGauge('heew_job_queue_depth', { status: 'retrying' }, result.jobQueue.retrying);
    setGauge('heew_job_queue_depth', { status: 'completed' }, result.jobQueue.completed);
    setGauge('heew_job_queue_depth', { status: 'failed' }, result.jobQueue.failed);
    setGauge('heew_job_queue_lag_seconds', {}, result.jobQueue.queueLagSeconds);
    setGauge('heew_job_dead_letter_queue_depth', {}, result.deadLetterQueue.total);
    setGauge('heew_active_workers_count', {}, result.activeWorkers);
    setGauge('heew_workflow_runs_active', {}, result.workflowRuns.pending + result.workflowRuns.running);
  }

  return result;
}

/**
 * 7. Обновление системных метрик хоста и процесса
 */
async function updateSystemGauges() {
  const cpu = calculateCpuUsagePercent();
  setGauge('heew_process_cpu_percent', {}, cpu.totalPercent);
  setGauge('heew_process_cpu_user_percent', {}, cpu.userPercent);
  setGauge('heew_process_cpu_system_percent', {}, cpu.systemPercent);
  setGauge('heew_process_event_loop_lag_ms', {}, eventLoopLagMs);
  setGauge('heew_process_event_loop_utilization_ratio', {}, cpu.eluRatio);

  const mem = process.memoryUsage();
  setGauge('heew_process_resident_memory_bytes', {}, mem.rss);
  setGauge('heew_process_heap_used_bytes', {}, mem.heapUsed);
  setGauge('heew_process_heap_total_bytes', {}, mem.heapTotal);
  setGauge('heew_process_external_memory_bytes', {}, mem.external);
  setGauge('heew_process_array_buffers_bytes', {}, mem.arrayBuffers || 0);
  setGauge('heew_process_uptime_seconds', {}, Math.floor(process.uptime()));

  const heapRatio = mem.heapTotal > 0 ? Number((mem.heapUsed / mem.heapTotal).toFixed(3)) : 0;
  setGauge('heew_process_heap_utilization_ratio', {}, heapRatio);

  const cpus = os.cpus();
  setGauge('heew_system_cpus_count', {}, cpus.length);
  setGauge('heew_system_free_memory_bytes', {}, os.freemem());
  setGauge('heew_system_total_memory_bytes', {}, os.totalmem());

  const load = os.loadavg();
  if (Array.isArray(load) && load.length >= 3) {
    setGauge('heew_system_load_average', { interval: '1m' }, Number(load[0].toFixed(2)));
    setGauge('heew_system_load_average', { interval: '5m' }, Number(load[1].toFixed(2)));
    setGauge('heew_system_load_average', { interval: '15m' }, Number(load[2].toFixed(2)));
  }

  // Redis
  try {
    const redisTel = await getRedisTelemetry();
    setGauge('heew_redis_connected', {}, redisTel.connected ? 1 : 0);
    setGauge('heew_redis_hit_ratio_percent', {}, redisTel.hitRatioPercent);
    setGauge('heew_redis_ops_per_second', {}, redisTel.opsPerSec);
    setGauge('heew_redis_used_memory_bytes', {}, redisTel.usedMemoryBytes);
    setGauge('heew_redis_connected_clients', {}, redisTel.connectedClients);
  } catch {
    setGauge('heew_redis_connected', {}, isRedisConnected() ? 1 : 0);
  }

  // SQLite DB & WAL
  try {
    if (fs.existsSync('./database.sqlite')) {
      setGauge('heew_sqlite_db_size_bytes', {}, fs.statSync('./database.sqlite').size);
    }
    if (fs.existsSync('./database.sqlite-wal')) {
      setGauge('heew_sqlite_wal_size_bytes', {}, fs.statSync('./database.sqlite-wal').size);
    } else {
      setGauge('heew_sqlite_wal_size_bytes', {}, 0);
    }
  } catch {
    // ignore
  }
}

/**
 * 8. Генерация официального Prometheus Text Exposition Format для /metrics
 */
export async function renderPrometheusMetrics(db = null) {
  await updateSystemGauges();
  if (db) {
    await collectQueueMetrics(db);
  }

  const lines = [
    '# HELP heew_http_requests_total Total number of HTTP requests processed by Heew CRM.',
    '# TYPE heew_http_requests_total counter',
  ];

  for (const [key, val] of counters.entries()) {
    lines.push(`${key} ${val}`);
  }

  lines.push('');
  lines.push('# HELP heew_gauges System, runtime, queue, and database gauges.');
  lines.push('# TYPE heew_process_resident_memory_bytes gauge');
  for (const [key, val] of gauges.entries()) {
    lines.push(`${key} ${val}`);
  }

  lines.push('');
  lines.push('# HELP heew_histograms Duration histograms in seconds.');
  for (const [_, hist] of histograms.entries()) {
    const baseLabels = formatLabels(hist.labels).replace(/^\{|\}$/g, '');
    lines.push(`# TYPE ${hist.name} histogram`);
    for (const bucket of hist.bucketList) {
      const bucketVal = hist.buckets.get(bucket) || 0;
      const bucketLabels = baseLabels ? `${baseLabels},le="${bucket}"` : `le="${bucket}"`;
      lines.push(`${hist.name}_bucket{${bucketLabels}} ${bucketVal}`);
    }
    const infLabels = baseLabels ? `${baseLabels},le="+Inf"` : `le="+Inf"`;
    lines.push(`${hist.name}_bucket{${infLabels}} ${hist.count}`);
    const sumLabels = baseLabels ? `{${baseLabels}}` : '';
    lines.push(`${hist.name}_sum${sumLabels} ${hist.sum.toFixed(4)}`);
    lines.push(`${hist.name}_count${sumLabels} ${hist.count}`);
  }

  lines.push('');
  return lines.join('\n');
}

/**
 * Функция вычисления персентиля из массива чисел
 */
function calculateQuantile(samples, p) {
  if (!samples || samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(Math.floor((p / 100) * sorted.length), sorted.length - 1);
  return sorted[index];
}

/**
 * 9. Агрегированная аналитическая сводка для внутренних UI-дашбордов Control Plane
 * с поддержкой потенантной изоляции (Tenant Isolation)
 */
export async function getMetricsSummary(db = null, { clinicId = null } = {}) {
  await updateSystemGauges();
  const queueMetrics = db ? await collectQueueMetrics(db, { clinicId }) : null;

  // 1. Фильтрация сэмплов при наличии clinicId (Tenant Isolation)
  const httpSamples = clinicId
    ? recentLatencySamples.filter((s) => s.clinicId === Number(clinicId))
    : recentLatencySamples;

  const jobSamples = clinicId
    ? recentJobSamples.filter((s) => s.clinicId === Number(clinicId))
    : recentJobSamples;

  const durations = httpSamples.map((s) => s.durationMs);
  const p50 = calculateQuantile(durations, 50);
  const p90 = calculateQuantile(durations, 90);
  const p95 = calculateQuantile(durations, 95);
  const p99 = calculateQuantile(durations, 99);

  // 2. Расчет ошибок HTTP
  let totalHttpReqs = 0;
  let errorHttp4xx = 0;
  let errorHttp5xx = 0;
  const routeStatsMap = new Map(); // route -> { total, errors, durations: [] }

  for (const s of httpSamples) {
    totalHttpReqs += 1;
    const is4xx = s.statusCode >= 400 && s.statusCode < 500;
    const is5xx = s.statusCode >= 500;
    if (is4xx) errorHttp4xx += 1;
    if (is5xx) errorHttp5xx += 1;

    let rStat = routeStatsMap.get(s.route);
    if (!rStat) {
      rStat = { route: s.route, total: 0, errors: 0, durations: [] };
      routeStatsMap.set(s.route, rStat);
    }
    rStat.total += 1;
    if (is4xx || is5xx) rStat.errors += 1;
    rStat.durations.push(s.durationMs);
  }

  // Если сэмплов мало или выборка из counters (для глобального уровня)
  if (!clinicId && totalHttpReqs === 0) {
    for (const [key, val] of counters.entries()) {
      if (key.startsWith('heew_http_requests_total')) {
        totalHttpReqs += val;
        const statusMatch = key.match(/status="(\d{3})"/);
        if (statusMatch) {
          const code = Number(statusMatch[1]);
          if (code >= 400 && code < 500) errorHttp4xx += val;
          if (code >= 500) errorHttp5xx += val;
        }
      }
    }
  }

  const totalHttpErrors = errorHttp4xx + errorHttp5xx;
  const overallHttpErrorRate =
    totalHttpReqs > 0 ? Number(((totalHttpErrors / totalHttpReqs) * 100).toFixed(2)) : 0;
  const http4xxRate = totalHttpReqs > 0 ? Number(((errorHttp4xx / totalHttpReqs) * 100).toFixed(2)) : 0;
  const http5xxRate = totalHttpReqs > 0 ? Number(((errorHttp5xx / totalHttpReqs) * 100).toFixed(2)) : 0;

  // Топ сбойных маршрутов
  const topFailingRoutes = Array.from(routeStatsMap.values())
    .map((r) => ({
      route: r.route,
      total: r.total,
      errors: r.errors,
      errorRate: Number(((r.errors / r.total) * 100).toFixed(1)),
      p50: calculateQuantile(r.durations, 50),
      p95: calculateQuantile(r.durations, 95),
    }))
    .sort((a, b) => b.errors - a.errors || b.errorRate - a.errorRate)
    .slice(0, 5);

  // 3. Задержки и ошибки базы данных
  const dbDurations = recentDbQuerySamples.map((s) => s.durationMs);
  const dbP50 = calculateQuantile(dbDurations, 50);
  const dbP95 = calculateQuantile(dbDurations, 95);

  // 4. Задержки и ошибки фоновых задач
  let jobsTotal = 0;
  let jobsFailed = 0;
  const jobTypeStats = {};
  for (const j of jobSamples) {
    jobsTotal += 1;
    if (j.status === 'failed') jobsFailed += 1;
    if (!jobTypeStats[j.jobType]) {
      jobTypeStats[j.jobType] = { total: 0, failed: 0, durations: [] };
    }
    jobTypeStats[j.jobType].total += 1;
    if (j.status === 'failed') jobTypeStats[j.jobType].failed += 1;
    jobTypeStats[j.jobType].durations.push(j.durationSec);
  }

  const jobErrorRate = jobsTotal > 0 ? Number(((jobsFailed / jobsTotal) * 100).toFixed(1)) : 0;
  const jobsLatencyByType = {};
  for (const [type, data] of Object.entries(jobTypeStats)) {
    jobsLatencyByType[type] = {
      total: data.total,
      failed: data.failed,
      p50Sec: Number(calculateQuantile(data.durations, 50).toFixed(3)),
      p95Sec: Number(calculateQuantile(data.durations, 95).toFixed(3)),
    };
  }

  // 5. Системные ресурсы
  const mem = process.memoryUsage();
  const heapUsedMb = Math.round(mem.heapUsed / 1024 / 1024);
  const heapTotalMb = Math.round(mem.heapTotal / 1024 / 1024);
  const rssMb = Math.round(mem.rss / 1024 / 1024);
  const externalMb = Math.round(mem.external / 1024 / 1024);
  const heapUtilization = mem.heapTotal > 0 ? Number((mem.heapUsed / mem.heapTotal).toFixed(3)) : 0;

  const cpu = calculateCpuUsagePercent();
  const hostTotalMemMb = Math.round(os.totalmem() / 1024 / 1024);
  const hostFreeMemMb = Math.round(os.freemem() / 1024 / 1024);
  const hostUsedPercent = Number((((hostTotalMemMb - hostFreeMemMb) / hostTotalMemMb) * 100).toFixed(1));

  let sqliteDbSizeMb = 0;
  let sqliteWalSizeMb = 0;
  try {
    if (fs.existsSync('./database.sqlite')) {
      sqliteDbSizeMb = Number((fs.statSync('./database.sqlite').size / 1024 / 1024).toFixed(2));
    }
    if (fs.existsSync('./database.sqlite-wal')) {
      sqliteWalSizeMb = Number((fs.statSync('./database.sqlite-wal').size / 1024 / 1024).toFixed(2));
    }
  } catch {
    // ignore
  }

  // Запись среза в историю
  const snapshot = {
    timestamp: new Date().toISOString(),
    errorRate: overallHttpErrorRate,
    rps: rpsWindow.recentRpsHistory.at(-1)?.rps || 0,
    httpP50Ms: p50,
    httpP95Ms: p95,
    dbP50Ms: dbP50,
    dbP95Ms: dbP95,
    cpuPercent: cpu.totalPercent,
    heapUsedMb,
    pendingJobs: queueMetrics?.jobQueue?.pending || 0,
    runningJobs: queueMetrics?.jobQueue?.running || 0,
    queueLagSeconds: queueMetrics?.jobQueue?.queueLagSeconds || 0,
  };

  metricSnapshotsHistory.push(snapshot);
  if (metricSnapshotsHistory.length > MAX_SNAPSHOT_HISTORY) {
    metricSnapshotsHistory.shift();
  }

  return {
    // 1. Четыре столпа D5.5.2
    errorRates: {
      overallHttpErrorRate,
      httpTotal: totalHttpReqs,
      http4xx: errorHttp4xx,
      http5xx: errorHttp5xx,
      http4xxRate,
      http5xxRate,
      topFailingRoutes,
      jobErrorRate,
      jobsTotal,
      jobsFailed,
      dbSlowQueriesTotal,
      dbWarnQueriesTotal,
    },
    latencies: {
      http: {
        p50Ms: p50,
        p90Ms: p90,
        p95Ms: p95,
        p99Ms: p99,
        samplesCount: httpSamples.length,
      },
      database: {
        p50Ms: dbP50,
        p95Ms: dbP95,
        slowQueriesTotal: dbSlowQueriesTotal,
        warnQueriesTotal: dbWarnQueriesTotal,
        samplesCount: recentDbQuerySamples.length,
      },
      jobs: jobsLatencyByType,
    },
    queueDepths: queueMetrics || {
      jobQueue: { pending: 0, running: 0, retrying: 0, completed: 0, failed: 0, total: 0, queueLagSeconds: 0 },
      deadLetterQueue: { total: 0, poisonPills: 0 },
      activeWorkers: 0,
    },
    resources: {
      cpu: {
        percent: cpu.totalPercent,
        userPercent: cpu.userPercent,
        systemPercent: cpu.systemPercent,
        coresCount: os.cpus().length,
      },
      memory: {
        rssMb,
        heapUsedMb,
        heapTotalMb,
        externalMb,
        heapUtilization,
      },
      eventLoop: {
        lagMs: eventLoopLagMs,
        utilizationRatio: cpu.eluRatio,
      },
      host: {
        loadAvg1m: os.loadavg()[0] || 0,
        loadAvg5m: os.loadavg()[1] || 0,
        loadAvg15m: os.loadavg()[2] || 0,
        totalMemMb: hostTotalMemMb,
        freeMemMb: hostFreeMemMb,
        usedMemPercent: hostUsedPercent,
        coresCount: os.cpus().length,
        cpusCount: os.cpus().length,
        uptimeSeconds: Math.floor(os.uptime()),
      },
      database: {
        sqliteDbSizeMb,
        sqliteWalSizeMb,
      },
    },
    history: metricSnapshotsHistory,

    // 2. Плоские поля обратной совместимости (alerts.js и legacy Control Plane)
    http_requests_total: totalHttpReqs,
    http_errors_total: totalHttpErrors,
    http_latency_p95_ms: p95,
    db_slow_queries_total: dbSlowQueriesTotal,
    event_loop_lag_ms: eventLoopLagMs,
    process_heap_used_bytes: mem.heapUsed,
    process_heap_total_bytes: mem.heapTotal,
    rpsHistory: rpsWindow.recentRpsHistory,
    traffic: {
      totalRequests: totalHttpReqs,
      currentRps: rpsWindow.recentRpsHistory.at(-1)?.rps || 0,
      currentErrorRate: rpsWindow.recentRpsHistory.at(-1)?.errorRate || 0,
    },
    latency: {
      p50,
      p90,
      p95,
      p99,
      p50Ms: p50,
      p90Ms: p90,
      p95Ms: p95,
      p99Ms: p99,
      samplesCount: httpSamples.length,
    },
    memory: {
      heapUsedMb,
      heapTotalMb,
      rssMb,
    },
    system: {
      uptimeSeconds: Math.floor(process.uptime()),
      heapUsedMb,
      heapTotalMb,
      rssMb,
    },
  };
}
