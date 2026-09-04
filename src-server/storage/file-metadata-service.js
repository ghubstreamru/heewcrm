import crypto from 'node:crypto';
import { DIALECTS } from '../db/dialect.js';
import {
  getStorageMasterKey,
  deriveTenantKey,
  encryptBuffer,
  decryptBuffer,
  isEncryptedBuffer,
  generateSignedUrl,
  verifySignedUrl,
} from './storage-crypto.js';
import {
  validateFileContent,
  checkTenantQuota,
} from './file-validator.js';
import {
  defaultAntivirusScanner,
} from './antivirus-scanner.js';

/**
 * Computes SHA-256 checksum of a buffer
 * @param {Buffer|Uint8Array} buffer
 * @returns {string} hex digest
 */
export function computeBufferSha256(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Sanitizes a file name for safe storage and presentation
 * @param {string} name
 * @returns {string} sanitized file name
 */
export function sanitizeFileName(name) {
  if (!name || typeof name !== 'string') return 'unnamed_file';
  let clean = '';
  for (let i = 0; i < name.length; i++) {
    const code = name.charCodeAt(i);
    const char = name[i];
    if (code < 32 || '<>:"/\\|?*'.includes(char)) {
      clean += '_';
    } else {
      clean += char;
    }
  }
  return clean.trim() || 'unnamed_file';
}

/**
 * Validates that a storage key belongs strictly to the given tenant
 * Rejects directory traversal, backslashes, and cross-tenant paths
 * @param {string} storageKey
 * @param {number|string} clinicId
 * @returns {boolean}
 */
export function validateTenantStorageKey(storageKey, clinicId) {
  if (!storageKey || typeof storageKey !== 'string') {
    throw new Error('[CRITICAL] Invalid or empty storage key provided');
  }
  if (!clinicId) {
    throw new Error('[CRITICAL] clinicId is required for storage key tenant validation');
  }

  // Traversal & backslash defense
  if (storageKey.includes('..') || storageKey.includes('\\')) {
    throw new Error(`[CRITICAL] Directory traversal attempt detected in storage key: ${storageKey}`);
  }

  const normalized = storageKey.replace(/^\/+/, '');
  const validPrefixes = [`tenant_${clinicId}/`, `tenants/${clinicId}/`];
  const matchesPrefix = validPrefixes.some((p) => normalized.startsWith(p));

  if (!matchesPrefix) {
    throw new Error(
      `[CRITICAL] Tenant path isolation violation: storage key "${storageKey}" does not belong to clinic ${clinicId}`
    );
  }

  return true;
}

/**
 * Generates an isolated, structured storage key for an object partitioned by tenant and date
 * @param {number|string} clinicId
 * @param {string} sha256
 * @param {string} [fileName='']
 * @param {Date} [date=new Date()]
 * @returns {string} tenant-scoped storage key
 */
export function generateTenantStoragePath({ clinicId, sha256, fileName = '', date = new Date() }) {
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required to generate tenant storage path');
  const ext = fileName.includes('.') ? `.${fileName.split('.').pop().toLowerCase()}` : '';
  const prefix = sha256.slice(0, 2);
  const uniqueToken = crypto.randomBytes(4).toString('hex');
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');

  return `tenant_${clinicId}/${year}/${month}/${prefix}/${sha256}-${uniqueToken}${ext}`;
}

/**
 * Backwards-compatible alias for generating tenant storage keys
 */
export function generateStorageKey(clinicId, sha256, fileName = '') {
  return generateTenantStoragePath({ clinicId, sha256, fileName });
}

/**
 * Initializes the unified file_metadata schema with support for encryption, retention and legal hold
 * @param {import('../db/database-client.js').DatabaseClient} client
 */
export async function initializeFileMetadataSchema(client) {
  const isPg = client.dialect === DIALECTS.POSTGRES;

  const idType = isPg
    ? 'BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY'
    : 'INTEGER PRIMARY KEY AUTOINCREMENT';

  const boolType = isPg ? 'BOOLEAN DEFAULT false' : 'BOOLEAN DEFAULT 0';

  await client.exec(`
    CREATE TABLE IF NOT EXISTS file_metadata (
      id ${idType},
      clinic_id INTEGER NOT NULL,
      storage_key TEXT NOT NULL UNIQUE,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes BIGINT NOT NULL,
      sha256 TEXT NOT NULL,
      storage_driver TEXT NOT NULL DEFAULT 'local',
      scan_status TEXT DEFAULT 'clean' CHECK(scan_status IN ('clean', 'pending', 'infected', 'quarantined')),
      quarantine_reason TEXT DEFAULT '',
      linked_entity_type TEXT NOT NULL,
      linked_entity_id TEXT NOT NULL,
      is_encrypted ${boolType},
      encryption_algo TEXT,
      retention_class TEXT DEFAULT 'operational' CHECK(retention_class IN ('medical', 'financial', 'operational', 'ephemeral')),
      retention_until DATETIME,
      is_legal_hold ${boolType},
      legal_hold_reason TEXT DEFAULT '',
      legal_hold_by_account_id INTEGER,
      legal_hold_at DATETIME,
      created_by_account_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME
    );

    CREATE INDEX IF NOT EXISTS idx_file_metadata_clinic ON file_metadata(clinic_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_file_metadata_entity ON file_metadata(clinic_id, linked_entity_type, linked_entity_id);
    CREATE INDEX IF NOT EXISTS idx_file_metadata_sha256 ON file_metadata(sha256);
    CREATE INDEX IF NOT EXISTS idx_file_metadata_retention ON file_metadata(clinic_id, retention_class, retention_until);
    CREATE INDEX IF NOT EXISTS idx_file_metadata_legal_hold ON file_metadata(clinic_id, is_legal_hold);
  `);
}

/**
 * Registers and stores a file with strict separation:
 * Binary payload -> StorageDriver (optionally encrypted with AES-256-GCM)
 * Metadata -> file_metadata table
 * Includes Magic Bytes validation, size limit checks, tenant quota enforcement, and malware scanning
 */
export async function registerFile({
  client,
  clinicId,
  fileBuffer,
  fileName,
  mimeType = 'application/octet-stream',
  linkedEntityType,
  linkedEntityId,
  createdByAccountId = null,
  driver,
  encrypt = false,
  masterKey = null,
  maxSizeBytes = 50 * 1024 * 1024,
  maxQuotaBytes = 10 * 1024 * 1024 * 1024,
  scanner = defaultAntivirusScanner,
  skipValidation = false,
  skipQuotaCheck = false,
  retentionClass = 'operational',
  retentionUntil = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!driver) throw new Error('[CRITICAL] Storage driver is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for tenant isolation');
  if (!fileBuffer) throw new Error('[CRITICAL] fileBuffer is required');

  const validClasses = ['medical', 'financial', 'operational', 'ephemeral'];
  if (!validClasses.includes(retentionClass)) {
    throw new Error(`[CRITICAL] Invalid retentionClass: ${retentionClass}. Must be one of: ${validClasses.join(', ')}`);
  }

  const buf = Buffer.isBuffer(fileBuffer) ? fileBuffer : Buffer.from(fileBuffer);
  const sizeBytes = buf.length;
  const cleanName = sanitizeFileName(fileName);

  // 1. Validate file content (magic bytes, dangerous executables, size limit)
  let resolvedMime = mimeType;
  if (!skipValidation) {
    const validation = validateFileContent({
      buffer: buf,
      fileName: cleanName,
      declaredMime: mimeType,
      maxSizeBytes,
    });
    resolvedMime = validation.resolvedMime;
  }

  // 2. Check tenant storage quota
  if (!skipQuotaCheck) {
    await checkTenantQuota({
      client,
      clinicId,
      newSizeBytes: sizeBytes,
      maxQuotaBytes,
    });
  }

  // 3. Scan for malware / virus signatures
  let scanStatus = 'clean';
  let quarantineReason = '';
  if (scanner) {
    const scanResult = await scanner.scanBuffer({
      buffer: buf,
      _fileName: cleanName,
      mimeType: resolvedMime,
    });
    if (!scanResult.clean) {
      scanStatus = 'infected';
      quarantineReason = scanResult.threatName || 'Malware detected';
    }
  }

  const sha256 = computeBufferSha256(buf);
  const storageKey = generateTenantStoragePath({ clinicId, sha256, fileName: cleanName });

  // Validate tenant isolation on the generated key
  validateTenantStorageKey(storageKey, clinicId);

  let payloadToWrite = buf;
  let isEncrypted = false;
  let encryptionAlgo = null;

  if (encrypt) {
    const key = masterKey || (await getStorageMasterKey());
    const tenantKey = deriveTenantKey(clinicId, key);
    payloadToWrite = encryptBuffer(buf, tenantKey);
    isEncrypted = true;
    encryptionAlgo = 'aes-256-gcm';
  }

  // 4. Write binary payload to Object Storage Driver
  await driver.putObject(storageKey, payloadToWrite, {
    fileName: cleanName,
    mimeType: resolvedMime,
    clinicId,
    sha256,
    isEncrypted,
    encryptionAlgo,
    scanStatus,
    quarantineReason,
  });

  // 5. Insert metadata record into relational DB (0 bytes of BLOB in database!)
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const insertSql = isPg
    ? `INSERT INTO file_metadata (clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, quarantine_reason, linked_entity_type, linked_entity_id, is_encrypted, encryption_algo, retention_class, retention_until, is_legal_hold, legal_hold_reason, created_by_account_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING id`
    : `INSERT INTO file_metadata (clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, quarantine_reason, linked_entity_type, linked_entity_id, is_encrypted, encryption_algo, retention_class, retention_until, is_legal_hold, legal_hold_reason, created_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const params = [
    clinicId,
    storageKey,
    cleanName,
    resolvedMime,
    sizeBytes,
    sha256,
    driver.driverName || 'local',
    scanStatus,
    quarantineReason,
    linkedEntityType,
    String(linkedEntityId),
    isPg ? isEncrypted : isEncrypted ? 1 : 0,
    encryptionAlgo,
    retentionClass,
    retentionUntil,
    isPg ? false : 0,
    '',
    createdByAccountId,
  ];

  const res = await client.run(insertSql, params);
  const fileId = res.id;

  return {
    id: fileId,
    clinicId,
    storageKey,
    fileName: cleanName,
    mimeType: resolvedMime,
    sizeBytes,
    sha256,
    storageDriver: driver.driverName || 'local',
    scanStatus,
    quarantineReason,
    linkedEntityType,
    linkedEntityId: String(linkedEntityId),
    isEncrypted,
    encryptionAlgo,
    retentionClass,
    retentionUntil,
    isLegalHold: false,
    legalHoldReason: '',
    createdAt: new Date().toISOString(),
  };
}

/**
 * Retrieves file metadata with tenant isolation
 */
export async function getFileMetadata({ client, clinicId, fileId }) {
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, quarantine_reason, linked_entity_type, linked_entity_id, is_encrypted, encryption_algo, retention_class, retention_until, is_legal_hold, legal_hold_reason, legal_hold_by_account_id, legal_hold_at, created_by_account_id, created_at, deleted_at
       FROM file_metadata WHERE clinic_id = $1 AND id = $2 AND deleted_at IS NULL`
    : `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, quarantine_reason, linked_entity_type, linked_entity_id, is_encrypted, encryption_algo, retention_class, retention_until, is_legal_hold, legal_hold_reason, legal_hold_by_account_id, legal_hold_at, created_by_account_id, created_at, deleted_at
       FROM file_metadata WHERE clinic_id = ? AND id = ? AND deleted_at IS NULL`;

  const row = await client.get(sql, [clinicId, fileId]);
  return row ?? null;
}

/**
 * Retrieves binary payload from storage driver after verifying tenant access,
 * transparently decrypting AES-256-GCM ciphertext when encrypted.
 * Blocks quarantined or infected files immediately.
 */
export async function getFileBinary({ client, clinicId, fileId, driver, masterKey = null }) {
  const metadata = await getFileMetadata({ client, clinicId, fileId });
  if (!metadata) {
    throw new Error(`[CRITICAL] File metadata not found or access denied for clinic ${clinicId}, fileId ${fileId}`);
  }

  // Validate tenant key structure
  validateTenantStorageKey(metadata.storage_key, clinicId);

  // Quarantine & infection guard
  if (metadata.scan_status === 'quarantined' || metadata.scan_status === 'infected') {
    throw new Error(
      `[CRITICAL] File ${fileId} is in quarantine (${metadata.quarantine_reason || metadata.scan_status}). Access is strictly prohibited.`
    );
  }

  const rawBuffer = await driver.getObject(metadata.storage_key);

  let buffer = rawBuffer;
  const isEncrypted = Boolean(metadata.is_encrypted) || isEncryptedBuffer(rawBuffer);

  if (isEncrypted) {
    const key = masterKey || (await getStorageMasterKey());
    const tenantKey = deriveTenantKey(clinicId, key);
    buffer = decryptBuffer(rawBuffer, tenantKey);
  }

  // Verify plaintext binary integrity
  const actualSha256 = computeBufferSha256(buffer);
  if (actualSha256 !== metadata.sha256) {
    throw new Error(`[CRITICAL] Checksum mismatch for file ${fileId}! Expected: ${metadata.sha256}, actual: ${actualSha256}`);
  }

  return {
    metadata,
    buffer,
  };
}

/**
 * Updates scan status and quarantine reason for a file
 * Used by background scanner jobs and external antivirus engines
 */
export async function updateFileScanStatus({
  client,
  clinicId,
  fileId,
  scanStatus,
  quarantineReason = '',
}) {
  const allowedStatuses = ['clean', 'pending', 'infected', 'quarantined'];
  if (!allowedStatuses.includes(scanStatus)) {
    throw new Error(`[CRITICAL] Invalid scan status: ${scanStatus}. Must be one of: ${allowedStatuses.join(', ')}`);
  }

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `UPDATE file_metadata SET scan_status = $1, quarantine_reason = $2 WHERE clinic_id = $3 AND id = $4`
    : `UPDATE file_metadata SET scan_status = ?, quarantine_reason = ? WHERE clinic_id = ? AND id = ?`;

  await client.run(sql, [scanStatus, quarantineReason, clinicId, fileId]);
  return true;
}

/**
 * Applies a Legal Hold to a file, preventing any deletion or retention purge
 */
export async function applyLegalHold({ client, clinicId, fileId, reason, accountId = null }) {
  if (!reason || typeof reason !== 'string') {
    throw new Error('[CRITICAL] A valid reason is required to apply a legal hold');
  }

  const metadata = await getFileMetadata({ client, clinicId, fileId });
  if (!metadata) {
    throw new Error(`[CRITICAL] File metadata not found or access denied for clinic ${clinicId}, fileId ${fileId}`);
  }

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `UPDATE file_metadata
       SET is_legal_hold = true, legal_hold_reason = $1, legal_hold_by_account_id = $2, legal_hold_at = CURRENT_TIMESTAMP
       WHERE clinic_id = $3 AND id = $4`
    : `UPDATE file_metadata
       SET is_legal_hold = 1, legal_hold_reason = ?, legal_hold_by_account_id = ?, legal_hold_at = CURRENT_TIMESTAMP
       WHERE clinic_id = ? AND id = ?`;

  await client.run(sql, [reason, accountId, clinicId, fileId]);
  return true;
}

/**
 * Releases a Legal Hold from a file
 */
export async function releaseLegalHold({ client, clinicId, fileId, accountId = null }) {
  const metadata = await getFileMetadata({ client, clinicId, fileId });
  if (!metadata) {
    throw new Error(`[CRITICAL] File metadata not found or access denied for clinic ${clinicId}, fileId ${fileId}`);
  }

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `UPDATE file_metadata
       SET is_legal_hold = false, legal_hold_reason = '', legal_hold_by_account_id = $1, legal_hold_at = NULL
       WHERE clinic_id = $2 AND id = $3`
    : `UPDATE file_metadata
       SET is_legal_hold = 0, legal_hold_reason = '', legal_hold_by_account_id = ?, legal_hold_at = NULL
       WHERE clinic_id = ? AND id = ?`;

  await client.run(sql, [accountId, clinicId, fileId]);
  return true;
}

/**
 * Lists all file metadata attached to a given entity
 */
export async function listEntityFiles({ client, clinicId, linkedEntityType, linkedEntityId }) {
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, quarantine_reason, linked_entity_type, linked_entity_id, is_encrypted, encryption_algo, retention_class, retention_until, is_legal_hold, legal_hold_reason, created_at
       FROM file_metadata WHERE clinic_id = $1 AND linked_entity_type = $2 AND linked_entity_id = $3 AND deleted_at IS NULL
       ORDER BY id DESC`
    : `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, quarantine_reason, linked_entity_type, linked_entity_id, is_encrypted, encryption_algo, retention_class, retention_until, is_legal_hold, legal_hold_reason, created_at
       FROM file_metadata WHERE clinic_id = ? AND linked_entity_type = ? AND linked_entity_id = ? AND deleted_at IS NULL
       ORDER BY id DESC`;

  return client.all(sql, [clinicId, linkedEntityType, String(linkedEntityId)]);
}

/**
 * Deletes file (soft delete or physical purge).
 * Protected by Legal Hold: files under active legal hold cannot be deleted.
 */
export async function deleteFile({ client, clinicId, fileId, driver, purge = false, bypassLegalHold = false }) {
  const metadata = await getFileMetadata({ client, clinicId, fileId });
  if (!metadata) return false;

  // Strict Legal Hold guard
  if (Boolean(metadata.is_legal_hold) && !bypassLegalHold) {
    throw new Error(
      `[CRITICAL] File ${fileId} is under legal hold: deletion prohibited (${metadata.legal_hold_reason || 'Active legal hold'})`
    );
  }

  const isPg = client.dialect === DIALECTS.POSTGRES;

  if (purge) {
    // Delete from driver and delete row
    if (driver) {
      try {
        await driver.deleteObject(metadata.storage_key);
      } catch {
        // ignore if already gone
      }
    }
    const delSql = isPg
      ? 'DELETE FROM file_metadata WHERE clinic_id = $1 AND id = $2'
      : 'DELETE FROM file_metadata WHERE clinic_id = ? AND id = ?';
    await client.run(delSql, [clinicId, fileId]);
    return true;
  }

  // Soft delete
  const updateSql = isPg
    ? 'UPDATE file_metadata SET deleted_at = CURRENT_TIMESTAMP WHERE clinic_id = $1 AND id = $2'
    : 'UPDATE file_metadata SET deleted_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?';

  await client.run(updateSql, [clinicId, fileId]);
  return true;
}

/**
 * Generates an HMAC-SHA256 signed URL for authorized access to a file.
 * Rejects quarantined or infected files.
 */
export async function createFileSignedUrl({
  client,
  clinicId,
  fileId,
  action = 'download',
  expiresInSeconds = 900,
  masterKey = null,
}) {
  const metadata = await getFileMetadata({ client, clinicId, fileId });
  if (!metadata) {
    throw new Error(`[CRITICAL] File metadata not found or access denied for clinic ${clinicId}, fileId ${fileId}`);
  }

  if (metadata.scan_status === 'quarantined' || metadata.scan_status === 'infected') {
    throw new Error(
      `[CRITICAL] Cannot generate signed URL for quarantined file ${fileId} (${metadata.quarantine_reason || metadata.scan_status})`
    );
  }

  const key = masterKey || (await getStorageMasterKey());
  return generateSignedUrl({
    clinicId,
    fileId: metadata.id,
    storageKey: metadata.storage_key,
    action,
    expiresInSeconds,
    secretKey: key,
  });
}

/**
 * Validates a signed URL for file access
 */
export async function verifyFileSignedUrl({
  clinicId,
  fileId,
  storageKey,
  action,
  expires,
  signature,
  masterKey = null,
}) {
  const key = masterKey || (await getStorageMasterKey());
  return verifySignedUrl({
    clinicId,
    fileId,
    storageKey,
    action,
    expires,
    signature,
    secretKey: key,
  });
}
