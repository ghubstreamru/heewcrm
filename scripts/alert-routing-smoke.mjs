import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  initializeAlertEngineSchema,
  createAlertFingerprint,
  processAlert,
  acknowledgeAlert,
  resolveAlert,
  checkAlertEscalations,
  getAlertHistory,
  getAlertRulesList,
  ALERT_RUNBOOKS_CATALOG,
  ALERT_RULES,
} from '../src-server/telemetry/alert-engine.js';

/**
 * Enterprise Alert Routing, Deduplication & Runbooks Smoke Test (D5.5.4)
 * Tests multi-tier routing matrix (L1/L2/L3), anti-flapping suppression,
 * window-based deduplication, runbook deep-linking, auto-escalation,
 * and dual-dialect persistence on SQLite and PostgreSQL.
 */

async function runAlertSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Alert Routing & Runbooks D5.5.4 [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempFile = null;
  if (dialect === DIALECTS.SQLITE) {
    tempFile = path.join(process.cwd(), `tmp-test-alert-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    dbPath = tempFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация схем
    console.log(`1. [${dialect}] Инициализация таблиц alert_routing_rules, alert_history, alert_escalations`);
    await initializeAlertEngineSchema(client);

    const rulesData = await getAlertRulesList(client);
    assert.equal(rulesData.rules.length, ALERT_RULES.length, 'Должно быть загружено полное число системных правил');
    assert.ok(rulesData.routingRules.length >= 3, 'Должны быть предзаполнены правила маршрутизации L1, L2, L3');
    assert.equal(rulesData.runbooks.length, Object.keys(ALERT_RUNBOOKS_CATALOG).length, 'Каталог ранбуков должен содержать интерактивные инструкции');
    console.log(`   OK: Схемы созданы, правила и ранбуки инициализированы`);

    // 2. Проверка генерации детерминированных фингерпринтов
    console.log(`2. [${dialect}] Проверка детерминированной генерации фингерпринтов`);
    const fp1 = createAlertFingerprint({ ruleId: 'p95_latency_high', subsystem: 'http', clinicId: 101, resource: '/api/v1' });
    const fp2 = createAlertFingerprint({ ruleId: 'p95_latency_high', subsystem: 'http', clinicId: 101, resource: '/api/v1' });
    const fpDiff = createAlertFingerprint({ ruleId: 'p95_latency_high', subsystem: 'http', clinicId: 202, resource: '/api/v1' });
    assert.equal(fp1, fp2, 'Одинаковые параметры должны давать идентичный фингерпринт');
    assert.notEqual(fp1, fpDiff, 'Разные тенанты должны иметь разные фингерпринты');
    console.log(`   OK: Фингерпринты детерминированы и изолируют тенанты`);

    // 3. Тестирование дедупликации и подавления шторма алертов
    console.log(`3. [${dialect}] Тестирование дедупликации в окне кулдауна (Alert Flood Protection)`);
    const firstAlert = await processAlert(client, {
      ruleId: 'http_error_rate_spike',
      name: 'Всплеск HTTP-ошибок (Error Rate)',
      severity: 'critical',
      category: 'http',
      clinicId: 101,
      resource: '/api/custom-schema/apply',
      message: 'Доля ошибок API достигла 6.2%',
      details: { runbookId: 'runbook-5xx', rootCause: 'Syntax compilation error' },
      cooldownSeconds: 300,
    });
    assert.equal(firstAlert.deduplicated, false);
    assert.equal(firstAlert.occurrenceCount, 1);
    assert.equal(firstAlert.status, 'firing');
    assert.ok(firstAlert.id, 'Первый алерт должен быть сохранен с ID');

    // 9 повторных срабатываний в пределах кулдауна
    for (let i = 2; i <= 10; i++) {
      const dup = await processAlert(client, {
        ruleId: 'http_error_rate_spike',
        name: 'Всплеск HTTP-ошибок (Error Rate)',
        severity: 'critical',
        category: 'http',
        clinicId: 101,
        resource: '/api/custom-schema/apply',
        message: `Доля ошибок API достигла 6.${i}%`,
        details: { runbookId: 'runbook-5xx' },
        cooldownSeconds: 300,
      });
      assert.equal(dup.deduplicated, true, 'Повторный алерт должен быть помечен deduplicated');
      assert.equal(dup.suppressed, true, 'Повторный алерт должен быть подавлен от отправки');
      assert.equal(dup.occurrenceCount, i, `Счетчик повторений должен быть ${i}`);
    }
    console.log(`   OK: 10 срабатываний одного правила свернуты в 1 алерт с occurrence_count = 10`);

    // 4. Проверка привязки к ранбукам и 1-Click диагностике
    console.log(`4. [${dialect}] Проверка привязки к ранбукам и диагностическим командам`);
    assert.ok(firstAlert.runbook, 'Алерт обязан иметь связанный runbook');
    assert.equal(firstAlert.runbook.id, 'runbook-5xx');
    assert.equal(firstAlert.runbook.url, '/backoffice2?tab=wiki&article=runbook-5xx');
    assert.ok(firstAlert.runbook.diagnosticCommand.includes('pm2 logs'), 'Ранбук должен содержать CLI-команду диагностики');
    assert.ok(firstAlert.runbook.remedyLabel, 'Ранбук должен содержать действие устранения');
    console.log(`   OK: Алерт содержит ссылку на ранбук ${firstAlert.runbook.title} и CLI: ${firstAlert.runbook.diagnosticCommand}`);

    // 5. Тестирование многоуровневой маршрутизации (L1, L2, L3)
    console.log(`5. [${dialect}] Тестирование матрицы маршрутизации (L1 Helpdesk, L2 Support, L3 SRE)`);
    // L3 SRE
    assert.equal(firstAlert.route.tier, 'L3');
    assert.ok(firstAlert.route.channels.includes('loop'));
    assert.ok(firstAlert.route.channels.includes('weeek'));

    // L2 Support
    const warnAlert = await processAlert(client, {
      ruleId: 'slow_database_queries',
      name: 'Замедление базы данных (Slow SQL)',
      severity: 'warning',
      category: 'jobs',
      clinicId: 101,
      message: 'Зафиксировано 14 медленных запросов',
      details: { runbookId: 'runbook-sqlite-wal' },
    });
    assert.equal(warnAlert.route.tier, 'L2');
    assert.ok(warnAlert.route.channels.includes('loop'));

    // L1 Helpdesk
    const infoAlert = await processAlert(client, {
      ruleId: 'cash_register_mutex_lock',
      name: 'Кассовый Замок 54-ФЗ (Redis Mutex)',
      severity: 'info',
      category: 'billing',
      clinicId: 101,
      message: 'Чек ожидает снятия блокировки кассы',
      details: { runbookId: 'runbook-billing-cash' },
    });
    assert.equal(infoAlert.route.tier, 'L1');
    console.log(`   OK: Маршрутизация по уровням L1, L2, L3 и каналам корректна`);

    // 6. Проверка жизненного цикла: Acknowledge и Resolve
    console.log(`6. [${dialect}] Тестирование жизненного цикла алерта (Acknowledge & Resolve)`);
    const ackRes = await acknowledgeAlert(client, firstAlert.id, { user: 'sre_duty_engineer@heew.ru' });
    assert.equal(ackRes.success, true);
    assert.equal(ackRes.acknowledgedBy, 'sre_duty_engineer@heew.ru');

    const histAfterAck = await getAlertHistory(client, { clinicId: 101 });
    const updatedAck = histAfterAck.items.find((a) => a.id === firstAlert.id);
    assert.equal(updatedAck.status, 'acknowledged');
    assert.equal(updatedAck.acknowledgedBy, 'sre_duty_engineer@heew.ru');

    const resolveRes = await resolveAlert(client, firstAlert.id, { user: 'sre_duty_engineer@heew.ru' });
    assert.equal(resolveRes.success, true);
    assert.equal(resolveRes.resolvedBy, 'sre_duty_engineer@heew.ru');
    assert.ok(resolveRes.totalOccurrences >= 10);

    const histAfterResolve = await getAlertHistory(client, { clinicId: 101 });
    const updatedResolved = histAfterResolve.items.find((a) => a.id === firstAlert.id);
    assert.equal(updatedResolved.status, 'resolved');
    assert.ok(updatedResolved.resolvedAt);
    console.log(`   OK: Жизненный цикл firing -> acknowledged -> resolved подтвержден с фиксацией оператора`);

    // 7. Проверка автоматической эскалации при таймауте (Auto-Escalation)
    console.log(`7. [${dialect}] Тестирование автоматической эскалации зависших алертов`);
    const oldAlert = await processAlert(client, {
      ruleId: 'queue_dlq_spike',
      name: 'Переполнение Dead Letter Queue (DLQ)',
      severity: 'warning',
      category: 'jobs',
      clinicId: 101,
      message: 'Зависло 7 сообщений в DLQ',
      details: { runbookId: 'runbook-integrations-dlq' },
    });
    assert.equal(oldAlert.route.tier, 'L2');

    // Симулируем старение алерта
    const pastTime = new Date(Date.now() - 20 * 60 * 1000).toISOString();
    const isPg = client.dialect === DIALECTS.POSTGRES;
    if (isPg) {
      await client.run(`UPDATE alert_history SET first_fired_at = $1 WHERE id = $2`, [pastTime, oldAlert.id]);
    } else {
      await client.run(`UPDATE alert_history SET first_fired_at = ? WHERE id = ?`, [pastTime, oldAlert.id]);
    }

    const escalations = await checkAlertEscalations(client, { timeoutMinutes: 15 });
    assert.ok(escalations.some((e) => e.id === oldAlert.id && e.newTier === 'L3'), 'Алерт должен эскалироваться в L3 SRE');
    console.log(`   OK: Неподтвержденный алерт успешно эскалирован L2 -> L3 SRE`);

    // 8. Проверка строгой потенантной изоляции (Tenant Isolation)
    console.log(`8. [${dialect}] Проверка потенантной изоляции (Tenant Isolation)`);
    await processAlert(client, {
      ruleId: 'http_error_rate_spike',
      name: 'Сбой другой клиники',
      severity: 'warning',
      category: 'http',
      clinicId: 202, // чужой тенант
      message: 'Изолированный сбой клиники 202',
      details: { runbookId: 'runbook-5xx' },
    });

    const c101Events = await getAlertHistory(client, { clinicId: 101 });
    assert.ok(c101Events.items.every((a) => a.clinicId === 101), 'Клиника 101 не должна видеть события клиники 202');

    const c202Events = await getAlertHistory(client, { clinicId: 202 });
    assert.ok(c202Events.items.every((a) => a.clinicId === 202), 'Клиника 202 видит только свои алерты');
    console.log(`   OK: Потенантная изоляция алертов строго соблюдена`);

  } finally {
    await client.close();
    if (tempFile && fs.existsSync(tempFile)) {
      try {
        fs.unlinkSync(tempFile);
      } catch {}
    }
  }
}

async function main() {
  console.log('=== Запуск тестов D5.5.4: Alert Routing, Deduplication & Runbooks ===');
  await runAlertSuiteForDialect(DIALECTS.SQLITE);
  await runAlertSuiteForDialect(DIALECTS.POSTGRES);
  console.log('\n==============================================================');
  console.log('  ВСЕ ТЕСТЫ ALERT ROUTING & RUNBOOKS (D5.5.4) УСПЕШНО ПРОЙДЕНЫ!');
  console.log('==============================================================\n');
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка выполнения тестов D5.5.4:', err);
  process.exit(1);
});
