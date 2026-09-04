import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  MemoryStorageDriver,
  LocalStorageDriver,
} from '../src-server/storage/storage-driver.js';
import {
  initializeFileMetadataSchema,
  registerFile,
  getFileMetadata,
  getFileBinary,
  listEntityFiles,
  deleteFile,
  computeBufferSha256,
} from '../src-server/storage/file-metadata-service.js';

console.log('=== Запуск тестов D5.2.1: Metadata отдельно от binary object ===\n');

const testStorageDir = path.resolve(process.cwd(), 'storage', 'test-objects');

async function testSuiteForDialect(dialect) {
  const isPg = dialect === DIALECTS.POSTGRES;
  const dialectLabel = isPg ? 'PostgreSQL' : 'SQLite';
  console.log(`--------------------------------------------------------------`);
  console.log(`  Тестирование архитектуры хранения для [${dialectLabel.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  const client = await createDatabaseClient({ dialect });
  const memoryDriver = new MemoryStorageDriver();

  // 1. Создание схемы file_metadata
  console.log(`1. [${dialectLabel}] Инициализация схемы file_metadata`);
  await initializeFileMetadataSchema(client);
  console.log('   OK: Таблица file_metadata успешно создана');

  // 2. Регистрация файла и проверка строгого разделения метаданных от блобов
  console.log(`2. [${dialectLabel}] Разделение метаданных от бинарного объекта`);
  const sampleData = Buffer.from('PDF_CLINICAL_REPORT_CONTENT_SAMPLE_12345_TEST');
  const expectedSha256 = computeBufferSha256(sampleData);

  const registered = await registerFile({
    client,
    clinicId: 101,
    fileBuffer: sampleData,
    fileName: 'узи_брюшной_полости.pdf',
    mimeType: 'application/pdf',
    linkedEntityType: 'medical_record',
    linkedEntityId: 55,
    createdByAccountId: 1,
    driver: memoryDriver,
  });

  assert.ok(registered.id > 0, 'Должен быть возвращён идентификатор файла');
  assert.equal(registered.clinicId, 101);
  assert.equal(registered.sha256, expectedSha256);
  assert.equal(registered.sizeBytes, sampleData.length);
  assert.ok(registered.storageKey.startsWith('tenant_101/'));

  // Проверяем, что в реляционной таблице хранятся только метаданные (нет file_blob)
  const metaRow = await getFileMetadata({
    client,
    clinicId: 101,
    fileId: registered.id,
  });

  assert.ok(metaRow, 'Метаданные должны быть успешно найдены');
  assert.equal(metaRow.sha256, expectedSha256);
  assert.equal(metaRow.size_bytes, sampleData.length);
  assert.equal(metaRow.storage_driver, 'memory');
  assert.equal(metaRow.file_blob, undefined, 'В реляционной строке НЕ должно быть поля file_blob');
  assert.equal(metaRow.data_url, undefined, 'В реляционной строке НЕ должно быть поля data_url');
  console.log('   OK: В БД сохранены исключительно метаданные (0 байт бинарного блоба в таблице)');

  // 3. Чтение бинарных данных через StorageDriver с криптографической верификацией
  console.log(`3. [${dialectLabel}] Извлечение бинарного объекта из хранилища`);
  const binaryRes = await getFileBinary({
    client,
    clinicId: 101,
    fileId: registered.id,
    driver: memoryDriver,
  });

  assert.equal(binaryRes.buffer.toString(), sampleData.toString());
  assert.equal(computeBufferSha256(binaryRes.buffer), expectedSha256);
  console.log('   OK: Бинарный объект извлечён из драйвера хранилища с точным совпадением SHA-256');

  // 4. Мультитенантная изоляция
  console.log(`4. [${dialectLabel}] Мультитенантная изоляция (Tenant Isolation)`);
  const foreignMeta = await getFileMetadata({
    client,
    clinicId: 202, // Другая клиника!
    fileId: registered.id,
  });
  assert.equal(foreignMeta, null, 'Клиника 202 не должна иметь доступа к метаданным клиники 101');

  let foreignAccessBlocked = false;
  try {
    await getFileBinary({
      client,
      clinicId: 202,
      fileId: registered.id,
      driver: memoryDriver,
    });
  } catch {
    foreignAccessBlocked = true;
  }
  assert.ok(foreignAccessBlocked, 'Клиника 202 не должна иметь возможности скачать файл клиники 101');
  console.log('   OK: Мультитенантная изоляция строго соблюдена на уровне метаданных и бинарников');

  // 5. Связи с сущностями (Entity Linking)
  console.log(`5. [${dialectLabel}] Привязка файлов к сущностям`);
  // Добавим ещё 2 файла для pet_diary 42
  await registerFile({
    client,
    clinicId: 101,
    fileBuffer: Buffer.from('PHOTO_1_SEW'),
    fileName: 'шов_день_1.jpg',
    mimeType: 'image/jpeg',
    linkedEntityType: 'pet_diary',
    linkedEntityId: 42,
    driver: memoryDriver,
  });

  await registerFile({
    client,
    clinicId: 101,
    fileBuffer: Buffer.from('PHOTO_2_SEW'),
    fileName: 'шов_день_3.jpg',
    mimeType: 'image/jpeg',
    linkedEntityType: 'pet_diary',
    linkedEntityId: 42,
    driver: memoryDriver,
  });

  const diaryFiles = await listEntityFiles({
    client,
    clinicId: 101,
    linkedEntityType: 'pet_diary',
    linkedEntityId: 42,
  });
  assert.equal(diaryFiles.length, 2, 'Для pet_diary 42 должно быть 2 файла');

  const medRecordFiles = await listEntityFiles({
    client,
    clinicId: 101,
    linkedEntityType: 'medical_record',
    linkedEntityId: 55,
  });
  assert.equal(medRecordFiles.length, 1, 'Для medical_record 55 должен быть 1 файл');
  console.log('   OK: Выборки по привязанным сущностям отработали корректно');

  // 6. Мягкое удаление (Soft Delete) и Retention
  console.log(`6. [${dialectLabel}] Мягкое удаление (Soft Delete)`);
  const softDelRes = await deleteFile({
    client,
    clinicId: 101,
    fileId: registered.id,
    driver: memoryDriver,
    purge: false,
  });
  assert.equal(softDelRes, true);

  const afterDelMeta = await getFileMetadata({
    client,
    clinicId: 101,
    fileId: registered.id,
  });
  assert.equal(afterDelMeta, null, 'Удалённый файл не должен возвращаться через getFileMetadata');

  // Но объект в хранилище сохраняется для retention
  const stillInStorage = await memoryDriver.hasObject(registered.storageKey);
  assert.equal(stillInStorage, true, 'Бинарный объект сохраняется для политик retention');
  console.log('   OK: Мягкое удаление скрыло файл, сохранив бинарный объект для retention');

  await client.close();
}

async function testLocalStorageDriver() {
  console.log('\n--------------------------------------------------------------');
  console.log('  Тестирование физического LocalStorageDriver');
  console.log('--------------------------------------------------------------');

  const localDriver = new LocalStorageDriver({ rootDir: testStorageDir });
  const testKey = 'tenant_101/test/sample.txt';
  const content = Buffer.from('LOCAL_STORAGE_FILE_CONTENT');

  // 1. Put object
  await localDriver.putObject(testKey, content);
  const exists = await localDriver.hasObject(testKey);
  assert.equal(exists, true);

  // 2. Get object
  const readBack = await localDriver.getObject(testKey);
  assert.equal(readBack.toString(), content.toString());

  // 3. Stats
  const stats = await localDriver.getObjectStats(testKey);
  assert.equal(stats.size, content.length);

  // 4. Directory traversal protection
  let traversalBlocked = false;
  try {
    await localDriver.getObject('../../etc/passwd');
  } catch {
    traversalBlocked = true;
  }
  assert.ok(traversalBlocked, 'Попытка Directory Traversal должна блокироваться');
  console.log('   OK: Защита от Directory Traversal успешно подтверждена');

  // 5. Delete object
  await localDriver.deleteObject(testKey);
  const existsAfterDel = await localDriver.hasObject(testKey);
  assert.equal(existsAfterDel, false);
  console.log('   OK: Физический LocalStorageDriver успешно протестирован');

  // Cleanup
  try {
    fs.rmSync(testStorageDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

async function main() {
  // Test SQLite
  await testSuiteForDialect(DIALECTS.SQLITE);

  // Test PostgreSQL
  await testSuiteForDialect(DIALECTS.POSTGRES);

  // Test LocalStorageDriver
  await testLocalStorageDriver();

  console.log('\n==============================================================');
  console.log('  ВСЕ ТЕСТЫ РАЗДЕЛЕНИЯ МЕТАДАННЫХ И ОБЪЕКТОВ (D5.2.1) ПРОЙДЕНЫ! ');
  console.log('==============================================================\n');
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка при тестировании объектного хранилища:', err);
  try {
    fs.rmSync(testStorageDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
  process.exit(1);
});
