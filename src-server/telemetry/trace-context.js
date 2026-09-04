import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';

/**
 * Enterprise Trace Context Manager for Heew CRM
 * Implements D5.5.1: Request/Job/Workflow/AI/Audit trace correlation
 * using Node.js AsyncLocalStorage for transparent context propagation.
 */

const asyncLocalStorage = new AsyncLocalStorage();

/**
 * Normalizes or creates a structured trace context object
 * @param {object} options
 * @returns {object}
 */
export function createTraceContext({
  correlationId = null,
  traceId = null,
  spanId = null,
  parentSpanId = null,
  clinicId = null,
  accountId = null,
  source = 'system',
  metadata = {},
} = {}) {
  const finalTraceId = String(traceId || correlationId || crypto.randomUUID());
  const finalCorrelationId = String(correlationId || finalTraceId);
  const finalSpanId = String(spanId || crypto.randomBytes(8).toString('hex'));

  return Object.freeze({
    traceId: finalTraceId,
    correlationId: finalCorrelationId,
    spanId: finalSpanId,
    parentSpanId: parentSpanId ? String(parentSpanId) : null,
    clinicId: clinicId !== null && clinicId !== undefined ? Number(clinicId) : null,
    accountId: accountId !== null && accountId !== undefined ? Number(accountId) : null,
    source: String(source || 'system'),
    metadata: metadata && typeof metadata === 'object' ? { ...metadata } : {},
    createdAt: new Date().toISOString(),
  });
}

/**
 * Runs a function within an active trace context
 * @template T
 * @param {object} context
 * @param {() => T | Promise<T>} fn
 * @returns {T | Promise<T>}
 */
export function runWithTrace(context, fn) {
  const normalized = context && context.traceId && context.correlationId
    ? context
    : createTraceContext(context || {});

  return asyncLocalStorage.run(normalized, fn);
}

/**
 * Retrieves the currently active trace context or null
 * @returns {object|null}
 */
export function getTraceContext() {
  return asyncLocalStorage.getStore() || null;
}

/**
 * Retrieves the active correlation ID or null
 * @returns {string|null}
 */
export function getCorrelationId() {
  const ctx = getTraceContext();
  return ctx ? ctx.correlationId : null;
}

/**
 * Retrieves the active trace ID or null
 * @returns {string|null}
 */
export function getTraceId() {
  const ctx = getTraceContext();
  return ctx ? (ctx.traceId || ctx.correlationId) : null;
}

/**
 * Creates a child span context inheriting traceId and correlationId
 * @param {string} spanName
 * @param {object} [attributes]
 * @returns {object}
 */
export function createChildSpan(spanName = 'operation', attributes = {}) {
  const parent = getTraceContext();
  return createTraceContext({
    traceId: parent ? parent.traceId : null,
    correlationId: parent ? parent.correlationId : null,
    parentSpanId: parent ? parent.spanId : null,
    clinicId: parent ? parent.clinicId : null,
    accountId: parent ? parent.accountId : null,
    source: parent ? parent.source : 'system',
    metadata: {
      ...(parent ? parent.metadata : {}),
      spanName,
      ...attributes,
    },
  });
}

/**
 * Parses a standard W3C traceparent header (version-traceid-parentid-traceflags)
 * Example: '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'
 * @param {string} header
 * @returns {{ traceId: string, parentSpanId: string, sampled: boolean } | null}
 */
export function parseTraceparent(header) {
  if (!header || typeof header !== 'string') return null;
  const parts = header.trim().split('-');
  if (parts.length < 4 || parts[0] !== '00') return null;
  const traceId = parts[1];
  const parentSpanId = parts[2];
  const flags = parts[3];
  if (!traceId || !parentSpanId || traceId.length !== 32 || parentSpanId.length !== 16) {
    return null;
  }
  return {
    traceId,
    parentSpanId,
    sampled: flags === '01',
  };
}

/**
 * Formats trace parameters into a W3C traceparent header
 * @param {string} traceId
 * @param {string} spanId
 * @param {boolean} [sampled]
 * @returns {string}
 */
export function formatTraceparent(traceId, spanId, sampled = true) {
  const cleanTraceId = (traceId || crypto.randomUUID().replace(/-/g, '')).replace(/-/g, '').padStart(32, '0').slice(0, 32);
  const cleanSpanId = (spanId || crypto.randomBytes(8).toString('hex')).padStart(16, '0').slice(0, 16);
  const flags = sampled ? '01' : '00';
  return `00-${cleanTraceId}-${cleanSpanId}-${flags}`;
}

export const TraceContext = {
  create: createTraceContext,
  run: runWithTrace,
  get: getTraceContext,
  getCorrelationId,
  getTraceId,
  createChildSpan,
  parseTraceparent,
  formatTraceparent,
};
