const ALL_FIELD_DATA_TYPES = Object.freeze([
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

const NON_REFERENCE_DATA_TYPES = Object.freeze(
  ALL_FIELD_DATA_TYPES.filter(
    (dataType) => !["file", "actor", "relation"].includes(dataType),
  ),
);

export const FIELD_VALUE_SOURCE_CONTRACTS = deepFreeze({
  system: {
    creationOwner: "system_manifest",
    valueMode: "native",
    allowedDataTypes: ALL_FIELD_DATA_TYPES,
    allowedCardinalities: ["one", "many"],
    allowsConstantDefault: true,
    requiresProtection: true,
  },
  manual: {
    creationOwner: "field_registry",
    valueMode: "stored",
    allowedDataTypes: ALL_FIELD_DATA_TYPES.filter(
      (dataType) => dataType !== "relation",
    ),
    allowedCardinalities: ["one", "many"],
    allowsConstantDefault: true,
    requiresProtection: false,
  },
  dictionary: {
    creationOwner: "dictionary_engine",
    valueMode: "stored_code",
    allowedDataTypes: ["select", "multi_select"],
    allowedCardinalities: ["one", "many"],
    allowsConstantDefault: true,
    requiresProtection: false,
  },
  relation: {
    creationOwner: "relation_engine",
    valueMode: "stored_reference",
    allowedDataTypes: ["relation"],
    allowedCardinalities: ["one", "many"],
    allowsConstantDefault: false,
    requiresProtection: false,
  },
  formula: {
    creationOwner: "formula_engine",
    valueMode: "computed",
    allowedDataTypes: NON_REFERENCE_DATA_TYPES,
    allowedCardinalities: ["one"],
    allowsConstantDefault: false,
    requiresProtection: false,
  },
  rollup: {
    creationOwner: "rollup_engine",
    valueMode: "computed_aggregate",
    allowedDataTypes: ["number", "money", "percent", "date", "datetime"],
    allowedCardinalities: ["one"],
    allowsConstantDefault: false,
    requiresProtection: false,
  },
});

export const FIELD_VALUE_SOURCES = Object.freeze(
  Object.keys(FIELD_VALUE_SOURCE_CONTRACTS),
);

export function normalizeFieldValueSource(input, expectedCreationOwner) {
  const source = input?.source;
  const contract = FIELD_VALUE_SOURCE_CONTRACTS[source];
  if (!contract) {
    throw new TypeError(`source must be one of: ${FIELD_VALUE_SOURCES.join(", ")}`);
  }
  if (contract.creationOwner !== expectedCreationOwner) {
    throw new TypeError(
      `${source} field definitions can only be created by ${contract.creationOwner}`,
    );
  }
  if (!contract.allowedDataTypes.includes(input.dataType)) {
    throw new TypeError(`${source} source cannot produce ${input.dataType} values`);
  }
  const cardinality = input.cardinality || "one";
  if (!contract.allowedCardinalities.includes(cardinality)) {
    throw new TypeError(`${source} source cannot use cardinality ${cardinality}`);
  }
  if (
    source === "dictionary" &&
    cardinality !== (input.dataType === "multi_select" ? "many" : "one")
  ) {
    throw new TypeError(
      `dictionary ${input.dataType} source cannot use cardinality ${cardinality}`,
    );
  }
  const defaultKind = input.defaultConfig?.kind || "none";
  if (!contract.allowsConstantDefault && defaultKind === "constant") {
    throw new TypeError(`${source} source cannot use a constant default`);
  }
  const isProtected = input.isProtected === true;
  if (isProtected !== contract.requiresProtection) {
    throw new TypeError(
      contract.requiresProtection
        ? `${source} source must be protected`
        : `${source} source cannot be protected`,
    );
  }
  return contract;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const nestedValue of Object.values(value)) deepFreeze(nestedValue);
  return Object.freeze(value);
}
