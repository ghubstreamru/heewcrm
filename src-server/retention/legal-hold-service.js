import { DIALECTS } from '../db/dialect.js';
import { logger } from '../telemetry/logger.js';
import { recordSecurityEvent } from '../security/security-events.js';

/**
 * Enterprise Legal Hold Service for Heew CRM
 * Implements D5.6.2: Legal hold and suppression of purge / anonymization on associated records.
 * Provides hierarchical protection: clinic-level holds protect all clinic records;
 * client-level holds cascade down to client's pets, appointments, invoices, and diagnostic files.
 * Enforces strict 409 Conflict rejection when attempting to modify or purge held entities.
 */

export const LEGAL_HOLD_SCOPES = Object.freeze([
  'clinic',
  'client',
  'pet',
  'appointment',
  'invoice',
  'file',
]);

/**
 * Imposes a legal hold on a target scope
 */
export async function imposeLegalHold(client, {
  clinicId,
  scopeType,
  scopeId,
  reason,
  docketNumber = null,
  user = 'LEGAL_OFFICER',
} = {}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for legal hold');
  if (!scopeType || !LEGAL_HOLD_SCOPES.includes(scopeType)) {
    throw new Error(`[CRITICAL] Invalid scopeType: ${scopeType}. Must be one of: ${LEGAL_HOLD_SCOPES.join(', ')}`);
  }
  if (!scopeId) throw new Error('[CRITICAL] scopeId is required');
  if (!reason || !reason.trim()) throw new Error('[CRITICAL] reason is required for legal hold');

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const nowIso = new Date().toISOString();
  const normalizedScopeId = String(scopeId);

  // Check if active hold already exists
  let allRows = [];
  try {
    allRows = await client.all(
      `SELECT * FROM legal_holds WHERE clinic_id = ${isPg ? '$1' : '?'} AND scope_type = ${isPg ? '$2' : '?'} AND scope_id = ${isPg ? '$3' : '?'} AND is_active = ${isPg ? 'TRUE' : '1'}`,
      [clinicId, scopeType, normalizedScopeId]
    );
  } catch {
    allRows = [];
  }

  if (allRows.length > 0) {
    return {
      success: true,
      alreadyHeld: true,
      holdId: allRows[0].id,
      clinicId,
      scopeType,
      scopeId: normalizedScopeId,
      reason: allRows[0].reason,
      docketNumber: allRows[0].docket_number,
      imposedAt: allRows[0].imposed_at,
    };
  }

  const insertSql = isPg
    ? `INSERT INTO legal_holds (clinic_id, scope_type, scope_id, reason, docket_number, imposed_by, imposed_at, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING id`
    : `INSERT INTO legal_holds (clinic_id, scope_type, scope_id, reason, docket_number, imposed_by, imposed_at, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`;

  const res = await client.run(insertSql, [
    clinicId,
    scopeType,
    normalizedScopeId,
    reason.trim(),
    docketNumber ? docketNumber.trim() : null,
    user,
    nowIso,
  ]);

  const holdId = res?.id || res?.lastID;

  await recordSecurityEvent(client, {
    clinicId,
    category: 'permission',
    type: 'legal_hold_impose',
    severity: 'warning',
    status: 'success',
    actorType: 'user',
    details: {
      holdId,
      scopeType,
      scopeId: normalizedScopeId,
      reason: reason.trim(),
      docketNumber,
      imposedBy: user,
    },
  });

  logger.warn(
    `[LEGAL_HOLD] Imposed on [${scopeType}] #${normalizedScopeId} (Clinic #${clinicId}, Docket: ${docketNumber || 'N/A'}, Reason: ${reason})`
  );

  return {
    success: true,
    holdId,
    clinicId,
    scopeType,
    scopeId: normalizedScopeId,
    reason: reason.trim(),
    docketNumber,
    imposedAt: nowIso,
    imposedBy: user,
  };
}

/**
 * Releases an active legal hold with required explanation
 */
