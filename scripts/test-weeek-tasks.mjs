import http from 'http';
import assert from 'assert';

const MOCK_PORT = 6199;
const BASE_URL = 'http://crm.localhost';
const receivedRequests = [];

// 1. Создаем локальный Mock WEEEK Public API сервер
const mockServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });

  req.on('end', () => {
    let parsedBody = null;
    try {
      if (body) parsedBody = JSON.parse(body);
    } catch {}

    receivedRequests.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: parsedBody,
    });

    res.writeHead(200, { 'Content-Type': 'application/json' });

    if (req.url === '/public/v1/ws') {
      res.end(JSON.stringify({
        success: true,
        workspace: { id: 1031324, title: 'Heew' },
      }));
      return;
    }

    if (req.url === '/public/v1/tm/projects') {
      res.end(JSON.stringify({
        success: true,
        projects: [
          { id: 1, name: 'Работа по инцидентам' },
          { id: 2, name: 'Бэклог доработок' },
        ],
      }));
      return;
    }

    if (req.url.startsWith('/public/v1/tm/board-columns')) {
      res.end(JSON.stringify({
        success: true,
        boardColumns: [
          { id: 1, name: 'К работе', boardId: 1 },
          { id: 2, name: 'В работе', boardId: 1 },
          { id: 3, name: 'Готово', boardId: 1 },
          { id: 4, name: '1. Экстренные аварии [CRITICAL]', boardId: 1 },
          { id: 5, name: '3. Очередь Постмортемов', boardId: 1 },
          { id: 6, name: '4. Разработка регрессионных тестов', boardId: 1 },
        ],
      }));
      return;
    }

    if (req.url === '/public/v1/tm/tasks' && req.method === 'POST') {
      // Валидация формата даты WEEEK (d.m.Y)
      if (parsedBody?.day && !/^\d{2}\.\d{2}\.\d{4}$/.test(parsedBody.day)) {
        res.writeHead(422, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: false,
          errors: { day: ['The day does not match the format d.m.Y.'] },
        }));
        return;
      }

      res.end(JSON.stringify({
        success: true,
        task: {
          id: 54321,
          title: parsedBody?.title,
          description: parsedBody?.description,
          day: parsedBody?.day,
          locations: parsedBody?.locations,
        },
      }));
      return;
    }

    res.end(JSON.stringify({ success: true, result: 'ok' }));
  });
});

