import os from 'os';
import fs from 'fs';
import { getRedisTelemetry, isRedisConnected } from '../cache/redis.js';

/**
 * Enterprise Prometheus Metrics Collector for Heew CRM
 * Generates official Prometheus text exposition format (/metrics)
 * and detailed JSON analytics for internal Control Plane dashboards.
 */

// Стандартные бакеты гистограммы задержек HTTP (в секундах)
const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

// In-memory хранилище метрик
const counters = new Map(); // key -> number
const histograms = new Map(); // key -> { count, sum, buckets: Map<number, number> }
const gauges = new Map(); // key -> number

// Кольцевой буфер истории задержек для расчета квантилей P50, P90, P95, P99
const MAX_RECENT_SAMPLES = 2000;
const recentLatencySamples = []; // { timestamp, durationMs, status, route }

// 1-минутные интервальные счетчики для расчета текущего RPS
const rpsWindow = {
  windowStart: Date.now(),
  requestCount: 0,
  errorCount: 0,
  recentRpsHistory: [], // [{ timestamp, rps, errorRate }]
};

// Текущий лаг Event Loop (мс), обновляется лёгким сэмплером
let eventLoopLagMs = 0;
const EVENT_LOOP_SAMPLE_INTERVAL = 1000;
setInterval(() => {
  const start = process.hrtime.bigint();
  setImmediate(() => {
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    eventLoopLagMs = Math.round(elapsedMs);
  });
}, EVENT_LOOP_SAMPLE_INTERVAL).unref();

// Счётчик медленных SQL-запросов (>500 мс)
let dbSlowQueriesTotal = 0;
export function recordSlowQuery() {
  dbSlowQueriesTotal += 1;
}

