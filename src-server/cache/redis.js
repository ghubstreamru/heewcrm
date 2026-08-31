import Redis from 'ioredis';
import { logger } from '../telemetry/logger.js';

/**
 * Enterprise Redis Cache, Queue & Pub/Sub Adapter for Heew CRM
 * With transparent In-Memory fallback, Distributed Locks, and Telemetry Collectors.
 */

let redisClient = null;
let redisPubClient = null;
let isConnected = false;

// In-Memory структуры для режима Fallback
const inMemoryFallbackMap = new Map(); // key -> { value, expiresAt }
const inMemorySets = new Map(); // key -> Set<string>
const inMemoryLists = new Map(); // key -> string[]
const inMemorySortedSets = new Map(); // key -> Map<string, number>

// Счетчики операций и эффективности (Hit / Miss)
const redisCounters = {
  hits: 0,
  misses: 0,
  opsCount: 0,
  lastOpsSample: 0,
  lastOpsTime: Date.now(),
  currentOpsPerSec: 0,
};

const REDIS_URL = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const REDIS_ENABLED = process.env.HEEW_REDIS_ENABLED !== '0';

export function initializeRedis() {
  if (!REDIS_ENABLED) {
    logger.info('Redis отключен флагом HEEW_REDIS_ENABLED=0. Используется локальный in-memory fallback.');
    return;
  }

  try {
    redisClient = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
      lazyConnect: true,
      retryStrategy: (times) => {
        return Math.min(times * 2000, 30000);
      },
    });

    redisClient.on('connect', () => {
      isConnected = true;
      logger.info(`[Redis] Успешно подключен к ${REDIS_URL}`);
    });

    redisClient.on('error', (err) => {
      if (isConnected) {
        logger.warn(`[Redis] Потеря соединения: ${err.message}. Переключение на fallback.`);
      }
      isConnected = false;
    });

    redisClient.connect().catch(() => {
      isConnected = false;
    });
  } catch (err) {
    isConnected = false;
    logger.warn(`[Redis] Ошибка инициализации клиента: ${err.message}`);
  }
}

export function isRedisConnected() {
  return isConnected && redisClient?.status === 'ready';
}

function recordOp(isHit = null) {
  redisCounters.opsCount += 1;
  if (isHit === true) redisCounters.hits += 1;
  if (isHit === false) redisCounters.misses += 1;

  const now = Date.now();
  if (now - redisCounters.lastOpsTime >= 5000) {
    const diffSec = (now - redisCounters.lastOpsTime) / 1000;
    const diffOps = redisCounters.opsCount - redisCounters.lastOpsSample;
    redisCounters.currentOpsPerSec = Number((diffOps / diffSec).toFixed(1));
    redisCounters.lastOpsSample = redisCounters.opsCount;
    redisCounters.lastOpsTime = now;
  }
}

// =============================================================================
// 1. KV КЭШИРОВАНИЕ (GET / SET / DEL)
// =============================================================================

export async function cacheGet(key) {
  if (isRedisConnected()) {
    try {
      const raw = await redisClient.get(key);
      if (!raw) {
        recordOp(false);
        return null;
      }
      recordOp(true);
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    } catch {
      // fallback
    }
  }

  const item = inMemoryFallbackMap.get(key);
  if (!item) {
    recordOp(false);
    return null;
  }
  if (item.expiresAt && Date.now() > item.expiresAt) {
    inMemoryFallbackMap.delete(key);
    recordOp(false);
    return null;
  }
  recordOp(true);
  return item.value;
}

export async function cacheSet(key, value, ttlSeconds = 300) {
  recordOp();
  const serialized = typeof value === 'string' ? value : JSON.stringify(value);
  if (isRedisConnected()) {
    try {
      if (ttlSeconds > 0) {
        await redisClient.set(key, serialized, 'EX', ttlSeconds);
      } else {
        await redisClient.set(key, serialized);
      }
      return true;
    } catch {
      // fallback
    }
  }

  inMemoryFallbackMap.set(key, {
    value,
    expiresAt: ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
  });
  return true;
}

export async function cacheDel(key) {
  recordOp();
  if (isRedisConnected()) {
    try {
      await redisClient.del(key);
    } catch {
      // ignore
    }
  }
  inMemoryFallbackMap.delete(key);
  return true;
}

// =============================================================================
// 2. SET СТРУКТУРЫ (SCARD / SADD / SREM)
// =============================================================================

export async function setAdd(key, member) {
  recordOp();
  if (isRedisConnected()) {
    try {
      await redisClient.sadd(key, String(member));
      return true;
    } catch {}
  }
  if (!inMemorySets.has(key)) inMemorySets.set(key, new Set());
  inMemorySets.get(key).add(String(member));
  return true;
}

export async function setRem(key, member) {
  recordOp();
  if (isRedisConnected()) {
    try {
      await redisClient.srem(key, String(member));
      return true;
    } catch {}
  }
  if (inMemorySets.has(key)) {
    inMemorySets.get(key).delete(String(member));
  }
  return true;
}

export async function setCard(key) {
  recordOp();
  if (isRedisConnected()) {
    try {
      return await redisClient.scard(key);
    } catch {}
  }
  return inMemorySets.get(key)?.size || 0;
}

// =============================================================================
// 3. LIST ОЧЕРЕДИ (LLEN / LPUSH / RPOP)
// =============================================================================

export async function queuePush(key, item) {
  recordOp();
  const serialized = typeof item === 'string' ? item : JSON.stringify(item);
  if (isRedisConnected()) {
    try {
      return await redisClient.lpush(key, serialized);
    } catch {}
  }
  if (!inMemoryLists.has(key)) inMemoryLists.set(key, []);
  inMemoryLists.get(key).unshift(serialized);
  return inMemoryLists.get(key).length;
}

