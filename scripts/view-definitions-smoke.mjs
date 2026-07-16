import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  initializeObjectDefinitions,
  installSystemObjectDefinitions,
} from "../src-server/metadata/object-definitions.js";
import { initializeMetadataSecurityAudit } from "../src-server/metadata/security-audit.js";
import {
  initializeFieldDefinitions,
  installSystemFieldDefinitions,
} from "../src-server/metadata/field-definitions.js";
import {
  createViewDefinitionRegistry,
  initializeViewDefinitions,
  VIEW_TYPES,
  VIEW_VISIBILITIES,
} from "../src-server/metadata/view-definitions.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });

try {
  await db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE clinics (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, is_banned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE memberships (
      id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      clinic_id INTEGER NOT NULL REFERENCES clinics(id),
      is_banned INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER, account_id INTEGER, membership_id INTEGER,
      action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT,
      payload TEXT DEFAULT '{}', created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO clinics (id, name) VALUES (1, 'A'), (2, 'B');
    INSERT INTO accounts (id) VALUES (10), (11), (20);
    INSERT INTO memberships (id, account_id, clinic_id) VALUES
      (100, 10, 1), (101, 11, 1), (200, 20, 2);
  `);
  await initializeObjectDefinitions(db);
  await installSystemObjectDefinitions(db, 1);
  await installSystemObjectDefinitions(db, 2);
  await initializeFieldDefinitions(db);
  await installSystemFieldDefinitions(db, 1);
  await installSystemFieldDefinitions(db, 2);
  await initializeMetadataSecurityAudit(db);
  await initializeViewDefinitions(db);
  await initializeViewDefinitions(db);

  assert.deepEqual(VIEW_TYPES, ["table", "kanban", "calendar"]);
  assert.deepEqual(VIEW_VISIBILITIES, ["personal", "shared"]);
  const registry = createViewDefinitionRegistry(db);
  const clientOne = await db.get(
    "SELECT id FROM object_definitions WHERE clinic_id = 1 AND code = 'client'",
  );
  const clientTwo = await db.get(
    "SELECT id FROM object_definitions WHERE clinic_id = 2 AND code = 'client'",
  );
  const audit = {
    clinicId: 1,
    accountId: 10,
    membershipId: 100,
    reason: "Create the first server-side client view",
  };

  await assert.rejects(
    registry.create(1, {
      objectId: clientTwo.id,
      type: "table",
      ownerMembershipId: 100,
      visibility: "personal",
      name: "Cross tenant",
    }, audit),
    /object was not found/,
  );
  await assert.rejects(
    registry.create(1, {
      objectId: clientOne.id,
      type: "grid",
      ownerMembershipId: 100,
      visibility: "personal",
      name: "Invalid type",
    }, audit),
    /type must be one of/,
  );
  await assert.rejects(
    registry.create(1, {
      objectId: clientOne.id,
      type: "table",
      ownerMembershipId: 200,
      visibility: "personal",
      name: "Cross tenant owner",
    }, audit),
    /owner was not found/,
  );

  const created = await registry.create(1, {
    objectId: clientOne.id,
    type: "table",
    ownerMembershipId: 100,
    visibility: "personal",
    name: "Мои клиенты",
    icon: "users",
    position: 10,
    columns: [
      { fieldCode: "full_name", order: 0, width: 260, visible: true, frozen: "left" },
      { fieldCode: "status", order: 1, width: 140, visible: true, frozen: "none" },
    ],
    filters: [{ fieldCode: "full_name", operator: "contains", value: "а" }],
    sorts: [{ fieldCode: "full_name", direction: "asc" }],
    group: { fieldCode: "status", direction: "asc" },
  }, audit);
  assert.match(created.id, /^[0-9a-f-]{36}$/);
  assert.equal(created.clinicId, 1);
  assert.equal(created.objectId, clientOne.id);
  assert.equal(created.type, "table");
  assert.equal(created.ownerMembershipId, 100);
  assert.equal(created.visibility, "personal");
  assert.equal(created.status, "active");
  assert.equal(created.columns[0].width, 260);
  assert.equal(created.filters[0].operator, "contains");
  assert.equal(created.sorts[0].direction, "asc");
  assert.equal(created.group.fieldCode, "status");
  assert.ok(Object.isFrozen(created));
  assert.equal((await registry.get(2, created.id)), null);
  assert.equal((await registry.list(1)).length, 1);
  assert.equal((await registry.list(2)).length, 0);
  assert.equal((await registry.list(1, { objectId: clientOne.id }))[0].id, created.id);

  const updated = await registry.update(1, created.id, {
    ownerMembershipId: 101,
    visibility: "shared",
    name: "Все клиенты",
    icon: "contact",
    position: 2,
    isFavorite: true,
    isPinned: true,
  }, { ...audit, reason: "Publish and reorder the client view" });
  assert.equal(updated.ownerMembershipId, 101);
  assert.equal(updated.visibility, "shared");
  assert.equal(updated.name, "Все клиенты");
  assert.equal(updated.position, 2);
  assert.equal(updated.isFavorite, true);
  assert.equal(updated.isPinned, true);
  await assert.rejects(
    registry.update(1, created.id, {
      filters: [{ fieldCode: "full_name", operator: "gt", value: "x" }],
    }, { ...audit, reason: "Reject incompatible typed filter" }),
    /operator gt is invalid for text/,
  );
  assert.equal(await registry.update(2, created.id, { name: "Leak" }, {
    clinicId: 2, accountId: 20, membershipId: 200, reason: "Cross tenant attempt",
  }), null);

  const deactivated = await registry.setStatus(1, created.id, "deactivated", {
    ...audit,
    reason: "Archive this unused view",
  });
  assert.equal(deactivated.status, "deactivated");
  assert.equal((await registry.list(1)).length, 0);
  assert.equal((await registry.list(1, { status: "deactivated" })).length, 1);
  const restored = await registry.setStatus(1, created.id, "active", {
    ...audit,
    reason: "Restore this client view",
  });
  assert.equal(restored.status, "active");

  await assert.rejects(
    db.run("UPDATE view_definitions SET view_type = 'calendar' WHERE id = ?", [created.id]),
    /immutable/,
  );
  await assert.rejects(
    db.run("UPDATE view_definitions SET clinic_id = 2 WHERE id = ?", [created.id]),
    /another clinic|immutable/,
  );
  await assert.rejects(
    db.run("DELETE FROM view_definitions WHERE id = ?", [created.id]),
    /cannot be physically deleted/,
  );
  const auditRows = await db.all(
    `SELECT action, payload FROM audit_log
     WHERE clinic_id = 1 AND entity_type = 'metadata_view_definition'
     ORDER BY id`,
  );
  assert.deepEqual(auditRows.map((row) => row.action), [
    "create", "update", "deactivate", "restore",
  ]);
  assert.equal(JSON.parse(auditRows[0].payload).after.name, "Мои клиенты");
  assert.equal(JSON.parse(auditRows[1].payload).after.visibility, "shared");
  const changes = await db.all(
    "SELECT * FROM metadata_change_log WHERE clinic_id = 1 AND entity_type = 'view' ORDER BY id",
  );
  assert.equal(changes.length, 4);
  assert.equal(JSON.parse(changes.at(-1).snapshot_json).status, "active");
  const indexes = await db.all("PRAGMA index_list(view_definitions)");
  assert.ok(indexes.some((index) => index.name === "idx_view_definitions_registry"));
  assert.ok(indexes.some((index) => index.name === "idx_view_definitions_owner"));

  console.log(JSON.stringify({ ok: true, checks: 44 }));
} finally {
  await db.close();
}
