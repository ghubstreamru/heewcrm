import path from "node:path";
import { logger } from "../telemetry/logger.js";
import { augmentServerClient } from "../db/client-augment.js";
import {
  initializeJobQueueSchema,
  claimNextJob,
  completeJob,
  failJob,
} from "../jobs/job-queue.js";
import { initializeDeadLetterQueueSchema } from "../jobs/dead-letter-queue.js";
import {
  initializeWorkerLockingSchema,
  registerWorker,
  sendWorkerHeartbeat,
  reclaimStalledJobs,
  GracefulShutdownManager,
} from "../jobs/worker-locking.js";
import { initializeJobSchedulerSchema, tickScheduler } from "../jobs/job-scheduler.js";
import {
  initializeBackupRegistrySchema,
  createEncryptedBackup,
  pruneExpiredBackups,
  BACKUP_TIERS,
} from "../backup/backup-service.js";
import { initializeRestoreVerificationSchema } from "../backup/restore-service.js";
import { initializeDrDrillsSchema } from "../backup/dr-drill-service.js";
import { initializeCompositeBackupSchema } from "../backup/composite-backup-service.js";
import { initializeTraceCorrelationSchema } from "../telemetry/trace-service.js";
import { initializeFileMetadataSchema } from "../storage/file-metadata-service.js";
import { evaluateSystemAlerts } from "../telemetry/alerts.js";
import { checkAlertEscalations } from "../telemetry/alert-engine.js";
import { purgeExpiredEphemeralFiles, cleanupDanglingStorageObjects } from "../storage/file-retention-service.js";

/**
 * Runtime wiring for infrastructure subsystems on production boot:
 *   - D5.3 general job queue, worker locking, cron scheduler and dead letter queue;
 *   - D5.4 encrypted automated backups and retention pruning.
 *
 * The server's `db` (openDatabase wrapper) has no `withTransaction` method, while
 * `claimNextJob` requires it, so a thin delegating proxy is used.
 */

const JOB_HANDLERS = new Map();

const WORKER_ID = `platform-worker-${process.pid}`;

const HEARTBEAT_INTERVAL_MS = 30 * 1000;
const RECLAIM_INTERVAL_MS = 60 * 1000;
const TICK_INTERVAL_MS = 60 * 1000;
const PROCESS_INTERVAL_MS = 5 * 1000;
const ALERT_INTERVAL_MS = 60 * 1000;
const BACKUP_INTERVAL_MS = 60 * 60 * 1000;
const BACKUP_FIRST_DELAY_MS = 60 * 1000;
const FILE_RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000;
const ORPHAN_GRACE_PERIOD_MS = 24 * 60 * 60 * 1000;

let runtimeStarted = false;
let workerTimers = [];
let backupTimer = null;
let alertTimer = null;
let fileRetentionTimer = null;
let processingTick = false;
let backupRunning = false;
let alertRunning = false;
let fileRetentionRunning = false;
let shutdownManager = null;

export function registerJobHandler(jobType, handler) {
  if (!jobType || typeof handler !== "function") {
    throw new Error("[CRITICAL] registerJobHandler requires jobType and a handler function");
  }
  JOB_HANDLERS.set(jobType, handler);
}

function getDatabaseSourcePath() {
  return (
    process.env.DATABASE_PATH ||
    process.env.HEEW_DATABASE_PATH ||
    path.resolve(process.cwd(), "database.sqlite")
  );
}

function clearTimers() {
  for (const timer of workerTimers) {
    clearInterval(timer);
    clearTimeout(timer);
  }
  workerTimers = [];
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
  if (alertTimer) {
    clearInterval(alertTimer);
    alertTimer = null;
  }
  if (fileRetentionTimer) {
    clearInterval(fileRetentionTimer);
    fileRetentionTimer = null;
  }
}

