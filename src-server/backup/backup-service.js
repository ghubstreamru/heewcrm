import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DIALECTS } from '../db/dialect.js';
import {
  createBackupSnapshot,
  computeFileSha256,
} from '../db/transfer/backup-manager.js';
import {
  getBackupMasterKey,
  deriveBackupKey,
  encryptBackupFile,
  decryptBackupBuffer,
} from './backup-crypto.js';

export const BACKUP_TIERS = {
  HOURLY: 'hourly',
  DAILY: 'daily',
  WEEKLY: 'weekly',
  MONTHLY: 'monthly',
  ARCHIVE: 'archive',
};

export const BACKUP_STATUS = {
  IN_PROGRESS: 'in_progress',
  COMPLETED: 'completed',
  FAILED: 'failed',
  PRUNED: 'pruned',
};

export const TIER_TTL_MS = {
  [BACKUP_TIERS.HOURLY]: 24 * 3600 * 1000,          // 24 hours
  [BACKUP_TIERS.DAILY]: 30 * 24 * 3600 * 1000,      // 30 days
  [BACKUP_TIERS.WEEKLY]: 12 * 7 * 24 * 3600 * 1000, // 12 weeks (84 days)
  [BACKUP_TIERS.MONTHLY]: 365 * 24 * 3600 * 1000,   // 365 days
  [BACKUP_TIERS.ARCHIVE]: 5 * 365 * 24 * 3600 * 1000, // 5 years
};

/**
 * Calculates expiry ISO string based on tier and reference date
 */
export function calculateBackupExpiry(tier = BACKUP_TIERS.DAILY, fromDate = new Date()) {
  const ttl = TIER_TTL_MS[tier] || TIER_TTL_MS[BACKUP_TIERS.DAILY];
  const fromMs = fromDate instanceof Date ? fromDate.getTime() : new Date(fromDate).getTime();
  return new Date(fromMs + ttl).toISOString();
}

/**
 * Initializes the database_backups registry table
 */
export async function initializeBackupRegistrySchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  if (isPg) {
    await client.exec(`
      CREATE TABLE IF NOT EXISTS database_backups (
        id SERIAL PRIMARY KEY,
        backup_id TEXT UNIQUE NOT NULL,
        tier TEXT NOT NULL DEFAULT 'daily',
        status TEXT NOT NULL DEFAULT 'completed',
        file_path TEXT NOT NULL,
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        plain_checksum_sha256 TEXT NOT NULL,
        encrypted_checksum_sha256 TEXT NOT NULL,
        is_encrypted BOOLEAN NOT NULL DEFAULT TRUE,
        total_tables INTEGER NOT NULL DEFAULT 0,
        total_rows INTEGER NOT NULL DEFAULT 0,
        started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        completed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at TIMESTAMP WITH TIME ZONE,
        metadata_json TEXT DEFAULT '{}',
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_database_backups_tier_status ON database_backups(tier, status);
      CREATE INDEX IF NOT EXISTS idx_database_backups_expires ON database_backups(expires_at, status);
    `);
    return;
  }

  // SQLite schema
  await client.exec(`
    CREATE TABLE IF NOT EXISTS database_backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      backup_id TEXT UNIQUE NOT NULL,
      tier TEXT NOT NULL DEFAULT 'daily',
      status TEXT NOT NULL DEFAULT 'completed',
      file_path TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL DEFAULT 0,
      plain_checksum_sha256 TEXT NOT NULL,
      encrypted_checksum_sha256 TEXT NOT NULL,
      is_encrypted INTEGER NOT NULL DEFAULT 1,
      total_tables INTEGER NOT NULL DEFAULT 0,
      total_rows INTEGER NOT NULL DEFAULT 0,
      started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME,
      metadata_json TEXT DEFAULT '{}',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_database_backups_tier_status ON database_backups(tier, status);
    CREATE INDEX IF NOT EXISTS idx_database_backups_expires ON database_backups(expires_at, status);
  `);
}

function normalizeBackupRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    backupId: row.backup_id,
    tier: row.tier,
    status: row.status,
    filePath: row.file_path,
    fileSizeBytes: Number(row.file_size_bytes || 0),
    plainChecksumSha256: row.plain_checksum_sha256,
    encryptedChecksumSha256: row.encrypted_checksum_sha256,
    isEncrypted: row.is_encrypted === true || row.is_encrypted === 1,
    totalTables: Number(row.total_tables || 0),
    totalRows: Number(row.total_rows || 0),
    startedAt: row.started_at,
    completedAt: row.completed_at,
    expiresAt: row.expires_at || null,
    metadata: typeof row.metadata_json === 'string' ? JSON.parse(row.metadata_json || '{}') : (row.metadata_json || {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Creates an authenticated AES-256-GCM encrypted backup of the database
 */
export async function createEncryptedBackup({
  client,
  backupDir = path.resolve(process.cwd(), 'backups'),
  tier = BACKUP_TIERS.DAILY,
  key = null,
  sourceFilePath = null,
  now = new Date(),
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const effectiveKey = key || deriveBackupKey(await getBackupMasterKey());
  const startedAt = now.toISOString();

  // 1. Create consistent plain snapshot and initial manifest
  const snapshotRes = await createBackupSnapshot(client, { backupDir, sourceFilePath });
  const rawSnapshotPath = snapshotRes.snapshotPath;
  const backupId = snapshotRes.backupId;
  const manifest = snapshotRes.manifest;

  const plainChecksum = manifest.checksumSha256;
  const encryptedPath = `${rawSnapshotPath}.enc`;
  const manifestPath = path.join(backupDir, `${backupId}.manifest.json`);

  // 2. Encrypt the snapshot using AES-256-GCM
  encryptBackupFile(rawSnapshotPath, encryptedPath, effectiveKey);
  const encryptedChecksum = computeFileSha256(encryptedPath);
  const encryptedStats = fs.statSync(encryptedPath);

  // 3. Securely remove the unencrypted plain snapshot
  try {
    if (fs.existsSync(rawSnapshotPath)) {
      fs.unlinkSync(rawSnapshotPath);
    }
  } catch {
    // ignore
  }

  // 4. Update manifest with encryption and retention tier metadata
  const expiresAt = calculateBackupExpiry(tier, now);
  const enrichedManifest = {
    ...manifest,
    backupId,
    tier,
    status: BACKUP_STATUS.COMPLETED,
    isEncrypted: true,
    cipher: 'aes-256-gcm',
    plainChecksumSha256: plainChecksum,
    encryptedChecksumSha256: encryptedChecksum,
    encryptedPath: path.resolve(encryptedPath),
    fileSizeBytes: encryptedStats.size,
    expiresAt,
  };

  fs.writeFileSync(manifestPath, JSON.stringify(enrichedManifest, null, 2), 'utf8');

  // 5. Register in database_backups table
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const insertSql = isPg
    ? `INSERT INTO database_backups (
        backup_id, tier, status, file_path, file_size_bytes,
        plain_checksum_sha256, encrypted_checksum_sha256, is_encrypted,
        total_tables, total_rows, started_at, completed_at, expires_at, metadata_json
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING id`
    : `INSERT INTO database_backups (
        backup_id, tier, status, file_path, file_size_bytes,
        plain_checksum_sha256, encrypted_checksum_sha256, is_encrypted,
        total_tables, total_rows, started_at, completed_at, expires_at, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const params = [
    backupId,
    tier,
    BACKUP_STATUS.COMPLETED,
    encryptedPath,
    encryptedStats.size,
    plainChecksum,
    encryptedChecksum,
    isPg ? true : 1,
    manifest.totalTables || 0,
    manifest.totalRows || 0,
    startedAt,
    new Date().toISOString(),
    expiresAt,
    JSON.stringify(enrichedManifest),
  ];

  const res = await client.run(insertSql, params);
  const recordId = res.id;

  const selectSql = isPg
    ? 'SELECT * FROM database_backups WHERE id = $1'
    : 'SELECT * FROM database_backups WHERE id = ?';
  const row = await client.get(selectSql, [recordId]);

  return {
    backupId,
    encryptedPath,
    manifestPath,
    manifest: enrichedManifest,
    entry: normalizeBackupRow(row),
  };
}

/**
 * Verifies backup file integrity and authenticated encryption
 */
export async function verifyBackupIntegrity({
  client = null,
  backupId = null,
  encryptedPath = null,
  manifestPath = null,
  key = null,
}) {
  let targetEncryptedPath = encryptedPath;
  let targetManifestPath = manifestPath;
  let expectedEncryptedChecksum = null;
  let expectedPlainChecksum = null;

  // Retrieve details from database registry if available
  if (client && backupId) {
    const isPg = client.dialect === DIALECTS.POSTGRES;
    const selectSql = isPg
      ? 'SELECT * FROM database_backups WHERE backup_id = $1'
      : 'SELECT * FROM database_backups WHERE backup_id = ?';
    const row = await client.get(selectSql, [backupId]);
    if (row) {
      targetEncryptedPath = targetEncryptedPath || row.file_path;
      expectedEncryptedChecksum = row.encrypted_checksum_sha256;
      expectedPlainChecksum = row.plain_checksum_sha256;
    }
  }

  // Retrieve details from manifest file if available
  if (!targetManifestPath && targetEncryptedPath) {
    const dir = path.dirname(targetEncryptedPath);
    const base = path.basename(targetEncryptedPath).replace(/\.sqlite\.enc$/, '').replace(/\.enc$/, '');
    const possibleManifest = path.join(dir, `${base}.manifest.json`);
    if (fs.existsSync(possibleManifest)) {
      targetManifestPath = possibleManifest;
    }
  }

  if (targetManifestPath && fs.existsSync(targetManifestPath)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(targetManifestPath, 'utf8'));
      expectedEncryptedChecksum = expectedEncryptedChecksum || manifest.encryptedChecksumSha256;
      expectedPlainChecksum = expectedPlainChecksum || manifest.plainChecksumSha256;
    } catch {
      // ignore
    }
  }

  if (!targetEncryptedPath || !fs.existsSync(targetEncryptedPath)) {
    throw new Error(`[CRITICAL] Encrypted backup file not found: ${targetEncryptedPath}`);
  }

  // 1. Verify encrypted container SHA-256 checksum
  const actualEncryptedChecksum = computeFileSha256(targetEncryptedPath);
  if (expectedEncryptedChecksum && actualEncryptedChecksum !== expectedEncryptedChecksum) {
    throw new Error(`[CRITICAL] Encrypted backup checksum mismatch! Expected: ${expectedEncryptedChecksum}, got: ${actualEncryptedChecksum}`);
  }

  // 2. Authenticated GCM decryption & Auth Tag verification
  const effectiveKey = key || deriveBackupKey(await getBackupMasterKey());
  const encryptedBuffer = fs.readFileSync(targetEncryptedPath);

  // decryptBackupBuffer will throw if auth tag is invalid (e.g. tampering or bit rot)
  const decryptedBuffer = decryptBackupBuffer(encryptedBuffer, effectiveKey);

  // 3. Verify plain payload SHA-256 checksum
  const actualPlainChecksum = crypto.createHash('sha256').update(decryptedBuffer).digest('hex');
  if (expectedPlainChecksum && actualPlainChecksum !== expectedPlainChecksum) {
    throw new Error(`[CRITICAL] Decrypted backup payload checksum mismatch! Expected: ${expectedPlainChecksum}, got: ${actualPlainChecksum}`);
  }

  return {
    valid: true,
    backupId: backupId || path.basename(targetEncryptedPath),
    verifiedAt: new Date().toISOString(),
    encryptedChecksumSha256: actualEncryptedChecksum,
    plainChecksumSha256: actualPlainChecksum,
    authTagValid: true,
    fileSizeBytes: encryptedBuffer.length,
  };
}

/**
 * Prunes expired backups according to retention policies
 * Preserves minimumBackupsToKeep baseline under all circumstances
 */
export async function pruneExpiredBackups({
  client,
  backupDir = path.resolve(process.cwd(), 'backups'),
  now = new Date(),
  minimumBackupsToKeep = 1,
  dryRun = false,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const nowIso = now instanceof Date ? now.toISOString() : new Date(now).toISOString();

  // 1. Fetch total completed backups count to enforce minimum baseline safety
  const countSql = "SELECT COUNT(*) as count FROM database_backups WHERE status = 'completed'";
  const totalCompletedRow = await client.get(countSql);
  const totalCompleted = Number(totalCompletedRow?.count || 0);

  if (totalCompleted <= minimumBackupsToKeep) {
    return {
      prunedCount: 0,
      prunedBackups: [],
      preservedCount: totalCompleted,
      reason: `Preserved all backups: completed count (${totalCompleted}) is at or below minimum threshold (${minimumBackupsToKeep})`,
    };
  }

  // 2. Fetch candidates for expiration ordered from oldest to newest
  const expiredSql = isPg
    ? `SELECT * FROM database_backups WHERE status = 'completed' AND expires_at <= $1 ORDER BY expires_at ASC`
    : `SELECT * FROM database_backups WHERE status = 'completed' AND expires_at <= ? ORDER BY expires_at ASC`;

  const candidates = await client.all(expiredSql, [nowIso]);
  if (!candidates || candidates.length === 0) {
    return {
      prunedCount: 0,
      prunedBackups: [],
      preservedCount: totalCompleted,
      reason: 'No expired backups found',
    };
  }

  // 3. Ensure we never prune down below minimumBackupsToKeep
  const maxToPrune = Math.max(0, totalCompleted - minimumBackupsToKeep);
  const toPrune = candidates.slice(0, maxToPrune);
  const prunedList = [];

  for (const raw of toPrune) {
    const backup = normalizeBackupRow(raw);

    if (!dryRun) {
      // Remove encrypted file
      if (fs.existsSync(backup.filePath)) {
        try {
          fs.unlinkSync(backup.filePath);
        } catch {
          // ignore
        }
      }

      // Remove manifest file
      const manifestPath = path.join(backupDir, `${backup.backupId}.manifest.json`);
      if (fs.existsSync(manifestPath)) {
        try {
          fs.unlinkSync(manifestPath);
        } catch {
          // ignore
        }
      }

      // Update registry status to 'pruned'
      const updateSql = isPg
        ? `UPDATE database_backups SET status = 'pruned', updated_at = CURRENT_TIMESTAMP WHERE id = $1`
        : `UPDATE database_backups SET status = 'pruned', updated_at = CURRENT_TIMESTAMP WHERE id = ?`;
      await client.run(updateSql, [backup.id]);
    }

    prunedList.push({
      backupId: backup.backupId,
      tier: backup.tier,
      expiresAt: backup.expiresAt,
      filePath: backup.filePath,
    });
  }

  return {
    prunedCount: prunedList.length,
    prunedBackups: prunedList,
    preservedCount: totalCompleted - prunedList.length,
    dryRun,
  };
}

/**
 * Lists backups from the database registry with optional filtering
 */
export async function listBackups({ client, tier = null, status = null }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const whereClauses = [];
  const params = [];

  if (tier) {
    params.push(tier);
    whereClauses.push(`tier = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (status) {
    params.push(status);
    whereClauses.push(`status = ${isPg ? `$${params.length}` : '?'}`);
  }

  let sql = 'SELECT * FROM database_backups';
  if (whereClauses.length > 0) {
    sql += ` WHERE ${whereClauses.join(' AND ')}`;
  }
  sql += ' ORDER BY id DESC';

  const rows = await client.all(sql, params);
  return (rows || []).map(normalizeBackupRow);
}

/**
 * Gets details for a specific backup
 */
export async function getBackupDetails({ client, backupId }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!backupId) throw new Error('[CRITICAL] backupId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? 'SELECT * FROM database_backups WHERE backup_id = $1'
    : 'SELECT * FROM database_backups WHERE backup_id = ?';

  const row = await client.get(sql, [backupId]);
  return normalizeBackupRow(row);
}
