import crypto from 'crypto';
import { DIALECTS } from '../db/dialect.js';
import { logger } from './logger.js';
import {
  recordAlertFiredMetric,
  recordAlertDeduplicatedMetric,
  recordAlertFlappingMetric,
  recordAlertRoutedMetric,
} from './metrics.js';
import { dispatchAlertMultiChannel } from './alerts.js';
import { createEmergencyIncidentTask } from './weeek.js';

/**
 * Enterprise Alert Routing, Deduplication & Runbooks Subsystem (D5.5.4)
 * Features:
 * - Deterministic alert fingerprinting
 * - Window-based deduplication (alert flood protection)
 * - Anti-flapping suppression (state transition throttling)
 * - Multi-tier routing matrix (L1 Helpdesk, L2 Support, L3 SRE)
 * - Actionable runbook deep-linking (interactive Wiki articles + 1-Click diagnostic commands)
 * - Auto-escalation of unacknowledged critical alerts
 * - Dual-dialect persistent audit trail (SQLite & PostgreSQL)
 * - Strict Zero-Emoji standard: ASCII badges only
 */

export const ALERT_SEVERITIES = Object.freeze(['info', 'warning', 'critical']);
export const ALERT_TIERS = Object.freeze(['L1', 'L2', 'L3']);
export const ALERT_STATUSES = Object.freeze(['firing', 'acknowledged', 'resolved', 'flapping', 'suppressed']);

/**
 * Interactive Runbooks Catalog with pre-computed CLI diagnostics and remedies
 */
