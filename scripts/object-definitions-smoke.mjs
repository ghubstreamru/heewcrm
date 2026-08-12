import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  createObjectDefinitionRegistry,
  initializeObjectDefinitions,
  initializeSystemObjectDefinitions,
  installSystemObjectDefinitions,
  SYSTEM_CRITICAL_FIELD_MANIFEST,
  SYSTEM_OBJECT_MANIFEST,
  SYSTEM_OBJECT_MANIFEST_VERSION,
} from "../src-server/metadata/object-definitions.js";
import { initializeMetadataSecurityAudit } from "../src-server/metadata/security-audit.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });

try {
  await db.exec("PRAGMA foreign_keys = ON");
  await db.exec(`
    CREATE TABLE clinics (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO clinics (id, name) VALUES (1, 'Clinic A'), (2, 'Clinic B');
    CREATE TABLE object_definitions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      definition_type TEXT NOT NULL CHECK(definition_type IN ('system', 'custom')),
      code TEXT NOT NULL,
      singular_label TEXT NOT NULL,
      plural_label TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'deactivated', 'destroyed')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, code),
      UNIQUE(clinic_id, id),
      CHECK(length(code) BETWEEN 2 AND 63),
      CHECK(length(singular_label) BETWEEN 1 AND 120),
      CHECK(length(plural_label) BETWEEN 1 AND 120),
      CHECK(length(icon) <= 120),
      CHECK(length(description) <= 2000)
    );
    CREATE TABLE audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER,
      account_id INTEGER,
      membership_id INTEGER,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id INTEGER,
      payload TEXT DEFAULT '{}',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE accounts (id INTEGER PRIMARY KEY);
    CREATE TABLE memberships (
      id INTEGER PRIMARY KEY,
      account_id INTEGER NOT NULL,
      clinic_id INTEGER NOT NULL,
      is_banned INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO accounts (id) VALUES (100), (200);
    INSERT INTO memberships (id, account_id, clinic_id) VALUES
      (1000, 100, 1), (2000, 200, 2);
  `);

  await initializeObjectDefinitions(db);
  await initializeMetadataSecurityAudit(db);
  await initializeMetadataSecurityAudit(db);
  await initializeObjectDefinitions(db);
  await initializeSystemObjectDefinitions(db);
  await initializeSystemObjectDefinitions(db);
  const rawRegistry = createObjectDefinitionRegistry(db);
  const auditFor = (clinicId, reason) => ({
    clinicId,
    accountId: clinicId * 100,
    membershipId: clinicId * 1000,
    reason,
  });
  const registry = {
    ...rawRegistry,
    create: (clinicId, input) => rawRegistry.create(
      clinicId,
      input,
      auditFor(clinicId, "Create object"),
    ),
    updatePresentation: (clinicId, id, input) => rawRegistry.updatePresentation(
      clinicId,
      id,
      input,
      auditFor(clinicId, "Update object presentation"),
    ),
  };
  await assert.rejects(
    rawRegistry.create(1, {
      type: "custom",
      apiName: "missing_audit",
      singularLabel: "Missing audit",
      pluralLabel: "Missing audits",
    }),
    /audit context is required/,
  );

  const clinicOneObjects = await registry.list(1);
  const clinicTwoObjects = await registry.list(2);
  assert.equal(clinicOneObjects.length, SYSTEM_OBJECT_MANIFEST.length);
  assert.equal(clinicTwoObjects.length, SYSTEM_OBJECT_MANIFEST.length);
  assert.deepEqual(
    clinicOneObjects.map((item) => item.code).sort(),
    SYSTEM_OBJECT_MANIFEST.map((item) => item.code).sort(),
  );
  assert.ok(clinicOneObjects.every((item) => item.type === "system"));
  assert.ok(clinicOneObjects.every((item) => item.isProtected === true));
  assert.equal(SYSTEM_OBJECT_MANIFEST_VERSION, 3);
  assert.deepEqual(
    Object.keys(SYSTEM_CRITICAL_FIELD_MANIFEST).sort(),
    SYSTEM_OBJECT_MANIFEST.map((item) => item.code).sort(),
  );
  assert.ok(
    Object.values(SYSTEM_CRITICAL_FIELD_MANIFEST).every(
      (fieldCodes) =>
        Object.isFrozen(fieldCodes) &&
        fieldCodes.includes("id") &&
        fieldCodes.includes("clinic_id"),
    ),
  );
  assert.equal(await registry.getSchemaVersion(1), SYSTEM_OBJECT_MANIFEST.length);
  assert.equal(await registry.getSchemaVersion(2), SYSTEM_OBJECT_MANIFEST.length);

  const clinicOneClient = await registry.getByCode(1, "client");
  const clinicTwoClient = await registry.getByCode(2, "client");
  assert.notEqual(clinicOneClient.id, clinicTwoClient.id);
  assert.equal(clinicOneClient.singularLabel, "Клиент");
  assert.equal(clinicTwoClient.singularLabel, "Клиент");
  assert.equal(await registry.getById(2, clinicOneClient.id), null);

  const customObject = await registry.create(1, {
    type: "custom",
    apiName: "lab_result",
    singularLabel: "Результат анализа",
    pluralLabel: "Результаты анализов",
  });
  assert.equal(customObject.apiName, "lab_result");
  assert.equal(customObject.code, customObject.apiName);
  assert.equal(customObject.isProtected, false);
  const createAudit = await db.get(
    `SELECT * FROM audit_log
     WHERE clinic_id = 1 AND entity_type = 'metadata_object_definition'
       AND entity_id = ? AND action = 'create'`,
    [customObject.id],
  );
  assert.equal(createAudit.account_id, 100);
  assert.equal(createAudit.membership_id, 1000);
  assert.equal(JSON.parse(createAudit.payload).after.apiName, "lab_result");
  assert.equal(JSON.parse(createAudit.payload).before, null);
  const otherTenantCustomObject = await registry.create(2, {
    type: "custom",
    apiName: "lab_result",
    singularLabel: "Результат анализа",
    pluralLabel: "Результаты анализов",
  });
  assert.notEqual(otherTenantCustomObject.id, customObject.id);
  assert.equal(
    await registry.getSchemaVersion(1),
    SYSTEM_OBJECT_MANIFEST.length + 1,
  );

  const renamed = await registry.updatePresentation(1, customObject.id, {
    singularLabel: "Лабораторный результат",
    pluralLabel: "Лабораторные результаты",
    icon: "contact",
    description: "Изменяемая презентация",
  });
  assert.equal(renamed.code, "lab_result");
  assert.equal(renamed.singularLabel, "Лабораторный результат");
  assert.ok(Object.isFrozen(renamed));
  const updateAudit = await db.get(
    `SELECT payload FROM audit_log
     WHERE clinic_id = 1 AND entity_type = 'metadata_object_definition'
       AND entity_id = ? AND action = 'update' ORDER BY id DESC LIMIT 1`,
    [customObject.id],
  );
  assert.equal(JSON.parse(updateAudit.payload).before.apiName, "lab_result");
  assert.equal(
    JSON.parse(updateAudit.payload).after.singularLabel,
    renamed.singularLabel,
  );
  assert.equal(
    await db.get("SELECT COUNT(*) AS count FROM audit_log WHERE clinic_id = 2")
      .then((row) => row.count),
    1,
  );
  await assert.rejects(
    db.run("UPDATE audit_log SET action = 'update' WHERE id = ?", [createAudit.id]),
    /append-only/,
  );
  await assert.rejects(
    db.run("DELETE FROM audit_log WHERE id = ?", [createAudit.id]),
    /append-only/,
  );
  assert.equal(
    await registry.getSchemaVersion(1),
    SYSTEM_OBJECT_MANIFEST.length + 2,
  );
  await db.run(
    "UPDATE object_definitions SET plural_label = 'Изменено напрямую' WHERE id = ?",
    [customObject.id],
  );
  assert.equal(
    (await registry.getByCode(1, "lab_result")).pluralLabel,
    "Лабораторные результаты",
  );
  registry.invalidate(1);
  assert.equal(
    (await registry.getByCode(1, "lab_result")).pluralLabel,
    "Изменено напрямую",
  );
  const restoredPresentation = await registry.updatePresentation(
    1,
    customObject.id,
    {
      singularLabel: "Лабораторный результат",
      pluralLabel: "Лабораторные результаты",
      icon: "contact",
      description: "Изменяемая презентация",
    },
  );
  assert.equal(restoredPresentation.pluralLabel, "Лабораторные результаты");
  registry.invalidateAll();
  assert.equal((await registry.getByCode(1, "lab_result")).id, customObject.id);
  assert.equal(await registry.updatePresentation(2, customObject.id, {
    singularLabel: "Leak",
    pluralLabel: "Leaks",
  }), null);

  await assert.rejects(
    registry.create(1, {
      type: "custom",
      code: "client",
      singularLabel: "Duplicate",
      pluralLabel: "Duplicates",
    }),
    /apiName already exists: client/,
  );
  await assert.rejects(
    registry.create(1, {
      type: "custom",
      apiName: "metadata",
      singularLabel: "Metadata",
      pluralLabel: "Metadata",
    }),
    /apiName is reserved: metadata/,
  );
  await assert.rejects(
    registry.create(1, {
      type: "custom",
      code: "lab_note",
      apiName: "lab_result",
      singularLabel: "Конфликт",
      pluralLabel: "Конфликты",
    }),
    /code and apiName must match/,
  );
  await assert.rejects(
    db.run(
      `INSERT INTO object_definitions
       (id, clinic_id, definition_type, code, singular_label, plural_label)
       VALUES ('00000000-0000-4000-8000-000000000001', 1, 'custom',
               'schema', 'Schema', 'Schemas')`,
    ),
    /custom object API name is reserved/,
  );

  await db.run("INSERT INTO clinics (id, name) VALUES (3, 'Clinic C')");
  await installSystemObjectDefinitions(db, 3);
  assert.equal((await registry.list(3)).length, SYSTEM_OBJECT_MANIFEST.length);
  assert.equal(await registry.getSchemaVersion(3), SYSTEM_OBJECT_MANIFEST.length);
  await assert.rejects(
    registry.create(1, {
      type: "unsupported",
      code: "invalid-code",
      singularLabel: "Invalid",
      pluralLabel: "Invalid",
    }),
    /type must be one of/,
  );
  await assert.rejects(
    db.run("UPDATE object_definitions SET code = ? WHERE id = ?", [
      "renamed_client",
      customObject.id,
    ]),
    /immutable/,
  );
  await assert.rejects(
    db.run("UPDATE object_definitions SET is_protected = 0 WHERE id = ?", [
      clinicOneClient.id,
    ]),
    /protected object definition/,
  );
  await assert.rejects(
    db.run("UPDATE object_definitions SET status = 'deactivated' WHERE id = ?", [
      clinicOneClient.id,
    ]),
    /protected object definition/,
  );
  await assert.rejects(
    db.run("UPDATE object_definitions SET status = 'destroyed' WHERE id = ?", [
      clinicOneClient.id,
    ]),
    /protected object definition/,
  );
  await assert.rejects(
    db.run("UPDATE object_definitions SET definition_type = 'custom' WHERE id = ?", [
      clinicOneClient.id,
    ]),
    /type is immutable/,
  );
  await assert.rejects(
    db.run("DELETE FROM object_definitions WHERE id = ?", [clinicOneClient.id]),
    /protected object definition/,
  );

  const versionBeforeNoopInstall = await registry.getSchemaVersion(1);
  await installSystemObjectDefinitions(db, 1);
  assert.equal(await registry.getSchemaVersion(1), versionBeforeNoopInstall);

  const changes = await registry.listChanges(1);
  assert.equal(changes.length, versionBeforeNoopInstall);
  assert.deepEqual(
    changes.map((change) => change.schemaVersion),
    Array.from({ length: versionBeforeNoopInstall }, (_, index) => index + 1),
  );
  assert.ok(changes.every((change) => change.entityType === "object"));
  assert.equal(changes.at(-1).entityCode, "lab_result");
  assert.equal(changes.at(-1).snapshot.singularLabel, "Лабораторный результат");
  assert.equal(
    (await registry.listChanges(2)).length,
    SYSTEM_OBJECT_MANIFEST.length + 1,
  );
  await assert.rejects(
    db.run("UPDATE metadata_change_log SET action = 'delete' WHERE clinic_id = 1"),
    /append-only/,
  );
  await assert.rejects(
    db.run("DELETE FROM metadata_change_log WHERE clinic_id = 1"),
    /append-only/,
  );
  await assert.rejects(
    db.run("UPDATE object_definitions SET clinic_id = ? WHERE id = ?", [
      2,
      customObject.id,
    ]),
    /immutable/,
  );

  const table = await db.get(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'object_definitions'",
  );
  const indexes = await db.all("PRAGMA index_list(object_definitions)");
  assert.match(table.sql, /clinic_id INTEGER NOT NULL/);
  const columns = await db.all("PRAGMA table_info(object_definitions)");
  assert.ok(columns.some((column) => column.name === "is_protected"));
  assert.ok(indexes.some((index) => index.name === "idx_object_definitions_registry"));

  console.log(JSON.stringify({ ok: true, checks: 58 }));
} finally {
  await db.close();
}
