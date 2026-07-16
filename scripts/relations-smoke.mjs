import assert from "node:assert/strict";
import crypto from "node:crypto";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  initializeObjectDefinitions,
  initializeSystemObjectDefinitions,
} from "../src-server/metadata/object-definitions.js";
import { initializeMetadataSecurityAudit } from "../src-server/metadata/security-audit.js";
import {
  createRelationRegistry,
  initializeRelationDefinitions,
  installClientManagerRelation,
} from "../src-server/metadata/relations.js";
import {
  DEFAULT_DOCTOR_PERMISSIONS,
  SYSTEM_ROLE_DEFINITIONS,
} from "../src-server/permissions/catalog.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
try {
  await db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE clinics (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, is_banned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE memberships (
      id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, clinic_id INTEGER NOT NULL,
      is_banned INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, account_id INTEGER,
      membership_id INTEGER, action TEXT NOT NULL, entity_type TEXT NOT NULL,
      entity_id INTEGER, payload TEXT DEFAULT '{}', created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO clinics (id, name) VALUES (1, 'A'), (2, 'B');
    INSERT INTO accounts (id) VALUES (10), (20);
    INSERT INTO memberships (id, account_id, clinic_id) VALUES (100, 10, 1), (200, 20, 2);
  `);
  await initializeObjectDefinitions(db);
  await initializeSystemObjectDefinitions(db);
  await initializeMetadataSecurityAudit(db);
  await initializeRelationDefinitions(db);
  await initializeRelationDefinitions(db);
  const managerRelationId = await installClientManagerRelation(db, 1);
  await installClientManagerRelation(db, 1);
  await installClientManagerRelation(db, 2);

  const records = new Map([
    ["1:client:1", { exists: true, clinicId: 1, status: "active" }],
    ["1:membership:100", { exists: true, clinicId: 1, status: "active" }],
    ["1:membership:101", { exists: true, clinicId: 1, status: "deactivated" }],
    ["2:membership:200", { exists: true, clinicId: 2, status: "active" }],
  ]);
  const registry = createRelationRegistry(db, {
    resolveRecord: async ({ clinicId, objectCode, recordId }) =>
      records.get(`${clinicId}:${objectCode}:${recordId}`) || null,
  });
  const relation = await registry.getDefinition(1, "client_manager");
  assert.equal(relation.id, managerRelationId);
  assert.equal(relation.cardinality, "many_to_one");
  assert.equal(relation.isProtected, true);
  const sides = await registry.listSides(1, relation.id);
  assert.equal(sides.source.cardinality, "many_to_one");
  assert.equal(sides.target.cardinality, "one_to_many");

  await registry.setManyToOne(1, relation.id, "1", "100", { accountId: 10 });
  const assigned = await registry.getManyToOne(1, relation.id, "1");
  assert.equal(assigned.targetRecordId, "100");
  await assert.rejects(
    registry.setManyToOne(1, relation.id, "1", "200", { accountId: 10 }),
    /not found|another clinic/,
  );
  await assert.rejects(
    registry.setManyToOne(1, relation.id, "1", "101", { accountId: 10 }),
    /not active/,
  );
  records.set("1:membership:100", { exists: true, clinicId: 1, status: "deactivated" });
  const historical = await registry.getManyToOne(1, relation.id, "1");
  assert.equal(historical.targetIsActive, false);

  const objectIds = {};
  for (const code of ["source_custom", "target_custom", "junction_custom"]) {
    const id = crypto.randomUUID();
    objectIds[code] = id;
    await db.run(
      `INSERT INTO object_definitions
         (id, clinic_id, definition_type, code, singular_label, plural_label,
          icon, description, is_protected, status)
       VALUES (?, 1, 'custom', ?, ?, ?, '', '', 0, 'active')`,
      [id, code, code, `${code}s`],
    );
    records.set(`1:${code}:a`, { exists: true, clinicId: 1, status: "active" });
    records.set(`1:${code}:b`, { exists: true, clinicId: 1, status: "active" });
  }
  const audit = { clinicId: 1, accountId: 10, membershipId: 100, reason: "Create test relation" };
  await assert.rejects(
    registry.create(1, {
      code: "invalid_many",
      sourceObjectId: objectIds.source_custom,
      targetObjectId: objectIds.target_custom,
      sourceLabel: "Target",
      targetLabel: "Sources",
      cardinality: "many_to_many",
    }, audit),
    /junction object/,
  );
  const many = await registry.create(1, {
    code: "custom_links",
    sourceObjectId: objectIds.source_custom,
    targetObjectId: objectIds.target_custom,
    junctionObjectId: objectIds.junction_custom,
    sourceLabel: "Target",
    targetLabel: "Sources",
    cardinality: "many_to_many",
  }, audit);
  const firstLink = await registry.linkManyToMany(1, many.id, "a", "b", { accountId: 10 });
  const duplicateLink = await registry.linkManyToMany(1, many.id, "a", "b", { accountId: 10 });
  assert.equal(duplicateLink.id, firstLink.id);
  assert.match(firstLink.junctionRecordId, /^[0-9a-f-]{36}$/);
  assert.equal(
    await db.get("SELECT COUNT(*) AS count FROM relation_values WHERE relation_definition_id = ?", [many.id])
      .then((row) => row.count),
    1,
  );
  assert.equal(
    await db.get("SELECT COUNT(*) AS count FROM audit_log WHERE entity_type = 'metadata_relation_definition'")
      .then((row) => row.count),
    1,
  );
  await assert.rejects(
    db.run("UPDATE relation_definitions SET status = 'deactivated' WHERE id = ?", [managerRelationId]),
    /protected relation/,
  );
  await assert.rejects(
    db.run("DELETE FROM relation_definitions WHERE id = ?", [many.id]),
    /cannot be physically deleted/,
  );
  const roles = Object.fromEntries(SYSTEM_ROLE_DEFINITIONS.map((role) => [role.code, role.permissions]));
  for (const role of ["owner", "manager", "registrar"]) {
    assert.ok(roles[role].includes("clients.manager.view"));
    assert.ok(roles[role].includes("clients.manager.manage"));
  }
  assert.ok(DEFAULT_DOCTOR_PERMISSIONS.includes("clients.manager.view"));
  assert.equal(DEFAULT_DOCTOR_PERMISSIONS.includes("clients.manager.manage"), false);
  console.log(JSON.stringify({ ok: true, checks: 26 }));
} finally {
  await db.close();
}
