import crypto from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import {
  FIELD_RESERVED_API_NAMES,
  formatReservedApiNamesForSql,
  normalizeDefinitionApiName,
  resolveDefinitionApiName,
} from "./api-names.js";
import {
  BASIC_FIELD_DATA_TYPES,
  normalizeBasicFieldDefinition,
  normalizeBasicFieldValue,
} from "./field-types.js";
import {
  EXTENDED_FIELD_DATA_TYPES,
  normalizeExtendedFieldDefinition,
  normalizeExtendedFieldValue,
} from "./extended-field-types.js";
import {
  normalizeFieldValueSource,
} from "./field-value-sources.js";
import { SYSTEM_OBJECT_MANIFEST } from "./object-definitions.js";
import {
  normalizeMetadataAuditContext,
  writeMetadataSecurityAudit,
} from "./security-audit.js";

export const FIELD_DATA_TYPES = Object.freeze([
  "text",
  "long_text",
  "number",
  "money",
  "percent",
  "boolean",
  "date",
  "datetime",
  "select",
  "multi_select",
  "phone",
  "email",
  "url",
  "file",
  "actor",
  "relation",
]);
export { FIELD_VALUE_SOURCES } from "./field-value-sources.js";
export const FIELD_CARDINALITIES = Object.freeze(["one", "many"]);
export const FIELD_DEFINITION_STATUSES = Object.freeze([
  "active",
  "deactivated",
  "destroyed",
]);
export const FIELD_DESTROY_IMPACT_CATEGORIES = Object.freeze([
  "values",
  "relations",
  "views",
  "workflows",
]);

export const SYSTEM_FIELD_MANIFEST_VERSION = 5;

const SYSTEM_VIEW_FIELD_CODES = Object.freeze({
  client: Object.freeze([
    "phone", "email", "pet_names", "primary_branch_id", "last_visit_at", "debt",
    "city", "client_type", "source", "discount",
  ]),
  pet: Object.freeze([
    "type", "breed", "sex", "birthday", "last_visit_at", "next_visit_at",
    "next_vaccine_at", "alerts_count",
  ]),
  appointment: Object.freeze(["reason", "doctor_id", "ends_at"]),
  invoice: Object.freeze(["branch_id", "doctor_id", "pet_id", "paid_amount", "debt"]),
});

const FIELD_PRESENTATION = Object.freeze({
  id: ["ID", "Стабильный идентификатор записи."],
  clinic_id: ["Клиника", "Tenant-владелец записи."],
  branch_id: ["Филиал", "Филиал, связанный с записью."],
  client_id: ["Клиент", "Клиент, связанный с записью."],
  pet_id: ["Питомец", "Питомец, связанный с записью."],
  appointment_id: ["Приём", "Приём, связанный с записью."],
  invoice_id: ["Счёт", "Счёт, связанный с записью."],
  account_id: ["Аккаунт", "Аккаунт сотрудника."],
  full_name: ["ФИО", "Полное имя клиента."],
  alias: ["Кличка", "Кличка питомца."],
  starts_at: ["Начало", "Дата и время начала приёма."],
  total: ["Итого", "Итоговая сумма счёта."],
  paid_amount: ["Оплачено", "Оплаченная сумма по счёту."],
  amount: ["Сумма", "Сумма платежа."],
  role: ["Роль", "Роль сотрудника в клинике."],
  name: ["Название", "Название записи."],
  title: ["Заголовок", "Заголовок задачи."],
  item_type: ["Тип позиции", "Услуга или товар."],
  quantity: ["Количество", "Количество в единицах продажи."],
  phone: ["Телефон", "Основной телефон клиента."],
  email: ["Email", "Основной email клиента."],
  pet_names: ["Питомцы", "Отображаемый список питомцев клиента."],
  primary_branch_id: ["Основной филиал", "Основной филиал обслуживания клиента."],
  last_visit_at: ["Последний визит", "Дата последнего визита."],
  next_visit_at: ["Следующий визит", "Дата ближайшего запланированного визита."],
  next_vaccine_at: ["Следующая вакцинация", "Дата ближайшей вакцинации."],
  debt: ["Долг", "Текущая задолженность клиента."],
  city: ["Город", "Город клиента."],
  client_type: ["Тип клиента", "Постоянный или временный клиент."],
  source: ["Источник", "Источник привлечения клиента."],
  discount: ["Скидка", "Персональная скидка клиента."],
  type: ["Вид", "Вид животного."],
  breed: ["Порода", "Порода пациента."],
  sex: ["Пол", "Пол пациента."],
  birthday: ["Дата рождения", "Дата рождения пациента."],
  alerts_count: ["Риски", "Количество активных клинических предупреждений."],
  reason: ["Причина", "Причина приёма."],
  doctor_id: ["Врач", "Врач приёма."],
  ends_at: ["Окончание", "Дата и время окончания приёма."],
  status: ["Статус", "Текущее состояние записи."],
  created_at: ["Создано", "Дата и время создания записи."],
  updated_at: ["Обновлено", "Дата и время последнего изменения записи."],
});

const RELATION_FIELD_CODES = new Set([
  "branch_id",
  "client_id",
  "pet_id",
  "appointment_id",
  "invoice_id",
  "account_id",
  "primary_branch_id",
  "doctor_id",
]);

