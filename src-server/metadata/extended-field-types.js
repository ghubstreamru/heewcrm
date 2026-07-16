export const EXTENDED_FIELD_DATA_TYPES = Object.freeze([
  "phone",
  "email",
  "url",
  "file",
  "actor",
  "relation",
]);

const CONTACT_FIELD_DATA_TYPES = Object.freeze(["phone", "email", "url"]);
const REFERENCE_FIELD_DATA_TYPES = Object.freeze(["file", "actor", "relation"]);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_LOCAL_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
const DOMAIN_LABEL_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export function normalizeExtendedFieldDefinition(input) {
  const dataType = requireExtendedDataType(input.dataType);
  const expectedCardinalities = CONTACT_FIELD_DATA_TYPES.includes(dataType)
    ? ["one"]
    : ["one", "many"];
  const cardinality = input.cardinality || "one";
  if (!expectedCardinalities.includes(cardinality)) {
    throw new TypeError(
      `${dataType} fields must use cardinality ${expectedCardinalities.join(" or ")}`,
    );
  }

  const validation = requirePlainObject(input.validation ?? {}, "validation");
  assertOnlyKeys(validation, [], "validation");
  const defaultConfig = normalizeDefaultConfig(
    dataType,
    input.defaultConfig,
    cardinality,
  );
  return Object.freeze({
    dataType,
    cardinality,
    defaultConfig: deepFreeze(defaultConfig),
    validation: Object.freeze({}),
  });
}

export async function normalizeExtendedFieldValue(
  dataType,
  value,
  {
    cardinality = "one",
    clinicId,
    resolveReference,
    allowNull = true,
    allowInactiveReferences = false,
  } = {},
) {
  const normalizedType = requireExtendedDataType(dataType);
  if (value === null) {
    if (!allowNull) throw new TypeError(`${normalizedType} value cannot be null`);
    return null;
  }

  if (CONTACT_FIELD_DATA_TYPES.includes(normalizedType)) {
    if (cardinality !== "one") {
      throw new TypeError(`${normalizedType} fields must use cardinality one`);
    }
    return normalizeContactValue(normalizedType, value);
  }

  if (!REFERENCE_FIELD_DATA_TYPES.includes(normalizedType)) {
    throw new TypeError(`unsupported extended data type: ${normalizedType}`);
  }
  requireClinicId(clinicId);
  if (typeof resolveReference !== "function") {
    throw new TypeError("server-side resolveReference is required");
  }
  if (cardinality !== "one" && cardinality !== "many") {
    throw new TypeError("reference cardinality must be one or many");
  }

  const inputValues = cardinality === "many" ? value : [value];
  if (!Array.isArray(inputValues)) {
    throw new TypeError(`${normalizedType} value must be an array for cardinality many`);
  }
  if (inputValues.length > 200) {
    throw new TypeError(`${normalizedType} value contains too many references`);
  }
  const normalizedIds = inputValues.map((item) =>
    normalizeReferenceId(normalizedType, item),
  );
  const uniqueKeys = new Set(normalizedIds.map((id) => `${typeof id}:${id}`));
  if (uniqueKeys.size !== normalizedIds.length) {
    throw new TypeError(`${normalizedType} value must contain unique record IDs`);
  }

  for (const id of normalizedIds) {
    const reference = await resolveReference({
      dataType: normalizedType,
      id,
      clinicId,
    });
    if (!reference || reference.exists === false) {
      throw new TypeError(`${normalizedType} reference was not found`);
    }
    if (reference.clinicId !== clinicId) {
      throw new TypeError(`${normalizedType} reference belongs to another clinic`);
    }
    if (reference.status !== "active" && !allowInactiveReferences) {
      throw new TypeError(`${normalizedType} reference is not active`);
    }
  }

  return cardinality === "many" ? Object.freeze(normalizedIds) : normalizedIds[0];
}

function requireExtendedDataType(value) {
  if (!EXTENDED_FIELD_DATA_TYPES.includes(value)) {
    throw new TypeError(
      `dataType must be one of: ${EXTENDED_FIELD_DATA_TYPES.join(", ")}`,
    );
  }
  return value;
}