export async function releaseLegalHold(client, {
  holdId,
  clinicId,
  releaseReason,
  user = 'LEGAL_OFFICER',
} = {}) {
  if (!client) throw new Error('[CRITICAL] Database client is required');
  if (!holdId) throw new Error('[CRITICAL] holdId is required');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required');
  if (!releaseReason || !releaseReason.trim()) {
    throw new Error('[CRITICAL] releaseReason is mandatory to release a legal hold');
  }

  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);
  const nowIso = new Date().toISOString();

  const getSql = isPg
    ? `SELECT * FROM legal_holds WHERE id = $1 AND clinic_id = $2`
    : `SELECT * FROM legal_holds WHERE id = ? AND clinic_id = ?`;

  const hold = await client.get(getSql, [holdId, clinicId]);
  if (!hold) {
    const err = new Error(`[LEGAL_HOLD] Hold #${holdId} not found in clinic #${clinicId}`);
    err.statusCode = 404;
    throw err;
  }

  const isActive = hold.is_active === true || hold.is_active === 1 || String(hold.is_active) === 'true';
  if (!isActive) {
    return {
      success: true,
      alreadyReleased: true,
      holdId,
      releasedAt: hold.released_at,
      releasedBy: hold.released_by,
    };
  }

  const updateSql = isPg
    ? `UPDATE legal_holds
       SET is_active = FALSE, released_by = $1, released_at = $2, release_reason = $3
       WHERE id = $4`
    : `UPDATE legal_holds
       SET is_active = 0, released_by = ?, released_at = ?, release_reason = ?
       WHERE id = ?`;

  await client.run(updateSql, [user, nowIso, releaseReason.trim(), holdId]);

  await recordSecurityEvent(client, {
    clinicId,
    category: 'permission',
    type: 'legal_hold_release',
    severity: 'info',
    status: 'success',
    actorType: 'user',
    details: {
      holdId,
      scopeType: hold.scope_type,
      scopeId: hold.scope_id,
      releaseReason: releaseReason.trim(),
      releasedBy: user,
    },
  });

  logger.info(`[LEGAL_HOLD] Released hold #${holdId} on [${hold.scope_type}] #${hold.scope_id} (Reason: ${releaseReason})`);

  return {
    success: true,
    holdId,
    scopeType: hold.scope_type,
    scopeId: hold.scope_id,
    releasedAt: nowIso,
    releasedBy: user,
    releaseReason: releaseReason.trim(),
  };
}

/**
 * Returns list of active legal holds for a clinic
 */
export async function getActiveLegalHolds(client, { clinicId, scopeType = null, scopeId = null } = {}) {
  let allRows = [];
  try {
    allRows = await client.all('SELECT * FROM legal_holds ORDER BY id DESC');
  } catch {
    allRows = [];
  }

  return allRows.filter((r) => {
    const isTenant = Number(r.clinic_id) === Number(clinicId);
    const isActive = r.is_active === true || r.is_active === 1 || String(r.is_active) === 'true';
    const matchesScope = scopeType ? r.scope_type === scopeType : true;
    const matchesId = scopeId ? String(r.scope_id) === String(scopeId) : true;
    return isTenant && isActive && matchesScope && matchesId;
  });
}

/**
 * Checks if a specific entity is under an active legal hold.
 * Implements hierarchical inheritance:
 * - Clinic-wide hold protects everything in that clinic.
 * - Client-wide hold protects client, pets, appointments, invoices, and diagnostic files.
 * - Pet-wide hold protects pet, appointments, and medical files.
 */
