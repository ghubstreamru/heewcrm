import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import PizZip from 'pizzip';
import { DIALECTS } from '../db/dialect.js';
import { logger } from '../telemetry/logger.js';
import { recordSecurityEvent } from '../security/security-events.js';

/**
 * Enterprise Clinic Portable Export Service for Heew CRM
 * Implements D5.6.3: Complete machine-readable export of records + metadata + relations
 * strictly isolated by tenant (clinicId) without vendor-lock, adhering to Russian Federation
 * data portability standards (2026).
 */

export const EXPORT_FORMAT_VERSION = 'HEEW_PORTABLE_EXPORT_V1';

/**
 * Helper to format rows as newline-delimited JSON (JSONL)
 */
function rowsToJsonl(rows) {
  if (!rows || rows.length === 0) return '';
  return rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
}

/**
 * Helper to compute SHA-256 checksum of a buffer or string
 */
function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

/**
 * Safely queries a table with tenant isolation and fallback
 */
async function queryTableSafe(client, tableName, clinicId, isPg) {
  try {
    const sql = isPg
      ? `SELECT * FROM ${tableName} WHERE clinic_id = $1 ORDER BY id ASC`
      : `SELECT * FROM ${tableName} WHERE clinic_id = ? ORDER BY id ASC`;
    const rows = await client.all(sql, [clinicId]);
    return rows || [];
  } catch {
    return [];
  }
}

/**
 * Generates a complete self-contained portable export archive for a clinic
 */
export async function generateClinicExportBundle({
  client,
  clinicId,
  requestedBy = 'OWNER',
  outputDir = null,
} = {}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for export');

  const exportId = `exp_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24 hour TTL
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);

  logger.info(`[EXPORT] Starting portable export [${exportId}] for clinic #${clinicId} requested by ${requestedBy}`);

  // Create pending export record
  const insertSql = isPg
    ? `INSERT INTO data_exports (export_id, clinic_id, requested_by, status, expires_at, created_at)
       VALUES ($1, $2, $3, 'processing', $4, $5)`
    : `INSERT INTO data_exports (export_id, clinic_id, requested_by, status, expires_at, created_at)
       VALUES (?, ?, ?, 'processing', ?, ?)`;
  await client.run(insertSql, [exportId, clinicId, requestedBy, expiresAt, nowIso]);

  try {
    // 1. Gather all tenant entities
    const clients = await queryTableSafe(client, 'clients', clinicId, isPg);
    const pets = await queryTableSafe(client, 'pets', clinicId, isPg);

    let appointments = await queryTableSafe(client, 'appointments', clinicId, isPg);
    if (appointments.length === 0) {
      appointments = await queryTableSafe(client, 'clinic_appointments', clinicId, isPg);
    }

    const medicalRecords = await queryTableSafe(client, 'medical_records', clinicId, isPg);

    let invoices = await queryTableSafe(client, 'invoices', clinicId, isPg);
    if (invoices.length === 0) {
      invoices = await queryTableSafe(client, 'billing_invoices', clinicId, isPg);
    }

    let payments = await queryTableSafe(client, 'payments', clinicId, isPg);
    if (payments.length === 0) {
      payments = await queryTableSafe(client, 'billing_payments', clinicId, isPg);
    }

    const vaccinations = await queryTableSafe(client, 'vaccinations', clinicId, isPg);
    const fileMetadata = await queryTableSafe(client, 'file_metadata', clinicId, isPg);
    const auditLogs = await queryTableSafe(client, 'audit_log', clinicId, isPg);
    const legalHolds = await queryTableSafe(client, 'legal_holds', clinicId, isPg);

    // Metadata & definitions
    let objectDefs = [];
    try {
      const objSql = isPg
        ? `SELECT * FROM object_definitions WHERE clinic_id = $1 OR clinic_id IS NULL ORDER BY id ASC`
        : `SELECT * FROM object_definitions WHERE clinic_id = ? OR clinic_id IS NULL ORDER BY id ASC`;
      objectDefs = await client.all(objSql, [clinicId]);
    } catch {}

    let fieldDefs = [];
    try {
      const fieldSql = isPg
        ? `SELECT * FROM field_definitions WHERE clinic_id = $1 OR clinic_id IS NULL ORDER BY id ASC`
        : `SELECT * FROM field_definitions WHERE clinic_id = ? OR clinic_id IS NULL ORDER BY id ASC`;
      fieldDefs = await client.all(fieldSql, [clinicId]);
    } catch {}

    const retentionPolicies = await queryTableSafe(client, 'retention_policies', clinicId, isPg);

    // 2. Prepare JSONL contents and calculate SHA-256
    const zip = new PizZip();
    const checksums = {};
    const recordCounts = {
      clients: clients.length,
      pets: pets.length,
      appointments: appointments.length,
      medical_records: medicalRecords.length,
      invoices: invoices.length,
      payments: payments.length,
      vaccinations: vaccinations.length,
      file_metadata: fileMetadata.length,
      audit_log: auditLogs.length,
      legal_holds: legalHolds.length,
      object_definitions: objectDefs.length,
      field_definitions: fieldDefs.length,
    };

    const totalRecords = Object.values(recordCounts).reduce((a, b) => a + b, 0);

    const filesToAdd = [
      { name: 'data/clients.jsonl', content: rowsToJsonl(clients) },
      { name: 'data/pets.jsonl', content: rowsToJsonl(pets) },
      { name: 'data/appointments.jsonl', content: rowsToJsonl(appointments) },
      { name: 'data/medical_records.jsonl', content: rowsToJsonl(medicalRecords) },
      { name: 'data/invoices.jsonl', content: rowsToJsonl(invoices) },
      { name: 'data/payments.jsonl', content: rowsToJsonl(payments) },
      { name: 'data/vaccinations.jsonl', content: rowsToJsonl(vaccinations) },
      { name: 'data/file_metadata.jsonl', content: rowsToJsonl(fileMetadata) },
      { name: 'data/audit_log.jsonl', content: rowsToJsonl(auditLogs) },
      { name: 'metadata/legal_holds.json', content: JSON.stringify(legalHolds, null, 2) },
      { name: 'metadata/retention_policies.json', content: JSON.stringify(retentionPolicies, null, 2) },
      { name: 'metadata/object_definitions.json', content: JSON.stringify(objectDefs, null, 2) },
      { name: 'metadata/field_definitions.json', content: JSON.stringify(fieldDefs, null, 2) },
    ];

    for (const f of filesToAdd) {
      zip.file(f.name, f.content);
      checksums[f.name] = sha256(f.content);
    }

    // 3. Build Manifest
    const manifest = {
      formatVersion: EXPORT_FORMAT_VERSION,
      exportId,
      clinicId: Number(clinicId),
      generatedAt: nowIso,
      expiresAt,
      requestedBy,
      compliance: 'RF_LAW_DATA_PORTABILITY_2026',
      totalRecords,
      totalFiles: filesToAdd.length,
      recordCounts,
      checksums,
    };

    manifest.manifestChecksum = sha256(JSON.stringify(manifest));
    const manifestJson = JSON.stringify(manifest, null, 2);
    zip.file('manifest.json', manifestJson);

    // 4. Generate ZIP buffer
    const zipBuffer = zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
    const totalBytes = zipBuffer.length;

    // Optional save to disk
    let archivePath = null;
    if (outputDir) {
      archivePath = path.join(outputDir, `${exportId}.zip`);
      fs.writeFileSync(archivePath, zipBuffer);
    }

    // 5. Update data_exports record
    const updateSql = isPg
      ? `UPDATE data_exports
         SET status = 'completed', total_records = $1, total_files = $2, total_bytes = $3,
             manifest_json = $4, archive_path = $5, completed_at = $6
         WHERE export_id = $7`
      : `UPDATE data_exports
         SET status = 'completed', total_records = ?, total_files = ?, total_bytes = ?,
             manifest_json = ?, archive_path = ?, completed_at = ?
         WHERE export_id = ?`;

    await client.run(updateSql, [
      totalRecords,
      filesToAdd.length,
      totalBytes,
      manifestJson,
      archivePath,
      new Date().toISOString(),
      exportId,
    ]);

    // 6. Security Event Audit
    await recordSecurityEvent(client, {
      clinicId,
      category: 'export',
      type: 'clinic_full_export',
      severity: 'warning',
      status: 'success',
      actorType: 'user',
      details: {
        exportId,
        totalRecords,
        totalBytes,
        requestedBy,
        archivePath,
      },
    });

    logger.info(
      `[EXPORT] Completed portable export [${exportId}] for clinic #${clinicId}: ${totalRecords} records, ${totalBytes} bytes`
    );

    return {
      success: true,
      exportId,
      clinicId: Number(clinicId),
      status: 'completed',
      totalRecords,
      totalFiles: filesToAdd.length,
      totalBytes,
      manifest,
      buffer: zipBuffer,
      archivePath,
      expiresAt,
    };
  } catch (err) {
    logger.error(`[EXPORT] Failed export [${exportId}] for clinic #${clinicId}: ${err.message}`);
    const failSql = isPg
      ? `UPDATE data_exports SET status = 'failed', error_message = $1 WHERE export_id = $2`
      : `UPDATE data_exports SET status = 'failed', error_message = ? WHERE export_id = ?`;
    await client.run(failSql, [err.message, exportId]);
    throw err;
  }
}

