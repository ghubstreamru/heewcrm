import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  initializeBackupRegistrySchema,
  createEncryptedBackup,
} from '../src-server/backup/backup-service.js';
import {
  initializeRestoreVerificationSchema,
  restoreToIsolatedSandbox,
  verifyRestoredDatabase,
  listRestoreVerifications,
  getRestoreVerificationDetails,
  VERIFICATION_STATUS,
} from '../src-server/backup/restore-service.js';

process.env.HEEW_BACKUP_ENCRYPTION_KEY = 'test_secret_master_key_for_restore_suite_32b_length';

async function runRestoreTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Restore & Integrity Checks (D5.4.2) [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempDbFile = null;
  const testDir = path.join(process.cwd(), `tmp-test-restore-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  fs.mkdirSync(testDir, { recursive: true });

  if (dialect === DIALECTS.SQLITE) {
    tempDbFile = path.join(testDir, 'source.db');
    dbPath = tempDbFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация схем database_backups, restore_verifications и тестовых таблиц
    console.log(`1. [${dialect}] Инициализация схем database_backups, restore_verifications и тестовых таблиц`);
    await initializeBackupRegistrySchema(client);
    await initializeRestoreVerificationSchema(client);

    const isPg = dialect === DIALECTS.POSTGRES;
    if (isPg) {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS test_clients (id SERIAL PRIMARY KEY, clinic_id INTEGER, name TEXT);
        CREATE TABLE IF NOT EXISTS test_pets (id SERIAL PRIMARY KEY, clinic_id INTEGER, name TEXT);
        CREATE TABLE IF NOT EXISTS test_appointments (id SERIAL PRIMARY KEY, clinic_id INTEGER, title TEXT);
      `);
      await client.run('INSERT INTO test_clients (clinic_id, name) VALUES ($1, $2)', [101, 'Иван']);
      await client.run('INSERT INTO test_clients (clinic_id, name) VALUES ($1, $2)', [101, 'Мария']);
      await client.run('INSERT INTO test_clients (clinic_id, name) VALUES ($1, $2)', [202, 'Сергей']);
      await client.run('INSERT INTO test_pets (clinic_id, name) VALUES ($1, $2)', [101, 'Бобик']);
      await client.run('INSERT INTO test_pets (clinic_id, name) VALUES ($1, $2)', [202, 'Мурка']);
      await client.run('INSERT INTO test_appointments (clinic_id, title) VALUES ($1, $2)', [101, 'Приём терапевта']);
    } else {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS test_clients (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, name TEXT);
        CREATE TABLE IF NOT EXISTS test_pets (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, name TEXT);
        CREATE TABLE IF NOT EXISTS test_appointments (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, title TEXT);
      `);
      await client.run('INSERT INTO test_clients (clinic_id, name) VALUES (?, ?)', [101, 'Иван']);
      await client.run('INSERT INTO test_clients (clinic_id, name) VALUES (?, ?)', [101, 'Мария']);
      await client.run('INSERT INTO test_clients (clinic_id, name) VALUES (?, ?)', [202, 'Сергей']);
      await client.run('INSERT INTO test_pets (clinic_id, name) VALUES (?, ?)', [101, 'Бобик']);
      await client.run('INSERT INTO test_pets (clinic_id, name) VALUES (?, ?)', [202, 'Мурка']);
      await client.run('INSERT INTO test_appointments (clinic_id, title) VALUES (?, ?)', [101, 'Приём терапевта']);
    }
    console.log(`   OK: Тестовые таблицы созданы, наполнены данными двух клиник (101, 202)`);

    // 2. Создание шифрованного бэкапа
    console.log(`2. [${dialect}] Создание шифрованного бэкапа (AES-256-GCM)`);
    const backupRes = await createEncryptedBackup({
      client,
      backupDir: testDir,
      sourceFilePath: tempDbFile,
    });
    assert.ok(backupRes.backupId, 'backupId должен присутствовать');
    assert.ok(fs.existsSync(backupRes.encryptedPath), 'Шифрованный файл должен существовать');
    assert.equal(backupRes.manifest.tables.test_clients.rowCount, 3);
    assert.equal(backupRes.manifest.tables.test_pets.rowCount, 2);
    assert.equal(backupRes.manifest.tables.test_appointments.rowCount, 1);
    console.log(`   OK: Бэкап ${backupRes.backupId} успешно создан с криптографическим манифестом`);

    // 3. Восстановление в изолированную песочницу с проверкой целостности
    console.log(`3. [${dialect}] Восстановление в изолированную песочницу (restoreToIsolatedSandbox)`);
    const sandboxDir = path.join(testDir, 'sandbox');
    const restoreRes = await restoreToIsolatedSandbox({
      client,
      backupId: backupRes.backupId,
      stagingDir: sandboxDir,
      cleanupAfter: true,
    });

    assert.equal(restoreRes.success, true);
    assert.equal(restoreRes.status, VERIFICATION_STATUS.SUCCESS);
    assert.equal(restoreRes.details.integrityCheckPassed, true, 'integrityCheckPassed должен быть true');
    assert.equal(restoreRes.details.schemaCheckPassed, true, 'schemaCheckPassed должен быть true');
    assert.equal(restoreRes.details.rowCountsMatched, true, 'rowCountsMatched должен быть true');
    assert.equal(restoreRes.details.tenantsMatched, true, 'tenantsMatched должен быть true');
    assert.ok(restoreRes.durationMs >= 0, 'durationMs должен быть измерен');
    console.log(`   OK: Восстановление прошло успешно: схемы, строки, тенанты и PRAGMA integrity_check подтверждены (время: ${restoreRes.durationMs}ms)`);

    // 4. Проверка автоматической очистки временной песочницы
    console.log(`4. [${dialect}] Проверка автоматической очистки песочницы (cleanupAfter)`);
    const sandboxFiles = fs.readdirSync(sandboxDir);
    assert.equal(sandboxFiles.length, 0, 'Файлы песочницы должны быть полностью удалены после проверки');
    console.log(`   OK: Песочница полностью очищена от временных артефактов`);

    // 5. Проверка сохранения аудиторской записи в restore_verifications
    console.log(`5. [${dialect}] Проверка сохранения аудита в restore_verifications`);
    const verificationsList = await listRestoreVerifications({ client, backupId: backupRes.backupId });
    assert.equal(verificationsList.length, 1);
    assert.equal(verificationsList[0].verificationId, restoreRes.verificationId);
    assert.equal(verificationsList[0].status, VERIFICATION_STATUS.SUCCESS);
    assert.equal(verificationsList[0].integrityCheckPassed, true);
    assert.equal(verificationsList[0].schemaCheckPassed, true);
    assert.equal(verificationsList[0].rowCountsMatched, true);
    assert.equal(verificationsList[0].tenantsMatched, true);

    const singleDetails = await getRestoreVerificationDetails({ client, verificationId: restoreRes.verificationId });
    assert.equal(singleDetails.verificationId, restoreRes.verificationId);
    console.log(`   OK: Запись аудита в restore_verifications проверена и подтверждена`);

    // 6. Прямая проверка валидатора verifyRestoredDatabase на искусственном расхождении
    console.log(`6. [${dialect}] Прямая проверка выявления расхождений структуры и данных`);
    const corruptedManifest = {
      ...backupRes.manifest,
      tables: {
        ...backupRes.manifest.tables,
        test_clients: { rowCount: 999, hasTenants: true }, // Заведомо ложное количество
      },
    };
    const checkReport = await verifyRestoredDatabase(client, corruptedManifest);
    assert.equal(checkReport.success, false, 'Расхождение строк должно приводить к success = false');
    assert.equal(checkReport.rowCountsMatched, false, 'rowCountsMatched должно быть false');
    assert.ok(checkReport.errors.some((e) => e.includes('Row count mismatch')), 'Ошибка должна содержать Row count mismatch');
    console.log(`   OK: Валидатор мгновенно обнаружил несовпадение данных с манифестом`);

    // 7. Отрицательный тест: Повреждение зашифрованного контейнера (Tamper / Bit-flip)
    console.log(`7. [${dialect}] Отрицательный тест: повреждение шифротекста (Tampered Backup)`);
    // Искусственно повреждаем байт в середине шифрованного файла
    const originalEncryptedBytes = fs.readFileSync(backupRes.encryptedPath);
    const tamperedBytes = Buffer.from(originalEncryptedBytes);
    tamperedBytes[tamperedBytes.length - 20] ^= 0xff; // Флипаем бит
    fs.writeFileSync(backupRes.encryptedPath, tamperedBytes);

    let caughtError = null;
    try {
      await restoreToIsolatedSandbox({
        client,
        backupId: backupRes.backupId,
        stagingDir: sandboxDir,
      });
    } catch (err) {
      caughtError = err;
    }

    assert.ok(caughtError, 'Повреждённый бэкап должен отклоняться до восстановления');
    console.log(`   OK: Повреждённый контейнер отклонён криптографической проверкой: ${caughtError.message}`);

    // Проверяем, что в restore_verifications зафиксирован статус 'failed'
    const updatedVerifications = await listRestoreVerifications({ client, backupId: backupRes.backupId });
    assert.equal(updatedVerifications.length, 2, 'В таблице должно быть 2 записи (success и failed)');
    const failedEntry = updatedVerifications.find((v) => v.status === VERIFICATION_STATUS.FAILED);
    assert.ok(failedEntry, 'Запись со статусом failed должна присутствовать');
    assert.ok(failedEntry.errorMessage, 'Сообщение об ошибке должно быть зафиксировано');
    console.log(`   OK: Инцидент зафиксирован в аудите restore_verifications со статусом [failed]`);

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
  console.log(`=== Запуск тестов D5.4.2: Restore в изолированную среду & Integrity Checks ===`);

  try {
    await runRestoreTestSuiteForDialect(DIALECTS.SQLITE);
    await runRestoreTestSuiteForDialect(DIALECTS.POSTGRES);

    console.log(`\n==============================================================`);
    console.log(`  ВСЕ ТЕСТЫ ВОССТАНОВЛЕНИЯ И ВЕРИФИКАЦИИ (D5.4.2) ПРОЙДЕНЫ! `);
    console.log(`==============================================================\n`);
  } catch (err) {
    console.error(`\n[CRITICAL] Ошибка при выполнении тестов D5.4.2:`, err);
    process.exit(1);
  }
}

main();
