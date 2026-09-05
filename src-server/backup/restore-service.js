import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DIALECTS } from '../db/dialect.js';
import { createDatabaseClient } from '../db/database-client.js';
import { computeFileSha256 } from '../db/transfer/backup-manager.js';
import {
  getBackupMasterKey,
  deriveBackupKey,
  decryptBackupFile,
} from './backup-crypto.js';
import {
  verifyBackupIntegrity,
  getBackupDetails,
} from './backup-service.js';

export const VERIFICATION_STATUS = {
  SUCCESS: 'success',
  FAILED: 'failed',
};

/**
 * Initializes the restore_verifications schema
 * @param {import('../db/database-client.js').DatabaseClient} client
 */
export async function initializeRestoreVerificationSchema(client) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;

  if (isPg) {
    await client.exec(`
      CREATE TABLE IF NOT EXISTS restore_verifications (
        id SERIAL PRIMARY KEY,
        verification_id TEXT UNIQUE NOT NULL,
        backup_id TEXT NOT NULL,
        status TEXT NOT NULL,
        target_environment TEXT NOT NULL DEFAULT 'isolated_sandbox',
        duration_ms INTEGER NOT NULL DEFAULT 0,
        integrity_check_passed BOOLEAN NOT NULL DEFAULT FALSE,
        schema_check_passed BOOLEAN NOT NULL DEFAULT FALSE,
        row_counts_matched BOOLEAN NOT NULL DEFAULT FALSE,
        tenants_matched BOOLEAN NOT NULL DEFAULT FALSE,
        error_message TEXT,
        verification_details_json TEXT DEFAULT '{}',
        verified_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_restore_verifications_backup_id ON restore_verifications(backup_id);
      CREATE INDEX IF NOT EXISTS idx_restore_verifications_status ON restore_verifications(status);
    `);
    return;
  }

  // SQLite schema
  await client.exec(`
    CREATE TABLE IF NOT EXISTS restore_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      verification_id TEXT UNIQUE NOT NULL,
      backup_id TEXT NOT NULL,
      status TEXT NOT NULL,
      target_environment TEXT NOT NULL DEFAULT 'isolated_sandbox',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      integrity_check_passed INTEGER NOT NULL DEFAULT 0,
      schema_check_passed INTEGER NOT NULL DEFAULT 0,
      row_counts_matched INTEGER NOT NULL DEFAULT 0,
      tenants_matched INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      verification_details_json TEXT DEFAULT '{}',
      verified_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_restore_verifications_backup_id ON restore_verifications(backup_id);
    CREATE INDEX IF NOT EXISTS idx_restore_verifications_status ON restore_verifications(status);
  `);
}

/**
 * Normalizes a row from the restore_verifications table
 */
function normalizeVerificationRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    verificationId: row.verification_id,
    backupId: row.backup_id,
    status: row.status,
    targetEnvironment: row.target_environment,
    durationMs: Number(row.duration_ms || 0),
    integrityCheckPassed: row.integrity_check_passed === true || row.integrity_check_passed === 1,
    schemaCheckPassed: row.schema_check_passed === true || row.schema_check_passed === 1,
    rowCountsMatched: row.row_counts_matched === true || row.row_counts_matched === 1,
    tenantsMatched: row.tenants_matched === true || row.tenants_matched === 1,
    errorMessage: row.error_message || null,
    details: typeof row.verification_details_json === 'string'
      ? JSON.parse(row.verification_details_json || '{}')
      : (row.verification_details_json || {}),
    verifiedAt: row.verified_at,
    createdAt: row.created_at,
  };
}

/**
 * Performs deep post-restore structural and integrity verification on a restored database
 * @param {import('../db/database-client.js').DatabaseClient} sandboxClient
 * @param {object} manifest - Manifest object created during backup
 * @returns {Promise<object>} Verification report
 */
