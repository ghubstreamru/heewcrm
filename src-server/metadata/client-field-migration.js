import crypto from "node:crypto";
import { createHash } from "node:crypto";
import { withTransaction } from "../db/transactions.js";
import { writeMetadataSecurityAudit } from "./security-audit.js";

const LEGACY_TYPES = Object.freeze(["text", "number", "date", "boolean", "select"]);

function requireClinicId(value) {
  if (!Number.isInteger(value) || value <= 0) throw new TypeError("clinicId must be a positive integer");
  return value;
}

function parseJson(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function optionDefinitions(options) {
  return options.map((label, index) => ({
    code: `option_${index + 1}`,
    label: String(label),
    status: "active",
  }));
}

function mergeOptionDefinitions(currentValidationJson, labels) {
  const current = parseJson(currentValidationJson, {}).options || [];
  const usedCodes = new Set(current.map((item) => item.code));
  let next = 1;
  const active = labels.map((label) => {
    const existing = current.find((item) => item.label === String(label));
    if (existing) return { ...existing, status: "active" };
    while (usedCodes.has(`option_${next}`)) next += 1;
    const code = `option_${next++}`;
    usedCodes.add(code);
    return { code, label: String(label), status: "active" };
  });
  const activeCodes = new Set(active.map((item) => item.code));
  return active.concat(current
    .filter((item) => !activeCodes.has(item.code))
    .map((item) => ({ ...item, status: "deactivated" })));
}

function fieldConfig(field) {
  const type = LEGACY_TYPES.includes(field.field_type) ? field.field_type : "text";
  if (type === "select") {
    return {
      dataType: "select",
      validation: { options: optionDefinitions(parseJson(field.options_json, [])) },
    };
  }
  if (type === "number") return { dataType: "number", validation: { scale: 6 } };
  if (type === "text") return { dataType: "text", validation: { minLength: 0, maxLength: 2000 } };
  return { dataType: type, validation: {} };
}

function canonicalDecimal(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) throw new TypeError("legacy numeric value is invalid");
  const canonical = String(number);
  if (/e/i.test(canonical)) throw new TypeError("legacy numeric value exceeds migration range");
  return canonical.includes(".") ? canonical.replace(/0+$/, "").replace(/\.$/, "") : canonical;
}

function toScaledInteger(value, scale = 6) {
  const canonical = canonicalDecimal(value);
  const negative = canonical.startsWith("-");
  const unsigned = negative ? canonical.slice(1) : canonical;
  const [whole, fraction = ""] = unsigned.split(".");
  if (fraction.length > scale) throw new TypeError("legacy numeric value exceeds supported scale");
  const scaled = BigInt(`${whole}${fraction.padEnd(scale, "0")}` || "0") * (negative ? -1n : 1n);
  if (scaled < BigInt(Number.MIN_SAFE_INTEGER) || scaled > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new TypeError("legacy numeric value exceeds safe migration range");
  }
  return Number(scaled);
}

function fromScaledInteger(value, scale = 6) {
  const scaled = BigInt(value);
  const negative = scaled < 0n;
  const digits = (negative ? -scaled : scaled).toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
}

function typedSlots(field, rawValue) {
  const value = String(rawValue ?? "");
  if (!value) return null;
  const slots = {
    valueText: null,
    valueNumberScaled: null,
    valueBoolean: null,
    valueDate: null,
    valueOptionCode: null,
  };
  if (field.field_type === "number") slots.valueNumberScaled = toScaledInteger(value);
  else if (field.field_type === "boolean") slots.valueBoolean = value === "1" ? 1 : 0;
  else if (field.field_type === "date") slots.valueDate = value;
  else if (field.field_type === "select") {
    const option = field.metadata_options
      ? field.metadata_options.find((item) => item.label === value)
      : optionDefinitions(parseJson(field.options_json, []))
        .find((item) => item.label === value);
    if (!option) throw new TypeError("legacy select value has no matching option");
    slots.valueOptionCode = option.code;
  } else slots.valueText = value;
  return slots;
}