async function runWeeekTests() {
  await new Promise((resolve) => mockServer.listen(MOCK_PORT, resolve));
  console.log(`=== ЗАПУСК ТЕСТОВ ИНТЕГРАЦИИ WEEEK TASKS & POST-MORTEM ===\n`);

  try {
    console.log(`1. Запуск локального Mock WEEEK API сервера на порту ${MOCK_PORT}...`);
    console.log(`   ✓ Mock WEEEK API запущен`);

    // Динамический импорт модулей
    const {
      saveWeeekConfig,
      testWeeekConnection,
      createPostMortemTask,
      createEmergencyIncidentTask,
      getWeeekProjects,
      getWeeekBoardColumns,
    } = await import('../src-server/telemetry/weeek.js');

    // Фейковый db для прямых тестов модуля
    const fakeSettings = new Map();
    const fakeDb = {
      run: async (query, params = []) => {
        if (query.includes('INSERT INTO platform_settings')) {
          fakeSettings.set(params[0], params[1]);
        }
      },
      all: async () => [],
    };

    console.log('\n2. Проверка сохранения конфигурации WEEEK в БД...');
    const saved = await saveWeeekConfig(fakeDb, {
      apiKey: 'test-weeek-token-12345678',
      apiUrl: `http://127.0.0.1:${MOCK_PORT}/public/v1`,
      projectId: '1',
      boardId: '1',
      boardColumnId: '4',
      emergencyColumnId: '4',
      postMortemColumnId: '5',
      autoPostMortem: true,
      autoCriticalTask: true,
    });

    assert.strictEqual(saved.configured, true);
    assert.strictEqual(saved.projectId, '1');
    assert.strictEqual(saved.emergencyColumnId, '4');
    assert.strictEqual(saved.postMortemColumnId, '5');
    console.log('   ✓ Конфигурация WEEEK успешно сохранена');

    console.log('\n3. Проверка получения списка проектов и колонок WEEEK...');
    const projects = await getWeeekProjects();
    assert.strictEqual(projects.length, 2);
    assert.strictEqual(projects[0].name, 'Работа по инцидентам');

    const columns = await getWeeekBoardColumns(1);
    assert.strictEqual(columns.length, 6);
    assert.strictEqual(columns[3].name, '1. Экстренные аварии [CRITICAL]');
    assert.strictEqual(columns[4].name, '3. Очередь Постмортемов');
    console.log('   ✓ Список проектов и колонок успешно получен из WEEEK API');

    console.log('\n4. Проверка создания тестовой задачи (Test Connection Task)...');
    const testTaskRes = await testWeeekConnection();
    assert.strictEqual(testTaskRes.success, true);
    assert.strictEqual(testTaskRes.taskId, 54321);
    console.log('   ✓ Тестовая задача создана в WEEEK с датой d.m.Y');

    console.log('\n5. Проверка создания задачи SRE-Постмортема при резолюции инцидента...');
    const incidentMock = {
      id: 'INC-2026-0831-019',
      incident_id: 'INC-2026-0831-019',
      title: 'Всплеск HTTP-ошибок (Error Rate)',
      severity: 'critical',
      clinic_id: 1,
      route: 'POST /api/custom-schema/apply',
      file_location: 'src-server/metadata/compiler.js:314',
      root_cause: 'Некорректный синтаксис формулы в конструкторе полей',
      effective_auto_heal_action: 'Включен No-Code Safe Fallback Mode',
    };

    const resolutionMock = {
      durationMs: 45000,
      postMortemNotes: 'Скорректирован валидатор AST выражений',
      resolvedBy: 'Lead SRE Engineer',
    };

    const postMortemRes = await createPostMortemTask(incidentMock, resolutionMock);
    assert.strictEqual(postMortemRes.success, true);
    assert.strictEqual(postMortemRes.taskId, 54321);

    const lastReq = receivedRequests[receivedRequests.length - 1];
    assert.strictEqual(lastReq.headers.authorization, 'Bearer test-weeek-token-12345678');
    assert.ok(lastReq.body.title.includes('[SRE-POSTMORTEM] #INC-2026-0831-019'));
    assert.ok(lastReq.body.description.includes('ОТЧЕТ ПОСТМОРТЕМА SRE / HEEW CRM'));
    assert.ok(lastReq.body.description.includes('ЧЕК-ЛИСТ КАЧЕСТВА И ДОРАБОТОК:'));
    assert.ok(lastReq.body.description.includes('Написать регрессионный E2E/Unit тест'));
    assert.strictEqual(lastReq.body.locations[0].projectId, 1);
    assert.strictEqual(lastReq.body.locations[0].boardColumnId, 5, 'Post-Mortem must land in column 5');
    assert.ok(/^\d{2}\.\d{2}\.\d{4}$/.test(lastReq.body.day), 'Day must be formatted as d.m.Y');
    console.log('   ✓ Задача постмортема создана в колонке "3. Очередь Постмортемов" (ID 5) с дедлайном +3 дня');

    console.log('\n6. Проверка создания срочной задачи при аварии [CRITICAL]...');
    const emergencyRes = await createEmergencyIncidentTask(incidentMock);
    assert.strictEqual(emergencyRes.success, true);
    assert.strictEqual(emergencyRes.taskId, 54321);

    const emergencyReq = receivedRequests[receivedRequests.length - 1];
    assert.ok(emergencyReq.body.title.includes('[CRITICAL-SRE] Срочное реагирование: #INC-2026-0831-019'));
    assert.ok(emergencyReq.body.description.includes('ВНИМАНИЕ! КРИТИЧЕСКИЙ СБОЙ ТРЕБУЕТ РЕАГИРОВАНИЯ'));
    assert.strictEqual(emergencyReq.body.locations[0].boardColumnId, 4, 'Emergency task must land in column 4');
    assert.ok(/^\d{2}\.\d{2}\.\d{4}$/.test(emergencyReq.body.day), 'Day must be formatted as d.m.Y');
    console.log('   ✓ Срочная задача создана в колонке "1. Экстренные аварии [CRITICAL]" (ID 4)');

    console.log('\n7. Проверка соблюдения стандарта Zero-Emoji во всех задачах WEEEK...');
    for (const req of receivedRequests) {
      if (req.body?.title) {
        assert.ok(!/[\u{1F300}-\u{1F9FF}]/u.test(req.body.title), 'Title must not contain emoji');
      }
      if (req.body?.description) {
        assert.ok(!/[\u{1F300}-\u{1F9FF}]/u.test(req.body.description), 'Description must not contain emoji');
      }
    }
    console.log('   ✓ Строгий стандарт Zero-Emoji полностью соблюден');

    console.log('\n8. Проверка API Super Admin Backoffice (/api/admin/integrations/weeek/*)...');
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin@heew.com', password: 'admin123' }),
    });
    assert.strictEqual(loginRes.status, 200);
    const cookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
    const authHeaders = { 'Content-Type': 'application/json', Cookie: cookie };

    const saveApiRes = await fetch(`${BASE_URL}/api/admin/integrations/weeek/config`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        apiKey: 'test-weeek-token-placeholder',
        apiUrl: `http://127.0.0.1:${MOCK_PORT}/public/v1`,
        projectId: '1',
        boardId: '1',
        emergencyColumnId: '4',
        postMortemColumnId: '5',
        autoPostMortem: true,
        autoCriticalTask: true,
      }),
    });
    assert.strictEqual(saveApiRes.status, 200, 'Saving WEEEK config via API must succeed');

    const getApiRes = await fetch(`${BASE_URL}/api/admin/integrations/weeek/config`, {
      headers: authHeaders,
    });
    assert.strictEqual(getApiRes.status, 200);
    const weeekData = await getApiRes.json();
    assert.strictEqual(weeekData.configured, true, 'WEEEK must be reported as configured');

    const getColumnsApiRes = await fetch(`${BASE_URL}/api/admin/integrations/weeek/board-columns?boardId=1`, {
      headers: authHeaders,
    });
    assert.strictEqual(getColumnsApiRes.status, 200);
    const colsData = await getColumnsApiRes.json();
    assert.strictEqual(colsData.columns.length, 6);
    console.log('   ✓ API бэкенда корректно сохраняет и отдает конфигурацию WEEEK и колонки доски');

    console.log(`\n=== ВСЕ ПРОВЕРКИ ИНТЕГРАЦИИ WEEEK ПРОЙДЕНЫ УСПЕШНО (100%) ===\n`);
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
}

runWeeekTests().catch((err) => {
  console.error('\n❌ ТЕСТ WEEEK ПРЕРВАН С ОШИБКОЙ:', err);
  process.exit(1);
});
