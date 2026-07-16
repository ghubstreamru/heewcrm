import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  createFieldDefinitionRegistry,
  initializeFieldDefinitions,
  initializeSystemFieldDefinitions,
  installSystemFieldDefinitions,
  SYSTEM_FIELD_MANIFEST,
  SYSTEM_FIELD_MANIFEST_VERSION,
} from "../src-server/metadata/field-definitions.js";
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
  await initializeFieldDefinitions(db);
  await initializeFieldDefinitions(db);
  await initializeSystemObjectDefinitions(db);
  await initializeSystemFieldDefinitions(db);
  await initializeSystemFieldDefinitions(db);

  const objectRegistry = createObjectDefinitionRegistry(db);
  const fieldRegistry = createFieldDefinitionRegistry(db);
  const clinicOneClient = await objectRegistry.getByCode(1, "client");
  const clinicTwoClient = await objectRegistry.getByCode(2, "client");
  const clinicOnePet = await objectRegistry.getByCode(1, "pet");

  assert.equal(SYSTEM_FIELD_MANIFEST_VERSION, 1);
  assert.ok(SYSTEM_FIELD_MANIFEST.length > SYSTEM_OBJECT_MANIFEST.length);
  assert.equal(
    await db.get("SELECT COUNT(*) AS count FROM field_definitions WHERE clinic_id = 1")
      .then((row) => row.count),
    SYSTEM_FIELD_MANIFEST.length,
  );
  assert.equal(
    await db.get("SELECT COUNT(*) AS count FROM field_definitions WHERE clinic_id = 2")
      .then((row) => row.count),
    SYSTEM_FIELD_MANIFEST.length,
  );

  const clientFields = await fieldRegistry.listByObject(1, clinicOneClient.id);
  const expectedClientCodes = SYSTEM_FIELD_MANIFEST
    .filter((field) => field.objectCode === "client")
    .map((field) => field.code)
    .sort();
  assert.deepEqual(
    clientFields.map((field) => field.code).sort(),
    expectedClientCodes,
  );
  assert.ok(
    clientFields.every(
      (field) => field.source === "system" && field.isProtected === true,
    ),
  );
  assert.ok(Object.isFrozen(clientFields));

  const clinicOneFullName = await fieldRegistry.getByCode(
    1,
    clinicOneClient.id,
    "full_name",
  );
  const clinicTwoFullName = await fieldRegistry.getByCode(
    2,
    clinicTwoClient.id,
    "full_name",
  );
  assert.notEqual(clinicOneFullName.id, clinicTwoFullName.id);
  assert.equal(await fieldRegistry.getById(2, clinicOneFullName.id), null);
  assert.equal(clinicOneFullName.dataType, "text");
  assert.ok(Object.isFrozen(clinicOneFullName.defaultConfig));

  const baseVersion = SYSTEM_OBJECT_MANIFEST.length + SYSTEM_FIELD_MANIFEST.length;
  assert.equal(await objectRegistry.getSchemaVersion(1), baseVersion);
  assert.equal(await objectRegistry.getSchemaVersion(2), baseVersion);

  const favoriteColor = await fieldRegistry.create(1, {
    objectDefinitionId: clinicOneClient.id,
    code: "favorite_color",
    label: "Любимый цвет",
    description: "Пользовательское поле клиента.",
    dataType: "text",
    source: "manual",
    cardinality: "one",
    defaultConfig: { kind: "constant", value: "" },
    validation: { maxLength: 120 },
  });
  assert.equal(favoriteColor.isProtected, false);
  assert.equal(favoriteColor.objectDefinitionId, clinicOneClient.id);
  assert.deepEqual(favoriteColor.validation, { minLength: 0, maxLength: 120 });
  assert.ok(Object.isFrozen(favoriteColor.validation));
  assert.equal(await objectRegistry.getSchemaVersion(1), baseVersion + 1);

  const patientTags = await fieldRegistry.create(1, {
    objectDefinitionId: clinicOneClient.id,
    code: "patient_tags",
    label: "Метки пациентов",
    dataType: "multi_select",
    source: "manual",
    validation: {
      options: [
        { code: "cat", label: "Кошки" },
        { code: "dog", label: "Собаки" },
      ],
    },
    defaultConfig: { kind: "constant", value: ["cat"] },
  });
  assert.equal(patientTags.cardinality, "many");
  assert.deepEqual(patientTags.defaultConfig.value, ["cat"]);
  assert.deepEqual(
    patientTags.validation.options.map((option) => option.code),
    ["cat", "dog"],
  );

  const sameCodeOnPet = await fieldRegistry.create(1, {
    objectDefinitionId: clinicOnePet.id,
    code: "favorite_color",
    label: "Любимый цвет",
    dataType: "text",
    source: "manual",
  });
  assert.notEqual(sameCodeOnPet.id, favoriteColor.id);
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "favorite_color",
      label: "Дубликат",
      dataType: "text",
      source: "manual",
    }),
    /UNIQUE constraint failed/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicTwoClient.id,
      code: "tenant_leak",
      label: "Утечка",
      dataType: "text",
      source: "manual",
    }),
    /owner object definition was not found/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "computed",
      label: "Вычисляемое",
      dataType: "text",
      source: "formula",
    }),
    /formula_engine/,
  );
  const emergencyPhone = await fieldRegistry.create(1, {
    objectDefinitionId: clinicOneClient.id,
    code: "emergency_phone",
    label: "Экстренный телефон",
    dataType: "phone",
    source: "manual",
    defaultConfig: { kind: "constant", value: "+7 (999) 123-45-67" },
  });
  assert.equal(emergencyPhone.defaultConfig.value, "+79991234567");
  const attachments = await fieldRegistry.create(1, {
    objectDefinitionId: clinicOneClient.id,
    code: "attachments",
    label: "Вложения",
    dataType: "file",
    source: "manual",
    cardinality: "many",
  });
  assert.equal(attachments.cardinality, "many");
  const responsibleActor = await fieldRegistry.create(1, {
    objectDefinitionId: clinicOneClient.id,
    code: "responsible_actor",
    label: "Ответственный",
    dataType: "actor",
    source: "manual",
  });
  assert.equal(responsibleActor.dataType, "actor");
  for (const invalidSource of ["dictionary", "relation", "formula", "rollup"]) {
    await assert.rejects(
      db.run(
        "UPDATE field_definitions SET value_source = ? WHERE id = ?",
        [invalidSource, favoriteColor.id],
      ),
      /field definition source contract is invalid/,
    );
  }
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "manual_relation",
      label: "Неверная relation",
      dataType: "relation",
      source: "manual",
    }),
    /relation definition engine/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "bad_config",
      label: "Неверная конфигурация",
      dataType: "text",
      source: "manual",
      validation: [],
    }),
    /validation must be an object/,
  );

  const renamed = await fieldRegistry.updatePresentation(1, favoriteColor.id, {
    label: "Предпочитаемый цвет",
    description: "Изменяемая презентация поля.",
  });
  assert.equal(renamed.code, "favorite_color");
  assert.equal(renamed.label, "Предпочитаемый цвет");
  assert.equal(await fieldRegistry.updatePresentation(2, favoriteColor.id, {
    label: "Leak",
    description: "",
  }), null);

  await db.run("UPDATE field_definitions SET label = 'Прямое изменение' WHERE id = ?", [
    favoriteColor.id,
  ]);
  assert.equal(
    (await fieldRegistry.getById(1, favoriteColor.id)).label,
    "Предпочитаемый цвет",
  );
  fieldRegistry.invalidate(1);
  assert.equal(
    (await fieldRegistry.getById(1, favoriteColor.id)).label,
    "Прямое изменение",
  );
  fieldRegistry.invalidateAll();

  await assert.rejects(
    db.run("UPDATE field_definitions SET status = 'deactivated' WHERE id = ?", [
      clinicOneFullName.id,
    ]),
    /protected field definition/,
  );
  await assert.rejects(
    db.run("UPDATE field_definitions SET is_protected = 0 WHERE id = ?", [
      clinicOneFullName.id,
    ]),
    /protected field definition/,
  );
  await assert.rejects(
    db.run("UPDATE field_definitions SET data_type = 'long_text' WHERE id = ?", [
      clinicOneFullName.id,
    ]),
    /protected field definition/,
  );
  await assert.rejects(
    db.run("UPDATE field_definitions SET object_definition_id = ? WHERE id = ?", [
      clinicOnePet.id,
      favoriteColor.id,
    ]),
    /owner and code are immutable/,
  );
  await assert.rejects(
    db.run("UPDATE field_definitions SET code = 'renamed_code' WHERE id = ?", [
      favoriteColor.id,
    ]),
    /owner and code are immutable/,
  );
  await assert.rejects(
    db.run("DELETE FROM field_definitions WHERE id = ?", [clinicOneFullName.id]),
    /protected field definition/,
  );

  const versionBeforeNoopInstall = await objectRegistry.getSchemaVersion(1);
  await installSystemFieldDefinitions(db, 1);
  assert.equal(await objectRegistry.getSchemaVersion(1), versionBeforeNoopInstall);

  await db.run("INSERT INTO clinics (id, name) VALUES (3, 'Clinic C')");
  await installSystemObjectDefinitions(db, 3);
  await installSystemFieldDefinitions(db, 3);
  assert.equal(
    await db.get("SELECT COUNT(*) AS count FROM field_definitions WHERE clinic_id = 3")
      .then((row) => row.count),
    SYSTEM_FIELD_MANIFEST.length,
  );

  const fieldChanges = (await objectRegistry.listChanges(1, { limit: 200 }))
    .filter((change) => change.entityType === "field");
  assert.ok(fieldChanges.length >= SYSTEM_FIELD_MANIFEST.length + 4);
  assert.equal(fieldChanges.at(-1).entityCode, "favorite_color");
  assert.equal(fieldChanges.at(-1).snapshot.label, "Прямое изменение");
  assert.equal(fieldChanges.at(-1).snapshot.ownerObjectId, clinicOneClient.id);

  const foreignKeys = await db.all("PRAGMA foreign_key_list(field_definitions)");
  assert.equal(
    foreignKeys.filter((key) => key.table === "object_definitions").length,
    2,
  );
  const indexes = await db.all("PRAGMA index_list(field_definitions)");
  assert.ok(
    indexes.some((index) => index.name === "idx_field_definitions_registry"),
  );

  console.log(JSON.stringify({ ok: true, checks: 53 }));
} finally {
  await db.close();
}
