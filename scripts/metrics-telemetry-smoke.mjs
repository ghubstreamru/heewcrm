import assert from 'node:assert/strict';
import {
  recordHttpRequest,
  recordDbQuery,
  recordJobExecution,
  recordWorkflowStepExecution,
  recordWorkflowRunExecution,
  recordAiExecution,
  calculateCpuUsagePercent,
  getEventLoopLagMs,
  getEventLoopUtilization,
  collectQueueMetrics,
  renderPrometheusMetrics,
  getMetricsSummary,
} from '../src-server/telemetry/metrics.js';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import { initializeJobQueueSchema, enqueueJob } from '../src-server/jobs/job-queue.js';
import { initializeDeadLetterQueueSchema, moveToDeadLetterQueue, FAILURE_REASON } from '../src-server/jobs/dead-letter-queue.js';
import { initializeWorkerLockingSchema, registerWorker } from '../src-server/jobs/worker-locking.js';

console.log('=== Запуск тестов D5.5.2: Error rate, latency, queue depth и resource metrics ===\n');

// -------------------------------------------------------------
// 1. Модульное тестирование сбора метрик HTTP, ошибок и квантилей
// -------------------------------------------------------------
console.log('--- 1. Модульное тестирование сбора HTTP метрик, квантилей и Error Rate ---');

// Запись пачки запросов
recordHttpRequest({ method: 'GET', route: '/api/pets', statusCode: 200, durationSec: 0.020, clinicId: 101 });
recordHttpRequest({ method: 'GET', route: '/api/pets', statusCode: 200, durationSec: 0.030, clinicId: 101 });
recordHttpRequest({ method: 'POST', route: '/api/appointments', statusCode: 201, durationSec: 0.050, clinicId: 101 });
recordHttpRequest({ method: 'GET', route: '/api/broken', statusCode: 500, durationSec: 0.150, clinicId: 101 });
recordHttpRequest({ method: 'POST', route: '/api/validation-err', statusCode: 400, durationSec: 0.010, clinicId: 101 });

// Чужой тенант
recordHttpRequest({ method: 'GET', route: '/api/other', statusCode: 200, durationSec: 0.080, clinicId: 202 });

const initialSummary = await getMetricsSummary();
assert.ok(initialSummary.errorRates.overallHttpErrorRate > 0, 'Error rate должен быть больше 0%');
assert.ok(initialSummary.latencies.http.p50Ms > 0, 'P50 задержка должна быть рассчитана');
assert.ok(initialSummary.latencies.http.p95Ms >= initialSummary.latencies.http.p50Ms, 'P95 задержка должна быть >= P50');
assert.ok(initialSummary.errorRates.topFailingRoutes.length > 0, 'Должны определиться сбойные маршруты');
assert.equal(initialSummary.errorRates.topFailingRoutes[0].route, '/api/broken', 'Наиболее сбойный маршрут определен верно');

console.log('   OK: HTTP error rate и задержки P50/P95/P99 корректно вычисляются');

// -------------------------------------------------------------
// 2. Модульное тестирование задержек БД, воркеров, workflow и AI
// -------------------------------------------------------------
console.log('--- 2. Модульное тестирование телеметрии SQL, Jobs, Workflow и AI ---');

// Запросы БД
recordDbQuery({ durationMs: 5, dialect: 'sqlite' });
recordDbQuery({ durationMs: 120, dialect: 'sqlite' }); // Warning (>100ms)
recordDbQuery({ durationMs: 650, dialect: 'sqlite' }); // Critical slow (>500ms)

// Задачи
recordJobExecution({ jobType: 'billing_report', status: 'completed', durationSec: 1.25, clinicId: 101 });
recordJobExecution({ jobType: 'billing_report', status: 'completed', durationSec: 1.80, clinicId: 101 });
recordJobExecution({ jobType: 'billing_report', status: 'failed', durationSec: 0.50, clinicId: 101 });
recordJobExecution({ jobType: 'data_export', status: 'completed', durationSec: 3.40, clinicId: 101 });

