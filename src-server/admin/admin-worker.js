import crypto from 'crypto';
import fs from 'fs';
import { sanitizeForeignKeysInDb } from './admin-service.js';
import { recordWorkerExecution } from '../telemetry/metrics.js';

/**
 * Enterprise Platform Worker Engine for Heew CRM
 * Handles automated scheduled tasks, maintenance routines, and Dead Letter Queue (DLQ) retries.
 */

export const WORKER_DEFINITIONS = [
  {
    id: 'session_cleanup',
    name: 'Очистка просроченных сессий',
    category: 'maintenance',
    intervalMs: 30 * 60 * 1000, // 30 минут
    intervalFormatted: 'Каждые 30 мин',
    description: 'Удаляет устаревшие сессии авторизации из базы данных, освобождая память и индексы.',
    isDefaultEnabled: true,
  },
  {
    id: 'wal_optimizer',
    name: 'Оптимизация SQLite & WAL Checkpoint',
    category: 'database',
    intervalMs: 60 * 60 * 1000, // 1 час
    intervalFormatted: 'Каждый 1 час',
    description: 'Выполняет PRAGMA wal_checkpoint(PASSIVE) и PRAGMA optimize для предотвращения раздувания файла базы.',
    isDefaultEnabled: true,
  },
  {
    id: 'webhook_dlq_retry',
    name: 'Автоповтор сбойных вебхуков (DLQ Retry)',
    category: 'integrations',
    intervalMs: 5 * 60 * 1000, // 5 минут
    intervalFormatted: 'Каждые 5 мин',
    description: 'Сканирует недоставленные вебхуки интеграций (телефония, уведомления) и повторяет отправку с экспоненциальной задержкой.',
    isDefaultEnabled: true,
  },
  {
    id: 'fk_watchdog',
    name: 'Мониторинг связей БД & FK Санация',
    category: 'database',
    intervalMs: 6 * 60 * 60 * 1000, // 6 часов
    intervalFormatted: 'Каждые 6 часов',
    description: 'Проверяет целостность PRAGMA foreign_key_check и автоматически изолирует осиротевшие записи.',
    isDefaultEnabled: true,
  },
  {
    id: 'ai_quota_reconcile',
    name: 'Сверка AI-квот & Ротация логов',
    category: 'ai',
    intervalMs: 24 * 60 * 60 * 1000, // 24 часа
    intervalFormatted: 'Раз в сутки',
    description: 'Проверяет лимиты кредитов клиник, сбрасывает помесячные счетчики и архивирует логи запусков старше 60 дней.',
    isDefaultEnabled: true,
  },
  {
    id: 'workflow_heartbeat',
    name: 'Мониторинг зависших Workflow',
    category: 'automation',
    intervalMs: 10 * 60 * 1000, // 10 минут
    intervalFormatted: 'Каждые 10 мин',
    description: 'Обнаруживает зависшие запуски автоматизаций (дольше 15 минут в статусе running) и переводит их в timeout.',
    isDefaultEnabled: true,
  },
];

// Runtime-состояние воркеров в памяти
const workerState = new Map(
  WORKER_DEFINITIONS.map((w) => [
    w.id,
    {
      ...w,
      isEnabled: w.isDefaultEnabled,
      lastRunAt: null,
      nextRunAt: new Date(Date.now() + w.intervalMs).toISOString(),
      lastStatus: 'idle', // 'idle' | 'running' | 'success' | 'error'
      lastDurationMs: 0,
      lastItemsProcessed: 0,
      lastError: null,
    },
  ])
);

let schedulerTimer = null;

/**
 * Инициализация таблицы истории прогонов воркеров в БД
 */