export function getEventLoopLagMs() {
  return eventLoopLagMs;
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

export function observeHistogram(name, labels = {}, valueSec = 0) {
  const baseKey = `${name}${formatLabels(labels)}`;
  let hist = histograms.get(baseKey);
  if (!hist) {
    hist = {
      name,
      labels,
      count: 0,
      sum: 0,
      buckets: new Map(LATENCY_BUCKETS.map((b) => [b, 0])),
    };
    histograms.set(baseKey, hist);
  }

  hist.count += 1;
  hist.sum += valueSec;

  for (const bucket of LATENCY_BUCKETS) {
    if (valueSec <= bucket) {
      hist.buckets.set(bucket, (hist.buckets.get(bucket) || 0) + 1);
    }
  }
}

/**
 * Запись факта входящего HTTP-запроса
 */
export function recordHttpRequest({
  method = 'GET',
  route = '/unknown',
  statusCode = 200,
  durationSec = 0,
  clinicId = null,
}) {
  const statusStr = String(statusCode);
  const isError = statusCode >= 400;

  // 1. Инкремент общего счетчика запросов
  incrementCounter('heew_http_requests_total', {
    method,
    route,
    status: statusStr,
    clinic_id: clinicId || 'none',
  });

  // 2. Наблюдение гистограммы задержек
  observeHistogram('heew_http_request_duration_seconds', { method, route, status: statusStr }, durationSec);

  // 3. Запись в скользящий буфер квантилей
  const durationMs = Math.round(durationSec * 1000);
  recentLatencySamples.push({
    timestamp: Date.now(),
    durationMs,
    statusCode,
    route,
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
 * Запись выполнения воркера
 */
export function recordWorkerExecution({ workerId, status, durationSec, itemsProcessed }) {
  incrementCounter('heew_worker_runs_total', { worker_id: workerId, status });
  observeHistogram('heew_worker_duration_seconds', { worker_id: workerId }, durationSec);
  if (itemsProcessed) {
    incrementCounter('heew_worker_items_processed_total', { worker_id: workerId }, itemsProcessed);
  }
}

/**
 * Запись расхода AI токенов
 */
export function recordAiTokenUsage({ clinicId, model, tokensUsed }) {
  incrementCounter('heew_ai_tokens_total', { clinic_id: clinicId || 'global', model: model || 'default' }, tokensUsed);
}

/**
 * Сбор системных метрик процесса (CPU, RAM, Redis, SQLite)
 */
async function updateSystemGauges() {
  const mem = process.memoryUsage();
  setGauge('heew_process_resident_memory_bytes', {}, mem.rss);
  setGauge('heew_process_heap_used_bytes', {}, mem.heapUsed);
  setGauge('heew_process_heap_total_bytes', {}, mem.heapTotal);
  setGauge('heew_process_external_memory_bytes', {}, mem.external);
  setGauge('heew_process_uptime_seconds', {}, Math.floor(process.uptime()));

  const cpus = os.cpus();
  setGauge('heew_system_cpus_count', {}, cpus.length);
  setGauge('heew_system_free_memory_bytes', {}, os.freemem());
  setGauge('heew_system_total_memory_bytes', {}, os.totalmem());

  // 1. Метрики Redis и очередей
  try {
    const redisTel = await getRedisTelemetry();
    setGauge('heew_redis_connected', {}, redisTel.connected ? 1 : 0);
    setGauge('heew_redis_hit_ratio_percent', {}, redisTel.hitRatioPercent);
    setGauge('heew_redis_ops_per_second', {}, redisTel.opsPerSec);
    setGauge('heew_redis_used_memory_bytes', {}, redisTel.usedMemoryBytes);
    setGauge('heew_redis_connected_clients', {}, redisTel.connectedClients);
    setGauge('heew_redis_evicted_keys_total', {}, redisTel.evictedKeysTotal);
    setGauge('heew_redis_hits_total', {}, redisTel.hitsTotal);
    setGauge('heew_redis_misses_total', {}, redisTel.missesTotal);

    setGauge('heew_redis_queue_length', { queue: 'webhooks_dlq' }, redisTel.queues.webhooksDlq);
    setGauge('heew_redis_queue_length', { queue: 'delayed_reminders' }, redisTel.queues.delayedReminders);
    setGauge('heew_redis_queue_length', { queue: 'active_sessions' }, redisTel.queues.activeSessions);
  } catch {
    setGauge('heew_redis_connected', {}, isRedisConnected() ? 1 : 0);
  }

  // 2. Метрики SQLite DB & WAL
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
 * Генерация официального Prometheus Text Exposition Format для /metrics
 */
export async function renderPrometheusMetrics() {
  await updateSystemGauges();

  const lines = [
    '# HELP heew_http_requests_total Total number of HTTP requests processed by Heew CRM.',
    '# TYPE heew_http_requests_total counter',
  ];

  // Вывод counters
  for (const [key, val] of counters.entries()) {
    lines.push(`${key} ${val}`);
  }

  // Вывод gauges
  lines.push('');
  lines.push('# HELP heew_process_metrics System runtime metrics for Node.js process.');
  lines.push('# TYPE heew_process_resident_memory_bytes gauge');
  for (const [key, val] of gauges.entries()) {
    lines.push(`${key} ${val}`);
  }

  // Вывод histograms
  lines.push('');
  lines.push('# HELP heew_http_request_duration_seconds HTTP request duration histogram in seconds.');
  lines.push('# TYPE heew_http_request_duration_seconds histogram');

  for (const [_, hist] of histograms.entries()) {
    const baseLabels = formatLabels(hist.labels).replace(/^\{|\}$/g, '');
    for (const bucket of LATENCY_BUCKETS) {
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
 * Агрегированная аналитическая сводка для внутренних UI-дашбордов Control Plane
 */
export async function getMetricsSummary() {
  await updateSystemGauges();

  // Расчет квантилей задержки P50, P90, P95, P99
  const durations = recentLatencySamples.map((s) => s.durationMs).sort((a, b) => a - b);
  const count = durations.length;

  const getPercentile = (p) => {
    if (count === 0) return 0;
    const index = Math.min(Math.floor((p / 100) * count), count - 1);
    return durations[index];
  };

  const p50 = getPercentile(50);
  const p90 = getPercentile(90);
  const p95 = getPercentile(95);
  const p99 = getPercentile(99);

  let totalReqs = 0;
  let errorReqs = 0;
  for (const [key, val] of counters.entries()) {
    if (key.startsWith('heew_http_requests_total')) {
      totalReqs += val;
      const statusMatch = key.match(/status="(\d{3})"/);
      if (statusMatch && Number(statusMatch[1]) >= 400) {
        errorReqs += val;
      }
    }
  }

  const heapUsedMb = Math.round(process.memoryUsage().heapUsed / 1024 / 1024);
  const heapTotalMb = Math.round(process.memoryUsage().heapTotal / 1024 / 1024);
  const rssMb = Math.round(process.memoryUsage().rss / 1024 / 1024);

  return {
    rpsHistory: rpsWindow.recentRpsHistory,
    // Flat fields consumed by the alert engine (src-server/telemetry/alerts.js)
    http_requests_total: totalReqs,
    http_errors_total: errorReqs,
    http_latency_p95_ms: p95,
    db_slow_queries_total: dbSlowQueriesTotal,
    event_loop_lag_ms: eventLoopLagMs,
    process_heap_used_bytes: process.memoryUsage().heapUsed,
    process_heap_total_bytes: process.memoryUsage().heapTotal,
    traffic: {
      totalRequests: totalReqs,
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
      samplesCount: count,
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
