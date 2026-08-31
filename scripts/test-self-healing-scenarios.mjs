import assert from 'assert/strict';

/**
 * End-to-End Test Suite for Heew CRM Self-Healing & Incident Control Center
 * Tests all 4 scenarios (auto-healable & manual) and validates MTTR & Success Rate KPIs.
 */

const BASE_URL = process.env.CRM_TEST_URL || 'http://127.0.0.1:5000';

async function runTests() {
  console.log('--- ЗАПУСК СМОК-ТЕСТОВ АВТОХИЛИНГА И ЦЕНТРА ИНЦИДЕНТОВ ---');

  // 1. Авторизация суперадмина
  console.log('1. Авторизация Super Admin...');
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin@heew.com', password: 'admin123' }),
  });
  assert.equal(loginRes.status, 200, 'Super admin login must succeed');
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  const authHeaders = { 'Content-Type': 'application/json', Cookie: cookie };

  // 2. Тест сценария 1: Блокировка SQLite (Auto-Healable)
  console.log('2. Проверка Сценария 1: Блокировка SQLite -> Автохилинг (WAL TRUNCATE)...');
  const sim1Res = await fetch(`${BASE_URL}/api/admin/incidents/simulate`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      type: 'SQLITE_LOCK_BUSY',
      title: 'Тест 1: Блокировка ядра SQLite (Auto-Heal)',
      severity: 'critical',
      clinicId: 5,
      route: 'POST /api/appointments',
      fileLocation: 'src-server/appointments/appointments.js:142',
      rootCause: 'database is locked: transaction lock acquisition timeout',
      autoHealAction: 'SQLITE_WAL_TRUNCATE',
    }),
  });
  assert.equal(sim1Res.status, 200);
  const sim1Data = await sim1Res.json();
  assert.equal(sim1Data.status, 'auto_healed', 'Status must be auto_healed');
  assert.equal(sim1Data.autoHealSuccess, true);
  assert.ok(sim1Data.durationMs <= 2000, `Auto-heal duration must be <= 2000ms (Actual: ${sim1Data.durationMs}ms)`);
  console.log(`   ✓ Устранено автохилингом за ${sim1Data.durationMs} мс (KPI пройден)`);

  // 3. Тест сценария 2: Зависание очередей DLQ (Auto-Healable)
  console.log('3. Проверка Сценария 2: Зависание DLQ -> Автохилинг (Batch Replay)...');
  const sim2Res = await fetch(`${BASE_URL}/api/admin/incidents/simulate`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      type: 'WEBHOOK_DLQ_OVERFLOW',
      title: 'Тест 2: Зависание очереди DLQ (Auto-Heal)',
      severity: 'warning',
      clinicId: null,
      route: 'POST /api/integrations/mango/webhook',
      fileLocation: 'src-server/telephony/mango-adapter.js:88',
      rootCause: '504 Gateway Timeout from external webhook receiver',
      autoHealAction: 'DLQ_AUTO_RETRY',
    }),
  });
  assert.equal(sim2Res.status, 200);
  const sim2Data = await sim2Res.json();
  assert.equal(sim2Data.status, 'auto_healed');
  console.log(`   ✓ Устранено автохилингом за ${sim2Data.durationMs} мс`);

  // 4. Тест сценария 3: Зависший Mutex (Auto-Healable)
  console.log('4. Проверка Сценария 3: Зависший Mutex -> Автохилинг (Mutex GC)...');
  const sim3Res = await fetch(`${BASE_URL}/api/admin/incidents/simulate`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      type: 'MUTEX_LOCK_TIMEOUT',
      title: 'Тест 3: Зависший Mutex оплаты (Auto-Heal)',
      severity: 'warning',
      clinicId: 12,
      route: 'POST /api/billing/invoices/pay',
      fileLocation: 'src-server/billing/invoices.js:210',
      rootCause: 'Mutex lock held > 30s due to interrupted client payment session',
      autoHealAction: 'MUTEX_AUTO_EVICT',
      details: { lockKey: 'billing:invoice_9410' },
    }),
  });
  assert.equal(sim3Res.status, 200);
  const sim3Data = await sim3Res.json();
  assert.equal(sim3Data.status, 'auto_healed');
  console.log(`   ✓ Устранено автохилингом за ${sim3Data.durationMs} мс`);

  // 5. Тест сценария 4: Фатальный сбой схемы (Non Auto-Healable -> Требует человека)
  console.log('5. Проверка Сценария 4: Фатальный сбой схемы (Требует ручного решения)...');
  const sim4Res = await fetch(`${BASE_URL}/api/admin/incidents/simulate`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      type: 'FATAL_CORRUPTION_TEST',
      title: 'Тест 4: Фатальный сбой парсера (Manual Intervention)',
      severity: 'critical',
      clinicId: 2,
      route: 'POST /api/custom-schema/apply',
      fileLocation: 'src-server/metadata/compiler.js:314',
      rootCause: 'Fatal syntax compilation error in dynamic expression parser',
      autoHealAction: 'NONE_MANUAL_ONLY',
    }),
  });
  assert.equal(sim4Res.status, 200);
  const sim4Data = await sim4Res.json();
  assert.equal(sim4Data.status, 'active', 'Non-auto-healable incident must remain active or failed for engineer');
  console.log(`   ✓ Зарегистрирован сбой #${sim4Data.incidentId} в статусе ACTIVE`);

  // 6. Ручное устранение инцидента 4 инженером (1-Click Remediation)
  console.log('6. Применение ручного регламента инженером (1-Click Remediation)...');
  const remRes = await fetch(`${BASE_URL}/api/admin/incidents/${sim4Data.incidentId}/remediate`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ action: 'kill_switch' }),
  });
  assert.equal(remRes.status, 200);
  const remData = await remRes.json();
  assert.equal(remData.status, 'resolved_manual');
  console.log(`   ✓ Инцидент #${sim4Data.incidentId} успешно устранен инженером (Действие: ${remData.actionResult})`);

  // 7. Проверка KPI аналитики
  console.log('7. Проверка журнала инцидентов и расчета KPI...');
  const listRes = await fetch(`${BASE_URL}/api/admin/incidents`, { headers: authHeaders });
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.ok(listData.items.length >= 4, 'Must contain all 4 test incidents');
  assert.ok(listData.kpi.totalIncidents >= 4);
  assert.ok(listData.kpi.selfHealingSuccessRatePercent >= 70, 'Success rate must be calculated');
  assert.ok(listData.kpi.avgAutoHealDurationMs <= 500, 'Average auto-heal MTTR must be < 500ms');

  console.log('\n--- ИТОГОВЫЕ KPI МЕТРИКИ АВТОХИЛИНГА ---');
  console.log(`• Всего инцидентов в базе: ${listData.kpi.totalIncidents}`);
  console.log(`• Устранено роботом (Auto-Healed): ${listData.kpi.autoHealedCount}`);
  console.log(`• Устранено инженером вручную: ${listData.kpi.manualResolvedCount}`);
  console.log(`• Эффективность автохилинга: ${listData.kpi.selfHealingSuccessRatePercent}%`);
  console.log(`• MTTR Автохилинга: ${listData.kpi.avgAutoHealDurationMs} мс (Цель: < 2000 мс - ВЫПОЛНЕНО)`);
  console.log(`• MTTR Ручного решения: ${(listData.kpi.avgManualResolveDurationMs / 1000).toFixed(1)} сек`);
  console.log('\n✓ ВСЕ СЦЕНАРИИ И ТЕСТЫ АВТОХИЛИНГА УСПЕШНО ПРОЙДЕНЫ!');
}

runTests().catch((err) => {
  console.error('Ошибка смок-тестов:', err);
  process.exit(1);
});
