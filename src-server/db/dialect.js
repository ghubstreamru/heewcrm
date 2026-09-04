/**
 * Database Dialect Abstraction Layer
 * Provides dialect-agnostic helpers for SQLite and PostgreSQL compatibility (D5.1)
 */

export const DIALECTS = {
  SQLITE: 'sqlite',
  POSTGRES: 'postgres',
};

/**
 * Detect current database dialect from environment variables
 * Defaults to 'sqlite'
 */
export function getDatabaseDialect() {
  const explicit = process.env.DB_DIALECT?.toLowerCase();
  if (explicit === 'postgres' || explicit === 'postgresql') {
    return DIALECTS.POSTGRES;
  }
  if (process.env.DATABASE_URL?.startsWith('postgres://') || process.env.DATABASE_URL?.startsWith('postgresql://')) {
    return DIALECTS.POSTGRES;
  }
  return DIALECTS.SQLITE;
}

export function isSqlite(dialect = getDatabaseDialect()) {
  return dialect === DIALECTS.SQLITE;
}

export function isPostgres(dialect = getDatabaseDialect()) {
  return dialect === DIALECTS.POSTGRES;
}

/**
 * Returns the current timestamp SQL expression
 */
export function sqlNow(dialect = getDatabaseDialect()) {
  return isPostgres(dialect) ? 'NOW()' : "datetime('now')";
}

/**
 * Returns current timestamp ISO default
 */
export function sqlCurrentTimestamp(_dialect = getDatabaseDialect()) {
  return 'CURRENT_TIMESTAMP';
}

/**
 * Format date column to string (e.g. YYYY-MM-DD)
 */
export function sqlDateFormat(column, formatStr = '%Y-%m-%d', dialect = getDatabaseDialect()) {
  if (isPostgres(dialect)) {
    const pgFormat = formatStr
      .replace(/%Y/g, 'YYYY')
      .replace(/%m/g, 'MM')
      .replace(/%d/g, 'DD')
      .replace(/%H/g, 'HH24')
      .replace(/%M/g, 'MI')
      .replace(/%S/g, 'SS');
    return `to_char(${column}, '${pgFormat}')`;
  }
  return `strftime('${formatStr}', ${column})`;
}

/**
 * Extract field from JSON column
 */
export function sqlJsonExtract(column, fieldPath, dialect = getDatabaseDialect()) {
  const cleanField = fieldPath.replace(/^\$\./, '');
  if (isPostgres(dialect)) {
    return `${column}->>'${cleanField}'`;
  }
  return `json_extract(${column}, '$.${cleanField}')`;
}

/**
 * Case-insensitive pattern matching
 */
export function sqlIlike(column, paramPlaceholder = '?', dialect = getDatabaseDialect()) {
  if (isPostgres(dialect)) {
    return `${column} ILIKE ${paramPlaceholder}`;
  }
  return `${column} LIKE ${paramPlaceholder}`;
}

/**
 * Boolean SQL representation (INTEGER 0/1 in SQLite vs BOOLEAN in PostgreSQL)
 */
export function sqlBooleanLiteral(val, dialect = getDatabaseDialect()) {
  if (isPostgres(dialect)) {
    return val ? 'TRUE' : 'FALSE';
  }
  return val ? '1' : '0';
}

/**
 * Transaction start statement
 * SQLite uses BEGIN IMMEDIATE to avoid writer deadlock UPGRADE issues
 * PostgreSQL uses standard BEGIN (READ COMMITTED)
 */
export function beginTransactionSql(mode = 'immediate', dialect = getDatabaseDialect()) {
  if (isPostgres(dialect)) {
    return 'BEGIN';
  }
  return mode === 'immediate' ? 'BEGIN IMMEDIATE' : 'BEGIN TRANSACTION';
}

/**
 * Standardized Upsert statement builder
 */
export function buildUpsertQuery({
  table,
  columns,
  conflictColumns,
  updateColumns = [],
  returningColumns = ['id'],
  dialect = getDatabaseDialect(),
}) {
  const colsList = columns.join(', ');
  const placeholders = columns.map((_, i) => (isPostgres(dialect) ? `$${i + 1}` : '?')).join(', ');
  const conflictList = conflictColumns.join(', ');

  let onConflictClause = '';
  if (updateColumns.length === 0) {
    onConflictClause = 'DO NOTHING';
  } else {
    const updates = updateColumns
      .map((col) => `${col} = EXCLUDED.${col}`)
      .join(', ');
    onConflictClause = `DO UPDATE SET ${updates}`;
  }

  const returningClause = isPostgres(dialect) && returningColumns.length > 0
    ? ` RETURNING ${returningColumns.join(', ')}`
    : '';

  return `INSERT INTO ${table} (${colsList}) VALUES (${placeholders}) ON CONFLICT (${conflictList}) ${onConflictClause}${returningClause}`;
}

/**
 * Normalize insert execution result across SQLite and PostgreSQL drivers
 */
export function normalizeInsertResult(rawResult, dialect = getDatabaseDialect()) {
  if (!rawResult) {
    return { id: null, changes: 0 };
  }

  if (isPostgres(dialect)) {
    const id = rawResult.rows?.[0]?.id ?? rawResult?.[0]?.id ?? null;
    const changes = rawResult.rowCount ?? rawResult.rows?.length ?? 0;
    return { id, changes };
  }

  // SQLite (sqlite3 / sqlite wrapper)
  return {
    id: rawResult.lastID ?? null,
    changes: rawResult.changes ?? 0,
  };
}

/**
 * Query for retrieving table names from database schema
 */
export function getTableNamesQuery(dialect = getDatabaseDialect()) {
  if (isPostgres(dialect)) {
    return "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'";
  }
  return "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'";
}
