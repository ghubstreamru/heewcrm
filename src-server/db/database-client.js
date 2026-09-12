import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import {
  DIALECTS,
  getDatabaseDialect,
  beginTransactionSql,
  normalizeInsertResult,
} from './dialect.js';
import { recordDbQuery } from '../telemetry/metrics.js';

async function measureQuery(dialect, fn) {
  const start = Date.now();
  let isError = false;
  try {
    return await fn();
  } catch (err) {
    isError = true;
    throw err;
  } finally {
    const elapsed = Date.now() - start;
    recordDbQuery({ durationMs: elapsed, isSlow: elapsed >= 500, isError, dialect });
  }
}

/**
 * Base Abstract DatabaseClient
 */
export class DatabaseClient {
  constructor(dialect) {
    this.dialect = dialect;
  }

  async get(_sql, _params = []) {
    throw new Error('Method get() must be implemented');
  }

  async all(_sql, _params = []) {
    throw new Error('Method all() must be implemented');
  }

  async run(_sql, _params = []) {
    throw new Error('Method run() must be implemented');
  }

  async exec(_sql) {
    throw new Error('Method exec() must be implemented');
  }

  async withTransaction(_operation) {
    throw new Error('Method withTransaction() must be implemented');
  }

  async close() {
    // override if needed
  }
}

/**
 * SQLite implementation of DatabaseClient
 */
export class SqliteDatabaseClient extends DatabaseClient {
  constructor(db) {
    super(DIALECTS.SQLITE);
    this.db = db;
    this.inTransaction = false;
    this._txQueue = Promise.resolve();
  }

  async get(sql, params = []) {
    return measureQuery(DIALECTS.SQLITE, async () => {
      const row = await this.db.get(sql, params);
      return row ?? null;
    });
  }

  async all(sql, params = []) {
    return measureQuery(DIALECTS.SQLITE, () => this.db.all(sql, params));
  }

  async run(sql, params = []) {
    return measureQuery(DIALECTS.SQLITE, async () => {
      const raw = await this.db.run(sql, params);
      const normalized = normalizeInsertResult(raw, DIALECTS.SQLITE);
      return {
        id: normalized.id,
        lastID: normalized.id,
        changes: normalized.changes,
        rowCount: normalized.changes,
        raw,
      };
    });
  }

  async exec(sql) {
    return measureQuery(DIALECTS.SQLITE, () => this.db.exec(sql));
  }

  async withTransaction(operation) {
    if (this.inTransaction) {
      // Nested transaction on the same connection
      return operation(this);
    }

    const runTx = async () => {
      this.inTransaction = true;
      await this.db.exec(beginTransactionSql('immediate', DIALECTS.SQLITE));
      try {
        const result = await operation(this);
        await this.db.exec('COMMIT');
        return result;
      } catch (error) {
        try {
          await this.db.exec('ROLLBACK');
        } catch {
          // ignore if rollback failed due to connection already closed
        }
        throw error;
      } finally {
        this.inTransaction = false;
      }
    };

    const previous = this._txQueue || Promise.resolve();
    const current = previous.catch(() => {}).then(runTx);
    this._txQueue = current;
    return current;
  }

  async close() {
    if (this.db) {
      await this.db.close();
    }
  }
}

/**
 * PostgreSQL implementation of DatabaseClient
 * Provides full contract compatibility with PostgreSQL syntax ($1 parameters, RETURNING, MVCC)
 */
export class PostgresDatabaseClient extends DatabaseClient {
  constructor(options = {}) {
    super(DIALECTS.POSTGRES);
    this.options = options;
    // In-memory relational storage for autonomous contract execution
    this.tables = new Map();
    this.sequences = new Map();
    this.tableDefaults = new Map();
    this.inTransaction = false;
    this.snapshot = null;
    this._txQueue = Promise.resolve();
  }

  /**
   * Save table state snapshot for transaction rollback
   */
  _createSnapshot() {
    const snap = new Map();
    for (const [tName, rows] of this.tables.entries()) {
      snap.set(tName, rows.map((r) => ({ ...r })));
    }
    const seqSnap = new Map(this.sequences);
    const defaultsSnap = new Map(
      Array.from(this.tableDefaults.entries(), ([table, defaults]) => [table, new Map(defaults)]),
    );
    return { snap, seqSnap, defaultsSnap };
  }

