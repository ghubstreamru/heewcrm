import assert from "node:assert/strict";
import { open } from "sqlite";
import sqlite3 from "sqlite3";
import {
  createFieldDefinitionRegistry,
  initializeFieldDefinitions,
  initializeSystemFieldDefinitions,
  installSystemFieldDefinitions,
  normalizeFieldDefinitionValue,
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
import { initializeMetadataSecurityAudit } from "../src-server/metadata/security-audit.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });

try {
  await db.exec("PRAGMA foreign_keys = ON");
  await db.exec(`
    CREATE TABLE clinics (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    INSERT INTO clinics (id, name) VALUES (1, 'Clinic A'), (2, 'Clinic B');
  `);

  await initializeObjectDefinitions(db);
  await db.exec(`
    CREATE TABLE field_definitions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      object_definition_id TEXT NOT NULL,
      code TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      data_type TEXT NOT NULL,
      value_source TEXT NOT NULL,
      cardinality TEXT NOT NULL DEFAULT 'one',
      default_config_json TEXT NOT NULL DEFAULT '{}',
      validation_json TEXT NOT NULL DEFAULT '{}',
      is_protected INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, object_definition_id, code),
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, object_definition_id)
        REFERENCES object_definitions(clinic_id, id) ON DELETE CASCADE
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
  await initializeFieldDefinitions(db);
  await initializeFieldDefinitions(db);
  await initializeMetadataSecurityAudit(db);
  await initializeSystemObjectDefinitions(db);
  await initializeSystemFieldDefinitions(db);
  await initializeSystemFieldDefinitions(db);

  const objectRegistry = createObjectDefinitionRegistry(db);
  const rawFieldRegistry = createFieldDefinitionRegistry(db, {
    impactInspectors: {
      values: async ({ clinicId, fieldDefinition }) =>
        clinicId === 1 && fieldDefinition.apiName === "disposable_note" ? 7 : 0,
      relations: async ({ fieldDefinition }) =>
        fieldDefinition.apiName === "disposable_note" ? 2 : 0,
      views: async ({ fieldDefinition }) =>
        fieldDefinition.apiName === "disposable_note" ? 1 : 0,
      workflows: async ({ fieldDefinition }) =>
        fieldDefinition.apiName === "disposable_note" ? 3 : 0,
    },
  });
  const auditFor = (clinicId, reason) => ({
    clinicId,
    accountId: clinicId * 100,
    membershipId: clinicId * 1000,
    reason,
  });
  const fieldRegistry = {
    ...rawFieldRegistry,
    create: (clinicId, input) => rawFieldRegistry.create(
      clinicId,
      input,
      auditFor(clinicId, "Create field"),
    ),
    updatePresentation: (clinicId, id, input) => rawFieldRegistry.updatePresentation(
      clinicId,
      id,
      input,
      auditFor(clinicId, "Update field presentation"),
    ),
    deactivate: (clinicId, id) => rawFieldRegistry.deactivate(
      clinicId,
      id,
      auditFor(clinicId, "Deactivate field"),
    ),
    restore: (clinicId, id) => rawFieldRegistry.restore(
      clinicId,
      id,
      auditFor(clinicId, "Restore field"),
    ),
    destroy: (clinicId, id, options = {}) => rawFieldRegistry.destroy(clinicId, id, {
      ...options,
      auditContext: auditFor(clinicId, "Destroy field"),
    }),
  };
  await assert.rejects(
    rawFieldRegistry.create(1, {
      objectDefinitionId: (await objectRegistry.getByCode(1, "client")).id,
      apiName: "missing_audit",
      label: "Missing audit",
      dataType: "text",
      source: "manual",
    }),
    /audit context is required/,
  );
  assert.throws(
    () => createFieldDefinitionRegistry(db, {
      impactInspectors: { unsupported: async () => 0 },
    }),
    /unsupported field impact category/,
  );
  const clinicOneClient = await objectRegistry.getByCode(1, "client");
  const clinicTwoClient = await objectRegistry.getByCode(2, "client");
  const clinicOnePet = await objectRegistry.getByCode(1, "pet");

  assert.equal(SYSTEM_FIELD_MANIFEST_VERSION, 2);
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

  await assert.rejects(
    rawFieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      apiName: "cross_tenant_audit",
      label: "Cross tenant audit",
      dataType: "text",
      source: "manual",
    }, {
      clinicId: 1,
      accountId: 200,
      membershipId: 2000,
      reason: "Forged tenant actor",
    }),
    /actor is not active in this clinic/,
  );
  assert.equal(
    await rawFieldRegistry.getByCode(1, clinicOneClient.id, "cross_tenant_audit"),
    null,
  );
  assert.equal(await objectRegistry.getSchemaVersion(1), baseVersion);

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
  assert.equal(favoriteColor.apiName, "favorite_color");
  assert.equal(favoriteColor.code, favoriteColor.apiName);
  const favoriteColorAudit = await db.get(
    `SELECT * FROM audit_log
     WHERE clinic_id = 1 AND entity_type = 'metadata_field_definition'
       AND entity_id = ? AND action = 'create'`,
    [favoriteColor.id],
  );
  assert.equal(favoriteColorAudit.account_id, 100);
  assert.equal(JSON.parse(favoriteColorAudit.payload).after.apiName, "favorite_color");
  assert.deepEqual(favoriteColor.validation, { minLength: 0, maxLength: 120 });
  assert.ok(Object.isFrozen(favoriteColor.validation));
  assert.equal(await objectRegistry.getSchemaVersion(1), baseVersion + 1);
  assert.equal(await fieldRegistry.deactivate(2, favoriteColor.id), null);
  await assert.rejects(
    fieldRegistry.deactivate(1, clinicOneFullName.id),
    /protected field definition lifecycle cannot be changed/,
  );
  const deactivatedFavoriteColor = await fieldRegistry.deactivate(
    1,
    favoriteColor.id,
  );
  assert.equal(deactivatedFavoriteColor.status, "deactivated");
  assert.equal(deactivatedFavoriteColor.id, favoriteColor.id);
  assert.equal(deactivatedFavoriteColor.apiName, favoriteColor.apiName);
  assert.deepEqual(deactivatedFavoriteColor.validation, favoriteColor.validation);
  assert.ok(
    !(await fieldRegistry.listByObject(1, clinicOneClient.id, {
      statuses: ["active"],
    })).some((field) => field.id === favoriteColor.id),
  );
  await assert.rejects(
    fieldRegistry.deactivate(1, favoriteColor.id),
    /must be active before transition to deactivated/,
  );
  const restoredFavoriteColor = await fieldRegistry.restore(1, favoriteColor.id);
  assert.equal(restoredFavoriteColor.status, "active");
  assert.equal(restoredFavoriteColor.id, favoriteColor.id);
  assert.deepEqual(restoredFavoriteColor.defaultConfig, favoriteColor.defaultConfig);
  assert.ok(
    (await fieldRegistry.listByObject(1, clinicOneClient.id, {
      statuses: ["active"],
    })).some((field) => field.id === favoriteColor.id),
  );
  const lifecycleAudit = await db.all(
    `SELECT action, payload FROM audit_log
     WHERE clinic_id = 1 AND entity_type = 'metadata_field_definition'
       AND entity_id = ? AND action IN ('deactivate', 'restore') ORDER BY id`,
    [favoriteColor.id],
  );
  assert.deepEqual(lifecycleAudit.map((item) => item.action), ["deactivate", "restore"]);
  assert.equal(JSON.parse(lifecycleAudit[0].payload).before.status, "active");
  assert.equal(JSON.parse(lifecycleAudit[1].payload).after.status, "active");
  await assert.rejects(
    fieldRegistry.restore(1, favoriteColor.id),
    /must be deactivated before transition to active/,
  );
  assert.equal(await objectRegistry.getSchemaVersion(1), baseVersion + 3);

  const disposableField = await fieldRegistry.create(1, {
    objectDefinitionId: clinicOneClient.id,
    code: "disposable_note",
    label: "Временная заметка",
    dataType: "text",
    source: "manual",
    defaultConfig: { kind: "constant", value: "Сохранить" },
    validation: { maxLength: 250 },
  });
  assert.equal(await fieldRegistry.destroy(2, disposableField.id), null);
  await assert.rejects(
    fieldRegistry.destroy(1, clinicOneFullName.id),
    /protected field definition cannot be destroyed/,
  );
  await assert.rejects(
    fieldRegistry.destroy(1, disposableField.id),
    /must be deactivated before destroy impact preview/,
  );
  await fieldRegistry.deactivate(1, disposableField.id);
  assert.equal(await fieldRegistry.getDestroyImpact(2, disposableField.id), null);
  await assert.rejects(
    fieldRegistry.getDestroyImpact(1, clinicOneFullName.id),
    /protected field definition cannot be destroyed/,
  );
  const invalidImpactRegistry = createFieldDefinitionRegistry(db, {
    impactInspectors: { values: async () => -1 },
  });
  await assert.rejects(
    invalidImpactRegistry.getDestroyImpact(1, disposableField.id),
    /impact count must be a non-negative safe integer: values/,
  );
  const staleImpact = await fieldRegistry.getDestroyImpact(1, disposableField.id);
  assert.deepEqual(staleImpact.counts, {
    values: 7,
    relations: 2,
    views: 1,
    workflows: 3,
  });
  assert.equal(staleImpact.total, 13);
  assert.equal(staleImpact.canDestroy, true);
  assert.match(staleImpact.confirmationToken, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(staleImpact).sort(), [
    "canDestroy",
    "clinicId",
    "confirmationToken",
    "counts",
    "field",
    "schemaVersion",
    "total",
  ]);
  assert.deepEqual(Object.keys(staleImpact.field).sort(), [
    "apiName",
    "id",
    "label",
    "objectDefinitionId",
    "status",
    "updatedAt",
  ]);
  assert.ok(Object.isFrozen(staleImpact));
  assert.ok(Object.isFrozen(staleImpact.counts));
  await assert.rejects(
    fieldRegistry.destroy(1, disposableField.id),
    /impact report is missing or stale/,
  );
  await fieldRegistry.updatePresentation(1, disposableField.id, {
    label: "Временная заметка после preview",
    description: "Preview должен устареть.",
  });
  await assert.rejects(
    fieldRegistry.destroy(1, disposableField.id, {
      confirmationToken: staleImpact.confirmationToken,
    }),
    /impact report is missing or stale/,
  );
  const freshImpact = await fieldRegistry.getDestroyImpact(1, disposableField.id);
  assert.ok(freshImpact.schemaVersion > staleImpact.schemaVersion);
  assert.equal(freshImpact.field.label, "Временная заметка после preview");
  const destroyedField = await fieldRegistry.destroy(1, disposableField.id, {
    confirmationToken: freshImpact.confirmationToken,
  });
  assert.equal(destroyedField.status, "destroyed");
  const destroyAudit = await db.get(
    `SELECT payload FROM audit_log
     WHERE clinic_id = 1 AND entity_type = 'metadata_field_definition'
       AND entity_id = ? AND action = 'destroy'`,
    [disposableField.id],
  );
  const destroyPayload = JSON.parse(destroyAudit.payload);
  assert.deepEqual(destroyPayload.impact.counts, {
    values: 7,
    relations: 2,
    views: 1,
    workflows: 3,
  });
  assert.equal(destroyPayload.impact.total, 13);
  assert.equal("confirmationToken" in destroyPayload, false);
  assert.equal(
    await db.get(
      "SELECT COUNT(*) AS count FROM audit_log WHERE clinic_id = 2 AND entity_id = ?",
      [disposableField.id],
    ).then((row) => row.count),
    0,
  );
  assert.equal(destroyedField.id, disposableField.id);
  assert.equal(destroyedField.apiName, disposableField.apiName);
  assert.deepEqual(destroyedField.defaultConfig, disposableField.defaultConfig);
  assert.deepEqual(destroyedField.validation, disposableField.validation);
  assert.ok(
    (await fieldRegistry.listByObject(1, clinicOneClient.id, {
      statuses: ["destroyed"],
    })).some((field) => field.id === disposableField.id),
  );
  await assert.rejects(
    fieldRegistry.restore(1, disposableField.id),
    /destroyed field definition is terminal/,
  );
  await assert.rejects(
    fieldRegistry.updatePresentation(1, disposableField.id, {
      label: "Нельзя изменить",
      description: "",
    }),
    /destroyed field definition is terminal/,
  );
  await assert.rejects(
    db.run("DELETE FROM field_definitions WHERE id = ?", [disposableField.id]),
    /cannot be physically deleted/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "disposable_note",
      label: "Повторное имя",
      dataType: "text",
      source: "manual",
    }),
    /apiName already exists: disposable_note/,
  );
  assert.equal(await objectRegistry.getSchemaVersion(1), baseVersion + 7);

  const loyaltyBalance = await fieldRegistry.create(1, {
    objectDefinitionId: clinicOneClient.id,
    code: "loyalty_balance",
    label: "Баланс лояльности",
    dataType: "money",
    source: "manual",
    isRequired: true,
    isUnique: true,
    validation: { scale: 2, minimum: "0", maximum: "1000000" },
  });
  assert.equal(loyaltyBalance.isRequired, true);
  assert.equal(loyaltyBalance.isUnique, true);
  assert.deepEqual(loyaltyBalance.validation, {
    scale: 2,
    minimum: "0",
    maximum: "1000000",
  });
  assert.equal(
    await normalizeFieldDefinitionValue(loyaltyBalance, "1250.50"),
    "1250.5",
  );
  await assert.rejects(
    normalizeFieldDefinitionValue(loyaltyBalance, null),
    /cannot be null/,
  );
  await assert.rejects(
    normalizeFieldDefinitionValue(
      { ...favoriteColor, isRequired: true },
      "",
    ),
    /value is required/,
  );
  await assert.rejects(
    normalizeFieldDefinitionValue(loyaltyBalance, "1000000.01"),
    /cannot exceed 1000000/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "unique_tags",
      label: "Уникальные метки",
      dataType: "multi_select",
      source: "manual",
      isUnique: true,
      validation: { options: [{ code: "vip", label: "VIP" }] },
    }),
    /unique fields must use cardinality one/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "required_null",
      label: "Обязательное с null",
      dataType: "text",
      source: "manual",
      isRequired: true,
      defaultConfig: { kind: "constant", value: null },
    }),
    /required fields cannot use an empty constant default/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "born_archived",
      label: "Сразу в архиве",
      dataType: "text",
      source: "manual",
      status: "deactivated",
    }),
    /must be created active/,
  );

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
    /apiName already exists: favorite_color/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      apiName: "status",
      label: "Статус-дубликат",
      dataType: "text",
      source: "manual",
    }),
    /apiName is reserved: status/,
  );
  await assert.rejects(
    fieldRegistry.create(1, {
      objectDefinitionId: clinicOneClient.id,
      code: "external_code",
      apiName: "different_code",
      label: "Конфликт имён",
      dataType: "text",
      source: "manual",
    }),
    /code and apiName must match/,
  );
  await assert.rejects(
    db.run(
      `INSERT INTO field_definitions
       (id, clinic_id, object_definition_id, code, label, description, data_type,
        value_source, cardinality, default_config_json, validation_json,
        is_required, is_unique, is_protected, status)
       SELECT '00000000-0000-4000-8000-000000000002', clinic_id,
              object_definition_id, 'values', 'Values', '', data_type,
              value_source, cardinality, default_config_json, validation_json,
              is_required, is_unique, is_protected, status
       FROM field_definitions WHERE id = ?`,
      [favoriteColor.id],
    ),
    /custom field API name is reserved/,
  );
  await assert.rejects(
    db.run(
      `INSERT INTO field_definitions
       (id, clinic_id, object_definition_id, code, label, description, data_type,
        value_source, cardinality, default_config_json, validation_json,
        is_required, is_unique, is_protected, status)
       SELECT '00000000-0000-4000-8000-000000000003', clinic_id,
              object_definition_id, 'born_deactivated', 'Born deactivated', '', data_type,
              value_source, cardinality, default_config_json, validation_json,
              is_required, is_unique, is_protected, 'deactivated'
       FROM field_definitions WHERE id = ?`,
      [favoriteColor.id],
    ),
    /must be created active/,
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
    apiName: "emergency_phone",
    label: "Экстренный телефон",
    dataType: "phone",
    source: "manual",
    defaultConfig: { kind: "constant", value: "+7 (999) 123-45-67" },
  });
  assert.equal(emergencyPhone.apiName, "emergency_phone");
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
    db.run("UPDATE field_definitions SET status = 'destroyed' WHERE id = ?", [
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
    db.run("UPDATE field_definitions SET status = 'destroyed' WHERE id = ?", [
      favoriteColor.id,
    ]),
    /lifecycle transition is invalid/,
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
  const favoriteColorChanges = fieldChanges.filter(
    (change) => change.entityId === favoriteColor.id,
  );
  assert.deepEqual(
    favoriteColorChanges.slice(0, 3).map((change) => change.snapshot.status),
    ["active", "deactivated", "active"],
  );
  assert.deepEqual(
    favoriteColorChanges[1].snapshot.validation,
    favoriteColor.validation,
  );
  const loyaltyChange = fieldChanges.find(
    (change) => change.entityCode === "loyalty_balance",
  );
  assert.equal(loyaltyChange.snapshot.isRequired, true);
  assert.equal(loyaltyChange.snapshot.isUnique, true);
  const disposableChanges = fieldChanges.filter(
    (change) => change.entityId === disposableField.id,
  );
  assert.deepEqual(
    disposableChanges.map((change) => change.snapshot.status),
    ["active", "deactivated", "deactivated", "destroyed"],
  );
  assert.deepEqual(
    disposableChanges.at(-1).snapshot.defaultConfig,
    disposableField.defaultConfig,
  );

  const foreignKeys = await db.all("PRAGMA foreign_key_list(field_definitions)");
  assert.equal(
    foreignKeys.filter((key) => key.table === "object_definitions").length,
    2,
  );
  const indexes = await db.all("PRAGMA index_list(field_definitions)");
  assert.ok(
    indexes.some((index) => index.name === "idx_field_definitions_registry"),
  );
  const columns = await db.all("PRAGMA table_info(field_definitions)");
  assert.ok(columns.some((column) => column.name === "is_required"));
  assert.ok(columns.some((column) => column.name === "is_unique"));
  await assert.rejects(
    db.run(
      "UPDATE field_definitions SET cardinality = 'many' WHERE id = ?",
      [loyaltyBalance.id],
    ),
    /required\/unique contract is invalid/,
  );

  console.log(JSON.stringify({ ok: true, checks: 149 }));
} finally {
  await db.close();
}