export const ALERT_RUNBOOKS_CATALOG = Object.freeze({
  'runbook-5xx': {
    id: 'runbook-5xx',
    title: '5xx Ошибки & Всплеск Latency',
    code: '4.6',
    tier: 'L3',
    url: '/backoffice2?tab=wiki&article=runbook-5xx',
    diagnosticCommand: 'pm2 logs crm-backend --lines 100 --err',
    remedyAction: 'pm2_reload',
    remedyLabel: 'Мягкая ротация процесса (PM2 Reload)',
    supportScript: 'Инженеры SRE локализуют всплеск задержек API. Доступ стабилизируется в течение 1-2 минут.',
  },
  'runbook-sqlite-wal': {
    id: 'runbook-sqlite-wal',
    title: 'Блокировка SQLite (SQLITE_BUSY, WAL Bloat)',
    code: '4.7',
    tier: 'L3',
    url: '/backoffice2?tab=wiki&article=runbook-sqlite-wal',
    diagnosticCommand: 'sqlite3 database.sqlite "PRAGMA wal_checkpoint(TRUNCATE);"',
    remedyAction: 'wal_truncate',
    remedyLabel: 'Принудительный WAL Checkpoint (TRUNCATE)',
    supportScript: 'Выполняется плановая оптимизация дискового журнала БД. Доступ восстановится через 30 секунд.',
  },
  'runbook-integrations-dlq': {
    id: 'runbook-integrations-dlq',
    title: 'Зависание очередей вебхуков (Dead Letter Queue)',
    code: '4.8',
    tier: 'L2',
    url: '/backoffice2?tab=wiki&article=runbook-integrations-dlq',
    diagnosticCommand: 'node scripts/dlq-reclaim.mjs --status',
    remedyAction: 'dlq_retry',
    remedyLabel: 'Повторить доставку очереди DLQ',
    supportScript: 'Шлюз очередей восстанавливает доставку отложенных сообщений клиентам.',
  },
  'runbook-security-isolation': {
    id: 'runbook-security-isolation',
    title: 'Инциденты безопасности и изоляция тенантов',
    code: '4.9',
    tier: 'L3',
    url: '/backoffice2?tab=wiki&article=runbook-security-isolation',
    diagnosticCommand: 'node scripts/security-audit-scan.mjs --recent',
    remedyAction: 'security_lockdown',
    remedyLabel: 'Блокировка скомпрометированного токена/сессии',
    supportScript: 'Служба безопасности проверяет аномальную активность сессий.',
  },
  'runbook-ai-quotas': {
    id: 'runbook-ai-quotas',
    title: 'Превышение квот AI / Токены',
    code: '4.10',
    tier: 'L2',
    url: '/backoffice2?tab=wiki&article=runbook-ai-quotas',
    diagnosticCommand: 'node scripts/ai-quota-check.mjs --all-clinics',
    remedyAction: 'ai_quota_reset',
    remedyLabel: 'Пополнение баланса кредитов или переключение модели',
    supportScript: 'Лимит генераций AI временно исчерпан. Выполняется автоматическая корректировка лимитов.',
  },
  'runbook-nocode-killswitch': {
    id: 'runbook-nocode-killswitch',
    title: 'Сбои No-Code формул / AST компилятора',
    code: '4.11',
    tier: 'L2',
    url: '/backoffice2?tab=wiki&article=runbook-nocode-killswitch',
    diagnosticCommand: 'node scripts/verify-metadata-ast.mjs',
    remedyAction: 'kill_switch',
    remedyLabel: 'Включить No-Code Kill-Switch (Безопасный режим)',
    supportScript: 'Включен безопасный режим стандартных полей. Данные сохраняются штатно.',
  },
  'runbook-sre-lifecycle': {
    id: 'runbook-sre-lifecycle',
    title: 'Критический лаг Event Loop и утечка Heap',
    code: '4.12',
    tier: 'L3',
    url: '/backoffice2?tab=wiki&article=runbook-sre-lifecycle',
    diagnosticCommand: 'pm2 monit',
    remedyAction: 'pm2_reload',
    remedyLabel: 'Перезапуск инстанса бэкенда',
    supportScript: 'Выполняется балансировка серверных ресурсов.',
  },
  'runbook-billing-cash': {
    id: 'runbook-billing-cash',
    title: 'Кассовый Замок 54-ФЗ (Redis Mutex)',
    code: '2.4',
    tier: 'L1',
    url: '/backoffice2?tab=wiki&article=runbook-billing-cash',
    diagnosticCommand: 'node scripts/mutex-status.mjs',
    remedyAction: 'mutex_evict',
    remedyLabel: 'Снять зависшую блокировку документа (Mutex GC)',
    supportScript: 'Блокировка чека снята, вы можете повторить фискализацию.',
  },
  'runbook-disaster-recovery': {
    id: 'runbook-disaster-recovery',
    title: 'Аварийное восстановление БД (Disaster Recovery)',
    code: '4.15',
    tier: 'L3',
    url: '/backoffice2?tab=wiki&article=runbook-disaster-recovery',
    diagnosticCommand: 'node scripts/backup-restore-smoke.mjs --dry-run',
    remedyAction: 'disaster_recovery',
    remedyLabel: 'Запуск восстановительного плейбука DR',
    supportScript: 'Активирован регламент обеспечения отказоустойчивости.',
  },
});

/**
 * System alert rules with runbook bindings and evaluation logic
 */