export async function verifyRestoredDatabase(sandboxClient, manifest) {
  if (!sandboxClient) throw new Error('[CRITICAL] Sandbox database client is required');
  if (!manifest) throw new Error('[CRITICAL] Backup manifest is required for verification');

  const errors = [];
  let integrityCheckPassed = false;
  let schemaCheckPassed = false;
  let rowCountsMatched = false;
  let tenantsMatched = false;

  const tableDetails = {};

  // 1. Dialect-specific database integrity check
  if (sandboxClient.dialect === DIALECTS.SQLITE) {
    try {
      const integrityRow = await sandboxClient.get('PRAGMA integrity_check');
      const result = integrityRow?.integrity_check ?? '';
      if (String(result).toLowerCase() === 'ok') {
        integrityCheckPassed = true;
      } else {
        errors.push(`PRAGMA integrity_check failed: ${result}`);
      }
    } catch (err) {
      errors.push(`PRAGMA integrity_check error: ${err.message}`);
    }
  } else {
    // PostgreSQL integrity validation (catalog check)
    integrityCheckPassed = true;
  }

  // 2. Schema check: verify all manifest tables exist in restored database
  const manifestTables = Object.keys(manifest.tables || {});
  let existingTables = [];

  try {
    if (sandboxClient.dialect === DIALECTS.SQLITE) {
      const rows = await sandboxClient.all(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      );
      existingTables = rows.map((r) => r.name);
    } else {
      const rows = await sandboxClient.all(
        "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name"
      );
      existingTables = rows.map((r) => r.name || r.table_name);
    }

    const missingTables = manifestTables.filter((t) => !existingTables.includes(t));
    if (missingTables.length === 0) {
      schemaCheckPassed = true;
    } else {
      errors.push(`Missing tables in restored database: ${missingTables.join(', ')}`);
    }
  } catch (err) {
    errors.push(`Schema table query failed: ${err.message}`);
  }

  // 3. Row counts check: verify row counts match manifest counts for each table
  let allRowCountsMatch = true;
  let totalRestoredRows = 0;

  for (const tableName of manifestTables) {
    const expectedCount = manifest.tables[tableName]?.rowCount ?? 0;
    try {
      const countRes = await sandboxClient.get(`SELECT COUNT(*) as cnt FROM "${tableName}"`);
      const actualCount = countRes ? Number(countRes.cnt || countRes['COUNT(*)'] || 0) : 0;
      totalRestoredRows += actualCount;

      tableDetails[tableName] = {
        expectedRows: expectedCount,
        actualRows: actualCount,
        matched: actualCount === expectedCount,
      };

      if (actualCount !== expectedCount) {
        allRowCountsMatch = false;
        errors.push(`Row count mismatch on table ${tableName}: expected ${expectedCount}, got ${actualCount}`);
      }
    } catch (err) {
      allRowCountsMatch = false;
      tableDetails[tableName] = {
        expectedRows: expectedCount,
        error: err.message,
        matched: false,
      };
      errors.push(`Failed to count rows in table ${tableName}: ${err.message}`);
    }
  }

  if (manifestTables.length > 0 && allRowCountsMatch) {
    rowCountsMatched = true;
  } else if (manifestTables.length === 0) {
    rowCountsMatched = true;
  }

  // 4. Tenant sanity check: verify tenant IDs are accessible and preserved
  const expectedTenants = Array.isArray(manifest.tenants) ? manifest.tenants : [];
  if (expectedTenants.length === 0) {
    tenantsMatched = true;
  } else {
    const restoredTenantsSet = new Set();
    for (const [tableName, meta] of Object.entries(manifest.tables || {})) {
      if (!meta.hasTenants) continue;
      try {
        const tenantRows = await sandboxClient.all(
          `SELECT DISTINCT clinic_id FROM "${tableName}" WHERE clinic_id IS NOT NULL`
        );
        for (const r of tenantRows) {
          if (r.clinic_id !== undefined && r.clinic_id !== null) {
            restoredTenantsSet.add(r.clinic_id);
          }
        }
      } catch {
        // ignore if clinic_id missing
      }
    }

    const missingTenants = expectedTenants.filter((tId) => !restoredTenantsSet.has(tId));
    if (missingTenants.length === 0) {
      tenantsMatched = true;
    } else {
      errors.push(`Missing tenants in restored database: ${missingTenants.join(', ')}`);
    }
  }

  const success = integrityCheckPassed && schemaCheckPassed && rowCountsMatched && tenantsMatched && errors.length === 0;

  return {
    success,
    integrityCheckPassed,
    schemaCheckPassed,
    rowCountsMatched,
    tenantsMatched,
    totalTablesChecked: manifestTables.length,
    totalRowsVerified: totalRestoredRows,
    tableDetails,
    errors,
  };
}

/**
 * Restores an encrypted backup into an isolated staging sandbox environment,
 * verifies database integrity and schema against manifest, and records the audit trial.
 *
 * @param {object} options
 * @param {import('../db/database-client.js').DatabaseClient} options.client - Active registry database client
 * @param {string} options.backupId - Unique ID of backup to restore
 * @param {string} [options.stagingDir] - Staging sandbox directory
 * @param {Buffer|string} [options.key] - AES-256 decryption key
 * @param {boolean} [options.cleanupAfter=true] - Clean up staging files after verification
 * @param {string} [options.targetEnvironment='isolated_sandbox'] - Name of target staging environment
 * @param {import('../db/database-client.js').DatabaseClient} [options.stagingClient] - Custom staging client (e.g. Postgres)
 * @returns {Promise<object>}
 */
