import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  initializeBackupRegistrySchema,
  createEncryptedBackup,
} from '../src-server/backup/backup-service.js';
import { initializeRestoreVerificationSchema } from '../src-server/backup/restore-service.js';
import {
  initializeDrDrillsSchema,
  calculateCurrentRpo,
  executeDisasterRecoveryDrill,
  listDrDrills,
  getDrDrillDetails,
  DRILL_STATUS,
} from '../src-server/backup/dr-drill-service.js';

process.env.HEEW_BACKUP_ENCRYPTION_KEY = 'test_secret_master_key_for_dr_drills_suite_32b_len';

async function runDrDrillTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование RPO/RTO и DR-учений (D5.4.3) [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempDbFile = null;
  const testDir = path.join(process.cwd(), `tmp-test-dr-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  fs.mkdirSync(testDir, { recursive: true });

  if (dialect === DIALECTS.SQLITE) {
    tempDbFile = path.join(testDir, 'source.db');
    dbPath = tempDbFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация всех схем: бэкапы, верификации, журнал учений
    console.log(`1. [${dialect}] Инициализация схем database_backups, restore_verifications, dr_drills_log`);
    await initializeBackupRegistrySchema(client);
    await initializeRestoreVerificationSchema(client);
    await initializeDrDrillsSchema(client);

    const isPg = dialect === DIALECTS.POSTGRES;
    if (isPg) {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS test_medical_records (id SERIAL PRIMARY KEY, clinic_id INTEGER, diagnosis TEXT);
      `);
      await client.run('INSERT INTO test_medical_records (clinic_id, diagnosis) VALUES ($1, $2)', [101, 'Отит']);
      await client.run('INSERT INTO test_medical_records (clinic_id, diagnosis) VALUES ($1, $2)', [202, 'Вакцинация']);
    } else {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS test_medical_records (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, diagnosis TEXT);
      `);
      await client.run('INSERT INTO test_medical_records (clinic_id, diagnosis) VALUES (?, ?)', [101, 'Отит']);
      await client.run('INSERT INTO test_medical_records (clinic_id, diagnosis) VALUES (?, ?)', [202, 'Вакцинация']);
    }
    console.log(`   OK: Схемы созданы, тестовые клинические записи добавлены`);

    // 2. Расчет RPO до создания бэкапов
    console.log(`2. [${dialect}] Проверка расчета RPO при отсутствии валидных копий`);
    const initialRpo = await calculateCurrentRpo({ client });
    assert.equal(initialRpo.hasValidBackup, false);
    assert.equal(initialRpo.currentRpoSeconds, Infinity);
    console.log(`   OK: Отсутствие копий корректно сигнализирует hasValidBackup = false и RPO = Infinity`);

    // 3. Создание шифрованного бэкапа и проверка RPO
    console.log(`3. [${dialect}] Создание шифрованного бэкапа и расчёт фактического RPO`);
    const backupRes = await createEncryptedBackup({
      client,
      backupDir: testDir,
      sourceFilePath: tempDbFile,
    });
    assert.ok(backupRes.backupId);

    const updatedRpo = await calculateCurrentRpo({ client });
    assert.equal(updatedRpo.hasValidBackup, true);
    assert.equal(updatedRpo.backupId, backupRes.backupId);
    assert.ok(updatedRpo.currentRpoSeconds >= 0 && updatedRpo.currentRpoSeconds <= 5);
    console.log(`   OK: Фактический RPO рассчитан: ${updatedRpo.currentRpoSeconds} секунд от последнего бэкапа`);

    // Подготовка перехватчика SRE алертов
    const dispatchedAlerts = [];
    const mockAlertDispatcher = async (alert) => {
      dispatchedAlerts.push(alert);
    };

    // 4. Сценарий А: Успешное плановое DR-учение (в рамках SLA)
    console.log(`4. [${dialect}] Сценарий А: Успешное DR-учение в рамках SLA (RPO < 1ч, RTO < 5м)`);
    const drillSuccess = await executeDisasterRecoveryDrill({
      client,
      backupId: backupRes.backupId,
      stagingDir: path.join(testDir, 'sandbox'),
      rpoThresholdSeconds: 3600,
      rtoThresholdMs: 300000,
      alertDispatcher: mockAlertDispatcher,
    });

    assert.equal(drillSuccess.status, DRILL_STATUS.SUCCESS);
    assert.equal(drillSuccess.rpoSlaBreached, false, 'RPO SLA не должен быть нарушен');
    assert.equal(drillSuccess.rtoSlaBreached, false, 'RTO SLA не должен быть нарушен');
    assert.ok(drillSuccess.actualRtoMs > 0, 'RTO время восстановления должно быть измерено');
    assert.equal(dispatchedAlerts.length, 0, 'При успехе алерты не должны отправляться');
    console.log(`   OK: Учение завершено со статусом [success]: RPO=${drillSuccess.actualRpoSeconds}s, RTO=${drillSuccess.actualRtoMs}ms`);

    // 5. Сценарий B: Нарушение RPO SLA (устаревший бэкап)
    console.log(`5. [${dialect}] Сценарий B: Нарушение SLA по RPO (устаревшая копия > 1 часа)`);
    // Симулируем будущее время (+ 4 часа от текущего момента)
    const futureTime = new Date(Date.now() + 4 * 3600 * 1000);
    const drillRpoBreach = await executeDisasterRecoveryDrill({
      client,
      backupId: backupRes.backupId,
      stagingDir: path.join(testDir, 'sandbox'),
      rpoThresholdSeconds: 3600, // порог 1 час, а копия создана 4 часа назад
      rtoThresholdMs: 300000,
      now: futureTime,
      alertDispatcher: mockAlertDispatcher,
    });

    assert.equal(drillRpoBreach.status, DRILL_STATUS.SLA_BREACHED);
    assert.equal(drillRpoBreach.rpoSlaBreached, true, 'rpoSlaBreached должен быть true');
    assert.equal(drillRpoBreach.rtoSlaBreached, false);
    assert.ok(drillRpoBreach.actualRpoSeconds >= 14000);

    // Проверяем выпуск SRE-алерта
    assert.equal(dispatchedAlerts.length, 1);
    const rpoAlert = dispatchedAlerts[0];
    assert.equal(rpoAlert.severity, 'warning');
    assert.ok(rpoAlert.name.includes('[WARNING]'));
    assert.ok(rpoAlert.message.includes('RPO превышен'));
    assert.ok(!/[^\x20-\x7F\u0400-\u04FF\s.,:;!?()_\-#"'/]/.test(rpoAlert.name), 'Zero-Emoji стандарт в заголовке алерта');
    console.log(`   OK: Нарушение RPO зафиксировано: статус [sla_breached], SRE алерт [WARNING] отправлен`);

    // 6. Сценарий C: Нарушение RTO SLA (замедленное развертывание)
    console.log(`6. [${dialect}] Сценарий C: Нарушение SLA по RTO (время восстановления превысило лимит)`);
    const drillRtoBreach = await executeDisasterRecoveryDrill({
      client,
      backupId: backupRes.backupId,
      stagingDir: path.join(testDir, 'sandbox'),
      rpoThresholdSeconds: 86400,
      rtoThresholdMs: 0, // жесткий лимит 0ms гарантирует срабатывание SLA
      alertDispatcher: mockAlertDispatcher,
    });

    assert.equal(drillRtoBreach.status, DRILL_STATUS.SLA_BREACHED);
    assert.equal(drillRtoBreach.rtoSlaBreached, true, 'rtoSlaBreached должен быть true');
    assert.equal(dispatchedAlerts.length, 2);
    const rtoAlert = dispatchedAlerts[1];
    assert.equal(rtoAlert.severity, 'warning');
    assert.ok(rtoAlert.message.includes('RTO превышен'));
    console.log(`   OK: Нарушение RTO зафиксировано: статус [sla_breached], SRE алерт [WARNING] отправлен`);

    // 7. Сценарий D: Критический сбой учения (поврежденный бэкап)
    console.log(`7. [${dialect}] Сценарий D: Критический сбой учения при повреждении контейнера`);
    // Повреждаем шифрованный файл бэкапа
    const backupBytes = fs.readFileSync(backupRes.encryptedPath);
    const tampered = Buffer.from(backupBytes);
    tampered[tampered.length - 15] ^= 0xaa;
    fs.writeFileSync(backupRes.encryptedPath, tampered);

    const drillFailure = await executeDisasterRecoveryDrill({
      client,
      backupId: backupRes.backupId,
      stagingDir: path.join(testDir, 'sandbox'),
      alertDispatcher: mockAlertDispatcher,
    });

    assert.equal(drillFailure.status, DRILL_STATUS.FAILED);
    assert.ok(drillFailure.errorMessage);
    assert.equal(dispatchedAlerts.length, 3);
    const failAlert = dispatchedAlerts[2];
    assert.equal(failAlert.severity, 'critical');
    assert.ok(failAlert.name.includes('[CRITICAL]'));
    console.log(`   OK: Сбой учения зафиксирован: статус [failed], SRE алерт [CRITICAL] отправлен`);

    // 8. Проверка журнала dr_drills_log и фильтрации
    console.log(`8. [${dialect}] Проверка персистентного журнала dr_drills_log`);
    const allDrills = await listDrDrills({ client, limit: 10 });
    assert.equal(allDrills.length, 4, 'Все 4 учения должны быть зафиксированы в БД');

    const successDrills = await listDrDrills({ client, status: DRILL_STATUS.SUCCESS });
    assert.equal(successDrills.length, 1);

    const breachedDrills = await listDrDrills({ client, status: DRILL_STATUS.SLA_BREACHED });
    assert.equal(breachedDrills.length, 2);

    const failedDrills = await listDrDrills({ client, status: DRILL_STATUS.FAILED });
    assert.equal(failedDrills.length, 1);

    const singleDrill = await getDrDrillDetails({ client, drillId: drillSuccess.drillId });
    assert.equal(singleDrill.drillId, drillSuccess.drillId);
    assert.equal(singleDrill.status, DRILL_STATUS.SUCCESS);
    assert.ok(singleDrill.conductedAt);
    console.log(`   OK: Журнал dr_drills_log и выборки по статусам работают корректно`);

  } finally {
    try {
      await client.close();
    } catch {
      // ignore
    }
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

async function main() {
  console.log(`=== Запуск тестов D5.4.3: RPO/RTO Метрики и DR-учения ===`);

  try {
    await runDrDrillTestSuiteForDialect(DIALECTS.SQLITE);
    await runDrDrillTestSuiteForDialect(DIALECTS.POSTGRES);

    console.log(`\n==============================================================`);
    console.log(`  ВСЕ ТЕСТЫ RPO/RTO И DR-УЧЕНИЙ (D5.4.3) УСПЕШНО ПРОЙДЕНЫ!   `);
    console.log(`==============================================================\n`);
  } catch (err) {
    console.error(`\n[CRITICAL] Ошибка при выполнении тестов D5.4.3:`, err);
    process.exit(1);
  }
}

main();
