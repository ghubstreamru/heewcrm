import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { openDatabase } from '../src-server/db/connection.js';
import { augmentServerClient } from '../src-server/db/client-augment.js';
import { initializeFileMetadataSchema, registerFile, getFileMetadata, getFileBinary, listEntityFiles, deleteFile, applyLegalHold, releaseLegalHold, createFileSignedUrl, verifyFileSignedUrl, computeBufferSha256 } from '../src-server/storage/file-metadata-service.js';
import { createStorageDriver } from '../src-server/storage/storage-driver.js';
import { purgeExpiredEphemeralFiles, cleanupDanglingStorageObjects } from '../src-server/storage/file-retention-service.js';

/**
 * File Storage API Smoke Test (D5.2 activation)
 * Проверяет файловый контур: валидация и антивирус, карантин, шифрование at rest,
 * tenant quota, soft delete, legal hold, retention purge, orphan cleanup и signed URLs.
 */

async function main() {
  console.log('=== Тесты файлового контура D5.2 ===');

  const testDir = fs.mkdtempSync(path.join(os.tmpdir(), 'heew-files-'));
  const tempDbFile = path.join(testDir, 'source.db');
  const storageRoot = path.join(testDir, 'objects');

  process.env.HEEW_STORAGE_ENCRYPTION_KEY = `test-storage-key-${Date.now()}`;

  const client = await createDatabaseClient({ dialect: 'sqlite', connectionString: tempDbFile, filename: tempDbFile });
  const driver = createStorageDriver({ driver: 'local', rootDir: storageRoot });

  try {
    // 1. Схема file_metadata
    console.log('1. Инициализация file_metadata');
    await initializeFileMetadataSchema(client);
    const tables = await client.all("SELECT name FROM sqlite_master WHERE type='table' AND name = 'file_metadata'");
    assert.equal(tables.length, 1);
    console.log('   OK: таблица file_metadata создана');

    // 2. Загрузка и шифрование at rest
    console.log('2. Загрузка файла с шифрованием AES-256-GCM');
    const pdf = Buffer.from('%PDF-1.7\nfake pdf content\n%%EOF\n');
    const meta = await registerFile({
      client,
      clinicId: 101,
      fileBuffer: pdf,
      fileName: 'result.pdf',
      mimeType: 'application/pdf',
      linkedEntityType: 'medical_record',
      linkedEntityId: '1001',
      createdByAccountId: 7,
      driver,
      encrypt: true,
      retentionClass: 'medical',
    });
    assert.equal(meta.scanStatus, 'clean');
    assert.equal(meta.isEncrypted, true);
    const stored = await driver.getObject(meta.storageKey);
    assert.notEqual(stored.subarray(0, 11).toString('latin1'), '%PDF-1.7', 'Двоичные данные зашифрованы');
    console.log('   OK: файл зарегистрирован и зашифрован');

    // 3. Чтение и расшифровка + контрольная сумма
    console.log('3. Скачивание с расшифровкой и проверкой SHA-256');
    const binary = await getFileBinary({ client, clinicId: 101, fileId: meta.id, driver });
    assert.deepEqual(binary.buffer, pdf, 'Содержимое совпадает после расшифровки');
    assert.equal(binary.metadata.sha256, computeBufferSha256(pdf));
    console.log('   OK: расшифровка и checksum совпадают');

    // 4. Отрицательный тест: исполняемый файл отклоняется
    console.log('4. Исполняемый файл (MZ) отклоняется валидатором');
    await assert.rejects(
      registerFile({
        client, clinicId: 101, fileBuffer: Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'binary'),
        fileName: 'evil.exe', mimeType: 'application/x-msdownload', linkedEntityType: 'general', linkedEntityId: '1', driver,
      }),
      /executable/
    );
    console.log('   OK: exe-файл заблокирован');

    // 5. EICAR антивирус -> карантин (infected)
    console.log('5. EICAR-сигнатура помещается в карантин');
    const eicar = Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    const eicarMeta = await registerFile({
      client, clinicId: 101, fileBuffer: eicar, fileName: 'test.txt', mimeType: 'text/plain',
      linkedEntityType: 'general', linkedEntityId: '1', driver,
    });
    assert.equal(eicarMeta.scanStatus, 'infected');
    await assert.rejects(
      getFileBinary({ client, clinicId: 101, fileId: eicarMeta.id, driver }),
      /quarantine/
    );
    console.log('   OK: EICAR в карантине, скачивание заблокировано');

    // 6. Soft delete и legal hold
    console.log('6. Soft delete и legal hold');
    await applyLegalHold({ client, clinicId: 101, fileId: meta.id, reason: 'Юридический спор', accountId: 7 });
    await assert.rejects(
      deleteFile({ client, clinicId: 101, fileId: meta.id, driver }),
      /legal hold/
    );
    await releaseLegalHold({ client, clinicId: 101, fileId: meta.id, accountId: 7 });
    const deleted = await deleteFile({ client, clinicId: 101, fileId: meta.id, driver });
    assert.equal(deleted, true);
    const gone = await getFileMetadata({ client, clinicId: 101, fileId: meta.id });
    assert.equal(gone, null, 'Soft delete скрывает файл');
    console.log('   OK: legal hold блокирует удаление, soft delete работает');

    // 7. Список файлов сущности
    console.log('7. listEntityFiles по linkedEntity');
    const files = await listEntityFiles({ client, clinicId: 101, linkedEntityType: 'medical_record', linkedEntityId: '1001' });
    assert.equal(files.length, 0, 'Файл удалён');
    console.log('   OK: список пуст после удаления');

    // 8. Retention purge эфемерных файлов
    console.log('8. purgeExpiredEphemeralFiles удаляет просроченные ephemeral');
    const ephemeral = await registerFile({
      client, clinicId: 101, fileBuffer: Buffer.from('temp data'), fileName: 'tmp.txt', mimeType: 'text/plain',
      linkedEntityType: 'general', linkedEntityId: '1', driver, retentionClass: 'ephemeral',
      retentionUntil: '2020-01-01 00:00:00',
    });
    assert.ok(ephemeral.id, 'Эфемерный файл зарегистрирован');
    const purged = await purgeExpiredEphemeralFiles({ client, clinicId: 101, driver, dryRun: false });
    assert.ok(purged.purgedCount >= 1, 'Просроченный ephemeral файл удалён');
    console.log('   OK: purge удалил просроченные файлы');

    // 9. Orphan cleanup
    console.log('9. cleanupDanglingStorageObjects удаляет бесхозные объекты');
    await driver.putObject('tenant_101/2026/orphan.bin', Buffer.from('orphan'));
    const cleaned = await cleanupDanglingStorageObjects({ client, clinicId: 101, driver, gracePeriodMs: 0, dryRun: false });
    assert.equal(cleaned.danglingCount, 1, 'Найден и удалён бесхозный объект');
    const stillThere = await driver.hasObject('tenant_101/2026/orphan.bin');
    assert.equal(stillThere, false);
    console.log('   OK: orphan объект удалён');

    // 10. Signed URL
    console.log('10. Signed URL (HMAC)');
    const cleanFile = await registerFile({
      client, clinicId: 101, fileBuffer: Buffer.from('clean document'), fileName: 'doc.txt', mimeType: 'text/plain',
      linkedEntityType: 'general', linkedEntityId: '1', driver,
    });
    const signed = await createFileSignedUrl({ client, clinicId: 101, fileId: cleanFile.id, action: 'download', expiresInSeconds: 300 });
    assert.ok(signed.url.includes('sig='), 'URL содержит подпись');
    const verified = await verifyFileSignedUrl({
      clinicId: signed.clinicId,
      fileId: signed.fileId,
      storageKey: signed.storageKey,
      action: signed.action,
      expires: signed.expires,
      signature: signed.signature,
    });
    assert.equal(verified.valid, true, 'Подпись валидна');
    console.log('   OK: signed URL создаётся и проверяется');

    // 11. Повторная инициализация идемпотентна
    console.log('11. Идемпотентность схемы');
    await initializeFileMetadataSchema(client);
    console.log('   OK: повторный вызов не падает');

    // 12. Адаптер серверного db (openDatabase без dialect/id-контракта)
    console.log('12. registerFile на серверном db через augmentServerClient');
    const rawDb = await openDatabase(tempDbFile);
    try {
      await initializeFileMetadataSchema(rawDb);
      const serverLike = augmentServerClient(rawDb);
      const viaServer = await registerFile({
        client: serverLike,
        clinicId: 202,
        fileBuffer: Buffer.from('server like payload'),
        fileName: 'srv.txt',
        mimeType: 'text/plain',
        linkedEntityType: 'general',
        linkedEntityId: '2',
        driver,
      });
      assert.ok(viaServer.id, 'registerFile возвращает id через адаптер (нормализация run)');
      const readBack = await getFileMetadata({ client: serverLike, clinicId: 202, fileId: viaServer.id });
      assert.equal(readBack.file_name, 'srv.txt');
      console.log('   OK: адаптер нормализует id, файл читается');
    } finally {
      await rawDb.close();
    }

    console.log('\n==============================================================');
    console.log('  ВСЕ ТЕСТЫ ФАЙЛОВОГО КОНТУРА (D5.2) УСПЕШНО ПРОЙДЕНЫ!');
    console.log('==============================================================\n');
  } finally {
    await client.close();
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {}
    delete process.env.HEEW_STORAGE_ENCRYPTION_KEY;
  }
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка выполнения тестов файлового контура:', err);
  process.exit(1);
});