function getSystemFieldDataType(code) {
  if (RELATION_FIELD_CODES.has(code)) return "relation";
  if (code === "created_at" || code === "updated_at" || code === "starts_at") {
    return "datetime";
  }
  if (["ends_at", "last_visit_at", "next_visit_at", "next_vaccine_at"].includes(code)) return "datetime";
  if (code === "birthday") return "date";
  if (["total", "paid_amount", "amount", "debt"].includes(code)) return "money";
  if (code === "quantity") return "number";
  if (code === "discount") return "percent";
  if (code === "alerts_count" || code === "id" || code === "clinic_id") return "number";
  if (["status", "role", "client_type", "source", "type", "sex", "item_type"].includes(code)) return "select";
  if (code === "email") return "email";
  if (code === "phone") return "phone";
  return "text";
}

export const SYSTEM_FIELD_MANIFEST = Object.freeze(
  SYSTEM_OBJECT_MANIFEST.flatMap((objectDefinition) =>
    [...new Set([
      ...objectDefinition.criticalFieldCodes,
      ...(SYSTEM_VIEW_FIELD_CODES[objectDefinition.code] || []),
    ])].map((code) => {
      const [label, description] = FIELD_PRESENTATION[code];
      return Object.freeze({
        objectCode: objectDefinition.code,
        code,
        label,
        description,
        dataType: getSystemFieldDataType(code),
        source: "system",
        cardinality: "one",
        defaultConfig: Object.freeze({}),
        validation: Object.freeze({}),
        isRequired: false,
        isUnique: false,
      });
    }),
  ),
);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FIELD_RESERVED_API_NAMES_SQL = formatReservedApiNamesForSql(
  FIELD_RESERVED_API_NAMES,
);

