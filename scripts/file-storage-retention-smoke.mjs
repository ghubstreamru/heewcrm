import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  initializeFileMetadataSchema,
  registerFile,
  getFileMetadata,
  deleteFile,
  applyLegalHold,
  releaseLegalHold,
} from '../src-server/storage/file-metadata-service.js';
import {
  purgeExpiredEphemeralFiles,
  cleanupDanglingStorageObjects,
  canDeleteFile,
} from '../src-server/storage/file-retention-service.js';
import { MemoryStorageDriver, LocalStorageDriver } from '../src-server/storage/storage-driver.js';

const MASTER_TEST_KEY = crypto.createHash('sha256').update('test_storage_retention_2026').digest();

async function runRetentionTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Retention и Legal Hold (D5.2.4) для [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  if (dialect === DIALECTS.SQLITE) {
    dbPath = path.join(process.cwd(), `tmp-test-storage-retention-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath });
  const memoryDriver = new MemoryStorageDriver();

  try {
    // 1. Инициализация схемы
    await initializeFileMetadataSchema(client);
    console.log(`1. [${dialect}] Инициализация схемы file_metadata с retention и legal hold`);

    // 2. Классы хранения (Retention Classes)
    console.log(`2. [${dialect}] Регистрация файлов с классами хранения`);
    const medFile = await registerFile({
      client,
      clinicId: 701,
      fileBuffer: Buffer.from('%PDF-1.4\nКлиническая выписка и анамнез', 'utf8'),
      fileName: 'clinical_summary.pdf',
      mimeType: 'application/pdf',
      linkedEntityType: 'medical_record',
      linkedEntityId: 'rec-101',
      driver: memoryDriver,
      retentionClass: 'medical',
      masterKey: MASTER_TEST_KEY,
    });
    assert.equal(medFile.retentionClass, 'medical', 'Класс хранения должен быть medical');

    const finFile = await registerFile({
      client,
      clinicId: 701,
      fileBuffer: Buffer.from('%PDF-1.4\nСчёт-фактура №90192', 'utf8'),
      fileName: 'invoice_90192.pdf',
      mimeType: 'application/pdf',
      linkedEntityType: 'invoice',
      linkedEntityId: 'inv-101',
      driver: memoryDriver,
      retentionClass: 'financial',
      masterKey: MASTER_TEST_KEY,
    });
    assert.equal(finFile.retentionClass, 'financial');

    // Проверка отклонения недопустимого класса
    await assert.rejects(
      () =>
        registerFile({
          client,
          clinicId: 701,
          fileBuffer: Buffer.from('test', 'utf8'),
          fileName: 'invalid.txt',
          linkedEntityType: 'client',
          linkedEntityId: 'cl-1',
          driver: memoryDriver,
          retentionClass: 'invalid_class',
          masterKey: MASTER_TEST_KEY,
        }),
      /Invalid retentionClass/,
      'Недопустимый retentionClass должен вызывать ошибку'
    );
    console.log(`   OK: Классы medical, financial, operational, ephemeral валидируются корректно`);

    // 3. Абсолютная защита Legal Hold
    console.log(`3. [${dialect}] Защита от удаления при активном Legal Hold`);
    const legalHoldFile = await registerFile({
      client,
      clinicId: 701,
      fileBuffer: Buffer.from('%PDF-1.4\nСпорный протокол хирургической операции', 'utf8'),
      fileName: 'disputed_surgery_protocol.pdf',
      mimeType: 'application/pdf',
      linkedEntityType: 'medical_record',
      linkedEntityId: 'rec-102',
      driver: memoryDriver,
      retentionClass: 'medical',
      masterKey: MASTER_TEST_KEY,
    });

    // Наложение Legal Hold
    await applyLegalHold({
      client,
      clinicId: 701,
      fileId: legalHoldFile.id,
      reason: 'Судебное разбирательство №А40-992/2026',
      accountId: 42,
    });

    const metaUnderHold = await getFileMetadata({ client, clinicId: 701, fileId: legalHoldFile.id });
    assert.equal(Boolean(metaUnderHold.is_legal_hold), true, 'is_legal_hold должен быть true');
    assert.equal(metaUnderHold.legal_hold_reason, 'Судебное разбирательство №А40-992/2026');

    // Проверка canDeleteFile
    const checkHold = await canDeleteFile({ client, clinicId: 701, fileId: legalHoldFile.id });
    assert.equal(checkHold.canDelete, false);

    // Попытка soft delete -> отказ
    await assert.rejects(
      () => deleteFile({ client, clinicId: 701, fileId: legalHoldFile.id, driver: memoryDriver, purge: false }),
      /deletion prohibited.*Судебное разбирательство/,
      'Мягкое удаление файла под Legal Hold должно быть заблокировано'
    );

    // Попытка hard purge -> отказ
    await assert.rejects(
      () => deleteFile({ client, clinicId: 701, fileId: legalHoldFile.id, driver: memoryDriver, purge: true }),
      /deletion prohibited.*Судебное разбирательство/,
      'Физическое удаление файла под Legal Hold должно быть заблокировано'
    );

    // Снятие Legal Hold
    await releaseLegalHold({ client, clinicId: 701, fileId: legalHoldFile.id, accountId: 42 });
    const metaReleased = await getFileMetadata({ client, clinicId: 701, fileId: legalHoldFile.id });
    assert.equal(Boolean(metaReleased.is_legal_hold), false);

    // Теперь удаление проходит успешно
    const deleted = await deleteFile({ client, clinicId: 701, fileId: legalHoldFile.id, driver: memoryDriver, purge: true });
    assert.equal(deleted, true);
    console.log(`   OK: Legal Hold строго блокирует удаление (soft и purge); снятие удержания возвращает доступ`);

    // 4. Очистка просроченных эфемерных файлов (purgeExpiredEphemeralFiles)
    console.log(`4. [${dialect}] Очистка просроченных эфемерных файлов`);
    const expiredUntil = '2020-01-01 00:00:00'; // Заведомо истёкшая дата

    // Обычный просроченный эфемерный файл
    const expiredDoc = await registerFile({
      client,
      clinicId: 701,
      fileBuffer: Buffer.from('Временный кэш выгрузки клиентов', 'utf8'),
      fileName: 'clients_export_temp.csv',
      mimeType: 'text/csv',
      linkedEntityType: 'export_job',
      linkedEntityId: 'job-99',
      driver: memoryDriver,
      retentionClass: 'ephemeral',
      retentionUntil: expiredUntil,
      masterKey: MASTER_TEST_KEY,
    });

    // Просроченный эфемерный файл, но ПОД LEGAL HOLD
    const expiredUnderHold = await registerFile({
      client,
      clinicId: 701,
      fileBuffer: Buffer.from('Временный отчёт аудита, истребованный судом', 'utf8'),
      fileName: 'audit_extract_held.csv',
      mimeType: 'text/csv',
      linkedEntityType: 'audit_job',
      linkedEntityId: 'job-100',
      driver: memoryDriver,
      retentionClass: 'ephemeral',
      retentionUntil: expiredUntil,
      masterKey: MASTER_TEST_KEY,
    });

    await applyLegalHold({
      client,
      clinicId: 701,
      fileId: expiredUnderHold.id,
      reason: 'Аудиторская проверка налоговой инспекции',
      accountId: 1,
    });

    // Тест dryRun: оценивает кандидатов, но не удаляет
    const dryRunReport = await purgeExpiredEphemeralFiles({
      client,
      clinicId: 701,
      driver: memoryDriver,
      dryRun: true,
    });
    assert.equal(dryRunReport.dryRun, true);
    assert.equal(dryRunReport.candidatesEvaluated, 2);
    assert.equal(dryRunReport.purgedCount, 1); // 1 кандидат на удаление
    assert.equal(dryRunReport.skippedLegalHoldCount, 1); // 1 пропущен из-за Legal Hold

    // Файл всё ещё на месте
    assert.equal(await memoryDriver.hasObject(expiredDoc.storageKey), true);

    // Реальный запуск очистки
    const purgeReport = await purgeExpiredEphemeralFiles({
      client,
      clinicId: 701,
      driver: memoryDriver,
      dryRun: false,
    });
    assert.equal(purgeReport.purgedCount, 1);
    assert.equal(purgeReport.skippedLegalHoldCount, 1);

    // Обычный файл удалён из хранилища и базы
    assert.equal(await memoryDriver.hasObject(expiredDoc.storageKey), false);
    const purgedMeta = await getFileMetadata({ client, clinicId: 701, fileId: expiredDoc.id });
    assert.equal(purgedMeta, null);

    // Файл под Legal Hold сохранён в целости!
    assert.equal(await memoryDriver.hasObject(expiredUnderHold.storageKey), true);
    const heldMeta = await getFileMetadata({ client, clinicId: 701, fileId: expiredUnderHold.id });
    assert.ok(heldMeta !== null, 'Файл под Legal Hold обязан быть сохранён!');
    console.log(`   OK: Эфемерные файлы очищаются по сроку; файлы под Legal Hold не удаляются даже при истечении срока`);

    // 5. Очистка осиротевших физических объектов (cleanupDanglingStorageObjects)
    console.log(`5. [${dialect}] Обнаружение и безопасная очистка dangling объектов`);
    const danglingKey = `tenant_701/2026/09/ab/orphan_object_${Date.now()}.bin`;
    await memoryDriver.putObject(danglingKey, Buffer.from('Dangling binary without DB metadata', 'utf8'));

    assert.equal(await memoryDriver.hasObject(danglingKey), true);

    // Тест dryRun очистки сирот
    const dryReport = await cleanupDanglingStorageObjects({
      client,
      clinicId: 701,
      driver: memoryDriver,
      dryRun: true,
    });
    assert.ok(dryReport.danglingKeys.includes(danglingKey));
    assert.equal(dryReport.danglingCount, 1);
    assert.equal(await memoryDriver.hasObject(danglingKey), true); // ещё не удалён

    // Реальная очистка
    const cleanupReport = await cleanupDanglingStorageObjects({
      client,
      clinicId: 701,
      driver: memoryDriver,
      dryRun: false,
    });
    assert.equal(cleanupReport.danglingCount, 1);
    assert.equal(await memoryDriver.hasObject(danglingKey), false); // физически удалён
    console.log(`   OK: Бесхозные объекты хранилища успешно обнаружены и очищены`);

  } finally {
    await client.close();
    if (dialect === DIALECTS.SQLITE && dbPath !== ':memory:' && fs.existsSync(dbPath)) {
      try { fs.unlinkSync(dbPath); } catch {}
    }
  }
}

async function testLocalStorageDriverOrphanCleanup() {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование LocalStorageDriver с orphan cleanup`);
  console.log(`--------------------------------------------------------------`);

  const tmpDir = path.join(process.cwd(), `tmp-storage-retention-test-${Date.now()}`);
  const localDriver = new LocalStorageDriver({ rootDir: tmpDir });
  const client = await createDatabaseClient({ dialect: DIALECTS.SQLITE, connectionString: ':memory:' });

  try {
    await initializeFileMetadataSchema(client);

    // Регистрируем валидный файл
    const validFile = await registerFile({
      client,
      clinicId: 801,
      fileBuffer: Buffer.from('%PDF-1.4\nВалидный документ', 'utf8'),
      fileName: 'valid.pdf',
      mimeType: 'application/pdf',
      linkedEntityType: 'client',
      linkedEntityId: 'cl-5',
      driver: localDriver,
      retentionClass: 'operational',
      masterKey: MASTER_TEST_KEY,
    });

    // Создаём физический файл сироту на диске без записи в БД
    const orphanKey = `tenant_801/2026/09/99/ghost_file.bin`;
    await localDriver.putObject(orphanKey, Buffer.from('Orphan disk payload', 'utf8'));

    const orphanPath = localDriver._resolveSafePath(orphanKey);
    assert.ok(fs.existsSync(orphanPath), 'Файл-сирота должен существовать на диске');

    // Выполняем очистку
    const report = await cleanupDanglingStorageObjects({
      client,
      clinicId: 801,
      driver: localDriver,
      dryRun: false,
    });

    assert.equal(report.danglingCount, 1);
    assert.ok(!fs.existsSync(orphanPath), 'Файл-сирота должен быть физически удалён с диска');

    // Валидный файл должен остаться
    const validPath = localDriver._resolveSafePath(validFile.storageKey);
    assert.ok(fs.existsSync(validPath), 'Зарегистрированный файл обязан остаться на диске');

    console.log(`   OK: Физический LocalStorageDriver успешно очищен от осиротевших файлов`);
  } finally {
    await client.close();
    try {
      if (fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } catch {}
  }
}

async function runAllRetentionSmokeTests() {
  console.log(`=== Запуск тестов D5.2.4: Retention, legal hold и orphan cleanup ===`);

  await runRetentionTestSuiteForDialect(DIALECTS.SQLITE);
  await runRetentionTestSuiteForDialect(DIALECTS.POSTGRES);
  await testLocalStorageDriverOrphanCleanup();

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ RETENTION, LEGAL HOLD И ОЧИСТКИ (D5.2.4) ПРОЙДЕНЫ! `);
  console.log(`==============================================================\n`);
}

runAllRetentionSmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.2.4:`, err);
  process.exit(1);
});
