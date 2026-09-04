import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  JOB_STATUS,
  initializeJobQueueSchema,
  enqueueJob,
  claimNextJob,
  completeJob,
  getJob,
  initializeDeadLetterQueueSchema,
  listDeadLetterJobs,
  initializeWorkerLockingSchema,
  registerWorker,
  sendWorkerHeartbeat,
  renewJobLock,
  reclaimStalledJobs,
  GracefulShutdownManager,
  WORKER_STATUS,
} from '../src-server/jobs/job-queue.js';

async function runWorkerLockingTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Worker Locking & Graceful Shutdown (D5.3.3) для [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempFile = null;
  if (dialect === DIALECTS.SQLITE) {
    tempFile = path.join(process.cwd(), `tmp-test-worker-locking-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    dbPath = tempFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация всех связанных схем
    console.log(`1. [${dialect}] Инициализация схем job_queue, DLQ и worker_heartbeats`);
    await initializeJobQueueSchema(client);
    await initializeDeadLetterQueueSchema(client);
    await initializeWorkerLockingSchema(client);

    // 2. Регистрация воркера и отправка пульса (Heartbeats)
    console.log(`2. [${dialect}] Регистрация воркера и обновление heartbeat`);
    const worker1 = await registerWorker({
      client,
      workerId: 'worker-node-alpha',
      hostname: 'node-alpha.prod.heew.internal',
      pid: 10420,
    });
    assert.equal(worker1.workerId, 'worker-node-alpha');
    assert.equal(worker1.status, WORKER_STATUS.ALIVE);
    assert.equal(worker1.activeJobsCount, 0);

    // Отправка пульса с обновлением активных задач
    const beatOk = await sendWorkerHeartbeat({
      client,
      workerId: 'worker-node-alpha',
      activeJobsCount: 2,
      status: WORKER_STATUS.ALIVE,
    });
    assert.equal(beatOk, true);

    const isPg = client.dialect === DIALECTS.POSTGRES;
    const selectWorkerSql = isPg
      ? 'SELECT * FROM worker_heartbeats WHERE worker_id = $1'
      : 'SELECT * FROM worker_heartbeats WHERE worker_id = ?';
    const workerAfterBeat = await client.get(selectWorkerSql, ['worker-node-alpha']);
    assert.equal(workerAfterBeat.active_jobs_count, 2);

    console.log(`   OK: Воркер успешно зарегистрирован, пульс и метрики зафиксированы`);

    // 3. Распределённая блокировка и продление (Distributed Lock Renewal)
    console.log(`3. [${dialect}] Блокировка задачи и продление срока (renewJobLock)`);
    const testJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'export_full_database',
      payload: { tables: ['clients', 'pets'] },
      priority: 80,
    });

    const claimedJob = await claimNextJob({
      client,
      workerId: 'worker-node-alpha',
      clinicId: 101,
    });
    assert.equal(claimedJob.id, testJob.id);
    assert.equal(claimedJob.lockedBy, 'worker-node-alpha');
    assert.ok(claimedJob.lockedAt);

    // Владелец блокировки продлевает её
    const renewOwner = await renewJobLock({
      client,
      jobId: testJob.id,
      workerId: 'worker-node-alpha',
    });
    assert.equal(renewOwner.success, true, 'Владелец блокировки должен успешно продлевать lock');

    // Чужой воркер пытается продлить чужую блокировку
    const renewAlien = await renewJobLock({
      client,
      jobId: testJob.id,
      workerId: 'worker-node-beta',
    });
    assert.equal(renewAlien.success, false, 'Чужой воркер не должен иметь возможности продлить чужой lock');

    // Завершаем задачу
    await completeJob({ client, jobId: testJob.id, clinicId: 101 });
    console.log(`   OK: Продление блокировки надёжно защищено и доступно только владельцу`);

    // 4. Перехват зависших задач после сбоя узла (Crash Recovery)
    console.log(`4. [${dialect}] Обнаружение и перехват брошенной задачи упавшего узла (stalled job recovery)`);
    // Регистрируем воркер-жертву, который упадет
    await registerWorker({
      client,
      workerId: 'worker-crashed-node',
      hostname: 'node-crashed.prod.heew.internal',
      pid: 666,
    });

    const strandedJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'heavy_calculation',
      payload: { step: 1 },
      maxAttempts: 3,
    });

    const claimStranded = await claimNextJob({
      client,
      workerId: 'worker-crashed-node',
      clinicId: 101,
    });
    assert.equal(claimStranded.id, strandedJob.id);

    // Эмулируем аварийное падение узла: время блокировки истекло (устанавливаем старое время)
    const backdateLockSql = isPg
      ? "UPDATE job_queue SET locked_at = '2000-01-01T00:00:00.000Z' WHERE id = $1"
      : "UPDATE job_queue SET locked_at = '2000-01-01T00:00:00.000Z' WHERE id = ?";
    await client.run(backdateLockSql, [strandedJob.id]);

    // Помечаем воркер как мертвый (или с прекратившимся пульсом)
    const killWorkerSql = isPg
      ? "UPDATE worker_heartbeats SET status = 'dead', last_heartbeat_at = '2000-01-01T00:00:00.000Z' WHERE worker_id = $1"
      : "UPDATE worker_heartbeats SET status = 'dead', last_heartbeat_at = '2000-01-01T00:00:00.000Z' WHERE worker_id = ?";
    await client.run(killWorkerSql, ['worker-crashed-node']);

    // Запускаем перехват зависших задач
    const reclaimed = await reclaimStalledJobs({
      client,
      lockTimeoutSeconds: 5,
      workerHeartbeatTimeoutSeconds: 5,
    });

    assert.ok(reclaimed.length > 0, 'Зависшая задача должна быть перехвачена');
    const reclaimedEntry = reclaimed.find((r) => r.jobId === strandedJob.id);
    assert.ok(reclaimedEntry);
    assert.equal(reclaimedEntry.action, 'reclaimed_to_retrying');
    assert.equal(reclaimedEntry.previousWorker, 'worker-crashed-node');
    assert.equal(reclaimedEntry.attempts, 1);

    // Проверяем, что задача снова доступна для здоровых воркеров
    const jobInDb = await getJob({ client, jobId: strandedJob.id, clinicId: 101 });
    assert.equal(jobInDb.status, JOB_STATUS.RETRYING);
    assert.equal(jobInDb.lockedBy, null);
    assert.equal(jobInDb.lockedAt, null);

    const healthyClaim = await claimNextJob({
      client,
      workerId: 'worker-node-alpha',
      clinicId: 101,
    });
    assert.ok(healthyClaim);
    assert.equal(healthyClaim.id, strandedJob.id, 'Здоровый воркер обязан иметь возможность подхватить перехваченную задачу');

    // Завершаем её
    await completeJob({ client, jobId: strandedJob.id, clinicId: 101 });
    console.log(`   OK: Зависшая задача успешно спасена, блокировка сброшена, здоровый узел продолжил работу`);

    // 5. Изоляция в DLQ при превышении лимита падений воркеров
    console.log(`5. [${dialect}] Зависшая задача с исчерпанными попытками перемещается в DLQ`);
    const fatalStrandedJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'fatal_node_crasher',
      payload: { crash: true },
      maxAttempts: 1, // Лимит 1 попытка
    });

    const fatalClaim = await claimNextJob({
      client,
      workerId: 'worker-node-alpha',
      clinicId: 101,
    });
    assert.equal(fatalClaim.id, fatalStrandedJob.id);

    // Истекаем время блокировки
    await client.run(backdateLockSql, [fatalStrandedJob.id]);

    const fatalReclaimed = await reclaimStalledJobs({
      client,
      lockTimeoutSeconds: 5,
      workerHeartbeatTimeoutSeconds: 5,
      autoDlq: true,
    });

    const dlqReclaimedEntry = fatalReclaimed.find((r) => r.jobId === fatalStrandedJob.id);
    assert.ok(dlqReclaimedEntry);
    assert.equal(dlqReclaimedEntry.action, 'moved_to_dlq');

    const fatalInDb = await getJob({ client, jobId: fatalStrandedJob.id, clinicId: 101 });
    assert.equal(fatalInDb.status, JOB_STATUS.FAILED);

    const dlqEntries = await listDeadLetterJobs({ client, clinicId: 101 });
    const matchDlq = dlqEntries.find((d) => d.originalJobId === fatalStrandedJob.id);
    assert.ok(matchDlq, 'Задача обязана оказаться в Dead Letter Queue');
    assert.equal(matchDlq.failureReason, 'ORPHANED_WORKER_CRASH');

    console.log(`   OK: Задача, исчерпавшая лимит из-за аварий воркера, надёжно изолирована в DLQ`);

    // 6. Штатное завершение работы (Graceful Shutdown Manager)
    console.log(`6. [${dialect}] Менеджер штатного завершения (Graceful Shutdown): draining и дожидание in-flight задач`);
    const workerShutdownId = 'worker-graceful-target';
    await registerWorker({
      client,
      workerId: workerShutdownId,
      hostname: 'node-graceful.prod.heew.internal',
      pid: 2048,
    });

    let drainTriggered = false;
    let stopTriggered = false;

    const manager = new GracefulShutdownManager({
      client,
      workerId: workerShutdownId,
      shutdownTimeoutMs: 1000,
      onDrain: async () => {
        drainTriggered = true;
      },
      onStop: async () => {
        stopTriggered = true;
      },
    });

    // Начинаем выполнение задачи
    const inFlightJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'in_flight_task',
      payload: {},
    });
    const claimedInFlight = await claimNextJob({
      client,
      workerId: workerShutdownId,
      clinicId: 101,
    });
    assert.equal(claimedInFlight.id, inFlightJob.id);

    manager.trackJob(inFlightJob.id);

    // Запускаем draining
    await manager.beginDrain();
    assert.equal(manager.isDraining(), true, 'Воркер обязан перейти в режим draining');
    assert.equal(drainTriggered, true);

    // Запускаем shutdown в асинхронном режиме
    const shutdownPromise = manager.shutdown();

    // Попытка взять новую задачу во время draining должна отклоняться
    assert.throws(
      () => {
        manager.trackJob(99999);
      },
      /Cannot track new job/,
      'В режиме draining запрещено брать новые задачи'
    );

    // Завершаем in-flight задачу штатно
    await completeJob({ client, jobId: inFlightJob.id, clinicId: 101 });
    manager.untrackJob(inFlightJob.id);

    // Дожидаемся завершения шатдауна
    const shutdownResult = await shutdownPromise;
    assert.equal(shutdownResult.success, true);
    assert.equal(shutdownResult.drainedCleanly, true);
    assert.equal(stopTriggered, true);

    const workerAfterShutdown = await client.get(selectWorkerSql, [workerShutdownId]);
    assert.equal(workerAfterShutdown.status, WORKER_STATUS.STOPPED);

    console.log(`   OK: Graceful shutdown корректно дренировал задачи и снял воркер с обслуживания`);

    // 7. Конкурентный захват несколькими воркерами (Mutual Exclusion)
    console.log(`7. [${dialect}] Конкуренция воркеров: исключение дублирующего захвата (Mutex)`);
    const mutexJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'singleton_cron',
      payload: {},
      priority: 99,
    });

    // Два параллельных запроса на захват от двух разных воркеров
    const [c1, c2] = await Promise.all([
      claimNextJob({ client, workerId: 'worker-mutex-1', clinicId: 101 }),
      claimNextJob({ client, workerId: 'worker-mutex-2', clinicId: 101 }),
    ]);

    const winner = c1 || c2;
    const loser = c1 ? c2 : c1;

    assert.ok(winner, 'Один из воркеров обязан захватить задачу');
    assert.equal(loser, null, 'Второй воркер не должен получить задачу (защита от гонки)');
    assert.equal(winner.id, mutexJob.id);

    await completeJob({ client, jobId: mutexJob.id, clinicId: 101 });
    console.log(`   OK: Атомарный захват гарантирует строго однократную обработку при конкуренции`);

  } finally {
    await client.close();
    if (tempFile && fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {}
    }
  }
}

async function runAllWorkerLockingSmokeTests() {
  console.log(`=== Запуск тестов D5.3.3: Worker Locking & Graceful Shutdown ===`);

  await runWorkerLockingTestSuiteForDialect(DIALECTS.SQLITE);
  await runWorkerLockingTestSuiteForDialect(DIALECTS.POSTGRES);

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ WORKER LOCKING И SHUTDOWN (D5.3.3) ПРОЙДЕНЫ!       `);
  console.log(`==============================================================\n`);
}

runAllWorkerLockingSmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.3.3:`, err);
  process.exit(1);
});
