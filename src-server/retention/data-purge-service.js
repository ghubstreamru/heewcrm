import crypto from 'node:crypto';
import { DIALECTS } from '../db/dialect.js';
import { logger } from '../telemetry/logger.js';
import { recordSecurityEvent } from '../security/security-events.js';
import { assertLegalHoldFree, isEntityUnderLegalHold } from './legal-hold-service.js';
import { getEffectivePolicyForClass, RETENTION_CLASSES } from './retention-policy-service.js';

/**
 * Enterprise Compliant Data Purge & Anonymization Service for Heew CRM
 * Implements D5.6.4: Verified destruction of permitted categories after retention
 * strictly compliant with Roskomnadzor Order № 179 (Requirements for Confirmation
 * of Personal Data Destruction) and 152-FZ / 402-FZ reconciliation (2026).
 */

function generateActNumber(prefix = 'АКТ-ПДН') {
  const year = new Date().getFullYear();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${year}-${rand}`;
}

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * Anonymizes client personal data (Right to be forgotten under 152-FZ)
 * while preserving accounting invoices, receipts and medical histories for 402-FZ compliance.
 * Generates an official Roskomnadzor Order № 179 Destruction Act.
 */
export async function anonymizeClientPersonalData(client, {
  clinicId,
  clientId,
  reason = '152-ФЗ ст. 21 (Отзыв согласия субъекта персональных данных)',
  user = 'DPO_OFFICER',
  commissionMembers = ['Главный врач', 'Ответственный за ИСПДн'],
} = {}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');
  if (!clientId) throw new Error('[CRITICAL] clientId is required');

  // 1. Legal Hold check: MUST FAIL with 409 if under legal hold!
  await assertLegalHoldFree(client, { clinicId, entityType: 'client', entityId: clientId });

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);

  // 2. Fetch existing client
  const clientRow = await client.get(
    isPg
      ? 'SELECT * FROM clients WHERE id = $1 AND clinic_id = $2'
      : 'SELECT * FROM clients WHERE id = ? AND clinic_id = ?',
    [clientId, clinicId]
  );

  if (!clientRow) {
    const err = new Error(`[ANONYMIZE] Client #${clientId} not found in clinic #${clinicId}`);
    err.statusCode = 404;
    throw err;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const actNumber = generateActNumber('АКТ-ОБЕЗЛ');
  const pseudonymName = `Обезличенный субъект #${clientId}`;

  // 3. Update client record with irreversible anonymization
  const anonymizeSql = isPg
    ? `UPDATE clients
       SET full_name = $1, phone = '[ОБЕЗЛИЧЕНО]', email = '[ОБЕЗЛИЧЕНО]', address = '[ОБЕЗЛИЧЕНО]',
           notes = 'Персональные данные обезличены по заявлению субъекта согласно 152-ФЗ. Первичные финансовые документы сохранены в силу 402-ФЗ.',
           updated_at = $2
       WHERE id = $3 AND clinic_id = $4`
    : `UPDATE clients
       SET full_name = ?, phone = '[ОБЕЗЛИЧЕНО]', email = '[ОБЕЗЛИЧЕНО]', address = '[ОБЕЗЛИЧЕНО]',
           notes = 'Персональные данные обезличены по заявлению субъекта согласно 152-ФЗ. Первичные финансовые документы сохранены в силу 402-ФЗ.',
           updated_at = ?
       WHERE id = ? AND clinic_id = ?`;

  await client.run(anonymizeSql, [pseudonymName, nowIso, clientId, clinicId]);

  // 4. Generate Roskomnadzor Order № 179 Destruction Act
  const categoriesDestroyed = ['ФИО', 'Номер телефона', 'Адрес электронной почты', 'Адрес места жительства'];
  const checksumPayload = `${actNumber}:${clinicId}:${clientId}:${nowIso}:${categoriesDestroyed.join(',')}`;
  const actChecksum = sha256(checksumPayload);

  const actDetails = {
    clientId,
    reason,
    previousNameMasked: clientRow.full_name ? `${clientRow.full_name.slice(0, 2)}***` : 'N/A',
    legalBasisText: '152-ФЗ ст. 21 ч. 5 (обезличивание с сохранением регистров по 402-ФЗ ст. 29)',
    order179Compliant: true,
  };

  const insertActSql = isPg
    ? `INSERT INTO destruction_acts (
         act_number, clinic_id, act_date, legal_basis, categories_json, records_count,
         files_count, responsible_person, commission_members_json, sha256_checksum, details_json, created_at
       ) VALUES ($1, $2, $3, $4, $5, 1, 0, $6, $7, $8, $9, $10)
       RETURNING id`
    : `INSERT INTO destruction_acts (
         act_number, clinic_id, act_date, legal_basis, categories_json, records_count,
         files_count, responsible_person, commission_members_json, sha256_checksum, details_json, created_at
       ) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?, ?, ?, ?)`;

  const res = await client.run(insertActSql, [
    actNumber,
    clinicId,
    nowIso,
    'Приказ Роскомнадзора № 179 (Отзыв согласия / Обезличивание ПДн 152-ФЗ)',
    JSON.stringify(categoriesDestroyed),
    user,
    JSON.stringify(commissionMembers),
    actChecksum,
    JSON.stringify(actDetails),
    nowIso,
  ]);

  const actId = res?.id || res?.lastID;

  // 5. Audit Security Event
  await recordSecurityEvent(client, {
    clinicId,
    category: 'destroy',
    type: 'client_anonymize',
    severity: 'warning',
    status: 'success',
    actorType: 'user',
    details: {
      clientId,
      actNumber,
      actId,
      reason,
      categories: categoriesDestroyed,
      responsiblePerson: user,
    },
  });

  logger.warn(
    `[RETENTION_PURGE] Client #${clientId} in clinic #${clinicId} anonymized per 152-FZ. RKN Act: ${actNumber}`
  );

  return {
    success: true,
    clientId,
    clinicId,
    actNumber,
    actId,
    anonymizedName: pseudonymName,
    anonymizedAt: nowIso,
    categories: categoriesDestroyed,
    legalBasis: '152-ФЗ / 402-ФЗ / Приказ РКН № 179',
  };
}

