import assert from "node:assert/strict";
import {
  FIELD_VALUE_SOURCE_CONTRACTS,
  FIELD_VALUE_SOURCES,
  normalizeFieldValueSource,
} from "../src-server/metadata/field-value-sources.js";

assert.deepEqual(FIELD_VALUE_SOURCES, [
  "system",
  "manual",
  "dictionary",
  "relation",
  "formula",
  "rollup",
]);
assert.equal(FIELD_VALUE_SOURCE_CONTRACTS.system.valueMode, "native");
assert.equal(FIELD_VALUE_SOURCE_CONTRACTS.manual.valueMode, "stored");
assert.equal(FIELD_VALUE_SOURCE_CONTRACTS.dictionary.valueMode, "stored_code");
assert.equal(FIELD_VALUE_SOURCE_CONTRACTS.relation.valueMode, "stored_reference");
assert.equal(FIELD_VALUE_SOURCE_CONTRACTS.formula.valueMode, "computed");
assert.equal(FIELD_VALUE_SOURCE_CONTRACTS.rollup.valueMode, "computed_aggregate");
assert.ok(Object.isFrozen(FIELD_VALUE_SOURCE_CONTRACTS));
assert.ok(Object.isFrozen(FIELD_VALUE_SOURCE_CONTRACTS.formula.allowedDataTypes));

assert.equal(
  normalizeFieldValueSource(
    {
      source: "system",
      dataType: "relation",
      cardinality: "one",
      isProtected: true,
    },
    "system_manifest",
  ).creationOwner,
  "system_manifest",
);
assert.equal(
  normalizeFieldValueSource(
    { source: "manual", dataType: "phone", cardinality: "one" },
    "field_registry",
  ).creationOwner,
  "field_registry",
);
assert.equal(
  normalizeFieldValueSource(
    { source: "dictionary", dataType: "multi_select", cardinality: "many" },
    "dictionary_engine",
  ).valueMode,
  "stored_code",
);
assert.equal(
  normalizeFieldValueSource(
    { source: "relation", dataType: "relation", cardinality: "many" },
    "relation_engine",
  ).valueMode,
  "stored_reference",
);
assert.equal(
  normalizeFieldValueSource(
    { source: "formula", dataType: "text", cardinality: "one" },
    "formula_engine",
  ).valueMode,
  "computed",
);
assert.equal(
  normalizeFieldValueSource(
    { source: "rollup", dataType: "money", cardinality: "one" },
    "rollup_engine",
  ).valueMode,
  "computed_aggregate",
);

assert.throws(
  () => normalizeFieldValueSource(
    { source: "formula", dataType: "text" },
    "field_registry",
  ),
  /formula_engine/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "dictionary", dataType: "text" },
    "dictionary_engine",
  ),
  /cannot produce text/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "relation", dataType: "text" },
    "relation_engine",
  ),
  /cannot produce text/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "dictionary", dataType: "multi_select", cardinality: "one" },
    "dictionary_engine",
  ),
  /cardinality one/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "formula", dataType: "file" },
    "formula_engine",
  ),
  /cannot produce file/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "rollup", dataType: "text" },
    "rollup_engine",
  ),
  /cannot produce text/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "formula", dataType: "number", cardinality: "many" },
    "formula_engine",
  ),
  /cardinality many/,
);
assert.throws(
  () => normalizeFieldValueSource(
    {
      source: "rollup",
      dataType: "number",
      defaultConfig: { kind: "constant", value: "0" },
    },
    "rollup_engine",
  ),
  /constant default/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "system", dataType: "text", isProtected: false },
    "system_manifest",
  ),
  /must be protected/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "manual", dataType: "text", isProtected: true },
    "field_registry",
  ),
  /cannot be protected/,
);
assert.throws(
  () => normalizeFieldValueSource(
    { source: "unknown", dataType: "text" },
    "field_registry",
  ),
  /source must be one of/,
);

console.log(JSON.stringify({ ok: true, checks: 26 }));
