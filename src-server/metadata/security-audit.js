import { getCorrelationId } from "../telemetry/trace-context.js";
import { recordSecurityEvent } from "../security/security-events.js";

const METADATA_AUDIT_ACTIONS = Object.freeze([
  "create",
  "update",
  "deactivate",
  "restore",
  "destroy",
]);

function requirePositiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive integer`);
  }
  return value;
}

function requireReason(value) {
  const reason = String(value || "").trim();
  if (!reason || reason.length > 500) {
    throw new TypeError("audit reason must contain between 1 and 500 characters");
  }
  return reason;
}

export function normalizeMetadataAuditContext(clinicId, context) {
  const tenantId = requirePositiveInteger(clinicId, "clinicId");
  if (!context || typeof context !== "object" || Array.isArray(context)) {
    throw new TypeError("metadata mutation audit context is required");
  }
  if (requirePositiveInteger(context.clinicId, "audit clinicId") !== tenantId) {
    throw new TypeError("metadata audit actor belongs to another clinic");
  }
  return Object.freeze({
    clinicId: tenantId,
    accountId: requirePositiveInteger(context.accountId, "audit accountId"),
    membershipId: requirePositiveInteger(
      context.membershipId,
      "audit membershipId",
    ),
    reason: requireReason(context.reason),
  });
}

export async function initializeMetadataSecurityAudit(db) {
  try {
    await db.exec('ALTER TABLE audit_log ADD COLUMN correlation_id TEXT DEFAULT NULL');
  } catch {
    // Column may already exist
  }

  await db.exec(`
    CREATE INDEX IF NOT EXISTS idx_audit_log_metadata_entity
      ON audit_log(clinic_id, entity_type, entity_id, id DESC);

    CREATE INDEX IF NOT EXISTS idx_audit_log_correlation
      ON audit_log(clinic_id, correlation_id);

    CREATE TRIGGER IF NOT EXISTS trg_audit_log_append_only_update
    BEFORE UPDATE ON audit_log
    FOR EACH ROW
    BEGIN
      SELECT RAISE(ABORT, 'audit log is append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_log_append_only_delete
    BEFORE DELETE ON audit_log
    FOR EACH ROW
    BEGIN
      SELECT RAISE(ABORT, 'audit log is append-only');
    END;
  `);
}

export async function writeMetadataSecurityAudit(
  db,
  {
    context,
    action,
    entityType,
    entityId,
    schemaVersion,
    before = null,
    after = null,
    impact = undefined,
  },
) {
  if (!METADATA_AUDIT_ACTIONS.includes(action)) {
    throw new TypeError(`unsupported metadata audit action: ${action}`);
  }
  if (!Number.isInteger(schemaVersion) || schemaVersion <= 0) {
    throw new TypeError("metadata audit schemaVersion must be a positive integer");
  }
  const actor = await db.get(
    `SELECT id FROM memberships
     WHERE id = ? AND clinic_id = ? AND account_id = ? AND is_banned = 0`,
    [context.membershipId, context.clinicId, context.accountId],
  );
  if (!actor) {
    throw new TypeError("metadata audit actor is not active in this clinic");
  }
  const payload = {
    reason: context.reason,
    schemaVersion,
    before,
    after,
  };
  if (impact !== undefined) payload.impact = impact;
  const correlationId = context.correlationId || getCorrelationId() || null;
  await db.run(
    `INSERT INTO audit_log
       (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload, correlation_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      context.clinicId,
      context.accountId,
      context.membershipId,
      action,
      entityType,
      entityId,
      JSON.stringify(payload),
      correlationId,
    ],
  );

  if (action === "destroy") {
    try {
      await recordSecurityEvent(db, {
        clinicId: context.clinicId,
        accountId: context.accountId,
        membershipId: context.membershipId,
        category: "destroy",
        type: `destroy.${entityType}`,
        severity: "critical",
        status: "success",
        correlationId,
        details: {
          reason: context.reason,
          schemaVersion,
          entityId,
          impact,
        },
      });
    } catch {
      // ignore
    }
  }
}