function normalizeDefaultConfig(dataType, input, cardinality) {
  const config = requirePlainObject(input ?? {}, "defaultConfig");
  if (Object.keys(config).length === 0) return { kind: "none" };
  if (config.kind === "none") {
    assertOnlyKeys(config, ["kind"], "defaultConfig");
    return { kind: "none" };
  }
  if (REFERENCE_FIELD_DATA_TYPES.includes(dataType)) {
    throw new TypeError(`${dataType} fields cannot use a constant default`);
  }
  if (cardinality !== "one" || config.kind !== "constant") {
    throw new TypeError("defaultConfig.kind must be none or constant");
  }
  assertOnlyKeys(config, ["kind", "value"], "defaultConfig");
  if (!("value" in config)) {
    throw new TypeError("constant defaultConfig must contain value");
  }
  return {
    kind: "constant",
    value:
      config.value === null ? null : normalizeContactValue(dataType, config.value),
  };
}

function normalizeContactValue(dataType, value) {
  if (dataType === "phone") return normalizePhone(value);
  if (dataType === "email") return normalizeEmail(value);
  if (dataType === "url") return normalizeUrl(value);
  throw new TypeError(`unsupported contact data type: ${dataType}`);
}

function normalizePhone(value) {
  if (typeof value !== "string") {
    throw new TypeError("phone value must be an E.164 string");
  }
  const normalized = value.trim().replace(/[\s().-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    throw new TypeError("phone value must contain an explicit E.164 country code");
  }
  return normalized;
}

function normalizeEmail(value) {
  if (typeof value !== "string") throw new TypeError("email value must be a string");
  const normalized = value.trim().toLowerCase();
  if (normalized.length > 254 || normalized.includes("..")) {
    throw new TypeError("email value is invalid");
  }
  const separator = normalized.lastIndexOf("@");
  if (separator < 1 || separator === normalized.length - 1) {
    throw new TypeError("email value is invalid");
  }
  const local = normalized.slice(0, separator);
  const domain = normalized.slice(separator + 1);
  if (
    local.length > 64 ||
    local.startsWith(".") ||
    local.endsWith(".") ||
    !EMAIL_LOCAL_PATTERN.test(local)
  ) {
    throw new TypeError("email value is invalid");
  }
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some((label) => !DOMAIN_LABEL_PATTERN.test(label))) {
    throw new TypeError("email value is invalid");
  }
  return normalized;
}

function normalizeUrl(value) {
  if (typeof value !== "string" || value.length > 2048) {
    throw new TypeError("url value must be an absolute HTTP(S) URL");
  }
  let parsed;
  try {
    parsed = new URL(value.trim());
  } catch {
    throw new TypeError("url value must be an absolute HTTP(S) URL");
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.username ||
    parsed.password
  ) {
    throw new TypeError("url value must be HTTP(S) and cannot contain credentials");
  }
  const normalized = parsed.toString();
  if (normalized.length > 2048) throw new TypeError("url value is too long");
  return normalized;
}

function normalizeReferenceId(dataType, value) {
  if (dataType === "actor") {
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new TypeError("actor value must be a positive membership ID");
    }
    return value;
  }
  if (dataType === "file") {
    const id = String(value || "").trim().toLowerCase();
    if (!UUID_PATTERN.test(id)) throw new TypeError("file value must be a canonical UUID");
    return id;
  }
  if (Number.isSafeInteger(value) && value > 0) return value;
  const id = String(value || "").trim().toLowerCase();
  if (!UUID_PATTERN.test(id)) {
    throw new TypeError("relation value must be a positive system ID or canonical UUID");
  }
  return id;
}

function requireClinicId(clinicId) {
  if (!Number.isSafeInteger(clinicId) || clinicId <= 0) {
    throw new TypeError("clinicId must be a positive integer");
  }
}

function requirePlainObject(value, field) {
  const prototype =
    typeof value === "object" && value !== null
      ? Object.getPrototypeOf(value)
      : null;
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (prototype !== Object.prototype && prototype !== null)
  ) {
    throw new TypeError(`${field} must be an object`);
  }
  return value;
}

function assertOnlyKeys(value, allowedKeys, field) {
  const allowed = new Set(allowedKeys);
  const unknownKey = Object.keys(value).find((key) => !allowed.has(key));
  if (unknownKey) throw new TypeError(`${field} contains unsupported key: ${unknownKey}`);
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const nestedValue of Object.values(value)) deepFreeze(nestedValue);
  return Object.freeze(value);
}
