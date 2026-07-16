import crypto from "node:crypto";
import { LEGACY_CLIENT_CUSTOM_FIELDS_API_CONTRACT } from "./client-custom-fields-contract.js";

const TABLES = Object.freeze([
  "client_custom_fields",
  "client_custom_field_values",
]);

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function checksum(rows) {
  return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

async function snapshotTable(db, tableName) {
  const exists = await db.get(
    "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ?",
    [tableName],
  );
  if (!exists) throw new Error(`Не найдена legacy-таблица ${tableName}`);

  const columns = await db.all(`PRAGMA table_info(${quoteIdentifier(tableName)})`);
  const foreignKeys = await db.all(
    `PRAGMA foreign_key_list(${quoteIdentifier(tableName)})`,
  );
  const rawIndexes = await db.all(`PRAGMA index_list(${quoteIdentifier(tableName)})`);
  const indexes = [];
  for (const index of rawIndexes) {
    const indexColumns = await db.all(
      `PRAGMA index_info(${quoteIdentifier(index.name)})`,
    );
    indexes.push({
      name: index.name,
      unique: Boolean(index.unique),
      origin: index.origin,
      partial: Boolean(index.partial),
      columns: indexColumns.map((column) => column.name),
    });
  }

  return {
    name: tableName,
    columns: columns.map((column) => ({
      name: column.name,
      type: column.type,
      notNull: Boolean(column.notnull),
      defaultValue: column.dflt_value,
      primaryKeyPosition: Number(column.pk),
    })),
    foreignKeys: foreignKeys.map((foreignKey) => ({
      from: foreignKey.from,
      targetTable: foreignKey.table,
      targetColumn: foreignKey.to,
      onUpdate: foreignKey.on_update,
      onDelete: foreignKey.on_delete,
    })),
    indexes: indexes.sort((left, right) => left.name.localeCompare(right.name)),
  };
}

export async function createLegacyClientCustomFieldsBaseline(db) {
  const schema = [];
  for (const tableName of TABLES) schema.push(await snapshotTable(db, tableName));

  const definitions = await db.all(
    `SELECT id, clinic_id AS clinicId, name, field_type AS fieldType,
       options_json AS optionsJson, created_by_account_id AS createdByAccountId,
       created_at AS createdAt, updated_at AS updatedAt
     FROM client_custom_fields ORDER BY clinic_id, id`,
  );
  const values = await db.all(
    `SELECT clinic_id AS clinicId, client_id AS clientId, field_id AS fieldId,
       value_text AS value, updated_at AS updatedAt
     FROM client_custom_field_values ORDER BY clinic_id, client_id, field_id`,
  );

  const clinicIds = [...new Set([
    ...definitions.map((row) => row.clinicId),
    ...values.map((row) => row.clinicId),
  ])].sort((left, right) => left - right);
  const tenants = clinicIds.map((clinicId) => {
    const tenantDefinitions = definitions.filter((row) => row.clinicId === clinicId);
    const tenantValues = values.filter((row) => row.clinicId === clinicId);
    return {
      clinicId,
      fieldCount: tenantDefinitions.length,
      valueCount: tenantValues.length,
      clientsWithValues: new Set(tenantValues.map((row) => row.clientId)).size,
      definitionChecksum: checksum(tenantDefinitions),
      valueChecksum: checksum(tenantValues),
    };
  });

  return {
    format: "heew.client-custom-fields-baseline.v1",
    apiContract: LEGACY_CLIENT_CUSTOM_FIELDS_API_CONTRACT,
    schema,
    totals: {
      clinics: tenants.length,
      fields: definitions.length,
      values: values.length,
      clientsWithValues: new Set(
        values.map((row) => `${row.clinicId}:${row.clientId}`),
      ).size,
    },
    tenants,
    checksums: {
      definitions: checksum(definitions),
      values: checksum(values),
    },
  };
}
