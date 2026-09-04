import { getCorrelationId } from '../telemetry/trace-context.js';
import { recordSecurityEventMetric } from '../telemetry/metrics.js';
import { DIALECTS } from '../db/dialect.js';

/**
 * Enterprise Security Events Subsystem for Heew CRM
 * Implements D5.5.3: Security events: auth, permissions, exports, destroy and secret access.
 * Enforces tamper-resistance (Append-Only), zero-secrets leak sanitization,
 * strict tenant isolation, and dual-dialect (SQLite & PostgreSQL) support.
 */

export const SECURITY_EVENT_CATEGORIES = Object.freeze([
  'auth',
  'permission',
  'export',
  'destroy',
  'secret_access',
]);

export const SECURITY_SEVERITY_LEVELS = Object.freeze([
  'info',
  'warning',
  'critical',
]);

export const SECURITY_EVENT_STATUSES = Object.freeze([
  'success',
  'failure',
  'blocked',
]);

export const SECURITY_ACTOR_TYPES = Object.freeze([
  'user',
  'system',
  'service_account',
  'anonymous',
]);

// Sensitive keys matching pattern for Zero-Secrets Leak Gate
const SENSITIVE_KEY_PATTERN = /password|passwd|secret|token|bearer|authorization|cookie|session|credential|private_key|key_hash|auth_tag|salt|access_token|refresh_token/i;

/**
 * Recursively sanitizes details object to prevent ANY passwords,
 * tokens, session secrets, or private keys from leaking into the audit trail.
 * @param {*} value
 * @param {number} depth
 * @returns {*}
 */
export function sanitizeSecurityEventDetails(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (depth > 6) return '[MAX_DEPTH_EXCEEDED]';

  if (typeof value === 'string') {
    // Truncate overly long strings
    if (value.length > 2000) {
      return `${value.slice(0, 2000)}...[TRUNCATED]`;
    }
    // Mask potential raw JWT or secret keys
    if (/^Bearer\s+[A-Za-z0-9-_.]+/i.test(value)) {
      return 'Bearer [REDACTED]';
    }
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeSecurityEventDetails(item, depth + 1));
  }

  if (typeof value === 'object') {
    const sanitized = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        sanitized[k] = '[REDACTED]';
      } else {
        sanitized[k] = sanitizeSecurityEventDetails(v, depth + 1);
      }
    }
    return sanitized;
  }

  return String(value);
}

/**
 * Initializes the persistent security_events table, indexes, and append-only triggers
 * @param {object} client - Database client or openDatabase handle
 */
export async function initializeSecurityEventsSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required for security events');

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const idType = isPg ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

  await client.exec(`
    CREATE TABLE IF NOT EXISTS security_events (
      id ${idType},
      clinic_id INTEGER DEFAULT NULL,
      account_id INTEGER DEFAULT NULL,
      membership_id INTEGER DEFAULT NULL,
      event_category TEXT NOT NULL CHECK(event_category IN ('auth', 'permission', 'export', 'destroy', 'secret_access')),
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('info', 'warning', 'critical')),
      status TEXT NOT NULL CHECK(status IN ('success', 'failure', 'blocked')),
      actor_type TEXT NOT NULL DEFAULT 'user' CHECK(actor_type IN ('user', 'system', 'service_account', 'anonymous')),
      ip_address TEXT DEFAULT NULL,
      user_agent TEXT DEFAULT NULL,
      correlation_id TEXT DEFAULT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_security_events_clinic_cat ON security_events(clinic_id, event_category, id DESC);
    CREATE INDEX IF NOT EXISTS idx_security_events_correlation ON security_events(clinic_id, correlation_id);
    CREATE INDEX IF NOT EXISTS idx_security_events_type_created ON security_events(event_type, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_security_events_severity ON security_events(severity, created_at DESC);
  `);

  // Tamper Resistance: Append-only triggers preventing any UPDATE or DELETE
  if (isPg) {
    await client.exec(`
      CREATE OR REPLACE FUNCTION trg_security_events_prevent_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'security events log is append-only';
      END;
      $$ LANGUAGE plpgsql;

      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_security_events_append_only_update') THEN
          CREATE TRIGGER trg_security_events_append_only_update
          BEFORE UPDATE ON security_events
          FOR EACH ROW EXECUTE FUNCTION trg_security_events_prevent_mutation();
        END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_security_events_append_only_delete') THEN
          CREATE TRIGGER trg_security_events_append_only_delete
          BEFORE DELETE ON security_events
          FOR EACH ROW EXECUTE FUNCTION trg_security_events_prevent_mutation();
        END IF;
      END $$;
    `);
  } else {
    await client.exec(`
      CREATE TRIGGER IF NOT EXISTS trg_security_events_append_only_update
      BEFORE UPDATE ON security_events
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'security events log is append-only');
      END;

      CREATE TRIGGER IF NOT EXISTS trg_security_events_append_only_delete
      BEFORE DELETE ON security_events
      FOR EACH ROW
      BEGIN
        SELECT RAISE(ABORT, 'security events log is append-only');
      END;
    `);
  }
}

/**
 * Records a security event with zero-secrets sanitization and correlation context.
 * @param {object} client - Database handle
 * @param {object} params
 */