export async function initializeFieldDefinitions(db) {
  const existingTable = await db.get(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'field_definitions'",
  );
  if (existingTable) {
    const columns = await db.all("PRAGMA table_info(field_definitions)");
    if (!columns.some((column) => column.name === "is_required")) {
      await db.exec(
        "ALTER TABLE field_definitions ADD COLUMN is_required INTEGER NOT NULL DEFAULT 0 CHECK(is_required IN (0, 1))",
      );
    }
    if (!columns.some((column) => column.name === "is_unique")) {
      await db.exec(
        "ALTER TABLE field_definitions ADD COLUMN is_unique INTEGER NOT NULL DEFAULT 0 CHECK(is_unique IN (0, 1))",
      );
    }
    await db.exec(`
      DROP TRIGGER IF EXISTS trg_field_definitions_change_insert;
      DROP TRIGGER IF EXISTS trg_field_definitions_change_update;
      DROP TRIGGER IF EXISTS trg_field_definitions_change_delete;
      DROP TRIGGER IF EXISTS trg_field_definitions_lifecycle_update;
    `);
  }

  await db.exec(`
    CREATE TABLE IF NOT EXISTS field_definitions (
      id TEXT PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      object_definition_id TEXT NOT NULL,
      code TEXT NOT NULL,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      data_type TEXT NOT NULL CHECK(data_type IN (
        'text', 'long_text', 'number', 'money', 'percent', 'boolean', 'date', 'datetime',
        'select', 'multi_select', 'phone', 'email', 'url', 'file', 'actor', 'relation'
      )),
      value_source TEXT NOT NULL CHECK(value_source IN (
        'system', 'manual', 'dictionary', 'relation', 'formula', 'rollup'
      )),
      cardinality TEXT NOT NULL DEFAULT 'one' CHECK(cardinality IN ('one', 'many')),
      default_config_json TEXT NOT NULL DEFAULT '{}'
        CHECK(json_valid(default_config_json) AND json_type(default_config_json) = 'object'),
      validation_json TEXT NOT NULL DEFAULT '{}'
        CHECK(json_valid(validation_json) AND json_type(validation_json) = 'object'),
      is_required INTEGER NOT NULL DEFAULT 0 CHECK(is_required IN (0, 1)),
      is_unique INTEGER NOT NULL DEFAULT 0 CHECK(is_unique IN (0, 1)),
      is_protected INTEGER NOT NULL DEFAULT 0 CHECK(is_protected IN (0, 1)),
      status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'deactivated', 'destroyed')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, object_definition_id, code),
      UNIQUE(clinic_id, id),
      FOREIGN KEY(clinic_id, object_definition_id)
        REFERENCES object_definitions(clinic_id, id) ON DELETE CASCADE,
      CHECK(length(code) BETWEEN 2 AND 63),
      CHECK(length(label) BETWEEN 1 AND 120),
      CHECK(length(description) <= 2000),
      CHECK(length(default_config_json) <= 8000),
      CHECK(length(validation_json) <= 16000)
    );

    CREATE INDEX IF NOT EXISTS idx_field_definitions_registry
      ON field_definitions(clinic_id, object_definition_id, status, label, code);

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_immutable_identity
    BEFORE UPDATE OF clinic_id, object_definition_id, code ON field_definitions
    FOR EACH ROW
    WHEN NEW.clinic_id <> OLD.clinic_id
      OR NEW.object_definition_id <> OLD.object_definition_id
      OR NEW.code <> OLD.code
    BEGIN
      SELECT RAISE(ABORT, 'field definition owner and code are immutable');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_reserved_api_name_insert
    BEFORE INSERT ON field_definitions
    FOR EACH ROW
    WHEN NEW.value_source <> 'system'
      AND NEW.code IN (${FIELD_RESERVED_API_NAMES_SQL})
    BEGIN
      SELECT RAISE(ABORT, 'custom field API name is reserved');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_lifecycle_insert
    BEFORE INSERT ON field_definitions
    FOR EACH ROW
    WHEN NEW.value_source <> 'system' AND NEW.status <> 'active'
    BEGIN
      SELECT RAISE(ABORT, 'custom field definition must be created active');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_lifecycle_update
    BEFORE UPDATE OF status ON field_definitions
    FOR EACH ROW
    WHEN OLD.is_protected = 0 AND (
      (OLD.status = 'destroyed' AND NEW.status <> 'destroyed')
      OR (OLD.status <> 'deactivated' AND NEW.status = 'destroyed')
      OR (OLD.status = 'active' AND NEW.status NOT IN ('active', 'deactivated'))
      OR (OLD.status = 'deactivated'
        AND NEW.status NOT IN ('deactivated', 'active', 'destroyed'))
    )
    BEGIN
      SELECT RAISE(ABORT, 'field definition lifecycle transition is invalid');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_destroyed_terminal
    BEFORE UPDATE ON field_definitions
    FOR EACH ROW
    WHEN OLD.status = 'destroyed'
    BEGIN
      SELECT RAISE(ABORT, 'destroyed field definition is terminal');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_protected_insert
    BEFORE INSERT ON field_definitions
    FOR EACH ROW
    WHEN (NEW.value_source = 'system' AND NEW.is_protected <> 1)
      OR (NEW.is_protected = 1 AND NEW.value_source <> 'system')
    BEGIN
      SELECT RAISE(ABORT, 'field definition protection must be server-owned');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_protected_update
    BEFORE UPDATE OF data_type, value_source, cardinality, is_protected, status
    ON field_definitions
    FOR EACH ROW
    WHEN (OLD.is_protected = 1 AND (
        NEW.data_type <> OLD.data_type
        OR NEW.value_source <> 'system'
        OR NEW.cardinality <> OLD.cardinality
        OR NEW.is_protected <> 1
        OR NEW.status <> 'active'
      ))
      OR (NEW.value_source = 'system' AND NEW.is_protected <> 1)
      OR (NEW.is_protected = 1 AND NEW.value_source <> 'system')
    BEGIN
      SELECT RAISE(ABORT, 'protected field definition cannot be changed destructively');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_source_contract_insert
    BEFORE INSERT ON field_definitions
    FOR EACH ROW
    WHEN (NEW.value_source = 'manual' AND NEW.data_type = 'relation')
      OR (NEW.value_source = 'dictionary' AND (
        (NEW.data_type = 'select' AND NEW.cardinality <> 'one')
        OR (NEW.data_type = 'multi_select' AND NEW.cardinality <> 'many')
        OR NEW.data_type NOT IN ('select', 'multi_select')
      ))
      OR (NEW.value_source = 'relation' AND NEW.data_type <> 'relation')
      OR (NEW.value_source = 'formula' AND (
        NEW.data_type IN ('file', 'actor', 'relation')
        OR NEW.cardinality <> 'one'
        OR COALESCE(json_extract(NEW.default_config_json, '$.kind'), 'none') <> 'none'
      ))
      OR (NEW.value_source = 'rollup' AND (
        NEW.data_type NOT IN ('number', 'money', 'percent', 'date', 'datetime')
        OR NEW.cardinality <> 'one'
        OR COALESCE(json_extract(NEW.default_config_json, '$.kind'), 'none') <> 'none'
      ))
    BEGIN
      SELECT RAISE(ABORT, 'field definition source contract is invalid');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_source_contract_update
    BEFORE UPDATE OF value_source, data_type, cardinality, default_config_json
    ON field_definitions
    FOR EACH ROW
    WHEN (NEW.value_source = 'manual' AND NEW.data_type = 'relation')
      OR (NEW.value_source = 'dictionary' AND (
        (NEW.data_type = 'select' AND NEW.cardinality <> 'one')
        OR (NEW.data_type = 'multi_select' AND NEW.cardinality <> 'many')
        OR NEW.data_type NOT IN ('select', 'multi_select')
      ))
      OR (NEW.value_source = 'relation' AND NEW.data_type <> 'relation')
      OR (NEW.value_source = 'formula' AND (
        NEW.data_type IN ('file', 'actor', 'relation')
        OR NEW.cardinality <> 'one'
        OR COALESCE(json_extract(NEW.default_config_json, '$.kind'), 'none') <> 'none'
      ))
      OR (NEW.value_source = 'rollup' AND (
        NEW.data_type NOT IN ('number', 'money', 'percent', 'date', 'datetime')
        OR NEW.cardinality <> 'one'
        OR COALESCE(json_extract(NEW.default_config_json, '$.kind'), 'none') <> 'none'
      ))
    BEGIN
      SELECT RAISE(ABORT, 'field definition source contract is invalid');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_constraints_insert
    BEFORE INSERT ON field_definitions
    FOR EACH ROW
    WHEN (NEW.is_unique = 1 AND (
        NEW.cardinality <> 'one' OR NEW.value_source IN ('formula', 'rollup')
      ))
      OR (NEW.is_required = 1 AND json_extract(NEW.default_config_json, '$.kind') = 'constant'
        AND (
          json_type(NEW.default_config_json, '$.value') = 'null'
          OR json_extract(NEW.default_config_json, '$.value') = ''
          OR (json_type(NEW.default_config_json, '$.value') = 'array'
            AND json_array_length(NEW.default_config_json, '$.value') = 0)
        ))
    BEGIN
      SELECT RAISE(ABORT, 'field definition required/unique contract is invalid');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_constraints_update
    BEFORE UPDATE OF is_required, is_unique, cardinality, value_source, default_config_json
    ON field_definitions
    FOR EACH ROW
    WHEN (NEW.is_unique = 1 AND (
        NEW.cardinality <> 'one' OR NEW.value_source IN ('formula', 'rollup')
      ))
      OR (NEW.is_required = 1 AND json_extract(NEW.default_config_json, '$.kind') = 'constant'
        AND (
          json_type(NEW.default_config_json, '$.value') = 'null'
          OR json_extract(NEW.default_config_json, '$.value') = ''
          OR (json_type(NEW.default_config_json, '$.value') = 'array'
            AND json_array_length(NEW.default_config_json, '$.value') = 0)
        ))
    BEGIN
      SELECT RAISE(ABORT, 'field definition required/unique contract is invalid');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_protected_delete
    BEFORE DELETE ON field_definitions
    FOR EACH ROW
    WHEN OLD.is_protected = 1
    BEGIN
      SELECT RAISE(ABORT, 'protected field definition cannot be deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_no_physical_delete
    BEFORE DELETE ON field_definitions
    FOR EACH ROW
    WHEN OLD.is_protected = 0
    BEGIN
      SELECT RAISE(ABORT, 'field definitions cannot be physically deleted');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_change_insert
    AFTER INSERT ON field_definitions
    FOR EACH ROW
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1,
        updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'field', NEW.id, NEW.code, 'create',
        json_object(
          'id', NEW.id, 'ownerObjectId', NEW.object_definition_id, 'code', NEW.code,
          'label', NEW.label, 'description', NEW.description, 'dataType', NEW.data_type,
          'source', NEW.value_source, 'cardinality', NEW.cardinality,
          'defaultConfig', json(NEW.default_config_json),
          'validation', json(NEW.validation_json),
          'isRequired', json(CASE WHEN NEW.is_required = 1 THEN 'true' ELSE 'false' END),
          'isUnique', json(CASE WHEN NEW.is_unique = 1 THEN 'true' ELSE 'false' END),
          'isProtected', json(CASE WHEN NEW.is_protected = 1 THEN 'true' ELSE 'false' END),
          'status', NEW.status
        )
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_change_update
    AFTER UPDATE ON field_definitions
    FOR EACH ROW
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (NEW.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1,
        updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT NEW.clinic_id, current_version, 'field', NEW.id, NEW.code, 'update',
        json_object(
          'id', NEW.id, 'ownerObjectId', NEW.object_definition_id, 'code', NEW.code,
          'label', NEW.label, 'description', NEW.description, 'dataType', NEW.data_type,
          'source', NEW.value_source, 'cardinality', NEW.cardinality,
          'defaultConfig', json(NEW.default_config_json),
          'validation', json(NEW.validation_json),
          'isRequired', json(CASE WHEN NEW.is_required = 1 THEN 'true' ELSE 'false' END),
          'isUnique', json(CASE WHEN NEW.is_unique = 1 THEN 'true' ELSE 'false' END),
          'isProtected', json(CASE WHEN NEW.is_protected = 1 THEN 'true' ELSE 'false' END),
          'status', NEW.status
        )
      FROM metadata_schema_versions WHERE clinic_id = NEW.clinic_id;
    END;

    CREATE TRIGGER IF NOT EXISTS trg_field_definitions_change_delete
    AFTER DELETE ON field_definitions
    FOR EACH ROW
    BEGIN
      INSERT INTO metadata_schema_versions (clinic_id, current_version, updated_at)
      VALUES (OLD.clinic_id, 1, CURRENT_TIMESTAMP)
      ON CONFLICT(clinic_id) DO UPDATE SET
        current_version = current_version + 1,
        updated_at = CURRENT_TIMESTAMP;
      INSERT INTO metadata_change_log
        (clinic_id, schema_version, entity_type, entity_id, entity_code, action, snapshot_json)
      SELECT OLD.clinic_id, current_version, 'field', OLD.id, OLD.code, 'delete',
        json_object(
          'id', OLD.id, 'ownerObjectId', OLD.object_definition_id, 'code', OLD.code,
          'label', OLD.label, 'description', OLD.description, 'dataType', OLD.data_type,
          'source', OLD.value_source, 'cardinality', OLD.cardinality,
          'defaultConfig', json(OLD.default_config_json),
          'validation', json(OLD.validation_json),
          'isRequired', json(CASE WHEN OLD.is_required = 1 THEN 'true' ELSE 'false' END),
          'isUnique', json(CASE WHEN OLD.is_unique = 1 THEN 'true' ELSE 'false' END),
          'isProtected', json(CASE WHEN OLD.is_protected = 1 THEN 'true' ELSE 'false' END),
          'status', OLD.status
        )
      FROM metadata_schema_versions WHERE clinic_id = OLD.clinic_id;
    END;
  `);
}

