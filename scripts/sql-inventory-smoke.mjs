import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  runInventoryScan,
  generateMarkdownReport,
  INVENTORY_CATEGORIES,
} from '../src-server/db/dialect-inventory.js';
import {
  DIALECTS,
  getDatabaseDialect,
  isSqlite,
  isPostgres,
  sqlNow,
  sqlCurrentTimestamp,
  sqlDateFormat,
  sqlJsonExtract,
  sqlIlike,
  sqlBooleanLiteral,
  beginTransactionSql,
  buildUpsertQuery,
  normalizeInsertResult,
  getTableNamesQuery,
} from '../src-server/db/dialect.js';

console.log('=== Запуск тестов D5.1.1: Инвентаризация SQL и Dialect Helpers ===\n');

// 1. Проверка сканирования кодовой базы
console.log('=== 1. Проверка работы статического сканера кодовой базы ===');
const rootDir = process.cwd();
const summary = runInventoryScan(rootDir);

assert.ok(summary.scannedFilesCount > 50, `Ожидалось > 50 файлов, получено: ${summary.scannedFilesCount}`);
assert.ok(summary.totalFindings > 200, `Ожидалось > 200 вхождений, получено: ${summary.totalFindings}`);
console.log(`OK: Просканировано ${summary.scannedFilesCount} файлов, найдено ${summary.totalFindings} вхождений`);

// 2. Проверка покрытия всех 9 категорий
console.log('\n=== 2. Проверка покрытия всех 9 диалектных категорий ===');
for (const catKey of Object.keys(INVENTORY_CATEGORIES)) {
  const count = summary.categoryCounts[catKey];
  assert.ok(count != null, `Категория ${catKey} отсутствует в сводке`);
  assert.ok(count > 0, `Категория ${catKey} должна иметь > 0 вхождений в проекте (найдено: ${count})`);
  console.log(`OK: Категория ${catKey} -> ${count} вхождений`);
}

// 3. Проверка генерации Markdown отчёта
console.log('\n=== 3. Проверка генерации Markdown документа инвентаризации ===');
const md = generateMarkdownReport(summary, rootDir);
assert.ok(md.includes('# Инвентаризация SQLite-специфичного SQL'), 'Отчёт должен содержать заголовок');
assert.ok(md.includes('AUTOINCREMENT Primary Keys'), 'Отчёт должен содержать категорию AUTOINCREMENT');
assert.ok(md.includes('BEGIN IMMEDIATE'), 'Отчёт должен содержать анализ BEGIN IMMEDIATE');
assert.ok(md.includes('SELECT id, status, paid_amount FROM clinic_invoices WHERE id = $1 FOR UPDATE'), 'Отчёт должен содержать пример FOR UPDATE');
console.log(`OK: Markdown-отчёт сгенерирован (${md.length} символов)`);

// 4. Проверка диалектов по умолчанию
console.log('\n=== 4. Проверка детекции диалекта по умолчанию ===');
assert.equal(getDatabaseDialect(), DIALECTS.SQLITE, 'Диалект по умолчанию должен быть sqlite');
assert.equal(isSqlite(), true, 'isSqlite() должен быть true');
assert.equal(isPostgres(), false, 'isPostgres() должен быть false');
console.log('OK: Диалект по умолчанию корректно определяется как sqlite');

// 5. Проверка хелперов sqlNow и sqlCurrentTimestamp
console.log('\n=== 5. Проверка генерации временных функций ===');
assert.equal(sqlNow(DIALECTS.SQLITE), "datetime('now')", 'sqlNow для sqlite');
assert.equal(sqlNow(DIALECTS.POSTGRES), 'NOW()', 'sqlNow для postgres');
assert.equal(sqlCurrentTimestamp(), 'CURRENT_TIMESTAMP');
console.log('OK: sqlNow() и CURRENT_TIMESTAMP возвращают диалектные выражения');

// 6. Проверка sqlDateFormat
console.log('\n=== 6. Проверка sqlDateFormat ===');
const sqliteFormat = sqlDateFormat('created_at', '%Y-%m-%d', DIALECTS.SQLITE);
assert.equal(sqliteFormat, "strftime('%Y-%m-%d', created_at)", 'SQLite strftime format');
const pgFormat = sqlDateFormat('created_at', '%Y-%m-%d %H:%M:%S', DIALECTS.POSTGRES);
assert.equal(pgFormat, "to_char(created_at, 'YYYY-MM-DD HH24:MI:SS')", 'Postgres to_char format');
console.log('OK: sqlDateFormat корректно преобразует маски даты');

// 7. Проверка sqlJsonExtract
console.log('\n=== 7. Проверка sqlJsonExtract ===');
assert.equal(sqlJsonExtract('payload', '$.client.name', DIALECTS.SQLITE), "json_extract(payload, '$.client.name')");
assert.equal(sqlJsonExtract('payload', 'client.name', DIALECTS.POSTGRES), "payload->>'client.name'");
console.log('OK: sqlJsonExtract абстрагирует операторы JSON');