function checksum(rows) {
  const hash = createHash("sha256");
  for (const row of rows) hash.update(`${JSON.stringify(row)}\n`);
  return hash.digest("hex");
}

export async function initializeClientFieldMigration(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS client_field_definition_mappings (
      legacy_field_id INTEGER PRIMARY KEY,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      field_definition_id TEXT NOT NULL,
      legacy_backed INTEGER NOT NULL DEFAULT 1 CHECK(legacy_backed IN (0, 1)),
      migrated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, field_definition_id),
      FOREIGN KEY(clinic_id, field_definition_id)
        REFERENCES field_definitions(clinic_id, id) ON DELETE RESTRICT
    );

    CREATE INDEX IF NOT EXISTS idx_client_field_mappings_clinic
      ON client_field_definition_mappings(clinic_id, legacy_field_id);

    CREATE TABLE IF NOT EXISTS client_metadata_field_values (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      client_id INTEGER NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
      field_definition_id TEXT NOT NULL,
      value_text TEXT,
      value_number_scaled INTEGER,
      value_boolean INTEGER CHECK(value_boolean IN (0, 1)),
      value_date TEXT,
      value_option_code TEXT,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(client_id, field_definition_id),
      FOREIGN KEY(clinic_id, field_definition_id)
        REFERENCES field_definitions(clinic_id, id) ON DELETE RESTRICT,
      CHECK(
        (value_text IS NOT NULL) + (value_number_scaled IS NOT NULL) +
        (value_boolean IS NOT NULL) + (value_date IS NOT NULL) +
        (value_option_code IS NOT NULL) = 1
      )
    );

    CREATE INDEX IF NOT EXISTS idx_client_metadata_values_field
      ON client_metadata_field_values(clinic_id, field_definition_id, client_id);

    CREATE TABLE IF NOT EXISTS client_field_migration_reconciliations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      definition_count INTEGER NOT NULL,
      value_count INTEGER NOT NULL,
      legacy_definition_checksum TEXT NOT NULL,
      metadata_definition_checksum TEXT NOT NULL,
      legacy_value_checksum TEXT NOT NULL,
      metadata_value_checksum TEXT NOT NULL,
      orphan_count INTEGER NOT NULL,
      is_match INTEGER NOT NULL CHECK(is_match IN (0, 1)),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS client_field_migration_states (
      clinic_id INTEGER PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      phase TEXT NOT NULL DEFAULT 'expanded'
        CHECK(phase IN ('expanded', 'backfilled', 'verified', 'switched', 'contracted')),
      switched_at DATETIME,
      contracted_at DATETIME,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);
  const mappingColumns = await db.all("PRAGMA table_info(client_field_definition_mappings)");
  if (!mappingColumns.some((column) => column.name === "legacy_backed")) {
    await db.exec(
      "ALTER TABLE client_field_definition_mappings ADD COLUMN legacy_backed INTEGER NOT NULL DEFAULT 1 CHECK(legacy_backed IN (0, 1))",
    );
  }
}

async function clientObjectId(db, clinicId) {
  const row = await db.get(
    "SELECT id FROM object_definitions WHERE clinic_id = ? AND code = 'client' AND status = 'active'",
    [clinicId],
  );
  if (!row) throw new TypeError("client object definition was not found");
  return row.id;
}

async function upsertTypedValue(db, mapping, field, value) {
  const slots = typedSlots(field, value.value_text);
  if (!slots) {
    await db.run(
      "DELETE FROM client_metadata_field_values WHERE clinic_id = ? AND client_id = ? AND field_definition_id = ?",
      [field.clinic_id, value.client_id, mapping.field_definition_id],
    );
    return;
  }
  await db.run(
    `INSERT INTO client_metadata_field_values
       (clinic_id, client_id, field_definition_id, value_text, value_number_scaled,
        value_boolean, value_date, value_option_code, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(client_id, field_definition_id) DO UPDATE SET
       value_text = excluded.value_text,
       value_number_scaled = excluded.value_number_scaled,
       value_boolean = excluded.value_boolean,
       value_date = excluded.value_date,
       value_option_code = excluded.value_option_code,
       updated_at = excluded.updated_at`,
    [
      field.clinic_id,
      value.client_id,
      mapping.field_definition_id,
      slots.valueText,
      slots.valueNumberScaled,
      slots.valueBoolean,
      slots.valueDate,
      slots.valueOptionCode,
      value.updated_at,
    ],
  );
}