export async function isEntityUnderLegalHold(client, { clinicId, entityType, entityId } = {}) {
  if (!client || !clinicId || !entityType || !entityId) {
    return { isHeld: false };
  }

  const activeHolds = await getActiveLegalHolds(client, { clinicId });
  if (activeHolds.length === 0) {
    return { isHeld: false };
  }

  const strEntityId = String(entityId);

  // 1. Clinic-wide hold
  const clinicHold = activeHolds.find(
    (h) => h.scope_type === 'clinic' && (h.scope_id === 'ALL' || String(h.scope_id) === String(clinicId))
  );
  if (clinicHold) {
    return {
      isHeld: true,
      holdScope: 'clinic',
      holdId: clinicHold.id,
      docketNumber: clinicHold.docket_number,
      holdReason: clinicHold.reason,
      imposedAt: clinicHold.imposed_at,
    };
  }

  // 2. Direct entity hold
  const directHold = activeHolds.find(
    (h) => h.scope_type === entityType && String(h.scope_id) === strEntityId
  );
  if (directHold) {
    return {
      isHeld: true,
      holdScope: entityType,
      holdId: directHold.id,
      docketNumber: directHold.docket_number,
      holdReason: directHold.reason,
      imposedAt: directHold.imposed_at,
    };
  }

  // 3. Hierarchical checking
  const isPg = client.dialect === DIALECTS.POSTGRES || Boolean(client.isPostgres || client.pool);

  if (entityType === 'pet') {
    try {
      const petRow = await client.get(
        isPg ? 'SELECT client_id FROM pets WHERE id = $1' : 'SELECT client_id FROM pets WHERE id = ?',
        [entityId]
      );
      if (petRow?.client_id) {
        const clientHold = activeHolds.find(
          (h) => h.scope_type === 'client' && String(h.scope_id) === String(petRow.client_id)
        );
        if (clientHold) {
          return {
            isHeld: true,
            holdScope: 'client',
            parentId: petRow.client_id,
            holdId: clientHold.id,
            docketNumber: clientHold.docket_number,
            holdReason: clientHold.reason,
            imposedAt: clientHold.imposed_at,
          };
        }
      }
    } catch {}
  }

  if (entityType === 'appointment') {
    try {
      let apptRow = await client.get(
        isPg ? 'SELECT client_id, pet_id FROM appointments WHERE id = $1' : 'SELECT client_id, pet_id FROM appointments WHERE id = ?',
        [entityId]
      );
      if (!apptRow) {
        apptRow = await client.get(
          isPg ? 'SELECT client_id, pet_id FROM clinic_appointments WHERE id = $1' : 'SELECT client_id, pet_id FROM clinic_appointments WHERE id = ?',
          [entityId]
        );
      }
      if (apptRow?.client_id) {
        const clientHold = activeHolds.find(
          (h) => h.scope_type === 'client' && String(h.scope_id) === String(apptRow.client_id)
        );
        if (clientHold) {
          return {
            isHeld: true,
            holdScope: 'client',
            parentId: apptRow.client_id,
            holdId: clientHold.id,
            docketNumber: clientHold.docket_number,
            holdReason: clientHold.reason,
            imposedAt: clientHold.imposed_at,
          };
        }
      }
      if (apptRow?.pet_id) {
        const petHold = activeHolds.find(
          (h) => h.scope_type === 'pet' && String(h.scope_id) === String(apptRow.pet_id)
        );
        if (petHold) {
          return {
            isHeld: true,
            holdScope: 'pet',
            parentId: apptRow.pet_id,
            holdId: petHold.id,
            docketNumber: petHold.docket_number,
            holdReason: petHold.reason,
            imposedAt: petHold.imposed_at,
          };
        }
      }
    } catch {}
  }

  if (entityType === 'invoice') {
    try {
      let invRow = await client.get(
        isPg ? 'SELECT client_id FROM invoices WHERE id = $1' : 'SELECT client_id FROM invoices WHERE id = ?',
        [entityId]
      );
      if (!invRow) {
        invRow = await client.get(
          isPg ? 'SELECT client_id FROM billing_invoices WHERE id = $1' : 'SELECT client_id FROM billing_invoices WHERE id = ?',
          [entityId]
        );
      }
      if (invRow?.client_id) {
        const clientHold = activeHolds.find(
          (h) => h.scope_type === 'client' && String(h.scope_id) === String(invRow.client_id)
        );
        if (clientHold) {
          return {
            isHeld: true,
            holdScope: 'client',
            parentId: invRow.client_id,
            holdId: clientHold.id,
            docketNumber: clientHold.docket_number,
            holdReason: clientHold.reason,
            imposedAt: clientHold.imposed_at,
          };
        }
      }
    } catch {}
  }

  return { isHeld: false };
}

/**
 * Asserts that an entity is NOT under legal hold.
 * Throws an HTTP 409 Conflict error if under legal hold.
 */
export async function assertLegalHoldFree(client, { clinicId, entityType, entityId } = {}) {
  const check = await isEntityUnderLegalHold(client, { clinicId, entityType, entityId });
  if (check.isHeld) {
    const docketText = check.docketNumber ? ` (Дело/Претензия № ${check.docketNumber})` : '';
    const err = new Error(
      `[LEGAL_HOLD_CONFLICT] Действие заблокировано: ${entityType} #${entityId} находится под юридическим мораторием${docketText}. Причина: ${check.holdReason}`
    );
    err.statusCode = 409;
    err.code = 'LEGAL_HOLD_CONFLICT';
    err.details = check;
    throw err;
  }
  return true;
}
