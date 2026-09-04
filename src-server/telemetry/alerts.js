import { getMetricsSummary } from './metrics.js';
import { logger } from './logger.js';

// Правила системных алертов
export const ALERT_DEFINITIONS = [
  {
    id: 'http_error_rate_spike',
    name: 'Всплеск HTTP-ошибок (Error Rate)',
    severity: 'critical',
    evaluate: (metrics) => {
      const errorRate = metrics.http_errors_total / Math.max(metrics.http_requests_total, 1);
      return errorRate > 0.05 && metrics.http_requests_total > 50;
    },
    formatMessage: (metrics) => {
      const errorRate = ((metrics.http_errors_total / Math.max(metrics.http_requests_total, 1)) * 100).toFixed(1);
      return `Доля 5xx ошибок API достигла ${errorRate}% (${metrics.http_errors_total} из ${metrics.http_requests_total} запросов).`;
    },
  },
  {
    id: 'p95_latency_high',
    name: 'Высокая задержка API (P95 Latency)',
    severity: 'warning',
    evaluate: (metrics) => metrics.http_latency_p95_ms > 1500,
    formatMessage: (metrics) => `P95 времени ответа бэкенда превысило норму: ${metrics.http_latency_p95_ms} мс (порог: 1500 мс).`,
  },
  {
    id: 'slow_database_queries',
    name: 'Замедление базы данных (Slow SQL)',
    severity: 'warning',
    evaluate: (metrics) => metrics.db_slow_queries_total > 10,
    formatMessage: (metrics) => `Зафиксировано ${metrics.db_slow_queries_total} медленных SQL-запросов (>500 мс).`,
  },
  {
    id: 'event_loop_lag_critical',
    name: 'Критический лаг Event Loop (Node.js)',
    severity: 'critical',
    evaluate: (metrics) => metrics.event_loop_lag_ms > 200,
    formatMessage: (metrics) => `Event Loop заблокирован: задержка ${metrics.event_loop_lag_ms} мс (порог: 200 мс). Возможна блокировка CPU.`,
  },
  {
    id: 'memory_heap_exhaustion',
    name: 'Утечка памяти Heap (Memory Pressure)',
    severity: 'critical',
    evaluate: (metrics) => metrics.process_heap_used_bytes > 512 * 1024 * 1024,
    formatMessage: (metrics) => {
      const heapMb = (metrics.process_heap_used_bytes / (1024 * 1024)).toFixed(1);
      return `Потребление памяти кучи Node.js превысило 512 МБ: ${heapMb} МБ.`;
    },
  },
];

// In-memory alert configuration cache
let alertConfig = {
  loopWebhookUrl: process.env.HEEW_ALERT_LOOP_WEBHOOK || '',
  loopChannel: process.env.HEEW_ALERT_LOOP_CHANNEL || '#sre-alerts',
  loopUsername: process.env.HEEW_ALERT_LOOP_USERNAME || 'Heew SRE Alert Bot',
  ntfyTopic: process.env.HEEW_ALERT_NTFY_TOPIC || '',
  customWebhookUrl: process.env.HEEW_ALERT_WEBHOOK_URL || '',
};

export function getAlertConfig() {
  return { ...alertConfig };
}

const activeIncidents = new Map();

/**
 * Инициализация конфигурации алертов из БД
 */
