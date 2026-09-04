import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  JOB_STATUS,
  PRIORITY,
  initializeJobQueueSchema,
  enqueueJob,
  claimNextJob,
  updateJobProgress,
  completeJob,
  failJob,
  cancelJob,
  getJob,
  listJobs,
} from '../src-server/jobs/job-queue.js';

async function runJobQueueTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Job Queue (D5.3.1) для [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempFile = null;
  if (dialect === DIALECTS.SQLITE) {
    tempFile = path.join(process.cwd(), `tmp-test-job-queue-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    dbPath = tempFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация схемы
    console.log(`1. [${dialect}] Инициализация схемы job_queue и индексов`);
    await initializeJobQueueSchema(client);

    // 2. Приоритеты задач (Priority Scheduling)
    console.log(`2. [${dialect}] Приоритеты задач: проверка порядка выборки (90 > 50 > 10)`);
    const jobLow = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'export_csv',
      payload: { filter: 'low_priority' },
      priority: 10,
    });
    const jobHigh = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'export_csv',
      payload: { filter: 'high_priority' },
      priority: 90,
    });
    const jobNormal = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'export_csv',
      payload: { filter: 'normal_priority' },
      priority: 50,
    });

    assert.equal(jobLow.priority, 10);
    assert.equal(jobHigh.priority, 90);
    assert.equal(jobNormal.priority, 50);

    // Захват первой задачи — обязана быть jobHigh (90)
    const claimed1 = await claimNextJob({ client, workerId: 'worker-node-1', clinicId: 101 });
    assert.ok(claimed1, 'Первая задача должна быть захвачена');
    assert.equal(claimed1.id, jobHigh.id, 'Первой должна захватываться задача с наивысшим приоритетом (90)');
    assert.equal(claimed1.status, JOB_STATUS.RUNNING);
    assert.equal(claimed1.lockedBy, 'worker-node-1');

    // Захват второй задачи — обязана быть jobNormal (50)
    const claimed2 = await claimNextJob({ client, workerId: 'worker-node-1', clinicId: 101 });
    assert.ok(claimed2, 'Вторая задача должна быть захвачена');
    assert.equal(claimed2.id, jobNormal.id, 'Второй должна захватываться задача со средним приоритетом (50)');
    assert.equal(claimed2.status, JOB_STATUS.RUNNING);

    // Захват третьей задачи — обязана быть jobLow (10)
    const claimed3 = await claimNextJob({ client, workerId: 'worker-node-1', clinicId: 101 });
    assert.ok(claimed3, 'Третья задача должна быть захвачена');
    assert.equal(claimed3.id, jobLow.id, 'Третьей должна захватываться задача с низшим приоритетом (10)');
    assert.equal(claimed3.status, JOB_STATUS.RUNNING);

    // Захват при пустой очереди — должен вернуть null
    const claimedEmpty = await claimNextJob({ client, workerId: 'worker-node-1', clinicId: 101 });
    assert.equal(claimedEmpty, null, 'Пустая очередь должна возвращать null');

    console.log(`   OK: Задачи захватываются строго по приоритету (90 -> 50 -> 10)`);

    // 3. Жизненный цикл и репортинг прогресса (Lifecycle & Progress)
    console.log(`3. [${dialect}] Жизненный цикл и обновление прогресса (0% -> 35% -> 80% -> completed)`);
    const progressJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'medical_report_pack',
      payload: { recordIds: [1, 2, 3] },
      priority: PRIORITY.HIGH,
    });

    assert.equal(progressJob.status, JOB_STATUS.PENDING);
    assert.equal(progressJob.progressPercent, 0);

    const claimedProgressJob = await claimNextJob({ client, workerId: 'worker-reporting', clinicId: 101 });
    assert.equal(claimedProgressJob.id, progressJob.id);
    assert.equal(claimedProgressJob.status, JOB_STATUS.RUNNING);

    // Обновление прогресса: 35%
    const p1 = await updateJobProgress({
      client,
      jobId: progressJob.id,
      progressPercent: 35,
      progressMessage: 'Сбор клинических данных',
      clinicId: 101,
    });
    assert.equal(p1.canceled, false);
    assert.equal(p1.progressPercent, 35);

    let fetched = await getJob({ client, jobId: progressJob.id, clinicId: 101 });
    assert.equal(fetched.progressPercent, 35);
    assert.equal(fetched.progressMessage, 'Сбор клинических данных');

    // Обновление прогресса: 80%
    const p2 = await updateJobProgress({
      client,
      jobId: progressJob.id,
      progressPercent: 80,
      progressMessage: 'Генерация PDF выписки',
      clinicId: 101,
    });
    assert.equal(p2.canceled, false);
    assert.equal(p2.progressPercent, 80);

    // Успешное завершение задачи
    const completed = await completeJob({
      client,
      jobId: progressJob.id,
      resultPayload: { totalFiles: 3, outputUrl: 'https://heew.ru/downloads/report-pack.pdf' },
      clinicId: 101,
    });
    assert.equal(completed.status, JOB_STATUS.COMPLETED);
    assert.equal(completed.progressPercent, 100);
    assert.ok(completed.completedAt, 'completedAt обязан быть заполнен');
    assert.equal(completed.lockedBy, null, 'lockedBy обязан быть очищен');
    assert.equal(completed.resultPayload.totalFiles, 3);
    assert.equal(completed.resultPayload.outputUrl, 'https://heew.ru/downloads/report-pack.pdf');

    console.log(`   OK: Полный жизненный цикл и репортинг прогресса отработали корректно`);

    // 4. Попытки и экспоненциальный retry (Attempts & Backoff)
    console.log(`4. [${dialect}] Учёт попыток и экспоненциальный retry (retrying -> failed)`);
    const retryJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'sync_external_registry',
      payload: { service: 'egisz' },
      maxAttempts: 3,
    });

    // Попытка 1: сбой
    const claimedRetry1 = await claimNextJob({ client, workerId: 'worker-retry', clinicId: 101 });
    assert.equal(claimedRetry1.id, retryJob.id);

    const fail1 = await failJob({
      client,
      jobId: retryJob.id,
      error: new Error('Сетевой таймаут внешнего шлюза'),
      retryDelayMs: 50,
      clinicId: 101,
    });
    assert.equal(fail1.status, JOB_STATUS.RETRYING);
    assert.equal(fail1.attempts, 1);
    assert.ok(fail1.scheduledFor);

    let retryState = await getJob({ client, jobId: retryJob.id, clinicId: 101 });
    assert.equal(retryState.status, JOB_STATUS.RETRYING);
    assert.equal(retryState.attempts, 1);
    assert.equal(retryState.lockedBy, null);
    assert.ok(retryState.lastError.includes('Сетевой таймаут внешнего шлюза'));

    // Эмулируем наступление времени повтора (сброс scheduled_for в прошлое)
    const isPg = client.dialect === DIALECTS.POSTGRES;
    const resetTimeSql = isPg
      ? "UPDATE job_queue SET scheduled_for = '2000-01-01T00:00:00.000Z' WHERE id = $1"
      : "UPDATE job_queue SET scheduled_for = '2000-01-01T00:00:00.000Z' WHERE id = ?";
    await client.run(resetTimeSql, [retryJob.id]);

    // Попытка 2: повторный захват и сбой
    const claimedRetry2 = await claimNextJob({ client, workerId: 'worker-retry', clinicId: 101 });
    assert.equal(claimedRetry2.id, retryJob.id);
    assert.equal(claimedRetry2.status, JOB_STATUS.RUNNING);

    const fail2 = await failJob({
      client,
      jobId: retryJob.id,
      error: 'HTTP 503 Service Unavailable',
      retryDelayMs: 50,
      clinicId: 101,
    });
    assert.equal(fail2.status, JOB_STATUS.RETRYING);
    assert.equal(fail2.attempts, 2);

    // Снова эмулируем наступление времени повтора
    await client.run(resetTimeSql, [retryJob.id]);

    // Попытка 3: финальный сбой (исчерпание max_attempts = 3)
    const claimedRetry3 = await claimNextJob({ client, workerId: 'worker-retry', clinicId: 101 });
    assert.equal(claimedRetry3.id, retryJob.id);

    const fail3 = await failJob({
      client,
      jobId: retryJob.id,
      error: 'HTTP 500 Fatal Registry Error',
      clinicId: 101,
    });
    assert.equal(fail3.status, JOB_STATUS.FAILED);
    assert.equal(fail3.attempts, 3);
    assert.ok(fail3.finalError.includes('HTTP 500 Fatal Registry Error'));

    retryState = await getJob({ client, jobId: retryJob.id, clinicId: 101 });
    assert.equal(retryState.status, JOB_STATUS.FAILED);
    assert.equal(retryState.attempts, 3);
    assert.ok(retryState.completedAt, 'completedAt должен быть установлен для failed');
    assert.equal(retryState.lockedBy, null);

    // Очередь не должна повторно выдавать failed задачу
    const claimedAfterFail = await claimNextJob({ client, workerId: 'worker-retry', clinicId: 101 });
    assert.equal(claimedAfterFail, null);

    console.log(`   OK: Лимит попыток и переходы retrying -> failed отработали корректно`);

    // 5. Механизмы отмены (Cancellation)
    console.log(`5. [${dialect}] Отмена задач: немедленная (pending) и graceful (running)`);

    // 5a. Немедленная отмена задачи в статусе pending
    const pendingJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'batch_sms',
      payload: { count: 500 },
    });
    const cancelPendingRes = await cancelJob({
      client,
      jobId: pendingJob.id,
      clinicId: 101,
      reason: 'Клиент отозвал согласие на рассылку',
    });
    assert.equal(cancelPendingRes.success, true);
    assert.equal(cancelPendingRes.immediate, true);
    assert.equal(cancelPendingRes.status, JOB_STATUS.CANCELED);

    const canceledPendingRow = await getJob({ client, jobId: pendingJob.id, clinicId: 101 });
    assert.equal(canceledPendingRow.status, JOB_STATUS.CANCELED);
    assert.equal(canceledPendingRow.cancelReason, 'Клиент отозвал согласие на рассылку');
    assert.ok(canceledPendingRow.completedAt);

    // Воркер не должен иметь возможности захватить отменённую задачу
    const claimCanceled = await claimNextJob({ client, workerId: 'worker-test', clinicId: 101 });
    assert.equal(claimCanceled, null);

    // 5b. Graceful отмена выполняющейся задачи (running) через сигнал прогресса
    const runningJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'heavy_data_export',
      payload: { range: 'all_history' },
    });
    const claimedRunning = await claimNextJob({ client, workerId: 'worker-exporter', clinicId: 101 });
    assert.equal(claimedRunning.id, runningJob.id);

    // Обновляем нормальный начальный прогресс
    const prog1 = await updateJobProgress({
      client,
      jobId: runningJob.id,
      progressPercent: 10,
      progressMessage: 'Чтение базы',
      clinicId: 101,
    });
    assert.equal(prog1.canceled, false);

    // Администратор отправляет запрос на отмену
    const cancelReqRes = await cancelJob({
      client,
      jobId: runningJob.id,
      clinicId: 101,
      reason: 'Экстренная остановка администратором',
    });
    assert.equal(cancelReqRes.success, true);
    assert.equal(cancelReqRes.immediate, false);
    assert.equal(cancelReqRes.requested, true);

    // Воркер на следующей итерации проверяет прогресс и получает сигнал отмены
    const prog2 = await updateJobProgress({
      client,
      jobId: runningJob.id,
      progressPercent: 20,
      progressMessage: 'Формирование архива',
      clinicId: 101,
    });
    assert.equal(prog2.canceled, true, 'updateJobProgress обязан вернуть canceled: true при активном запросе отмены');
    assert.equal(prog2.cancelReason, 'Экстренная остановка администратором');

    const canceledRunningRow = await getJob({ client, jobId: runningJob.id, clinicId: 101 });
    assert.equal(canceledRunningRow.status, JOB_STATUS.CANCELED);

    // 5c. Запрет отмены завершённой задачи
    const cannotCancelCompleted = await cancelJob({
      client,
      jobId: completed.id,
      clinicId: 101,
      reason: 'Попытка отменить уже готовое',
    });
    assert.equal(cannotCancelCompleted.success, false);
    assert.ok(cannotCancelCompleted.reason.includes('Cannot cancel'));

    console.log(`   OK: Немедленная и graceful отмена работают без нарушения целостности`);

    // 6. Идемпотентность и изоляция клиник (Idempotency & Tenant Isolation)
    console.log(`6. [${dialect}] Идемпотентность и изоляция клиник`);

    // Идемпотентность
    const jobA = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'send_receipt',
      payload: { invoiceId: 505 },
      idempotencyKey: 'receipt-invoice-505',
    });
    const jobB = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'send_receipt',
      payload: { invoiceId: 505 },
      idempotencyKey: 'receipt-invoice-505',
    });
    assert.equal(jobA.id, jobB.id, 'Повторный enqueue с тем же idempotency_key обязан возвращать существующую задачу');

    // Tenant Isolation
    const jobClinic202 = await enqueueJob({
      client,
      clinicId: 202,
      jobType: 'send_receipt',
      payload: { invoiceId: 999 },
    });

    // Клиника 101 не видит задачу клиники 202
    const crossTenantGet = await getJob({ client, jobId: jobClinic202.id, clinicId: 101 });
    assert.equal(crossTenantGet, null, 'Клиника 101 не должна иметь доступа к задаче клиники 202');

    // Воркер клиники 101 не захватывает задачи клиники 202
    const clinic101Claim = await claimNextJob({ client, workerId: 'worker-101', clinicId: 101 });
    assert.ok(!clinic101Claim || clinic101Claim.clinicId === 101);

    // Попытка обновления чужой задачи вызывает отказ
    await assert.rejects(
      async () => {
        await updateJobProgress({
          client,
          jobId: jobClinic202.id,
          progressPercent: 50,
          clinicId: 101, // неверный тенант
        });
      },
      /Cross-tenant access forbidden/,
      'Межклиническое изменение прогресса должно блокироваться'
    );

    // Список задач клиники
    const list101 = await listJobs({ client, clinicId: 101 });
    assert.ok(list101.length > 0);
    assert.ok(list101.every((j) => j.clinicId === 101), 'listJobs обязан возвращать задачи строго текущей клиники');

    console.log(`   OK: Идемпотентность и потенантная изоляция гарантированы`);

  } finally {
    await client.close();
    if (tempFile && fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {}
    }
  }
}

async function runAllJobQueueSmokeTests() {
  console.log(`=== Запуск тестов D5.3.1: Enterprise Job Queue & Lifecycle ===`);

  await runJobQueueTestSuiteForDialect(DIALECTS.SQLITE);
  await runJobQueueTestSuiteForDialect(DIALECTS.POSTGRES);

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ JOB QUEUE (D5.3.1) УСПЕШНО ПРОЙДЕНЫ!              `);
  console.log(`==============================================================\n`);
}

runAllJobQueueSmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.3.1:`, err);
  process.exit(1);
});
