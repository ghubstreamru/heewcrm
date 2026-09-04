import crypto from 'crypto';
import { getTraceContext } from './trace-context.js';

/**
 * Enterprise Structured Logger & Loki-compatible Streamer for Heew CRM
 * Provides ring-buffered in-memory logs, JSON output, and real-time SSE streaming.
 */

export const LOG_LEVELS = {
  TRACE: 10,
  DEBUG: 20,
  INFO: 30,
  WARN: 40,
  ERROR: 50,
  FATAL: 60,
};

const LEVEL_NAMES = {
  10: 'TRACE',
  20: 'DEBUG',
  30: 'INFO',
  40: 'WARN',
  50: 'ERROR',
  60: 'FATAL',
};

const MAX_BUFFERED_LOGS = 2500;
const logRingBuffer = [];
const sseSubscribers = new Set();

export function emitLog(levelNumber, message, context = {}) {
  const timestamp = new Date().toISOString();
  const level = LEVEL_NAMES[levelNumber] || 'INFO';
  const activeTrace = getTraceContext();

  const correlationId = context.correlationId || activeTrace?.correlationId || null;
  const clinicId = context.clinicId !== undefined && context.clinicId !== null
    ? context.clinicId
    : (activeTrace?.clinicId || null);
  const accountId = context.accountId !== undefined && context.accountId !== null
    ? context.accountId
    : (activeTrace?.accountId || null);

  const entry = {
    id: crypto.randomUUID(),
    timestamp,
    level,
    levelNumber,
    message: String(message || ''),
    service: context.service || 'crm-api',
    clinicId,
    subdomain: context.subdomain || null,
    accountId,
    correlationId,
    traceId: context.traceId || activeTrace?.traceId || correlationId,
    spanId: context.spanId || activeTrace?.spanId || null,
    parentSpanId: context.parentSpanId || activeTrace?.parentSpanId || null,
    source: context.source || activeTrace?.source || 'system',
    durationMs: context.durationMs !== undefined ? Number(context.durationMs) : null,
    http: context.http || null,
    error: context.error ? {
      name: context.error.name || 'Error',
      message: context.error.message || String(context.error),
      stack: context.error.stack || null,
    } : null,
    metadata: {
      ...(activeTrace?.metadata || {}),
      ...(context.metadata || {}),
    },
  };

  // 1. Сохранение в кольцевой буфер памяти
  logRingBuffer.push(entry);
  if (logRingBuffer.length > MAX_BUFFERED_LOGS) {
    logRingBuffer.shift();
  }

  // 2. Стандартный вывод в stdout в формате JSON (для Docker / Promtail / Loki / PM2)
  const isDev = process.env.NODE_ENV !== 'production';
  if (!isDev) {
    console.log(JSON.stringify(entry));
  }

  // 3. Рассылка подключенным SSE-клиентам в реальном времени
  if (sseSubscribers.size > 0) {
    const ssePayload = `data: ${JSON.stringify(entry)}\n\n`;
    for (const res of sseSubscribers) {
      try {
        res.write(ssePayload);
      } catch {
        sseSubscribers.delete(res);
      }
    }
  }

  return entry;
}

export const logger = {
  trace: (msg, ctx) => emitLog(LOG_LEVELS.TRACE, msg, ctx),
  debug: (msg, ctx) => emitLog(LOG_LEVELS.DEBUG, msg, ctx),
  info: (msg, ctx) => emitLog(LOG_LEVELS.INFO, msg, ctx),
  warn: (msg, ctx) => emitLog(LOG_LEVELS.WARN, msg, ctx),
  error: (msg, ctx) => emitLog(LOG_LEVELS.ERROR, msg, ctx),
  fatal: (msg, ctx) => emitLog(LOG_LEVELS.FATAL, msg, ctx),
};

/**
 * Подключение нового SSE-подписчика на живой поток логов
 */
export function subscribeToLogStream(res) {
  sseSubscribers.add(res);

  // Отправляем последние 50 записей новому клиенту
  const initialBatch = logRingBuffer.slice(-50);
  for (const entry of initialBatch) {
    res.write(`data: ${JSON.stringify(entry)}\n\n`);
  }

  res.on('close', () => {
    sseSubscribers.delete(res);
  });
}

/**
 * Выборка логов с фильтрами по уровню, клинике, поисковому слову
 */
export function queryLogs({
  level = 'ALL',
  clinicId = null,
  correlationId = null,
  search = '',
  limit = 100,
  offset = 0,
} = {}) {
  let filtered = [...logRingBuffer];

  if (level && level !== 'ALL') {
    const minLevel = LOG_LEVELS[level.toUpperCase()] || 0;
    filtered = filtered.filter((l) => l.levelNumber >= minLevel);
  }

  if (clinicId) {
    filtered = filtered.filter((l) => String(l.clinicId) === String(clinicId));
  }

  if (correlationId) {
    filtered = filtered.filter((l) => l.correlationId && String(l.correlationId) === String(correlationId));
  }

  if (search && search.trim()) {
    const q = search.toLowerCase().trim();
    filtered = filtered.filter(
      (l) =>
        l.message.toLowerCase().includes(q) ||
        (l.correlationId && l.correlationId.toLowerCase().includes(q)) ||
        (l.service && l.service.toLowerCase().includes(q)) ||
        (l.error && l.error.message.toLowerCase().includes(q))
    );
  }

  // Сортировка по убыванию времени (свежие сверху)
  filtered.reverse();

  const total = filtered.length;
  const numLimit = Math.min(Number(limit) || 100, 500);
  const numOffset = Number(offset) || 0;
  const items = filtered.slice(numOffset, numOffset + numLimit);

  return {
    total,
    items,
    limit: numLimit,
    offset: numOffset,
  };
}