export async function recordSecurityEvent(client, {
  clinicId = null,
  accountId = null,
  membershipId = null,
  category = 'auth',
  type = '',
  severity = 'info',
  status = 'success',
  actorType = 'user',
  ip = null,
  userAgent = null,
  correlationId = null,
  details = {},
} = {}) {
  if (!client) {
    console.warn('[WARNING] No db client provided to recordSecurityEvent, skipping audit');
    return null;
  }

  // Validate category
  if (!SECURITY_EVENT_CATEGORIES.includes(category)) {
    throw new TypeError(`Invalid security event category: ${category}`);
  }
  // Validate severity
  if (!SECURITY_SEVERITY_LEVELS.includes(severity)) {
    throw new TypeError(`Invalid security event severity: ${severity}`);
  }
  // Validate status
  if (!SECURITY_EVENT_STATUSES.includes(status)) {
    throw new TypeError(`Invalid security event status: ${status}`);
  }
  // Validate actor type
  if (!SECURITY_ACTOR_TYPES.includes(actorType)) {
    throw new TypeError(`Invalid security actor type: ${actorType}`);
  }

  const effectiveCorrelationId = correlationId || getCorrelationId() || null;
  const sanitizedDetails = sanitizeSecurityEventDetails(details || {});
  const detailsJson = JSON.stringify(sanitizedDetails);

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);

  try {
    let result;
    if (isPg) {
      const sql = `
        INSERT INTO security_events
          (clinic_id, account_id, membership_id, event_category, event_type, severity, status, actor_type, ip_address, user_agent, correlation_id, details_json)
        VALUES
          ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING id, created_at;
      `;
      const pgParams = [
        clinicId,
        accountId,
        membershipId,
        category,
        type,
        severity,
        status,
        actorType,
        ip,
        userAgent,
        effectiveCorrelationId,
        detailsJson,
      ];
      result = typeof client.run === 'function'
        ? await client.run(sql, pgParams)
        : await client.get(sql, pgParams);
    } else {
      const sql = `
        INSERT INTO security_events
          (clinic_id, account_id, membership_id, event_category, event_type, severity, status, actor_type, ip_address, user_agent, correlation_id, details_json)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
      `;
      result = await client.run(sql, [
        clinicId,
        accountId,
        membershipId,
        category,
        type,
        severity,
        status,
        actorType,
        ip,
        userAgent,
        effectiveCorrelationId,
        detailsJson,
      ]);
    }

    // Update Prometheus / SRE telemetry metrics
    recordSecurityEventMetric({ category, severity, status });

    return {
      id: isPg ? (result?.id ?? result?.lastID) : result?.lastID,
      clinicId,
      category,
      type,
      severity,
      status,
      correlationId: effectiveCorrelationId,
    };
  } catch (err) {
    console.warn(`[WARNING] Failed to record security event [${category}/${type}]:`, err.message);
    return null;
  }
}

/**
 * Queries security events with strict tenant isolation and filtering
 * @param {object} client - Database handle
 * @param {object} params
 */
export async function getSecurityEvents(client, {
  clinicId = null,
  category = null,
  severity = null,
  status = null,
  correlationId = null,
  fromDate = null,
  toDate = null,
  limit = 50,
  offset = 0,
  isPlatformAdmin = false,
  allClinics = false,
} = {}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const conditions = [];
  const params = [];

  // Tenant Isolation logic
  if (!isPlatformAdmin || (!allClinics && clinicId !== null)) {
    if (clinicId === null) {
      conditions.push('clinic_id IS NULL');
    } else {
      params.push(clinicId);
      conditions.push(isPg ? `clinic_id = $${params.length}` : 'clinic_id = ?');
    }
  } else if (clinicId !== null) {
    params.push(clinicId);
    conditions.push(isPg ? `clinic_id = $${params.length}` : 'clinic_id = ?');
  }

  if (category) {
    params.push(category);
    conditions.push(isPg ? `event_category = $${params.length}` : 'event_category = ?');
  }

  if (severity) {
    params.push(severity);
    conditions.push(isPg ? `severity = $${params.length}` : 'severity = ?');
  }

  if (status) {
    params.push(status);
    conditions.push(isPg ? `status = $${params.length}` : 'status = ?');
  }

  if (correlationId) {
    params.push(correlationId);
    conditions.push(isPg ? `correlation_id = $${params.length}` : 'correlation_id = ?');
  }

  if (fromDate) {
    params.push(fromDate);
    conditions.push(isPg ? `created_at >= $${params.length}` : 'created_at >= ?');
  }

  if (toDate) {
    params.push(toDate);
    conditions.push(isPg ? `created_at <= $${params.length}` : 'created_at <= ?');
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  // Get total count
  const countSql = `SELECT COUNT(*) as total FROM security_events ${whereClause}`;
  const totalRow = await client.get(countSql, params);
  const total = Number(totalRow?.total || totalRow?.count || 0);

  // Get paginated items
  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const paginationClause = `LIMIT ${safeLimit} OFFSET ${safeOffset}`;

  const itemsSql = `
    SELECT
      id, clinic_id, account_id, membership_id, event_category, event_type,
      severity, status, actor_type, ip_address, user_agent, correlation_id,
      details_json, created_at
    FROM security_events
    ${whereClause}
    ORDER BY id DESC
    ${paginationClause}
  `;

  const rows = await client.all(itemsSql, params);

  const items = (rows || []).map((row) => {
    let details = {};
    if (row.details_json) {
      try {
        details = JSON.parse(row.details_json);
      } catch {
        details = { raw: row.details_json };
      }
    }
    return {
      id: row.id,
      clinicId: row.clinic_id,
      accountId: row.account_id,
      membershipId: row.membership_id,
      category: row.event_category,
      type: row.event_type,
      severity: row.severity,
      status: row.status,
      actorType: row.actor_type,
      ip: row.ip_address,
      userAgent: row.user_agent,
      correlationId: row.correlation_id,
      details,
      createdAt: row.created_at,
    };
  });

  return {
    items,
    total,
    limit: safeLimit,
    offset: safeOffset,
  };
}
