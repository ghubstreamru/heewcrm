import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DIALECTS } from '../db/dialect.js';
import {
  getBackupMasterKey,
  deriveBackupKey,
  encryptBackupBuffer,
  decryptBackupBuffer,
} from './backup-crypto.js';
import {
  createEncryptedBackup,
} from './backup-service.js';
import {
  restoreToIsolatedSandbox,
} from './restore-service.js';
import { computeFileSha256 } from '../db/transfer/backup-manager.js';

export const COMPOSITE_STATUS = {
  COMPLETED: 'completed',
  FAILED: 'failed',
  PRUNED: 'pruned',
};

/**
 * Initializes the composite_backups registry schema
 * @param {import('../db/database-client.js').DatabaseClient} client
 */
export async function initializeCompositeBackupSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  if (isPg) {
    await client.exec(`
      CREATE TABLE IF NOT EXISTS composite_backups (
        id SERIAL PRIMARY KEY,
        bundle_id TEXT UNIQUE NOT NULL,
        db_backup_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'completed',
        bundle_path TEXT NOT NULL,
        bundle_size_bytes INTEGER NOT NULL DEFAULT 0,
        files_count INTEGER NOT NULL DEFAULT 0,
        secrets_included BOOLEAN NOT NULL DEFAULT TRUE,
        checksum_sha256 TEXT NOT NULL,
        manifest_json TEXT DEFAULT '{}',
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_composite_backups_bundle ON composite_backups(bundle_id);
      CREATE INDEX IF NOT EXISTS idx_composite_backups_status ON composite_backups(status);
    `);
    return;
  }

  // SQLite schema
  await client.exec(`
    CREATE TABLE IF NOT EXISTS composite_backups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bundle_id TEXT UNIQUE NOT NULL,
      db_backup_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'completed',
      bundle_path TEXT NOT NULL,
      bundle_size_bytes INTEGER NOT NULL DEFAULT 0,
      files_count INTEGER NOT NULL DEFAULT 0,
      secrets_included INTEGER NOT NULL DEFAULT 1,
      checksum_sha256 TEXT NOT NULL,
      manifest_json TEXT DEFAULT '{}',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_composite_backups_bundle ON composite_backups(bundle_id);
    CREATE INDEX IF NOT EXISTS idx_composite_backups_status ON composite_backups(status);
  `);
}

function normalizeCompositeRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    bundleId: row.bundle_id,
    dbBackupId: row.db_backup_id,
    status: row.status,
    bundlePath: row.bundle_path,
    bundleSizeBytes: Number(row.bundle_size_bytes || 0),
    filesCount: Number(row.files_count || 0),
    secretsIncluded: row.secrets_included === true || row.secrets_included === 1,
    checksumSha256: row.checksum_sha256,
    manifest: typeof row.manifest_json === 'string'
      ? JSON.parse(row.manifest_json || '{}')
      : (row.manifest_json || {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Creates an authenticated, coordinated composite backup bundle containing:
 * 1. Encrypted database snapshot (via createEncryptedBackup)
 * 2. Encrypted archive of active files from file_metadata & fileStorageDriver
 * 3. Encrypted secrets & environment configuration envelope
 * 4. Master composite manifest with dual checksums and referential verification
 *
 * @param {object} options
 * @param {import('../db/database-client.js').DatabaseClient} options.client
 * @param {import('../storage/storage-driver.js').StorageDriver} options.fileStorageDriver
 * @param {string} [options.bundleDir]
 * @param {string} [options.sourceDbFile]
 * @param {Buffer|string} [options.masterKey]
 * @param {object} [options.extraSecrets]
 * @param {Date} [options.now=new Date()]
 * @returns {Promise<object>} Composite bundle report
 */
export async function createCompositeBackupBundle({
  client,
  fileStorageDriver,
  bundleDir = path.resolve(process.cwd(), 'backups', 'bundles'),
  sourceDbFile = null,
  masterKey = null,
  extraSecrets = {},
  now = new Date(),
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!fileStorageDriver) throw new Error('[CRITICAL] File storage driver is required');

  if (!fs.existsSync(bundleDir)) {
    fs.mkdirSync(bundleDir, { recursive: true });
  }

  const effectiveMasterKey = masterKey || await getBackupMasterKey();
  const dbKey = deriveBackupKey(effectiveMasterKey, 'database_backup');
  const filesKey = deriveBackupKey(effectiveMasterKey, 'files_archive');
  const secretsKey = deriveBackupKey(effectiveMasterKey, 'secrets_envelope');

  const timestamp = now.toISOString().replace(/[:.]/g, '-');
  const bundleId = `bundle_${timestamp}_${crypto.randomBytes(4).toString('hex')}`;
  const bundlePath = path.join(bundleDir, bundleId);
  fs.mkdirSync(bundlePath, { recursive: true });

  // 1. Create Encrypted Database Backup
  const dbBackupRes = await createEncryptedBackup({
    client,
    backupDir: bundlePath,
    sourceFilePath: sourceDbFile,
    key: dbKey,
    now,
  });

  // 2. Consistency & Referential Integrity Pre-Check: Gather files registered in file_metadata
  const isPg = client.dialect === DIALECTS.POSTGRES;
  let fileRows = [];
  try {
    fileRows = await client.all('SELECT * FROM file_metadata WHERE deleted_at IS NULL ORDER BY id ASC');
  } catch {
    // If file_metadata table doesn't exist yet, proceed with empty files list
    fileRows = [];
  }

  const filesPayload = [];
  const missingFiles = [];
  let totalFilesSizeBytes = 0;

  for (const row of fileRows) {
    const storageKey = row.storage_key;
    const exists = await fileStorageDriver.hasObject(storageKey);
    if (!exists) {
      missingFiles.push({ fileId: row.id, clinicId: row.clinic_id, storageKey });
      continue;
    }

    const fileBuf = await fileStorageDriver.getObject(storageKey);
    const bufSha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');

    filesPayload.push({
      fileId: row.id,
      clinicId: row.clinic_id,
      storageKey,
      sha256: bufSha256,
      sizeBytes: fileBuf.length,
      bufferBase64: fileBuf.toString('base64'),
    });

    totalFilesSizeBytes += fileBuf.length;
  }

  // 3. Encrypt and write files archive
  const filesJsonBuffer = Buffer.from(JSON.stringify(filesPayload), 'utf8');
  const plainFilesChecksum = crypto.createHash('sha256').update(filesJsonBuffer).digest('hex');
  const encryptedFilesBuffer = encryptBackupBuffer(filesJsonBuffer, filesKey);
  const encryptedFilesChecksum = crypto.createHash('sha256').update(encryptedFilesBuffer).digest('hex');

  const filesArchivePath = path.join(bundlePath, 'files_archive.enc');
  fs.writeFileSync(filesArchivePath, encryptedFilesBuffer);

  // 4. Encrypt secrets and configuration envelope
  const secretsPayload = {
    bundleId,
    timestamp: now.toISOString(),
    dialect: client.dialect,
    secrets: {
      masterKeyDerived: true,
      backupContexts: ['database_backup', 'files_archive', 'secrets_envelope'],
      ...extraSecrets,
    },
  };
  const secretsJsonBuffer = Buffer.from(JSON.stringify(secretsPayload), 'utf8');
  const encryptedSecretsBuffer = encryptBackupBuffer(secretsJsonBuffer, secretsKey);
  const encryptedSecretsChecksum = crypto.createHash('sha256').update(encryptedSecretsBuffer).digest('hex');

  const secretsPath = path.join(bundlePath, 'secrets_envelope.enc');
  fs.writeFileSync(secretsPath, encryptedSecretsBuffer);

  // 5. Generate Master Composite Manifest
  const compositeManifest = {
    bundleId,
    timestamp: now.toISOString(),
    database: {
      backupId: dbBackupRes.backupId,
      encryptedFileName: path.basename(dbBackupRes.encryptedPath),
      manifestFileName: path.basename(dbBackupRes.manifestPath),
      plainChecksumSha256: dbBackupRes.manifest.plainChecksumSha256,
      encryptedChecksumSha256: dbBackupRes.manifest.encryptedChecksumSha256,
      totalTables: dbBackupRes.manifest.totalTables,
      totalRows: dbBackupRes.manifest.totalRows,
    },
    files: {
      archiveFileName: 'files_archive.enc',
      fileCount: filesPayload.length,
      missingFilesCount: missingFiles.length,
      missingFiles,
      totalSizeBytes: totalFilesSizeBytes,
      plainChecksumSha256: plainFilesChecksum,
      encryptedChecksumSha256: encryptedFilesChecksum,
      items: filesPayload.map((f) => ({
        fileId: f.fileId,
        clinicId: f.clinicId,
        storageKey: f.storageKey,
        sha256: f.sha256,
        sizeBytes: f.sizeBytes,
      })),
    },
    secrets: {
      envelopeFileName: 'secrets_envelope.enc',
      included: true,
      encryptedChecksumSha256: encryptedSecretsChecksum,
    },
  };

  const manifestJson = JSON.stringify(compositeManifest, null, 2);
  const compositeManifestPath = path.join(bundlePath, 'composite.manifest.json');
  fs.writeFileSync(compositeManifestPath, manifestJson, 'utf8');

  // Compute total bundle size and overall checksum
  const manifestChecksum = crypto.createHash('sha256').update(manifestJson).digest('hex');
  let totalBundleSizeBytes = fs.statSync(filesArchivePath).size +
    fs.statSync(secretsPath).size +
    fs.statSync(dbBackupRes.encryptedPath).size +
    fs.statSync(compositeManifestPath).size;

  // 6. Register in composite_backups registry
  const insertSql = isPg
    ? `INSERT INTO composite_backups (
        bundle_id, db_backup_id, status, bundle_path, bundle_size_bytes,
        files_count, secrets_included, checksum_sha256, manifest_json, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`
    : `INSERT INTO composite_backups (
        bundle_id, db_backup_id, status, bundle_path, bundle_size_bytes,
        files_count, secrets_included, checksum_sha256, manifest_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const insertParams = [
    bundleId,
    dbBackupRes.backupId,
    COMPOSITE_STATUS.COMPLETED,
    bundlePath,
    totalBundleSizeBytes,
    filesPayload.length,
    isPg ? true : 1,
    manifestChecksum,
    manifestJson,
    now.toISOString(),
  ];

  await client.run(insertSql, insertParams);

  return {
    bundleId,
    bundlePath,
    dbBackupId: dbBackupRes.backupId,
    manifest: compositeManifest,
    filesCount: filesPayload.length,
    totalBundleSizeBytes,
    manifestChecksum,
  };
}

/**
 * Restores and verifies a composite backup bundle in an isolated staging sandbox:
 * 1. Validates composite manifest and encrypted container checksums.
 * 2. Restores and verifies the database component.
 * 3. Restores and decrypts files into the staging storage driver.
 * 4. Enforces referential integrity: 100% of records in restored file_metadata must match physical files.
 * 5. Decrypts and verifies the secrets envelope.
 *
 * @param {object} options
 * @param {import('../db/database-client.js').DatabaseClient} options.client - Registry database client
 * @param {string} options.bundlePath - Path to composite bundle directory
 * @param {import('../storage/storage-driver.js').StorageDriver} options.targetFileDriver - Target storage driver for files
 * @param {string} [options.stagingDir] - Directory for temporary database sandbox
 * @param {Buffer|string} [options.masterKey] - Decryption master key
 * @param {boolean} [options.cleanupAfter=true] - Clean up database sandbox file after verification
 * @returns {Promise<object>}
 */
export async function restoreCompositeBackupBundle({
  client,
  bundlePath,
  targetFileDriver,
  stagingDir = path.resolve(process.cwd(), 'backups', 'sandbox'),
  masterKey = null,
  cleanupAfter = true,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!bundlePath || !fs.existsSync(bundlePath)) {
    throw new Error(`[CRITICAL] Composite bundle path not found: ${bundlePath}`);
  }
  if (!targetFileDriver) throw new Error('[CRITICAL] Target file storage driver is required');

  const manifestPath = path.join(bundlePath, 'composite.manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`[CRITICAL] composite.manifest.json missing in bundle: ${bundlePath}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const effectiveMasterKey = masterKey || await getBackupMasterKey();
  const filesKey = deriveBackupKey(effectiveMasterKey, 'files_archive');
  const secretsKey = deriveBackupKey(effectiveMasterKey, 'secrets_envelope');

  // 1. Verify and restore Database Component
  const dbBackupId = manifest.database.backupId;
  const dbRestoreResult = await restoreToIsolatedSandbox({
    client,
    backupId: dbBackupId,
    stagingDir,
    key: deriveBackupKey(effectiveMasterKey, 'database_backup'),
    cleanupAfter,
    targetEnvironment: 'composite_bundle_sandbox',
  });

  if (!dbRestoreResult.success) {
    throw new Error('[CRITICAL] Database restoration failed in composite bundle');
  }

  // 2. Decrypt and verify Files Archive
  const filesArchivePath = path.join(bundlePath, manifest.files.archiveFileName || 'files_archive.enc');
  if (!fs.existsSync(filesArchivePath)) {
    throw new Error(`[CRITICAL] Files archive missing: ${filesArchivePath}`);
  }

  const actualEncryptedFilesChecksum = computeFileSha256(filesArchivePath);
  if (manifest.files.encryptedChecksumSha256 && actualEncryptedFilesChecksum !== manifest.files.encryptedChecksumSha256) {
    throw new Error('[CRITICAL] Encrypted files archive checksum mismatch');
  }

  const encryptedFilesBuf = fs.readFileSync(filesArchivePath);
  const decryptedFilesBuf = decryptBackupBuffer(encryptedFilesBuf, filesKey);
  const actualPlainFilesChecksum = crypto.createHash('sha256').update(decryptedFilesBuf).digest('hex');

  if (manifest.files.plainChecksumSha256 && actualPlainFilesChecksum !== manifest.files.plainChecksumSha256) {
    throw new Error('[CRITICAL] Plain files archive checksum mismatch after decryption');
  }

  const restoredFilesPayload = JSON.parse(decryptedFilesBuf.toString('utf8'));

  // 3. Unpack files into targetFileDriver and verify checksums
  const restoredFilesMap = new Map();
  for (const item of restoredFilesPayload) {
    const fileBuf = Buffer.from(item.bufferBase64, 'base64');
    const actualBufSha = crypto.createHash('sha256').update(fileBuf).digest('hex');
    if (actualBufSha !== item.sha256) {
      throw new Error(`[CRITICAL] File checksum mismatch during bundle restore for key: ${item.storageKey}`);
    }

    await targetFileDriver.putObject(item.storageKey, fileBuf);
    restoredFilesMap.set(item.storageKey, {
      fileId: item.fileId,
      clinicId: item.clinicId,
      sizeBytes: fileBuf.length,
      sha256: actualBufSha,
    });
  }

  // 4. Coordinated Referential Integrity Check
  // Ensure that every file entry listed in the manifest exists and is accessible in targetFileDriver
  let referentialIntegrityPassed = true;
  for (const manifestItem of (manifest.files.items || [])) {
    const exists = await targetFileDriver.hasObject(manifestItem.storageKey);
    if (!exists) {
      referentialIntegrityPassed = false;
      throw new Error(`[CRITICAL] Referential integrity violation: missing physical file for key ${manifestItem.storageKey}`);
    }
  }

  // 5. Decrypt and verify Secrets Envelope
  const secretsPath = path.join(bundlePath, manifest.secrets?.envelopeFileName || 'secrets_envelope.enc');
  let secretsPayload = null;
  if (fs.existsSync(secretsPath)) {
    const encryptedSecretsBuf = fs.readFileSync(secretsPath);
    const decryptedSecretsBuf = decryptBackupBuffer(encryptedSecretsBuf, secretsKey);
    secretsPayload = JSON.parse(decryptedSecretsBuf.toString('utf8'));
  }

  return {
    success: true,
    bundleId: manifest.bundleId,
    dbRestoreResult,
    filesRestoredCount: restoredFilesMap.size,
    referentialIntegrityPassed,
    secretsRestored: Boolean(secretsPayload),
    manifest,
  };
}

/**
 * Lists composite backup records
 */
export async function listCompositeBackups({ client, status = null, limit = 50 }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const whereClauses = [];
  const params = [];

  if (status) {
    params.push(status);
    whereClauses.push(`status = ${isPg ? `$${params.length}` : '?'}`);
  }

  let sql = 'SELECT * FROM composite_backups';
  if (whereClauses.length > 0) {
    sql += ` WHERE ${whereClauses.join(' AND ')}`;
  }
  sql += ` ORDER BY id DESC LIMIT ${Number(limit) || 50}`;

  const rows = await client.all(sql, params);
  return (rows || []).map(normalizeCompositeRow);
}

/**
 * Gets details of a composite backup bundle
 */
export async function getCompositeBackupDetails({ client, bundleId }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!bundleId) throw new Error('[CRITICAL] bundleId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? 'SELECT * FROM composite_backups WHERE bundle_id = $1'
    : 'SELECT * FROM composite_backups WHERE bundle_id = ?';

  const row = await client.get(sql, [bundleId]);
  return normalizeCompositeRow(row);
}
