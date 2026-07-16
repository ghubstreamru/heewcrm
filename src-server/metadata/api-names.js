const API_NAME_PATTERN = /^[a-z][a-z0-9_]{1,62}$/;

export const OBJECT_RESERVED_API_NAMES = Object.freeze([
  "admin",
  "api",
  "auth",
  "constructor",
  "health",
  "metadata",
  "prototype",
  "schema",
  "system",
]);

export const FIELD_RESERVED_API_NAMES = Object.freeze([
  "clinic_id",
  "constructor",
  "created_at",
  "created_by",
  "fields",
  "id",
  "object_definition_id",
  "position",
  "prototype",
  "record_id",
  "schema_version",
  "status",
  "updated_at",
  "values",
]);

const RESERVED_NAMES = Object.freeze({
  object: new Set(OBJECT_RESERVED_API_NAMES),
  field: new Set(FIELD_RESERVED_API_NAMES),
});

export function normalizeDefinitionApiName(value, entityType) {
  requireEntityType(entityType);
  const apiName = String(value || "").trim().toLowerCase();
  if (!API_NAME_PATTERN.test(apiName)) {
    throw new TypeError(
      `${entityType} apiName must contain 2-63 lowercase Latin letters, digits or underscores and start with a letter`,
    );
  }
  return apiName;
}

export function resolveDefinitionApiName(
  input,
  entityType,
  { allowReserved = false } = {},
) {
  requireEntityType(entityType);
  const hasCode = input?.code !== undefined && input?.code !== null;
  const hasApiName = input?.apiName !== undefined && input?.apiName !== null;
  if (!hasCode && !hasApiName) {
    throw new TypeError(`${entityType} apiName is required`);
  }
  const code = hasCode
    ? normalizeDefinitionApiName(input.code, entityType)
    : null;
  const apiName = hasApiName
    ? normalizeDefinitionApiName(input.apiName, entityType)
    : code;
  if (code !== null && code !== apiName) {
    throw new TypeError(`${entityType} code and apiName must match`);
  }
  if (!allowReserved && RESERVED_NAMES[entityType].has(apiName)) {
    throw new TypeError(`${entityType} apiName is reserved: ${apiName}`);
  }
  return apiName;
}

export function formatReservedApiNamesForSql(names) {
  if (!Array.isArray(names) || names.length === 0) {
    throw new TypeError("reserved API names must be a non-empty array");
  }
  return names.map((name) => `'${name.replaceAll("'", "''")}'`).join(", ");
}

function requireEntityType(entityType) {
  if (entityType !== "object" && entityType !== "field") {
    throw new TypeError("entityType must be object or field");
  }
}
