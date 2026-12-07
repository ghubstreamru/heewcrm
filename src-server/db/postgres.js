import pg from "pg";
import { recordSlowQuery } from "../telemetry/metrics.js";
import { COMPAT_FUNCTIONS, splitStatements, translateStatement } from "./translate-sql.js";

pg.types.setTypeParser(20, (value) => {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
});
pg.types.setTypeParser(1082, (value) => value);

const SLOW_QUERY_THRESHOLD_MS = 500;

function normalizeParams(args) {
  if (args.length === 1 && Array.isArray(args[0])) return args[0];
  return args;
}

export async function openPostgres(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  await client.query(COMPAT_FUNCTIONS);
  let tail = Promise.resolve();
  const enqueue = (operation) => {
    const run = tail.then(operation, operation);
    tail = run.then(() => undefined, () => undefined);
    return run;
  };
  async function query(sql, params, { measure = true } = {}) {
    const started = Date.now();
    try {
      const translated = translateStatement(sql, params);
      if (translated.empty) return { rows: [], rowCount: 0, translated };
      if (translated.multi) {
        try {
          await client.query(translated.sql);
        } catch (error) {
          error.query = translated.sql;
          throw error;
        }
        return { rows: [], rowCount: 0, translated };
      }
      const statement = translated.returning ? `${translated.sql} RETURNING *` : translated.sql;
      try {
        const result = await client.query(statement, translated.params || []);
        return { ...result, translated };
      } catch (error) {
        error.query = statement;
        if (translated.returning && /RETURNING/i.test(error.message)) {
          const result = await client.query(translated.sql, translated.params || []);
          return { ...result, translated: { ...translated, returning: false } };
        }
        throw error;
      }
    } finally {
      if (measure && Date.now() - started >= SLOW_QUERY_THRESHOLD_MS) recordSlowQuery();
    }
  }
  return {
    async get(sql, ...args) {
      const result = await enqueue(() => query(sql, normalizeParams(args)));
      return result.rows[0];
    },
    async all(sql, ...args) {
      const result = await enqueue(() => query(sql, normalizeParams(args)));
      return result.rows;
    },
    async run(sql, ...args) {
      const result = await enqueue(() => query(sql, normalizeParams(args)));
      const row = result.rows[0];
      const lastID = row && Object.prototype.hasOwnProperty.call(row, "id") ? Number(row.id) || row.id : 0;
      return { lastID, changes: result.rowCount || 0 };
    },
    async exec(sql) {
      return enqueue(async () => {
        for (const statement of splitStatements(String(sql))) {
          await query(statement, [], { measure: false });
        }
      });
    },
    async close() {
      await client.end();
    },
  };
}
