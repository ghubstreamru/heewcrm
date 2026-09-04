import { DIALECTS } from '../db/dialect.js';
import { deleteFile, getFileMetadata } from './file-metadata-service.js';

/**
 * Service for storage retention policies, legal hold enforcement, and orphan cleanup
 */

/**
 * Purges expired ephemeral files whose retention period has passed.
 * Respects Legal Hold: any file under legal hold is strictly preserved.
 * @param {object} params
 * @param {import('../db/database-client.js').DatabaseClient} params.client
 * @param {number|string} params.clinicId
 * @param {import('./storage-driver.js').StorageDriver} params.driver
 * @param {boolean} [params.dryRun=false]
 * @returns {Promise<object>} Impact report
 */
export async function purgeExpiredEphemeralFiles({
  client,
  clinicId,
  driver,
  dryRun = false,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `SELECT id, storage_key, file_name, size_bytes, retention_class, retention_until, is_legal_hold, legal_hold_reason
       FROM file_metadata
       WHERE clinic_id = $1
         AND retention_class = 'ephemeral'
         AND retention_until IS NOT NULL
         AND retention_until <= CURRENT_TIMESTAMP
         AND deleted_at IS NULL`
    : `SELECT id, storage_key, file_name, size_bytes, retention_class, retention_until, is_legal_hold, legal_hold_reason
       FROM file_metadata
       WHERE clinic_id = ?
         AND retention_class = 'ephemeral'
         AND retention_until IS NOT NULL
         AND retention_until <= CURRENT_TIMESTAMP
         AND deleted_at IS NULL`;

  const candidates = await client.all(sql, [clinicId]);

  let purgedCount = 0;
  let totalBytesFreed = 0;
  let skippedLegalHoldCount = 0;
  const purgedFileIds = [];
  const skippedFileIds = [];

  for (const candidate of candidates) {
    if (candidate.is_legal_hold) {
      skippedLegalHoldCount++;
      skippedFileIds.push(candidate.id);
      continue;
    }

    if (!dryRun) {
      await deleteFile({ client, clinicId, fileId: candidate.id, driver, purge: true });
    }

    purgedCount++;
    totalBytesFreed += Number(candidate.size_bytes || 0);
    purgedFileIds.push(candidate.id);
  }

  return {
    dryRun,
    clinicId: Number(clinicId),
    candidatesEvaluated: candidates.length,
    purgedCount,
    totalBytesFreed,
    skippedLegalHoldCount,
    purgedFileIds,
    skippedFileIds,
  };
}

/**
 * Scans for dangling storage objects that exist physically in storage driver
 * but have no corresponding record in file_metadata table.
 * @param {object} params
 * @param {import('../db/database-client.js').DatabaseClient} params.client
 * @param {number|string} params.clinicId
 * @param {import('./storage-driver.js').StorageDriver} params.driver
 * @param {number} [params.gracePeriodMs=0]
 * @param {boolean} [params.dryRun=false]
 * @returns {Promise<object>} Impact report
 */
export async function cleanupDanglingStorageObjects({
  client,
  clinicId,
  driver,
  gracePeriodMs = 0,
  dryRun = false,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!driver) throw new Error('[CRITICAL] Storage driver is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');

  const tenantPrefix = `tenant_${clinicId}/`;
  const physicalObjects = await driver.listObjects(tenantPrefix);

  // Retrieve all registered storage keys for this clinic from DB
  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? `SELECT storage_key FROM file_metadata WHERE clinic_id = $1`
    : `SELECT storage_key FROM file_metadata WHERE clinic_id = ?`;

  const dbRows = await client.all(sql, [clinicId]);
  const registeredKeys = new Set(dbRows.map((r) => r.storage_key));

  const now = Date.now();
  let danglingCount = 0;
  let totalBytesFreed = 0;
  const danglingKeys = [];

  for (const obj of physicalObjects) {
    if (!registeredKeys.has(obj.storageKey)) {
      // Check grace period to prevent race condition with uploads in progress
      if (gracePeriodMs > 0 && obj.createdAt) {
        const fileAgeMs = now - new Date(obj.createdAt).getTime();
        if (fileAgeMs < gracePeriodMs) {
          continue;
        }
      }

      danglingCount++;
      totalBytesFreed += Number(obj.size || 0);
      danglingKeys.push(obj.storageKey);

      if (!dryRun) {
        await driver.deleteObject(obj.storageKey);
      }
    }
  }

  return {
    dryRun,
    clinicId: Number(clinicId),
    scannedPhysicalObjects: physicalObjects.length,
    danglingCount,
    totalBytesFreed,
    danglingKeys,
  };
}

/**
 * Validates whether a file can be safely deleted or is protected by legal hold
 * @param {object} params
 * @param {import('../db/database-client.js').DatabaseClient} params.client
 * @param {number|string} params.clinicId
 * @param {number|string} params.fileId
 * @returns {Promise<{ canDelete: boolean, reason?: string }>}
 */
export async function canDeleteFile({ client, clinicId, fileId }) {
  const meta = await getFileMetadata({ client, clinicId, fileId });
  if (!meta) return { canDelete: false, reason: 'not_found' };

  if (meta.is_legal_hold) {
    return {
      canDelete: false,
      reason: `legal_hold: ${meta.legal_hold_reason || 'Active legal hold'}`,
    };
  }

  return { canDelete: true };
}
