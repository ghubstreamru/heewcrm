import assert from 'assert/strict';
import http from 'http';
import { dispatchAlertMultiChannel, saveAlertChannelsConfig } from '../src-server/telemetry/alerts.js';

const BASE_URL = process.env.CRM_TEST_URL || 'http://127.0.0.1:5000';

async function runLoopAlertTests() {
  console.log('=== ЗАПУСК ТЕСТОВ ИНТЕГРАЦИИ LOOP.RU WEBHOOK ===\n');

  // 1. Создание локального Mock Loop Webhook Receiver
  console.log('1. Запуск локального Mock Loop.ru Webhook сервера...');
  let lastReceivedPayload = null;

  const mockServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        lastReceivedPayload = JSON.parse(body);
      } catch {
        lastReceivedPayload = body;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    });
  });

  await new Promise((resolve) => mockServer.listen(6198, '127.0.0.1', resolve));
  const webhookUrl = 'http://127.0.0.1:6198/hooks/loop-sre-webhook';
  console.log(`   ✓ Mock Loop Webhook запущен на ${webhookUrl}\n`);

  try {
    // 2. Настройка каналов алертов в хранилище
    console.log('2. Проверка сохранения конфигурации Loop в БД...');
    const fakeDb = {
      run: async () => {},
      all: async () => [],
    };
    await saveAlertChannelsConfig(fakeDb, {
      loopWebhookUrl: webhookUrl,
      loopChannel: '#sre-alerts',
      loopUsername: 'Heew SRE Alert Bot',
    });
    console.log('   ✓ Конфигурация Loop успешно сохранена\n');

    // 3. Проверка диспетчеризации критического инцидента в Loop
    console.log('3. Проверка отправки критического алерта в Loop (https://loop.ru)...');
    const testIncident = {
      ruleId: 'http_error_rate_spike',
      name: 'Всплеск HTTP-ошибок (Error Rate)',
      severity: 'critical',
      message: 'Доля ошибок API достигла 4.8%',
      localization: 'POST /api/custom-schema/apply (src-server/metadata/compiler.js:314)',
      rootCause: 'Dynamic formula syntax compilation error',
      actionRequired: 'Включить No-Code Kill-Switch (Безопасный режим)',
      deepLink: 'http://crm.localhost/backoffice2?tab=incidents&id=INC-2026-0831-019',
      startedAt: new Date().toISOString(),
    };

    const results = await dispatchAlertMultiChannel(testIncident);
    const loopResult = results.find((r) => r.channel === 'loop');

    assert.ok(loopResult, 'Loop channel must be included in dispatch results');
    assert.equal(loopResult.success, true, 'Loop dispatch must succeed');

    // Проверка структуры сообщения Loop
    assert.ok(lastReceivedPayload, 'Payload must be received by webhook');
    assert.equal(lastReceivedPayload.username, 'Heew SRE Alert Bot');
    assert.equal(lastReceivedPayload.channel, '#sre-alerts');
    assert.ok(Array.isArray(lastReceivedPayload.attachments), 'Payload must contain attachments array');

    const att = lastReceivedPayload.attachments[0];
    assert.equal(att.color, '#dc2626', 'Critical alert attachment must have #dc2626 red color');
    assert.ok(att.title.includes('[CRITICAL]'), 'Title must contain [CRITICAL]');
    assert.ok(att.fields.some((f) => f.title === 'Локализация сбоя' && f.value.includes('POST /api/custom-schema/apply')), 'Must contain localization field');
    assert.ok(att.fields.some((f) => f.title === 'Первопричина' && f.value === 'Dynamic formula syntax compilation error'), 'Must contain rootCause field');
    assert.ok(att.fields.some((f) => f.title === 'Действие SRE' && f.value === 'Включить No-Code Kill-Switch (Безопасный режим)'), 'Must contain actionRequired field');
    assert.ok(att.actions.some((a) => a.text === '[Открыть инцидент в Backoffice]' && a.url.includes('INC-2026-0831-019')), 'Must contain interactive Backoffice action button');

    // Проверка строгого Zero-Emoji стандарта
    const emojiRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
    assert.equal(emojiRegex.test(lastReceivedPayload.text || ''), false, 'Loop plain text must be Zero-Emoji compliant');
    assert.equal(emojiRegex.test(att.title), false, 'Attachment title must be Zero-Emoji compliant');
    assert.equal(emojiRegex.test(att.text), false, 'Attachment text must be Zero-Emoji compliant');
    console.log('   ✓ Алерт доставлен в Loop с форматированными полями, кнопкой и Zero-Emoji стандартом\n');

    // 4. Проверка через API Super Admin Backoffice
    console.log('4. Проверка сохранения настроек через API Super Admin...');
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin@heew.com', password: 'admin123' }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    const authHeaders = { 'Content-Type': 'application/json', Cookie: cookie };

    const saveApiRes = await fetch(`${BASE_URL}/api/admin/telemetry/alerts/config`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        loopWebhookUrl: webhookUrl,
        loopChannel: '#sre-alerts',
        loopUsername: 'Heew SRE Alert Bot',
      }),
    });
    assert.equal(saveApiRes.status, 200, 'Saving alert config via API must succeed');

    const getApiRes = await fetch(`${BASE_URL}/api/admin/telemetry/alerts`, {
      headers: authHeaders,
    });
    assert.equal(getApiRes.status, 200);
    const alertsData = await getApiRes.json();
    assert.equal(alertsData.channels.loopConfigured, true, 'Loop channel must be reported as configured');
    console.log('   ✓ API бэкенда корректно отдает статус готовности Loop-канала\n');

    // 5. Проверка отправки тестового алерта (Test Ping)
    console.log('5. Проверка отправки тестового алерта (Test Ping)...');
    const testPingRes = await fetch(`${BASE_URL}/api/admin/telemetry/alerts/test`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(testPingRes.status, 200, 'Test ping endpoint must return 200');
    console.log('   ✓ Тестовый сигнал успешно прошел через Super Admin API в Loop\n');

    console.log('=== ВСЕ ПРОВЕРКИ ИНТЕГРАЦИИ LOOP.RU ПРОЙДЕНЫ УСПЕШНО (100%) ===');
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
}

runLoopAlertTests().catch((err) => {
  console.error('\n❌ ТЕСТ ПРЕРВАН С ОШИБКОЙ:', err);
  process.exit(1);
});
