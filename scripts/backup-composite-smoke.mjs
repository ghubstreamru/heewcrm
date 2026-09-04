import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import { initializeBackupRegistrySchema } from '../src-server/backup/backup-service.js';
import { initializeRestoreVerificationSchema } from '../src-server/backup/restore-service.js';
import { initializeFileMetadataSchema } from '../src-server/storage/file-metadata-service.js';
import { MemoryStorageDriver } from '../src-server/storage/storage-driver.js';
import {
  initializeCompositeBackupSchema,
  createCompositeBackupBundle,
  restoreCompositeBackupBundle,
  listCompositeBackups,
  getCompositeBackupDetails,
  COMPOSITE_STATUS,
} from '../src-server/backup/composite-backup-service.js';

process.env.HEEW_BACKUP_ENCRYPTION_KEY = 'test_secret_master_key_for_composite_backup_suite_32b';

async function runCompositeBackupTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Составных Бэкапов (D5.4.4) [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempDbFile = null;
  const testDir = path.join(process.cwd(), `tmp-test-composite-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  fs.mkdirSync(testDir, { recursive: true });

  if (dialect === DIALECTS.SQLITE) {
    tempDbFile = path.join(testDir, 'source.db');
    dbPath = tempDbFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });
  const storageDriver = new MemoryStorageDriver();

  try {
    // 1. Инициализация схем БД, хранилища файлов и составных бэкапов
    console.log(`1. [${dialect}] Инициализация схем database_backups, restore_verifications, file_metadata, composite_backups`);
    await initializeBackupRegistrySchema(client);
    await initializeRestoreVerificationSchema(client);
    await initializeFileMetadataSchema(client);
    await initializeCompositeBackupSchema(client);

    const isPg = dialect === DIALECTS.POSTGRES;
    if (isPg) {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS test_diagnostics (id SERIAL PRIMARY KEY, clinic_id INTEGER, title TEXT);
      `);
      await client.run('INSERT INTO test_diagnostics (clinic_id, title) VALUES ($1, $2)', [101, 'Рентген грудной клетки']);
      await client.run('INSERT INTO test_diagnostics (clinic_id, title) VALUES ($1, $2)', [202, 'УЗИ брюшной полости']);
    } else {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS test_diagnostics (id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, title TEXT);
      `);
      await client.run('INSERT INTO test_diagnostics (clinic_id, title) VALUES (?, ?)', [101, 'Рентген грудной клетки']);
      await client.run('INSERT INTO test_diagnostics (clinic_id, title) VALUES (?, ?)', [202, 'УЗИ брюшной полости']);
    }
    console.log(`   OK: Схемы инициализированы, клинические таблицы созданы`);

    // 2. Создание файлов в хранилище и регистрация в file_metadata
    console.log(`2. [${dialect}] Загрузка файлов в хранилище и регистрация в file_metadata`);
    const file1Buf = Buffer.from('BINARY_CONTENT_OF_PET_SCAN_PDF_DATA');
    const file1Sha = crypto.createHash('sha256').update(file1Buf).digest('hex');
    const file1Key = 'tenant_101/2026/09/ab/scan1.pdf';
    await storageDriver.putObject(file1Key, file1Buf);

    const file2Buf = Buffer.from('PATIENT_DOG_AVATAR_IMAGE_DATA');
    const file2Sha = crypto.createHash('sha256').update(file2Buf).digest('hex');
    const file2Key = 'tenant_101/2026/09/cd/avatar.jpg';
    await storageDriver.putObject(file2Key, file2Buf);

    const file3Buf = Buffer.from('INVOICE_REPORT_DATA_CLINIC_202');
    const file3Sha = crypto.createHash('sha256').update(file3Buf).digest('hex');
    const file3Key = 'tenant_202/2026/09/ef/invoice.pdf';
    await storageDriver.putObject(file3Key, file3Buf);

    // Добавляем записи в file_metadata
    if (isPg) {
      await client.run(`
        INSERT INTO file_metadata (clinic_id, file_name, storage_key, mime_type, size_bytes, sha256, linked_entity_type, linked_entity_id)
        VALUES ($1, $2, $3, $4, $5, $6, 'diagnostic', 'diag_1')
      `, [101, 'scan1.pdf', file1Key, 'application/pdf', file1Buf.length, file1Sha]);

      await client.run(`
        INSERT INTO file_metadata (clinic_id, file_name, storage_key, mime_type, size_bytes, sha256, linked_entity_type, linked_entity_id)
        VALUES ($1, $2, $3, $4, $5, $6, 'pet', 'pet_1')
      `, [101, 'avatar.jpg', file2Key, 'image/jpeg', file2Buf.length, file2Sha]);

      await client.run(`
        INSERT INTO file_metadata (clinic_id, file_name, storage_key, mime_type, size_bytes, sha256, linked_entity_type, linked_entity_id)
        VALUES ($1, $2, $3, $4, $5, $6, 'invoice', 'inv_1')
      `, [202, 'invoice.pdf', file3Key, 'application/pdf', file3Buf.length, file3Sha]);
    } else {
      await client.run(`
        INSERT INTO file_metadata (clinic_id, file_name, storage_key, mime_type, size_bytes, sha256, linked_entity_type, linked_entity_id)
        VALUES (?, ?, ?, ?, ?, ?, 'diagnostic', 'diag_1')
      `, [101, 'scan1.pdf', file1Key, 'application/pdf', file1Buf.length, file1Sha]);

      await client.run(`
        INSERT INTO file_metadata (clinic_id, file_name, storage_key, mime_type, size_bytes, sha256, linked_entity_type, linked_entity_id)
        VALUES (?, ?, ?, ?, ?, ?, 'pet', 'pet_1')
      `, [101, 'avatar.jpg', file2Key, 'image/jpeg', file2Buf.length, file2Sha]);

      await client.run(`
        INSERT INTO file_metadata (clinic_id, file_name, storage_key, mime_type, size_bytes, sha256, linked_entity_type, linked_entity_id)
        VALUES (?, ?, ?, ?, ?, ?, 'invoice', 'inv_1')
      `, [202, 'invoice.pdf', file3Key, 'application/pdf', file3Buf.length, file3Sha]);
    }
    console.log(`   OK: 3 файла двух клиник (101, 202) зарегистрированы в file_metadata и сохранены в storage`);

    // 3. Создание составного бэкапа (createCompositeBackupBundle)
    console.log(`3. [${dialect}] Создание согласованного составного снимка (БД + файлы + секреты)`);
    const bundleRes = await createCompositeBackupBundle({
      client,
      fileStorageDriver: storageDriver,
      bundleDir: path.join(testDir, 'bundles'),
      sourceDbFile: tempDbFile,
      extraSecrets: { integrationKeySalt: 'salt_abc123' },
    });

    assert.ok(bundleRes.bundleId);
    assert.equal(bundleRes.filesCount, 3);
    assert.equal(bundleRes.manifest.files.fileCount, 3);
    assert.equal(bundleRes.manifest.files.missingFilesCount, 0);
    assert.ok(bundleRes.manifest.database.backupId);
    assert.ok(bundleRes.manifest.secrets.included);
    console.log(`   OK: Составной бандл ${bundleRes.bundleId} успешно создан (размер: ${bundleRes.totalBundleSizeBytes} байт)`);

    // 4. Согласованное восстановление в песочницу (restoreCompositeBackupBundle)
    console.log(`4. [${dialect}] Согласованное восстановление в песочницу и проверка целостности`);
    const stagingStorageDriver = new MemoryStorageDriver();
    const restoreRes = await restoreCompositeBackupBundle({
      client,
      bundlePath: bundleRes.bundlePath,
      targetFileDriver: stagingStorageDriver,
      stagingDir: path.join(testDir, 'sandbox'),
    });

    assert.equal(restoreRes.success, true);
    assert.equal(restoreRes.filesRestoredCount, 3);
    assert.equal(restoreRes.referentialIntegrityPassed, true);
    assert.equal(restoreRes.secretsRestored, true);

    // Проверяем, что восстановленные файлы доступны и их хэши совпадают с исходными
    const restoredBuf1 = await stagingStorageDriver.getObject(file1Key);
    assert.equal(crypto.createHash('sha256').update(restoredBuf1).digest('hex'), file1Sha);

    const restoredBuf2 = await stagingStorageDriver.getObject(file2Key);
    assert.equal(crypto.createHash('sha256').update(restoredBuf2).digest('hex'), file2Sha);

    const restoredBuf3 = await stagingStorageDriver.getObject(file3Key);
    assert.equal(crypto.createHash('sha256').update(restoredBuf3).digest('hex'), file3Sha);
    console.log(`   OK: БД, файлы и секреты успешно восстановлены и проверены, ссылочная целостность 100%`);

    // 5. Проверка реестра composite_backups
    console.log(`5. [${dialect}] Проверка персистентного реестра composite_backups`);
    const compositeList = await listCompositeBackups({ client });
    assert.equal(compositeList.length, 1);
    assert.equal(compositeList[0].bundleId, bundleRes.bundleId);
    assert.equal(compositeList[0].filesCount, 3);
    assert.equal(compositeList[0].status, COMPOSITE_STATUS.COMPLETED);

    const singleBundle = await getCompositeBackupDetails({ client, bundleId: bundleRes.bundleId });
    assert.equal(singleBundle.bundleId, bundleRes.bundleId);
    assert.equal(singleBundle.filesCount, 3);
    console.log(`   OK: Запись в таблице composite_backups подтверждена`);

    // 6. Отрицательный тест: Повреждение архива файлов (Tampered Files Archive)
    console.log(`6. [${dialect}] Отрицательный тест: повреждение зашифрованного архива файлов`);
    const filesArchivePath = path.join(bundleRes.bundlePath, 'files_archive.enc');
    const originalArchiveBytes = fs.readFileSync(filesArchivePath);
    const tamperedArchive = Buffer.from(originalArchiveBytes);
    tamperedArchive[tamperedArchive.length - 25] ^= 0x55;
    fs.writeFileSync(filesArchivePath, tamperedArchive);

    let caughtError = null;
    try {
      await restoreCompositeBackupBundle({
        client,
        bundlePath: bundleRes.bundlePath,
        targetFileDriver: new MemoryStorageDriver(),
      });
    } catch (err) {
      caughtError = err;
    }

    assert.ok(caughtError, 'Повреждённый архив файлов должен вызывать ошибку восстановления');
    console.log(`   OK: Повреждение обнаружено и отклонено: ${caughtError.message}`);

    // Восстанавливаем оригинальные байты
    fs.writeFileSync(filesArchivePath, originalArchiveBytes);

    // 7. Обнаружение отсутствующих файлов (Missing Files Pre-check)
    console.log(`7. [${dialect}] Обнаружение рассинхронизации БД и файлового хранилища (Missing File Gate)`);
    // Добавляем фиктивную запись в file_metadata, файла которой физически нет в хранилище
    if (isPg) {
      await client.run(`
        INSERT INTO file_metadata (clinic_id, file_name, storage_key, mime_type, size_bytes, sha256, linked_entity_type, linked_entity_id)
        VALUES ($1, $2, $3, $4, $5, $6, 'diagnostic', 'ghost_1')
      `, [101, 'ghost.pdf', 'tenant_101/2026/09/99/ghost.pdf', 'application/pdf', 100, '0000000000000000000000000000000000000000000000000000000000000000']);
    } else {
      await client.run(`
        INSERT INTO file_metadata (clinic_id, file_name, storage_key, mime_type, size_bytes, sha256, linked_entity_type, linked_entity_id)
        VALUES (?, ?, ?, ?, ?, ?, 'diagnostic', 'ghost_1')
      `, [101, 'ghost.pdf', 'tenant_101/2026/09/99/ghost.pdf', 'application/pdf', 100, '0000000000000000000000000000000000000000000000000000000000000000']);
    }

    const bundleWithMissingRes = await createCompositeBackupBundle({
      client,
      fileStorageDriver: storageDriver,
      bundleDir: path.join(testDir, 'bundles'),
      sourceDbFile: tempDbFile,
    });

    assert.equal(bundleWithMissingRes.manifest.files.missingFilesCount, 1);
    assert.equal(bundleWithMissingRes.manifest.files.missingFiles[0].storageKey, 'tenant_101/2026/09/99/ghost.pdf');
    console.log(`   OK: Рассинхронизация корректно выявлена и зафиксирована в манифесте (missingFilesCount = 1)`);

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
  console.log(`=== Запуск тестов D5.4.4: Backup Metadata, Files & Secrets Coordination ===`);

  try {
    await runCompositeBackupTestSuiteForDialect(DIALECTS.SQLITE);
    await runCompositeBackupTestSuiteForDialect(DIALECTS.POSTGRES);

    console.log(`\n==============================================================`);
    console.log(`  ВСЕ ТЕСТЫ СОСТАВНЫХ БЭКАПОВ (D5.4.4) УСПЕШНО ПРОЙДЕНЫ!     `);
    console.log(`==============================================================\n`);
  } catch (err) {
    console.error(`\n[CRITICAL] Ошибка при выполнении тестов D5.4.4:`, err);
    process.exit(1);
  }
}

main();
