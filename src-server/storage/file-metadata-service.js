import crypto from 'node:crypto';
import { DIALECTS } from '../db/dialect.js';

/**
 * Computes SHA-256 checksum of a buffer
 */
export function computeBufferSha256(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Sanitizes a file name for safe storage and presentation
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
 * Generates an isolated, structured storage key for an object
 */
export function generateStorageKey(clinicId, sha256, fileName = '') {
  const ext = fileName.includes('.') ? `.${fileName.split('.').pop().toLowerCase()}` : '';
  const prefix = sha256.slice(0, 2);
  const uniqueToken = crypto.randomBytes(4).toString('hex');
  return `tenant_${clinicId}/${prefix}/${sha256}-${uniqueToken}${ext}`;
}

/**
 * Initializes the unified file_metadata schema
 * @param {import('../db/database-client.js').DatabaseClient} client
 */
export async function initializeFileMetadataSchema(client) {
  const isPg = client.dialect === DIALECTS.POSTGRES;

  const idType = isPg
    ? 'BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY'
    : 'INTEGER PRIMARY KEY AUTOINCREMENT';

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
      created_by_account_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      deleted_at DATETIME
    );

    CREATE INDEX IF NOT EXISTS idx_file_metadata_clinic ON file_metadata(clinic_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_file_metadata_entity ON file_metadata(clinic_id, linked_entity_type, linked_entity_id);
    CREATE INDEX IF NOT EXISTS idx_file_metadata_sha256 ON file_metadata(sha256);
  `);
}

/**
 * Registers and stores a file with strict separation:
 * Binary payload -> StorageDriver
 * Metadata -> file_metadata table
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
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!driver) throw new Error('[CRITICAL] Storage driver is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for tenant isolation');
  if (!fileBuffer) throw new Error('[CRITICAL] fileBuffer is required');

  const buf = Buffer.isBuffer(fileBuffer) ? fileBuffer : Buffer.from(fileBuffer);
  const sizeBytes = buf.length;
  const sha256 = computeBufferSha256(buf);
  const cleanName = sanitizeFileName(fileName);
  const storageKey = generateStorageKey(clinicId, sha256, cleanName);

  // 1. Write binary payload to Object Storage Driver
  await driver.putObject(storageKey, buf, {
    fileName: cleanName,
    mimeType,
    clinicId,
    sha256,
  });

  // 2. Insert metadata record into relational DB (0 bytes of BLOB in database!)
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const insertSql = isPg
    ? `INSERT INTO file_metadata (clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, linked_entity_type, linked_entity_id, created_by_account_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`
    : `INSERT INTO file_metadata (clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, linked_entity_type, linked_entity_id, created_by_account_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

  const params = [
    clinicId,
    storageKey,
    cleanName,
    mimeType,
    sizeBytes,
    sha256,
    driver.driverName || 'local',
    'clean',
    linkedEntityType,
    String(linkedEntityId),
    createdByAccountId,
  ];

  const res = await client.run(insertSql, params);
  const fileId = res.id;

  return {
    id: fileId,
    clinicId,
    storageKey,
    fileName: cleanName,
    mimeType,
    sizeBytes,
    sha256,
    storageDriver: driver.driverName || 'local',
    scanStatus: 'clean',
    linkedEntityType,
    linkedEntityId: String(linkedEntityId),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Retrieves file metadata with tenant isolation
 */
export async function getFileMetadata({ client, clinicId, fileId }) {
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, quarantine_reason, linked_entity_type, linked_entity_id, created_by_account_id, created_at, deleted_at
       FROM file_metadata WHERE clinic_id = $1 AND id = $2 AND deleted_at IS NULL`
    : `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, quarantine_reason, linked_entity_type, linked_entity_id, created_by_account_id, created_at, deleted_at
       FROM file_metadata WHERE clinic_id = ? AND id = ? AND deleted_at IS NULL`;

  const row = await client.get(sql, [clinicId, fileId]);
  return row ?? null;
}

/**
 * Retrieves binary payload from storage driver after verifying tenant access
 */
export async function getFileBinary({ client, clinicId, fileId, driver }) {
  const metadata = await getFileMetadata({ client, clinicId, fileId });
  if (!metadata) {
    throw new Error(`[CRITICAL] File metadata not found or access denied for clinic ${clinicId}, fileId ${fileId}`);
  }

  if (metadata.scan_status === 'quarantined' || metadata.scan_status === 'infected') {
    throw new Error(`[CRITICAL] File ${fileId} is in quarantine (${metadata.quarantine_reason || metadata.scan_status})`);
  }

  const buffer = await driver.getObject(metadata.storage_key);

  // Verify binary integrity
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
 * Lists all file metadata attached to a given entity
 */
export async function listEntityFiles({ client, clinicId, linkedEntityType, linkedEntityId }) {
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, linked_entity_type, linked_entity_id, created_at
       FROM file_metadata WHERE clinic_id = $1 AND linked_entity_type = $2 AND linked_entity_id = $3 AND deleted_at IS NULL
       ORDER BY id DESC`
    : `SELECT id, clinic_id, storage_key, file_name, mime_type, size_bytes, sha256, storage_driver, scan_status, linked_entity_type, linked_entity_id, created_at
       FROM file_metadata WHERE clinic_id = ? AND linked_entity_type = ? AND linked_entity_id = ? AND deleted_at IS NULL
       ORDER BY id DESC`;

  return client.all(sql, [clinicId, linkedEntityType, String(linkedEntityId)]);
}

/**
 * Deletes file (soft delete or physical purge)
 */
export async function deleteFile({ client, clinicId, fileId, driver, purge = false }) {
  const metadata = await getFileMetadata({ client, clinicId, fileId });
  if (!metadata) return false;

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