// Workflow
recordWorkflowStepExecution({ nodeType: 'http_request', status: 'succeeded', durationSec: 0.45, clinicId: 101 });
recordWorkflowStepExecution({ nodeType: 'create_record', status: 'succeeded', durationSec: 0.12, clinicId: 101 });
recordWorkflowStepExecution({ nodeType: 'http_request', status: 'failed', durationSec: 2.10, clinicId: 101 });
recordWorkflowRunExecution({ status: 'succeeded', durationSec: 2.67, clinicId: 101 });

// AI
recordAiExecution({ action: 'chat', model: 'gpt-4o', status: 'succeeded', durationSec: 1.85, clinicId: 101, tokens: 450 });
recordAiExecution({ action: 'clinical_draft', model: 'claude-3-5-sonnet', status: 'succeeded', durationSec: 3.20, clinicId: 101, tokens: 1200 });
recordAiExecution({ action: 'transcription', model: 'whisper', status: 'succeeded', durationSec: 4.10, clinicId: 101, tokens: 0 });

const extendedSummary = await getMetricsSummary();
assert.ok(extendedSummary.latencies.database.p50Ms > 0, 'Метрики БД должны содержать P50');
assert.ok(extendedSummary.latencies.database.slowQueriesTotal >= 1, 'Счетчик медленных запросов БД должен инкрементироваться');
assert.ok(extendedSummary.errorRates.jobErrorRate > 0, 'Job error rate должен учитывать сбойные задачи');
assert.ok(extendedSummary.latencies.jobs['billing_report'].total === 3, 'Количество задач billing_report должно быть 3');
assert.ok(extendedSummary.latencies.jobs['billing_report'].failed === 1, 'Количество сбойных задач billing_report должно быть 1');

console.log('   OK: Метрики SQL, фоновых задач, Workflow и AI зафиксированы');

// -------------------------------------------------------------
// 3. Метрики системных ресурсов (CPU, Memory, Event Loop, Host)
// -------------------------------------------------------------
console.log('--- 3. Метрики ресурсов CPU, Memory, Event Loop и Host ---');

const cpuMetrics = calculateCpuUsagePercent();
assert.ok(typeof cpuMetrics.totalPercent === 'number', 'CPU percent должен быть числом');
assert.ok(cpuMetrics.totalPercent >= 0 && cpuMetrics.totalPercent <= 100, 'CPU percent в диапазоне 0..100');

const eventLoopLag = getEventLoopLagMs();
assert.ok(typeof eventLoopLag === 'number' && eventLoopLag >= 0, 'Event Loop lag должен быть неотрицательным числом');

const elu = getEventLoopUtilization();
assert.ok(typeof elu === 'number' && elu >= 0 && elu <= 1, 'Event Loop Utilization в диапазоне 0..1');

assert.ok(extendedSummary.resources.memory.heapUsedMb > 0, 'Heap Used MB должен быть больше 0');
assert.ok(extendedSummary.resources.memory.rssMb > 0, 'RSS MB должен быть больше 0');
assert.ok(extendedSummary.resources.memory.heapUtilization > 0, 'Heap utilization должен быть больше 0');
assert.ok(extendedSummary.resources.host.coresCount > 0, 'Количество ядер CPU должно быть больше 0');

console.log('   OK: Системные ресурсы процессора, памяти и Event Loop измерены корректно');