export async function initializeRuntimeInfrastructure(client) {
  if (!client) throw new Error("[CRITICAL] Database client is required");
  const runtimeClient = augmentServerClient(client);
  await initializeJobQueueSchema(runtimeClient);
  await initializeDeadLetterQueueSchema(runtimeClient);
  await initializeWorkerLockingSchema(runtimeClient);
  await initializeJobSchedulerSchema(runtimeClient);
  await initializeBackupRegistrySchema(runtimeClient);
  await initializeRestoreVerificationSchema(runtimeClient);
  await initializeDrDrillsSchema(runtimeClient);
  await initializeCompositeBackupSchema(runtimeClient);
  await initializeFileMetadataSchema(runtimeClient);
  await initializeTraceCorrelationSchema(runtimeClient);
}

async function processPendingJobs(client) {
  if (processingTick) return;
  processingTick = true;
  try {
    const txClient = augmentServerClient(client);
    const claimed = await claimNextJob({
      client: txClient,
      workerId: WORKER_ID,
      concurrencyLimits: { maxGlobal: 5 },
    });
    if (!claimed) return;

    const handler = JOB_HANDLERS.get(claimed.jobType);
    if (!handler) {
      await failJob({
        client,
        jobId: claimed.id,
        clinicId: claimed.clinicId,
        error: `[WARNING] Нет обработчика для типа задачи ${claimed.jobType}`,
        autoDlq: true,
      });
      return;
    }

    try {
      const result = await handler({ client, job: claimed });
      await completeJob({
        client,
        jobId: claimed.id,
        clinicId: claimed.clinicId,
        resultPayload: result ?? {},
      });
    } catch (err) {
      await failJob({
        client,
        jobId: claimed.id,
        clinicId: claimed.clinicId,
        error: err,
        autoDlq: true,
      });
    }
  } catch (err) {
    logger.warn(`[WARNING] Ошибка обработки очереди задач: ${err.message}`);
  } finally {
    processingTick = false;
  }
}

