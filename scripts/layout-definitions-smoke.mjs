import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  initializeObjectDefinitions,
  installSystemObjectDefinitions,
} from "../src-server/metadata/object-definitions.js";
import {
  initializeFieldDefinitions,
  installSystemFieldDefinitions,
} from "../src-server/metadata/field-definitions.js";
import { initializeMetadataSecurityAudit } from "../src-server/metadata/security-audit.js";
import {
  createLayoutDefinitionRegistry,
  initializeLayoutDefinitions,
  installSystemLayouts,
  PROTECTED_LAYOUT_WIDGETS,
} from "../src-server/metadata/layout-definitions.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });
try {
  await db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE clinics (id INTEGER PRIMARY KEY, subdomain TEXT, name TEXT NOT NULL);
    CREATE TABLE accounts (id INTEGER PRIMARY KEY, is_banned INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE memberships (
      id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL, clinic_id INTEGER NOT NULL,
      role TEXT NOT NULL, is_banned INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE clinic_roles (
      id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, name TEXT NOT NULL, code TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active'
    );
    CREATE TABLE clinic_branches (
      id INTEGER PRIMARY KEY, subdomain TEXT NOT NULL, name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active'
    );
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER, account_id INTEGER,
      membership_id INTEGER, action TEXT NOT NULL, entity_type TEXT NOT NULL,
      entity_id TEXT, payload TEXT DEFAULT '{}', created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO clinics VALUES (1, 'a', 'A'), (2, 'b', 'B');
    INSERT INTO accounts VALUES (10, 0), (20, 0);
    INSERT INTO memberships VALUES (100, 10, 1, 'clinic_owner', 0), (200, 20, 2, 'clinic_owner', 0);
    INSERT INTO clinic_roles VALUES (1000, 1, 'Doctor', 'doctor', 'active'), (2000, 2, 'Doctor', 'doctor', 'active');
    INSERT INTO clinic_branches VALUES (11, 'a', 'Center', 'active'), (22, 'b', 'Other', 'active');
  `);
  await initializeObjectDefinitions(db);
  await initializeFieldDefinitions(db);
  for (const clinicId of [1, 2]) {
    await installSystemObjectDefinitions(db, clinicId);
    await installSystemFieldDefinitions(db, clinicId);
  }
  await initializeMetadataSecurityAudit(db);
  await initializeLayoutDefinitions(db);
  await initializeLayoutDefinitions(db);
  assert.equal(await installSystemLayouts(db, 1), 2);
  assert.equal(await installSystemLayouts(db, 1), 0);
  assert.equal(await installSystemLayouts(db, 2), 2);

  const registry = createLayoutDefinitionRegistry(db);
  const clientObject = await db.get("SELECT id FROM object_definitions WHERE clinic_id = 1 AND code = 'client'");
  const systemClient = (await registry.list(1, { objectId: clientObject.id })).find((layout) => layout.isSystem);
  assert.ok(systemClient);
  assert.equal(systemClient.status, "published");
  assert.ok(systemClient.tabs[0].widgets.some((widget) => widget.code === "identity" && widget.isProtected));
  assert.deepEqual(PROTECTED_LAYOUT_WIDGETS.pet, ["clinical_header", "medical_timeline"]);
  assert.equal((await registry.effective(1, "client")).id, systemClient.id);
  assert.equal(await registry.get(2, systemClient.id), null);
  await assert.rejects(
    db.run("DELETE FROM layout_widgets WHERE clinic_id = 1 AND code = 'identity'"),
    /protected layout widget/,
  );
  await assert.rejects(
    db.run("DELETE FROM layout_definitions WHERE id = ?", [systemClient.id]),
    /cannot be physically deleted/,
  );

  const audit = { clinicId: 1, accountId: 10, membershipId: 100, reason: "Create role layout" };
  await assert.rejects(
    registry.create(1, {
      objectId: clientObject.id, ownerMembershipId: 100, name: "Missing protected",
      scope: "role", roleId: 1000,
      tabs: [{ code: "overview", label: "Обзор", widgets: [] }],
    }, audit),
    /protected widget: identity/,
  );
  await assert.rejects(
    registry.create(1, {
      objectId: clientObject.id, ownerMembershipId: 100, name: "Cross tenant",
      scope: "role", roleId: 2000,
      tabs: [{ code: "overview", label: "Обзор", widgets: [
        { code: "identity", type: "fields", title: "Клиент", fieldCodes: ["full_name"] },
      ] }],
    }, audit),
    /target belongs to another clinic/,
  );
  const custom = await registry.create(1, {
    objectId: clientObject.id, ownerMembershipId: 100, name: "Для врачей",
    scope: "role", roleId: 1000, position: 1,
    tabs: [{ code: "overview", label: "Обзор", widgets: [
      { code: "identity", type: "fields", title: "Клиент", fieldCodes: ["full_name", "status"] },
      { code: "notes", type: "notes", title: "Заметки", fieldCodes: [] },
    ] }],
  }, audit);
  assert.equal(custom.status, "draft");
  assert.equal(custom.scope, "role");
  assert.equal(custom.tabs[0].widgets.length, 2);
  await assert.rejects(
    db.run("UPDATE layout_definitions SET target_role_id = 2000 WHERE id = ?", [custom.id]),
    /target belongs to another clinic/,
  );
  const updated = await registry.update(1, custom.id, {
    name: "Карточка для врачей",
    tabs: [{ code: "overview", label: "Основное", widgets: [
      { code: "identity", type: "fields", title: "Клиент", fieldCodes: ["full_name", "status"] },
      { code: "attachments", type: "attachments", title: "Файлы", fieldCodes: [] },
    ] }],
  }, { ...audit, reason: "Update role layout" });
  assert.equal(updated.version, 2);
  assert.equal(updated.name, "Карточка для врачей");
  const published = await registry.setStatus(1, custom.id, "published", {
    ...audit, reason: "Publish role layout",
  });
  assert.equal(published.status, "published");
  assert.equal((await registry.effective(1, "client", { roleId: 1000 })).id, custom.id);
  assert.equal((await registry.effective(1, "client", { roleId: 9999 })).id, systemClient.id);
  await assert.rejects(
    registry.setStatus(1, custom.id, "draft", { ...audit, reason: "Reject direct published edit transition" }),
    /status transition published -> draft is not allowed/,
  );
  await assert.rejects(
    registry.update(1, custom.id, { name: "Published edit" }, audit),
    /only draft layout/,
  );
  const audits = await db.all(
    "SELECT action FROM audit_log WHERE clinic_id = 1 AND entity_type = 'metadata_layout_definition' ORDER BY id",
  );
  assert.ok(audits.some((row) => row.action === "create"));
  assert.ok(audits.some((row) => row.action === "update"));
  const changes = await db.get(
    "SELECT COUNT(*) AS count FROM metadata_change_log WHERE clinic_id = 1 AND entity_type = 'layout'",
  );
  assert.ok(changes.count >= 6);
  console.log(JSON.stringify({ ok: true, checks: 29 }));
} finally {
  await db.close();
}
