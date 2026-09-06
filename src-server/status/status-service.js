import { logger } from "../telemetry/logger.js";
import { isRedisConnected } from "../cache/redis.js";

/**
 * Public system status page (status.heew.ru)
 *
 * Платформенный (не tenant-scoped) контур проверки доступности компонентов
 * Heew: веб-приложение, база данных, фоновые задачи, резервные копии и кэш.
 * Каждая проверка сохраняется в status_checks, инциденты простоя — в
 * status_incidents, а публичные эндпоинты /api/status/* отдают безопасный
 * срез для публичной страницы статуса без каких-либо клинических данных.
 */

export const STATUS_COMPONENTS = Object.freeze([
  { code: "web", label: "Веб-приложение", type: "http" },
  { code: "database", label: "База данных", type: "db" },
  { code: "worker", label: "Фоновые задачи", type: "worker" },
  { code: "backup", label: "Резервные копии", type: "backup" },
  { code: "redis", label: "Кэш", type: "redis" },
]);

const STATUS_OK = "operational";
const STATUS_DEGRADED = "degraded";
const STATUS_OUTAGE = "outage";

const CHECK_INTERVAL_MS = 60 * 1000;
const OUTAGE_THRESHOLD = 3;
const PRUNE_OLDER_THAN_DAYS = 90;
const UPTIME_WINDOWS = Object.freeze([
  { code: "24h", hours: 24, minSamples: 10 },
  { code: "7d", hours: 24 * 7, minSamples: 50 },
  { code: "30d", hours: 24 * 30, minSamples: 150 },
  { code: "90d", hours: 24 * 90, minSamples: 300 },
]);

const SELF_CHECK_URL = process.env.HEEW_STATUS_SELF_URL || `http://127.0.0.1:${process.env.PORT || 5000}`;

let checkerTimer = null;
let summaryCache = null;
let summaryCacheAt = 0;
const SUMMARY_CACHE_TTL_MS = 5000;

const outageStreak = new Map();

const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 120;
const RATE_MAX_BUCKETS = 10000;
const rateBuckets = new Map();

function pruneRateBuckets() {
  const cutoff = Date.now() - RATE_WINDOW_MS;
  if (rateBuckets.size > RATE_MAX_BUCKETS) {
    rateBuckets.clear();
    return;
  }
  for (const [key, timestamps] of rateBuckets) {
    const filtered = timestamps.filter((t) => t > cutoff);
    if (filtered.length === 0) rateBuckets.delete(key);
    else rateBuckets.set(key, filtered);
  }
}

