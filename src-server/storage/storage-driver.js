import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

/**
 * Base Abstract Storage Driver
 */
export class StorageDriver {
  constructor(driverName) {
    this.driverName = driverName;
  }

  async putObject(_storageKey, _buffer, _meta = {}) {
    throw new Error('Method putObject() must be implemented');
  }

  async getObject(_storageKey) {
    throw new Error('Method getObject() must be implemented');
  }

  async deleteObject(_storageKey) {
    throw new Error('Method deleteObject() must be implemented');
  }

  async hasObject(_storageKey) {
    throw new Error('Method hasObject() must be implemented');
  }

  async getObjectStats(_storageKey) {
    throw new Error('Method getObjectStats() must be implemented');
  }

  async listObjects(_prefix = '') {
    throw new Error('Method listObjects() must be implemented');
  }
}

/**
 * In-Memory Storage Driver for tests and CI
 */
export class MemoryStorageDriver extends StorageDriver {
  constructor() {
    super('memory');
    this.objects = new Map();
  }

  async putObject(storageKey, buffer, meta = {}) {
    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    this.objects.set(storageKey, {
      buffer: buf,
      size: buf.length,
      sha256,
      meta,
      createdAt: new Date().toISOString(),
    });
    return { storageKey, size: buf.length, sha256 };
  }

  async getObject(storageKey) {
    const item = this.objects.get(storageKey);
    if (!item) {
      throw new Error(`[CRITICAL] Object not found in storage: ${storageKey}`);
    }
    return item.buffer;
  }

  async deleteObject(storageKey) {
    return this.objects.delete(storageKey);
  }

  async hasObject(storageKey) {
    return this.objects.has(storageKey);
  }

  async getObjectStats(storageKey) {
    const item = this.objects.get(storageKey);
    if (!item) return null;
    return {
      storageKey,
      size: item.size,
      sha256: item.sha256,
      createdAt: item.createdAt,
    };
  }

  async listObjects(prefix = '') {
    const results = [];
    for (const [key, item] of this.objects.entries()) {
      if (!prefix || key.startsWith(prefix)) {
        results.push({
          storageKey: key,
          size: item.size,
          sha256: item.sha256,
          createdAt: item.createdAt,
        });
      }
    }
    return results;
  }

  clear() {
    this.objects.clear();
  }
}

/**
 * Local File System Storage Driver
 */
export class LocalStorageDriver extends StorageDriver {
  constructor(options = {}) {
    super('local');
    this.rootDir = path.resolve(options.rootDir || path.join(process.cwd(), 'storage', 'objects'));
    if (!fs.existsSync(this.rootDir)) {
      fs.mkdirSync(this.rootDir, { recursive: true });
    }
  }

  _resolveSafePath(storageKey) {
    // Prevent directory traversal
    const normalizedKey = path.normalize(storageKey).replace(/^(\.\.(\/|\\|$))+/, '');
    const resolvedPath = path.resolve(this.rootDir, normalizedKey);
    if (!resolvedPath.startsWith(this.rootDir)) {
      throw new Error(`[CRITICAL] Directory traversal attempt detected for storage key: ${storageKey}`);
    }
    return resolvedPath;
  }

  async putObject(storageKey, buffer, meta = {}) {
    const filePath = this._resolveSafePath(storageKey);
    const dir = path.dirname(filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');

    // Atomic write via temp file
    const tempPath = `${filePath}.tmp-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    fs.writeFileSync(tempPath, buf);
    fs.renameSync(tempPath, filePath);

    return {
      storageKey,
      size: buf.length,
      sha256,
      meta,
    };
  }

  async getObject(storageKey) {
    const filePath = this._resolveSafePath(storageKey);
    if (!fs.existsSync(filePath)) {
      throw new Error(`[CRITICAL] Object not found in storage: ${storageKey}`);
    }
    return fs.readFileSync(filePath);
  }

  async deleteObject(storageKey) {
    const filePath = this._resolveSafePath(storageKey);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      return true;
    }
    return false;
  }

  async hasObject(storageKey) {
    const filePath = this._resolveSafePath(storageKey);
    return fs.existsSync(filePath);
  }

  async getObjectStats(storageKey) {
    const filePath = this._resolveSafePath(storageKey);
    if (!fs.existsSync(filePath)) return null;

    const stats = fs.statSync(filePath);
    const buf = fs.readFileSync(filePath);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    return {
      storageKey,
      size: stats.size,
      sha256,
      createdAt: stats.birthtime.toISOString(),
    };
  }

  async listObjects(prefix = '') {
    const results = [];
    const walk = (currentDir, relPrefix = '') => {
      if (!fs.existsSync(currentDir)) return;
      const entries = fs.readdirSync(currentDir, { withFileTypes: true });
      for (const entry of entries) {
        const fullPath = path.join(currentDir, entry.name);
        const relKey = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          walk(fullPath, relKey);
        } else if (entry.isFile()) {
          if (entry.name.includes('.tmp-')) continue;
          const normalizedKey = relKey.replace(/\\/g, '/');
          if (!prefix || normalizedKey.startsWith(prefix)) {
            const stats = fs.statSync(fullPath);
            results.push({
              storageKey: normalizedKey,
              size: stats.size,
              createdAt: stats.birthtime.toISOString(),
            });
          }
        }
      }
    };
    walk(this.rootDir);
    return results;
  }
}

/**
 * Storage Driver Factory
 */
export function createStorageDriver(options = {}) {
  const driverType = options.driver || process.env.STORAGE_DRIVER || 'memory';
  if (driverType === 'local') {
    return new LocalStorageDriver(options);
  }
  return new MemoryStorageDriver();
}