export const ALERT_RULES = [
  {
    id: 'http_error_rate_spike',
    name: 'Всплеск HTTP-ошибок (Error Rate)',
    category: 'http',
    severity: 'critical',
    tier: 'L3',
    runbookId: 'runbook-5xx',
    evaluate: (metrics) => {
      const total = metrics?.http_requests_total || 0;
      const errors = metrics?.http_errors_total || 0;
      return total > 50 && (errors / total) > 0.05;
    },
    formatMessage: (metrics) => {
      const total = metrics?.http_requests_total || 1;
      const errors = metrics?.http_errors_total || 0;
      const pct = ((errors / total) * 100).toFixed(1);
      return `Доля 5xx ошибок API достигла ${pct}% (${errors} из ${total} запросов).`;
    },
  },
  {
    id: 'p95_latency_high',
    name: 'Высокая задержка API (P95 Latency)',
    category: 'http',
    severity: 'warning',
    tier: 'L2',
    runbookId: 'runbook-5xx',
    evaluate: (metrics) => (metrics?.http_latency_p95_ms || 0) > 1500,
    formatMessage: (metrics) => `P95 времени ответа API превысило норму: ${metrics?.http_latency_p95_ms} мс (порог: 1500 мс).`,
  },
  {
    id: 'slow_database_queries',
    name: 'Замедление базы данных (Slow SQL)',
    category: 'database',
    severity: 'warning',
    tier: 'L2',
    runbookId: 'runbook-sqlite-wal',
    evaluate: (metrics) => (metrics?.db_slow_queries_total || 0) > 10,
    formatMessage: (metrics) => `Зафиксировано ${metrics?.db_slow_queries_total} медленных SQL-запросов (>500 мс).`,
  },
  {
    id: 'event_loop_lag_critical',
    name: 'Критический лаг Event Loop (Node.js)',
    category: 'system',
    severity: 'critical',
    tier: 'L3',
    runbookId: 'runbook-sre-lifecycle',
    evaluate: (metrics) => (metrics?.event_loop_lag_ms || 0) > 200,
    formatMessage: (metrics) => `Event Loop заблокирован: задержка ${metrics?.event_loop_lag_ms} мс (порог: 200 мс).`,
  },
  {
    id: 'memory_heap_exhaustion',
    name: 'Утечка памяти Heap (Memory Pressure)',
    category: 'system',
    severity: 'critical',
    tier: 'L3',
    runbookId: 'runbook-sre-lifecycle',
    evaluate: (metrics) => (metrics?.process_heap_used_bytes || 0) > 512 * 1024 * 1024,
    formatMessage: (metrics) => {
      const mb = ((metrics?.process_heap_used_bytes || 0) / (1024 * 1024)).toFixed(1);
      return `Потребление памяти кучи Node.js превысило 512 МБ: ${mb} МБ.`;
    },
  },
  {
    id: 'queue_dlq_spike',
    name: 'Переполнение Dead Letter Queue (DLQ)',
    category: 'jobs',
    severity: 'critical',
    tier: 'L2',
    runbookId: 'runbook-integrations-dlq',
    evaluate: (metrics) => (metrics?.queue_dlq_total || 0) > 5,
    formatMessage: (metrics) => `В очереди ядовитых задач DLQ обнаружено ${metrics?.queue_dlq_total} сообщений.`,
  },
  {
    id: 'security_violation_spike',
    name: 'Всплеск нарушений безопасности (Security Events)',
    category: 'security',
    severity: 'critical',
    tier: 'L3',
    runbookId: 'runbook-security-isolation',
    evaluate: (metrics) => (metrics?.security_events_critical_total || 0) > 0,
    formatMessage: (metrics) => `Зафиксированы критические события безопасности: ${metrics?.security_events_critical_total}.`,
  },
];

// In-memory state tracking for deduplication and flapping detection
const alertStateCache = new Map();

/**
 * Creates a deterministic fingerprint for an alert
 */
export function createAlertFingerprint({ ruleId, subsystem = 'core', clinicId = null, resource = 'global' } = {}) {
  const norm = `${ruleId}::${subsystem}::${clinicId ?? 'null'}::${resource}`.toLowerCase();
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 16);
}

/**
 * Initializes the persistent alert routing and history schema
 */
