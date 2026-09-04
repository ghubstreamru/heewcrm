/**
 * Schema Translator: translates SQLite table schema to PostgreSQL DDL
 */

/**
 * Translates an SQLite column type to a PostgreSQL column type
 * @param {string} colType - SQLite column type (e.g. INTEGER, TEXT, DATETIME)
 * @param {boolean} isPk - whether this column is a primary key
 * @param {boolean} isAutoIncrement - whether it has AUTOINCREMENT
 * @returns {string} PostgreSQL column type
 */
export function mapSqliteTypeToPostgres(colType = 'TEXT', isPk = false, isAutoIncrement = false) {
  const upper = colType.toUpperCase().trim();

  if (isPk && (isAutoIncrement || upper.includes('INT'))) {
    return 'BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY';
  }

  if (upper.includes('INT')) {
    return 'BIGINT';
  }
  if (upper.includes('TEXT') || upper.includes('CHAR') || upper.includes('CLOB')) {
    return 'TEXT';
  }
  if (upper.includes('REAL') || upper.includes('FLOA') || upper.includes('DOUB')) {
    return 'DOUBLE PRECISION';
  }
  if (upper.includes('BLOB')) {
    return 'BYTEA';
  }
  if (upper.includes('DATE') || upper.includes('TIME')) {
    return 'TIMESTAMPTZ';
  }
  if (upper.includes('BOOL')) {
    return 'BOOLEAN';
  }

  return 'TEXT';
}

/**
 * Parses PRAGMA table_info rows and raw DDL to generate PostgreSQL CREATE TABLE statement
 * @param {string} tableName
 * @param {Array<{ cid: number, name: string, type: string, notnull: number, dflt_value: any, pk: number }>} columns
 * @param {object} [options]
 * @param {string} [options.rawDdl] - original SQLite CREATE TABLE DDL statement
 * @returns {string} PostgreSQL CREATE TABLE DDL
 */
export function translateSqliteTableToPostgres(tableName, columns, options = {}) {
  const rawDdl = options.rawDdl || '';
  const isAutoIncrement = /AUTOINCREMENT/i.test(rawDdl);

  const colDefinitions = [];
  const pkColumns = columns.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk);
  const hasCompositePk = pkColumns.length > 1;

  for (const col of columns) {
    const isPk = col.pk > 0 && !hasCompositePk;
    const pgType = mapSqliteTypeToPostgres(col.type, isPk, isAutoIncrement && isPk);

    let def = `"${col.name}" ${pgType}`;

    if (col.notnull && !isPk) {
      def += ' NOT NULL';
    }

    if (col.dflt_value !== null && col.dflt_value !== undefined) {
      let dflt = String(col.dflt_value);
      if (dflt.toUpperCase() === 'CURRENT_TIMESTAMP') {
        def += ' DEFAULT CURRENT_TIMESTAMP';
      } else if (!dflt.startsWith("'") && isNaN(dflt)) {
        def += ` DEFAULT '${dflt}'`;
      } else {
        def += ` DEFAULT ${dflt}`;
      }
    }

    colDefinitions.push(def);
  }

  if (hasCompositePk) {
    const pkList = pkColumns.map((c) => `"${c.name}"`).join(', ');
    colDefinitions.push(`PRIMARY KEY (${pkList})`);
  }

  return `CREATE TABLE IF NOT EXISTS "${tableName}" (\n  ${colDefinitions.join(',\n  ')}\n);`;
}
