import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createDatabaseClient } from '../src-server/db/database-client.js';
import { DIALECTS } from '../src-server/db/dialect.js';
import { executeRollbackRehearsal } from '../src-server/db/transfer/rehearsal-engine.js';
import { computeFileSha256 } from '../src-server/db/transfer/backup-manager.js';

console.log('=== Запуск тестов D5.1.3: Database Transfer, Verification и Rollback Rehearsal ===\n');

const testDir = path.resolve(process.cwd(), 'backups', 'rehearsal-tests');
if (!fs.existsSync(testDir)) {
  fs.mkdirSync(testDir, { recursive: true });
}

const testDbPath = path.join(testDir, `test-source-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.sqlite`);

async function setupTestSourceDatabase() {
  const client = await createDatabaseClient({
    dialect: DIALECTS.SQLITE,
    filename: testDbPath,
  });

  // 1. Создание схемы таблиц
  await client.exec(`
    CREATE TABLE clinics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      city TEXT DEFAULT 'Москва',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL,
      username TEXT NOT NULL,
      role TEXT DEFAULT 'doctor',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (clinic_id) REFERENCES clinics(id)
    );

    CREATE TABLE clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (clinic_id) REFERENCES clinics(id)
    );

    CREATE TABLE pets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL,
      client_id INTEGER NOT NULL,
      alias TEXT NOT NULL,
      species TEXT DEFAULT 'dog',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (clinic_id) REFERENCES clinics(id)
    );

    CREATE TABLE clinic_appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL,
      client_id INTEGER NOT NULL,
      pet_id INTEGER NOT NULL,
      status TEXT DEFAULT 'scheduled',
      scheduled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (pet_id) REFERENCES pets(id),
      FOREIGN KEY (clinic_id) REFERENCES clinics(id)
    );

    CREATE TABLE medical_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL,
      client_id INTEGER NOT NULL,
      pet_id INTEGER NOT NULL,
      diagnosis TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (pet_id) REFERENCES pets(id),
      FOREIGN KEY (clinic_id) REFERENCES clinics(id)
    );

    CREATE TABLE invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL,
      appointment_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      status TEXT DEFAULT 'paid',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (appointment_id) REFERENCES clinic_appointments(id),
      FOREIGN KEY (clinic_id) REFERENCES clinics(id)
    );
  `);

  // 2. Наполнение многоклиничными репрезентативными данными
  // Клиника 101
  await client.run("INSERT INTO clinics (id, name, city) VALUES (101, 'Центральный Госпиталь', 'Москва')");
  await client.run("INSERT INTO clinics (id, name, city) VALUES (102, 'Северный Филиал', 'Санкт-Петербург')");

  // Пользователи
  await client.run("INSERT INTO users (clinic_id, username, role) VALUES (101, 'owner101', 'owner')");
  await client.run("INSERT INTO users (clinic_id, username, role) VALUES (101, 'doc101', 'doctor')");
  await client.run("INSERT INTO users (clinic_id, username, role) VALUES (102, 'owner102', 'owner')");

  // Клиенты
  await client.run("INSERT INTO clients (clinic_id, full_name, phone) VALUES (101, 'Иван Иванов', '+79991112233')");
  await client.run("INSERT INTO clients (clinic_id, full_name, phone) VALUES (101, 'Мария Смирнова', '+79992223344')");
  await client.run("INSERT INTO clients (clinic_id, full_name, phone) VALUES (102, 'Алексей Попов', '+79993334455')");

  // Питомцы
  await client.run("INSERT INTO pets (clinic_id, client_id, alias, species) VALUES (101, 1, 'Барсик', 'cat')");
  await client.run("INSERT INTO pets (clinic_id, client_id, alias, species) VALUES (101, 2, 'Рекс', 'dog')");
  await client.run("INSERT INTO pets (clinic_id, client_id, alias, species) VALUES (102, 3, 'Кеша', 'bird')");

  // Приёмы
  await client.run("INSERT INTO clinic_appointments (clinic_id, client_id, pet_id, status) VALUES (101, 1, 1, 'completed')");
  await client.run("INSERT INTO clinic_appointments (clinic_id, client_id, pet_id, status) VALUES (101, 2, 2, 'in_progress')");
  await client.run("INSERT INTO clinic_appointments (clinic_id, client_id, pet_id, status) VALUES (102, 3, 3, 'scheduled')");

  // Медкарты
  await client.run("INSERT INTO medical_records (clinic_id, client_id, pet_id, diagnosis) VALUES (101, 1, 1, 'Плановый осмотр, здоров')");
  await client.run("INSERT INTO medical_records (clinic_id, client_id, pet_id, diagnosis) VALUES (101, 2, 2, 'Аллергический дерматит')");

  // Счета
  await client.run("INSERT INTO invoices (clinic_id, appointment_id, amount, status) VALUES (101, 1, 1500.0, 'paid')");
  await client.run("INSERT INTO invoices (clinic_id, appointment_id, amount, status) VALUES (101, 2, 3200.5, 'pending')");

  return client;
}

