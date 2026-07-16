import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  createObjectDefinitionRegistry,
  initializeObjectDefinitions,
  initializeSystemObjectDefinitions,
  installSystemObjectDefinitions,
  SYSTEM_OBJECT_MANIFEST,
} from "../src-server/metadata/object-definitions.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });

try {
  await db.exec("PRAGMA foreign_keys = ON");
  await db.exec(`
    CREATE TABLE clinics (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO clinics (id, name) VALUES (1, 'Clinic A'), (2, 'Clinic B');
  `);

  await initializeObjectDefinitions(db);
  await initializeObjectDefinitions(db);
  await initializeSystemObjectDefinitions(db);
  await initializeSystemObjectDefinitions(db);
  const registry = createObjectDefinitionRegistry(db);

  const clinicOneObjects = await registry.list(1);
  const clinicTwoObjects = await registry.list(2);
  assert.equal(clinicOneObjects.length, SYSTEM_OBJECT_MANIFEST.length);
  assert.equal(clinicTwoObjects.length, SYSTEM_OBJECT_MANIFEST.length);
  assert.deepEqual(
    clinicOneObjects.map((item) => item.code).sort(),
    SYSTEM_OBJECT_MANIFEST.map((item) => item.code).sort(),
  );
  assert.ok(clinicOneObjects.every((item) => item.type === "system"));

  const clinicOneClient = await registry.getByCode(1, "client");
  const clinicTwoClient = await registry.getByCode(2, "client");
  assert.notEqual(clinicOneClient.id, clinicTwoClient.id);
  assert.equal(clinicOneClient.singularLabel, "Клиент");
  assert.equal(clinicTwoClient.singularLabel, "Клиент");
  assert.equal(await registry.getById(2, clinicOneClient.id), null);

  const customObject = await registry.create(1, {
    type: "custom",
    code: "lab_result",
    singularLabel: "Результат анализа",
    pluralLabel: "Результаты анализов",
  });

  const renamed = await registry.updatePresentation(1, customObject.id, {
    singularLabel: "Лабораторный результат",
    pluralLabel: "Лабораторные результаты",
    icon: "contact",
    description: "Изменяемая презентация",
  });
  assert.equal(renamed.code, "lab_result");
  assert.equal(renamed.singularLabel, "Лабораторный результат");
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
    /UNIQUE constraint failed/,
  );

  await db.run("INSERT INTO clinics (id, name) VALUES (3, 'Clinic C')");
  await installSystemObjectDefinitions(db, 3);
  assert.equal((await registry.list(3)).length, SYSTEM_OBJECT_MANIFEST.length);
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
  assert.ok(indexes.some((index) => index.name === "idx_object_definitions_registry"));

  console.log(JSON.stringify({ ok: true, checks: 19 }));
} finally {
  await db.close();
}