/**
 * Retrieves status and metadata for an export
 */
export async function getExportStatus(client, { exportId, clinicId } = {}) {
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const sql = isPg
    ? `SELECT * FROM data_exports WHERE export_id = $1 AND clinic_id = $2`
    : `SELECT * FROM data_exports WHERE export_id = ? AND clinic_id = ?`;
  const row = await client.get(sql, [exportId, clinicId]);
  if (!row) return null;

  return {
    id: row.id,
    exportId: row.export_id,
    clinicId: row.clinic_id,
    requestedBy: row.requested_by,
    status: row.status,
    totalRecords: Number(row.total_records || 0),
    totalFiles: Number(row.total_files || 0),
    totalBytes: Number(row.total_bytes || 0),
    manifest: JSON.parse(row.manifest_json || '{}'),
    archivePath: row.archive_path,
    errorMessage: row.error_message,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  };
}

/**
 * Lists all exports for a clinic
 */
export async function listClinicExports(client, { clinicId } = {}) {
  let allRows = [];
  try {
    allRows = await client.all('SELECT * FROM data_exports ORDER BY id DESC');
  } catch {
    allRows = [];
  }

  return allRows
    .filter((r) => Number(r.clinic_id) === Number(clinicId))
    .map((row) => ({
      id: row.id,
      exportId: row.export_id,
      clinicId: row.clinic_id,
      requestedBy: row.requested_by,
      status: row.status,
      totalRecords: Number(row.total_records || 0),
      totalBytes: Number(row.total_bytes || 0),
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      completedAt: row.completed_at,
    }));
}
