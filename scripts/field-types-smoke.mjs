import assert from "node:assert/strict";
import {
  BASIC_FIELD_DATA_TYPES,
  normalizeBasicFieldDefinition,
  normalizeBasicFieldValue,
} from "../src-server/metadata/field-types.js";

assert.deepEqual(BASIC_FIELD_DATA_TYPES, [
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
]);

const text = normalizeBasicFieldDefinition({
  dataType: "text",
  validation: { minLength: 2, maxLength: 5 },
  defaultConfig: { kind: "constant", value: "Кот" },
});
assert.equal(text.cardinality, "one");
assert.deepEqual(text.defaultConfig, { kind: "constant", value: "Кот" });
assert.equal(normalizeBasicFieldValue("text", "Пёс", text.validation), "Пёс");
assert.throws(
  () => normalizeBasicFieldValue("text", "Слишком длинно", text.validation),
  /value length/,
);
assert.ok(Object.isFrozen(text.validation));

const longText = normalizeBasicFieldDefinition({ dataType: "long_text" });
assert.equal(longText.validation.maxLength, 50000);
assert.deepEqual(longText.defaultConfig, { kind: "none" });

const number = normalizeBasicFieldDefinition({
  dataType: "number",
  validation: { scale: 3, minimum: "-10.250", maximum: "20.500" },
  defaultConfig: { kind: "constant", value: "12.340" },
});
assert.equal(number.defaultConfig.value, "12.34");
assert.equal(number.validation.minimum, "-10.25");
assert.equal(number.validation.maximum, "20.5");
assert.equal(normalizeBasicFieldValue("number", "-0.000", number.validation), "0");
assert.equal(normalizeBasicFieldValue("number", "20.500", number.validation), "20.5");
assert.throws(
  () => normalizeBasicFieldValue("number", "20.501", number.validation),
  /cannot exceed 20.5/,
);
assert.throws(
  () => normalizeBasicFieldValue("number", "-10.251", number.validation),
  /cannot be less than -10.25/,
);
assert.throws(
  () => normalizeBasicFieldDefinition({
    dataType: "money",
    validation: { minimum: "10", maximum: "9.99" },
  }),
  /minimum cannot exceed maximum/,
);
assert.throws(
  () => normalizeBasicFieldValue("number", "01.2", number.validation),
  /canonical decimal string/,
);
assert.throws(
  () => normalizeBasicFieldValue("number", "1.2345", number.validation),
  /no more than 3 decimals/,
);
assert.throws(
  () => normalizeBasicFieldValue("number", 1.2, number.validation),
  /canonical decimal string/,
);
assert.throws(
  () => normalizeBasicFieldValue("number", "1234567890123456", number.validation),
  /too many digits/,
);

const money = normalizeBasicFieldDefinition({ dataType: "money" });
assert.equal(money.validation.scale, 2);
assert.equal(normalizeBasicFieldValue("money", "1500.50", money.validation), "1500.5");

const percent = normalizeBasicFieldDefinition({ dataType: "percent" });
assert.equal(percent.validation.scale, 4);
assert.equal(normalizeBasicFieldValue("percent", "12.5000", percent.validation), "12.5");

const boolean = normalizeBasicFieldDefinition({
  dataType: "boolean",
  defaultConfig: { kind: "constant", value: false },
});
assert.equal(boolean.defaultConfig.value, false);
assert.equal(normalizeBasicFieldValue("boolean", true), true);
assert.throws(() => normalizeBasicFieldValue("boolean", 1), /true or false/);

assert.equal(normalizeBasicFieldValue("date", "2024-02-29"), "2024-02-29");
assert.throws(
  () => normalizeBasicFieldValue("date", "2023-02-29"),
  /real calendar date/,
);
assert.equal(
  normalizeBasicFieldValue("datetime", "2026-07-16T15:30:00+03:00"),
  "2026-07-16T12:30:00.000Z",
);
assert.throws(
  () => normalizeBasicFieldValue("datetime", "2026-07-16T15:30:00"),
  /with timezone/,
);
assert.throws(
  () => normalizeBasicFieldValue("datetime", "2026-07-16T25:00:00Z"),
  /invalid time/,
);

const select = normalizeBasicFieldDefinition({
  dataType: "select",
  validation: {
    options: [
      { code: "new", label: "Новый" },
      { code: "closed", label: "Закрыт", status: "deactivated" },
    ],
  },
  defaultConfig: { kind: "constant", value: "new" },
});
assert.equal(select.defaultConfig.value, "new");
assert.equal(normalizeBasicFieldValue("select", "NEW", select.validation), "new");
assert.throws(
  () => normalizeBasicFieldValue("select", "closed", select.validation),
  /not available/,
);
assert.equal(
  normalizeBasicFieldValue("select", "closed", select.validation, {
    allowInactiveOptions: true,
  }),
  "closed",
);

const multiSelect = normalizeBasicFieldDefinition({
  dataType: "multi_select",
  validation: {
    options: [
      { code: "cat", label: "Кошка" },
      { code: "dog", label: "Собака" },
    ],
  },
  defaultConfig: { kind: "constant", value: ["cat", "dog"] },
});
assert.equal(multiSelect.cardinality, "many");
assert.deepEqual(multiSelect.defaultConfig.value, ["cat", "dog"]);
assert.deepEqual(
  normalizeBasicFieldValue("multi_select", ["dog", "cat"], multiSelect.validation),
  ["dog", "cat"],
);
assert.throws(
  () => normalizeBasicFieldValue("multi_select", ["cat", "cat"], multiSelect.validation),
  /unique option codes/,
);

assert.equal(normalizeBasicFieldValue("date", null), null);
assert.throws(
  () => normalizeBasicFieldValue("date", null, {}, { allowNull: false }),
  /cannot be null/,
);
assert.throws(
  () => normalizeBasicFieldDefinition({ dataType: "phone" }),
  /dataType must be one of/,
);
assert.throws(
  () => normalizeBasicFieldDefinition({ dataType: "select", validation: {} }),
  /at least one option/,
);
assert.throws(
  () => normalizeBasicFieldDefinition({ dataType: "text", cardinality: "many" }),
  /must use cardinality one/,
);
assert.throws(
  () => normalizeBasicFieldDefinition({
    dataType: "select",
    validation: {
      options: [
        { code: "same", label: "Один" },
        { code: "same", label: "Два" },
      ],
    },
  }),
  /duplicate select option code/,
);
assert.throws(
  () => normalizeBasicFieldDefinition({
    dataType: "boolean",
    validation: { unexpected: true },
  }),
  /unsupported key/,
);

console.log(JSON.stringify({ ok: true, checks: 48 }));
