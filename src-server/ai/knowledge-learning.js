import crypto from "node:crypto";
import { domainCommandCatalog } from "../domain/domain-commands.js";

const MIN_EVIDENCE = 3;
const MIN_CONFIDENCE = 0.75;

const stable = (value) => Array.isArray(value)
  ? value.map(stable)
  : value && typeof value === "object"
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]))
    : value;
const digest = (value) => crypto.createHash("sha256").update(JSON.stringify(stable(value))).digest("hex");
const parse = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };
const problem = (status, code, message) => Object.assign(new Error(message), { status, code });

export async function initializeAiKnowledgeLearning(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS ai_knowledge_patterns (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pattern_key TEXT NOT NULL,
      command_type TEXT NOT NULL,
      shape_json TEXT NOT NULL CHECK(json_valid(shape_json)),
      evidence_count INTEGER NOT NULL DEFAULT 0,
      corrected_count INTEGER NOT NULL DEFAULT 0,
      confidence REAL NOT NULL DEFAULT 0 CHECK(confidence >= 0 AND confidence <= 1),
      evaluation_status TEXT NOT NULL DEFAULT 'pending' CHECK(evaluation_status IN ('pending','passed','failed')),
      status TEXT NOT NULL DEFAULT 'candidate' CHECK(status IN ('candidate','approved','rejected')),
      last_snapshot_id TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,pattern_key)
    );
    CREATE INDEX IF NOT EXISTS idx_ai_knowledge_patterns_retrieval
      ON ai_knowledge_patterns(clinic_id,status,confidence DESC,updated_at DESC);
    CREATE TABLE IF NOT EXISTS ai_knowledge_pattern_events (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      pattern_id TEXT NOT NULL REFERENCES ai_knowledge_patterns(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL CHECK(source_type IN ('confirmed_proposal','corrected_proposal')),
      source_id TEXT NOT NULL,
      membership_id INTEGER REFERENCES memberships(id) ON DELETE SET NULL,
      snapshot_id TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,source_type,source_id,pattern_id)
    );
  `);
}

function commandShape(command) {
  return {
    commandType: String(command?.type || ""),
    fieldCodes: Object.keys(command?.values || {}).filter((key) => !/^(?:id|.*Id|.*Ref)$/i.test(key)).sort(),
  };
}

function evaluateShape(shape, catalog) {
  const command = catalog.find((item) => item.code === shape.commandType);
  if (!command) return false;
  const allowed = new Set(command.fields || []);
  return shape.fieldCodes.every((field) => allowed.has(field));
}

export async function recordConfirmedProposalLearning(db, actor, { proposalId, storedCommands, confirmedCommands, snapshotId = null }) {
  const storedById = new Map((storedCommands || []).map((command) => [command.id, command]));
  const canonicalCatalog = domainCommandCatalog(actor.permissions || []);
  const recorded = [];
  for (const command of confirmedCommands || []) {
    const shape = commandShape(command);
    if (!shape.commandType) continue;
    const original = storedById.get(command.id);
    const corrected = JSON.stringify(commandShape(original)) !== JSON.stringify(shape);
    const patternKey = digest(shape);
    const id = crypto.randomUUID();
    await db.run("BEGIN IMMEDIATE");
    try {
      await db.run(
        `INSERT INTO ai_knowledge_patterns (id,clinic_id,pattern_key,command_type,shape_json,last_snapshot_id)
         VALUES (?,?,?,?,?,?) ON CONFLICT(clinic_id,pattern_key) DO NOTHING`,
        [id, actor.clinicId, patternKey, shape.commandType, JSON.stringify(shape), snapshotId],
      );
      const pattern = await db.get("SELECT id,evidence_count,corrected_count,status FROM ai_knowledge_patterns WHERE clinic_id=? AND pattern_key=?", [actor.clinicId, patternKey]);
      const event = await db.run(
        `INSERT INTO ai_knowledge_pattern_events (id,clinic_id,pattern_id,source_type,source_id,membership_id,snapshot_id)
         VALUES (?,?,?,?,?,?,?) ON CONFLICT(clinic_id,source_type,source_id,pattern_id) DO NOTHING`,
        [crypto.randomUUID(), actor.clinicId, pattern.id, corrected ? "corrected_proposal" : "confirmed_proposal", proposalId, actor.membershipId, snapshotId],
      );
      if (event.changes) {
        const evidence = Number(pattern.evidence_count) + 1;
        const correctedCount = Number(pattern.corrected_count) + (corrected ? 1 : 0);
        const confidence = Number(((evidence + 1) / (evidence + 2)).toFixed(4));
        const passed = evaluateShape(shape, canonicalCatalog);
        const nextStatus = pattern.status === "rejected" ? "rejected" : passed && evidence >= MIN_EVIDENCE && confidence >= MIN_CONFIDENCE ? "approved" : "candidate";
        await db.run(
          `UPDATE ai_knowledge_patterns SET evidence_count=?,corrected_count=?,confidence=?,evaluation_status=?,status=?,last_snapshot_id=?,updated_at=CURRENT_TIMESTAMP
           WHERE clinic_id=? AND id=?`,
          [evidence, correctedCount, confidence, passed ? "passed" : "failed", nextStatus, snapshotId, actor.clinicId, pattern.id],
        );
      }
      await db.run("COMMIT");
      recorded.push(pattern.id);
    } catch (error) {
      await db.run("ROLLBACK");
      throw error;
    }
  }
  return { recorded: recorded.length };
}

export async function retrieveTenantLearning(db, actor, limit = 12) {
  const available = new Map(domainCommandCatalog(actor.permissions || []).map((command) => [command.code, new Set(command.fields || [])]));
  const rows = await db.all(
    `SELECT id,command_type,shape_json,evidence_count,corrected_count,confidence,last_snapshot_id
       FROM ai_knowledge_patterns WHERE clinic_id=? AND status='approved' AND evaluation_status='passed'
       ORDER BY confidence DESC,evidence_count DESC,updated_at DESC LIMIT ?`,
    [actor.clinicId, Math.min(Math.max(Number(limit) || 12, 1), 30)],
  );
  return rows.flatMap((row) => {
    const shape = parse(row.shape_json, null);
    const allowed = available.get(row.command_type);
    if (!shape || !allowed || !shape.fieldCodes.every((field) => allowed.has(field))) return [];
    return [{ id: row.id, commandType: row.command_type, fieldCodes: shape.fieldCodes, confidence: row.confidence, evidenceCount: row.evidence_count, correctedCount: row.corrected_count, snapshotId: row.last_snapshot_id }];
  });
}

export async function aiKnowledgeLearningStatus(db, clinicId) {
  const counts = await db.all("SELECT status,COUNT(*) count FROM ai_knowledge_patterns WHERE clinic_id=? GROUP BY status", [clinicId]);
  const patterns = await db.all(
    `SELECT id,command_type commandType,shape_json shapeJson,evidence_count evidenceCount,corrected_count correctedCount,
            confidence,evaluation_status evaluationStatus,status,last_snapshot_id snapshotId,updated_at updatedAt
       FROM ai_knowledge_patterns WHERE clinic_id=? ORDER BY updated_at DESC LIMIT 100`,
    [clinicId],
  );
  return { counts: Object.fromEntries(counts.map((row) => [row.status, Number(row.count)])), patterns: patterns.map(({ shapeJson, ...row }) => ({ ...row, shape: parse(shapeJson, {}) })) };
}

export async function reviewAiKnowledgePattern(db, clinicId, patternId, action) {
  if (!["approve", "reject"].includes(action)) throw problem(400, "invalid_pattern_action", "Выберите approve или reject");
  const pattern = await db.get("SELECT id,evaluation_status,status FROM ai_knowledge_patterns WHERE clinic_id=? AND id=?", [clinicId, String(patternId)]);
  if (!pattern) throw problem(404, "knowledge_pattern_not_found", "Шаблон обучения не найден");
  if (action === "approve" && pattern.evaluation_status !== "passed") throw problem(409, "knowledge_pattern_evaluation_failed", "Нельзя одобрить шаблон, не прошедший evaluation");
  const status = action === "approve" ? "approved" : "rejected";
  await db.run("UPDATE ai_knowledge_patterns SET status=?,updated_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=?", [status, clinicId, pattern.id]);
  return { id: pattern.id, status };
}
