import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import { recordDbQuery } from '../telemetry/metrics.js';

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
        let queryError = false;
        try {
          return await method(...args);
        } catch (err) {
          queryError = true;
          throw err;
        } finally {
          const elapsed = Date.now() - start;
          recordDbQuery({
            durationMs: elapsed,
            isSlow: elapsed >= SLOW_QUERY_THRESHOLD_MS,
            isError: queryError,
            dialect: 'sqlite',
          });
        }
      };
    },
  });
}

export function openDatabase(filename = './database.sqlite') {
  return open({
    filename,
    driver: sqlite3.Database,
  }).then((db) => withSlowQueryMeasurement(db));
}
