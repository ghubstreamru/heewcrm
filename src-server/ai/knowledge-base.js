import crypto from "node:crypto";
import { ALL_PERMISSIONS, PERMISSION_GROUPS } from "../permissions/catalog.js";
import { domainCommandCatalog } from "../domain/domain-commands.js";

export const AI_KNOWLEDGE_JOB_TYPE = "ai.knowledge.reconcile";
export const AI_KNOWLEDGE_SNAPSHOT_FORMAT = 2;

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
}

function canonicalJson(value) {
  return JSON.stringify(stable(value));
}

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export async function initializeAiKnowledgeBase(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS ai_knowledge_snapshots (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      schema_version INTEGER NOT NULL,
      format_version INTEGER NOT NULL,
      source_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'published' CHECK(status IN ('published','superseded','failed')),
      snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, source_hash),
      UNIQUE(clinic_id, id)
    );
    CREATE INDEX IF NOT EXISTS idx_ai_knowledge_snapshots_current
      ON ai_knowledge_snapshots(clinic_id, status, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_knowledge_nodes (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      snapshot_id TEXT NOT NULL,
      node_type TEXT NOT NULL CHECK(node_type IN ('object','field','relation','permission','command')),
      stable_code TEXT NOT NULL,
      payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
      source_hash TEXT NOT NULL,
      semantic_text TEXT NOT NULL DEFAULT '',
      embedding_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(embedding_json)),
      embedding_model TEXT NOT NULL DEFAULT 'feature-hash-v1',
      lint_status TEXT NOT NULL DEFAULT 'valid' CHECK(lint_status IN ('valid','warning','invalid')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, snapshot_id, node_type, stable_code),
      FOREIGN KEY(clinic_id, snapshot_id) REFERENCES ai_knowledge_snapshots(clinic_id, id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_ai_knowledge_nodes_lookup
      ON ai_knowledge_nodes(clinic_id, node_type, stable_code);

    CREATE TABLE IF NOT EXISTS ai_knowledge_edges (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      snapshot_id TEXT NOT NULL,
      source_code TEXT NOT NULL,
      target_code TEXT NOT NULL,
      edge_type TEXT NOT NULL CHECK(edge_type IN ('has_field','source_object','target_object','junction_object','mutates_object','requires_permission')),
      payload_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(payload_json)),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id,snapshot_id,source_code,target_code,edge_type),
      FOREIGN KEY(clinic_id,snapshot_id) REFERENCES ai_knowledge_snapshots(clinic_id,id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_ai_knowledge_edges_source ON ai_knowledge_edges(clinic_id,snapshot_id,source_code);
    CREATE INDEX IF NOT EXISTS idx_ai_knowledge_edges_target ON ai_knowledge_edges(clinic_id,snapshot_id,target_code);

    CREATE TABLE IF NOT EXISTS ai_knowledge_reviews (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      snapshot_id TEXT NOT NULL,
      review_code TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('warning','error')),
      node_code TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved','dismissed')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      resolved_at DATETIME,
      UNIQUE(clinic_id,snapshot_id,review_code,node_code),
      FOREIGN KEY(clinic_id,snapshot_id) REFERENCES ai_knowledge_snapshots(clinic_id,id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_ai_knowledge_reviews_open ON ai_knowledge_reviews(clinic_id,status,severity);
  `);
  const columns = new Set((await db.all("PRAGMA table_info(ai_knowledge_nodes)")).map((row) => row.name));
  if (!columns.has("semantic_text")) await db.exec("ALTER TABLE ai_knowledge_nodes ADD COLUMN semantic_text TEXT NOT NULL DEFAULT ''");
  if (!columns.has("embedding_json")) await db.exec("ALTER TABLE ai_knowledge_nodes ADD COLUMN embedding_json TEXT NOT NULL DEFAULT '[]'");
  if (!columns.has("embedding_model")) await db.exec("ALTER TABLE ai_knowledge_nodes ADD COLUMN embedding_model TEXT NOT NULL DEFAULT 'feature-hash-v1'");
  if (!columns.has("lint_status")) await db.exec("ALTER TABLE ai_knowledge_nodes ADD COLUMN lint_status TEXT NOT NULL DEFAULT 'valid'");
}

export async function installAiKnowledgeEventTrigger(db) {
  await db.exec(`
    CREATE TRIGGER IF NOT EXISTS trg_ai_knowledge_metadata_change
    AFTER INSERT ON metadata_change_log
    FOR EACH ROW
    WHEN NOT EXISTS (
      SELECT 1 FROM job_queue
       WHERE clinic_id=NEW.clinic_id
         AND idempotency_key='ai-knowledge:metadata:' || NEW.clinic_id || ':' || NEW.schema_version
    )
    BEGIN
      INSERT INTO job_queue (
        clinic_id,job_type,payload,status,priority,max_attempts,idempotency_key,scheduled_for
      ) VALUES (
        NEW.clinic_id,
        'ai.knowledge.reconcile',
        json_object('reason','metadata_change','schemaVersion',NEW.schema_version),
        'pending',75,3,
        'ai-knowledge:metadata:' || NEW.clinic_id || ':' || NEW.schema_version,
        CURRENT_TIMESTAMP
      );
    END;
  `);
}

export async function buildCanonicalKnowledge(db, clinicId) {
  const schemaVersion = Number((await db.get(
    "SELECT current_version FROM metadata_schema_versions WHERE clinic_id=?",
    [clinicId],
  ))?.current_version || 1);
  const objects = await db.all(
    `SELECT id,definition_type,code,singular_label,plural_label,description,is_protected,status
       FROM object_definitions WHERE clinic_id=? AND status='active' ORDER BY code`,
    [clinicId],
  );
  const fields = await db.all(
    `SELECT f.id,o.code object_code,f.code,f.label,f.description,f.data_type,f.value_source,
            f.cardinality,f.default_config_json,f.validation_json,f.is_required,f.is_unique,f.is_protected
       FROM field_definitions f JOIN object_definitions o
         ON o.clinic_id=f.clinic_id AND o.id=f.object_definition_id
      WHERE f.clinic_id=? AND f.status='active' AND o.status='active'
      ORDER BY o.code,f.code`,
    [clinicId],
  );
  const relations = await db.all(
    `SELECT r.code,source.code source_object_code,target.code target_object_code,
            r.source_label,r.target_label,r.cardinality,junction.code junction_object_code,r.is_protected
       FROM relation_definitions r
       JOIN object_definitions source ON source.clinic_id=r.clinic_id AND source.id=r.source_object_definition_id
       JOIN object_definitions target ON target.clinic_id=r.clinic_id AND target.id=r.target_object_definition_id
       LEFT JOIN object_definitions junction ON junction.clinic_id=r.clinic_id AND junction.id=r.junction_object_definition_id
      WHERE r.clinic_id=? AND r.status='active' ORDER BY r.code`,
    [clinicId],
  );
  const permissions = PERMISSION_GROUPS.flatMap((group) =>
    group.permissions.map(([code, label]) => ({ code, label, group: group.id })),
  );
  const commands = domainCommandCatalog(ALL_PERMISSIONS).map(({ available: _available, ...command }) => command);
  return stable({ formatVersion: AI_KNOWLEDGE_SNAPSHOT_FORMAT, schemaVersion, objects, fields, relations, permissions, commands });
}

function nodesFromSnapshot(snapshot) {
  return [
    ...snapshot.objects.map((payload) => ({ type: "object", code: payload.code, payload })),
    ...snapshot.fields.map((payload) => ({ type: "field", code: `${payload.object_code}.${payload.code}`, payload })),
    ...snapshot.relations.map((payload) => ({ type: "relation", code: payload.code, payload })),
    ...snapshot.permissions.map((payload) => ({ type: "permission", code: payload.code, payload })),
    ...snapshot.commands.map((payload) => ({ type: "command", code: payload.code, payload })),
  ];
}

function semanticText(node) {
  const p = node.payload;
  if (node.type === "object") return `${p.singular_label}. ${p.plural_label}. ${p.description || "Сущность CRM"}. Код ${p.code}.`;
  if (node.type === "field") return `${p.label}. Поле ${p.object_code}.${p.code}, тип ${p.data_type}, источник ${p.value_source}, ${p.is_required ? "обязательное" : "необязательное"}. ${p.description || ""}`.trim();
  if (node.type === "relation") return `${p.source_label}: ${p.source_object_code} связан с ${p.target_object_code}. ${p.target_label}. Кардинальность ${p.cardinality}.`;
  if (node.type === "permission") return `${p.label}. Право ${p.code}, группа ${p.group}.`;
  return `${p.label}. Команда ${p.code}, риск ${p.risk}, требует ${p.permission}. Поля: ${(p.fields || []).join(", ")}.`;
}

function featureEmbedding(text, dimensions = 64) {
  const vector = Array(dimensions).fill(0);
  for (const token of searchTokens(text)) {
    const digest = crypto.createHash("sha256").update(token).digest();
    const index = digest.readUInt16BE(0) % dimensions;
    vector[index] += digest[2] % 2 ? 1 : -1;
  }
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0)) || 1;
  return vector.map((value) => Number((value / norm).toFixed(6)));
}

function cosine(left, right) {
  let value = 0;
  for (let index = 0; index < Math.min(left.length, right.length); index += 1) value += left[index] * right[index];
  return value;
}

function edgesFromSnapshot(snapshot) {
  const edges = [];
  for (const field of snapshot.fields) edges.push({ source: field.object_code, target: `${field.object_code}.${field.code}`, type: "has_field", payload: {} });
  for (const relation of snapshot.relations) {
    edges.push({ source: relation.code, target: relation.source_object_code, type: "source_object", payload: {} });
    edges.push({ source: relation.code, target: relation.target_object_code, type: "target_object", payload: {} });
    if (relation.junction_object_code) edges.push({ source: relation.code, target: relation.junction_object_code, type: "junction_object", payload: {} });
  }
  for (const command of snapshot.commands) {
    const objectCode = command.targetEntity || command.code.split(".")[0];
    if (snapshot.objects.some((object) => object.code === objectCode)) edges.push({ source: command.code, target: objectCode, type: "mutates_object", payload: { risk: command.risk } });
    for (const permission of command.anyPermissions || [command.permission]) if (permission) edges.push({ source: command.code, target: permission, type: "requires_permission", payload: {} });
  }
  return edges;
}

function lintSnapshot(snapshot) {
  const issues = [];
  const objectCodes = new Set(snapshot.objects.map((object) => object.code));
  const permissionCodes = new Set(snapshot.permissions.map((permission) => permission.code));
  for (const field of snapshot.fields) if (!objectCodes.has(field.object_code)) issues.push({ code: "orphan_field", severity: "error", nodeCode: `${field.object_code}.${field.code}`, message: "Поле ссылается на отсутствующий объект" });
  for (const relation of snapshot.relations) {
    if (!objectCodes.has(relation.source_object_code) || !objectCodes.has(relation.target_object_code)) issues.push({ code: "orphan_relation", severity: "error", nodeCode: relation.code, message: "Relation ссылается на отсутствующий объект" });
  }
  for (const command of snapshot.commands) {
    const required = command.anyPermissions || [command.permission];
    if (required.some((permission) => permission && !permissionCodes.has(permission))) issues.push({ code: "unknown_command_permission", severity: "error", nodeCode: command.code, message: "Команда требует отсутствующее право" });
    const objectCode = command.targetEntity || command.code.split(".")[0];
    if (!objectCodes.has(objectCode)) issues.push({ code: "unmapped_command_object", severity: "warning", nodeCode: command.code, message: `Команда не связана с metadata object ${objectCode}` });
  }
  for (const object of snapshot.objects) if (!String(object.singular_label || "").trim()) issues.push({ code: "missing_object_label", severity: "error", nodeCode: object.code, message: "У объекта отсутствует label" });
  return issues;
}

export async function reconcileAiKnowledge(db, clinicId) {
  const snapshot = await buildCanonicalKnowledge(db, clinicId);
  const snapshotJson = canonicalJson(snapshot);
  const sourceHash = sha256(snapshotJson);
  const existing = await db.get(
    "SELECT id,schema_version,source_hash,created_at FROM ai_knowledge_snapshots WHERE clinic_id=? AND source_hash=?",
    [clinicId, sourceHash],
  );
  if (existing) return { changed: false, snapshotId: existing.id, schemaVersion: existing.schema_version, sourceHash };

  const id = crypto.randomUUID();
  const nodes = nodesFromSnapshot(snapshot);
  const edges = edgesFromSnapshot(snapshot);
  const issues = lintSnapshot(snapshot);
  await db.run("BEGIN IMMEDIATE");
  try {
    await db.run("UPDATE ai_knowledge_snapshots SET status='superseded' WHERE clinic_id=? AND status='published'", [clinicId]);
    await db.run(
      "INSERT INTO ai_knowledge_snapshots (id,clinic_id,schema_version,format_version,source_hash,snapshot_json) VALUES (?,?,?,?,?,?)",
      [id, clinicId, snapshot.schemaVersion, snapshot.formatVersion, sourceHash, snapshotJson],
    );
    for (const node of nodes) {
      const payloadJson = canonicalJson(node.payload);
      const semantic = semanticText(node);
      const lintStatus = issues.some((issue) => issue.nodeCode === node.code && issue.severity === "error") ? "invalid" : issues.some((issue) => issue.nodeCode === node.code) ? "warning" : "valid";
      await db.run(
        "INSERT INTO ai_knowledge_nodes (id,clinic_id,snapshot_id,node_type,stable_code,payload_json,source_hash,semantic_text,embedding_json,embedding_model,lint_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        [crypto.randomUUID(), clinicId, id, node.type, node.code, payloadJson, sha256(payloadJson), semantic, JSON.stringify(featureEmbedding(semantic)), "feature-hash-v1", lintStatus],
      );
    }
    for (const edge of edges) await db.run(
      "INSERT INTO ai_knowledge_edges (id,clinic_id,snapshot_id,source_code,target_code,edge_type,payload_json) VALUES (?,?,?,?,?,?,?)",
      [crypto.randomUUID(), clinicId, id, edge.source, edge.target, edge.type, JSON.stringify(edge.payload)],
    );
    for (const issue of issues) await db.run(
      "INSERT INTO ai_knowledge_reviews (id,clinic_id,snapshot_id,review_code,severity,node_code,message) VALUES (?,?,?,?,?,?,?)",
      [crypto.randomUUID(), clinicId, id, issue.code, issue.severity, issue.nodeCode, issue.message],
    );
    await db.run("COMMIT");
  } catch (error) {
    await db.run("ROLLBACK");
    throw error;
  }
  return { changed: true, snapshotId: id, schemaVersion: snapshot.schemaVersion, sourceHash, nodeCount: nodes.length, edgeCount: edges.length, reviewCount: issues.length };
}

export async function aiKnowledgeStatus(db, clinicId) {
  const snapshot = await currentAiKnowledgeSnapshot(db, clinicId);
  if (!snapshot) return { snapshot: null, counts: { nodes: 0, edges: 0, openReviews: 0 }, reviews: [] };
  const [nodes, edges, reviews] = await Promise.all([
    db.get("SELECT COUNT(*) count FROM ai_knowledge_nodes WHERE clinic_id=? AND snapshot_id=?", [clinicId, snapshot.id]),
    db.get("SELECT COUNT(*) count FROM ai_knowledge_edges WHERE clinic_id=? AND snapshot_id=?", [clinicId, snapshot.id]),
    db.all("SELECT id,review_code code,severity,node_code nodeCode,message,status,created_at createdAt FROM ai_knowledge_reviews WHERE clinic_id=? AND snapshot_id=? AND status='open' ORDER BY severity DESC,created_at LIMIT 100", [clinicId, snapshot.id]),
  ]);
  return { snapshot: { id: snapshot.id, schemaVersion: snapshot.schemaVersion, sourceHash: snapshot.sourceHash, createdAt: snapshot.createdAt }, counts: { nodes: Number(nodes.count), edges: Number(edges.count), openReviews: reviews.length }, reviews };
}

export async function resolveAiKnowledgeReview(db, clinicId, reviewId, action) {
  const status = action === "dismiss" ? "dismissed" : action === "resolve" ? "resolved" : null;
  if (!status) throw Object.assign(new Error("Выберите resolve или dismiss"), { status: 400, code: "invalid_review_action" });
  const review = await db.get("SELECT id,status FROM ai_knowledge_reviews WHERE clinic_id=? AND id=?", [clinicId, String(reviewId)]);
  if (!review) throw Object.assign(new Error("Проверка Wiki не найдена"), { status: 404, code: "knowledge_review_not_found" });
  if (review.status !== "open") throw Object.assign(new Error("Проверка Wiki уже обработана"), { status: 409, code: "knowledge_review_finalized" });
  await db.run("UPDATE ai_knowledge_reviews SET status=?,resolved_at=CURRENT_TIMESTAMP WHERE clinic_id=? AND id=? AND status='open'", [status, clinicId, review.id]);
  return { id: review.id, status };
}

export async function currentAiKnowledgeSnapshot(db, clinicId) {
  const row = await db.get(
    `SELECT id,schema_version,format_version,source_hash,snapshot_json,created_at
       FROM ai_knowledge_snapshots WHERE clinic_id=? AND status='published'
       ORDER BY created_at DESC LIMIT 1`,
    [clinicId],
  );
  if (!row) return null;
  return {
    id: row.id,
    schemaVersion: row.schema_version,
    formatVersion: row.format_version,
    sourceHash: row.source_hash,
    createdAt: row.created_at,
    snapshot: JSON.parse(row.snapshot_json),
  };
}

const SYSTEM_OBJECT_PERMISSIONS = Object.freeze({
  client: "clients.view",
  pet: "pets.view",
  appointment: "appointments.view",
  medical_record: "medical_records.view",
  task: "tasks.view",
  vaccination: "vaccinations.view",
  inventory: "inventory.view",
  invoice: "billing.invoices.view",
  payment: "billing.payments.view",
});

function searchTokens(value) {
  return Array.from(new Set(String(value || "").toLocaleLowerCase("ru-RU")
    .replace(/[^\p{L}\p{N}_.]+/gu, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3)));
}

function relevance(payload, code, tokens) {
  const haystack = `${code} ${canonicalJson(payload)}`.toLocaleLowerCase("ru-RU");
  let score = 0;
  for (const token of tokens) {
    if (code.toLocaleLowerCase("ru-RU").includes(token)) score += 8;
    if (haystack.includes(token)) score += 3;
  }
  return score;
}

function permittedCatalogScope(catalog) {
  const objects = [...(catalog?.system || []), ...(catalog?.custom || [])];
  return new Map(objects.map((object) => [
    object.code,
    new Set((object.fields || []).map((field) => field.code)),
  ]));
}

export async function retrieveAiKnowledgeContext(db, actor, query, catalog, options = {}) {
  const current = await currentAiKnowledgeSnapshot(db, actor.clinicId);
  if (!current) return null;
  const maxNodes = Math.min(Math.max(Number(options.maxNodes) || 28, 5), 60);
  const maxChars = Math.min(Math.max(Number(options.maxChars) || 12000, 2000), 24000);
  const tokens = searchTokens(query);
  const scope = permittedCatalogScope(catalog);
  const actorPermissions = new Set(actor.permissions || []);
  const availableCommands = new Set(domainCommandCatalog(actor.permissions || []).map((command) => command.code));
  const snapshot = current.snapshot;
  const queryEmbedding = featureEmbedding(query);

  const candidates = [];
  for (const object of snapshot.objects) {
    const systemPermission = SYSTEM_OBJECT_PERMISSIONS[object.code];
    if (!scope.has(object.code) || (systemPermission && !actorPermissions.has(systemPermission))) continue;
    candidates.push({ type: "object", code: object.code, payload: object });
  }
  for (const field of snapshot.fields) {
    if (!scope.get(field.object_code)?.has(field.code)) continue;
    candidates.push({ type: "field", code: `${field.object_code}.${field.code}`, payload: field });
  }
  for (const relation of snapshot.relations) {
    if (!scope.has(relation.source_object_code) || !scope.has(relation.target_object_code)) continue;
    candidates.push({ type: "relation", code: relation.code, payload: relation });
  }
  for (const command of snapshot.commands) {
    if (!availableCommands.has(command.code)) continue;
    candidates.push({ type: "command", code: command.code, payload: command });
  }
  for (const permission of snapshot.permissions) {
    if (!actorPermissions.has(permission.code)) continue;
    candidates.push({ type: "permission", code: permission.code, payload: permission });
  }

  const scored = candidates.map((node) => {
    const semantic = semanticText(node);
    const semanticScore = Math.max(0, cosine(queryEmbedding, featureEmbedding(semantic)));
    return { ...node, score: relevance(node.payload, node.code, tokens) + semanticScore * 5, semanticScore: Number(semanticScore.toFixed(4)) };
  });
  const matchedObjects = new Set(scored.filter((node) => node.type === "object" && node.score > 0).map((node) => node.code));
  for (const node of scored) {
    if (node.type === "field" && matchedObjects.has(node.payload.object_code)) node.score += 2;
    if (node.type === "relation" && (matchedObjects.has(node.payload.source_object_code) || matchedObjects.has(node.payload.target_object_code))) node.score += 2;
    if (node.type === "command" && matchedObjects.has(node.code.split(".")[0])) node.score += 4;
  }
  scored.sort((a, b) => b.score - a.score || a.type.localeCompare(b.type) || a.code.localeCompare(b.code));

  const selected = [];
  let serializedSize = 0;
  for (const node of scored) {
    if (selected.length >= maxNodes) break;
    if (node.score <= 0 && selected.length >= Math.min(8, maxNodes)) break;
    const output = { type: node.type, code: node.code, payload: node.payload, relevance: Number(node.score.toFixed(4)), semanticSimilarity: node.semanticScore };
    const size = canonicalJson(output).length;
    if (serializedSize + size > maxChars) continue;
    selected.push(output);
    serializedSize += size;
  }
  return {
    snapshotId: current.id,
    schemaVersion: current.schemaVersion,
    sourceHash: current.sourceHash,
    queryTokens: tokens,
    nodes: selected,
    embeddingModel: "feature-hash-v1",
    stats: { eligibleNodes: candidates.length, selectedNodes: selected.length, serializedChars: serializedSize },
  };
}