export async function backfillClientCustomFields(
  db,
  clinicId,
  { auditContext = null } = {},
) {
  const tenantId = requireClinicId(clinicId);
  const objectId = await clientObjectId(db, tenantId);
  return withTransaction(db, async (tx) => {
    const fields = await tx.all(
      "SELECT * FROM client_custom_fields WHERE clinic_id = ? ORDER BY id",
      [tenantId],
    );
    for (const field of fields) {
      let mapping = await tx.get(
        "SELECT * FROM client_field_definition_mappings WHERE clinic_id = ? AND legacy_field_id = ?",
        [tenantId, field.id],
      );
      let config = fieldConfig(field);
      if (!mapping) {
        const id = crypto.randomUUID();
        await tx.run(
          `INSERT INTO field_definitions
             (id, clinic_id, object_definition_id, code, label, description, data_type,
              value_source, cardinality, default_config_json, validation_json,
              is_required, is_unique, is_protected, status)
           VALUES (?, ?, ?, ?, ?, '', ?, 'manual', 'one', '{"kind":"none"}', ?, 0, 0, 0, 'active')`,
          [id, tenantId, objectId, `legacy_client_field_${field.id}`, field.name, config.dataType, JSON.stringify(config.validation)],
        );
        await tx.run(
          `INSERT INTO client_field_definition_mappings
             (legacy_field_id, clinic_id, field_definition_id) VALUES (?, ?, ?)`,
          [field.id, tenantId, id],
        );
        mapping = { legacy_field_id: field.id, clinic_id: tenantId, field_definition_id: id };
        if (auditContext) {
          await writeMetadataSecurityAudit(tx, {
            context: auditContext,
            action: "create",
            entityType: "metadata_field_definition",
            entityId: id,
            schemaVersion: await currentSchemaVersion(tx, tenantId),
            after: auditSnapshot({ id, objectDefinitionId: objectId,
              code: `legacy_client_field_${field.id}`, label: field.name,
              dataType: config.dataType, status: "active" }),
          });
        }
      } else {
        const current = await tx.get(
          "SELECT * FROM field_definitions WHERE clinic_id = ? AND id = ?",
          [tenantId, mapping.field_definition_id],
        );
        if (config.dataType === "select") {
          config = {
            ...config,
            validation: {
              options: mergeOptionDefinitions(
                current.validation_json,
                parseJson(field.options_json, []),
              ),
            },
          };
        }
        const update = await tx.run(
          `UPDATE field_definitions SET label = ?, data_type = ?, validation_json = ?,
             updated_at = CURRENT_TIMESTAMP
           WHERE clinic_id = ? AND id = ? AND status <> 'destroyed'
             AND (label <> ? OR data_type <> ? OR validation_json <> ?)`,
          [field.name, config.dataType, JSON.stringify(config.validation), tenantId,
            mapping.field_definition_id, field.name, config.dataType,
            JSON.stringify(config.validation)],
        );
        if (auditContext && update.changes > 0) {
          const before = auditSnapshot({ id: current.id,
            objectDefinitionId: current.object_definition_id, code: current.code,
            label: current.label, dataType: current.data_type, status: current.status });
          await writeMetadataSecurityAudit(tx, {
            context: auditContext,
            action: "update",
            entityType: "metadata_field_definition",
            entityId: current.id,
            schemaVersion: await currentSchemaVersion(tx, tenantId),
            before,
            after: { ...before, label: field.name, dataType: config.dataType },
          });
        }
      }
      const values = await tx.all(
        "SELECT client_id, value_text, updated_at FROM client_custom_field_values WHERE clinic_id = ? AND field_id = ?",
        [tenantId, field.id],
      );
      const valueField = config.dataType === "select"
        ? { ...field, metadata_options: config.validation.options }
        : field;
      for (const value of values) await upsertTypedValue(tx, mapping, valueField, value);
    }
    const report = await reconcileClientCustomFields(tx, tenantId, { persist: true });
    await tx.run(
      `INSERT INTO client_field_migration_states (clinic_id, phase, updated_at)
       VALUES (?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(clinic_id) DO UPDATE SET
         phase = CASE
           WHEN phase IN ('switched', 'contracted') THEN phase
           ELSE excluded.phase
         END,
         updated_at = CURRENT_TIMESTAMP`,
      [tenantId, report.isMatch ? "verified" : "backfilled"],
    );
    return report;
  });
}