async function main() {
  console.log('[INFO] Подготовка тестовой базы данных SQLite...');
  const sourceClient = await setupTestSourceDatabase();
  console.log('[OK] Исходная база успешно наполнена (7 таблиц, 2 клиники).\n');

  const initialSourceChecksum = computeFileSha256(testDbPath);
  console.log(`[INFO] Исходная контрольная сумма (SHA-256): ${initialSourceChecksum}`);

  const targetClient = await createDatabaseClient({
    dialect: DIALECTS.POSTGRES,
  });

  console.log('\n--- Запуск сквозного сценария репетиции (Rollback Rehearsal) ---');

  const rehearsalReport = await executeRollbackRehearsal({
    sourceClient,
    targetClient,
    backupDir: path.join(testDir, 'snapshots'),
    sourceDbPath: testDbPath,
    simulateFailure: true,
    onStep: (step, desc) => {
      console.log(`[STEP] ${step}: ${desc}`);
    },
  });

  console.log('\n--- Проверка результатов репетиции ---');

  // 1. Проверка фазы 1 (Backup)
  assert.equal(rehearsalReport.phases.phase1_backup.status, 'SUCCESS');
  assert.equal(rehearsalReport.phases.phase1_backup.totalTables, 7);
  assert.ok(rehearsalReport.phases.phase1_backup.totalRows >= 17);
  assert.ok(fs.existsSync(rehearsalReport.phases.phase1_backup.snapshotPath));
  assert.ok(fs.existsSync(rehearsalReport.phases.phase1_backup.manifestPath));
  console.log('[OK] Фаза 1 (Снапшот и Манифест) подтверждена');

  // 2. Проверка фазы 2 (Transfer)
  assert.equal(rehearsalReport.phases.phase2_transfer.status, 'SUCCESS');
  assert.equal(rehearsalReport.phases.phase2_transfer.totalTables, 7);
  console.log(`[OK] Фаза 2 (Перенос) завершена за ${rehearsalReport.phases.phase2_transfer.durationMs} мс`);

  // 3. Проверка фазы 3 (4-Level Verification)
  const vReport = rehearsalReport.phases.phase3_verification;
  assert.equal(vReport.status, 'SUCCESS');
  assert.equal(vReport.passed, true);
  assert.equal(vReport.discrepancies.length, 0);

  // Level 1: Row Counts
  assert.equal(vReport.levels.level1_rowCounts.passed, true);
  console.log('   OK: Уровень 1 — Потабличная сверка COUNT(*) 100% совпадение');

  // Level 2: Tenant Totals
  assert.equal(vReport.levels.level2_tenantTotals.passed, true);
  console.log('   OK: Уровень 2 — Изоляция тенантов (clinic_id) 100% совпадение');

  // Level 3: Orphan Checks
  assert.equal(vReport.levels.level3_orphanChecks.passed, true);
  console.log('   OK: Уровень 3 — Ссылочная целостность (0 висячих FK)');

  // Level 4: Cryptographic Sample Hashes
  assert.equal(vReport.levels.level4_sampleHashes.passed, true);
  console.log('   OK: Уровень 4 — Контрольные суммы строк SHA-256 100% совпадение');

  // 4. Проверка фазы 4 (Rollback)
  assert.equal(rehearsalReport.phases.phase4_rollback.status, 'SUCCESS');
  assert.equal(rehearsalReport.phases.phase4_rollback.targetCleaned, true);
  assert.equal(rehearsalReport.phases.phase4_rollback.sourceRestored, true);
  console.log('[OK] Фаза 4 (Имитация сбоя и Rollback) выполнена успешно');

  // 5. Проверка фазы 5 (Post-Rollback Integrity)
  assert.equal(rehearsalReport.phases.phase5_integrity.status, 'SUCCESS');
  assert.equal(rehearsalReport.phases.phase5_integrity.sourceStatePreserved, true);
  const postRollbackChecksum = computeFileSha256(testDbPath);
  assert.equal(
    postRollbackChecksum,
    rehearsalReport.phases.phase1_backup.checksumSha256,
    'Контрольная сумма исходной БД после отката должна совпадать с эталонным снапшотом'
  );

  // Дополнительная верификация: открываем восстановленную БД и проверяем строки
  const restoredClient = await createDatabaseClient({
    dialect: DIALECTS.SQLITE,
    filename: testDbPath,
  });
  const clientsCount = await restoredClient.get('SELECT COUNT(*) as cnt FROM clients');
  assert.equal(Number(clientsCount.cnt), 3, 'Восстановленная база должна содержать 3 клиентов');
  await restoredClient.close();

  console.log(`[OK] Фаза 5 — Эталонная целостность исходной БД подтверждена (${postRollbackChecksum})`);

  // Закрытие соединений
  try {
    await sourceClient.close();
  } catch {
    // already closed during restore
  }
  await targetClient.close();

  // Удаление временных файлов теста
  try {
    fs.rmSync(testDir, { recursive: true, force: true });
  } catch {
    // ignore
  }

  console.log('\n==============================================================');
  console.log('  ВСЕ ТЕСТЫ РЕПЕТИЦИИ МИГРАЦИИ И ОТКАТА (D5.1.3) ПРОЙДЕНЫ!    ');
  console.log('==============================================================\n');
}

main().catch((err) => {
  console.error('[CRITICAL] Сбой при проведении репетиции переноса данных:', err);
  // Cleanup on error
  try {
    fs.rmSync(testDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
  process.exit(1);
});