export async function initializeAlertConfig(db) {
  try {
    await db.run(`
      CREATE TABLE IF NOT EXISTS platform_settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const rows = await db.all(
      `SELECT key, value FROM platform_settings WHERE key IN (
        'alert_loop_webhook_url', 'alert_loop_channel', 'alert_loop_username',
        'alert_ntfy_topic', 'alert_custom_webhook_url'
      )`
    );
    for (const r of rows) {
      if (r.key === 'alert_loop_webhook_url') alertConfig.loopWebhookUrl = r.value || '';
      if (r.key === 'alert_loop_channel') alertConfig.loopChannel = r.value || '#sre-alerts';
      if (r.key === 'alert_loop_username') alertConfig.loopUsername = r.value || 'Heew SRE Alert Bot';
      if (r.key === 'alert_ntfy_topic') alertConfig.ntfyTopic = r.value || '';
      if (r.key === 'alert_custom_webhook_url') alertConfig.customWebhookUrl = r.value || '';
    }
  } catch {
    // ignore
  }
}

/**
 * Оценка текущего состояния всех правил алертов
 */
export async function evaluateSystemAlerts() {
  const metrics = await getMetricsSummary();
  const results = [];

  for (const rule of ALERT_DEFINITIONS) {
    const isFired = rule.evaluate(metrics);
    const existing = activeIncidents.get(rule.id);

    if (isFired && !existing) {
      const message = rule.formatMessage(metrics);
      const incident = {
        ruleId: rule.id,
        name: rule.name,
        severity: rule.severity,
        message,
        startedAt: new Date().toISOString(),
      };
      activeIncidents.set(rule.id, incident);
      logger.warn(`[ALERT FIRED] ${rule.name}: ${message}`);
      dispatchAlertMultiChannel(incident).catch(() => {});
    } else if (!isFired && existing) {
      activeIncidents.delete(rule.id);
      logger.info(`[ALERT RESOLVED] ${rule.name}`);
    }

    results.push({
      ...rule,
      isFired,
      currentIncident: activeIncidents.get(rule.id) || null,
    });
  }

  return {
    timestamp: new Date().toISOString(),
    channels: {
      loopConfigured: Boolean(alertConfig.loopWebhookUrl),
      loopWebhookUrl: alertConfig.loopWebhookUrl ? alertConfig.loopWebhookUrl.slice(0, 18) + '***' : '',
      loopChannel: alertConfig.loopChannel || '#sre-alerts',
      ntfyConfigured: Boolean(alertConfig.ntfyTopic),
      ntfyTopic: alertConfig.ntfyTopic ? alertConfig.ntfyTopic.slice(0, 4) + '***' : '',
      customWebhookConfigured: Boolean(alertConfig.customWebhookUrl),
    },
    alerts: results,
  };
}

/**
 * Отправка сообщения в корпоративный мессенджер Loop (https://loop.ru)
 */
async function dispatchLoopMessage(incident) {
  if (!alertConfig.loopWebhookUrl) return null;

  const severityBadge = incident.severity === 'critical'
    ? '[CRITICAL]'
    : incident.severity === 'warning'
    ? '[WARNING]'
    : incident.severity === 'auto_healed'
    ? '[AUTO_HEALED]'
    : '[INFO]';

  const color = incident.severity === 'critical'
    ? '#dc2626'
    : incident.severity === 'warning'
    ? '#f59e0b'
    : '#10b981';

  const fields = [];
  if (incident.localization) {
    fields.push({
      title: 'Локализация сбоя',
      value: `\`${incident.localization}\``,
      short: false,
    });
  }
  if (incident.rootCause) {
    fields.push({
      title: 'Первопричина',
      value: incident.rootCause,
      short: true,
    });
  }
  if (incident.actionRequired) {
    fields.push({
      title: 'Действие SRE',
      value: incident.actionRequired,
      short: true,
    });
  }

  const actions = [];
  if (incident.deepLink) {
    actions.push({
      type: 'button',
      text: '[Открыть инцидент в Backoffice]',
      url: incident.deepLink,
      style: incident.severity === 'critical' ? 'danger' : 'primary',
    });
  }

  const payload = {
    username: alertConfig.loopUsername || 'Heew SRE Alert Bot',
    icon_url: 'https://raw.githubusercontent.com/heew/assets/main/bot.png',
    channel: alertConfig.loopChannel || undefined,
    text: `${severityBadge} ${incident.name}: ${incident.message}`,
    attachments: [
      {
        color,
        title: `${severityBadge} ${incident.name}`,
        text: incident.message,
        fields,
        actions,
        footer: `Heew CRM Control Plane · ${new Date(incident.startedAt || Date.now()).toLocaleTimeString('ru-RU')} МСК`,
        ts: Math.floor(new Date(incident.startedAt || Date.now()).getTime() / 1000),
      },
    ],
  };

  const response = await fetch(alertConfig.loopWebhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    logger.error(`[Loop Dispatch Error]: HTTP ${response.status}: ${errText}`);
    return { channel: 'loop', success: false, error: `HTTP ${response.status}: ${errText}` };
  }

  return { channel: 'loop', success: true };
}

/**
 * Отправка алерта во все настроенные каналы
 */