// 8. Проверка sqlIlike
console.log('\n=== 8. Проверка sqlIlike ===');
assert.equal(sqlIlike('alias', '?', DIALECTS.SQLITE), 'alias LIKE ?');
assert.equal(sqlIlike('alias', '$1', DIALECTS.POSTGRES), 'alias ILIKE $1');
console.log('OK: sqlIlike абстрагирует регистронезависимый поиск');

// 9. Проверка sqlBooleanLiteral
console.log('\n=== 9. Проверка sqlBooleanLiteral ===');
assert.equal(sqlBooleanLiteral(true, DIALECTS.SQLITE), '1');
assert.equal(sqlBooleanLiteral(false, DIALECTS.SQLITE), '0');
assert.equal(sqlBooleanLiteral(true, DIALECTS.POSTGRES), 'TRUE');
assert.equal(sqlBooleanLiteral(false, DIALECTS.POSTGRES), 'FALSE');
console.log('OK: sqlBooleanLiteral абстрагирует булевы значения');

// 10. Проверка beginTransactionSql
console.log('\n=== 10. Проверка beginTransactionSql ===');
assert.equal(beginTransactionSql('immediate', DIALECTS.SQLITE), 'BEGIN IMMEDIATE');
assert.equal(beginTransactionSql('standard', DIALECTS.SQLITE), 'BEGIN TRANSACTION');
assert.equal(beginTransactionSql('immediate', DIALECTS.POSTGRES), 'BEGIN');
console.log('OK: beginTransactionSql корректно заменяет BEGIN IMMEDIATE для PostgreSQL');

// 11. Проверка buildUpsertQuery
console.log('\n=== 11. Проверка buildUpsertQuery ===');
const upsertSqlite = buildUpsertQuery({
  table: 'user_preferences',
  columns: ['user_id', 'theme', 'language'],
  conflictColumns: ['user_id'],
  updateColumns: ['theme', 'language'],
  dialect: DIALECTS.SQLITE,
});
assert.equal(
  upsertSqlite,
  'INSERT INTO user_preferences (user_id, theme, language) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET theme = EXCLUDED.theme, language = EXCLUDED.language'
);

const upsertPostgres = buildUpsertQuery({
  table: 'user_preferences',
  columns: ['user_id', 'theme', 'language'],
  conflictColumns: ['user_id'],
  updateColumns: ['theme', 'language'],
  returningColumns: ['id', 'user_id'],
  dialect: DIALECTS.POSTGRES,
});
assert.equal(
  upsertPostgres,
  'INSERT INTO user_preferences (user_id, theme, language) VALUES ($1, $2, $3) ON CONFLICT (user_id) DO UPDATE SET theme = EXCLUDED.theme, language = EXCLUDED.language RETURNING id, user_id'
);
console.log('OK: buildUpsertQuery генерирует валидные cross-DB upsert запросы');

// 12. Проверка normalizeInsertResult
console.log('\n=== 12. Проверка normalizeInsertResult ===');
const sqliteNorm = normalizeInsertResult({ lastID: 105, changes: 1 }, DIALECTS.SQLITE);
assert.deepEqual(sqliteNorm, { id: 105, changes: 1 });

const pgNorm = normalizeInsertResult({ rows: [{ id: 205 }], rowCount: 1 }, DIALECTS.POSTGRES);
assert.deepEqual(pgNorm, { id: 205, changes: 1 });
console.log('OK: normalizeInsertResult нормализует ответы драйверов SQLite и PostgreSQL');

// 13. Проверка getTableNamesQuery
console.log('\n=== 13. Проверка getTableNamesQuery ===');
assert.ok(getTableNamesQuery(DIALECTS.SQLITE).includes('sqlite_master'));
assert.ok(getTableNamesQuery(DIALECTS.POSTGRES).includes('information_schema.tables'));
console.log('OK: getTableNamesQuery выдаёт системные запросы каталогов');

// 14. Проверка существования файлов артефактов на диске
console.log('\n=== 14. Проверка физических артефактов на диске ===');
const docsPath = path.join(rootDir, 'docs', 'database', 'sqlite-to-postgres-inventory.md');
const jsonPath = path.join(rootDir, 'docs', 'database', 'sqlite-inventory.json');
assert.ok(fs.existsSync(docsPath), `Файл ${docsPath} должен существовать`);
assert.ok(fs.existsSync(jsonPath), `Файл ${jsonPath} должен существовать`);
console.log('OK: Все артефакты присутствуют на диске');

console.log('\n=== ВСЕ 14 ПРОВЕРОК D5.1.1 УСПЕШНО ПРОЙДЕНЫ ===');
