import { withTransaction } from "./transactions.js";

/**
 * Адаптер серверного `db` (openDatabase из connection.js) к контракту модулей D5:
 *   - добавляет `dialect = 'sqlite'` (модули выбирают SQL по диалекту);
 *   - добавляет `withTransaction(fn)` (claimNextJob и др. требуют метод);
 *   - нормализует результат `run()`: openDatabase возвращает `{ lastID, changes }`,
 *     а D5-модули ожидают `{ id, changes }` (контракт createDatabaseClient).
 */
export function augmentServerClient(client) {
  if (!client) throw new Error("[CRITICAL] Database client is required");

  return new Proxy(client, {
    get(target, prop, receiver) {
      if (prop === "withTransaction") {
        return (operation) => withTransaction(target, operation);
      }
      if (prop === "dialect") {
        return "sqlite";
      }
      if (prop === "run") {
        const run = Reflect.get(target, prop, receiver);
        return async (...args) => {
          const result = await run(...args);
          if (
            result &&
            typeof result === "object" &&
            "lastID" in result &&
            !("id" in result)
          ) {
            return { ...result, id: result.lastID };
          }
          return result;
        };
      }
      return Reflect.get(target, prop, receiver);
    },
    has(target, prop) {
      return prop === "withTransaction" || prop === "dialect" || Reflect.has(target, prop);
    },
  });
}