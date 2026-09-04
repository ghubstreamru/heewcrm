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
  getFileBinary,
  createFileSignedUrl,
  updateFileScanStatus,
} from '../src-server/storage/file-metadata-service.js';
import {
  inspectBufferMagic,
  validateFileContent,
  checkTenantQuota,
} from '../src-server/storage/file-validator.js';
import { MemoryStorageDriver } from '../src-server/storage/storage-driver.js';

const MASTER_TEST_KEY = crypto.createHash('sha256').update('test_storage_quarantine_2026').digest();

async function runValidationAndQuarantineSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование валидации и карантина (D5.2.3) для [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  if (dialect === DIALECTS.SQLITE) {
    dbPath = path.join(process.cwd(), `tmp-test-storage-quarantine-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath });
  const memoryDriver = new MemoryStorageDriver();

  try {
    // 1. Инициализация схемы
    await initializeFileMetadataSchema(client);
    console.log(`1. [${dialect}] Инициализация схемы file_metadata`);

    // 2. Детекция Magic Bytes и блокировка исполняемых файлов
    console.log(`2. [${dialect}] Проверка Magic Bytes и блокировка исполняемых форматов`);
    const pdfBuffer = Buffer.from('%PDF-1.4\nТестовый ветеринарный документ', 'utf8');
    const pdfInspection = inspectBufferMagic(pdfBuffer, 'doc.pdf');
    assert.equal(pdfInspection.detectedMime, 'application/pdf', 'PDF сигнатура должна определять application/pdf');

    const pngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const pngInspection = inspectBufferMagic(pngBuffer, 'image.png');
    assert.equal(pngInspection.detectedMime, 'image/png', 'PNG сигнатура должна определять image/png');

    // DICOM файл (128 байт преамбулы + "DICM")
    const dicomBuffer = Buffer.alloc(140);
    dicomBuffer.write('DICM', 128, 'ascii');
    const dicomInspection = inspectBufferMagic(dicomBuffer, 'scan.dcm');
    assert.equal(dicomInspection.detectedMime, 'application/dicom', 'DICOM сигнатура должна определять application/dicom');

    // Windows PE (MZ) исполняемый файл
    const exeBuffer = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03]);
    assert.throws(
      () => validateFileContent({ buffer: exeBuffer, fileName: 'innocent.pdf' }),
      /Dangerous executable file format detected/,
      'Windows PE исполняемый файл должен быть безусловно отклонён'
    );

    // Linux ELF исполняемый файл
    const elfBuffer = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02]);
    assert.throws(
      () => validateFileContent({ buffer: elfBuffer, fileName: 'script.txt' }),
      /Dangerous executable file format detected/,
      'Linux ELF исполняемый файл должен быть безусловно отклонён'
    );
    console.log(`   OK: Magic Bytes определены точно, опасные исполняемые файлы (PE, ELF) заблокированы`);

    // 3. Лимит размера отдельного файла
    console.log(`3. [${dialect}] Лимит размера файла (Max File Size Limit)`);
    const largeBuffer = Buffer.alloc(2000);
    assert.throws(
      () => validateFileContent({ buffer: largeBuffer, fileName: 'big.pdf', maxSizeBytes: 1000 }),
      /File size limit exceeded/,
      'Файл больше maxSizeBytes должен быть отклонён'
    );
    console.log(`   OK: Превышение максимального размера файла успешно отклоняется`);

    // 4. Квота хранилища тенанта (Tenant Storage Quota)
    console.log(`4. [${dialect}] Контроль квоты хранилища тенанта`);
    const smallDoc = Buffer.from('%PDF-1.4\nДокумент 1', 'utf8');
    await registerFile({
      client,
      clinicId: 501,
      fileBuffer: smallDoc,
      fileName: 'doc1.pdf',
      mimeType: 'application/pdf',
      linkedEntityType: 'client',
      linkedEntityId: 'cl-1',
      driver: memoryDriver,
      maxQuotaBytes: 1000,
      masterKey: MASTER_TEST_KEY,
    });

    const quotaCheck = await checkTenantQuota({ client, clinicId: 501, newSizeBytes: 50, maxQuotaBytes: 1000 });
    assert.equal(quotaCheck.allowed, true);

    // Попытка зарегистрировать файл, превышающий квоту клиники
    const oversizedForQuota = Buffer.alloc(1100);
    oversizedForQuota.fill(0x20); // пробелы (текст)
    await assert.rejects(
      () =>
        registerFile({
          client,
          clinicId: 501,
          fileBuffer: oversizedForQuota,
          fileName: 'oversized.txt',
          mimeType: 'text/plain',
          linkedEntityType: 'client',
          linkedEntityId: 'cl-1',
          driver: memoryDriver,
          maxQuotaBytes: 1000,
          masterKey: MASTER_TEST_KEY,
        }),
      /Tenant storage quota exceeded/,
      'Превышение дисковой квоты тенанта должно вызывать отказ'
    );
    console.log(`   OK: Квота дискового пространства тенанта контролируется и защищает от переполнения`);

    // 5. Детекция вредоносного ПО (EICAR) и жизненный цикл карантина
    console.log(`5. [${dialect}] Антивирусное сканирование (EICAR) и карантин`);
    const eicarPayload = Buffer.from(
      'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
      'utf8'
    );

    const infectedRecord = await registerFile({
      client,
      clinicId: 501,
      fileBuffer: eicarPayload,
      fileName: 'eicar_test.txt',
      mimeType: 'text/plain',
      linkedEntityType: 'medical_record',
      linkedEntityId: 'rec-666',
      driver: memoryDriver,
      masterKey: MASTER_TEST_KEY,
    });

    assert.equal(infectedRecord.scanStatus, 'infected', 'Статус сканирования должен быть infected');
    assert.equal(infectedRecord.quarantineReason, 'EICAR-Test-Signature', 'Причина карантина должна содержать EICAR-Test-Signature');

    // Проверяем, что getFileMetadata возвращает статус infected
    const meta = await getFileMetadata({ client, clinicId: 501, fileId: infectedRecord.id });
    assert.equal(meta.scan_status, 'infected');
    assert.equal(meta.quarantine_reason, 'EICAR-Test-Signature');

    // Блокировка выдачи бинарника через getFileBinary
    await assert.rejects(
      () => getFileBinary({ client, clinicId: 501, fileId: infectedRecord.id, driver: memoryDriver, masterKey: MASTER_TEST_KEY }),
      /Access is strictly prohibited/,
      'Выдача заражённого файла через getFileBinary должна быть заблокирована'
    );

    // Блокировка генерации Signed URL для заражённого файла
    await assert.rejects(
      () => createFileSignedUrl({ client, clinicId: 501, fileId: infectedRecord.id, masterKey: MASTER_TEST_KEY }),
      /Cannot generate signed URL for quarantined file/,
      'Генерация Signed URL для заражённого файла должна быть заблокирована'
    );
    console.log(`   OK: Заражённый файл корректно помещён в карантин, выдача и ссылки заблокированы`);

    // 6. Снятие с карантина администратором (updateFileScanStatus)
    console.log(`6. [${dialect}] Административное управление статусом сканирования`);
    await updateFileScanStatus({
      client,
      clinicId: 501,
      fileId: infectedRecord.id,
      scanStatus: 'clean',
      quarantineReason: '',
    });

    const unquarantinedMeta = await getFileMetadata({ client, clinicId: 501, fileId: infectedRecord.id });
    assert.equal(unquarantinedMeta.scan_status, 'clean');

    // Теперь файл доступен для чтения
    const unquarantinedBinary = await getFileBinary({
      client,
      clinicId: 501,
      fileId: infectedRecord.id,
      driver: memoryDriver,
      masterKey: MASTER_TEST_KEY,
    });
    assert.deepEqual(unquarantinedBinary.buffer, eicarPayload);

    // Теперь Signed URL генерируется успешно
    const signedUrl = await createFileSignedUrl({
      client,
      clinicId: 501,
      fileId: infectedRecord.id,
      masterKey: MASTER_TEST_KEY,
    });
    assert.ok(signedUrl.url);
    console.log(`   OK: Административное снятие с карантина восстанавливает доступ к файлу`);

  } finally {
    await client.close();
    if (dialect === DIALECTS.SQLITE && dbPath !== ':memory:' && fs.existsSync(dbPath)) {
      try { fs.unlinkSync(dbPath); } catch {}
    }
  }
}

async function runAllValidationAndQuarantineSmokeTests() {
  console.log(`=== Запуск тестов D5.2.3: MIME/size validation, quarantine и scan status ===`);

  await runValidationAndQuarantineSuiteForDialect(DIALECTS.SQLITE);
  await runValidationAndQuarantineSuiteForDialect(DIALECTS.POSTGRES);

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ ВАЛИДАЦИИ И КАРАНТИНА (D5.2.3) УСПЕШНО ПРОЙДЕНЫ! `);
  console.log(`==============================================================\n`);
}

runAllValidationAndQuarantineSmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.2.3:`, err);
  process.exit(1);
});
