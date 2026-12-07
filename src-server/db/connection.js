import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { recordSlowQuery } from '../telemetry/metrics.js';
import { openPostgres } from './postgres.js';

const SLOW_QUERY_THRESHOLD_MS = 500;

function withSlowQueryMeasurement(db) {
  const measuredMethods = new Set(['get', 'all', 'run', 'each']);
  return new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function' || !measuredMethods.has(prop)) {
        return value;
      }
      const method = value.bind(target);
      return async (...args) => {
        const start = Date.now();
        try {
          return await method(...args);
        } finally {
          const elapsed = Date.now() - start;
          if (elapsed >= SLOW_QUERY_THRESHOLD_MS) {
            recordSlowQuery();
          }
        }
      };
    },
  });
}

export function openDatabase(filename = './database.sqlite') {
  if (process.env.DATABASE_URL) return openPostgres(process.env.DATABASE_URL);
  return open({
    filename,
    driver: sqlite3.Database,
  }).then((db) => withSlowQueryMeasurement(db));
}
