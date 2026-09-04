import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  initializeFileMetadataSchema,
  registerFile,
  getFileBinary,
  validateTenantStorageKey,
  generateTenantStoragePath,
  createFileSignedUrl,
  verifyFileSignedUrl,
  computeBufferSha256,
} from '../src-server/storage/file-metadata-service.js';
import {
  deriveTenantKey,
  decryptBuffer,
  isEncryptedBuffer,
} from '../src-server/storage/storage-crypto.js';
import { MemoryStorageDriver, LocalStorageDriver } from '../src-server/storage/storage-driver.js';

const MASTER_TEST_KEY = crypto.createHash('sha256').update('test_storage_master_secret_2026').digest();

async function runSecurityTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование безопасности хранилища (D5.2.2) для [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  if (dialect === DIALECTS.SQLITE) {
    dbPath = path.join(process.cwd(), `tmp-test-storage-sec-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath });
  const memoryDriver = new MemoryStorageDriver();

  try {
    // 1. Инициализация схемы
    await initializeFileMetadataSchema(client);
    console.log(`1. [${dialect}] Инициализация схемы file_metadata с полями шифрования`);
    console.log(`   OK: Таблица file_metadata успешно создана`);

    // 2. Валидация путей тенанта и защита от Traversal
    console.log(`2. [${dialect}] Валидация ключей и путей изоляции тенанта`);
    const validKey = generateTenantStoragePath({ clinicId: 101, sha256: 'a1b2c3d4e5f6', fileName: 'lab_results.pdf' });
    assert.doesNotThrow(() => validateTenantStorageKey(validKey, 101), 'Валидный ключ тенанта должен проходить проверку');

    assert.throws(
      () => validateTenantStorageKey(validKey, 999),
      /Tenant path isolation violation/,
      'Ключ клиники 101 должен быть отклонён при валидации для клиники 999'
    );

    assert.throws(
      () => validateTenantStorageKey('tenant_101/../../../etc/passwd', 101),
      /Directory traversal attempt/,
      'Попытка Directory Traversal должна быть заблокирована'
    );
    console.log(`   OK: Мультитенантная иерархия путей и валидация ключей защищены от утечек`);

    // 3. Шифрование в покое (AES-256-GCM) с потенантными ключами
    console.log(`3. [${dialect}] Шифрование в покое (Encryption at Rest: AES-256-GCM)`);
    const plaintextPayload = Buffer.from('Клинический протокол ультразвукового исследования №849204. Строго конфиденциально.', 'utf8');
    const plaintextSha256 = computeBufferSha256(plaintextPayload);

    const registeredEncrypted = await registerFile({
      client,
      clinicId: 101,
      fileBuffer: plaintextPayload,
      fileName: 'ultrasound_confidential.pdf',
      mimeType: 'application/pdf',
      linkedEntityType: 'medical_record',
      linkedEntityId: 'rec-555',
      driver: memoryDriver,
      encrypt: true,
      masterKey: MASTER_TEST_KEY,
    });

    assert.equal(registeredEncrypted.isEncrypted, true, 'Метаданные должны содержать флаг isEncrypted = true');
    assert.equal(registeredEncrypted.encryptionAlgo, 'aes-256-gcm', 'Алгоритм должен быть aes-256-gcm');
    assert.equal(registeredEncrypted.sha256, plaintextSha256, 'SHA-256 в метаданных должен соответствовать открытому тексту');

    // Проверяем, что в драйвере хранится зашифрованный бинарник
    const rawStored = await memoryDriver.getObject(registeredEncrypted.storageKey);
    assert.equal(isEncryptedBuffer(rawStored), true, 'Объект в драйвере должен содержать сигнатуру HEEW_ENC_V1');
    assert.notDeepEqual(rawStored, plaintextPayload, 'Объект в хранилище не должен совпадать с открытым текстом');

    // Извлекаем через getFileBinary (прозрачное дешифрование)
    const retrieved = await getFileBinary({
      client,
      clinicId: 101,
      fileId: registeredEncrypted.id,
      driver: memoryDriver,
      masterKey: MASTER_TEST_KEY,
    });

    assert.deepEqual(retrieved.buffer, plaintextPayload, 'Дешифрованный буфер должен в точности совпадать с исходным текстом');
    console.log(`   OK: Объект физически зашифрован AES-256-GCM и прозрачно дешифрован при валидном доступе`);

    // 4. Криптографическая изоляция тенантов (Cross-Tenant Attack Rejection)
    console.log(`4. [${dialect}] Криптографическая изоляция ключей (HKDF + AES-GCM Tag Check)`);
    const tenantKeyClinic1 = deriveTenantKey(101, MASTER_TEST_KEY);
    const tenantKeyClinic2 = deriveTenantKey(999, MASTER_TEST_KEY);
    assert.notDeepEqual(tenantKeyClinic1, tenantKeyClinic2, 'Ключи разных клиник должны быть криптографически независимы');

    // Попытка дешифровать ключом другой клиники
    assert.throws(
      () => decryptBuffer(rawStored, tenantKeyClinic2),
      /Decryption failed: authentication tag verification error/,
      'Дешифрование ключом чужого тенанта обязано вызвать ошибку проверки аутентификации'
    );
    console.log(`   OK: Ключ другого тенанта физически не способен расшифровать зашифрованный файл`);

    // 5. Криптографически подписанные URL (HMAC-SHA256 Signed URLs)
    console.log(`5. [${dialect}] Signed URLs (HMAC-SHA256, TTL, изоляция)`);
    const signedUrlObj = await createFileSignedUrl({
      client,
      clinicId: 101,
      fileId: registeredEncrypted.id,
      action: 'download',
      expiresInSeconds: 600, // 10 минут
      masterKey: MASTER_TEST_KEY,
    });

    assert.ok(signedUrlObj.url.includes('sig='), 'URL должен содержать подпись');
    assert.ok(signedUrlObj.signature, 'Объект должен содержать HMAC-подпись');

    // Валидация легитимного URL
    const validCheck = await verifyFileSignedUrl({
      clinicId: 101,
      fileId: registeredEncrypted.id,
      storageKey: registeredEncrypted.storageKey,
      action: 'download',
      expires: signedUrlObj.expires,
      signature: signedUrlObj.signature,
      masterKey: MASTER_TEST_KEY,
    });
    assert.equal(validCheck.valid, true, 'Легитимный Signed URL должен быть валиден');

    // Валидация истёкшего URL
    const expiredCheck = await verifyFileSignedUrl({
      clinicId: 101,
      fileId: registeredEncrypted.id,
      storageKey: registeredEncrypted.storageKey,
      action: 'download',
      expires: Math.floor(Date.now() / 1000) - 10, // 10 секунд назад
      signature: signedUrlObj.signature,
      masterKey: MASTER_TEST_KEY,
    });
    assert.equal(expiredCheck.valid, false, 'Истёкший URL должен быть отклонён');
    assert.equal(expiredCheck.reason, 'expired', 'Причина отказа должна быть expired');

    // Валидация подделки fileId
    const tamperedCheck = await verifyFileSignedUrl({
      clinicId: 101,
      fileId: registeredEncrypted.id + 999, // поддельный ID
      storageKey: registeredEncrypted.storageKey,
      action: 'download',
      expires: signedUrlObj.expires,
      signature: signedUrlObj.signature,
      masterKey: MASTER_TEST_KEY,
    });
    assert.equal(tamperedCheck.valid, false, 'Модифицированный параметр должен вызывать отказ подписи');
    assert.equal(tamperedCheck.reason, 'signature_mismatch');

    // Валидация доступа другой клиники по той же ссылке
    const crossTenantCheck = await verifyFileSignedUrl({
      clinicId: 999, // чужая клиника
      fileId: registeredEncrypted.id,
      storageKey: registeredEncrypted.storageKey,
      action: 'download',
      expires: signedUrlObj.expires,
      signature: signedUrlObj.signature,
      masterKey: MASTER_TEST_KEY,
    });
    assert.equal(crossTenantCheck.valid, false, 'Подписанный URL клиники 101 не должен быть валиден для клиники 999');

    console.log(`   OK: Signed URLs корректно защищены HMAC-SHA256, проверены по времени и изолированы по тенантам`);

  } finally {
    await client.close();
    if (dialect === DIALECTS.SQLITE && dbPath !== ':memory:' && fs.existsSync(dbPath)) {
      try { fs.unlinkSync(dbPath); } catch {}
    }
  }
}

async function testPhysicalLocalStorageDriverWithEncryption() {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование LocalStorageDriver с шифрованием AES-256-GCM`);
  console.log(`--------------------------------------------------------------`);

  const tmpDir = path.join(process.cwd(), `tmp-storage-enc-test-${Date.now()}`);
  const localDriver = new LocalStorageDriver({ rootDir: tmpDir });
  const client = await createDatabaseClient({ dialect: DIALECTS.SQLITE, connectionString: ':memory:' });

  try {
    await initializeFileMetadataSchema(client);

    const sensitiveData = Buffer.from('Рентгеновский снимок перелома бедренной кости. DICOM формат.', 'utf8');
    const sensitiveSha256 = computeBufferSha256(sensitiveData);

    const record = await registerFile({
      client,
      clinicId: 202,
      fileBuffer: sensitiveData,
      fileName: 'xray_femur.dcm',
      mimeType: 'application/dicom',
      linkedEntityType: 'appointment',
      linkedEntityId: 'app-999',
      driver: localDriver,
      encrypt: true,
      masterKey: MASTER_TEST_KEY,
    });

    // Проверяем физический файл на диске
    const physicalPath = localDriver._resolveSafePath(record.storageKey);
    assert.ok(fs.existsSync(physicalPath), 'Файл должен физически существовать на диске');

    const fileOnDisk = fs.readFileSync(physicalPath);
    assert.ok(isEncryptedBuffer(fileOnDisk), 'Физический файл на диске обязан быть зашифрован (HEEW_ENC_V1)');
    assert.notDeepEqual(fileOnDisk, sensitiveData, 'Файл на диске не должен содержать открытый текст');

    // Читаем через getFileBinary
    const result = await getFileBinary({
      client,
      clinicId: 202,
      fileId: record.id,
      driver: localDriver,
      masterKey: MASTER_TEST_KEY,
    });

    assert.deepEqual(result.buffer, sensitiveData, 'Дешифрованное содержимое должно совпадать');
    assert.equal(computeBufferSha256(result.buffer), sensitiveSha256, 'SHA-256 должен точно совпадать');

    console.log(`   OK: Физический файл на диске надёжно зашифрован и успешно восстанавливается при чтении`);
  } finally {
    await client.close();
    try {
      if (fs.existsSync(tmpDir)) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    } catch {}
  }
}

async function runAllFileSecuritySmokeTests() {
  console.log(`=== Запуск тестов D5.2.2: Tenant paths/keys, signed URLs и encryption ===`);

  await runSecurityTestSuiteForDialect(DIALECTS.SQLITE);
  await runSecurityTestSuiteForDialect(DIALECTS.POSTGRES);
  await testPhysicalLocalStorageDriverWithEncryption();

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ БЕЗОПАСНОСТИ ХРАНИЛИЩА (D5.2.2) УСПЕШНО ПРОЙДЕНЫ! `);
  console.log(`==============================================================\n`);
}

runAllFileSecuritySmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.2.2:`, err);
  process.exit(1);
});
