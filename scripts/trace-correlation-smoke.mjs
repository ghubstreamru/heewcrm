import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  createTraceContext,
  runWithTrace,
  getTraceContext,
  getCorrelationId,
  getTraceId,
  createChildSpan,
  parseTraceparent,
  formatTraceparent,
} from '../src-server/telemetry/trace-context.js';
import { logger, queryLogs } from '../src-server/telemetry/logger.js';
import {
  initializeTraceCorrelationSchema,
  getTraceTimeline,
} from '../src-server/telemetry/trace-service.js';
import {
  initializeJobQueueSchema,
  initializeDeadLetterQueueSchema,
  enqueueJob,
  moveToDeadLetterQueue,
  FAILURE_REASON,
  POISON_SEVERITY,
} from '../src-server/jobs/job-queue.js';

/**
 * Enterprise Trace Correlation & Distributed Tracing Smoke Test (D5.5.1)
 * Validates AsyncLocalStorage propagation, cross-subsystem trace correlation,
 * database schema persistence, and tenant isolation on SQLite and PostgreSQL.
 */

async function runTraceContextUnitTests() {
  console.log(`\n--- 1. Модульное тестирование TraceContext и AsyncLocalStorage ---`);

  // 1.1 Базовое создание контекста
  const ctx = createTraceContext({
    correlationId: 'corr-test-1234',
    clinicId: 101,
    accountId: 42,
    source: 'http',
    metadata: { route: '/api/v1/patients' },
  });

  assert.equal(ctx.correlationId, 'corr-test-1234');
  assert.equal(ctx.traceId, 'corr-test-1234');
  assert.equal(ctx.clinicId, 101);
  assert.equal(ctx.accountId, 42);
  assert.equal(ctx.source, 'http');
  assert.equal(ctx.metadata.route, '/api/v1/patients');
  assert.ok(ctx.spanId, 'spanId должен быть сгенерирован');
  assert.equal(ctx.parentSpanId, null);
  console.log(`   OK: createTraceContext формирует валидный объект контекста`);

  // 1.2 Асинхронная передача через runWithTrace
  assert.equal(getTraceContext(), null, 'Вне runWithTrace контекст должен быть null');
  assert.equal(getCorrelationId(), null);

  await runWithTrace(ctx, async () => {
    assert.equal(getCorrelationId(), 'corr-test-1234');
    assert.equal(getTraceId(), 'corr-test-1234');
    assert.equal(getTraceContext()?.clinicId, 101);

    // Проверка передачи сквозь Promise и setTimeout
    await new Promise((resolve) => {
      setTimeout(() => {
        assert.equal(getCorrelationId(), 'corr-test-1234');
        assert.equal(getTraceContext()?.accountId, 42);
        resolve();
      }, 10);
    });

    // 1.3 Создание Child Span
    const childSpan = createChildSpan('db_query', { table: 'clients' });
    assert.equal(childSpan.correlationId, 'corr-test-1234');
    assert.equal(childSpan.traceId, 'corr-test-1234');
    assert.equal(childSpan.parentSpanId, ctx.spanId, 'parentSpanId должен указывать на родительский spanId');
    assert.notEqual(childSpan.spanId, ctx.spanId, 'spanId дочернего спана должен быть уникальным');
    assert.equal(childSpan.metadata.table, 'clients');
    assert.equal(childSpan.metadata.spanName, 'db_query');
  });

  assert.equal(getTraceContext(), null, 'После завершения runWithTrace контекст очищен');
  console.log(`   OK: runWithTrace и createChildSpan гарантируют прозрачную асинхронную передачу`);

  // 1.4 Стандарт W3C Traceparent
  const sampleTraceId = '4bf92f3577b34da6a3ce929d0e0e4736';
  const sampleSpanId = '00f067aa0ba902b7';
  const formatted = formatTraceparent(sampleTraceId, sampleSpanId, true);
  assert.equal(formatted, `00-${sampleTraceId}-${sampleSpanId}-01`);

  const parsed = parseTraceparent(formatted);
  assert.ok(parsed);
  assert.equal(parsed.traceId, sampleTraceId);
  assert.equal(parsed.parentSpanId, sampleSpanId);
  assert.equal(parsed.sampled, true);

  assert.equal(parseTraceparent('invalid-header'), null);
  console.log(`   OK: Форматирование и парсинг W3C TraceContext traceparent работают корректно`);

  // 1.5 Интеграция с Structured Logger
  const testCorrLogger = `corr-log-${Date.now()}`;
  await runWithTrace({ correlationId: testCorrLogger, clinicId: 555, source: 'http' }, async () => {
    logger.info('Тестовый HTTP запрос обработан', { http: { path: '/api/test', status: 200 } });
    logger.error('Тестовая ошибка выполнения', { error: new Error('Simulation error') });
  });

  const foundLogs = queryLogs({ clinicId: 555, correlationId: testCorrLogger });
  assert.equal(foundLogs.items.length, 2, 'Оба лога должны иметь прикрепленный correlationId');
  assert.ok(foundLogs.items.every((l) => l.correlationId === testCorrLogger));
  assert.ok(foundLogs.items.some((l) => l.level === 'INFO'));
  assert.ok(foundLogs.items.some((l) => l.level === 'ERROR'));
  console.log(`   OK: Structured Logger автоматически наследует TraceContext без явной передачи аргументов`);
}

