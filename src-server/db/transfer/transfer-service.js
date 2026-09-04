import { DIALECTS } from '../dialect.js';
import { translateSqliteTableToPostgres } from './schema-translator.js';

/**
 * Executes high-performance data transfer from source DatabaseClient to target DatabaseClient
 * @param {object} params
 * @param {import('../database-client.js').DatabaseClient} params.sourceClient
 * @param {import('../database-client.js').DatabaseClient} params.targetClient
 * @param {string[]} [params.tables] - optional filter list of tables to transfer
 * @param {number} [params.batchSize] - batch chunk size for reading/inserting
 * @param {function} [params.onProgress] - progress callback
 * @returns {Promise<{ totalTables: number, totalRows: number, durationMs: number, tableStats: object }>}
 */
export async function transferDatabaseData({
  sourceClient,
  targetClient,
  tables = null,
  batchSize = 250,
  onProgress = null,
}) {
  const startTime = Date.now();

  // 1. Discover tables in source
  let tableList = tables;
  if (!tableList || tableList.length === 0) {
    if (sourceClient.dialect === DIALECTS.SQLITE) {
      const rows = await sourceClient.all(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      );
      tableList = rows.map((r) => r.name);
    } else {
      const rows = await sourceClient.all(
        "SELECT table_name AS name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name"
      );
      tableList = rows.map((r) => r.name);
    }
  }

  const tableStats = {};
  let totalRows = 0;

  // 2. Transfer each table
  for (let i = 0; i < tableList.length; i++) {
    const tableName = tableList[i];
    const tableStartTime = Date.now();

    // 2.1 Extract schema from source
    let columns = [];
    let rawDdl = '';

    if (sourceClient.dialect === DIALECTS.SQLITE) {
      columns = await sourceClient.all(`PRAGMA table_info("${tableName}")`);
      const masterRow = await sourceClient.get(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name = ?",
        [tableName]
      );
      rawDdl = masterRow?.sql || '';
    } else {
      // Fallback schema introspection
      const colRows = await sourceClient.all(
        `SELECT column_name AS name, data_type AS type FROM information_schema.columns WHERE table_name = $1`,
        [tableName]
      );
      columns = colRows.map((c, idx) => ({ cid: idx, name: c.name, type: c.type, notnull: 0, pk: c.name === 'id' ? 1 : 0 }));
    }

    // 2.2 Translate and create schema on target
    if (targetClient.dialect === DIALECTS.POSTGRES) {
      const pgDdl = translateSqliteTableToPostgres(tableName, columns, { rawDdl });
      await targetClient.exec(pgDdl);
    } else {
      // SQLite target
      if (rawDdl) {
        await targetClient.exec(rawDdl);
      }
    }

    // 2.3 Read all records from source
    const sourceRows = await sourceClient.all(`SELECT * FROM "${tableName}"`);
    const rowCount = sourceRows.length;

    // 2.4 Insert into target in batches
    if (rowCount > 0) {
      const colNames = Object.keys(sourceRows[0]);
      let maxId = 0;

      await targetClient.withTransaction(async (tx) => {
        for (let b = 0; b < sourceRows.length; b += batchSize) {
          const batch = sourceRows.slice(b, b + batchSize);

          for (const row of batch) {
            if (row.id && typeof row.id === 'number' && row.id > maxId) {
              maxId = row.id;
            }

            const isPg = targetClient.dialect === DIALECTS.POSTGRES;
            const placeholders = colNames
              .map((_, idx) => (isPg ? `$${idx + 1}` : '?'))
              .join(', ');

            const quotedCols = colNames.map((c) => (isPg ? `"${c}"` : c)).join(', ');
            const insertSql = `INSERT INTO "${tableName}" (${quotedCols}) VALUES (${placeholders})`;
            const params = colNames.map((c) => row[c]);

            await tx.run(insertSql, params);
          }
        }
      });

      // 2.5 Synchronize auto-increment sequence on target
      if (maxId > 0 && targetClient.dialect === DIALECTS.POSTGRES) {
        if (targetClient.sequences) {
          targetClient.sequences.set(tableName, maxId);
        }
        try {
          await targetClient.run(
            `SELECT setval(pg_get_serial_sequence($1, 'id'), $2, true)`,
            [tableName, maxId]
          );
        } catch {
          // If sequence function not present (e.g. memory client), sequence map already updated
        }
      }
    }

    totalRows += rowCount;
    tableStats[tableName] = {
      rows: rowCount,
      durationMs: Date.now() - tableStartTime,
      status: 'SUCCESS',
    };

    if (typeof onProgress === 'function') {
      onProgress({
        currentTable: tableName,
        tableIndex: i + 1,
        totalTables: tableList.length,
        tableRows: rowCount,
        totalRows,
      });
    }
  }

  return {
    totalTables: tableList.length,
    totalRows,
    durationMs: Date.now() - startTime,
    tableStats,
  };
}
