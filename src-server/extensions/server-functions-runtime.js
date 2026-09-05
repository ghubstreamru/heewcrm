import vm from "node:vm";
import net from "node:net";
import dns from "node:dns/promises";

/**
 * Проверка адреса на принадлежность к локальным/приватным сетям (защита от SSRF)
 */
export function isPrivateNetworkAddress(address) {
  if (!net.isIP(address)) return true;
  if (address === "::1" || address === "0.0.0.0" || address === "127.0.0.1") return true;
  if (
    address.startsWith("10.") ||
    address.startsWith("127.") ||
    address.startsWith("169.254.") ||
    address.startsWith("192.168.")
  ) {
    return true;
  }
  const match = address.match(/^172\.(\d+)\./);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return true;
  const normalized = address.toLowerCase();
  return (
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe80:") ||
    normalized === "::"
  );
}

/**
 * Валидация внешнего HTTP URL для безопасных исходящих запросов из расширений
 */
export async function assertSafeOutboundUrl(rawUrl, allowLocalForTesting = false) {
  let url;
  try {
    url = new URL(String(rawUrl));
  } catch {
    throw new Error("Некорректный HTTP URL");
  }

  if (url.protocol !== "https:" && (!allowLocalForTesting || url.protocol !== "http:")) {
    throw new Error("Исходящие запросы разрешены только по безопасному протоколу HTTPS");
  }

  if (url.username || url.password) {
    throw new Error("Учетные данные в URL запрещены");
  }

  if (!allowLocalForTesting) {
    const addresses = await dns.lookup(url.hostname, { all: true });
    if (!addresses.length || addresses.some(({ address }) => isPrivateNetworkAddress(address))) {
      throw new Error("Запрещено обращение к локальным или приватным адресам сети");
    }
  }

  return url;
}

/**
 * Создает изолированную песочницу и выполняет серверную функцию
 * @param {object} params
 * @param {string} params.code - Исходный код функции
 * @param {object} params.context - Контекст вызова ({ clinicId, extensionId, settings, trigger })
 * @param {object} params.sdk - Инъектируемые сервисы ({ crm, storage, http })
 * @param {number} [params.timeoutMs=3000] - Максимальное время выполнения в миллисекундах (макс 10000)
 * @returns {Promise<{ status: 'success' | 'failed' | 'timed_out', result: any, durationMs: number, logs: Array, error?: string }>}
 */
export async function runSandboxedServerFunction({
  code,
  context,
  sdk = {},
  timeoutMs = 3000,
  allowLocalHttp = false,
}) {
  const cappedTimeout = Math.min(Math.max(Number(timeoutMs) || 3000, 100), 10000);
  const logs = [];

  const captureLog = (level, ...args) => {
    const message = args
      .map((a) => (typeof a === "object" && a !== null ? JSON.stringify(a) : String(a)))
      .join(" ");
    logs.push({
      level,
      message,
      timestamp: new Date().toISOString(),
    });
  };

  const sandboxedConsole = {
    log: (...args) => captureLog("info", ...args),
    info: (...args) => captureLog("info", ...args),
    warn: (...args) => captureLog("warn", ...args),
    error: (...args) => captureLog("error", ...args),
  };

  // Безопасный fetch с защитой от SSRF
  const sandboxedHttp = {
    fetch: async (rawUrl, options = {}) => {
      const validatedUrl = await assertSafeOutboundUrl(rawUrl, allowLocalHttp);
      const res = await fetch(validatedUrl.toString(), {
        method: options.method || "GET",
        headers: options.headers || {},
        body: options.body ? (typeof options.body === "string" ? options.body : JSON.stringify(options.body)) : undefined,
        signal: AbortSignal.timeout(cappedTimeout),
      });

      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }

      return {
        status: res.status,
        ok: res.ok,
        headers: Object.fromEntries(res.headers.entries()),
        data,
        text,
      };
    },
  };

  // Модульная структура CommonJS
  const sandboxedModule = { exports: {} };

  // Базовый изолированный контекст (без process, fs, require, dangerous globals)
  const sandbox = {
    module: sandboxedModule,
    exports: sandboxedModule.exports,
    console: sandboxedConsole,
    context: Object.freeze(JSON.parse(JSON.stringify(context || {}))),
    crm: sdk.crm || {},
    storage: sdk.storage || {},
    secrets: sdk.secrets || {},
    connections: sdk.connections || {},
    http: sdk.http || sandboxedHttp,
    setTimeout: undefined,
    setInterval: undefined,
    setImmediate: undefined,
    process: undefined,
    global: undefined,
    globalThis: undefined,
    require: undefined,
    Buffer: undefined,
  };

  const vmContext = vm.createContext(sandbox);

  // Заворачиваем код так, чтобы поддерживались:
  // 1) module.exports = async function(ctx, sdk) { ... }
  // 2) export default async function(ctx, sdk) { ... } (transpiled / exports.default)
  // 3) Возвращение результата напрямую или функции
  const wrappedCode = `
    (async function() {
      let __execResult;
      ${code}
      if (typeof module.exports === 'function') {
        __execResult = await module.exports(context, { crm, storage, secrets, connections, http, console });
      } else if (module.exports && typeof module.exports.default === 'function') {
        __execResult = await module.exports.default(context, { crm, storage, secrets, connections, http, console });
      } else if (typeof exports.default === 'function') {
        __execResult = await exports.default(context, { crm, storage, secrets, connections, http, console });
      } else {
        __execResult = module.exports;
      }
      return __execResult;
    })()
  `;

  const startTime = Date.now();

  try {
    const script = new vm.Script(wrappedCode, {
      filename: "server-function.js",
    });

    const executionPromise = script.runInContext(vmContext, {
      timeout: cappedTimeout,
      breakOnSigint: true,
    });

    const result = await executionPromise;
    const durationMs = Date.now() - startTime;

    return {
      status: "success",
      result: result !== undefined ? JSON.parse(JSON.stringify(result)) : null,
      durationMs,
      logs,
    };
  } catch (error) {
    const durationMs = Date.now() - startTime;
    const isTimeout =
      error?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" ||
      String(error?.message).includes("timed out") ||
      durationMs >= cappedTimeout;

    return {
      status: isTimeout ? "timed_out" : "failed",
      result: null,
      durationMs,
      logs,
      error: isTimeout
        ? "Превышено максимальное время выполнения функции"
        : String(error?.message || "Ошибка выполнения функции").slice(0, 1000),
    };
  }
}