export async function dispatchAlertMultiChannel(incident) {
  const severityBadge = incident.severity === 'critical' ? '[CRITICAL]' : '[WARNING]';
  const title = `${severityBadge} ${incident.name}`;
  const text = `${incident.message}\n` +
    (incident.localization ? `Локализация: ${incident.localization}\n` : '') +
    (incident.rootCause ? `Первопричина: ${incident.rootCause}\n` : '') +
    (incident.actionRequired ? `Действие: ${incident.actionRequired}\n` : '') +
    (incident.deepLink ? `Ссылка: ${incident.deepLink}\n` : '') +
    `Время: ${new Date(incident.startedAt || Date.now()).toLocaleTimeString('ru-RU')} МСК\nСервер: Heew CRM Control Plane`;

  const results = [];

  // 1. Корпоративный мессенджер Loop (https://loop.ru)
  if (alertConfig.loopWebhookUrl) {
    try {
      const loopResult = await dispatchLoopMessage(incident);
      if (loopResult) results.push(loopResult);
    } catch (err) {
      results.push({ channel: 'loop', success: false, error: err.message });
    }
  }

  // 2. Ntfy.sh
  if (alertConfig.ntfyTopic) {
    try {
      await fetch(`https://ntfy.sh/${encodeURIComponent(alertConfig.ntfyTopic)}`, {
        method: 'POST',
        headers: {
          Title: title,
          Priority: incident.severity === 'critical' ? 'urgent' : 'high',
          Tags: incident.severity === 'critical' ? 'rotating_light,warning' : 'warning',
        },
        body: text,
      });
      results.push({ channel: 'ntfy', success: true });
    } catch (err) {
      results.push({ channel: 'ntfy', success: false, error: err.message });
    }
  }

  // 3. Custom Webhook
  if (alertConfig.customWebhookUrl) {
    try {
      await fetch(alertConfig.customWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          incident,
          timestamp: new Date().toISOString(),
        }),
      });
      results.push({ channel: 'custom_webhook', success: true });
    } catch (err) {
      results.push({ channel: 'custom_webhook', success: false, error: err.message });
    }
  }

  return results;
}

/**
 * Сохранение настроек каналов алертов в БД
 */
export async function saveAlertChannelsConfig(db, config) {
  try {
    await db.run(`
      CREATE TABLE IF NOT EXISTS platform_settings (
        key TEXT PRIMARY KEY,
        value TEXT,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
  } catch {}

  const updates = [
    { key: 'alert_loop_webhook_url', value: (config.loopWebhookUrl || '').trim() },
    { key: 'alert_loop_channel', value: (config.loopChannel || '#sre-alerts').trim() },
    { key: 'alert_loop_username', value: (config.loopUsername || 'Heew SRE Alert Bot').trim() },
    { key: 'alert_ntfy_topic', value: (config.ntfyTopic || '').trim() },
    { key: 'alert_custom_webhook_url', value: (config.customWebhookUrl || '').trim() },
  ];

  for (const u of updates) {
    await db.run(
      `INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
      [u.key, u.value]
    );
  }

  // Обновляем кэш
  alertConfig.loopWebhookUrl = (config.loopWebhookUrl || '').trim();
  alertConfig.loopChannel = (config.loopChannel || '#sre-alerts').trim();
  alertConfig.loopUsername = (config.loopUsername || 'Heew SRE Alert Bot').trim();
  alertConfig.ntfyTopic = (config.ntfyTopic || '').trim();
  alertConfig.customWebhookUrl = (config.customWebhookUrl || '').trim();

  logger.info('[ALERT CONFIG] Настройки каналов оповещений Loop.ru обновлены');
}

/**
 * Отправка тестового алерта
 */
export async function sendTestAlert() {
  const testIncident = {
    ruleId: 'test_ping',
    name: 'Тестовый алерт системы мониторинга (Test Ping)',
    severity: 'warning',
    message: 'Это проверочное оповещение для валидации интеграции с корпоративным мессенджером Loop (Loop.ru) и телеметрии Heew CRM.',
    localization: 'GET /api/admin/telemetry/alerts/test (src-server/telemetry/alerts.js:250)',
    rootCause: 'Manual diagnostics test execution by Platform Administrator',
    actionRequired: 'Подтвердить получение в канале команды',
    deepLink: 'http://crm.localhost/backoffice2?tab=telemetry',
    startedAt: new Date().toISOString(),
  };

  return await dispatchAlertMultiChannel(testIncident);
}