function legacyFieldRow(field) {
  return [field.id, field.name, field.field_type, parseJson(field.options_json, [])];
}

function metadataFieldRow(field) {
  return [field.id, field.name, field.fieldType, field.options];
}

export async function listMigratedClientFields(
  db,
  clinicId,
  { legacyBackedOnly = false } = {},
) {
  const rows = await db.all(
    `SELECT m.legacy_field_id AS legacyFieldId, f.label AS name, f.data_type AS fieldType,
            f.validation_json AS validationJson, f.created_at AS createdAt, f.status
     FROM client_field_definition_mappings m
     JOIN field_definitions f ON f.clinic_id = m.clinic_id AND f.id = m.field_definition_id
     WHERE m.clinic_id = ? AND f.status <> 'destroyed'
       AND (? = 0 OR m.legacy_backed = 1)
     ORDER BY m.legacy_field_id`,
    [requireClinicId(clinicId), legacyBackedOnly ? 1 : 0],
  );
  return rows.map((row) => ({
    id: row.legacyFieldId,
    name: row.name,
    fieldType: row.fieldType,
    options: row.fieldType === "select"
      ? (parseJson(row.validationJson, {}).options || []).filter((item) => item.status === "active").map((item) => item.label)
      : [],
    createdAt: row.createdAt,
  }));
}

export async function getMigratedClientValues(db, clinicId, clientId) {
  const rows = await db.all(
    `SELECT m.legacy_field_id AS legacyFieldId, f.data_type AS fieldType,
            f.validation_json AS validationJson, v.value_text AS valueText,
            v.value_number_scaled AS valueNumberScaled, v.value_boolean AS valueBoolean,
            v.value_date AS valueDate, v.value_option_code AS valueOptionCode
     FROM client_metadata_field_values v
     JOIN client_field_definition_mappings m
       ON m.clinic_id = v.clinic_id AND m.field_definition_id = v.field_definition_id
     JOIN field_definitions f ON f.clinic_id = v.clinic_id AND f.id = v.field_definition_id
     WHERE v.clinic_id = ? AND v.client_id = ? AND f.status = 'active'`,
    [requireClinicId(clinicId), Number(clientId)],
  );
  return Object.fromEntries(rows.map((row) => {
    let value = row.valueText;
    if (row.fieldType === "number") value = fromScaledInteger(row.valueNumberScaled);
    else if (row.fieldType === "boolean") value = row.valueBoolean ? "1" : "0";
    else if (row.fieldType === "date") value = row.valueDate;
    else if (row.fieldType === "select") {
      value = (parseJson(row.validationJson, {}).options || [])
        .find((item) => item.code === row.valueOptionCode)?.label || "";
    }
    return [String(row.legacyFieldId), value];
  }));
}

