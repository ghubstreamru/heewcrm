import sqlite3 from "sqlite3";
import { open } from "sqlite";
import { createLegacyClientCustomFieldsBaseline } from "../src-server/legacy/client-custom-fields-baseline.js";

const db = await open({ filename: ":memory:", driver: sqlite3.Database });

try {
  await db.exec(`
    CREATE TABLE client_custom_fields (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clinic_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      field_type TEXT NOT NULL DEFAULT 'text',
      options_json TEXT NOT NULL DEFAULT '[]',
      created_by_account_id INTEGER,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(clinic_id, name)
    );
    CREATE INDEX idx_client_custom_fields_clinic
      ON client_custom_fields(clinic_id, id);
    CREATE TABLE client_custom_field_values (
      clinic_id INTEGER NOT NULL,
      client_id INTEGER NOT NULL,
      field_id INTEGER NOT NULL REFERENCES client_custom_fields(id) ON DELETE CASCADE,
      value_text TEXT NOT NULL DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(client_id, field_id)
    );
    CREATE INDEX idx_client_custom_field_values_field
      ON client_custom_field_values(clinic_id, field_id, client_id);
  `);
  await db.run(
    "INSERT INTO client_custom_fields (id, clinic_id, name, field_type) VALUES (?, ?, ?, ?)",
    [1, 10, "Номер договора", "text"],
  );
  await db.run(
    "INSERT INTO client_custom_fields (id, clinic_id, name, field_type, options_json) VALUES (?, ?, ?, ?, ?)",
    [2, 20, "Сегмент", "select", '["Стандарт","Премиум"]'],
  );
  await db.run(
    "INSERT INTO client_custom_field_values (clinic_id, client_id, field_id, value_text) VALUES (?, ?, ?, ?)",
    [10, 100, 1, "PRIVATE-CONTRACT-42"],
  );
  await db.run(
    "INSERT INTO client_custom_field_values (clinic_id, client_id, field_id, value_text) VALUES (?, ?, ?, ?)",
    [20, 200, 2, "Премиум"],
  );

  const first = await createLegacyClientCustomFieldsBaseline(db);
  const second = await createLegacyClientCustomFieldsBaseline(db);
  if (JSON.stringify(first) !== JSON.stringify(second)) {
    throw new Error("Baseline is not deterministic");
  }
  if (first.format !== "heew.client-custom-fields-baseline.v1") {
    throw new Error("Baseline format is missing");
  }
  if (first.apiContract.routes.create.bodyProperties.join(",") !== "name,fieldType,options") {
    throw new Error("Legacy API contract snapshot is incomplete");
  }
  if (first.schema.length !== 2 || first.schema.some((table) => table.columns.length === 0)) {
    throw new Error("Legacy table schema snapshot is incomplete");
  }
  if (first.totals.clinics !== 2 || first.totals.fields !== 2 || first.totals.values !== 2) {
    throw new Error("Baseline totals are incorrect");
  }
  if (first.tenants.some((tenant) => tenant.fieldCount !== 1 || tenant.valueCount !== 1)) {
    throw new Error("Tenant totals are not isolated");
  }
  if (JSON.stringify(first).includes("PRIVATE-CONTRACT-42")) {
    throw new Error("Baseline exposes a raw user value");
  }

  const previousChecksum = first.checksums.values;
  await db.run(
    "UPDATE client_custom_field_values SET value_text = ? WHERE clinic_id = ? AND client_id = ? AND field_id = ?",
    ["PRIVATE-CONTRACT-43", 10, 100, 1],
  );
  const changed = await createLegacyClientCustomFieldsBaseline(db);
  if (changed.checksums.values === previousChecksum) {
    throw new Error("Value checksum did not detect a changed value");
  }

  console.log(JSON.stringify({ ok: true, checks: 8 }));
} finally {
  await db.close();
}