export function startJobWorker(client) {
  if (runtimeStarted) return;
  runtimeStarted = true;

  const runtimeClient = augmentServerClient(client);

  registerWorker({ client: runtimeClient, workerId: WORKER_ID })
    .then(() => logger.info(`[INFO] Фоновый воркер ${WORKER_ID} зарегистрирован`))
    .catch((err) => logger.warn(`[WARNING] Не удалось зарегистрировать воркер: ${err.message}`));

  shutdownManager = new GracefulShutdownManager({
    client: runtimeClient,
    workerId: WORKER_ID,
    onDrain: clearTimers,
  });

  workerTimers.push(
    setInterval(() => {
      sendWorkerHeartbeat({ client: runtimeClient, workerId: WORKER_ID, activeJobsCount: 0 })
        .catch(() => {});
    }, HEARTBEAT_INTERVAL_MS)
  );

  workerTimers.push(
    setInterval(() => {
      reclaimStalledJobs({ client: runtimeClient, autoDlq: true })
        .then((reclaimed) => {
          if (reclaimed && reclaimed.length > 0) {
            logger.warn(`[WARNING] Возвращено зависших задач: ${reclaimed.length}`);
          }
        })
        .catch((err) => logger.warn(`[WARNING] Ошибка возврата зависших задач: ${err.message}`));
    }, RECLAIM_INTERVAL_MS)
  );

  workerTimers.push(
    setInterval(() => {
      tickScheduler({ client: runtimeClient })
        .then((res) => {
          if (res && res.enqueuedJobs && res.enqueuedJobs.length > 0) {
            logger.info(`[INFO] Планировщик поставил задач: ${res.enqueuedJobs.length}`);
          }
        })
        .catch((err) => logger.warn(`[WARNING] Ошибка планировщика расписаний: ${err.message}`));
    }, TICK_INTERVAL_MS)
  );

  workerTimers.push(
    setInterval(() => {
      processPendingJobs(client).catch(() => {});
    }, PROCESS_INTERVAL_MS)
  );

  const shutdown = () => {
    clearTimers();
    if (shutdownManager) {
      shutdownManager.shutdown().catch(() => {});
    }
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  logger.info(`[INFO] Фоновый воркер ${WORKER_ID} запущен`);
}

export function startBackupRoutine(client) {
  if (backupTimer) return;

  const runtimeClient = augmentServerClient(client);
  const backupDir = process.env.HEEW_BACKUP_DIR || path.resolve(process.cwd(), "backups");
  const sourceFilePath = getDatabaseSourcePath();

  const run = async () => {
    if (backupRunning) return;
    backupRunning = true;
    try {
      const backup = await createEncryptedBackup({
        client: runtimeClient,
        backupDir,
        tier: BACKUP_TIERS.HOURLY,
        sourceFilePath,
      });
      logger.info(`[INFO] Резервная копия создана: ${backup.backupId}`);
      const pruned = await pruneExpiredBackups({ client: runtimeClient, backupDir });
      if (pruned && pruned.prunedCount > 0) {
        logger.info(`[INFO] Очищено просроченных резервных копий: ${pruned.prunedCount}`);
      }
    } catch (err) {
      logger.warn(`[WARNING] Не удалось создать резервную копию: ${err.message}`);
    } finally {
      backupRunning = false;
    }
  };

  backupTimer = setInterval(run, BACKUP_INTERVAL_MS);
  setTimeout(run, BACKUP_FIRST_DELAY_MS);
  logger.info("[INFO] Планировщик резервных копий запущен (ежечасно)");
}

export function startAlertRoutine(client) {
  if (alertTimer) return;

  const runtimeClient = augmentServerClient(client);

  const run = async () => {
    if (alertRunning) return;
    alertRunning = true;
    try {
      const evaluated = await evaluateSystemAlerts();
      const escalated = await checkAlertEscalations(runtimeClient, { timeoutMinutes: 15 });
      if (escalated && escalated.length > 0) {
        logger.warn(`[WARNING] Эскалация алертов до L3 SRE: ${escalated.map((e) => `#${e.id}`).join(", ")}`);
      }
      return { evaluated, escalated };
    } catch (err) {
      logger.warn(`[WARNING] Ошибка цикла оценки алертов: ${err.message}`);
      return null;
    } finally {
      alertRunning = false;
    }
  };

  alertTimer = setInterval(run, ALERT_INTERVAL_MS);
  logger.info("[INFO] Цикл оценки SRE-алертов запущен (каждые 60 секунд)");
}

export function startFileRetentionRoutine(client, driver) {
  if (fileRetentionTimer || !driver) return;

  const runtimeClient = augmentServerClient(client);

  const run = async () => {
    if (fileRetentionRunning) return;
    fileRetentionRunning = true;
    try {
      const clinics = await runtimeClient.all("SELECT id FROM clinics ORDER BY id");
      let purgedTotal = 0;
      let orphanTotal = 0;
      for (const clinic of clinics) {
        try {
          const purged = await purgeExpiredEphemeralFiles({
            client: runtimeClient,
            clinicId: clinic.id,
            driver,
            dryRun: false,
          });
          purgedTotal += Number(purged.purgedCount || 0);

          const cleaned = await cleanupDanglingStorageObjects({
            client: runtimeClient,
            clinicId: clinic.id,
            driver,
            gracePeriodMs: ORPHAN_GRACE_PERIOD_MS,
            dryRun: false,
          });
          orphanTotal += Number(cleaned.danglingCount || 0);
        } catch (err) {
          logger.warn(`[WARNING] Ошибка файловой очистки клиники ${clinic.id}: ${err.message}`);
        }
      }
      if (purgedTotal > 0 || orphanTotal > 0) {
        logger.info(`[INFO] Файловая очистка: удалено эфемерных ${purgedTotal}, бесхозных ${orphanTotal}`);
      }
    } catch (err) {
      logger.warn(`[WARNING] Ошибка цикла файловой очистки: ${err.message}`);
    } finally {
      fileRetentionRunning = false;
    }
  };

  fileRetentionTimer = setInterval(run, FILE_RETENTION_INTERVAL_MS);
  logger.info("[INFO] Цикл файловой retention-очистки запущен (каждые 6 часов)");
}

export function stopRuntimeServices() {
  clearTimers();
  runtimeStarted = false;
}