export function statusRateLimiter(req, res, next) {
  const key = req.ip || "unknown";
  const now = Date.now();
  pruneRateBuckets();

  const timestamps = (rateBuckets.get(key) || []).filter((t) => t > now - RATE_WINDOW_MS);
  if (timestamps.length >= RATE_MAX_REQUESTS) {
    return res.status(429).json({ error: "Слишком много запросов. Попробуйте позже." });
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  next();
}

export function getStatusComponents() {
  return STATUS_COMPONENTS.map((c) => ({ ...c }));
}

export function invalidateStatusSummaryCache() {
  summaryCache = null;
  summaryCacheAt = 0;
}

export async function initializeStatusSchema(client) {
  if (!client) throw new Error("[CRITICAL] Database client is required");
  await client.exec(`
    CREATE TABLE IF NOT EXISTS status_checks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      component TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('operational', 'degraded', 'outage')),
      response_ms INTEGER NOT NULL DEFAULT 0,
      detail TEXT DEFAULT '',
      checked_at DATETIME NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_status_checks_component_time ON status_checks(component, checked_at);
    CREATE INDEX IF NOT EXISTS idx_status_checks_time ON status_checks(checked_at);

    CREATE TABLE IF NOT EXISTS status_incidents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      component TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('outage', 'degraded')),
      title TEXT NOT NULL,
      message TEXT DEFAULT '',
      started_at DATETIME NOT NULL,
      resolved_at DATETIME,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved')),
      updated_at DATETIME NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_status_incidents_status ON status_incidents(status);
    CREATE INDEX IF NOT EXISTS idx_status_incidents_component ON status_incidents(component, started_at);
  `);
}

function isoNow() {
  return new Date().toISOString();
}

function isMissingTableError(err) {
  return Boolean(err && typeof err.message === "string" && err.message.includes("no such table"));
}

function parseSqliteUtc(value) {
  if (!value) return null;
  const text = String(value).trim();
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(text);
  if (match) {
    const parsed = new Date(`${match[1]}T${match[2]}Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function minutesAgoIso(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

function hoursAgoIso(hours) {
  return new Date(Date.now() - hours * 3600 * 1000).toISOString();
}

async function httpCheck(url) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    const responseMs = Date.now() - startedAt;
    if (!res.ok) {
      return { ok: false, status: STATUS_OUTAGE, responseMs, detail: `HTTP ${res.status}` };
    }
    return { ok: true, status: STATUS_OK, responseMs, detail: "" };
  } catch (err) {
    const responseMs = Date.now() - startedAt;
    return {
      ok: false,
      status: STATUS_OUTAGE,
      responseMs,
      detail: err?.name === "AbortError" ? "Таймаут проверки" : "Сервис недоступен",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function databaseCheck(client) {
  const startedAt = Date.now();
  try {
    const row = await client.get("SELECT 1 AS ok");
    const responseMs = Date.now() - startedAt;
    if (!row || row.ok !== 1) {
      return { status: STATUS_OUTAGE, responseMs, detail: "Недоступна" };
    }
    return { status: STATUS_OK, responseMs, detail: "" };
  } catch {
    return { status: STATUS_OUTAGE, responseMs: Date.now() - startedAt, detail: "Ошибка запроса" };
  }
}

async function workerCheck(client) {
  const startedAt = Date.now();
  try {
    const heartbeat = await client.get(
      "SELECT worker_id, status, last_heartbeat_at FROM worker_heartbeats ORDER BY last_heartbeat_at DESC LIMIT 1"
    );
    const responseMs = Date.now() - startedAt;

    if (!heartbeat) {
      return { status: STATUS_OK, responseMs, detail: "Очередь простаивает" };
    }

    const lastBeat = parseSqliteUtc(heartbeat.last_heartbeat_at);
    if (!lastBeat) {
      return { status: STATUS_DEGRADED, responseMs, detail: "Не удалось определить состояние" };
    }

    const ageMs = Date.now() - lastBeat.getTime();
    if (ageMs > 10 * 60 * 1000) {
      return { status: STATUS_DEGRADED, responseMs, detail: "Воркер давно не выходил на связь" };
    }

    const staleSince = minutesAgoIso(30);
    const stale = await client.get(
      "SELECT COUNT(*) AS c FROM job_queue WHERE status IN ('pending', 'retrying') AND created_at <= ?",
      [staleSince]
    );
    if (stale && stale.c > 0) {
      return { status: STATUS_DEGRADED, responseMs, detail: "Есть зависшие задачи" };
    }

    return { status: STATUS_OK, responseMs, detail: "" };
  } catch (err) {
    if (isMissingTableError(err)) {
      return { status: STATUS_OK, responseMs: Date.now() - startedAt, detail: "Подсистема не активирована" };
    }
    return { status: STATUS_DEGRADED, responseMs: Date.now() - startedAt, detail: "Не удалось проверить" };
  }
}

async function backupCheck(client) {
  const startedAt = Date.now();
  try {
    const row = await client.get(
      "SELECT backup_id, created_at, tier FROM database_backups WHERE status = 'completed' ORDER BY id DESC LIMIT 1"
    );
    const responseMs = Date.now() - startedAt;

    if (!row || !row.created_at) {
      return { status: STATUS_DEGRADED, responseMs, detail: "Ещё не создана" };
    }

    const createdAt = parseSqliteUtc(row.created_at);
    if (!createdAt) {
      return { status: STATUS_DEGRADED, responseMs, detail: "Не удалось определить возраст" };
    }

    const ageHours = (Date.now() - createdAt.getTime()) / 3600000;
    if (ageHours > 48) {
      return { status: STATUS_DEGRADED, responseMs, detail: "Старше 48 часов" };
    }
    if (ageHours > 24) {
      return { status: STATUS_DEGRADED, responseMs, detail: "Старше суток" };
    }
    return { status: STATUS_OK, responseMs, detail: "" };
  } catch (err) {
    if (isMissingTableError(err)) {
      return { status: STATUS_OK, responseMs: Date.now() - startedAt, detail: "Подсистема не активирована" };
    }
    return { status: STATUS_DEGRADED, responseMs: Date.now() - startedAt, detail: "Не удалось проверить" };
  }
}

async function redisCheck() {
  const startedAt = Date.now();
  if (process.env.HEEW_REDIS_ENABLED === "0") {
    return null;
  }
  const responseMs = Date.now() - startedAt;
  if (isRedisConnected()) {
    return { status: STATUS_OK, responseMs, detail: "" };
  }
  return { status: STATUS_DEGRADED, responseMs, detail: "Используется локальный кэш" };
}

async function runCheck(client, component) {
  switch (component.type) {
    case "http":
      return httpCheck(`${SELF_CHECK_URL}/api/status/ping`);
    case "db":
      return databaseCheck(client);
    case "worker":
      return workerCheck(client);
    case "backup":
      return backupCheck(client);
    case "redis":
      return redisCheck();
    default:
      return { status: STATUS_OK, responseMs: 0, detail: "" };
  }
}

function resolveActiveIncidents(client, resolvedComponent) {
  return client.run(
    `UPDATE status_incidents
     SET status = 'resolved', resolved_at = ?, updated_at = ?
     WHERE component = ? AND status = 'active'`,
    [isoNow(), isoNow(), resolvedComponent]
  );
}

async function openOrKeepIncident(client, component, detail) {
  const existing = await client.get(
    "SELECT id FROM status_incidents WHERE component = ? AND status = 'active' LIMIT 1",
    [component]
  );
  if (existing) {
    await client.run("UPDATE status_incidents SET message = ?, updated_at = ? WHERE id = ?", [
      detail || "",
      isoNow(),
      existing.id,
    ]);
    return existing.id;
  }

  const componentLabel = STATUS_COMPONENTS.find((c) => c.code === component)?.label || component;
  const result = await client.run(
    `INSERT INTO status_incidents (component, severity, title, message, started_at, status, updated_at)
     VALUES (?, 'outage', ?, ?, ?, 'active', ?)`,
    [component, `Сбой: ${componentLabel}`, detail || "", isoNow(), isoNow()]
  );
  return result?.lastID ?? result?.id ?? null;
}

export async function runAllStatusChecks(client) {
  if (!client) return [];
  const results = [];

  for (const component of STATUS_COMPONENTS) {
    const skip = component.code === "redis" && process.env.HEEW_REDIS_ENABLED === "0";
    if (skip) continue;

    let check;
    try {
      check = await runCheck(client, component);
    } catch {
      check = { status: STATUS_OUTAGE, responseMs: 0, detail: "Непредвиденная ошибка проверки" };
    }

    const status = check.status || STATUS_OK;
    const responseMs = Number.isFinite(check.responseMs) ? Math.round(check.responseMs) : 0;
    const detail = String(check.detail || "").slice(0, 500);
    const checkedAt = isoNow();

    try {
      await client.run(
        "INSERT INTO status_checks (component, status, response_ms, detail, checked_at) VALUES (?, ?, ?, ?, ?)",
        [component.code, status, responseMs, detail, checkedAt]
      );

      if (status === STATUS_OUTAGE) {
        const streak = (outageStreak.get(component.code) || 0) + 1;
        outageStreak.set(component.code, streak);
        if (streak >= OUTAGE_THRESHOLD) {
          await openOrKeepIncident(client, component.code, detail);
        }
      } else {
        outageStreak.set(component.code, 0);
        if (status === STATUS_OK) {
          await resolveActiveIncidents(client, component.code);
        }
      }
    } catch (err) {
      logger.warn(`[WARNING] Не удалось сохранить статус-проверку ${component.code}: ${err.message}`);
    }

    results.push({ component: component.code, status, responseMs, detail, checkedAt });
  }

  return results;
}

async function pruneOldChecks(client) {
  try {
    await client.run("DELETE FROM status_checks WHERE checked_at < ?", [hoursAgoIso(PRUNE_OLDER_THAN_DAYS * 24)]);
  } catch (err) {
    logger.warn(`[WARNING] Не удалось очистить старые статус-проверки: ${err.message}`);
  }
}

export function startStatusChecker(client) {
  if (checkerTimer) return;

  const tick = async () => {
    try {
      await runAllStatusChecks(client);
      await pruneOldChecks(client);
    } catch (err) {
      logger.warn(`[WARNING] Ошибка цикла проверки статуса: ${err.message}`);
    }
  };

  checkerTimer = setInterval(tick, CHECK_INTERVAL_MS);
  setTimeout(() => {
    tick().catch(() => {});
  }, 3000);
}

function statusToRank(status) {
  if (status === STATUS_OUTAGE) return 2;
  if (status === STATUS_DEGRADED) return 1;
  return 0;
}

function worstOf(statuses) {
  let worst = null;
  for (const s of statuses) {
    if (!s) continue;
    if (worst === null || statusToRank(s) > statusToRank(worst)) worst = s;
  }
  return worst || STATUS_OK;
}

async function componentUptimes(client, component) {
  const uptimes = {};
  for (const window of UPTIME_WINDOWS) {
    const since = hoursAgoIso(window.hours);
    try {
      const row = await client.get(
        `SELECT
           SUM(CASE WHEN status IN ('operational', 'degraded') THEN 1 ELSE 0 END) AS up,
           COUNT(*) AS total
         FROM status_checks
         WHERE component = ? AND checked_at >= ?`,
        [component, since]
      );
      const total = Number(row?.total || 0);
      if (total >= window.minSamples) {
        const up = Number(row?.up || 0);
        uptimes[window.code] = Number(((up / total) * 100).toFixed(2));
      } else {
        uptimes[window.code] = null;
      }
    } catch {
      uptimes[window.code] = null;
    }
  }
  return uptimes;
}

async function lastCheckRow(client, component) {
  try {
    const row = await client.get(
      "SELECT status, response_ms, detail, checked_at FROM status_checks WHERE component = ? ORDER BY checked_at DESC, id DESC LIMIT 1",
      [component]
    );
    return row || null;
  } catch {
    return null;
  }
}

export async function getActiveIncidents(client) {
  try {
    const rows = await client.all(
      "SELECT * FROM status_incidents WHERE status = 'active' ORDER BY started_at DESC"
    );
    return rows.map(normalizeIncident);
  } catch {
    return [];
  }
}

function normalizeIncident(row) {
  const componentLabel = STATUS_COMPONENTS.find((c) => c.code === row.component)?.label || row.component;
  const durationSeconds =
    row.resolved_at && row.started_at
      ? Math.max(0, Math.floor((new Date(row.resolved_at).getTime() - new Date(row.started_at).getTime()) / 1000))
      : null;
  return {
    id: row.id,
    component: row.component,
    componentLabel,
    severity: row.severity,
    title: row.title,
    message: row.message,
    startedAt: row.started_at,
    resolvedAt: row.resolved_at || null,
    status: row.status,
    durationSeconds,
  };
}

export async function getStatusSummary(client) {
  if (summaryCache && Date.now() - summaryCacheAt < SUMMARY_CACHE_TTL_MS) {
    return summaryCache;
  }

  const components = [];
  const componentStatuses = [];

  for (const component of STATUS_COMPONENTS) {
    if (component.code === "redis" && process.env.HEEW_REDIS_ENABLED === "0") continue;

    const last = await lastCheckRow(client, component.code);
    const status = last?.status || STATUS_OK;
    componentStatuses.push(status);

    components.push({
      code: component.code,
      label: component.label,
      status,
      responseMs: last ? Math.round(Number(last.response_ms || 0)) : null,
      detail: last?.detail || "",
      lastCheckedAt: last?.checked_at || null,
      uptime: await componentUptimes(client, component.code),
    });
  }

  const activeIncidents = await getActiveIncidents(client);

  const summary = {
    generatedAt: isoNow(),
    overall: worstOf(componentStatuses),
    components,
    activeIncidents,
  };

  summaryCache = summary;
  summaryCacheAt = Date.now();
  return summary;
}

export async function getStatusIncidents(client, { limit = 50 } = {}) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  try {
    const rows = await client.all(
      "SELECT * FROM status_incidents ORDER BY started_at DESC LIMIT ?",
      [safeLimit]
    );
    return rows.map(normalizeIncident);
  } catch {
    return [];
  }
}

export async function getStatusHistory(client, { days = 90 } = {}) {
  const safeDays = Math.min(Math.max(Number(days) || 90, 7), 90);
  const since = hoursAgoIso(safeDays * 24);
  const bucketsByDate = new Map();

  const utcDateKey = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString().slice(0, 10);
  };

  try {
    const rows = await client.all(
      "SELECT component, status, checked_at FROM status_checks WHERE checked_at >= ?",
      [since]
    );

    for (const row of rows) {
      const date = utcDateKey(row.checked_at);
      if (!date) continue;
      if (!bucketsByDate.has(date)) {
        bucketsByDate.set(date, {});
      }
      const bucket = bucketsByDate.get(date);
      const current = bucket[row.component];
      const next = row.status;
      if (!current || statusToRank(next) > statusToRank(current)) {
        bucket[row.component] = next;
      }
    }
  } catch {
    // Пустой ответ при ошибке
  }

  const buckets = [];
  const now = Date.now();
  const startDay = new Date(now - (safeDays - 1) * 24 * 3600 * 1000);
  startDay.setUTCHours(0, 0, 0, 0);

  for (let i = 0; i < safeDays; i++) {
    const day = new Date(startDay.getTime() + i * 24 * 3600 * 1000);
    const date = day.toISOString().slice(0, 10);
    const raw = bucketsByDate.get(date) || {};
    const components = {};
    const componentValues = [];
    for (const component of STATUS_COMPONENTS) {
      if (component.code === "redis" && process.env.HEEW_REDIS_ENABLED === "0") continue;
      const value = raw[component.code] || "no_data";
      components[component.code] = value;
      if (value !== "no_data") componentValues.push(value);
    }
    buckets.push({ date, components, overall: worstOf(componentValues) });
  }

  return { days: safeDays, startDate: buckets[0]?.date || null, endDate: buckets[buckets.length - 1]?.date || null, buckets };
}