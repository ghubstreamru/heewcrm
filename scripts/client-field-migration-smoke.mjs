import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  initializeObjectDefinitions,
  initializeSystemObjectDefinitions,
} from "../src-server/metadata/object-definitions.js";
import {
  initializeFieldDefinitions,
  initializeSystemFieldDefinitions,
} from "../src-server/metadata/field-definitions.js";
import { initializeMetadataSecurityAudit } from "../src-server/metadata/security-audit.js";
import {
  backfillClientCustomFields,
  contractLegacyClientFieldWritePath,
  createMigratedClientField,
  destroyMigratedClientField,
  getMigratedClientValues,
  initializeClientFieldMigration,
  listMigratedClientFields,
  markClientFieldMigrationSwitched,
  reconcileClientCustomFields,
  updateMigratedClientField,
  validateMigratedClientValues,
  writeMigratedClientValues,
} from "../src-server/metadata/client-field-migration.js";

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
    CREATE TABLE clients (
      id INTEGER PRIMARY KEY, clinic_id INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active'
    );
    CREATE TABLE client_custom_fields (
      id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL, name TEXT NOT NULL,
      field_type TEXT NOT NULL, options_json TEXT NOT NULL DEFAULT '[]',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE client_custom_field_values (
      clinic_id INTEGER NOT NULL, client_id INTEGER NOT NULL, field_id INTEGER NOT NULL,
      value_text TEXT NOT NULL DEFAULT '', updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(client_id, field_id)
    );
    INSERT INTO clinics (id, name) VALUES (1, 'A'), (2, 'B');
    INSERT INTO accounts (id) VALUES (10), (20);
    INSERT INTO memberships (id, account_id, clinic_id) VALUES (100, 10, 1), (200, 20, 2);
    INSERT INTO clients (id, clinic_id) VALUES (1, 1), (2, 2);
    INSERT INTO client_custom_fields (id, clinic_id, name, field_type, options_json) VALUES
      (1, 1, 'Комментарий', 'text', '[]'),
      (2, 1, 'Баланс', 'number', '[]'),
      (3, 1, 'Согласие', 'boolean', '[]'),
      (4, 1, 'Дата', 'date', '[]'),
      (5, 1, 'Сегмент', 'select', '["Стандарт","Премиум"]'),
      (6, 2, 'Чужое поле', 'text', '[]');
    INSERT INTO client_custom_field_values (clinic_id, client_id, field_id, value_text) VALUES
      (1, 1, 1, 'Текст'), (1, 1, 2, '12.5'), (1, 1, 3, '1'),
      (1, 1, 4, '2026-07-16'), (1, 1, 5, 'Премиум'), (2, 2, 6, 'Изолировано');
  `);
  await initializeObjectDefinitions(db);
  await initializeFieldDefinitions(db);
  await initializeSystemObjectDefinitions(db);
  await initializeSystemFieldDefinitions(db);
  await initializeMetadataSecurityAudit(db);
  await initializeClientFieldMigration(db);
  await initializeClientFieldMigration(db);

  const report = await backfillClientCustomFields(db, 1);
  assert.equal(report.isMatch, true, JSON.stringify(report));
  assert.equal(report.definitionCount, 5);
  assert.equal(report.valueCount, 5);
  assert.equal(report.orphanCount, 0);
  const values = await getMigratedClientValues(db, 1, 1);
  assert.deepEqual(values, {
    "1": "Текст", "2": "12.5", "3": "1", "4": "2026-07-16", "5": "Премиум",
  });
  assert.deepEqual(await getMigratedClientValues(db, 2, 1), {});
  const mappings = await db.get(
    "SELECT COUNT(*) AS count FROM client_field_definition_mappings WHERE clinic_id = 1",
  );
  assert.equal(mappings.count, 5);

  const audit = { clinicId: 1, accountId: 10, membershipId: 100, reason: "Legacy compatibility update" };
  await db.run(
    "UPDATE client_custom_fields SET name = 'Категория', options_json = '[\"Премиум\",\"VIP\"]' WHERE id = 5",
  );
  const updatedReport = await backfillClientCustomFields(db, 1, { auditContext: audit });
  assert.equal(updatedReport.isMatch, true);
  assert.equal((await getMigratedClientValues(db, 1, 1))["5"], "Премиум");
  const selectDefinition = await db.get(
    `SELECT f.validation_json AS validationJson FROM field_definitions f
     JOIN client_field_definition_mappings m ON m.field_definition_id = f.id
     WHERE m.legacy_field_id = 5`,
  );
  const options = JSON.parse(selectDefinition.validationJson).options;
  assert.equal(options.find((item) => item.label === "Стандарт").status, "deactivated");
  assert.equal(options.find((item) => item.label === "Премиум").code, "option_2");

  const created = await createMigratedClientField(
    db,
    1,
    { name: "Новый список", fieldType: "select", options: ["A", "B"] },
    { ...audit, reason: "Metadata write create" },
  );
  assert.ok(created.id > 6);
  await validateMigratedClientValues(db, 1, { [created.id]: "B" });
  await writeMigratedClientValues(db, 1, 1, { [created.id]: "B" });
  assert.equal((await getMigratedClientValues(db, 1, 1))[String(created.id)], "B");
  assert.equal((await reconcileClientCustomFields(db, 1)).isMatch, true);
  const updated = await updateMigratedClientField(
    db,
    1,
    created.id,
    { name: "Новый список 2", options: ["B", "C"] },
    { ...audit, reason: "Metadata write update" },
  );
  assert.equal(updated.name, "Новый список 2");
  assert.equal((await getMigratedClientValues(db, 1, 1))[String(created.id)], "B");
  await assert.rejects(
    validateMigratedClientValues(db, 1, { [created.id]: "A" }),
    /Недопустимое значение/,
  );
  const destroyed = await destroyMigratedClientField(
    db,
    1,
    created.id,
    { ...audit, reason: "Metadata write destroy" },
  );
  assert.equal(destroyed.valuesRemoved, 1);
  assert.equal((await listMigratedClientFields(db, 1)).some((item) => item.id === created.id), false);
  assert.equal(
    await db.get(
      `SELECT COUNT(*) AS count FROM client_metadata_field_values v
       JOIN client_field_definition_mappings m ON m.field_definition_id = v.field_definition_id
       WHERE m.legacy_field_id = ?`,
      [created.id],
    ).then((row) => row.count),
    1,
  );
  const finalReport = await reconcileClientCustomFields(db, 1, { persist: true });
  assert.equal(finalReport.isMatch, true);
  assert.equal(
    await db.get("SELECT COUNT(*) AS count FROM audit_log WHERE entity_type = 'metadata_field_definition'")
      .then((row) => row.count >= 4),
    true,
  );
  const auditPayloads = await db.all(
    "SELECT payload FROM audit_log WHERE entity_type = 'metadata_field_definition'",
  );
  assert.equal(auditPayloads.some((item) => item.payload.includes("Текст")), false);
  await markClientFieldMigrationSwitched(db, 1);
  await assert.rejects(
    contractLegacyClientFieldWritePath(db, 1, {
      auditContext: { ...audit, reason: "Contract" },
      backupVerified: true,
    }),
    /period has not elapsed/,
  );
  await db.run(
    "UPDATE client_field_migration_states SET switched_at = datetime('now', '-15 days') WHERE clinic_id = 1",
  );
  await assert.rejects(
    contractLegacyClientFieldWritePath(db, 1, {
      auditContext: { ...audit, reason: "Contract" },
    }),
    /verified backup/,
  );
  const contracted = await contractLegacyClientFieldWritePath(db, 1, {
    auditContext: { ...audit, reason: "Verified compatibility contract" },
    backupVerified: true,
  });
  assert.equal(contracted.phase, "contracted");
  assert.equal(await db.get("SELECT COUNT(*) AS count FROM client_custom_fields WHERE clinic_id = 1").then((row) => row.count), 0);
  assert.equal((await getMigratedClientValues(db, 1, 1))["1"], "Текст");
  console.log(JSON.stringify({ ok: true, checks: 30 }));
} finally {
  await db.close();
}