export async function initializeAlertEngineSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required for alert engine');

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const idType = isPg ? 'BIGSERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

  await client.exec(`
    CREATE TABLE IF NOT EXISTS alert_routing_rules (
      id ${idType},
      rule_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      severity TEXT NOT NULL,
      category TEXT NOT NULL,
      clinic_id INTEGER DEFAULT NULL,
      tier TEXT NOT NULL DEFAULT 'L2',
      channels_json TEXT NOT NULL DEFAULT '["loop"]',
      is_active BOOLEAN NOT NULL DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS alert_history (
      id ${idType},
      fingerprint TEXT NOT NULL,
      rule_id TEXT NOT NULL,
      name TEXT NOT NULL,
      severity TEXT NOT NULL,
      category TEXT NOT NULL,
      clinic_id INTEGER DEFAULT NULL,
      status TEXT NOT NULL DEFAULT 'firing',
      message TEXT NOT NULL,
      occurrence_count INTEGER NOT NULL DEFAULT 1,
      first_fired_at TIMESTAMP NOT NULL,
      last_fired_at TIMESTAMP NOT NULL,
      acknowledged_at TIMESTAMP DEFAULT NULL,
      acknowledged_by TEXT DEFAULT NULL,
      resolved_at TIMESTAMP DEFAULT NULL,
      resolved_by TEXT DEFAULT NULL,
      runbook_id TEXT NOT NULL,
      runbook_url TEXT NOT NULL,
      remedy_action TEXT DEFAULT NULL,
      routing_tier TEXT NOT NULL DEFAULT 'L2',
      routed_channels_json TEXT NOT NULL DEFAULT '[]',
      details_json TEXT NOT NULL DEFAULT '{}'
    );

    CREATE TABLE IF NOT EXISTS alert_escalations (
      id ${idType},
      alert_id INTEGER NOT NULL,
      escalated_from_tier TEXT NOT NULL,
      escalated_to_tier TEXT NOT NULL,
      reason TEXT NOT NULL,
      escalated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_alert_history_fingerprint_status ON alert_history(fingerprint, status);
    CREATE INDEX IF NOT EXISTS idx_alert_history_clinic_severity ON alert_history(clinic_id, severity, last_fired_at DESC);
    CREATE INDEX IF NOT EXISTS idx_alert_routing_lookup ON alert_routing_rules(severity, category, is_active);
  `);

  // Populate default routing rules if empty
  const countRow = await client.get('SELECT COUNT(*) as total FROM alert_routing_rules');
  const count = Number(countRow?.total || countRow?.count || 0);
  if (count === 0) {
    const defaults = [
      {
        code: 'route_critical_sre',
        name: 'Критические инциденты базы данных и ядра (L3 SRE)',
        severity: 'critical',
        category: 'database,http,system,security',
        clinicId: null,
        tier: 'L3',
        channels: ['loop', 'ntfy', 'weeek'],
      },
      {
        code: 'route_warning_support',
        name: 'Предупреждения очередей и интеграций (L2 Support)',
        severity: 'warning',
        category: 'jobs,workflows,ai',
        clinicId: null,
        tier: 'L2',
        channels: ['loop', 'ntfy'],
      },
      {
        code: 'route_info_helpdesk',
        name: 'Информационные события и клиентский биллинг (L1 Helpdesk)',
        severity: 'info',
        category: 'billing,reports',
        clinicId: null,
        tier: 'L1',
        channels: ['loop'],
      },
    ];

    for (const r of defaults) {
      if (isPg) {
        await client.run(
          `INSERT INTO alert_routing_rules (rule_code, name, severity, category, clinic_id, tier, channels_json, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT(rule_code) DO NOTHING`,
          [r.code, r.name, r.severity, r.category, r.clinicId, r.tier, JSON.stringify(r.channels), true]
        );
      } else {
        await client.run(
          `INSERT OR IGNORE INTO alert_routing_rules (rule_code, name, severity, category, clinic_id, tier, channels_json, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
          [r.code, r.name, r.severity, r.category, r.clinicId, r.tier, JSON.stringify(r.channels)]
        );
      }
    }
  }
}

/**
 * Evaluates alert destination channels and escalation tier based on routing rules
 */
export async function matchAlertRoute(client, { severity = 'warning', category = 'core', clinicId = null } = {}) {
  let allRows = [];
  try {
    allRows = await client.all(`SELECT * FROM alert_routing_rules ORDER BY id ASC`);
  } catch {
    allRows = [];
  }

  const rows = (allRows || []).filter((r) => {
    const isActive = r.is_active === undefined || r.is_active === true || r.is_active === 1 || String(r.is_active) === 'true';
    const tenantMatches = r.clinic_id === null || r.clinic_id === undefined || r.clinic_id === clinicId || clinicId === null;
    return isActive && tenantMatches;
  });

  // Find best matching rule
  let matchedChannels = ['loop'];
  let matchedTier = severity === 'critical' ? 'L3' : severity === 'warning' ? 'L2' : 'L1';

  for (const rule of rows) {
    const severities = (rule.severity || '').split(',').map((s) => s.trim().toLowerCase());
    const categories = (rule.category || '').split(',').map((c) => c.trim().toLowerCase());

    const severityMatches = severities.includes('*') || severities.includes(severity.toLowerCase());
    const categoryMatches = categories.includes('*') || categories.includes(category.toLowerCase());

    if (severityMatches && categoryMatches) {
      matchedTier = rule.tier || matchedTier;
      try {
        matchedChannels = JSON.parse(rule.channels_json);
      } catch {
        matchedChannels = ['loop'];
      }
      break;
    }
  }

  return { tier: matchedTier, channels: matchedChannels };
}

/**
 * Processes an alert through the complete pipeline:
 * 1. Fingerprint generation
 * 2. Deduplication check within cooldown window (5 min)
 * 3. Anti-flapping detection (sliding window state-flip throttle)
 * 4. Multi-tier routing & runbook resolution
 * 5. Persistent recording in alert_history
 * 6. Multi-channel dispatch (Loop, Ntfy, WEEEK, Webhook)
 */
export async function processAlert(client, {
  ruleId = 'generic_alert',
  name = 'Системное предупреждение',
  severity = 'warning',
  category = 'system',
  clinicId = null,
  resource = 'global',
  message = '',
  details = {},
  cooldownSeconds = 300, // 5 minutes deduplication window
} = {}) {
  const now = new Date();
  const nowIso = now.toISOString();
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);

  const fingerprint = createAlertFingerprint({ ruleId, subsystem: category, clinicId, resource });
  const runbook = ALERT_RUNBOOKS_CATALOG[details.runbookId || ''] || ALERT_RUNBOOKS_CATALOG['runbook-5xx'];

  // Check state cache for anti-flapping
  let state = alertStateCache.get(fingerprint);
  if (!state) {
    state = {
      transitions: [],
      isFlapping: false,
      flappingDetectedAt: null,
      lastStatus: null,
      lastDispatchedAt: 0,
      suppressedCount: 0,
    };
    alertStateCache.set(fingerprint, state);
  }

  // 1. Anti-Flapping Detection
  const recentWindow = now.getTime() - 5 * 60 * 1000;
  state.transitions = state.transitions.filter((t) => t.time > recentWindow);
  if (state.lastStatus !== 'firing') {
    state.transitions.push({ status: 'firing', time: now.getTime() });
    state.lastStatus = 'firing';
  }

  const isFlapping = state.transitions.length >= 3;
  if (isFlapping && !state.isFlapping) {
    state.isFlapping = true;
    state.flappingDetectedAt = now.getTime();
    recordAlertFlappingMetric({ ruleId });
    logger.warn(`[WARNING] Alert [${ruleId}] is FLAPPING: state changes suppressed until stabilized`);
  } else if (!isFlapping && state.isFlapping) {
    // Reset flapping if calm
    state.isFlapping = false;
  }

  // 2. Check for active alert in DB (Deduplication Window)
  const lookupSql = isPg
    ? `SELECT * FROM alert_history WHERE fingerprint = $1 AND status IN ('firing', 'flapping') ORDER BY id DESC LIMIT 1`
    : `SELECT * FROM alert_history WHERE fingerprint = ? AND status IN ('firing', 'flapping') ORDER BY id DESC LIMIT 1`;

  const existing = await client.get(lookupSql, [fingerprint]);

  // If active and within cooldown window: DEDUPLICATE!
  if (existing) {
    const elapsedSinceLastFired = (now.getTime() - new Date(existing.last_fired_at).getTime()) / 1000;
    const shouldSuppressNotification = elapsedSinceLastFired < cooldownSeconds || state.isFlapping;

    const newCount = (existing.occurrence_count || 1) + 1;
    const newStatus = state.isFlapping ? 'flapping' : existing.status;

    const updateSql = isPg
      ? `UPDATE alert_history SET occurrence_count = $1, last_fired_at = $2, status = $3, message = $4 WHERE id = $5`
      : `UPDATE alert_history SET occurrence_count = ?, last_fired_at = ?, status = ?, message = ? WHERE id = ?`;

    await client.run(updateSql, [newCount, nowIso, newStatus, message, existing.id]);

    recordAlertDeduplicatedMetric({ ruleId });

    if (shouldSuppressNotification) {
      state.suppressedCount++;
      return {
        id: existing.id,
        deduplicated: true,
        suppressed: true,
        isFlapping: state.isFlapping,
        occurrenceCount: newCount,
        status: newStatus,
        fingerprint,
        runbook,
      };
    }
  }

  // 3. Match Routing Rules
  const route = await matchAlertRoute(client, { severity, category, clinicId });
  for (const ch of route.channels) {
    recordAlertRoutedMetric({ channel: ch, tier: route.tier });
  }

  // 4. Record new alert in alert_history
  let alertId;
  const initialStatus = state.isFlapping ? 'flapping' : 'firing';

  if (isPg) {
    const insertSql = `
      INSERT INTO alert_history (
        fingerprint, rule_id, name, severity, category, clinic_id, status, message,
        occurrence_count, first_fired_at, last_fired_at, runbook_id, runbook_url,
        remedy_action, routing_tier, routed_channels_json, details_json
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, 1, $9, $9, $10, $11, $12, $13, $14, $15
      ) RETURNING id;
    `;
    const res = await client.run(insertSql, [
      fingerprint,
      ruleId,
      name,
      severity,
      category,
      clinicId,
      initialStatus,
      message,
      nowIso,
      runbook.id,
      runbook.url,
      runbook.remedyAction,
      route.tier,
      JSON.stringify(route.channels),
      JSON.stringify(details),
    ]);
    alertId = res?.id || res?.lastID;
  } else {
    const insertSql = `
      INSERT INTO alert_history (
        fingerprint, rule_id, name, severity, category, clinic_id, status, message,
        occurrence_count, first_fired_at, last_fired_at, runbook_id, runbook_url,
        remedy_action, routing_tier, routed_channels_json, details_json
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?
      );
    `;
    const res = await client.run(insertSql, [
      fingerprint,
      ruleId,
      name,
      severity,
      category,
      clinicId,
      initialStatus,
      message,
      nowIso,
      nowIso,
      runbook.id,
      runbook.url,
      runbook.remedyAction,
      route.tier,
      JSON.stringify(route.channels),
      JSON.stringify(details),
    ]);
    alertId = res?.lastID;
  }

  recordAlertFiredMetric({ severity, status: initialStatus });
  state.lastDispatchedAt = now.getTime();

  // 5. Dispatch Notifications
  const severityBadge = severity === 'critical' ? '[CRITICAL]' : severity === 'warning' ? '[WARNING]' : '[INFO]';
  const incidentPayload = {
    ruleId,
    name: `${severityBadge} [${route.tier}] ${name}`,
    severity,
    message: `${message}\n\nРанбук: ${runbook.title} (${runbook.url})\nДиагностика: \`${runbook.diagnosticCommand}\`\nДействие: ${runbook.remedyLabel}`,
    localization: `subsystem: ${category} (clinicId: ${clinicId ?? 'all'})`,
    rootCause: details.rootCause || message,
    actionRequired: runbook.remedyLabel,
    deepLink: `http://crm.localhost${runbook.url}`,
    startedAt: nowIso,
  };

  if (route.channels.includes('loop') || route.channels.includes('ntfy') || route.channels.includes('custom_webhook')) {
    dispatchAlertMultiChannel(incidentPayload).catch((err) => {
      logger.error(`[Alert Dispatch MultiChannel Error]: ${err.message}`);
    });
  }

  // If routed to WEEEK and critical: create emergency task automatically
  if (route.channels.includes('weeek') && severity === 'critical') {
    createEmergencyIncidentTask({
      id: `ALT-${alertId}`,
      title: `${severityBadge} [${route.tier}] ${name}`,
      severity,
      startedAt: nowIso,
      rootCause: details.rootCause || message,
      route: category,
      fileLocation: runbook.url,
      matchedRemedy: {
        label: runbook.remedyLabel,
        supportScript: runbook.supportScript,
      },
    }).catch((err) => {
      logger.warn(`[WEEEK Task Create Skipped/Error]: ${err.message}`);
    });
  }

  return {
    id: alertId,
    deduplicated: false,
    suppressed: false,
    isFlapping: state.isFlapping,
    occurrenceCount: 1,
    status: initialStatus,
    fingerprint,
    route,
    runbook,
  };
}

/**
 * Acknowledges an active alert
 */
export async function acknowledgeAlert(client, alertId, { user = 'OPERATOR' } = {}) {
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const nowIso = new Date().toISOString();

  const sql = isPg
    ? `UPDATE alert_history SET status = 'acknowledged', acknowledged_at = $1, acknowledged_by = $2 WHERE id = $3 AND status IN ('firing', 'flapping')`
    : `UPDATE alert_history SET status = 'acknowledged', acknowledged_at = ?, acknowledged_by = ? WHERE id = ? AND status IN ('firing', 'flapping')`;

  const res = await client.run(sql, [nowIso, user, alertId]);
  return { success: (res?.changes || 0) > 0, alertId, acknowledgedAt: nowIso, acknowledgedBy: user };
}

/**
 * Resolves an active or acknowledged alert with closure metrics
 */
export async function resolveAlert(client, alertId, { user = 'OPERATOR' } = {}) {
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const nowIso = new Date().toISOString();

  const getSql = isPg
    ? `SELECT * FROM alert_history WHERE id = $1`
    : `SELECT * FROM alert_history WHERE id = ?`;
  const alert = await client.get(getSql, [alertId]);
  if (!alert) return { success: false, error: 'Alert not found' };

  const updateSql = isPg
    ? `UPDATE alert_history SET status = 'resolved', resolved_at = $1, resolved_by = $2 WHERE id = $3 AND status != 'resolved'`
    : `UPDATE alert_history SET status = 'resolved', resolved_at = ?, resolved_by = ? WHERE id = ? AND status != 'resolved'`;

  const res = await client.run(updateSql, [nowIso, user, alertId]);

  // Clean state cache
  if (alert.fingerprint) {
    const cached = alertStateCache.get(alert.fingerprint);
    if (cached) {
      cached.lastStatus = 'resolved';
      cached.isFlapping = false;
    }
  }

  // Send resolution notification
  const durationMinutes = Math.max(1, Math.round((new Date(nowIso) - new Date(alert.first_fired_at)) / 60000));
  const resolveMessage = `[RESOLVED] ${alert.name}\nАлерт был активен ${durationMinutes} мин (повторений: ${alert.occurrence_count}). Закрыт: ${user}`;
  dispatchAlertMultiChannel({
    ruleId: alert.rule_id,
    name: `[RESOLVED] ${alert.name}`,
    severity: 'info',
    message: resolveMessage,
    startedAt: nowIso,
  }).catch(() => {});

  return {
    success: (res?.changes || 0) > 0,
    alertId,
    resolvedAt: nowIso,
    resolvedBy: user,
    durationMinutes,
    totalOccurrences: alert.occurrence_count,
  };
}

/**
 * Checks unacknowledged critical alerts and escalates to L3
 */
export async function checkAlertEscalations(client, { timeoutMinutes = 15 } = {}) {
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const cutoffTime = new Date(Date.now() - timeoutMinutes * 60 * 1000).toISOString();

  const sql = isPg
    ? `SELECT * FROM alert_history WHERE status = 'firing' AND routing_tier != 'L3' AND first_fired_at <= $1`
    : `SELECT * FROM alert_history WHERE status = 'firing' AND routing_tier != 'L3' AND first_fired_at <= ?`;

  const overdueAlerts = await client.all(sql, [cutoffTime]);
  const escalated = [];

  for (const alert of overdueAlerts || []) {
    const prevTier = alert.routing_tier;
    const updateSql = isPg
      ? `UPDATE alert_history SET routing_tier = 'L3' WHERE id = $1`
      : `UPDATE alert_history SET routing_tier = 'L3' WHERE id = ?`;
    await client.run(updateSql, [alert.id]);

    const escSql = isPg
      ? `INSERT INTO alert_escalations (alert_id, escalated_from_tier, escalated_to_tier, reason) VALUES ($1, $2, 'L3', $3)`
      : `INSERT INTO alert_escalations (alert_id, escalated_from_tier, escalated_to_tier, reason) VALUES (?, ?, 'L3', ?)`;
    await client.run(escSql, [alert.id, prevTier, `Unacknowledged after ${timeoutMinutes} minutes`]);

    logger.warn(`[ESCALATED] Alert #${alert.id} (${alert.name}) escalated ${prevTier} -> L3 SRE due to timeout`);
    escalated.push({ id: alert.id, prevTier, newTier: 'L3' });
  }

  return escalated;
}

/**
 * Queries alert history with pagination, tenant isolation, and filtering
 */
export async function getAlertHistory(client, {
  clinicId = null,
  status = null,
  severity = null,
  limit = 50,
  offset = 0,
} = {}) {
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const conditions = [];
  const params = [];

  if (clinicId !== null) {
    params.push(clinicId);
    conditions.push(isPg ? `clinic_id = $${params.length}` : `clinic_id = ?`);
  }

  if (status) {
    params.push(status);
    conditions.push(isPg ? `status = $${params.length}` : `status = ?`);
  }

  if (severity) {
    params.push(severity);
    conditions.push(isPg ? `severity = $${params.length}` : `severity = ?`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const countSql = `SELECT COUNT(*) as total FROM alert_history ${whereClause}`;
  const countRow = await client.get(countSql, params);
  const total = Number(countRow?.total || countRow?.count || 0);

  const safeLimit = Math.max(1, Math.min(Number(limit) || 50, 200));
  const safeOffset = Math.max(0, Number(offset) || 0);

  const itemsSql = `
    SELECT * FROM alert_history
    ${whereClause}
    ORDER BY id DESC
    LIMIT ${safeLimit} OFFSET ${safeOffset}
  `;

  const rows = await client.all(itemsSql, params);
  const items = (rows || []).map((row) => ({
    id: row.id,
    fingerprint: row.fingerprint,
    ruleId: row.rule_id,
    name: row.name,
    severity: row.severity,
    category: row.category,
    clinicId: row.clinic_id,
    status: row.status,
    message: row.message,
    occurrenceCount: row.occurrence_count,
    firstFiredAt: row.first_fired_at,
    lastFiredAt: row.last_fired_at,
    acknowledgedAt: row.acknowledged_at,
    acknowledgedBy: row.acknowledged_by,
    resolvedAt: row.resolved_at,
    resolvedBy: row.resolved_by,
    runbookId: row.runbook_id,
    runbookUrl: row.runbook_url,
    remedyAction: row.remedy_action,
    routingTier: row.routing_tier,
    channels: JSON.parse(row.routed_channels_json || '[]'),
    details: JSON.parse(row.details_json || '{}'),
  }));

  return {
    items,
    total,
    limit: safeLimit,
    offset: safeOffset,
  };
}

/**
 * Returns available alert rules and bindings
 */
export async function getAlertRulesList(client) {
  let routingRules = [];
  try {
    routingRules = await client.all(`SELECT * FROM alert_routing_rules ORDER BY id ASC`);
  } catch {
    routingRules = [];
  }

  const rulesWithRunbooks = ALERT_RULES.map((r) => {
    const runbook = ALERT_RUNBOOKS_CATALOG[r.runbookId] || null;
    return {
      id: r.id,
      name: r.name,
      category: r.category,
      severity: r.severity,
      tier: r.tier,
      runbook,
    };
  });

  return {
    rules: rulesWithRunbooks,
    routingRules: (routingRules || []).map((rr) => ({
      id: rr.id,
      ruleCode: rr.rule_code,
      name: rr.name,
      severity: rr.severity,
      category: rr.category,
      clinicId: rr.clinic_id,
      tier: rr.tier,
      channels: JSON.parse(rr.channels_json || '[]'),
      isActive: Boolean(rr.is_active),
    })),
    runbooks: Object.values(ALERT_RUNBOOKS_CATALOG),
  };
}
