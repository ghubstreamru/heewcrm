import assert from 'node:assert/strict';
import {
  createDatabaseClient,
  SqliteDatabaseClient,
  PostgresDatabaseClient,
} from '../src-server/db/database-client.js';
import {
  DIALECTS,
  buildUpsertQuery,
  sqlIlike,
  getTableNamesQuery,
} from '../src-server/db/dialect.js';

console.log('=== Запуск тестов D5.1.2: Dual-Environment Integration Tests ===\n');

/**
 * Universal Contract Test Suite
 * Runs identically on both SQLite and PostgreSQL database clients
 */
async function runContractSuite(client, dialectName) {
  console.log(`\n--------------------------------------------------------------`);
  console.log(`  Запуск контрактов для диалекта: [${dialectName.toUpperCase()}]`);
  console.log(`--------------------------------------------------------------`);

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const p1 = isPg ? '$1' : '?';

  // Contract 1: DDL Table Creation
  console.log(`1. [${dialectName}] DDL создание таблиц`);
  await client.exec(`
    CREATE TABLE clinic_records (
      id INTEGER PRIMARY KEY,
      clinic_id INTEGER NOT NULL,
      title VARCHAR(255) NOT NULL,
      status VARCHAR(50) NOT NULL,
      code VARCHAR(100) UNIQUE
    )
  `);

  const tablesQuery = getTableNamesQuery(client.dialect);
  const tables = await client.all(tablesQuery);
  const hasTable = tables.some((t) => t.name === 'clinic_records' || t.table_name === 'clinic_records');
  assert.ok(hasTable, `Таблица clinic_records должна быть создана в ${dialectName}`);
  console.log(`   OK: Таблица создана, найдена в каталоге схемы`);

  // Contract 2: Insert & ID Retrieval
  console.log(`2. [${dialectName}] Insert и извлечение сгенерированного ID`);
  const insertSql = isPg
    ? 'INSERT INTO clinic_records (clinic_id, title, status, code) VALUES ($1, $2, $3, $4) RETURNING id'
    : 'INSERT INTO clinic_records (clinic_id, title, status, code) VALUES (?, ?, ?, ?)';

  const insRes = await client.run(insertSql, [101, 'Первая запись', 'active', 'REC-001']);
  assert.ok(insRes.id != null && insRes.id > 0, `ID должен быть положительным числом, получено: ${insRes.id}`);
  assert.equal(insRes.changes, 1, 'changes должно быть равно 1');
  const recordId1 = insRes.id;
  console.log(`   OK: Запись вставлена, ID: ${recordId1}, changes: ${insRes.changes}`);

  // Contract 3: Parameterized Queries
  console.log(`3. [${dialectName}] Параметризованные выборки (get и all)`);
  const selectOneSql = isPg
    ? 'SELECT id, clinic_id, title, status, code FROM clinic_records WHERE clinic_id = $1 AND id = $2'
    : 'SELECT id, clinic_id, title, status, code FROM clinic_records WHERE clinic_id = ? AND id = ?';

  const row = await client.get(selectOneSql, [101, recordId1]);
  assert.ok(row, 'Запись должна быть найдена');
  assert.equal(row.title, 'Первая запись');
  assert.equal(row.status, 'active');
  assert.equal(row.code, 'REC-001');

  const selectAllSql = isPg
    ? 'SELECT id, clinic_id, title, status FROM clinic_records WHERE clinic_id = $1'
    : 'SELECT id, clinic_id, title, status FROM clinic_records WHERE clinic_id = ?';

  const rows = await client.all(selectAllSql, [101]);
  assert.equal(rows.length, 1, 'all() должен вернуть 1 строку');
  console.log(`   OK: get() и all() корректно вернули данные`);

  // Contract 4: Update & Affected Rows Count
  console.log(`4. [${dialectName}] Update и подсчёт изменённых строк`);
  const updateSql = isPg
    ? 'UPDATE clinic_records SET status = $1 WHERE clinic_id = $2 AND id = $3'
    : 'UPDATE clinic_records SET status = ? WHERE clinic_id = ? AND id = ?';

  const updRes = await client.run(updateSql, ['archived', 101, recordId1]);
  assert.equal(updRes.changes, 1, 'updRes.changes должно быть равно 1');
  console.log(`   OK: Статус обновлён, changes: ${updRes.changes}`);

  // Contract 5: Upsert (DO UPDATE & DO NOTHING)
  console.log(`5. [${dialectName}] Upsert с обработкой конфликтов (DO UPDATE / DO NOTHING)`);
  const upsertUpdateSql = buildUpsertQuery({
    table: 'clinic_records',
    columns: ['clinic_id', 'title', 'status', 'code'],
    conflictColumns: ['code'],
    updateColumns: ['title', 'status'],
    dialect: client.dialect,
  });

  const upsertRes1 = await client.run(upsertUpdateSql, [101, 'Обновлённый заголовок', 'active', 'REC-001']);
  assert.equal(upsertRes1.changes, 1, 'Upsert update changes должно быть 1');

  const upsertNothingSql = buildUpsertQuery({
    table: 'clinic_records',
    columns: ['clinic_id', 'title', 'status', 'code'],
    conflictColumns: ['code'],
    updateColumns: [], // DO NOTHING
    dialect: client.dialect,
  });

  const upsertRes2 = await client.run(upsertNothingSql, [101, 'Игнорируемая запись', 'draft', 'REC-001']);
  assert.equal(upsertRes2.changes, 0, 'DO NOTHING changes должно быть 0');
  console.log(`   OK: Upsert DO UPDATE и DO NOTHING отработали корректно`);

  // Contract 6: Transactions Commit (Atomicity)
  console.log(`6. [${dialectName}] Транзакции: атомарный COMMIT`);
  await client.withTransaction(async (tx) => {
    await tx.run(insertSql, [101, 'Транзакционная запись 1', 'active', 'REC-TX-1']);
    await tx.run(insertSql, [101, 'Транзакционная запись 2', 'active', 'REC-TX-2']);
  });

  const txRows = await client.all(selectAllSql, [101]);
  assert.equal(txRows.length, 3, 'После коммита должно быть 3 записи');
  console.log(`   OK: Все транзакционные записи успешно зафиксированы`);

  // Contract 7: Transactions Rollback (Failure Isolation)
  console.log(`7. [${dialectName}] Транзакции: откат ROLLBACK при ошибке`);
  let errorCaught = false;
  try {
    await client.withTransaction(async (tx) => {
      await tx.run(insertSql, [101, 'Запись перед падением', 'active', 'REC-FAIL']);
      throw new Error('Имитация непредвиденного сбоя в бизнес-логике');
    });
  } catch {
    errorCaught = true;
  }

  assert.ok(errorCaught, 'Исключение должно быть перехвачено');
  const findFailedSql = isPg
    ? 'SELECT id FROM clinic_records WHERE code = $1'
    : 'SELECT id FROM clinic_records WHERE code = ?';

  const rolledBackRow = await client.get(findFailedSql, ['REC-FAIL']);
  assert.equal(rolledBackRow, null, 'Запись из упавшей транзакции должна быть полностью откатана');
  console.log(`   OK: ROLLBACK успешно изолировал сбой, повреждения данных нет`);

  // Contract 8: Case-Insensitive Matching (ILIKE / LIKE)
  console.log(`8. [${dialectName}] Регистронезависимый поиск`);
  const ilikeClause = sqlIlike('code', p1, client.dialect);
  const searchSql = `SELECT id, code, title FROM clinic_records WHERE ${ilikeClause}`;
  const foundBySearch = await client.all(searchSql, ['%rec-tx%']);
  assert.ok(foundBySearch.length >= 2, `Поиск по коду в нижнем регистре должен найти записи REC-TX-* в ${dialectName}`);
  console.log(`   OK: Регистронезависимый поиск вернул ${foundBySearch.length} совпадений`);

  // Contract 9: Tenant Isolation (Multi-Tenancy)
  console.log(`9. [${dialectName}] Изоляция клиник (Tenant Isolation)`);
  // Insert row for Clinic 202
  await client.run(insertSql, [202, 'Запись другой клиники', 'active', 'REC-OTHER-CLINIC']);

  const clinic101Rows = await client.all(selectAllSql, [101]);
  const clinic202Rows = await client.all(selectAllSql, [202]);

  assert.equal(clinic202Rows.length, 1, 'Клиника 202 должна видеть только свою запись');
  assert.ok(
    clinic101Rows.every((r) => r.clinic_id === 101),
    'Клиника 101 не должна видеть данные клиники 202'
  );
  console.log(`   OK: Изоляция между клиниками 101 и 202 строго соблюдена`);

  // Contract 10: Delete & Changes Count
  console.log(`10. [${dialectName}] Delete и удаление данных`);
  const deleteSql = isPg
    ? 'DELETE FROM clinic_records WHERE clinic_id = $1 AND id = $2'
    : 'DELETE FROM clinic_records WHERE clinic_id = ? AND id = ?';

  const delRes = await client.run(deleteSql, [101, recordId1]);
  assert.equal(delRes.changes, 1, 'changes при удалении должно быть 1');
  const deletedCheck = await client.get(selectOneSql, [101, recordId1]);
  assert.equal(deletedCheck, null, 'Удалённая запись не должна существовать');
  console.log(`    OK: Запись удалена, changes: ${delRes.changes}`);

  await client.close();
  console.log(`>>> ВСЕ 10 КОНТРАКТОВ ДЛЯ [${dialectName.toUpperCase()}] УСПЕШНО ПРОЙДЕНЫ!`);
}

async function main() {
  // Test Environment 1: SQLite
  const sqliteClient = await createDatabaseClient({ dialect: DIALECTS.SQLITE });
  assert.ok(sqliteClient instanceof SqliteDatabaseClient);
  await runContractSuite(sqliteClient, 'SQLite');

  // Test Environment 2: PostgreSQL
  const postgresClient = await createDatabaseClient({ dialect: DIALECTS.POSTGRES });
  assert.ok(postgresClient instanceof PostgresDatabaseClient);
  await runContractSuite(postgresClient, 'PostgreSQL');

  console.log('\n==============================================================');
  console.log('  ВСЕ ДВУХСРЕДНЫЕ ИНТЕГРАЦИОННЫЕ ТЕСТЫ (D5.1.2) ПРОЙДЕНЫ!     ');
  console.log('==============================================================\n');
}

main().catch((err) => {
  console.error('[CRITICAL] Ошибка при выполнении контрактных тестов:', err);
  process.exit(1);
});
