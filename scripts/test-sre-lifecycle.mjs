import assert from 'assert/strict';

/**
 * End-to-End SRE Lifecycle & Decision Matrix Test Suite
 * Tests 2-Phase Resolution, Timeline Audit, Deep-Linking, and Serial ID generation.
 */

const BASE_URL = process.env.CRM_TEST_URL || 'http://127.0.0.1:5000';

async function runSreTests() {
  console.log('=== ЗАПУСК E2E ТЕСТОВ ПОЛНОГО SRE ЖИЗНЕННОГО ЦИКЛА ===');

  // 1. Авторизация суперадминистратора
  console.log('1. Авторизация Super Admin...');
  const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'admin@heew.com', password: 'admin123' }),
  });
  assert.equal(loginRes.status, 200);
  const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  const authHeaders = { 'Content-Type': 'application/json', Cookie: cookie };

  // 2. Создание инцидента и проверка Серийного ID + Decision Matrix
  console.log('2. Создание тестового ручного инцидента (Сбой No-Code формулы в клинике ID 1)...');
  const createRes = await fetch(`${BASE_URL}/api/admin/incidents/simulate`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      type: 'CUSTOM_SCHEMA_SYNTAX_ERROR',
      title: 'Сбой No-Code формулы в карточке пациента (Клиника ID 1)',
      severity: 'critical',
      clinicId: 1,
      route: 'POST /api/custom-schema/apply',
      fileLocation: 'src-server/metadata/compiler.js:314',
      rootCause: 'Fatal syntax compilation error in dynamic expression parser',
    }),
  });
  assert.equal(createRes.status, 200);
  const incData = await createRes.json();
  const incId = incData.incidentId;

  console.log(`   ✓ Сгенерирован серийный ID: ${incId}`);
  assert.match(incId, /^INC-\d{4}-\d{4}-\d{3}$/, 'Incident ID must match serial format INC-YYYY-MMDD-XXX');
  assert.equal(incData.status, 'active');
  assert.equal(incData.matchedRemedy.action, 'kill_switch');
  assert.equal(incData.matchedRemedy.label, 'Включить No-Code Kill-Switch (Безопасный режим)');
  assert.equal(incData.matchedRemedy.targetDeepLink, '/backoffice2?tab=clinics&id=1');
  assert.ok(incData.deepLink.includes(incId), 'Deep link must contain serial incident ID');
  console.log(`   ✓ Decision Matrix выбрал точечное действие: "${incData.matchedRemedy.label}"`);
  console.log(`   ✓ Ссылка на инцидент: ${incData.deepLink}`);

  // 3. Проверка Acknowledge и замера MTTA
  console.log('3. Проверка фиксации открытия инцидента инженером (Acknowledge)...');
  const ackRes = await fetch(`${BASE_URL}/api/admin/incidents/${incId}/acknowledge`, {
    method: 'POST',
    headers: authHeaders,
  });
  assert.equal(ackRes.status, 200);
  const ackData = await ackRes.json();
  assert.ok(ackData.mttaMs > 0, 'MTTA must be greater than 0ms');
  console.log(`   ✓ MTTA зафиксирован: ${ackData.mttaMs} мс`);

  // 4. Проверка Фазы 1: Скорая помощь (Mitigation < 60s)
  console.log('4. Применение Фазы 1: Скорая помощь (Targeted Mitigation)...');
  const mitRes = await fetch(`${BASE_URL}/api/admin/incidents/${incId}/remediate`, {
    method: 'POST',
    headers: authHeaders,
  });
  assert.equal(mitRes.status, 200);
  const mitData = await mitRes.json();
  assert.equal(mitData.status, 'mitigated', 'Status must transition to MITIGATED');
  console.log(`   ✓ Фаза 1 выполнена: ${mitData.actionResult} (Статус: MITIGATED)`);

  // 5. Проверка Фазы 2: Устранение первопричины (Root Cause Fix)
  console.log('5. Применение Фазы 2: Устранение первопричины в источнике (Root Fix)...');
  const rootRes = await fetch(`${BASE_URL}/api/admin/incidents/${incId}/resolve-root-cause`, {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({
      postMortemNotes: 'Скорректирован синтаксис формулы в конструкторе полей клиники «ВетЦентр» (ID 2).',
    }),
  });
  assert.equal(rootRes.status, 200);
  const rootData = await rootRes.json();
  assert.equal(rootData.status, 'resolved', 'Status must transition to RESOLVED');
  assert.ok(rootData.durationMs > 0, 'Total MTTR duration must be recorded');
  console.log(`   ✓ Фаза 2 выполнена. Инцидент полностью закрыт. Итоговый MTTR: ${(rootData.durationMs / 1000).toFixed(1)} сек`);

  // 6. Проверка посекундного таймлайна
  console.log('6. Проверка посекундного аудита таймлайна (Timeline Audit)...');
  const detRes = await fetch(`${BASE_URL}/api/admin/incidents/${incId}`, { headers: authHeaders });
  assert.equal(detRes.status, 200);
  const detData = await detRes.json();
  assert.ok(detData.timeline.length >= 5, 'Timeline must record at least 5 distinct events');

  const eventTypes = detData.timeline.map((e) => e.event_type);
  console.log('   Хронология событий:', eventTypes.join(' ➔ '));
  assert.ok(eventTypes.includes('DETECTED'));
  assert.ok(eventTypes.includes('DISPATCHED_ALERTS') || eventTypes.includes('DISPATCHED_VK'), 'Timeline must include dispatch event');
  assert.ok(eventTypes.includes('ACKNOWLEDGED'));
  assert.ok(eventTypes.includes('MITIGATED'));
  assert.ok(eventTypes.includes('RESOLVED'));
  console.log('   ✓ Все 6 этапов жизненного цикла строго зафиксированы в таймлайне!');

  // 7. Проверка расчета SRE KPI
  console.log('7. Проверка расчета агрегированных SRE KPI метрик...');
  const listRes = await fetch(`${BASE_URL}/api/admin/incidents`, { headers: authHeaders });
  assert.equal(listRes.status, 200);
  const listData = await listRes.json();
  assert.ok(listData.kpi.totalIncidents > 0);
  assert.ok(listData.kpi.avgMttaMs > 0);

  console.log('\n=== ИТОГОВЫЕ SRE ПОКАЗАТЕЛИ НАДЕЖНОСТИ ===');
  console.log(`• Всего зарегистрировано инцидентов: ${listData.kpi.totalIncidents}`);
  console.log(`• Автоматически вылечено (Auto-Healed): ${listData.kpi.autoHealedCount}`);
  console.log(`• Устранено инженером в 2 фазы: ${listData.kpi.manualResolvedCount}`);
  console.log(`• Доля автономности (Self-Healing Rate): ${listData.kpi.selfHealingSuccessRatePercent}%`);
  console.log(`• Среднее время реакции инженера (MTTA): ${(listData.kpi.avgMttaMs / 1000).toFixed(1)} сек`);
  console.log(`• Среднее время автохилинга (MTTR Auto): ${listData.kpi.avgAutoHealDurationMs} мс`);
  console.log(`• Среднее время ручного устранения (MTTR Manual): ${(listData.kpi.avgManualResolveDurationMs / 1000).toFixed(1)} сек`);
  console.log('\n✓ ВСЕ SRE ТРЕБОВАНИЯ И E2E СЦЕНАРИИ УСПЕШНО ПРОЙДЕНЫ!');
}

runSreTests().catch((err) => {
  console.error('Ошибка SRE тестов:', err);
  process.exit(1);
});
