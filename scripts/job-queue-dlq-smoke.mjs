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
  failJob,
  getJob,
  initializeDeadLetterQueueSchema,
  moveToDeadLetterQueue,
  replayDeadLetterJob,
  discardDeadLetterJob,
  getDeadLetterJob,
  listDeadLetterJobs,
  isPoisonPill,
  JobCircuitBreaker,
  DLQ_REPLAY_STATUS,
  POISON_SEVERITY,
  FAILURE_REASON,
} from '../src-server/jobs/job-queue.js';

async function runJobQueueDlqTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование DLQ, Poison Pills и SRE-алертов (D5.3.2) для [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempFile = null;
  if (dialect === DIALECTS.SQLITE) {
    tempFile = path.join(process.cwd(), `tmp-test-job-dlq-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    dbPath = tempFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация схем очередей и DLQ
    console.log(`1. [${dialect}] Инициализация схем job_queue и job_dead_letter_queue`);
    await initializeJobQueueSchema(client);
    await initializeDeadLetterQueueSchema(client);

    // 2. Исчерпание попыток -> Автоматический перенос в DLQ
    console.log(`2. [${dialect}] Исчерпание попыток (maxAttempts = 3) -> перемещение в DLQ`);
    const normalJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'sync_billing_invoices',
      payload: { batchSize: 50 },
      maxAttempts: 3,
    });

    // Попытка 1: retrying
    const claim1 = await claimNextJob({ client, workerId: 'worker-dlq-test', clinicId: 101 });
    assert.equal(claim1.id, normalJob.id);
    const failRes1 = await failJob({
      client,
      jobId: normalJob.id,
      error: new Error('Network timeout attempt 1'),
      retryDelayMs: 20,
      clinicId: 101,
      autoDlq: true,
    });
    assert.equal(failRes1.status, JOB_STATUS.RETRYING);
    assert.equal(failRes1.attempts, 1);
    assert.equal(failRes1.dlq, undefined);

    // Сбрасываем scheduled_for в прошлое для повторного захвата
    const isPg = client.dialect === DIALECTS.POSTGRES;
    const resetTimeSql = isPg
      ? "UPDATE job_queue SET scheduled_for = '2000-01-01T00:00:00.000Z' WHERE id = $1"
      : "UPDATE job_queue SET scheduled_for = '2000-01-01T00:00:00.000Z' WHERE id = ?";
    await client.run(resetTimeSql, [normalJob.id]);

    // Попытка 2: retrying
    const claim2 = await claimNextJob({ client, workerId: 'worker-dlq-test', clinicId: 101 });
    assert.equal(claim2.id, normalJob.id);
    const failRes2 = await failJob({
      client,
      jobId: normalJob.id,
      error: new Error('Network timeout attempt 2'),
      retryDelayMs: 20,
      clinicId: 101,
      autoDlq: true,
    });
    assert.equal(failRes2.status, JOB_STATUS.RETRYING);
    assert.equal(failRes2.attempts, 2);

    await client.run(resetTimeSql, [normalJob.id]);

    // Попытка 3: исчерпание лимита -> перенос в DLQ
    const claim3 = await claimNextJob({ client, workerId: 'worker-dlq-test', clinicId: 101 });
    assert.equal(claim3.id, normalJob.id);

    const dispatchedAlerts = [];
    const mockAlertDispatcher = async (incident) => {
      dispatchedAlerts.push(incident);
    };

    const failRes3 = await failJob({
      client,
      jobId: normalJob.id,
      error: new Error('Final catastrophic billing gateway error'),
      clinicId: 101,
      autoDlq: true,
      alertDispatcher: mockAlertDispatcher,
    });

    assert.equal(failRes3.status, JOB_STATUS.FAILED);
    assert.equal(failRes3.attempts, 3);
    assert.ok(failRes3.dlq, 'Должен быть возвращён созданный объект DLQ');
    assert.equal(failRes3.dlq.failureReason, FAILURE_REASON.EXHAUSTED_MAX_ATTEMPTS);
    assert.equal(failRes3.dlq.attempts, 3);
    assert.equal(failRes3.dlq.replayStatus, DLQ_REPLAY_STATUS.UNRESOLVED);

    // Проверяем статус в job_queue
    const jobAfterDlq = await getJob({ client, jobId: normalJob.id, clinicId: 101 });
    assert.equal(jobAfterDlq.status, JOB_STATUS.FAILED);

    console.log(`   OK: Задача после 3 попыток корректно переведена в job_dead_letter_queue`);

    // 3. Мгновенная изоляция Poison Pill (Ядовитой задачи) без траты повторов
    console.log(`3. [${dialect}] Мгновенная изоляция Poison Pill (без выполнения бессмысленных retry)`);
    const poisonJob = await enqueueJob({
      client,
      clinicId: 101,
      jobType: 'parse_external_xml',
      payload: { data: '<<corrupted>>' },
      maxAttempts: 5,
    });

    const poisonClaim = await claimNextJob({ client, workerId: 'worker-dlq-test', clinicId: 101 });
    assert.equal(poisonClaim.id, poisonJob.id);

    const poisonError = new Error('[POISON_PILL] Fatal buffer overflow detected in XML parser');
    poisonError.isPoisonPill = true;

    assert.equal(isPoisonPill(poisonError).isPoison, true);
    assert.equal(isPoisonPill(poisonError).severity, POISON_SEVERITY.CRITICAL);

    const poisonFailRes = await failJob({
      client,
      jobId: poisonJob.id,
      error: poisonError,
      clinicId: 101,
      autoDlq: true,
      alertDispatcher: mockAlertDispatcher,
    });

    assert.equal(poisonFailRes.status, JOB_STATUS.FAILED);
    assert.equal(poisonFailRes.isPoisonPill, true);
    assert.equal(poisonFailRes.attempts, 1, 'Ядовитая задача должна быть изолирована на первой же попытке!');
    assert.ok(poisonFailRes.dlq);
    assert.equal(poisonFailRes.dlq.failureReason, FAILURE_REASON.POISON_PILL_CRASH);
    assert.equal(poisonFailRes.dlq.poisonSeverity, POISON_SEVERITY.CRITICAL);

    console.log(`   OK: Ядовитая задача мгновенно изолирована на попытке 1 с пометкой CRITICAL`);

    // 4. Проверка SRE-алертов (Zero-Emoji, Локализация, Первопричина, Действие SRE)
    console.log(`4. [${dialect}] Интеграция с SRE-алертами: структура, бейджи [CRITICAL]/[WARNING] и Zero-Emoji`);
    assert.ok(dispatchedAlerts.length >= 2, 'Должно быть отправлено минимум 2 алерта в SRE');

    const criticalAlert = dispatchedAlerts.find((a) => a.severity === 'critical');
    assert.ok(criticalAlert, 'Должен присутствовать критический алерт');
    assert.ok(criticalAlert.name.startsWith('[CRITICAL]'), 'Бейдж алерта обязан быть строго [CRITICAL]');
    assert.ok(criticalAlert.localization.includes('dead-letter-queue.js'));
    assert.ok(criticalAlert.rootCause.includes('POISON_PILL_CRASH'));
    assert.ok(criticalAlert.actionRequired.includes('Backoffice'));

    // Проверка Zero-Emoji: текст алерта не должен содержать emoji
    const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    assert.ok(!emojiRegex.test(criticalAlert.name), 'Имя алерта не должно содержать эмодзи');
    assert.ok(!emojiRegex.test(criticalAlert.message), 'Текст алерта не должен содержать эмодзи');

    console.log(`   OK: SRE-алерты содержат строгие бейджи [CRITICAL], Zero-Emoji и локализацию`);

    // 5. Управление жизненным циклом DLQ: Replay (Повторный запуск)
    console.log(`5. [${dialect}] Replay задачи из DLQ с исправленным payload`);
    const dlqToReplay = poisonFailRes.dlq;
    const replayRes = await replayDeadLetterJob({
      client,
      dlqId: dlqToReplay.id,
      clinicId: 101,
      accountId: 42,
      customPayload: { data: '<valid>safe_xml</valid>' },
    });

    assert.equal(replayRes.success, true);
    assert.ok(replayRes.replayedJob);
    assert.equal(replayRes.replayedJob.status, JOB_STATUS.PENDING);
    assert.equal(replayRes.replayedJob.attempts, 0);
    assert.equal(replayRes.replayedJob.payload.data, '<valid>safe_xml</valid>');

    assert.equal(replayRes.dlqEntry.replayStatus, DLQ_REPLAY_STATUS.REPLAYED);
    assert.equal(replayRes.dlqEntry.replayedJobId, replayRes.replayedJob.id);
    assert.equal(replayRes.dlqEntry.replayedByAccountId, 42);
    assert.ok(replayRes.dlqEntry.replayedAt);

    // Запрет повторного replay уже переигранной задачи
    await assert.rejects(
      async () => {
        await replayDeadLetterJob({
          client,
          dlqId: dlqToReplay.id,
          clinicId: 101,
        });
      },
      /already been replayed/,
      'Повторный replay обязан блокироваться'
    );

    console.log(`   OK: Replay успешно порождает новую чистую задачу в очереди и обновляет DLQ`);

    // 6. Управление жизненным циклом DLQ: Discard (Списание)
    console.log(`6. [${dialect}] Discard (списание) с фиксацией резолюции`);
    const dlqToDiscard = failRes3.dlq;
    const discardRes = await discardDeadLetterJob({
      client,
      dlqId: dlqToDiscard.id,
      clinicId: 101,
      accountId: 42,
      notes: 'Списано SRE: интеграция с биллингом перенесена на новый шлюз',
    });

    assert.equal(discardRes.replayStatus, DLQ_REPLAY_STATUS.DISCARDED);
    assert.equal(discardRes.resolutionNotes, 'Списано SRE: интеграция с биллингом перенесена на новый шлюз');
    assert.equal(discardRes.replayedByAccountId, 42);

    console.log(`   OK: Задача в DLQ успешно списана с сохранением аудиторских заметок`);

    // 7. Circuit Breaker для типов задач (Защита от лавинных падений)
    console.log(`7. [${dialect}] Circuit Breaker: размыкание контура при каскадных сбоях`);
    const circuitBreaker = new JobCircuitBreaker({ threshold: 3, cooldownMs: 100 });

    assert.equal(circuitBreaker.isCircuitOpen(101, 'flaky_api_job'), false);

    // Фиксируем 1-й и 2-й сбои
    circuitBreaker.recordFailure(101, 'flaky_api_job');
    circuitBreaker.recordFailure(101, 'flaky_api_job');
    assert.equal(circuitBreaker.isCircuitOpen(101, 'flaky_api_job'), false);

    // 3-й сбой достигает порога threshold = 3 -> Circuit OPEN
    circuitBreaker.recordFailure(101, 'flaky_api_job');
    assert.equal(circuitBreaker.isCircuitOpen(101, 'flaky_api_job'), true, 'Circuit Breaker обязан разомкнуть контур (OPEN)');

    // Другие типы задач в это время работают штатно
    assert.equal(circuitBreaker.isCircuitOpen(101, 'healthy_job'), false);

    // Ждём истечения cooldown (100 мс) -> переход в HALF_OPEN
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(circuitBreaker.isCircuitOpen(101, 'flaky_api_job'), false, 'После cooldown должен быть разрешён пробный запуск');

    // Успешный запуск сбрасывает Circuit в CLOSED
    circuitBreaker.recordSuccess(101, 'flaky_api_job');
    assert.equal(circuitBreaker.isCircuitOpen(101, 'flaky_api_job'), false);

    console.log(`   OK: Circuit Breaker надёжно изолирует сбойный тип задач и восстанавливается по cooldown`);

    // 8. Изоляция тенантов в DLQ
    console.log(`8. [${dialect}] Изоляция тенантов: клиника 202 не имеет доступа к DLQ клиники 101`);
    const clinic202Job = await enqueueJob({
      client,
      clinicId: 202,
      jobType: 'tenant_test',
      payload: {},
    });
    const dlq202 = await moveToDeadLetterQueue({
      client,
      jobId: clinic202Job.id,
      clinicId: 202,
      failureReason: FAILURE_REASON.MANUAL_ISOLATION,
    });

    // Клиника 101 не видит запись клиники 202
    const crossGet = await getDeadLetterJob({ client, dlqId: dlq202.id, clinicId: 101 });
    assert.equal(crossGet, null, 'Кросс-тенантное чтение DLQ должно возвращать null');

    // Клиника 101 не может выполнить replay записи клиники 202
    await assert.rejects(
      async () => {
        await replayDeadLetterJob({ client, dlqId: dlq202.id, clinicId: 101 });
      },
      /Cross-tenant access forbidden/,
      'Кросс-тенантный replay обязан блокироваться'
    );

    const list101 = await listDeadLetterJobs({ client, clinicId: 101 });
    assert.ok(list101.length > 0);
    assert.ok(list101.every((item) => item.clinicId === 101), 'Список DLQ обязан содержать только задачи своей клиники');

    console.log(`   OK: Потенантная изоляция в Dead Letter Queue строго соблюдена`);

  } finally {
    await client.close();
    if (tempFile && fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {}
    }
  }
}

async function runAllJobQueueDlqSmokeTests() {
  console.log(`=== Запуск тестов D5.3.2: Dead Letter Queue, Poison Pills & SRE Alerts ===`);

  await runJobQueueDlqTestSuiteForDialect(DIALECTS.SQLITE);
  await runJobQueueDlqTestSuiteForDialect(DIALECTS.POSTGRES);

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ DLQ, POISON PILLS И АЛЕРТОВ (D5.3.2) ПРОЙДЕНЫ!     `);
  console.log(`==============================================================\n`);
}

runAllJobQueueDlqSmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.3.2:`, err);
  process.exit(1);
});
