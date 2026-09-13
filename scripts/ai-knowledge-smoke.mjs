import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  buildCanonicalKnowledge,
  aiKnowledgeStatus,
  currentAiKnowledgeSnapshot,
  initializeAiKnowledgeBase,
  installAiKnowledgeEventTrigger,
  reconcileAiKnowledge,
  retrieveAiKnowledgeContext,
  resolveAiKnowledgeReview,
} from "../src-server/ai/knowledge-base.js";
import {
  aiKnowledgeLearningStatus,
  initializeAiKnowledgeLearning,
  recordConfirmedProposalLearning,
  retrieveTenantLearning,
  reviewAiKnowledgePattern,
} from "../src-server/ai/knowledge-learning.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
let checks = 0;
const check = (value, message) => { assert.ok(value, message); checks += 1; };

try {
  await db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE clinics(id INTEGER PRIMARY KEY);
    CREATE TABLE memberships(id INTEGER PRIMARY KEY);
    CREATE TABLE metadata_schema_versions(clinic_id INTEGER PRIMARY KEY,current_version INTEGER NOT NULL);
    CREATE TABLE metadata_change_log(id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER NOT NULL,schema_version INTEGER NOT NULL);
    CREATE TABLE job_queue(
      id INTEGER PRIMARY KEY AUTOINCREMENT,clinic_id INTEGER NOT NULL,job_type TEXT NOT NULL,payload TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',priority INTEGER NOT NULL DEFAULT 50,max_attempts INTEGER NOT NULL DEFAULT 3,
      idempotency_key TEXT,scheduled_for DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE object_definitions(
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL,definition_type TEXT NOT NULL,code TEXT NOT NULL,
      singular_label TEXT NOT NULL,plural_label TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',
      is_protected INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'active',UNIQUE(clinic_id,id)
    );
    CREATE TABLE field_definitions(
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL,object_definition_id TEXT NOT NULL,code TEXT NOT NULL,
      label TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',data_type TEXT NOT NULL,value_source TEXT NOT NULL,
      cardinality TEXT NOT NULL DEFAULT 'one',default_config_json TEXT NOT NULL DEFAULT '{}',validation_json TEXT NOT NULL DEFAULT '{}',
      is_required INTEGER NOT NULL DEFAULT 0,is_unique INTEGER NOT NULL DEFAULT 0,is_protected INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active'
    );
    CREATE TABLE relation_definitions(
      id TEXT PRIMARY KEY,clinic_id INTEGER NOT NULL,code TEXT NOT NULL,source_object_definition_id TEXT NOT NULL,
      target_object_definition_id TEXT NOT NULL,source_label TEXT NOT NULL,target_label TEXT NOT NULL,
      cardinality TEXT NOT NULL,junction_object_definition_id TEXT,is_protected INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'active'
    );
    INSERT INTO clinics VALUES(1),(2);
    INSERT INTO memberships VALUES(10);
    INSERT INTO metadata_schema_versions VALUES(1,3),(2,1);
    INSERT INTO object_definitions VALUES
      ('client-1',1,'system','client','Клиент','Клиенты','Владелец питомца',1,'active'),
      ('pet-1',1,'system','pet','Питомец','Питомцы','Пациент клиники',1,'active'),
      ('secret-2',2,'custom','secret','Чужой объект','Чужие объекты','',0,'active');
    INSERT INTO field_definitions VALUES
      ('client-name',1,'client-1','full_name','ФИО','','text','system','one','{}','{}',1,0,1,'active'),
      ('pet-alias',1,'pet-1','alias','Кличка','','text','system','one','{}','{}',1,0,1,'active'),
      ('secret-field',2,'secret-2','private_note','Чужое поле','','text','manual','one','{}','{}',0,0,0,'active');
    INSERT INTO relation_definitions VALUES
      ('owner-rel',1,'pet_owner','pet-1','client-1','Владелец','Питомцы','many_to_one',NULL,1,'active');
  `);
  await initializeAiKnowledgeBase(db);
  await initializeAiKnowledgeBase(db);
  await initializeAiKnowledgeLearning(db);
  await initializeAiKnowledgeLearning(db);
  await installAiKnowledgeEventTrigger(db);

  const canonical = await buildCanonicalKnowledge(db, 1);
  check(canonical.schemaVersion === 3, "schema version included");
  check(canonical.objects.length === 2 && canonical.fields.length === 2, "tenant objects and fields compiled");
  check(canonical.relations[0].source_object_code === "pet", "relation endpoints compiled");
  check(canonical.commands.some((item) => item.code === "appointment.create"), "domain commands compiled");
  check(canonical.permissions.some((item) => item.code === "ai.use"), "permission catalog compiled");
  check(!JSON.stringify(canonical).includes("private_note"), "foreign tenant excluded");

  const first = await reconcileAiKnowledge(db, 1);
  check(first.changed && first.nodeCount > 5, "first snapshot published with nodes");
  check(first.edgeCount > 2, "knowledge graph edges materialized");
  const embeddedNode = await db.get("SELECT semantic_text,embedding_json,embedding_model FROM ai_knowledge_nodes WHERE snapshot_id=? AND stable_code='pet.alias'", [first.snapshotId]);
  check(embeddedNode.semantic_text.includes("Кличка") && JSON.parse(embeddedNode.embedding_json).length === 64 && embeddedNode.embedding_model === "feature-hash-v1", "semantic text and local embedding materialized");
  const replay = await reconcileAiKnowledge(db, 1);
  check(!replay.changed && replay.snapshotId === first.snapshotId, "unchanged source is idempotent");
  const current = await currentAiKnowledgeSnapshot(db, 1);
  check(current.id === first.snapshotId && current.schemaVersion === 3, "current immutable snapshot readable");

  await db.run("UPDATE metadata_schema_versions SET current_version=4 WHERE clinic_id=1");
  await db.run("UPDATE field_definitions SET label='Имя владельца' WHERE id='client-name'");
  const second = await reconcileAiKnowledge(db, 1);
  check(second.changed && second.snapshotId !== first.snapshotId, "changed source publishes new snapshot");
  check((await db.get("SELECT status FROM ai_knowledge_snapshots WHERE id=?", [first.snapshotId])).status === "superseded", "previous snapshot retained as superseded");
  check((await db.get("SELECT COUNT(*) count FROM ai_knowledge_snapshots WHERE clinic_id=2")).count === 0, "reconcile remains tenant scoped");
  await db.run("INSERT INTO metadata_change_log (clinic_id,schema_version) VALUES (1,5),(1,5)");
  const queued = await db.all("SELECT clinic_id,job_type,payload FROM job_queue");
  check(queued.length === 1 && queued[0].clinic_id === 1 && queued[0].job_type === "ai.knowledge.reconcile", "metadata event enqueues one tenant job per schema version");
  check(JSON.parse(queued[0].payload).schemaVersion === 5, "metadata event preserves source schema version");

  const ownerPack = await retrieveAiKnowledgeContext(
    db,
    { clinicId: 1, permissions: ["clients.view", "clients.manage", "pets.view", "pets.manage", "ai.use"] },
    "создай клиента и питомца",
    { system: [
      { code: "client", fields: [{ code: "full_name" }] },
      { code: "pet", fields: [{ code: "alias" }] },
    ], custom: [] },
  );
  check(ownerPack.nodes.some((node) => node.code === "client.create"), "retrieval includes permitted relevant command");
  check(ownerPack.nodes.some((node) => node.code === "client.full_name"), "retrieval includes permitted relevant field");
  check(ownerPack.stats.serializedChars <= 12000, "retrieval respects context budget");
  check(ownerPack.embeddingModel === "feature-hash-v1" && ownerPack.nodes.some((node) => typeof node.semanticSimilarity === "number"), "hybrid retrieval reports semantic similarity");

  const restrictedPack = await retrieveAiKnowledgeContext(
    db,
    { clinicId: 1, permissions: ["pets.view", "ai.use"] },
    "клиент питомец создать",
    { system: [{ code: "pet", fields: [{ code: "alias" }] }], custom: [] },
  );
  check(!restrictedPack.nodes.some((node) => node.code.startsWith("client")), "forbidden object and commands excluded before ranking");
  check(!restrictedPack.nodes.some((node) => node.type === "command"), "unavailable write commands excluded");
  const status = await aiKnowledgeStatus(db, 1);
  check(status.counts.nodes > 5 && status.counts.edges > 2, "knowledge status exposes tenant counts");
  check(status.counts.openReviews === status.reviews.length && status.reviews.every((review) => review.status === "open"), "lint findings enter human review queue");
  const resolved = await resolveAiKnowledgeReview(db, 1, status.reviews[0].id, "resolve");
  check(resolved.status === "resolved", "human review can be resolved");
  await assert.rejects(resolveAiKnowledgeReview(db, 1, status.reviews[0].id, "resolve"), (error) => error.status === 409);
  checks += 1;
  await assert.rejects(resolveAiKnowledgeReview(db, 2, status.reviews[1].id, "dismiss"), (error) => error.status === 404);
  checks += 1;

  const learningActor = { clinicId: 1, membershipId: 10, permissions: ["clients.manage"] };
  const storedCommand = { id: "command-1", type: "client.create", values: { fullName: "Персональные данные", phone: "+70000000000" } };
  const correctedCommand = { id: "command-1", type: "client.create", values: { fullName: "Исправленные данные", phone: "+79999999999", city: "Москва" } };
  for (const proposalId of ["proposal-1", "proposal-2", "proposal-3"]) {
    await recordConfirmedProposalLearning(db, learningActor, { proposalId, storedCommands: [storedCommand], confirmedCommands: [correctedCommand], snapshotId: second.snapshotId });
  }
  const learningStatus = await aiKnowledgeLearningStatus(db, 1);
  check(learningStatus.counts.approved === 1, "three evaluated confirmations approve structural pattern");
  check(learningStatus.patterns[0].confidence >= 0.75 && learningStatus.patterns[0].correctedCount === 3, "confidence and correction evidence tracked");
  await recordConfirmedProposalLearning(db, learningActor, { proposalId: "proposal-3", storedCommands: [storedCommand], confirmedCommands: [correctedCommand], snapshotId: second.snapshotId });
  check((await aiKnowledgeLearningStatus(db, 1)).patterns[0].evidenceCount === 3, "learning event replay is idempotent");
  const rawShape = (await db.get("SELECT shape_json FROM ai_knowledge_patterns WHERE clinic_id=1")).shape_json;
  check(!rawShape.includes("Персональные") && !rawShape.includes("+7") && rawShape.includes("city"), "learning stores field structure without values or PII");
  const learned = await retrieveTenantLearning(db, learningActor);
  check(learned.length === 1 && learned[0].commandType === "client.create", "approved compatible pattern is retrieved");
  const forbiddenLearning = await retrieveTenantLearning(db, { clinicId: 1, membershipId: 10, permissions: [] });
  check(forbiddenLearning.length === 0, "learning retrieval cannot expand actor permissions");
  check((await aiKnowledgeLearningStatus(db, 2)).patterns.length === 0, "learning status remains tenant scoped");
  const rejected = await reviewAiKnowledgePattern(db, 1, learningStatus.patterns[0].id, "reject");
  check(rejected.status === "rejected" && (await retrieveTenantLearning(db, learningActor)).length === 0, "human rejection removes pattern from retrieval");
  await recordConfirmedProposalLearning(db, learningActor, { proposalId: "proposal-invalid", storedCommands: [{ id: "bad", type: "client.create", values: { fullName: "A" } }], confirmedCommands: [{ id: "bad", type: "client.create", values: { fullName: "A", inventedField: "B" } }], snapshotId: second.snapshotId });
  const failedPattern = (await aiKnowledgeLearningStatus(db, 1)).patterns.find((pattern) => pattern.evaluationStatus === "failed");
  check(Boolean(failedPattern), "unknown command field fails evaluation gate");
  await assert.rejects(reviewAiKnowledgePattern(db, 1, failedPattern.id, "approve"), (error) => error.status === 409);
  checks += 1;
  await assert.rejects(reviewAiKnowledgePattern(db, 2, learningStatus.patterns[0].id, "approve"), (error) => error.status === 404);
  checks += 1;
  console.log(JSON.stringify({ ok: true, checks }));
} finally {
  await db.close();
}