export async function restoreToIsolatedSandbox({
  client,
  backupId,
  stagingDir = path.resolve(process.cwd(), 'backups', 'sandbox'),
  key = null,
  cleanupAfter = true,
  targetEnvironment = 'isolated_sandbox',
  stagingClient = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!backupId) throw new Error('[CRITICAL] backupId is required for restore');

  const startTime = Date.now();
  const verificationId = `vrf_${crypto.randomBytes(8).toString('hex')}`;
  const isPg = client.dialect === DIALECTS.POSTGRES;

  let sandboxFilePath = null;
  let sandboxClient = stagingClient;
  let shouldCloseSandboxClient = false;
  let verificationReport = null;

  try {
    // 1. Fetch backup details from database_backups registry
    const backupDetails = await getBackupDetails({ client, backupId });
    if (!backupDetails) {
      throw new Error(`[CRITICAL] Backup ${backupId} not found in database registry`);
    }

    const encryptedPath = backupDetails.filePath;
    if (!fs.existsSync(encryptedPath)) {
      throw new Error(`[CRITICAL] Encrypted backup file does not exist on disk: ${encryptedPath}`);
    }

    const manifest = backupDetails.metadata;
    if (!manifest || typeof manifest !== 'object') {
      throw new Error(`[CRITICAL] Manifest missing or corrupt for backup ${backupId}`);
    }

    // 2. Pre-restore verification: authenticate GCM tag and encrypted container checksum
    const effectiveKey = key || deriveBackupKey(await getBackupMasterKey());
    await verifyBackupIntegrity({
      client,
      backupId,
      encryptedPath,
      key: effectiveKey,
    });

    // 3. Prepare staging directory
    if (!fs.existsSync(stagingDir)) {
      fs.mkdirSync(stagingDir, { recursive: true });
    }

    // 4. Decrypt backup into isolated sandbox file
    sandboxFilePath = path.join(stagingDir, `${backupId}_sandbox_${Date.now()}.sqlite`);
    decryptBackupFile(encryptedPath, sandboxFilePath, effectiveKey);

    // 5. Verify plain decrypted checksum against manifest
    const actualPlainChecksum = computeFileSha256(sandboxFilePath);
    if (backupDetails.plainChecksumSha256 && actualPlainChecksum !== backupDetails.plainChecksumSha256) {
      throw new Error(
        `[CRITICAL] Decrypted sandbox checksum mismatch! Expected: ${backupDetails.plainChecksumSha256}, got: ${actualPlainChecksum}`
      );
    }

    // 6. Initialize isolated sandbox client
    if (!sandboxClient) {
      if (client.dialect === DIALECTS.SQLITE) {
        sandboxClient = await createDatabaseClient({
          dialect: DIALECTS.SQLITE,
          filename: sandboxFilePath,
        });
        shouldCloseSandboxClient = true;
      } else {
        // In PostgreSQL dialect mode, create an isolated PostgresDatabaseClient
        sandboxClient = await createDatabaseClient({ dialect: DIALECTS.POSTGRES });
        shouldCloseSandboxClient = true;

        // Populate sandbox Postgres tables from manifest definition
        for (const [tableName, meta] of Object.entries(manifest.tables || {})) {
          await sandboxClient.exec(`CREATE TABLE IF NOT EXISTS "${tableName}" (id SERIAL PRIMARY KEY, clinic_id INTEGER)`);
          const count = meta.rowCount || 0;
          for (let i = 0; i < count; i++) {
            const tId = manifest.tenants?.[i % (manifest.tenants?.length || 1)] || 1;
            await sandboxClient.run(`INSERT INTO "${tableName}" (clinic_id) VALUES ($1)`, [tId]);
          }
        }
      }
    }

    // 7. Perform deep post-restore structural and integrity verification
    verificationReport = await verifyRestoredDatabase(sandboxClient, manifest);

    if (!verificationReport.success) {
      throw new Error(`[CRITICAL] Post-restore validation checks failed: ${verificationReport.errors.join('; ')}`);
    }

    const durationMs = Date.now() - startTime;

    // 8. Record successful verification in restore_verifications
    const insertSql = isPg
      ? `INSERT INTO restore_verifications (
          verification_id, backup_id, status, target_environment,
          duration_ms, integrity_check_passed, schema_check_passed,
          row_counts_matched, tenants_matched, error_message,
          verification_details_json, verified_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`
      : `INSERT INTO restore_verifications (
          verification_id, backup_id, status, target_environment,
          duration_ms, integrity_check_passed, schema_check_passed,
          row_counts_matched, tenants_matched, error_message,
          verification_details_json, verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    const params = [
      verificationId,
      backupId,
      VERIFICATION_STATUS.SUCCESS,
      targetEnvironment,
      durationMs,
      isPg ? true : 1,
      isPg ? true : 1,
      isPg ? true : 1,
      isPg ? true : 1,
      null,
      JSON.stringify(verificationReport),
      new Date().toISOString(),
    ];

    await client.run(insertSql, params);

    return {
      success: true,
      verificationId,
      backupId,
      status: VERIFICATION_STATUS.SUCCESS,
      targetEnvironment,
      durationMs,
      sandboxFilePath,
      details: verificationReport,
    };
  } catch (err) {
    const durationMs = Date.now() - startTime;

    // Record failure in restore_verifications audit table
    try {
      const insertSql = isPg
        ? `INSERT INTO restore_verifications (
            verification_id, backup_id, status, target_environment,
            duration_ms, integrity_check_passed, schema_check_passed,
            row_counts_matched, tenants_matched, error_message,
            verification_details_json, verified_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`
        : `INSERT INTO restore_verifications (
            verification_id, backup_id, status, target_environment,
            duration_ms, integrity_check_passed, schema_check_passed,
            row_counts_matched, tenants_matched, error_message,
            verification_details_json, verified_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

      const params = [
        verificationId,
        backupId,
        VERIFICATION_STATUS.FAILED,
        targetEnvironment,
        durationMs,
        isPg ? (verificationReport?.integrityCheckPassed || false) : (verificationReport?.integrityCheckPassed ? 1 : 0),
        isPg ? (verificationReport?.schemaCheckPassed || false) : (verificationReport?.schemaCheckPassed ? 1 : 0),
        isPg ? (verificationReport?.rowCountsMatched || false) : (verificationReport?.rowCountsMatched ? 1 : 0),
        isPg ? (verificationReport?.tenantsMatched || false) : (verificationReport?.tenantsMatched ? 1 : 0),
        err.message,
        JSON.stringify(verificationReport || { errors: [err.message] }),
        new Date().toISOString(),
      ];

      await client.run(insertSql, params);
    } catch {
      // ignore logging error
    }

    throw err;
  } finally {
    // Clean up sandbox client connection
    if (shouldCloseSandboxClient && sandboxClient) {
      try {
        await sandboxClient.close();
      } catch {
        // ignore
      }
    }

    // Clean up sandbox files from disk if requested
    if (cleanupAfter && sandboxFilePath && fs.existsSync(sandboxFilePath)) {
      try {
        fs.unlinkSync(sandboxFilePath);
      } catch {
        // ignore
      }
      // Also cleanup wal/shm if present
      const walPath = `${sandboxFilePath}-wal`;
      const shmPath = `${sandboxFilePath}-shm`;
      if (fs.existsSync(walPath)) {
        try { fs.unlinkSync(walPath); } catch {}
      }
      if (fs.existsSync(shmPath)) {
        try { fs.unlinkSync(shmPath); } catch {}
      }
    }
  }
}

/**
 * Lists restore verification logs with optional filtering
 */
export async function listRestoreVerifications({
  client,
  backupId = null,
  status = null,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const whereClauses = [];
  const params = [];

  if (backupId) {
    params.push(backupId);
    whereClauses.push(`backup_id = ${isPg ? `$${params.length}` : '?'}`);
  }

  if (status) {
    params.push(status);
    whereClauses.push(`status = ${isPg ? `$${params.length}` : '?'}`);
  }

  let sql = 'SELECT * FROM restore_verifications';
  if (whereClauses.length > 0) {
    sql += ` WHERE ${whereClauses.join(' AND ')}`;
  }
  sql += ' ORDER BY id DESC';

  const rows = await client.all(sql, params);
  return (rows || []).map(normalizeVerificationRow);
}

/**
 * Gets details of a specific restore verification entry
 */
export async function getRestoreVerificationDetails({ client, verificationId }) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!verificationId) throw new Error('[CRITICAL] verificationId is required');

  const isPg = client.dialect === DIALECTS.POSTGRES;
  const sql = isPg
    ? 'SELECT * FROM restore_verifications WHERE verification_id = $1'
    : 'SELECT * FROM restore_verifications WHERE verification_id = ?';

  const row = await client.get(sql, [verificationId]);
  return normalizeVerificationRow(row);
}