export async function queuePop(key) {
  recordOp();
  if (isRedisConnected()) {
    try {
      const raw = await redisClient.rpop(key);
      if (!raw) return null;
      try {
        return JSON.parse(raw);
      } catch {
        return raw;
      }
    } catch {}
  }
  const list = inMemoryLists.get(key);
  if (!list || list.length === 0) return null;
  const raw = list.pop();
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export async function queueLen(key) {
  recordOp();
  if (isRedisConnected()) {
    try {
      return await redisClient.llen(key);
    } catch {}
  }
  return inMemoryLists.get(key)?.length || 0;
}

// =============================================================================
// 4. SORTED SETS (ZCARD / ZADD)
// =============================================================================

export async function zsetAdd(key, score, member) {
  recordOp();
  if (isRedisConnected()) {
    try {
      await redisClient.zadd(key, score, String(member));
      return true;
    } catch {}
  }
  if (!inMemorySortedSets.has(key)) inMemorySortedSets.set(key, new Map());
  inMemorySortedSets.get(key).set(String(member), score);
  return true;
}

export async function zsetCard(key) {
  recordOp();
  if (isRedisConnected()) {
    try {
      return await redisClient.zcard(key);
    } catch {}
  }
  return inMemorySortedSets.get(key)?.size || 0;
}

// =============================================================================
// 5. РАСПРЕДЕЛЕННЫЕ БЛОКИРОВКИ (Redlock Pattern: SET NX EX)
// =============================================================================

export async function acquireLock(lockKey, ttlSeconds = 10) {
  recordOp();
  const token = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  if (isRedisConnected()) {
    try {
      const res = await redisClient.set(`lock:${lockKey}`, token, 'NX', 'EX', ttlSeconds);
      return res === 'OK' ? token : null;
    } catch {}
  }

  const existing = inMemoryFallbackMap.get(`lock:${lockKey}`);
  if (existing && (!existing.expiresAt || Date.now() < existing.expiresAt)) {
    return null; // locked
  }
  inMemoryFallbackMap.set(`lock:${lockKey}`, {
    value: token,
    expiresAt: Date.now() + ttlSeconds * 1000,
  });
  return token;
}

export async function releaseLock(lockKey, token) {
  recordOp();
  if (isRedisConnected()) {
    try {
      // Безопасный Lua скрипт для атомарного освобождения
      const lua = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("del", KEYS[1])
        else
          return 0
        end
      `;
      await redisClient.eval(lua, 1, `lock:${lockKey}`, token);
      return true;
    } catch {}
  }

  const existing = inMemoryFallbackMap.get(`lock:${lockKey}`);
  if (existing && existing.value === token) {
    inMemoryFallbackMap.delete(`lock:${lockKey}`);
  }
  return true;
}

// =============================================================================
// 6. PUB / SUB
// =============================================================================

export async function publishEvent(channel, data) {
  recordOp();
  const payload = typeof data === 'string' ? data : JSON.stringify(data);
  if (isRedisConnected()) {
    try {
      if (!redisPubClient) {
        redisPubClient = redisClient.duplicate();
      }
      await redisPubClient.publish(channel, payload);
      return true;
    } catch {}
  }
  return false;
}

// =============================================================================
// 7. ТЕЛЕМЕТРИЯ И СБОР МЕТРИК ДЛЯ PROMETHEUS
// =============================================================================

export async function getRedisTelemetry() {
  const totalQueries = redisCounters.hits + redisCounters.misses;
  const hitRatio = totalQueries > 0 ? Number(((redisCounters.hits / totalQueries) * 100).toFixed(1)) : 100;

  let usedMemoryBytes = inMemoryFallbackMap.size * 512;
  let connectedClients = isRedisConnected() ? 1 : 0;
  let evictedKeys = 0;

  // Если Redis онлайн — получаем реальные системные метрики из INFO
  if (isRedisConnected()) {
    try {
      const infoMemory = await redisClient.info('memory');
      const memMatch = infoMemory.match(/used_memory:(\d+)/);
      if (memMatch) usedMemoryBytes = parseInt(memMatch[1], 10);

      const infoStats = await redisClient.info('stats');
      const evictMatch = infoStats.match(/evicted_keys:(\d+)/);
      if (evictMatch) evictedKeys = parseInt(evictMatch[1], 10);

      const infoClients = await redisClient.info('clients');
      const clientMatch = infoClients.match(/connected_clients:(\d+)/);
      if (clientMatch) connectedClients = parseInt(clientMatch[1], 10);
    } catch {}
  }

  // Замеры длины ключевых очередей и множеств
  const webhooksDlqLen = await queueLen('queue:webhooks_dlq');
  const delayedRemindersCard = await zsetCard('queue:delayed_reminders');
  const activeSessionsCard = await setCard('global:active_sessions');

  return {
    connected: isRedisConnected(),
    status: isRedisConnected() ? 'online' : 'standby_memory_fallback',
    opsPerSec: redisCounters.currentOpsPerSec,
    hitRatioPercent: hitRatio,
    hitsTotal: redisCounters.hits,
    missesTotal: redisCounters.misses,
    usedMemoryBytes,
    connectedClients,
    evictedKeysTotal: evictedKeys,
    queues: {
      webhooksDlq: webhooksDlqLen,
      delayedReminders: delayedRemindersCard,
      activeSessions: activeSessionsCard,
    },
  };
}

export function getRedisStatus() {
  return {
    enabled: REDIS_ENABLED,
    connected: isRedisConnected(),
    url: REDIS_URL.replace(/\/\/.*@/, '//***@'),
    status: isRedisConnected() ? 'online' : 'standby_memory_fallback',
    cachedKeysCount: inMemoryFallbackMap.size,
  };
}
