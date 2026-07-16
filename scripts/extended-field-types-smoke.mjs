import assert from "node:assert/strict";
import {
  EXTENDED_FIELD_DATA_TYPES,
  normalizeExtendedFieldDefinition,
  normalizeExtendedFieldValue,
} from "../src-server/metadata/extended-field-types.js";

assert.deepEqual(EXTENDED_FIELD_DATA_TYPES, [
  "phone",
  "email",
  "url",
  "file",
  "actor",
  "relation",
]);

const phone = normalizeExtendedFieldDefinition({
  dataType: "phone",
  defaultConfig: { kind: "constant", value: "+7 (999) 123-45-67" },
});
assert.equal(phone.cardinality, "one");
assert.equal(phone.defaultConfig.value, "+79991234567");
assert.equal(
  await normalizeExtendedFieldValue("phone", "+44 20 7946 0958"),
  "+442079460958",
);
await assert.rejects(
  normalizeExtendedFieldValue("phone", "89991234567"),
  /explicit E.164 country code/,
);

const email = normalizeExtendedFieldDefinition({
  dataType: "email",
  defaultConfig: { kind: "constant", value: " Doctor@Clinic.RU " },
});
assert.equal(email.defaultConfig.value, "doctor@clinic.ru");
assert.equal(
  await normalizeExtendedFieldValue("email", "OWNER@EXAMPLE.COM"),
  "owner@example.com",
);
await assert.rejects(
  normalizeExtendedFieldValue("email", "bad..address@example.com"),
  /email value is invalid/,
);

assert.equal(
  await normalizeExtendedFieldValue("url", "https://example.com/path?q=1"),
  "https://example.com/path?q=1",
);
await assert.rejects(
  normalizeExtendedFieldValue("url", "javascript:alert(1)"),
  /must be HTTP\(S\)/,
);
await assert.rejects(
  normalizeExtendedFieldValue("url", "https://user:password@example.com"),
  /cannot contain credentials/,
);
await assert.rejects(
  normalizeExtendedFieldValue("url", "/relative/path"),
  /absolute HTTP\(S\) URL/,
);

const file = normalizeExtendedFieldDefinition({
  dataType: "file",
  cardinality: "many",
});
assert.equal(file.cardinality, "many");
assert.deepEqual(file.defaultConfig, { kind: "none" });
assert.throws(
  () => normalizeExtendedFieldDefinition({
    dataType: "file",
    defaultConfig: { kind: "constant", value: "ignored" },
  }),
  /cannot use a constant default/,
);

const fileOne = "550e8400-e29b-41d4-a716-446655440000";
const fileTwo = "6ba7b810-9dad-41d1-80b4-00c04fd430c8";
const activeResolver = async ({ id, clinicId }) => ({
  exists: true,
  id,
  clinicId,
  status: "active",
});
assert.deepEqual(
  await normalizeExtendedFieldValue("file", [fileOne, fileTwo], {
    cardinality: "many",
    clinicId: 1,
    resolveReference: activeResolver,
  }),
  [fileOne, fileTwo],
);
await assert.rejects(
  normalizeExtendedFieldValue("file", [fileOne, fileOne], {
    cardinality: "many",
    clinicId: 1,
    resolveReference: activeResolver,
  }),
  /unique record IDs/,
);
await assert.rejects(
  normalizeExtendedFieldValue("file", "not-a-uuid", {
    clinicId: 1,
    resolveReference: activeResolver,
  }),
  /canonical UUID/,
);

assert.equal(
  await normalizeExtendedFieldValue("actor", 42, {
    clinicId: 1,
    resolveReference: activeResolver,
  }),
  42,
);
await assert.rejects(
  normalizeExtendedFieldValue("actor", 0, {
    clinicId: 1,
    resolveReference: activeResolver,
  }),
  /positive membership ID/,
);

assert.equal(
  await normalizeExtendedFieldValue("relation", 15, {
    clinicId: 1,
    resolveReference: activeResolver,
  }),
  15,
);
assert.equal(
  await normalizeExtendedFieldValue("relation", fileOne.toUpperCase(), {
    clinicId: 1,
    resolveReference: activeResolver,
  }),
  fileOne,
);
await assert.rejects(
  normalizeExtendedFieldValue("relation", 15, { clinicId: 1 }),
  /resolveReference is required/,
);
await assert.rejects(
  normalizeExtendedFieldValue("relation", 15, {
    clinicId: 1,
    resolveReference: async () => null,
  }),
  /reference was not found/,
);
await assert.rejects(
  normalizeExtendedFieldValue("relation", 15, {
    clinicId: 1,
    resolveReference: async () => ({
      exists: true,
      clinicId: 2,
      status: "active",
    }),
  }),
  /belongs to another clinic/,
);
await assert.rejects(
  normalizeExtendedFieldValue("relation", 15, {
    clinicId: 1,
    resolveReference: async () => ({
      exists: true,
      clinicId: 1,
      status: "deactivated",
    }),
  }),
  /reference is not active/,
);
assert.equal(
  await normalizeExtendedFieldValue("relation", 15, {
    clinicId: 1,
    allowInactiveReferences: true,
    resolveReference: async () => ({
      exists: true,
      clinicId: 1,
      status: "deactivated",
    }),
  }),
  15,
);

assert.equal(await normalizeExtendedFieldValue("actor", null), null);
await assert.rejects(
  normalizeExtendedFieldValue("actor", null, { allowNull: false }),
  /cannot be null/,
);
assert.throws(
  () => normalizeExtendedFieldDefinition({ dataType: "phone", cardinality: "many" }),
  /must use cardinality one/,
);
assert.throws(
  () => normalizeExtendedFieldDefinition({
    dataType: "actor",
    validation: { target: "membership" },
  }),
  /unsupported key/,
);
assert.throws(
  () => normalizeExtendedFieldDefinition({ dataType: "text" }),
  /dataType must be one of/,
);

console.log(JSON.stringify({ ok: true, checks: 32 }));