export async function installSystemFieldDefinitions(db, clinicId) {
  const tenantId = requireClinicId(clinicId);
  const objects = await db.all(
    "SELECT id, code FROM object_definitions WHERE clinic_id = ? AND definition_type = 'system'",
    [tenantId],
  );
  const objectIdsByCode = new Map(objects.map((item) => [item.code, item.id]));

  for (const definition of SYSTEM_FIELD_MANIFEST) {
    const apiName = resolveDefinitionApiName(definition, "field", {
      allowReserved: true,
    });
    const objectDefinitionId = objectIdsByCode.get(definition.objectCode);
    if (!objectDefinitionId) {
      throw new Error(`System object definition is missing: ${definition.objectCode}`);
    }
    const existing = await db.get(
      `SELECT value_source, is_protected FROM field_definitions
       WHERE clinic_id = ? AND object_definition_id = ? AND code = ?`,
      [tenantId, objectDefinitionId, apiName],
    );
    if (
      existing &&
      (existing.value_source !== "system" || existing.is_protected !== 1)
    ) {
      throw new Error(
        `System field code is occupied by a non-system definition: ${definition.objectCode}.${apiName}`,
      );
    }

    let typedConfig = definition;
    if (BASIC_FIELD_DATA_TYPES.includes(definition.dataType)) {
      typedConfig = normalizeBasicFieldDefinition(definition, {
        allowEmptySelectOptions: true,
      });
    } else if (EXTENDED_FIELD_DATA_TYPES.includes(definition.dataType)) {
      typedConfig = normalizeExtendedFieldDefinition(definition);
    }
    normalizeFieldValueSource(
      {
        source: definition.source,
        dataType: typedConfig.dataType,
        cardinality: typedConfig.cardinality,
        defaultConfig: typedConfig.defaultConfig,
        isProtected: true,
      },
      "system_manifest",
    );
    const defaultConfigJson = JSON.stringify(typedConfig.defaultConfig);
    const validationJson = JSON.stringify(typedConfig.validation);
    await db.run(
      `INSERT INTO field_definitions
       (id, clinic_id, object_definition_id, code, label, description, data_type,
        value_source, cardinality, default_config_json, validation_json, is_protected, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'system', ?, ?, ?, 1, 'active')
       ON CONFLICT(clinic_id, object_definition_id, code) DO UPDATE SET
         label = excluded.label,
         description = excluded.description,
         data_type = excluded.data_type,
         value_source = 'system',
         cardinality = excluded.cardinality,
         default_config_json = excluded.default_config_json,
         validation_json = excluded.validation_json,
         is_protected = 1,
         status = 'active',
         updated_at = CURRENT_TIMESTAMP
       WHERE field_definitions.value_source = 'system'
         AND field_definitions.is_protected = 1
         AND (
           field_definitions.label <> excluded.label
           OR field_definitions.description <> excluded.description
           OR field_definitions.data_type <> excluded.data_type
           OR field_definitions.cardinality <> excluded.cardinality
           OR field_definitions.default_config_json <> excluded.default_config_json
           OR field_definitions.validation_json <> excluded.validation_json
           OR field_definitions.status <> 'active'
         )`,
      [
        crypto.randomUUID(),
        tenantId,
        objectDefinitionId,
        apiName,
        definition.label,
        definition.description,
        definition.dataType,
        typedConfig.cardinality,
        defaultConfigJson,
        validationJson,
      ],
    );
  }
}