export async function reconcileClientCustomFields(db, clinicId, { persist = false } = {}) {
  const tenantId = requireClinicId(clinicId);
  const legacyFields = await db.all(
    "SELECT id, name, field_type, options_json FROM client_custom_fields WHERE clinic_id = ? ORDER BY id",
    [tenantId],
  );
  const metadataFields = await listMigratedClientFields(db, tenantId, {
    legacyBackedOnly: true,
  });
  const legacyValues = await db.all(
    `SELECT client_id, field_id, value_text FROM client_custom_field_values
     WHERE clinic_id = ? ORDER BY client_id, field_id`,
    [tenantId],
  );
  const migratedValues = [];
  for (const field of metadataFields) {
    const rows = await db.all(
      `SELECT v.client_id AS clientId FROM client_metadata_field_values v
       JOIN client_field_definition_mappings m ON m.field_definition_id = v.field_definition_id
       WHERE v.clinic_id = ? AND m.legacy_field_id = ? AND m.legacy_backed = 1
       ORDER BY v.client_id`,
      [tenantId, field.id],
    );
    for (const row of rows) {
      const values = await getMigratedClientValues(db, tenantId, row.clientId);
      migratedValues.push([row.clientId, field.id, values[String(field.id)]]);
    }
  }
  migratedValues.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const legacyDefinitionChecksum = checksum(legacyFields.map(legacyFieldRow));
  const metadataDefinitionChecksum = checksum(metadataFields.map(metadataFieldRow));
  const legacyValueChecksum = checksum(legacyValues.map((row) => [row.client_id, row.field_id, row.value_text]));
  const metadataValueChecksum = checksum(migratedValues);
  const orphanRow = await db.get(
    `SELECT COUNT(*) AS count FROM client_metadata_field_values v
     LEFT JOIN clients c ON c.id = v.client_id AND c.clinic_id = v.clinic_id
     LEFT JOIN client_field_definition_mappings m
       ON m.field_definition_id = v.field_definition_id AND m.clinic_id = v.clinic_id
     WHERE v.clinic_id = ? AND (c.id IS NULL OR m.field_definition_id IS NULL)`,
    [tenantId],
  );
  const report = {
    clinicId: tenantId,
    definitionCount: legacyFields.length,
    valueCount: legacyValues.length,
    legacyDefinitionChecksum,
    metadataDefinitionChecksum,
    legacyValueChecksum,
    metadataValueChecksum,
    orphanCount: Number(orphanRow.count),
  };
  report.isMatch = report.definitionCount === metadataFields.length
    && report.valueCount === migratedValues.length
    && legacyDefinitionChecksum === metadataDefinitionChecksum
    && legacyValueChecksum === metadataValueChecksum
    && report.orphanCount === 0;
  if (persist) {
    await db.run(
      `INSERT INTO client_field_migration_reconciliations
         (clinic_id, definition_count, value_count, legacy_definition_checksum,
          metadata_definition_checksum, legacy_value_checksum, metadata_value_checksum,
          orphan_count, is_match)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [tenantId, report.definitionCount, report.valueCount, legacyDefinitionChecksum,
        metadataDefinitionChecksum, legacyValueChecksum, metadataValueChecksum,
        report.orphanCount, report.isMatch ? 1 : 0],
    );
  }
  return Object.freeze(report);
}

async function currentSchemaVersion(db, clinicId) {
  const row = await db.get(
    "SELECT current_version FROM metadata_schema_versions WHERE clinic_id = ?",
    [clinicId],
  );
  return Number(row?.current_version || 0);
}

function auditSnapshot({ id, objectDefinitionId, code, label, dataType, status }) {
  return { id, objectDefinitionId, apiName: code, label, dataType, source: "manual", status };
}

export async function createMigratedClientField(
  db,
  clinicId,
  { name, fieldType, options = [] },
  auditContext,
) {
  const tenantId = requireClinicId(clinicId);
  const objectId = await clientObjectId(db, tenantId);
  const id = crypto.randomUUID();
  return withTransaction(db, async (tx) => {
    const allocation = await tx.get(
      `SELECT MAX(id) + 1 AS id FROM (
         SELECT COALESCE(MAX(legacy_field_id), 0) AS id FROM client_field_definition_mappings
         UNION ALL
         SELECT COALESCE(MAX(id), 0) AS id FROM client_custom_fields
       )`,
    );
    const legacyId = Number(allocation.id);
    const field = { field_type: fieldType, options_json: JSON.stringify(options) };
    const config = fieldConfig(field);
    const code = `legacy_client_field_${legacyId}`;
    await tx.run(
      `INSERT INTO field_definitions
         (id, clinic_id, object_definition_id, code, label, description, data_type,
          value_source, cardinality, default_config_json, validation_json,
          is_required, is_unique, is_protected, status)
       VALUES (?, ?, ?, ?, ?, '', ?, 'manual', 'one', '{"kind":"none"}', ?, 0, 0, 0, 'active')`,
      [id, tenantId, objectId, code, name, config.dataType, JSON.stringify(config.validation)],
    );
    await tx.run(
      `INSERT INTO client_field_definition_mappings
         (legacy_field_id, clinic_id, field_definition_id, legacy_backed) VALUES (?, ?, ?, 0)`,
      [legacyId, tenantId, id],
    );
    await writeMetadataSecurityAudit(tx, {
      context: auditContext,
      action: "create",
      entityType: "metadata_field_definition",
      entityId: id,
      schemaVersion: await currentSchemaVersion(tx, tenantId),
      after: auditSnapshot({ id, objectDefinitionId: objectId, code, label: name, dataType: config.dataType, status: "active" }),
    });
    return (await listMigratedClientFields(tx, tenantId)).find((item) => item.id === legacyId);
  });
}

export async function updateMigratedClientField(
  db,
  clinicId,
  legacyFieldId,
  { name, options = [] },
  auditContext,
) {
  const tenantId = requireClinicId(clinicId);
  return withTransaction(db, async (tx) => {
    const row = await tx.get(
      `SELECT f.*, m.legacy_field_id FROM client_field_definition_mappings m
       JOIN field_definitions f ON f.clinic_id = m.clinic_id AND f.id = m.field_definition_id
       WHERE m.clinic_id = ? AND m.legacy_field_id = ? AND f.status = 'active'`,
      [tenantId, Number(legacyFieldId)],
    );
    if (!row) return null;
    let config = fieldConfig({ field_type: row.data_type, options_json: JSON.stringify(options) });
    if (row.data_type === "select") {
      config = {
        ...config,
        validation: { options: mergeOptionDefinitions(row.validation_json, options) },
      };
    }
    const before = auditSnapshot({ id: row.id, objectDefinitionId: row.object_definition_id,
      code: row.code, label: row.label, dataType: row.data_type, status: row.status });
    await tx.run(
      `UPDATE field_definitions SET label = ?, validation_json = ?, updated_at = CURRENT_TIMESTAMP
       WHERE clinic_id = ? AND id = ?`,
      [name, JSON.stringify(config.validation), tenantId, row.id],
    );
    await writeMetadataSecurityAudit(tx, {
      context: auditContext,
      action: "update",
      entityType: "metadata_field_definition",
      entityId: row.id,
      schemaVersion: await currentSchemaVersion(tx, tenantId),
      before,
      after: { ...before, label: name },
    });
    return (await listMigratedClientFields(tx, tenantId)).find((item) => item.id === Number(legacyFieldId));
  });
}

export async function destroyMigratedClientField(
  db,
  clinicId,
  legacyFieldId,
  auditContext,
) {
  const tenantId = requireClinicId(clinicId);
  return withTransaction(db, async (tx) => {
    const row = await tx.get(
      `SELECT f.*, m.legacy_field_id,
          (SELECT COUNT(*) FROM client_metadata_field_values v
           WHERE v.clinic_id = m.clinic_id AND v.field_definition_id = m.field_definition_id) AS value_count
       FROM client_field_definition_mappings m
       JOIN field_definitions f ON f.clinic_id = m.clinic_id AND f.id = m.field_definition_id
       WHERE m.clinic_id = ? AND m.legacy_field_id = ? AND f.status = 'active'`,
      [tenantId, Number(legacyFieldId)],
    );
    if (!row) return null;
    const before = auditSnapshot({ id: row.id, objectDefinitionId: row.object_definition_id,
      code: row.code, label: row.label, dataType: row.data_type, status: row.status });
    await tx.run(
      "UPDATE field_definitions SET status = 'deactivated', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
      [tenantId, row.id],
    );
    await tx.run(
      "UPDATE field_definitions SET status = 'destroyed', updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ? AND id = ?",
      [tenantId, row.id],
    );
    await writeMetadataSecurityAudit(tx, {
      context: auditContext,
      action: "destroy",
      entityType: "metadata_field_definition",
      entityId: row.id,
      schemaVersion: await currentSchemaVersion(tx, tenantId),
      before,
      after: { ...before, status: "destroyed" },
      impact: { counts: { values: Number(row.value_count), relations: 0, views: 0, workflows: 0 }, total: Number(row.value_count) },
    });
    return { valuesRemoved: Number(row.value_count) };
  });
}

async function migratedFieldRows(db, clinicId) {
  return db.all(
    `SELECT m.legacy_field_id, f.id AS field_definition_id, f.label AS name,
            f.data_type AS field_type, f.validation_json
     FROM client_field_definition_mappings m
     JOIN field_definitions f ON f.clinic_id = m.clinic_id AND f.id = m.field_definition_id
     WHERE m.clinic_id = ? AND f.status = 'active'`,
    [clinicId],
  );
}

function normalizeMigratedValue(field, rawValue) {
  if (rawValue === null || rawValue === undefined || rawValue === "") return null;
  if (field.field_type === "boolean") return rawValue === true || rawValue === 1 || rawValue === "1" || rawValue === "true" ? "1" : "0";
  if (field.field_type === "number") return canonicalDecimal(rawValue);
  if (field.field_type === "date") {
    const value = String(rawValue).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError(`Поле «${field.name}» должно содержать дату`);
    return value;
  }
  const value = String(rawValue).trim().slice(0, 2000);
  if (field.field_type === "select") {
    const labels = (parseJson(field.validation_json, {}).options || [])
      .filter((item) => item.status === "active").map((item) => item.label);
    if (value && !labels.includes(value)) throw new TypeError(`Недопустимое значение поля «${field.name}»`);
  }
  return value;
}

export async function validateMigratedClientValues(db, clinicId, customValues) {
  if (!customValues || typeof customValues !== "object" || Array.isArray(customValues)) return;
  const fields = await migratedFieldRows(db, requireClinicId(clinicId));
  const map = new Map(fields.map((field) => [String(field.legacy_field_id), field]));
  for (const [id, rawValue] of Object.entries(customValues)) {
    const field = map.get(String(id));
    if (!field) throw new TypeError("Пользовательское поле клиента не найдено");
    normalizeMigratedValue(field, rawValue);
  }
}

export async function writeMigratedClientValues(db, clinicId, clientId, customValues) {
  if (!customValues || typeof customValues !== "object" || Array.isArray(customValues)) return;
  const tenantId = requireClinicId(clinicId);
  const fields = await migratedFieldRows(db, tenantId);
  const map = new Map(fields.map((field) => [String(field.legacy_field_id), field]));
  for (const [id, rawValue] of Object.entries(customValues)) {
    const field = map.get(String(id));
    if (!field) throw new TypeError("Пользовательское поле клиента не найдено");
    const value = normalizeMigratedValue(field, rawValue);
    if (value === null || value === "") {
      await db.run(
        "DELETE FROM client_metadata_field_values WHERE clinic_id = ? AND client_id = ? AND field_definition_id = ?",
        [tenantId, Number(clientId), field.field_definition_id],
      );
      continue;
    }
    await upsertTypedValue(db, { field_definition_id: field.field_definition_id }, {
      clinic_id: tenantId,
      field_type: field.field_type,
      metadata_options: parseJson(field.validation_json, {}).options || [],
    }, { client_id: Number(clientId), value_text: value, updated_at: new Date().toISOString() });
  }
}

export async function markClientFieldMigrationSwitched(db, clinicId) {
  const tenantId = requireClinicId(clinicId);
  await db.run(
    `INSERT INTO client_field_migration_states (clinic_id, phase, switched_at, updated_at)
     VALUES (?, 'switched', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
     ON CONFLICT(clinic_id) DO UPDATE SET
       phase = CASE WHEN phase = 'contracted' THEN phase ELSE 'switched' END,
       switched_at = COALESCE(switched_at, CURRENT_TIMESTAMP),
       updated_at = CURRENT_TIMESTAMP`,
    [tenantId],
  );
}

export async function contractLegacyClientFieldWritePath(
  db,
  clinicId,
  {
    auditContext,
    backupVerified = false,
    minimumCompatibilityDays = 14,
  } = {},
) {
  const tenantId = requireClinicId(clinicId);
  if (backupVerified !== true) throw new TypeError("verified backup is required before contract");
  if (!Number.isInteger(minimumCompatibilityDays) || minimumCompatibilityDays < 14) {
    throw new TypeError("compatibility period must be at least 14 days");
  }
  return withTransaction(db, async (tx) => {
    const state = await tx.get(
      "SELECT * FROM client_field_migration_states WHERE clinic_id = ?",
      [tenantId],
    );
    if (!state || state.phase !== "switched" || !state.switched_at) {
      throw new TypeError("metadata write owner must be switched before contract");
    }
    const switchedAt = Date.parse(`${state.switched_at}Z`);
    const elapsedDays = (Date.now() - switchedAt) / 86_400_000;
    if (!Number.isFinite(switchedAt) || elapsedDays < minimumCompatibilityDays) {
      throw new TypeError("compatibility period has not elapsed");
    }
    const report = await reconcileClientCustomFields(tx, tenantId, { persist: true });
    if (!report.isMatch) throw new TypeError("reconciliation must match before contract");
    const actor = await tx.get(
      `SELECT id FROM memberships WHERE id = ? AND clinic_id = ? AND account_id = ? AND is_banned = 0`,
      [auditContext?.membershipId, tenantId, auditContext?.accountId],
    );
    if (!actor || auditContext?.clinicId !== tenantId) {
      throw new TypeError("active tenant audit actor is required before contract");
    }
    const reason = String(auditContext.reason || "").trim();
    if (!reason || reason.length > 500) {
      throw new TypeError("contract audit reason must contain between 1 and 500 characters");
    }
    const values = await tx.get(
      "SELECT COUNT(*) AS count FROM client_custom_field_values WHERE clinic_id = ?",
      [tenantId],
    );
    const definitions = await tx.get(
      "SELECT COUNT(*) AS count FROM client_custom_fields WHERE clinic_id = ?",
      [tenantId],
    );
    await tx.run("DELETE FROM client_custom_field_values WHERE clinic_id = ?", [tenantId]);
    await tx.run("DELETE FROM client_custom_fields WHERE clinic_id = ?", [tenantId]);
    await tx.run(
      `UPDATE client_field_migration_states SET phase = 'contracted',
         contracted_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE clinic_id = ?`,
      [tenantId],
    );
    await tx.run(
      `INSERT INTO audit_log
         (clinic_id, account_id, membership_id, action, entity_type, entity_id, payload)
       VALUES (?, ?, ?, 'contract_legacy_write_path', 'client_custom_fields', NULL, ?)`,
      [tenantId, auditContext.accountId, auditContext.membershipId, JSON.stringify({
        reason,
        definitionsRemoved: Number(definitions.count),
        valuesRemoved: Number(values.count),
        reconciliation: {
          definitionCount: report.definitionCount,
          valueCount: report.valueCount,
          legacyDefinitionChecksum: report.legacyDefinitionChecksum,
          metadataDefinitionChecksum: report.metadataDefinitionChecksum,
          legacyValueChecksum: report.legacyValueChecksum,
          metadataValueChecksum: report.metadataValueChecksum,
        },
      })],
    );
    return Object.freeze({
      phase: "contracted",
      definitionsRemoved: Number(definitions.count),
      valuesRemoved: Number(values.count),
    });
  });
}