async function runTraceSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование сквозного трейсинга D5.5.1 [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempFile = null;
  if (dialect === DIALECTS.SQLITE) {
    tempFile = path.join(process.cwd(), `tmp-test-trace-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    dbPath = tempFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    const isPg = client.dialect === DIALECTS.POSTGRES;
    const idType = isPg ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';

    // 1. Инициализация схем подсистем
    console.log(`1. [${dialect}] Инициализация таблиц audit_log, job_queue, DLQ, workflows, ai_runs`);
    await client.exec(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id ${idType},
        clinic_id INTEGER NOT NULL,
        account_id INTEGER,
        membership_id INTEGER,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id INTEGER,
        payload TEXT DEFAULT '{}',
        correlation_id TEXT DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS workflow_runs (
        id TEXT PRIMARY KEY,
        clinic_id INTEGER NOT NULL,
        workflow_definition_id TEXT NOT NULL,
        workflow_version_id TEXT NOT NULL,
        workflow_version_number INTEGER NOT NULL,
        schema_version INTEGER NOT NULL,
        trigger_type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'queued',
        input_json TEXT NOT NULL DEFAULT '{}',
        context_json TEXT NOT NULL DEFAULT '{}',
        output_json TEXT DEFAULT NULL,
        error_message TEXT DEFAULT NULL,
        correlation_id TEXT NOT NULL,
        idempotency_key TEXT NOT NULL,
        ancestry_json TEXT NOT NULL DEFAULT '[]',
        depth INTEGER NOT NULL DEFAULT 0,
        attempt INTEGER NOT NULL DEFAULT 0,
        next_attempt_at DATETIME DEFAULT NULL,
        start_node_id TEXT DEFAULT NULL,
        started_at DATETIME DEFAULT NULL,
        finished_at DATETIME DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS workflow_run_steps (
        id TEXT PRIMARY KEY,
        clinic_id INTEGER NOT NULL,
        run_id TEXT NOT NULL,
        node_id TEXT NOT NULL,
        node_type TEXT NOT NULL,
        iteration_key TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL,
        input_json TEXT DEFAULT NULL,
        output_json TEXT DEFAULT NULL,
        error_message TEXT DEFAULT NULL,
        idempotency_key TEXT NOT NULL,
        attempt INTEGER NOT NULL DEFAULT 1,
        started_at DATETIME DEFAULT NULL,
        finished_at DATETIME DEFAULT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS ai_runs (
        id TEXT PRIMARY KEY,
        clinic_id INTEGER NOT NULL,
        account_id INTEGER,
        membership_id INTEGER,
        agent_id TEXT,
        model_id TEXT,
        purpose TEXT NOT NULL,
        status TEXT NOT NULL,
        tools_json TEXT NOT NULL DEFAULT '[]',
        input_records_json TEXT NOT NULL DEFAULT '[]',
        sources_json TEXT NOT NULL DEFAULT '[]',
        input_redacted TEXT,
        output_redacted TEXT,
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        cost_micro_usd INTEGER NOT NULL DEFAULT 0,
        credits INTEGER NOT NULL DEFAULT 0,
        correlation_id TEXT NOT NULL,
        error_code TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        finished_at DATETIME
      );
    `);

    await initializeJobQueueSchema(client);
    await initializeDeadLetterQueueSchema(client);
    await initializeTraceCorrelationSchema(client);
    console.log(`   OK: Схемы и индексы correlation_id успешно инициализированы`);

    // 2. Сквозной сценарий: HTTP -> Job -> DLQ -> Workflow -> AI -> Audit
    const testClinicId = 101;
    const testCorrelationId = `corr-chain-${Date.now()}-${dialect}`;

    console.log(`2. [${dialect}] Выполнение сквозной цепочки операций под единым correlationId: ${testCorrelationId}`);

    await runWithTrace({
      correlationId: testCorrelationId,
      clinicId: testClinicId,
      accountId: 77,
      source: 'http',
    }, async () => {
      // 2.1 HTTP Request Log
      logger.info('Входящий HTTP запрос POST /api/workflows/trigger', {
        service: 'crm-backend',
        clinicId: testClinicId,
        correlationId: testCorrelationId,
        durationMs: 45,
        http: { method: 'POST', path: '/api/workflows/trigger', status: 200 },
      });

      // 2.2 Background Job (автоматическое наследование correlation_id из TraceContext)
      const job = await enqueueJob({
        client,
        clinicId: testClinicId,
        jobType: 'process_telemetry',
        payload: { batchSize: 50 },
        priority: 75,
      });

      assert.equal(job.correlationId, testCorrelationId, 'Фоновая задача должна автоматически унаследовать correlationId');

      // 2.3 Перемещение сбойной задачи в DLQ с сохранением correlation_id
      await moveToDeadLetterQueue({
        client,
        jobId: job.id,
        clinicId: testClinicId,
        failureReason: FAILURE_REASON.POISON_PILL,
        errorDetails: 'Simulated poison pill payload error',
        poisonSeverity: POISON_SEVERITY.CRITICAL,
      });

      // 2.4 Workflow Run и Step
      const runId = `wf_run_${Date.now()}`;
      const stepId = `wf_step_${Date.now()}`;
      const insertWfSql = isPg
        ? `INSERT INTO workflow_runs (id, clinic_id, workflow_definition_id, workflow_version_id, workflow_version_number, schema_version, trigger_type, status, correlation_id, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`
        : `INSERT INTO workflow_runs (id, clinic_id, workflow_definition_id, workflow_version_id, workflow_version_number, schema_version, trigger_type, status, correlation_id, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

      await client.run(insertWfSql, [
        runId, testClinicId, 'def_1', 'ver_1', 1, 1, 'record_created', 'running', testCorrelationId, `idem_${runId}`
      ]);

      const insertStepSql = isPg
        ? `INSERT INTO workflow_run_steps (id, clinic_id, run_id, node_id, node_type, status, idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`
        : `INSERT INTO workflow_run_steps (id, clinic_id, run_id, node_id, node_type, status, idempotency_key)
           VALUES (?, ?, ?, ?, ?, ?, ?)`;

      await client.run(insertStepSql, [
        stepId, testClinicId, runId, 'node_ai_summarize', 'ai_action', 'succeeded', `idem_${stepId}`
      ]);

      // 2.5 AI Run
      const aiRunId = `ai_run_${Date.now()}`;
      const insertAiSql = isPg
        ? `INSERT INTO ai_runs (id, clinic_id, account_id, purpose, status, correlation_id, input_tokens, output_tokens, credits)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`
        : `INSERT INTO ai_runs (id, clinic_id, account_id, purpose, status, correlation_id, input_tokens, output_tokens, credits)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;

      await client.run(insertAiSql, [
        aiRunId, testClinicId, 77, 'clinical_summary', 'succeeded', testCorrelationId, 450, 120, 2
      ]);

      // 2.6 Append-Only Audit Log
      const insertAuditSql = isPg
        ? `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, correlation_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`
        : `INSERT INTO audit_log (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, correlation_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;

      await client.run(insertAuditSql, [
        testClinicId, 77, 10, 'workflow.completed', 'workflow_run', 1, JSON.stringify({ runId, status: 'succeeded' }), testCorrelationId
      ]);
    });

    console.log(`   OK: Все 6 подсистем зафиксировали записи с единым correlationId`);

    // 3. Агрегация единого трейса через getTraceTimeline
    console.log(`3. [${dialect}] Проверка агрегации таймлайна (getTraceTimeline)`);
    const timeline = await getTraceTimeline({
      client,
      clinicId: testClinicId,
      correlationId: testCorrelationId,
    });

    assert.equal(timeline.correlationId, testCorrelationId);
    assert.equal(timeline.clinicId, testClinicId);
    assert.ok(timeline.totalEvents >= 6, `Ожидалось >= 6 событий, получено: ${timeline.totalEvents}`);
    assert.ok(timeline.hasErrors, 'hasErrors должен быть true из-за записи DLQ');

    // Проверка списка задействованных подсистем
    const expectedSubsystems = ['http', 'job', 'workflow', 'ai', 'audit'];
    for (const sub of expectedSubsystems) {
      assert.ok(
        timeline.subsystems.includes(sub),
        `Подсистема '${sub}' обязана присутствовать в списке subsystems: ${JSON.stringify(timeline.subsystems)}`
      );
    }

    // Проверка хронологической сортировки событий
    for (let i = 1; i < timeline.events.length; i++) {
      const prevTime = new Date(timeline.events[i - 1].timestamp).getTime();
      const currTime = new Date(timeline.events[i].timestamp).getTime();
      assert.ok(prevTime <= currTime, 'События обязаны быть строго упорядочены по возрастанию времени');
    }
    console.log(`   OK: Таймлайн успешно собран: ${timeline.totalEvents} событий, подсистемы: [${timeline.subsystems.join(', ')}]`);

    // 4. Проверка строгой потенантной изоляции (Tenant Isolation)
    console.log(`4. [${dialect}] Проверка потенантной изоляции (Tenant Isolation)`);
    const foreignTimeline = await getTraceTimeline({
      client,
      clinicId: 202, // Другая клиника
      correlationId: testCorrelationId,
    });

    assert.equal(foreignTimeline.totalEvents, 0, 'Чужая клиника не должна видеть события чужого трейса');
    assert.equal(foreignTimeline.events.length, 0);
    console.log(`   OK: Потенантная изоляция гарантирована (клиника 202 вернула 0 событий)`);

    // 5. Отрицательные сценарии и отсутствие неперехваченных 500
    console.log(`5. [${dialect}] Отрицательные сценарии и валидация входящих параметров`);
    await assert.rejects(
      async () => getTraceTimeline({ client, clinicId: null, correlationId: testCorrelationId }),
      /\[CRITICAL\] Valid clinicId is required/,
      'Запрос без clinicId должен отклоняться с валидационной ошибкой'
    );

    await assert.rejects(
      async () => getTraceTimeline({ client, clinicId: testClinicId, correlationId: '' }),
      /\[CRITICAL\] correlationId must be a non-empty string/,
      'Запрос с пустым correlationId должен отклоняться'
    );

    const emptyTimeline = await getTraceTimeline({
      client,
      clinicId: testClinicId,
      correlationId: 'non-existent-correlation-id',
    });
    assert.equal(emptyTimeline.totalEvents, 0);
    assert.equal(emptyTimeline.hasErrors, false);
    console.log(`   OK: Несуществующий correlationId и невалидные параметры обрабатываются штатно`);

  } finally {
    await client.close();
    if (tempFile && fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {}
    }
  }
}

async function runAllTraceCorrelationSmokeTests() {
  console.log(`=== Запуск тестов D5.5.1: Request/Job/Workflow Trace Correlation ===`);

  await runTraceContextUnitTests();
  await runTraceSuiteForDialect(DIALECTS.SQLITE);
  await runTraceSuiteForDialect(DIALECTS.POSTGRES);

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ ТРЕЙСИНГА И КОРРЕЛЯЦИИ (D5.5.1) УСПЕШНО ПРОЙДЕНЫ! `);
  console.log(`==============================================================\n`);
}

runAllTraceCorrelationSmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.5.1:`, err);
  process.exit(1);
});