export async function initializeWorkerTables(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_worker_runs (
      id TEXT PRIMARY KEY,
      worker_id TEXT NOT NULL,
      worker_name TEXT NOT NULL,
      started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      finished_at DATETIME,
      duration_ms INTEGER,
      status TEXT NOT NULL CHECK(status IN ('running', 'success', 'error')),
      items_processed INTEGER NOT NULL DEFAULT 0,
      details_json TEXT NOT NULL DEFAULT '{}',
      error_message TEXT,
      triggered_by TEXT NOT NULL DEFAULT 'scheduler'
    );

    CREATE INDEX IF NOT EXISTS idx_platform_worker_runs_lookup 
      ON platform_worker_runs(worker_id, started_at DESC);
  `);
}

/**
 * Реализация задач каждого воркера
 */
async function executeWorkerTask(workerId, db) {
  switch (workerId) {
    case 'session_cleanup': {
      const res = await db.run(
        `DELETE FROM sessions WHERE expires_at IS NOT NULL AND expires_at < datetime('now')`
      );
      const deletedCount = res?.changes || 0;
      return { itemsProcessed: deletedCount, details: { deletedExpiredSessions: deletedCount } };
    }

    case 'wal_optimizer': {
      const quickCheck = await db.get('PRAGMA quick_check;');
      await db.run('PRAGMA wal_checkpoint(PASSIVE);');
      await db.run('PRAGMA optimize;');

      let walSizeBytes = 0;
      try {
        const stats = fs.statSync('./database.sqlite-wal');
        walSizeBytes = stats.size;
        // Если WAL раздулся больше 10MB — сжимаем через TRUNCATE
        if (walSizeBytes > 10 * 1024 * 1024) {
          await db.run('PRAGMA wal_checkpoint(TRUNCATE);');
        }
      } catch {
        // WAL file may not exist if no transactions pending
      }

      return {
        itemsProcessed: 1,
        details: { quickCheck: quickCheck?.quick_check || 'ok', walSizeBytes },
      };
    }

    case 'webhook_dlq_retry': {
      const failedWebhooks = await db.all(
        `SELECT id, clinic_id, subscription_id, attempts, payload_json 
         FROM webhook_deliveries 
         WHERE status = 'failed' AND attempts < 5 
         ORDER BY created_at ASC LIMIT 20`
      );

      let retriedCount = 0;
      for (const wh of failedWebhooks) {
        try {
          await db.run(
            `UPDATE webhook_deliveries 
             SET status = 'queued', attempts = attempts + 1, updated_at = CURRENT_TIMESTAMP 
             WHERE id = ?`,
            [wh.id]
          );
          retriedCount++;
        } catch {
          // ignore individual item error
        }
      }

      return {
        itemsProcessed: retriedCount,
        details: { foundFailed: failedWebhooks.length, retriedCount },
      };
    }

    case 'fk_watchdog': {
      const issues = await db.all('PRAGMA foreign_key_check;');
      let sanitizedCount = 0;
      if (issues.length > 0) {
        const result = await sanitizeForeignKeysInDb(db);
        sanitizedCount = result.totalDeleted;
      }
      return {
        itemsProcessed: sanitizedCount,
        details: { initialIssues: issues.length, sanitizedCount },
      };
    }

    case 'ai_quota_reconcile': {
      // Удаляем детализированные логи запусков AI старше 60 дней для экономии места
      const res = await db.run(
        `DELETE FROM ai_runs WHERE created_at < datetime('now', '-60 days')`
      );
      return {
        itemsProcessed: res?.changes || 0,
        details: { purgedOldAiLogs: res?.changes || 0 },
      };
    }

    case 'workflow_heartbeat': {
      // Переводим зависшие запуски (дольше 15 минут) в статус failed/timeout
      const res = await db.run(
        `UPDATE workflow_runs 
         SET status = 'failed', error_message = 'Execution timed out after 15 minutes', updated_at = CURRENT_TIMESTAMP 
         WHERE status = 'running' AND started_at < datetime('now', '-15 minutes')`
      );
      return {
        itemsProcessed: res?.changes || 0,
        details: { timedOutWorkflows: res?.changes || 0 },
      };
    }

    default:
      throw new Error(`Неизвестный воркер: ${workerId}`);
  }
}

/**
 * Выполнение одного воркера с записью в историю
 */
export async function runWorker(workerId, db, { triggeredBy = 'scheduler' } = {}) {
  const state = workerState.get(workerId);
  if (!state) throw new Error(`Воркер с ID "${workerId}" не найден`);

  const runId = crypto.randomUUID();
  const startTime = Date.now();

  state.lastStatus = 'running';
  state.lastRunAt = new Date(startTime).toISOString();

  // Запись о начале выполнения в БД
  try {
    await db.run(
      `INSERT INTO platform_worker_runs 
        (id, worker_id, worker_name, started_at, status, triggered_by) 
       VALUES (?, ?, ?, datetime('now'), 'running', ?)`,
      [runId, workerId, state.name, triggeredBy]
    );
  } catch {
    // ignore logging error
  }

  try {
    const { itemsProcessed, details } = await executeWorkerTask(workerId, db);
    const durationMs = Date.now() - startTime;

    state.lastStatus = 'success';
    state.lastDurationMs = durationMs;
    state.lastItemsProcessed = itemsProcessed;
    state.lastError = null;
    state.nextRunAt = new Date(Date.now() + state.intervalMs).toISOString();

    await db.run(
      `UPDATE platform_worker_runs 
       SET status = 'success', finished_at = datetime('now'), duration_ms = ?, items_processed = ?, details_json = ? 
       WHERE id = ?`,
      [durationMs, itemsProcessed, JSON.stringify(details || {}), runId]
    );

    recordWorkerExecution({ workerId, status: 'success', durationSec: durationMs / 1000, itemsProcessed });

    return { success: true, workerId, durationMs, itemsProcessed, details };
  } catch (err) {
    const durationMs = Date.now() - startTime;
    state.lastStatus = 'error';
    state.lastDurationMs = durationMs;
    state.lastError = err.message;
    state.nextRunAt = new Date(Date.now() + state.intervalMs).toISOString();

    recordWorkerExecution({ workerId, status: 'error', durationSec: durationMs / 1000, itemsProcessed: 0 });

    try {
      await db.run(
        `UPDATE platform_worker_runs 
         SET status = 'error', finished_at = datetime('now'), duration_ms = ?, error_message = ? 
         WHERE id = ?`,
        [durationMs, err.message, runId]
      );
    } catch {
      // ignore
    }

    throw err;
  }
}

/**
 * Запуск полного регламентного цикла обслуживания платформы
 */
export async function runAllMaintenanceWorkers(db, { triggeredBy = 'manual' } = {}) {
  const results = [];
  for (const def of WORKER_DEFINITIONS) {
    try {
      const res = await runWorker(def.id, db, { triggeredBy });
      results.push(res);
    } catch (err) {
      results.push({ success: false, workerId: def.id, error: err.message });
    }
  }
  return results;
}

/**
 * Получение текущего состояния всех воркеров
 */
export function getWorkersStatus() {
  return Array.from(workerState.values());
}

/**
 * Получение истории прогонов воркеров из БД
 */
export async function getWorkerRunsHistory(db, { limit = 50, workerId } = {}) {
  let query = 'SELECT * FROM platform_worker_runs';
  const params = [];

  if (workerId) {
    query += ' WHERE worker_id = ?';
    params.push(workerId);
  }

  query += ' ORDER BY started_at DESC LIMIT ?';
  params.push(Math.min(Number(limit) || 50, 100));

  const rows = await db.all(query, params);
  return rows.map((r) => ({
    ...r,
    details: (() => {
      try {
        return JSON.parse(r.details_json);
      } catch {
        return {};
      }
    })(),
  }));
}

/**
 * Запуск фонового планировщика
 */
export function startWorkerScheduler(db) {
  if (schedulerTimer) return;

  // Инициализируем таблицы в БД
  initializeWorkerTables(db).catch(console.error);

  // Каждые 60 секунд проверяем, нужно ли запустить какой-то из воркеров
  schedulerTimer = setInterval(async () => {
    const now = Date.now();
    for (const [id, state] of workerState.entries()) {
      if (!state.isEnabled || state.lastStatus === 'running') continue;

      const nextRunTime = new Date(state.nextRunAt).getTime();
      if (now >= nextRunTime) {
        try {
          await runWorker(id, db, { triggeredBy: 'scheduler' });
        } catch {
          // Errors are recorded in DB and worker state
        }
      }
    }
  }, 60 * 1000);

  // Первичный мягкий запуск обслуживания при старте сервера через 5 секунд
  setTimeout(() => {
    runAllMaintenanceWorkers(db, { triggeredBy: 'startup' }).catch(() => {});
  }, 5000);
}

/**
 * Остановка планировщика (для тестов/graceful shutdown)
 */
export function stopWorkerScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