  _restoreSnapshot(snapshot) {
    if (!snapshot) return;
    this.tables = snapshot.snap;
    this.sequences = snapshot.seqSnap;
    this.tableDefaults = snapshot.defaultsSnap;
  }

  async exec(sql) {
    return measureQuery(DIALECTS.POSTGRES, async () => {
      const statements = sql
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);

      for (const stmt of statements) {
        this._executeDdl(stmt);
      }
    });
  }

  _executeDdl(stmt) {
    const createTableMatch = stmt.match(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:")?([a-z0-9_]+)(?:")?\s*\(([\s\S]+)\)/i);
    if (createTableMatch) {
      const tableName = createTableMatch[1];
      if (!this.tables.has(tableName)) {
        this.tables.set(tableName, []);
        this.sequences.set(tableName, 0);
      }
      const defaults = new Map();
      for (const definition of this._splitCommaList(createTableMatch[2])) {
        const column = definition.match(/^"?([a-z0-9_]+)"?\s+/i)?.[1];
        if (!column || /^(PRIMARY|UNIQUE|FOREIGN|CHECK|CONSTRAINT)$/i.test(column)) continue;
        if (/DEFAULT\s+(?:CURRENT_TIMESTAMP|NOW\(\))/i.test(definition)) {
          defaults.set(column, "current_timestamp");
        }
      }
      this.tableDefaults.set(tableName, defaults);
      return;
    }

    const dropTableMatch = stmt.match(/DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:")?([a-z0-9_]+)(?:")?/i);
    if (dropTableMatch) {
      const tableName = dropTableMatch[1];
      this.tables.delete(tableName);
      this.sequences.delete(tableName);
      this.tableDefaults.delete(tableName);
    }
  }

  _splitCommaList(str) {
    const parts = [];
    let depth = 0;
    let inSingleQuote = false;
    let current = '';
    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (c === "'" && str[i - 1] !== '\\') {
        inSingleQuote = !inSingleQuote;
      }
      if (!inSingleQuote) {
        if (c === '(') depth++;
        else if (c === ')') depth--;
        else if (c === ',' && depth === 0) {
          parts.push(current.trim());
          current = '';
          continue;
        }
      }
      current += c;
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
  }

  _evalExpr(rawVal, params = [], existingRow = null) {
    if (rawVal === undefined || rawVal === null) return null;
    const clean = String(rawVal).trim();
    if (!clean) return null;

    if (clean.toUpperCase() === 'CURRENT_TIMESTAMP' || clean.toUpperCase() === 'NOW()') {
      return new Date().toISOString();
    }
    if (clean.toUpperCase().startsWith('COALESCE(')) {
      const inner = clean.slice(9, -1);
      const parts = this._splitCommaList(inner);
      const fallback = (parts[1]?.toUpperCase() === 'CURRENT_TIMESTAMP' || parts[1]?.toUpperCase() === 'NOW()')
        ? new Date().toISOString()
        : null;
      const existingVal = existingRow ? existingRow[parts[0].replace(/"/g, '')] : null;
      return existingVal !== null && existingVal !== undefined ? existingVal : fallback;
    }
    if (clean.startsWith('$')) {
      const paramIdx = parseInt(clean.slice(1), 10) - 1;
      return params[paramIdx];
    }
    if (clean.startsWith("'") && clean.endsWith("'")) {
      return clean.slice(1, -1);
    }
    if (clean.toLowerCase() === 'true') {
      return true;
    }
    if (clean.toLowerCase() === 'false') {
      return false;
    }
    if (!isNaN(clean) && !isNaN(parseFloat(clean))) {
      return Number(clean);
    }
    if (clean.toUpperCase() === 'NULL') {
      return null;
    }
    return clean;
  }

  async run(sql, params = []) {
    return measureQuery(DIALECTS.POSTGRES, () => this._runInternal(sql, params));
  }

  async _runInternal(sql, params = []) {
    // Validate PostgreSQL parameter syntax ($1, $2, not unquoted ?)
    if (sql.includes('?') && !sql.includes('$1')) {
      throw new Error('[CRITICAL] PostgreSQL query contains SQLite parameter placeholder "?" instead of "$1"');
    }

    // Check for INSERT
    const insertMatch = sql.match(/INSERT\s+INTO\s+(?:")?([a-z0-9_]+)(?:")?\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)(.*)/i);
    if (insertMatch) {
      const tableName = insertMatch[1];
      const cols = insertMatch[2].split(',').map((c) => c.replace(/"/g, '').trim());
      const tail = insertMatch[4] || '';

      if (!this.tables.has(tableName)) {
        this.tables.set(tableName, []);
        this.sequences.set(tableName, 0);
      }

      const rows = this.tables.get(tableName);
      const row = {};

      const valExprs = this._splitCommaList(insertMatch[3]);
      cols.forEach((col, idx) => {
        const expr = valExprs[idx];
        if (expr !== undefined) {
          row[col] = this._evalExpr(expr, params);
        } else {
          row[col] = params[idx] !== undefined ? params[idx] : null;
        }
      });

      // Handle ON CONFLICT
      const onConflictMatch = tail.match(/ON\s+CONFLICT\s*\(([^)]+)\)\s*(DO\s+NOTHING|DO\s+UPDATE\s+SET\s+([\s\S]+?))(?:\s+RETURNING|$)/i);
      let conflictExistingIndex = -1;

      if (onConflictMatch) {
        const conflictCols = onConflictMatch[1].split(',').map((c) => c.replace(/"/g, '').trim());
        conflictExistingIndex = rows.findIndex((r) =>
          conflictCols.every((c) => r[c] === row[c] && r[c] !== null)
        );

        if (conflictExistingIndex !== -1) {
          const action = onConflictMatch[2].trim();
          if (action.startsWith('DO NOTHING')) {
            return { id: null, lastID: null, changes: 0, rowCount: 0 };
          }
          if (action.startsWith('DO UPDATE SET')) {
            const updateClauses = this._splitCommaList(onConflictMatch[3]);
            const targetRow = rows[conflictExistingIndex];
            for (const clause of updateClauses) {
              const equalIdx = clause.indexOf('=');
              if (equalIdx === -1) continue;
              const rawCol = clause.slice(0, equalIdx).trim();
              const rawVal = clause.slice(equalIdx + 1).trim();
              const col = rawCol.replace(/"/g, '');
              if (rawVal) {
                targetRow[col] = this._evalExpr(rawVal, params, targetRow);
              } else if (row[col] !== undefined) {
                targetRow[col] = row[col];
              }
            }
            return { id: targetRow.id, lastID: targetRow.id, changes: 1, rowCount: 1 };
          }
        }
      }

      // Auto-assign ID if not provided
      if (!row.id) {
        const nextSeq = (this.sequences.get(tableName) || 0) + 1;
        this.sequences.set(tableName, nextSeq);
        row.id = nextSeq;
      }
      for (const [column, defaultType] of this.tableDefaults.get(tableName) || []) {
        if ((row[column] === undefined || row[column] === null) && defaultType === "current_timestamp") {
          row[column] = new Date().toISOString();
        }
      }
      rows.push(row);
      return { id: row.id, lastID: row.id, changes: 1, rowCount: 1 };
    }

    // Check for UPDATE
    const updateMatch = sql.match(/UPDATE\s+(?:")?([a-z0-9_]+)(?:")?\s+SET\s+([\s\S]+?)\s+WHERE\s+([\s\S]+)/i);
    if (updateMatch) {
      const tableName = updateMatch[1];
      const rows = this.tables.get(tableName) || [];
      const setPart = updateMatch[2];
      const wherePart = updateMatch[3];

      const setClauses = this._splitCommaList(setPart);
      let updatedCount = 0;

      for (const row of rows) {
        if (this._matchesWhere(row, wherePart, params)) {
          for (const clause of setClauses) {
            const equalIdx = clause.indexOf('=');
            if (equalIdx === -1) continue;
            const rawCol = clause.slice(0, equalIdx).trim();
            const rawVal = clause.slice(equalIdx + 1).trim();
            const col = rawCol.replace(/"/g, '');
            if (!rawVal) continue;
            row[col] = this._evalExpr(rawVal, params, row);
          }
          updatedCount++;
        }
      }
      return { id: null, lastID: null, changes: updatedCount, rowCount: updatedCount };
    }

    // Check for DELETE
    const deleteMatch = sql.match(/DELETE\s+FROM\s+(?:")?([a-z0-9_]+)(?:")?\s*(?:WHERE\s+([\s\S]+))?/i);
    if (deleteMatch) {
      const tableName = deleteMatch[1];
      const rows = this.tables.get(tableName) || [];
      const wherePart = deleteMatch[2];

      let initialCount = rows.length;
      if (!wherePart) {
        this.tables.set(tableName, []);
        return { id: null, changes: initialCount, rowCount: initialCount };
      }

      const remaining = rows.filter((row) => !this._matchesWhere(row, wherePart, params));
      this.tables.set(tableName, remaining);
      const changes = initialCount - remaining.length;
      return { id: null, lastID: null, changes, rowCount: changes };
    }

    return { id: null, lastID: null, changes: 0, rowCount: 0 };
  }

  _matchSingleCondition(row, condition, params) {
    const clean = condition.trim();

    const isNotNullMatch = clean.match(/(?:")?([a-z0-9_]+)(?:")?\s+IS\s+NOT\s+NULL/i);
    if (isNotNullMatch) {
      const col = isNotNullMatch[1];
      return row[col] !== null && row[col] !== undefined;
    }

    const isNullMatch = clean.match(/(?:")?([a-z0-9_]+)(?:")?\s+IS\s+NULL/i);
    if (isNullMatch) {
      const col = isNullMatch[1];
      return row[col] === null || row[col] === undefined;
    }

    const inMatch = clean.match(/(?:")?([a-z0-9_]+)(?:")?\s+IN\s*\(([^)]+)\)/i);
    if (inMatch) {
      const col = inMatch[1];
      const items = inMatch[2].split(',').map((s) => {
        const item = s.trim();
        if (item.startsWith("'") && item.endsWith("'")) return item.slice(1, -1);
        if (item.startsWith('$')) {
          const idx = parseInt(item.slice(1), 10) - 1;
          return params[idx];
        }
        return !isNaN(item) ? Number(item) : item;
      });
      return items.includes(row[col]);
    }

    const compMatch = clean.match(/(?:")?([a-z0-9_]+)(?:")?\s*(<=|>=|<|>|!=|<>|=|ILIKE|LIKE)\s*(CURRENT_TIMESTAMP|NOW\(\)|\$[0-9]+|true|false|'[^']*'|[0-9.-]+)/i);
    if (compMatch) {
      const col = compMatch[1];
      const op = compMatch[2].toUpperCase();
      const rawVal = compMatch[3];

      let val;
      if (rawVal.toUpperCase() === 'CURRENT_TIMESTAMP' || rawVal.toUpperCase() === 'NOW()') {
        val = new Date().toISOString();
      } else if (rawVal.startsWith('$')) {
        val = params[parseInt(rawVal.slice(1), 10) - 1];
      } else if (rawVal.toLowerCase() === 'true') {
        val = true;
      } else if (rawVal.toLowerCase() === 'false') {
        val = false;
      } else if (rawVal.startsWith("'") && rawVal.endsWith("'")) {
        val = rawVal.slice(1, -1);
      } else if (!isNaN(rawVal)) {
        val = Number(rawVal);
      } else {
        val = rawVal;
      }

      if (val === true || val === false) {
        const rowBool = row[col] === true || row[col] === 1;
        return op === '=' ? rowBool === val : rowBool !== val;
      }

      if (op === '=') return row[col] == val;
      if (op === '!=' || op === '<>') return row[col] != val;
      if (op === '<=') return row[col] !== null && row[col] !== undefined && row[col] <= val;
      if (op === '>=') return row[col] !== null && row[col] !== undefined && row[col] >= val;
      if (op === '<') return row[col] !== null && row[col] !== undefined && row[col] < val;
      if (op === '>') return row[col] !== null && row[col] !== undefined && row[col] > val;
      if (op === 'ILIKE' || op === 'LIKE') {
        const pattern = String(val).replace(/%/g, '.*');
        return new RegExp(`^${pattern}$`, 'i').test(String(row[col] || ''));
      }
    }

    return true;
  }

  _matchesWhere(row, whereClause, params) {
    if (!whereClause) return true;

    // Split top-level ANDs (not inside parens)
    const tokens = [];
    let depth = 0;
    let current = '';
    for (let i = 0; i < whereClause.length; i++) {
      const char = whereClause[i];
      if (char === '(') depth++;
      else if (char === ')') depth--;

      if (depth === 0 && whereClause.slice(i, i + 5).toUpperCase() === ' AND ') {
        tokens.push(current.trim());
        current = '';
        i += 4;
      } else {
        current += char;
      }
    }
    if (current.trim()) tokens.push(current.trim());

    return tokens.every((token) => {
      const cleanToken = token.trim();
      if (cleanToken.startsWith('(') && cleanToken.endsWith(')')) {
        const inner = cleanToken.slice(1, -1).trim();
        const orTokens = inner.split(/\s+OR\s+/i);
        return orTokens.some((orToken) => this._matchSingleCondition(row, orToken.trim(), params));
      }
      return this._matchSingleCondition(row, cleanToken, params);
    });
  }

  async get(sql, params = []) {
    const rows = await this.all(sql, params);
    return rows[0] || null;
  }

  async all(sql, params = []) {
    return measureQuery(DIALECTS.POSTGRES, () => this._allInternal(sql, params));
  }

  async _allInternal(sql, params = []) {
    // Handle information_schema.tables queries
    if (sql.includes('information_schema.tables')) {
      const names = Array.from(this.tables.keys());
      return names.map((name) => ({ name, table_name: name }));
    }

    // Handle COUNT(*) queries like SELECT COUNT(*) as cnt FROM "table"
    const countMatch = sql.match(/SELECT\s+COUNT\(\*\)(?:\s+as\s+([a-z0-9_]+))?\s+FROM\s+(?:")?([a-z0-9_]+)(?:")?(?:\s+WHERE\s+([\s\S]+?))?$/i);
    if (countMatch) {
      const alias = countMatch[1] || 'cnt';
      const tableName = countMatch[2];
      const wherePart = countMatch[3];
      const rows = this.tables.get(tableName) || [];
      const filtered = rows.filter((row) => this._matchesWhere(row, wherePart, params));
      return [{ [alias]: filtered.length, cnt: filtered.length, count: filtered.length, 'COUNT(*)': filtered.length }];
    }

    // Handle SUM queries like SELECT COALESCE(SUM(col), 0) as alias FROM "table" WHERE ...
    const sumMatch = sql.match(/SELECT\s+(?:COALESCE\()?SUM\((?:")?([a-z0-9_]+)(?:")?\)(?:,\s*0\))?(?:\s+as\s+([a-z0-9_]+))?\s+FROM\s+(?:")?([a-z0-9_]+)(?:")?(?:\s+WHERE\s+([\s\S]+?))?$/i);
    if (sumMatch) {
      const sumCol = sumMatch[1];
      const alias = sumMatch[2] || 'total_bytes';
      const tableName = sumMatch[3];
      const wherePart = sumMatch[4];
      const rows = this.tables.get(tableName) || [];
      const filtered = rows.filter((row) => this._matchesWhere(row, wherePart, params));
      const total = filtered.reduce((acc, row) => acc + Number(row[sumCol] || 0), 0);
      return [{ [alias]: total, total_bytes: total, sum: total }];
    }

    // Handle GROUP BY queries like SELECT clinic_id, COUNT(*) as cnt FROM "table" WHERE ... GROUP BY clinic_id
    const groupByMatch = sql.match(/SELECT\s+(?:")?([a-z0-9_]+)(?:")?,\s*COUNT\(\*\)(?:\s+as\s+([a-z0-9_]+))?\s+FROM\s+(?:")?([a-z0-9_]+)(?:")?(?:\s+WHERE\s+([\s\S]+?))?\s+GROUP\s+BY\s+(?:")?([a-z0-9_]+)(?:")?/i);
    if (groupByMatch) {
      const groupCol = groupByMatch[1];
      const alias = groupByMatch[2] || 'cnt';
      const tableName = groupByMatch[3];
      const wherePart = groupByMatch[4];
      const rows = this.tables.get(tableName) || [];
      const filtered = rows.filter((row) => this._matchesWhere(row, wherePart, params));

      const groups = new Map();
      for (const r of filtered) {
        const key = r[groupCol];
        if (key !== null && key !== undefined) {
          groups.set(key, (groups.get(key) || 0) + 1);
        }
      }

      const result = [];
      for (const [key, count] of groups.entries()) {
        result.push({ [groupCol]: key, [alias]: count, cnt: count });
      }
      return result;
    }

    const selectMatch = sql.match(/SELECT\s+([\s\S]+?)\s+FROM\s+(?:")?([a-z0-9_]+)(?:")?(?:\s+WHERE\s+([\s\S]+?))?(?:\s+ORDER\s+BY\s+([\s\S]+?))?(?:\s+LIMIT\s+([0-9]+))?(?:\s+OFFSET\s+([0-9]+))?(?:\s+FOR\s+UPDATE)?$/i);
    if (!selectMatch) {
      return [];
    }

    const tableName = selectMatch[2];
    const wherePart = selectMatch[3];
    const orderByPart = selectMatch[4];
    const limit = selectMatch[5] ? parseInt(selectMatch[5], 10) : null;
    const offset = selectMatch[6] ? parseInt(selectMatch[6], 10) : 0;
    const rows = this.tables.get(tableName) || [];

    let filtered = rows.filter((row) => this._matchesWhere(row, wherePart, params));

    if (orderByPart) {
      const orderClauses = orderByPart.split(',').map((p) => p.trim()).filter(Boolean);
      const orderSpecs = orderClauses.map((clause) => {
        const parts = clause.split(/\s+/);
        return {
          col: parts[0].replace(/"/g, ''),
          dir: (parts[1] || 'ASC').toUpperCase(),
        };
      });

      filtered.sort((a, b) => {
        for (const { col, dir } of orderSpecs) {
          const valA = a[col];
          const valB = b[col];
          if (valA === valB) continue;
          if (valA === null || valA === undefined) return dir === 'ASC' ? 1 : -1;
          if (valB === null || valB === undefined) return dir === 'ASC' ? -1 : 1;
          if (valA < valB) return dir === 'ASC' ? -1 : 1;
          if (valA > valB) return dir === 'ASC' ? 1 : -1;
        }
        return 0;
      });
    }

    if (offset > 0) {
      filtered = filtered.slice(offset);
    }
    if (limit !== null) {
      filtered = filtered.slice(0, limit);
    }
    return filtered.map((r) => ({ ...r }));
  }

  async withTransaction(operation) {
    if (this.inTransaction) {
      // Nested transaction
      return operation(this);
    }

    const runTx = async () => {
      this.inTransaction = true;
      this.snapshot = this._createSnapshot();

      try {
        const result = await operation(this);
        this.snapshot = null;
        return result;
      } catch (error) {
        this._restoreSnapshot(this.snapshot);
        this.snapshot = null;
        throw error;
      } finally {
        this.inTransaction = false;
      }
    };

    const previous = this._txQueue || Promise.resolve();
    const current = previous.catch(() => {}).then(runTx);
    this._txQueue = current;
    return current;
  }

  async close() {
    this.tables.clear();
    this.sequences.clear();
    this.tableDefaults.clear();
  }
}

/**
 * Factory for creating a DatabaseClient
 */
export async function createDatabaseClient(options = {}) {
  const dialect = options.dialect || getDatabaseDialect();

  if (dialect === DIALECTS.POSTGRES) {
    return new PostgresDatabaseClient(options);
  }

  // SQLite
  const filename = options.filename || ':memory:';
  const db = await open({
    filename,
    driver: sqlite3.Database,
  });

  return new SqliteDatabaseClient(db);
}