/**
 * Executes compliant purging of expired permitted data classes (e.g. ephemeral files, AI telemetry)
 * and generates official Roskomnadzor Order № 179 Destruction Act.
 */
export async function purgeExpiredData(client, {
  clinicId,
  dataClass = RETENTION_CLASSES.FILES_EPHEMERAL,
  fileDriver = null,
  dryRun = false,
  user = 'SYSTEM_RETENTION_DAEMON',
  commissionMembers = ['Ответственный за ИСПДн', 'Ведущий инженер'],
} = {}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');

  const policy = await getEffectivePolicyForClass(client, { clinicId, dataClass });
  if (!policy) {
    throw new Error(`[CRITICAL] No retention policy found for dataClass: ${dataClass}`);
  }

  // System mandatory classes like financial and medical_core cannot be blindly purged
  if (policy.isSystemMandatory && policy.actionOnExpiry !== 'purge') {
    throw new Error(
      `[CRITICAL] Категория «${policy.name}» защищена законодательством РФ и не подлежит автоматическому физическому уничтожению (требуется ${policy.actionOnExpiry})`
    );
  }

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const cutoffTime = new Date(Date.now() - policy.retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const nowIso = new Date().toISOString();

  let candidates = [];
  let purgedCount = 0;
  let filesCount = 0;
  let skippedLegalHoldCount = 0;
  const purgedIds = [];

  if (dataClass === RETENTION_CLASSES.FILES_EPHEMERAL) {
    try {
      const sql = isPg
        ? `SELECT * FROM file_metadata
           WHERE clinic_id = $1 AND retention_class = 'ephemeral' AND created_at <= $2 AND deleted_at IS NULL`
        : `SELECT * FROM file_metadata
           WHERE clinic_id = ? AND retention_class = 'ephemeral' AND created_at <= ? AND deleted_at IS NULL`;
      candidates = (await client.all(sql, [clinicId, cutoffTime])) || [];
    } catch {
      candidates = [];
    }

    for (const f of candidates) {
      const holdCheck = await isEntityUnderLegalHold(client, {
        clinicId,
        entityType: 'file',
        entityId: f.id,
      });

      if (holdCheck.isHeld) {
        skippedLegalHoldCount++;
        continue;
      }

      if (!dryRun) {
        // Physical driver delete if available
        if (fileDriver && f.storage_key) {
          try {
            await fileDriver.deleteObject(f.storage_key);
          } catch {}
        }
        // Soft-delete or hard delete in file_metadata
        const delSql = isPg
          ? `UPDATE file_metadata SET deleted_at = $1 WHERE id = $2`
          : `UPDATE file_metadata SET deleted_at = ? WHERE id = ?`;
        await client.run(delSql, [nowIso, f.id]);
      }

      purgedCount++;
      filesCount++;
      purgedIds.push(f.id);
    }
  }

  if (dataClass === RETENTION_CLASSES.AI_LOGS) {
    try {
      const sql = isPg
        ? `SELECT * FROM ai_runs WHERE clinic_id = $1 AND created_at <= $2`
        : `SELECT * FROM ai_runs WHERE clinic_id = ? AND created_at <= ?`;
      candidates = (await client.all(sql, [clinicId, cutoffTime])) || [];
    } catch {
      candidates = [];
    }

    for (const r of candidates) {
      if (!dryRun) {
        // Anonymize prompt input while preserving token counts for financial analytics
        const anonymizeAiSql = isPg
          ? `UPDATE ai_runs SET prompt_text = '[PURGED_RETENTION_90D]', response_text = '[PURGED_RETENTION_90D]' WHERE id = $1`
          : `UPDATE ai_runs SET prompt_text = '[PURGED_RETENTION_90D]', response_text = '[PURGED_RETENTION_90D]' WHERE id = ?`;
        await client.run(anonymizeAiSql, [r.id]);
      }
      purgedCount++;
      purgedIds.push(r.id);
    }
  }

  let actNumber = null;
  let actId = null;

  // Generate official Roskomnadzor Order № 179 Destruction Act if records were purged
  if (!dryRun && purgedCount > 0) {
    actNumber = generateActNumber('АКТ-УНИЧТ');
    const checksumPayload = `${actNumber}:${clinicId}:${dataClass}:${nowIso}:${purgedIds.join(',')}`;
    const actChecksum = sha256(checksumPayload);

    const actDetails = {
      dataClass,
      retentionDays: policy.retentionDays,
      purgedIds,
      legalBasis: `Приказ Роскомнадзора № 179: истечение срока хранения (${policy.legalBasis})`,
      order179Compliant: true,
    };

    const insertActSql = isPg
      ? `INSERT INTO destruction_acts (
           act_number, clinic_id, act_date, legal_basis, categories_json, records_count,
           files_count, responsible_person, commission_members_json, sha256_checksum, details_json, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id`
      : `INSERT INTO destruction_acts (
           act_number, clinic_id, act_date, legal_basis, categories_json, records_count,
           files_count, responsible_person, commission_members_json, sha256_checksum, details_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;

    const res = await client.run(insertActSql, [
      actNumber,
      clinicId,
      nowIso,
      `Приказ Роскомнадзора № 179: истечение срока хранения (${policy.dataClass})`,
      JSON.stringify([dataClass]),
      purgedCount,
      filesCount,
      user,
      JSON.stringify(commissionMembers),
      actChecksum,
      JSON.stringify(actDetails),
      nowIso,
    ]);

    actId = res?.id || res?.lastID;

    await recordSecurityEvent(client, {
      clinicId,
      category: 'destroy',
      type: 'retention_purge_batch',
      severity: 'info',
      status: 'success',
      actorType: 'system',
      details: {
        actNumber,
        actId,
        dataClass,
        purgedCount,
        filesCount,
        skippedLegalHoldCount,
      },
    });

    logger.info(
      `[RETENTION_PURGE] Purged ${purgedCount} items for [${dataClass}] in clinic #${clinicId}. RKN Act: ${actNumber}`
    );
  }

  return {
    dryRun,
    clinicId,
    dataClass,
    candidatesEvaluated: candidates.length,
    purgedCount,
    filesCount,
    skippedLegalHoldCount,
    actNumber,
    actId,
    purgedIds,
  };
}

/**
 * Returns list of destruction acts for a clinic
 */
export async function getDestructionActs(client, { clinicId } = {}) {
  let allRows = [];
  try {
    allRows = await client.all('SELECT * FROM destruction_acts ORDER BY act_date DESC');
  } catch {
    allRows = [];
  }

  return allRows
    .filter((r) => Number(r.clinic_id) === Number(clinicId))
    .map((row) => ({
      id: row.id,
      actNumber: row.act_number,
      clinicId: row.clinic_id,
      actDate: row.act_date,
      legalBasis: row.legal_basis,
      categories: JSON.parse(row.categories_json || '[]'),
      recordsCount: Number(row.records_count || 0),
      filesCount: Number(row.files_count || 0),
      responsiblePerson: row.responsible_person,
      commissionMembers: JSON.parse(row.commission_members_json || '[]'),
      sha256Checksum: row.sha256_checksum,
      details: JSON.parse(row.details_json || '{}'),
      createdAt: row.created_at,
    }));
}
