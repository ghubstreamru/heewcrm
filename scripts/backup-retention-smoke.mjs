import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import {
  initializeBackupRegistrySchema,
  createEncryptedBackup,
  verifyBackupIntegrity,
  pruneExpiredBackups,
  listBackups,
  getBackupDetails,
  BACKUP_TIERS,
  BACKUP_STATUS,
} from '../src-server/backup/backup-service.js';
import { BACKUP_MAGIC_HEADER } from '../src-server/backup/backup-crypto.js';

process.env.HEEW_BACKUP_ENCRYPTION_KEY = 'test_secret_master_key_for_retention_suite_32b_minimum';

async function runBackupTestSuiteForDialect(dialect) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Тестирование Encrypted Backups & Retention Tiers (D5.4.1) [${dialect.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  let dbPath = ':memory:';
  let tempDbFile = null;
  const testDir = path.join(process.cwd(), `tmp-test-backups-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  fs.mkdirSync(testDir, { recursive: true });

  if (dialect === DIALECTS.SQLITE) {
    tempDbFile = path.join(testDir, 'source.db');
    dbPath = tempDbFile;
  }

  const client = await createDatabaseClient({ dialect, connectionString: dbPath, filename: dbPath });

  try {
    // 1. Инициализация схемы реестра бэкапов и тестовых данных
    console.log(`1. [${dialect}] Инициализация схемы database_backups и тестовых таблиц`);
    await initializeBackupRegistrySchema(client);

    // Создаем тестовую таблицу с данными клиники
    const isPg = client.dialect === DIALECTS.POSTGRES;
    if (isPg) {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS test_medical_records (
          id SERIAL PRIMARY KEY,
          clinic_id INTEGER NOT NULL,
          diagnosis TEXT NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `);
      await client.run('INSERT INTO test_medical_records (clinic_id, diagnosis) VALUES ($1, $2)', [101, 'Parvovirus enteritis']);
      await client.run('INSERT INTO test_medical_records (clinic_id, diagnosis) VALUES ($1, $2)', [101, 'Otitis externa']);
    } else {
      await client.exec(`
        CREATE TABLE IF NOT EXISTS test_medical_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          clinic_id INTEGER NOT NULL,
          diagnosis TEXT NOT NULL,
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
      `);
      await client.run('INSERT INTO test_medical_records (clinic_id, diagnosis) VALUES (?, ?)', [101, 'Parvovirus enteritis']);
      await client.run('INSERT INTO test_medical_records (clinic_id, diagnosis) VALUES (?, ?)', [101, 'Otitis externa']);
    }
    console.log(`   OK: Схема database_backups и тестовые данные успешно созданы`);

    // 2. Создание шифрованного бэкапа (AES-256-GCM)
    console.log(`2. [${dialect}] Создание шифрованного бэкапа и проверка контейнера HEEW_BAK_V1`);
    const backup1 = await createEncryptedBackup({
      client,
      backupDir: testDir,
      tier: BACKUP_TIERS.DAILY,
      sourceFilePath: tempDbFile,
    });

    assert.ok(backup1.backupId);
    assert.ok(fs.existsSync(backup1.encryptedPath), 'Шифрованный файл обязателен на диске');
    assert.ok(fs.existsSync(backup1.manifestPath), 'Манифест обязателен на диске');

    // Проверяем заголовок контейнера
    const fileHeader = Buffer.alloc(BACKUP_MAGIC_HEADER.length);
    const fd = fs.openSync(backup1.encryptedPath, 'r');
    fs.readSync(fd, fileHeader, 0, BACKUP_MAGIC_HEADER.length, 0);
    fs.closeSync(fd);
    assert.ok(fileHeader.equals(BACKUP_MAGIC_HEADER), 'Заголовок файла обязан быть HEEW_BAK_V1');

    // Проверяем запись в реестре
    const regEntry = await getBackupDetails({ client, backupId: backup1.backupId });
    assert.equal(regEntry.backupId, backup1.backupId);
    assert.equal(regEntry.tier, BACKUP_TIERS.DAILY);
    assert.equal(regEntry.status, BACKUP_STATUS.COMPLETED);
    assert.equal(regEntry.isEncrypted, true);
    assert.ok(regEntry.plainChecksumSha256);
    assert.ok(regEntry.encryptedChecksumSha256);

    console.log(`   OK: Бэкап надёжно зашифрован (AES-256-GCM) с регистрацией в БД`);

    // 3. Верификация целостности (Integrity Verification)
    console.log(`3. [${dialect}] Проверка целостности бэкапа (verifyBackupIntegrity)`);
    const verification = await verifyBackupIntegrity({
      client,
      backupId: backup1.backupId,
      encryptedPath: backup1.encryptedPath,
      manifestPath: backup1.manifestPath,
    });

    assert.equal(verification.valid, true);
    assert.equal(verification.authTagValid, true);
    assert.equal(verification.plainChecksumSha256, backup1.manifest.plainChecksumSha256);
    console.log(`   OK: Контрольные суммы и криптографический Auth Tag подтверждены`);

    // 4. Защита от подделки и повреждения данных (Tamper Resistance)
    console.log(`4. [${dialect}] Проверка защиты от повреждений и подделки (Tamper Resistance)`);
    const tamperedPath = `${backup1.encryptedPath}.tampered`;
    const encryptedBytes = fs.readFileSync(backup1.encryptedPath);
    // Инвертируем один байт в области шифротекста
    encryptedBytes[encryptedBytes.length - 5] ^= 0xff;
    fs.writeFileSync(tamperedPath, encryptedBytes);

    await assert.rejects(
      async () => {
        await verifyBackupIntegrity({
          client,
          encryptedPath: tamperedPath,
          manifestPath: backup1.manifestPath,
        });
      },
      /Authenticated decryption failed|bad auth tag|checksum mismatch/i,
      'Повреждение даже 1 байта обязано приводить к отбраковке копии'
    );
    try { fs.unlinkSync(tamperedPath); } catch {}
    console.log(`   OK: Любое повреждение или подделка байтов мгновенно выявляется GCM-тегом`);

    // 5. Многоуровневое хранение (Retention Tiers)
    console.log(`5. [${dialect}] Разделение по уровням хранения (hourly, daily, weekly, monthly)`);
    const hourlyBackup = await createEncryptedBackup({
      client,
      backupDir: testDir,
      tier: BACKUP_TIERS.HOURLY,
      sourceFilePath: tempDbFile,
    });
    const weeklyBackup = await createEncryptedBackup({
      client,
      backupDir: testDir,
      tier: BACKUP_TIERS.WEEKLY,
      sourceFilePath: tempDbFile,
    });
    const monthlyBackup = await createEncryptedBackup({
      client,
      backupDir: testDir,
      tier: BACKUP_TIERS.MONTHLY,
      sourceFilePath: tempDbFile,
    });

    const listAll = await listBackups({ client });
    assert.equal(listAll.length, 4, 'Все 4 бэкапа должны присутствовать в реестре');

    const hourlyEntry = listAll.find((b) => b.backupId === hourlyBackup.backupId);
    assert.equal(hourlyEntry.tier, BACKUP_TIERS.HOURLY);
    // Hourly срок жизни: ~24ч
    const hourlyExpiry = new Date(hourlyEntry.expiresAt).getTime();
    const hourlyCreated = new Date(hourlyEntry.startedAt).getTime();
    const hoursDiff = (hourlyExpiry - hourlyCreated) / 3600000;
    assert.ok(Math.abs(hoursDiff - 24) < 1, 'Hourly бэкап должен иметь срок хранения 24 часа');

    console.log(`   OK: Многоуровневые сроки хранения рассчитаны строго по регламенту`);

    // 6. Ротация и очистка просроченных копий (pruneExpiredBackups)
    console.log(`6. [${dialect}] Автоматическая ротация (pruning) и защитный инвариант`);
    // Искусственно устанавливаем дату истечения в прошлое для hourly и weekly
    const pastDateIso = '2020-01-01T00:00:00.000Z';
    const expireSql = isPg
      ? 'UPDATE database_backups SET expires_at = $1 WHERE backup_id = $2'
      : 'UPDATE database_backups SET expires_at = ? WHERE backup_id = ?';
    await client.run(expireSql, [pastDateIso, hourlyBackup.backupId]);
    await client.run(expireSql, [pastDateIso, weeklyBackup.backupId]);

    // Проверяем dryRun (пробный прогон без удаления)
    const dryRunResult = await pruneExpiredBackups({
      client,
      backupDir: testDir,
      now: new Date(),
      dryRun: true,
    });
    assert.equal(dryRunResult.dryRun, true);
    assert.equal(dryRunResult.prunedCount, 2);
    assert.ok(fs.existsSync(hourlyBackup.encryptedPath), 'Файлы не должны удаляться при dryRun');

    // Реальный запуск очистки
    const pruneResult = await pruneExpiredBackups({
      client,
      backupDir: testDir,
      now: new Date(),
      minimumBackupsToKeep: 1,
      dryRun: false,
    });
    assert.equal(pruneResult.prunedCount, 2);

    // Файлы удалены с диска
    assert.equal(fs.existsSync(hourlyBackup.encryptedPath), false);
    assert.equal(fs.existsSync(weeklyBackup.encryptedPath), false);

    // В реестре статус изменился на 'pruned'
    const prunedHourly = await getBackupDetails({ client, backupId: hourlyBackup.backupId });
    assert.equal(prunedHourly.status, BACKUP_STATUS.PRUNED);

    // Проверка защитного инварианта: если все оставшиеся бэкапы просрочены,
    // последний валидный бэкап НИКОГДА не удаляется
    await client.run(expireSql, [pastDateIso, backup1.backupId]);
    await client.run(expireSql, [pastDateIso, monthlyBackup.backupId]);

    // Запускаем очистку с требованием сохранить минимум 1
    const safetyPrune = await pruneExpiredBackups({
      client,
      backupDir: testDir,
      now: new Date(),
      minimumBackupsToKeep: 1,
    });
    // Из 2 оставшихся удалится только 1, а последний будет строго сохранен!
    assert.equal(safetyPrune.prunedCount, 1);
    assert.equal(safetyPrune.preservedCount, 1);

    const activeBackups = await listBackups({ client, status: BACKUP_STATUS.COMPLETED });
    assert.equal(activeBackups.length, 1, 'Строго 1 последний бэкап обязан сохраниться для защиты от полной потери данных');

    console.log(`   OK: Ротация успешно очистила просроченные копии, защитный инвариант соблюдён`);

  } finally {
    await client.close();
    if (fs.existsSync(testDir)) {
      try {
        fs.rmSync(testDir, { recursive: true, force: true });
      } catch {}
    }
  }
}

async function runAllBackupSmokeTests() {
  console.log(`=== Запуск тестов D5.4.1: Encrypted Backups & Retention Tiers ===`);

  await runBackupTestSuiteForDialect(DIALECTS.SQLITE);
  await runBackupTestSuiteForDialect(DIALECTS.POSTGRES);

  console.log(`\n==============================================================`);
  console.log(`  ВСЕ ТЕСТЫ ШИФРОВАННЫХ БЭКАПОВ И РОТАЦИИ (D5.4.1) ПРОЙДЕНЫ!  `);
  console.log(`==============================================================\n`);
}

runAllBackupSmokeTests().catch((err) => {
  console.error(`[CRITICAL] Ошибка при выполнении тестов D5.4.1:`, err);
  process.exit(1);
});