export async function initializeSystemFieldDefinitions(db) {
  const clinics = await db.all("SELECT id FROM clinics ORDER BY id");
  for (const clinic of clinics) {
    await withTransaction(db, (tx) =>
      installSystemFieldDefinitions(tx, Number(clinic.id)),
    );
  }
}

function requireClinicId(clinicId) {
  if (!Number.isSafeInteger(clinicId) || clinicId <= 0) {
    throw new TypeError("clinicId must be a positive integer");
  }
  return clinicId;
}

function requireUuid(value, field = "id") {
  const id = String(value || "").trim().toLowerCase();
  if (!UUID_PATTERN.test(id)) {
    throw new TypeError(`${field} must be a canonical UUID`);
  }
  return id;
}

function requireEnum(value, allowed, field) {
  if (!allowed.includes(value)) {
    throw new TypeError(`${field} must be one of: ${allowed.join(", ")}`);
  }
  return value;
}

function requireInitialFieldStatus(value) {
  const status = requireEnum(
    value || "active",
    FIELD_DEFINITION_STATUSES,
    "status",
  );
  if (status !== "active") {
    throw new TypeError("custom field definition must be created active");
  }
  return status;
}

function requireText(value, field, maxLength) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > maxLength) {
    throw new TypeError(`${field} must contain 1-${maxLength} characters`);
  }
  return normalized;
}

function optionalText(value, field, maxLength) {
  const normalized = String(value || "").trim();
  if (normalized.length > maxLength) {
    throw new TypeError(`${field} must contain no more than ${maxLength} characters`);
  }
  return normalized;
}

function normalizeJsonConfig(value, field, maxLength) {
  const config = value ?? {};
  const prototype = typeof config === "object" ? Object.getPrototypeOf(config) : null;
  if (
    typeof config !== "object" ||
    Array.isArray(config) ||
    (prototype !== Object.prototype && prototype !== null)
  ) {
    throw new TypeError(`${field} must be an object`);
  }
  let serialized;
  try {
    serialized = JSON.stringify(config);
  } catch {
    throw new TypeError(`${field} must be JSON-serializable`);
  }
  if (!serialized || serialized.length > maxLength) {
    throw new TypeError(`${field} must contain no more than ${maxLength} characters`);
  }
  return serialized;
}

function normalizeFieldConstraints(input, typedConfig, source) {
  const isRequired = input.isRequired ?? false;
  const isUnique = input.isUnique ?? false;
  if (typeof isRequired !== "boolean") {
    throw new TypeError("isRequired must be true or false");
  }
  if (typeof isUnique !== "boolean") {
    throw new TypeError("isUnique must be true or false");
  }
  if (isUnique && typedConfig.cardinality !== "one") {
    throw new TypeError("unique fields must use cardinality one");
  }
  if (isUnique && (source === "formula" || source === "rollup")) {
    throw new TypeError("computed fields cannot be unique");
  }
  if (
    isRequired &&
    typedConfig.defaultConfig.kind === "constant" &&
    isEmptyFieldValue(typedConfig.defaultConfig.value)
  ) {
    throw new TypeError("required fields cannot use an empty constant default");
  }
  return { isRequired, isUnique };
}

