import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  initializeJobQueueSchema,
  enqueueJob,
  claimNextJob,
  completeJob,
  initializeDeadLetterQueueSchema,
  initializeWorkerLockingSchema,
  initializeJobSchedulerSchema,
  createJobSchedule,
  getJobSchedule,
  listJobSchedules,
  updateJobSchedule,
  deleteJobSchedule,
  computeNextCronRun,
  parseCronExpression,
  checkJobRateLimit,
  tickScheduler,
  MISSED_RUN_POLICY,
} from '../src-server/jobs/job-queue.js';

async function runSchedulerTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Job Scheduler & Concurrency Caps (D5.3.4) [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempFile = null;
  if (dialect === DIALECTS.SQLITE) {
    tempFile = path.join(process.cwd(), `tmp-test-job-scheduler-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    dbPath = tempFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация всех связанных схем
    console.log(`1. [${dialect}] Инициализация схем job_queue, DLQ, worker_heartbeats и job_schedules`);
    await initializeJobQueueSchema(client);
    await initializeDeadLetterQueueSchema(client);
    await initializeWorkerLockingSchema(client);
    await initializeJobSchedulerSchema(client);
    console.log(`   OK: Схемы планировщика успешно созданы`);

    // 2. Cron парсер и расчёт следующего запуска с учётом таймзон
    console.log(`2. [${dialect}] Cron парсер, шорткаты и расчёт интервалов в таймзонах`);
    // Проверка шорткатов
    const dailyParsed = parseCronExpression('@daily');
    assert.equal(dailyParsed.normalizedExpr, '0 0 * * *');

    const hourlyParsed = parseCronExpression('@hourly');
    assert.equal(hourlyParsed.normalizedExpr, '0 * * * *');

    // Расчёт следующего запуска в UTC: 09:00 ежедневно
    const fromUtc = new Date('2026-06-01T08:15:00.000Z');
    const nextUtc = computeNextCronRun('0 9 * * *', fromUtc, 'UTC');
    assert.equal(nextUtc, '2026-06-01T09:00:00.000Z');

    // Расчёт в таймзоне Europe/Moscow (UTC+3): 09:00 MSK = 06:00 UTC
    const fromMsk = new Date('2026-06-01T05:00:00.000Z'); // 08:00 MSK
    const nextMsk = computeNextCronRun('0 9 * * *', fromMsk, 'Europe/Moscow');
    assert.equal(nextMsk, '2026-06-01T06:00:00.000Z', '09:00 MSK обязано соответствовать 06:00 UTC');

    // Шаг */15 минут
    const fromMinute = new Date('2026-06-01T10:02:30.000Z');
    const nextQuarter = computeNextCronRun('*/15 * * * *', fromMinute, 'UTC');
    assert.equal(nextQuarter, '2026-06-01T10:15:00.000Z');

    console.log(`   OK: Timezone-aware парсер корректно вычисляет локальные интервалы`);

    // 3. CRUD операции с расписаниями и изоляция клиник
    console.log(`3. [${dialect}] CRUD расписаний и потенантная изоляция (job_schedules)`);
    const schedule1 = await createJobSchedule({
      client,
      clinicId: 101,
      scheduleName: 'Ежедневная выгрузка отчётов',
      jobType: 'daily_financial_report',
      cronExpression: '0 2 * * *',
      timezone: 'Europe/Moscow',
      payload: { includePayroll: true },
      priority: 60,
      missedRunPolicy: MISSED_RUN_POLICY.RUN_ONCE,
      startDate: new Date('2026-06-01T00:00:00.000Z'),
    });

    assert.ok(schedule1.id);
    assert.equal(schedule1.clinicId, 101);
    assert.equal(schedule1.scheduleName, 'Ежедневная выгрузка отчётов');
    assert.equal(schedule1.jobType, 'daily_financial_report');
    assert.equal(schedule1.isActive, true);
    assert.ok(schedule1.nextRunAt);

    // Получение расписания
    const fetched = await getJobSchedule({ client, scheduleId: schedule1.id, clinicId: 101 });
    assert.equal(fetched.id, schedule1.id);
    assert.deepEqual(fetched.payload, { includePayroll: true });

    // Изоляция: клиника 202 не должна видеть расписание клиники 101
    const alien = await getJobSchedule({ client, scheduleId: schedule1.id, clinicId: 202 });
    assert.equal(alien, null, 'Клиника 202 не имеет доступа к расписаниям клиники 101');

    // Обновление расписания
    const updated = await updateJobSchedule({
      client,
      scheduleId: schedule1.id,
      clinicId: 101,
      priority: 75,
      missedRunPolicy: MISSED_RUN_POLICY.SKIP,
    });
    assert.equal(updated.priority, 75);
    assert.equal(updated.missedRunPolicy, MISSED_RUN_POLICY.SKIP);

    // Список расписаний
    const list101 = await listJobSchedules({ client, clinicId: 101 });
    assert.equal(list101.length, 1);

    const list202 = await listJobSchedules({ client, clinicId: 202 });
    assert.equal(list202.length, 0);

    console.log(`   OK: CRUD расписаний и потенантная изоляция подтверждены`);

    // 4. Политики пропущенных запусков (Missed-Run Policies)
    console.log(`4. [${dialect}] Политики пропущенных запусков: SKIP, RUN_ONCE и CATCH_UP`);

    // 4.1 Тест SKIP
    const skipSched = await createJobSchedule({
      client,
      clinicId: 101,
      scheduleName: 'Пропускаемый опрос внешних шлюзов',
      jobType: 'poll_external_gateway',
      cronExpression: '*/10 * * * *',
      missedRunPolicy: MISSED_RUN_POLICY.SKIP,
      startDate: new Date('2026-06-01T12:00:00.000Z'),
    });

    // Искусственно устанавливаем next_run_at далеко в прошлое (пропущено 3 интервала)
    const isPg = client.dialect === DIALECTS.POSTGRES;
    const backdateSql = isPg
      ? "UPDATE job_schedules SET next_run_at = '2026-06-01T12:00:00.000Z' WHERE id = $1"
      : "UPDATE job_schedules SET next_run_at = '2026-06-01T12:00:00.000Z' WHERE id = ?";
    await client.run(backdateSql, [skipSched.id]);

    // Тик планировщика в 12:35 (спустя 35 минут)
    const tickSkipResult = await tickScheduler({
      client,
      now: new Date('2026-06-01T12:35:00.000Z'),
    });
    // При SKIP не создаётся ни одной задачи
    const skipJobs = tickSkipResult.enqueuedJobs.filter((j) => j.jobType === 'poll_external_gateway');
    assert.equal(skipJobs.length, 0, 'Политика SKIP не должна создавать задачи за пропущенное время');

    const skipAfterTick = await getJobSchedule({ client, scheduleId: skipSched.id, clinicId: 101 });
    assert.equal(skipAfterTick.nextRunAt, '2026-06-01T12:40:00.000Z', 'next_run_at перенесён на ближайший будущий интервал');

    // 4.2 Тест RUN_ONCE
    const runOnceSched = await createJobSchedule({
      client,
      clinicId: 101,
      scheduleName: 'Сводка кассы (однократно)',
      jobType: 'daily_cash_summary',
      cronExpression: '0 21 * * *',
      missedRunPolicy: MISSED_RUN_POLICY.RUN_ONCE,
      startDate: new Date('2026-06-01T20:00:00.000Z'),
    });
    await client.run(backdateSql, [runOnceSched.id]);

    const tickRunOnceResult = await tickScheduler({
      client,
      now: new Date('2026-06-01T23:00:00.000Z'),
    });
    const runOnceJobs = tickRunOnceResult.enqueuedJobs.filter((j) => j.jobType === 'daily_cash_summary');
    assert.equal(runOnceJobs.length, 1, 'Политика RUN_ONCE обязана создать ровно 1 задачу за период простоя');

    // 4.3 Тест CATCH_UP
    const catchUpSched = await createJobSchedule({
      client,
      clinicId: 101,
      scheduleName: 'Почасовая синхронизация остатков',
      jobType: 'hourly_inventory_sync',
      cronExpression: '0 * * * *',
      missedRunPolicy: MISSED_RUN_POLICY.CATCH_UP,
      startDate: new Date('2026-06-01T08:00:00.000Z'),
    });
    // Ставим время на 09:00
    const setPastHourSql = isPg
      ? "UPDATE job_schedules SET next_run_at = '2026-06-01T09:00:00.000Z' WHERE id = $1"
      : "UPDATE job_schedules SET next_run_at = '2026-06-01T09:00:00.000Z' WHERE id = ?";
    await client.run(setPastHourSql, [catchUpSched.id]);

    // Текущее время 11:30 (пропущены 09:00, 10:00, 11:00 -> 3 слота)
    const tickCatchUpResult = await tickScheduler({
      client,
      now: new Date('2026-06-01T11:30:00.000Z'),
    });
    const catchUpJobs = tickCatchUpResult.enqueuedJobs.filter((j) => j.jobType === 'hourly_inventory_sync');
    assert.equal(catchUpJobs.length, 3, 'Политика CATCH_UP обязана создать 3 задачи для всех пропущенных интервалов');

    console.log(`   OK: Все три политики пропущенных запусков (SKIP, RUN_ONCE, CATCH_UP) работают безупречно`);

    // 5. Fair Share Concurrency (Потенантные квоты параллелизма)
    console.log(`5. [${dialect}] Fair Share Concurrency: предотвращение монополизации воркеров одной клиникой`);
    // Клиника 101 ставит 3 задачи
    for (let i = 1; i <= 3; i++) {
      await enqueueJob({
        client,
        clinicId: 101,
        jobType: 'normal_task',
        payload: { item: i },
        priority: 80,
      });
    }

    // Клиника 202 ставит 1 задачу с меньшим приоритетом
    await enqueueJob({
      client,
      clinicId: 202,
      jobType: 'normal_task',
      payload: { item: 'c202' },
      priority: 50,
    });

    const limits = {
      maxPerClinic: 2, // Клиника 101 может выполнять одновременно не более 2 задач
      maxGlobal: 10,
    };

    // Воркер 1 берет задачу (Клиника 101, активных: 1)
    const claim1 = await claimNextJob({ client, workerId: 'w-1', concurrencyLimits: limits });
    assert.equal(claim1.clinicId, 101);

    // Воркер 2 берет задачу (Клиника 101, активных: 2)
    const claim2 = await claimNextJob({ client, workerId: 'w-2', concurrencyLimits: limits });
    assert.equal(claim2.clinicId, 101);

    // Воркер 3 берет задачу:
    // У Клиники 101 лимит исчерпан (2/2), поэтому воркер обязан взять задачу Клиники 202 (Fair Share!)
    const claim3 = await claimNextJob({ client, workerId: 'w-3', concurrencyLimits: limits });
    assert.ok(claim3, 'Воркер 3 должен найти подходящую задачу');
    assert.equal(claim3.clinicId, 202, 'Воркер обязан взять задачу Клиники 202 в обход оставшихся задач Клиники 101');

    // Завершаем активные задачи
    await completeJob({ client, jobId: claim1.id, clinicId: 101 });
    await completeJob({ client, jobId: claim2.id, clinicId: 101 });
    await completeJob({ client, jobId: claim3.id, clinicId: 202 });

    // Теперь, когда слоты Клиники 101 освободились, оставшаяся 3-я задача забирается в работу
    const claimRemaining = await claimNextJob({ client, workerId: 'w-1', concurrencyLimits: limits });
    assert.ok(claimRemaining);
    assert.equal(claimRemaining.clinicId, 101);
    await completeJob({ client, jobId: claimRemaining.id, clinicId: 101 });

    console.log(`   OK: Fair Share распределение гарантирует отсутствие голодания сторонних клиник`);

    // 6. Ограничение параллелизма по типам задач (Per-Job-Type Concurrency Cap)
    console.log(`6. [${dialect}] Per-Job-Type Concurrency Cap: защита от перегрузки тяжёлыми задачами`);
    const typeLimits = {
      maxPerType: {
        heavy_database_dump: 1, // Не более 1 тяжелого дампа одновременно
      },
    };

    // Ставим два дампа и одну быструю задачу
    const dump1 = await enqueueJob({ client, clinicId: 101, jobType: 'heavy_database_dump', payload: {}, priority: 90 });
    await enqueueJob({ client, clinicId: 101, jobType: 'heavy_database_dump', payload: {}, priority: 85 });
    const fast1 = await enqueueJob({ client, clinicId: 101, jobType: 'send_push_notification', payload: {}, priority: 70 });

    // Воркер 1 забирает первый дамп
    const claimDump1 = await claimNextJob({ client, workerId: 'w-1', concurrencyLimits: typeLimits });
    assert.equal(claimDump1.id, dump1.id);
    assert.equal(claimDump1.jobType, 'heavy_database_dump');

    // Воркер 2 пытается взять задачу:
    // Второй дамп блокируется лимитом heavy_database_dump: 1, поэтому воркер берёт send_push_notification!
    const claimFast = await claimNextJob({ client, workerId: 'w-2', concurrencyLimits: typeLimits });
    assert.equal(claimFast.id, fast1.id);
    assert.equal(claimFast.jobType, 'send_push_notification', 'Воркер должен пропустить заблокированный тип задач');

    await completeJob({ client, jobId: claimDump1.id, clinicId: 101 });
    await completeJob({ client, jobId: claimFast.id, clinicId: 101 });

    console.log(`   OK: Per-Job-Type лимиты надёжно изолируют тяжелые вычислительные процессы`);

    // 7. Проверка частоты запусков (Rate Limiting)
    console.log(`7. [${dialect}] Rate Limiting: ограничение частоты создания задач (скользящее окно)`);
    const rateClinicId = 303;
    // Ограничение: максимум 2 задачи в окно 60 секунд
    const check1 = await checkJobRateLimit({ client, clinicId: rateClinicId, windowSeconds: 60, maxJobs: 2 });
    assert.equal(check1.allowed, true);

    await enqueueJob({ client, clinicId: rateClinicId, jobType: 'sms_alert', payload: {} });
    await enqueueJob({ client, clinicId: rateClinicId, jobType: 'sms_alert', payload: {} });

    // Третья попытка в том же окне
    const checkBlocked = await checkJobRateLimit({ client, clinicId: rateClinicId, windowSeconds: 60, maxJobs: 2 });
    assert.equal(checkBlocked.allowed, false, 'Третья задача обязана быть заблокирована лимитом');
    assert.equal(checkBlocked.currentCount, 2);
    assert.ok(checkBlocked.retryAfterSeconds > 0);

    console.log(`   OK: Rate Limiting скользящего окна успешно отрабатывает пороги`);

    // 8. Удаление расписаний
    console.log(`8. [${dialect}] Удаление расписания`);
    const delOk = await deleteJobSchedule({ client, scheduleId: schedule1.id, clinicId: 101 });
    assert.equal(delOk, true);

    const afterDel = await getJobSchedule({ client, scheduleId: schedule1.id, clinicId: 101 });
    assert.equal(afterDel, null);
    console.log(`   OK: Расписание чисто удалено`);

  } finally {
    await client.close();
    if (tempFile && fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {}
    }
  }
}

async function runAllSchedulerSmokeTests() {
  console.log(`=== Запуск тестов D5.3.4: Rate Limits, Concurrency Caps & Cron Schedules ===`);

  await runSchedulerTestSuiteForDialect(DIALECTS.SQLITE);
  await runSchedulerTestSuiteForDialect(DIALECTS.POSTGRES);

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ SCHEDULER И CONCURRENCY (D5.3.4) УСПЕШНО ПРОЙДЕНЫ! `);
  console.log(`==============================================================\n`);
}

runAllSchedulerSmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.3.4:`, err);
  process.exit(1);
});
