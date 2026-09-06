import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { initializeWorkerLockingSchema, registerWorker, sendWorkerHeartbeat } from '../src-server/jobs/worker-locking.js';
import { initializeBackupRegistrySchema } from '../src-server/backup/backup-service.js';

/**
 * Public Status Page Smoke Test (D5.7)
 * Проверяет контур status.heew.ru: публичные проверки доступности, персистентность
 * status_checks/status_incidents, uptime за окна 24h/7d/30d/90d, bucket-историю
 * и жизненный цикл инцидента (3 подряд сбоя -> active, восстановление -> resolved).
 * Не требует живого CRM-сервера: эндпоинт /api/status/ping имитируется локальным
 * HTTP-сервером, который можно останавливать и перезапускать.
 */

const TEMP_DB = path.join(process.cwd(), `tmp-test-status-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);

function startMockServer(port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.url === '/api/status/ping') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, ts: new Date().toISOString() }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
    });
    server.once('error', reject);
    server.listen(port, () => resolve(server));
  });
}

function listenOnSamePort(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, () => resolve());
  });
}

async function main() {
  console.log('=== Запуск тестов D5.7: Публичная страница статуса (status.heew.ru) ===');

  const client = await createDatabaseClient({ dialect: 'sqlite', connectionString: TEMP_DB, filename: TEMP_DB });

  // Локальный HTTP-сервер, имитирующий /api/status/ping на случайном порту
  const server = await startMockServer(0);
  const port = server.address().port;

  process.env.PORT = String(port);
  process.env.HEEW_STATUS_SELF_URL = `http://127.0.0.1:${port}`;
  process.env.HEEW_REDIS_ENABLED = '0';

  const status = await import('../src-server/status/status-service.js');

  try {
    // 1. Инициализация схемы
    console.log('1. Инициализация status_checks, status_incidents и зависимых таблиц');
    await status.initializeStatusSchema(client);
    await initializeWorkerLockingSchema(client);
    await initializeBackupRegistrySchema(client);
    await registerWorker({ client, workerId: 'platform-worker-test' });
    await sendWorkerHeartbeat({ client, workerId: 'platform-worker-test' });
    console.log('   OK: Схемы созданы, воркер с живым heartbeat зарегистрирован');

    // 2. Идемпотентность повторной инициализации
    console.log('2. Повторная инициализация схемы (идемпотентность)');
    await status.initializeStatusSchema(client);
    await status.initializeStatusSchema(client);
    console.log('   OK: Повторные вызовы не падают');

    // 3. Компоненты публичного статуса
    console.log('3. Состав компонентов');
    const components = status.getStatusComponents();
    assert.ok(components.length >= 4, 'Должно быть минимум 4 компонента (без redis)');
    const codes = components.map((c) => c.code);
    for (const expected of ['web', 'database', 'worker', 'backup']) {
      assert.ok(codes.includes(expected), `Компонент ${expected} должен присутствовать`);
    }
    console.log('   OK: Компоненты web, database, worker, backup объявлены');

    // 4. Полный прогон проверок при работающем HTTP-сервере
    console.log('4. Прогон проверок при работающем /api/status/ping');
    for (let i = 0; i < 8; i++) {
      const results = await status.runAllStatusChecks(client);
      assert.equal(results.length, 4, 'Каждый прогон возвращает 4 результата (без redis)');
    }
    const webRow = await client.get("SELECT status, response_ms FROM status_checks WHERE component = 'web' ORDER BY id DESC LIMIT 1");
    const dbRow = await client.get("SELECT status FROM status_checks WHERE component = 'database' ORDER BY id DESC LIMIT 1");
    const workerRow = await client.get("SELECT status FROM status_checks WHERE component = 'worker' ORDER BY id DESC LIMIT 1");
    assert.equal(webRow.status, 'operational', 'Веб-приложение должно быть operational');
    assert.equal(dbRow.status, 'operational', 'База данных должна быть operational');
    assert.equal(workerRow.status, 'operational', 'Живой heartbeat воркера -> worker operational (без таймзона-сдвига)');
    assert.ok(Number(webRow.response_ms) >= 0, 'Отклик веб-проверки неотрицательный');
    console.log('   OK: web, database и worker operational, отклик записан');

    // 5. Свежая резервная копия -> backup operational
    console.log('5. Проверка резервных копий');
    await client.run(
      "INSERT INTO database_backups (backup_id, tier, status, file_path, plain_checksum_sha256, encrypted_checksum_sha256, created_at) VALUES ('test-bak-1', 'daily', 'completed', '/tmp/bak.enc', 'aa', 'bb', ?)",
      [new Date().toISOString()]
    );
    const backupResult = (await status.runAllStatusChecks(client)).find((r) => r.component === 'backup');
    assert.equal(backupResult.status, 'operational', 'Свежая резервная копия -> operational');
    console.log('   OK: backup operational при свежей копии');

    // 6. Uptime: прямая вставка исторических данных, затем проверка расчёта
    console.log('6. Расчёт uptime за окна 24h / 7d / 30d / 90d');
    await client.run(
      "INSERT INTO status_checks (component, status, response_ms, detail, checked_at) VALUES ('database', 'outage', 5, 'test', ?)",
      [new Date(Date.now() - 2 * 3600 * 1000).toISOString()]
    );
    await client.run(
      "INSERT INTO status_checks (component, status, response_ms, detail, checked_at) VALUES ('database', 'outage', 5, 'test', ?)",
      [new Date(Date.now() - 3 * 3600 * 1000).toISOString()]
    );
    status.invalidateStatusSummaryCache();
    const summary = await status.getStatusSummary(client);
    const dbSummary = summary.components.find((c) => c.code === 'database');

    const dbTotals = await client.get(
      "SELECT SUM(CASE WHEN status IN ('operational','degraded') THEN 1 ELSE 0 END) AS up, COUNT(*) AS total FROM status_checks WHERE component = 'database'"
    );
    const expectedUptime = Number(((Number(dbTotals.up) / Number(dbTotals.total)) * 100).toFixed(2));
    assert.equal(dbSummary.uptime['24h'], expectedUptime, 'Uptime database за 24h совпадает с расчётом из статус-проверок');
    assert.ok(dbSummary.uptime['24h'] > 70, 'Uptime database за 24h выше 70%');
    assert.equal(summary.overall, 'operational', 'Общий статус не должен падать из-за тестовых записей');
    assert.ok('7d' in dbSummary.uptime && '30d' in dbSummary.uptime && '90d' in dbSummary.uptime);
    console.log(`   OK: uptime 24h = ${dbSummary.uptime['24h']}%, окна 7d/30d/90d присутствуют`);

    // 7. Bucket-история за 90 дней
    console.log('7. История доступности (buckets)');
    const history = await status.getStatusHistory(client, { days: 90 });
    assert.equal(history.days, 90, 'Запрошено 90 дней');
    assert.equal(history.buckets.length, 90, 'Возвращено 90 дневных корзин');
    const todayBucket = history.buckets[history.buckets.length - 1];
    assert.equal(todayBucket.components.database, 'outage', 'Сегодняшняя корзина database должна фиксировать сбой');
    assert.equal(todayBucket.components.web, 'operational', 'Сегодняшняя корзина web operational');
    assert.equal(todayBucket.overall, 'outage', 'Общее состояние за сегодня учитывает сбой database');
    const emptyHistory = await status.getStatusHistory(client, { days: 7 });
    assert.equal(emptyHistory.buckets.length, 7, 'История за 7 дней содержит 7 корзин');
    console.log('   OK: корзины и агрегация по дням корректны');

    // 8. Жизненный цикл инцидента: 3 подряд сбоя -> active, восстановление -> resolved
    console.log('8. Жизненный цикл инцидента простоя');
    assert.equal((await status.getActiveIncidents(client)).length, 0, 'До сбоев активных инцидентов нет');

    await new Promise((resolve) => server.close(() => resolve()));

    for (let i = 0; i < 3; i++) {
      await status.runAllStatusChecks(client);
    }
    const activeIncidents = await status.getActiveIncidents(client);
    const webIncident = activeIncidents.find((inc) => inc.component === 'web');
    assert.ok(webIncident, 'После 3 подряд сбоев веб-приложения должен открыться инцидент');
    assert.equal(webIncident.status, 'active', 'Инцидент должен быть активным');
    assert.ok(webIncident.startedAt, 'У инцидента есть время начала');
    console.log('   OK: инцидент открыт после 3 подряд сбоев');

    await listenOnSamePort(server, port);
    await status.runAllStatusChecks(client);
    await status.runAllStatusChecks(client);

    const incidents = await status.getStatusIncidents(client, { limit: 20 });
    const resolvedWeb = incidents.find((inc) => inc.component === 'web');
    assert.ok(resolvedWeb, 'Инцидент web должен сохраниться в истории');
    assert.equal(resolvedWeb.status, 'resolved', 'После восстановления инцидент переходит в resolved');
    assert.ok(resolvedWeb.resolvedAt, 'Зафиксировано время восстановления');
    assert.equal((await status.getActiveIncidents(client)).length, 0, 'Активных инцидентов не осталось');
    console.log('   OK: инцидент закрыт после восстановления, время resolved сохранено');

    // 9. Пустой клиент: безопасные значения без данных и без зависимых подсистем
    console.log('9. Корректность на пустой базе (без данных и без таблиц worker/backup)');
    const emptyClient = await createDatabaseClient({ dialect: 'sqlite', connectionString: ':memory:', filename: ':memory:' });
    await status.initializeStatusSchema(emptyClient);
    const emptyChecks = await status.runAllStatusChecks(emptyClient);
    assert.equal(emptyChecks.length, 4, 'Прогон на пустой базе возвращает 4 компонента (без redis)');
    status.invalidateStatusSummaryCache();
    const emptySummary = await status.getStatusSummary(emptyClient);
    assert.equal(emptySummary.overall, 'operational', 'Пустая база не сообщает о сбое');
    assert.equal(emptySummary.components[0].uptime['24h'], null, 'Без данных uptime отсутствует (null)');
    const emptyWorker = emptySummary.components.find((c) => c.code === 'worker');
    const emptyBackup = emptySummary.components.find((c) => c.code === 'backup');
    assert.equal(emptyWorker.status, 'operational', 'Отсутствующая подсистема worker не является сбоем');
    assert.equal(emptyBackup.status, 'operational', 'Отсутствующая подсистема backup не является сбоем');
    assert.ok(emptyWorker.detail, 'У worker есть пояснение о статусе');
    assert.ok(emptyBackup.detail, 'У backup есть пояснение о статусе');
    const emptyIncidents = await status.getStatusIncidents(emptyClient, { limit: 10 });
    assert.deepEqual(emptyIncidents, [], 'Пустой список инцидентов');
    await emptyClient.close();
    console.log('   OK: пустая база отдаёт нейтральные значения, неактивированные подсистемы не показывают сбой');

    console.log('\n==============================================================');
    console.log('  ВСЕ ТЕСТЫ ПУБЛИЧНОЙ СТРАНИЦЫ СТАТУСА (D5.7) УСПЕШНО ПРОЙДЕНЫ!');
    console.log('==============================================================\n');
  } finally {
    try {
      server.close();
    } catch {}
    await client.close();
    if (fs.existsSync(TEMP_DB)) {
      try {
        fs.unlinkSync(TEMP_DB);
      } catch {}
    }
    try {
      fs.unlinkSync(`${TEMP_DB}-wal`);
    } catch {}
    try {
      fs.unlinkSync(`${TEMP_DB}-shm`);
    } catch {}
  }
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка выполнения тестов D5.7:', err);
  process.exit(1);
});