function isEmptyFieldValue(value) {
  return value === null || value === "" || (Array.isArray(value) && value.length === 0);
}

function normalizeImpactInspectors(input = {}) {
  const prototype =
    typeof input === "object" && input !== null
      ? Object.getPrototypeOf(input)
      : null;
  if (
    input === null ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    (prototype !== Object.prototype && prototype !== null)
  ) {
    throw new TypeError("impactInspectors must be an object");
  }
  const unknownCategory = Object.keys(input).find(
    (category) => !FIELD_DESTROY_IMPACT_CATEGORIES.includes(category),
  );
  if (unknownCategory) {
    throw new TypeError(`unsupported field impact category: ${unknownCategory}`);
  }
  return Object.freeze(
    Object.fromEntries(
      FIELD_DESTROY_IMPACT_CATEGORIES.map((category) => {
        const inspector = input[category] ?? (async () => 0);
        if (typeof inspector !== "function") {
          throw new TypeError(`impact inspector must be a function: ${category}`);
        }
        return [category, inspector];
      }),
    ),
  );
}

function normalizeImpactCount(value, category) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(
      `field impact count must be a non-negative safe integer: ${category}`,
    );
  }
  return value;
}

function createDestroyImpactToken(report, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(
      JSON.stringify({
        clinicId: report.clinicId,
        fieldDefinitionId: report.field.id,
        status: report.field.status,
        updatedAt: report.field.updatedAt,
        schemaVersion: report.schemaVersion,
        counts: report.counts,
      }),
    )
    .digest("hex");
}

function impactTokensMatch(left, right) {
  if (
    typeof left !== "string" ||
    typeof right !== "string" ||
    !/^[0-9a-f]{64}$/.test(left) ||
    !/^[0-9a-f]{64}$/.test(right)
  ) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const nestedValue of Object.values(value)) deepFreeze(nestedValue);
  return Object.freeze(value);
}