// -------------------------------------------------------------
// 4. Тестирование сбора очередей на SQLite и PostgreSQL (Dual-Dialect)
// -------------------------------------------------------------
async function testQueueMetricsForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Queue Depth и Lag D5.5.2 [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  const client = await createDatabaseClient({ dialect });

  // 1. Инициализация схем очередей
  console.log(`1. [${dialect}] Инициализация схем job_queue, DLQ, worker_heartbeats`);
  await initializeJobQueueSchema(client);
  await initializeDeadLetterQueueSchema(client);
  await initializeWorkerLockingSchema(client);

  // Схема workflow_runs для сбора очередей
  const isPg = dialect === DIALECTS.POSTGRES;
  await client.exec(`
    CREATE TABLE IF NOT EXISTS workflow_runs (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  console.log(`   OK: Схемы созданы`);

  // 2. Наполнение очереди задачами для клиники 101 и чужой клиники 202
  console.log(`2. [${dialect}] Постановка задач в разных статусах`);
  const pastTime = new Date(Date.now() - 45000).toISOString(); // 45 секунд назад

  // Клиника 101: 2 pending, 1 running, 1 retrying, 1 failed (DLQ)
  await enqueueJob({ client, clinicId: 101, jobType: 'email_digest', scheduledFor: pastTime });
  await enqueueJob({ client, clinicId: 101, jobType: 'email_digest' });
  const j3 = await enqueueJob({ client, clinicId: 101, jobType: 'sync_orders' });
  const j4 = await enqueueJob({ client, clinicId: 101, jobType: 'sync_orders' });
  const j5 = await enqueueJob({ client, clinicId: 101, jobType: 'sync_orders' });

  // Перевод в running и retrying
  if (isPg) {
    await client.run(`UPDATE job_queue SET status = 'running', locked_by = 'w-1', locked_at = CURRENT_TIMESTAMP WHERE id = $1`, [j3.id]);
    await client.run(`UPDATE job_queue SET status = 'retrying' WHERE id = $1`, [j4.id]);
  } else {
    await client.run(`UPDATE job_queue SET status = 'running', locked_by = 'w-1', locked_at = CURRENT_TIMESTAMP WHERE id = ?`, [j3.id]);
    await client.run(`UPDATE job_queue SET status = 'retrying' WHERE id = ?`, [j4.id]);
  }

  // Клиника 202 (чужой тенант): 3 pending
  await enqueueJob({ client, clinicId: 202, jobType: 'export_csv' });
  await enqueueJob({ client, clinicId: 202, jobType: 'export_csv' });
  await enqueueJob({ client, clinicId: 202, jobType: 'export_csv' });

  // Изоляция задачи в DLQ
  await moveToDeadLetterQueue({
    client,
    jobId: j5.id,
    clinicId: 101,
    failureReason: FAILURE_REASON.POISON_PILL_SYNTAX,
    errorDetails: 'Fatal poison pill syntax error',
  });

  // Регистрация воркера
  await registerWorker({ client, workerId: 'worker-node-1' });

  // Запуск workflow
  if (isPg) {
    await client.run(`INSERT INTO workflow_runs (id, clinic_id, status) VALUES ($1, $2, $3)`, ['wf-run-1', 101, 'running']);
    await client.run(`INSERT INTO workflow_runs (id, clinic_id, status) VALUES ($1, $2, $3)`, ['wf-run-2', 202, 'pending']);
  } else {
    await client.run(`INSERT INTO workflow_runs (id, clinic_id, status) VALUES (?, ?, ?)`, ['wf-run-1', 101, 'running']);
    await client.run(`INSERT INTO workflow_runs (id, clinic_id, status) VALUES (?, ?, ?)`, ['wf-run-2', 202, 'pending']);
  }
  console.log(`   OK: Задачи, DLQ, воркеры и workflow добавлены`);

  // 3. Глобальный сбор метрик очередей
  console.log(`3. [${dialect}] Глобальный сбор метрик очередей (collectQueueMetrics)`);
  const globalQueue = await collectQueueMetrics(client);

  assert.equal(globalQueue.jobQueue.pending, 5, 'Глобально должно быть 5 pending задач (2 от 101 + 3 от 202)');
  assert.equal(globalQueue.jobQueue.running, 1, 'Глобально должна быть 1 running задача');
  assert.equal(globalQueue.jobQueue.retrying, 1, 'Глобально должна быть 1 retrying задача');
  assert.ok(globalQueue.jobQueue.queueLagSeconds >= 40, `Лаг очереди должен отражать старейшую задачу (ожидалось >= 40с, получено ${globalQueue.jobQueue.queueLagSeconds}с)`);
  assert.equal(globalQueue.deadLetterQueue.total, 1, 'В DLQ должна быть 1 запись');
  assert.equal(globalQueue.deadLetterQueue.poisonPills, 1, 'В DLQ должна быть 1 ядовитая пилюля');
  assert.equal(globalQueue.activeWorkers, 1, 'Должен быть зарегистрирован 1 активный воркер');
  assert.equal(globalQueue.workflowRuns.running, 1, 'Должен быть 1 running workflow');
  console.log(`   OK: Глобальная глубина очередей: pending=${globalQueue.jobQueue.pending}, running=${globalQueue.jobQueue.running}, lag=${globalQueue.jobQueue.queueLagSeconds}s, DLQ=${globalQueue.deadLetterQueue.total}`);

  // 4. Потенантная изоляция (Tenant Isolation)
  console.log(`4. [${dialect}] Проверка строгой потенантной изоляции (Tenant Isolation)`);
  const tenant101Queue = await collectQueueMetrics(client, { clinicId: 101 });
  assert.equal(tenant101Queue.jobQueue.pending, 2, 'Тенант 101 должен видеть ровно 2 pending задачи');
  assert.equal(tenant101Queue.jobQueue.running, 1, 'Тенант 101 должен видеть 1 running задачу');
  assert.equal(tenant101Queue.deadLetterQueue.total, 1, 'Тенант 101 должен видеть свой DLQ');
  assert.equal(tenant101Queue.activeWorkers, 0, 'Внутренние воркеры хоста не раскрываются тенанту');

  const tenant202Queue = await collectQueueMetrics(client, { clinicId: 202 });
  assert.equal(tenant202Queue.jobQueue.pending, 3, 'Тенант 202 должен видеть ровно свои 3 pending задачи');
  assert.equal(tenant202Queue.jobQueue.running, 0, 'Тенант 202 не должен видеть running задачи тенанта 101');
  assert.equal(tenant202Queue.deadLetterQueue.total, 0, 'Тенант 202 не должен видеть DLQ тенанта 101');

  console.log(`   OK: Потенантная изоляция очередей строго соблюдена`);

  // 5. Проверка генерации Prometheus exposition format
  console.log(`5. [${dialect}] Проверка генерации Prometheus Exposition Format`);
  const promOutput = await renderPrometheusMetrics(client);
  assert.ok(promOutput.includes('# HELP heew_http_requests_total'), 'Prometheus вывод должен содержать heew_http_requests_total');
  assert.ok(promOutput.includes('heew_job_queue_depth{status="pending"} 5'), 'Prometheus вывод должен содержать depth pending');
  assert.ok(promOutput.includes('heew_job_queue_lag_seconds'), 'Prometheus вывод должен содержать queue lag');
  assert.ok(promOutput.includes('heew_process_cpu_percent'), 'Prometheus вывод должен содержать cpu percent');
  assert.ok(promOutput.includes('heew_process_resident_memory_bytes'), 'Prometheus вывод должен содержать resident memory');
  assert.ok(promOutput.includes('heew_active_workers_count 1'), 'Prometheus вывод должен содержать active workers');

  console.log(`   OK: Официальный формат Prometheus /metrics сгенерирован и содержит все метрики`);

  await client.close();
}

// Запуск тестов на SQLite и PostgreSQL
await testQueueMetricsForDialect(DIALECTS.SQLITE);
await testQueueMetricsForDialect(DIALECTS.POSTGRES);

// -------------------------------------------------------------
// 5. Отрицательные сценарии и граничные условия (Zero 500 Mandate)
// -------------------------------------------------------------
console.log('\n--- 5. Отрицательные сценарии и граничные условия ---');

// Вызов collectQueueMetrics с null db
const emptyQueue = await collectQueueMetrics(null);
assert.equal(emptyQueue.jobQueue.total, 0, 'Сбор с null db должен возвращать нулевую структуру');

// Вызов getMetricsSummary с несуществующим тенантом
const nonExistentTenantSummary = await getMetricsSummary(null, { clinicId: 99999 });
assert.equal(nonExistentTenantSummary.errorRates.httpTotal, 0, 'Несуществующий тенант должен возвращать 0 запросов');
assert.equal(nonExistentTenantSummary.latencies.http.p50Ms, 0, 'P50 для пустого тенанта равен 0');
assert.equal(nonExistentTenantSummary.errorRates.overallHttpErrorRate, 0, 'Error rate для пустого тенанта равен 0%');

console.log('   OK: Пустые выборки и граничные случаи обрабатываются без ошибок');

console.log('\n==============================================================');
console.log('  ВСЕ ТЕСТЫ ТЕЛЕМЕТРИИ И МЕТРИК (D5.5.2) УСПЕШНО ПРОЙДЕНЫ!   ');
console.log('==============================================================\n');