function mapFieldDefinition(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.id,
    clinicId: row.clinic_id,
    objectDefinitionId: row.object_definition_id,
    code: row.code,
    apiName: row.code,
    label: row.label,
    description: row.description,
    dataType: row.data_type,
    source: row.value_source,
    cardinality: row.cardinality,
    defaultConfig: deepFreeze(JSON.parse(row.default_config_json)),
    validation: deepFreeze(JSON.parse(row.validation_json)),
    isRequired: row.is_required === 1,
    isUnique: row.is_unique === 1,
    isProtected: row.is_protected === 1,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

function toFieldAuditSnapshot(definition) {
  if (!definition) return null;
  return {
    id: definition.id,
    objectDefinitionId: definition.objectDefinitionId,
    apiName: definition.apiName,
    label: definition.label,
    description: definition.description,
    dataType: definition.dataType,
    source: definition.source,
    cardinality: definition.cardinality,
    isRequired: definition.isRequired,
    isUnique: definition.isUnique,
    isProtected: definition.isProtected,
    status: definition.status,
  };
}

async function getSchemaVersion(db, clinicId) {
  const row = await db.get(
    "SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?",
    [clinicId],
  );
  return Number(row?.current_version || 0);
}

export async function normalizeFieldDefinitionValue(
  definition,
  value,
  context = {},
) {
  if (!definition || typeof definition !== "object") {
    throw new TypeError("field definition is required");
  }
  const allowNull = definition.isRequired !== true;
  let normalizedValue;
  if (BASIC_FIELD_DATA_TYPES.includes(definition.dataType)) {
    normalizedValue = normalizeBasicFieldValue(
      definition.dataType,
      value,
      definition.validation,
      { ...context, allowNull },
    );
  } else if (EXTENDED_FIELD_DATA_TYPES.includes(definition.dataType)) {
    normalizedValue = await normalizeExtendedFieldValue(definition.dataType, value, {
      ...context,
      cardinality: definition.cardinality,
      allowNull,
    });
  } else {
    throw new TypeError(`unsupported field data type: ${definition.dataType}`);
  }
  if (definition.isRequired === true && isEmptyFieldValue(normalizedValue)) {
    throw new TypeError(`${definition.dataType} value is required`);
  }
  return normalizedValue;
}

export function createFieldDefinitionRegistry(db, { impactInspectors = {} } = {}) {
  const tenantCaches = new Map();
  const destroyImpactInspectors = normalizeImpactInspectors(impactInspectors);
  const destroyImpactSecret = crypto.randomBytes(32);

  function getTenantCache(clinicId) {
    let cache = tenantCaches.get(clinicId);
    if (!cache) {
      cache = { byId: new Map(), byObjectAndCode: new Map(), lists: new Map() };
      tenantCaches.set(clinicId, cache);
    }
    return cache;
  }

  function invalidateTenant(clinicId) {
    tenantCaches.delete(requireClinicId(clinicId));
  }

  async function transitionStatus(
    clinicId,
    id,
    fromStatus,
    toStatus,
    action,
    auditContext,
    impact,
  ) {
    const tenantId = requireClinicId(clinicId);
    const definitionId = requireUuid(id);
    const audit = normalizeMetadataAuditContext(tenantId, auditContext);
    let transitioned = null;
    await withTransaction(db, async (tx) => {
      const before = mapFieldDefinition(
        await tx.get(
          "SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?",
          [tenantId, definitionId],
        ),
      );
      if (!before) return;
      const result = await tx.run(
        `UPDATE field_definitions
         SET status = ?, updated_at = CURRENT_TIMESTAMP
         WHERE clinic_id = ? AND id = ? AND is_protected = 0 AND status = ?`,
        [toStatus, tenantId, definitionId, fromStatus],
      );
      if (result.changes === 0) {
        if (before.isProtected) {
          throw new TypeError("protected field definition lifecycle cannot be changed");
        }
        if (before.status === "destroyed") {
          throw new TypeError("destroyed field definition is terminal");
        }
        throw new TypeError(
          `field definition must be ${fromStatus} before transition to ${toStatus}`,
        );
      }
      transitioned = mapFieldDefinition(
        await tx.get(
          "SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?",
          [tenantId, definitionId],
        ),
      );
      await writeMetadataSecurityAudit(tx, {
        context: audit,
        action,
        entityType: "metadata_field_definition",
        entityId: definitionId,
        schemaVersion: await getSchemaVersion(tx, tenantId),
        before: toFieldAuditSnapshot(before),
        after: toFieldAuditSnapshot(transitioned),
        impact,
      });
    });
    if (!transitioned) return null;
    invalidateTenant(tenantId);
    return transitioned;
  }

  return Object.freeze({
    async create(clinicId, input, auditContext) {
      const tenantId = requireClinicId(clinicId);
      const audit = normalizeMetadataAuditContext(tenantId, auditContext);
      const id = input.id ? requireUuid(input.id) : crypto.randomUUID();
      const objectDefinitionId = requireUuid(
        input.objectDefinitionId,
        "objectDefinitionId",
      );
      const apiName = resolveDefinitionApiName(input, "field");
      const source = input.source;
      const owner = await db.get(
        `SELECT id FROM object_definitions
         WHERE clinic_id = ? AND id = ? AND status <> 'destroyed'`,
        [tenantId, objectDefinitionId],
      );
      if (!owner) throw new TypeError("owner object definition was not found");

      if (input.dataType === "relation") {
        throw new TypeError(
          "relation fields are installed only by the relation definition engine",
        );
      }
      const configInput = {
        dataType: input.dataType,
        cardinality: input.cardinality,
        defaultConfig: input.defaultConfig,
        validation: input.validation,
      };
      const typedConfig = BASIC_FIELD_DATA_TYPES.includes(input.dataType)
        ? normalizeBasicFieldDefinition(configInput)
        : normalizeExtendedFieldDefinition(configInput);
      normalizeFieldValueSource(
        {
          source,
          dataType: typedConfig.dataType,
          cardinality: typedConfig.cardinality,
          defaultConfig: typedConfig.defaultConfig,
          isProtected: false,
        },
        "field_registry",
      );
      const constraints = normalizeFieldConstraints(input, typedConfig, source);
      const conflict = await db.get(
        `SELECT id FROM field_definitions
         WHERE clinic_id = ? AND object_definition_id = ? AND code = ?`,
        [tenantId, objectDefinitionId, apiName],
      );
      if (conflict) {
        throw new TypeError(`field apiName already exists: ${apiName}`);
      }

      let created;
      await withTransaction(db, async (tx) => {
        await tx.run(
          `INSERT INTO field_definitions
           (id, clinic_id, object_definition_id, code, label, description, data_type,
            value_source, cardinality, default_config_json, validation_json,
            is_required, is_unique, is_protected, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          [
            id,
            tenantId,
            objectDefinitionId,
            apiName,
            requireText(input.label, "label", 120),
            optionalText(input.description, "description", 2000),
            typedConfig.dataType,
            source,
            typedConfig.cardinality,
            normalizeJsonConfig(typedConfig.defaultConfig, "defaultConfig", 8000),
            normalizeJsonConfig(typedConfig.validation, "validation", 16000),
            constraints.isRequired ? 1 : 0,
            constraints.isUnique ? 1 : 0,
            requireInitialFieldStatus(input.status),
          ],
        );
        created = mapFieldDefinition(
          await tx.get(
            "SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?",
            [tenantId, id],
          ),
        );
        await writeMetadataSecurityAudit(tx, {
          context: audit,
          action: "create",
          entityType: "metadata_field_definition",
          entityId: id,
          schemaVersion: await getSchemaVersion(tx, tenantId),
          after: toFieldAuditSnapshot(created),
        });
      });
      invalidateTenant(tenantId);
      return this.getById(tenantId, id);
    },

    async getById(clinicId, id) {
      const tenantId = requireClinicId(clinicId);
      const definitionId = requireUuid(id);
      const cache = getTenantCache(tenantId);
      if (cache.byId.has(definitionId)) return cache.byId.get(definitionId);
      const row = await db.get(
        "SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?",
        [tenantId, definitionId],
      );
      const definition = mapFieldDefinition(row);
      cache.byId.set(definitionId, definition);
      if (definition) {
        cache.byObjectAndCode.set(
          `${definition.objectDefinitionId}:${definition.code}`,
          definition,
        );
      }
      return definition;
    },

    async getByCode(clinicId, objectDefinitionId, code) {
      const tenantId = requireClinicId(clinicId);
      const ownerId = requireUuid(objectDefinitionId, "objectDefinitionId");
      const fieldCode = normalizeDefinitionApiName(code, "field");
      const cache = getTenantCache(tenantId);
      const cacheKey = `${ownerId}:${fieldCode}`;
      if (cache.byObjectAndCode.has(cacheKey)) {
        return cache.byObjectAndCode.get(cacheKey);
      }
      const row = await db.get(
        `SELECT * FROM field_definitions
         WHERE clinic_id = ? AND object_definition_id = ? AND code = ?`,
        [tenantId, ownerId, fieldCode],
      );
      const definition = mapFieldDefinition(row);
      cache.byObjectAndCode.set(cacheKey, definition);
      if (definition) cache.byId.set(definition.id, definition);
      return definition;
    },

    async listByObject(
      clinicId,
      objectDefinitionId,
      { statuses = FIELD_DEFINITION_STATUSES } = {},
    ) {
      const tenantId = requireClinicId(clinicId);
      const ownerId = requireUuid(objectDefinitionId, "objectDefinitionId");
      if (!Array.isArray(statuses) || statuses.length === 0) return [];
      const normalizedStatuses = [
        ...new Set(
          statuses.map((status) =>
            requireEnum(status, FIELD_DEFINITION_STATUSES, "status"),
          ),
        ),
      ].sort();
      const cache = getTenantCache(tenantId);
      const cacheKey = `${ownerId}:${normalizedStatuses.join(",")}`;
      if (cache.lists.has(cacheKey)) return cache.lists.get(cacheKey);
      const placeholders = normalizedStatuses.map(() => "?").join(", ");
      const rows = await db.all(
        `SELECT * FROM field_definitions
         WHERE clinic_id = ? AND object_definition_id = ?
           AND status IN (${placeholders})
         ORDER BY label, code`,
        [tenantId, ownerId, ...normalizedStatuses],
      );
      const definitions = Object.freeze(rows.map(mapFieldDefinition));
      for (const definition of definitions) {
        cache.byId.set(definition.id, definition);
        cache.byObjectAndCode.set(
          `${definition.objectDefinitionId}:${definition.code}`,
          definition,
        );
      }
      cache.lists.set(cacheKey, definitions);
      return definitions;
    },

    async updatePresentation(clinicId, id, input, auditContext) {
      const tenantId = requireClinicId(clinicId);
      const definitionId = requireUuid(id);
      const audit = normalizeMetadataAuditContext(tenantId, auditContext);
      let updated = null;
      await withTransaction(db, async (tx) => {
        const before = mapFieldDefinition(
          await tx.get(
            "SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?",
            [tenantId, definitionId],
          ),
        );
        if (!before) return;
        await tx.run(
          `UPDATE field_definitions SET
             label = ?, description = ?, updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ?`,
          [
            requireText(input.label, "label", 120),
            optionalText(input.description, "description", 2000),
            tenantId,
            definitionId,
          ],
        );
        updated = mapFieldDefinition(
          await tx.get(
            "SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?",
            [tenantId, definitionId],
          ),
        );
        await writeMetadataSecurityAudit(tx, {
          context: audit,
          action: "update",
          entityType: "metadata_field_definition",
          entityId: definitionId,
          schemaVersion: await getSchemaVersion(tx, tenantId),
          before: toFieldAuditSnapshot(before),
          after: toFieldAuditSnapshot(updated),
        });
      });
      if (updated) invalidateTenant(tenantId);
      return updated ? this.getById(tenantId, definitionId) : null;
    },

    async getDestroyImpact(clinicId, id) {
      const tenantId = requireClinicId(clinicId);
      const definitionId = requireUuid(id);
      const row = await db.get(
        "SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?",
        [tenantId, definitionId],
      );
      if (!row) return null;
      const definition = mapFieldDefinition(row);
      if (definition.isProtected) {
        throw new TypeError("protected field definition cannot be destroyed");
      }
      if (definition.status === "destroyed") {
        throw new TypeError("destroyed field definition is terminal");
      }
      if (definition.status !== "deactivated") {
        throw new TypeError(
          "field definition must be deactivated before destroy impact preview",
        );
      }
      const context = Object.freeze({
        db,
        clinicId: tenantId,
        fieldDefinition: definition,
      });
      const countEntries = await Promise.all(
        FIELD_DESTROY_IMPACT_CATEGORIES.map(async (category) => [
          category,
          normalizeImpactCount(
            await destroyImpactInspectors[category](context),
            category,
          ),
        ]),
      );
      const counts = Object.freeze(Object.fromEntries(countEntries));
      const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
      if (!Number.isSafeInteger(total)) {
        throw new TypeError("field impact total exceeds safe integer range");
      }
      const versionRow = await db.get(
        "SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?",
        [tenantId],
      );
      const report = {
        clinicId: tenantId,
        field: Object.freeze({
          id: definition.id,
          objectDefinitionId: definition.objectDefinitionId,
          apiName: definition.apiName,
          label: definition.label,
          status: definition.status,
          updatedAt: definition.updatedAt,
        }),
        schemaVersion: Number(versionRow?.current_version || 0),
        counts,
        total,
        canDestroy: true,
      };
      return Object.freeze({
        ...report,
        confirmationToken: createDestroyImpactToken(report, destroyImpactSecret),
      });
    },

    async deactivate(clinicId, id, auditContext) {
      return transitionStatus(
        clinicId, id, "active", "deactivated", "deactivate", auditContext,
      );
    },

    async restore(clinicId, id, auditContext) {
      return transitionStatus(
        clinicId, id, "deactivated", "active", "restore", auditContext,
      );
    },

    async destroy(clinicId, id, { confirmationToken, auditContext } = {}) {
      const impact = await this.getDestroyImpact(clinicId, id);
      if (!impact) return null;
      if (!impactTokensMatch(confirmationToken, impact.confirmationToken)) {
        throw new TypeError("destroy impact report is missing or stale");
      }
      return transitionStatus(
        clinicId,
        id,
        "deactivated",
        "destroyed",
        "destroy",
        auditContext,
        { counts: impact.counts, total: impact.total },
      );
    },

    invalidate(clinicId) {
      invalidateTenant(clinicId);
    },

    invalidateAll() {
      tenantCaches.clear();
    },
  });
}
