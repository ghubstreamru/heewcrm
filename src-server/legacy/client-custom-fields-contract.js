const CREATE_PROPERTIES = Object.freeze(["name", "fieldType", "options"]);
const UPDATE_PROPERTIES = Object.freeze(["name", "options"]);

export const LEGACY_CLIENT_CUSTOM_FIELD_TYPES = Object.freeze([
  "text",
  "number",
  "date",
  "boolean",
  "select",
]);

export const LEGACY_CLIENT_CUSTOM_FIELDS_API_CONTRACT = Object.freeze({
  version: 1,
  routes: Object.freeze({
    list: Object.freeze({ method: "GET", path: "/api/client-fields" }),
    create: Object.freeze({
      method: "POST",
      path: "/api/client-fields",
      bodyProperties: CREATE_PROPERTIES,
    }),
    update: Object.freeze({
      method: "PUT",
      path: "/api/client-fields/:id",
      bodyProperties: UPDATE_PROPERTIES,
    }),
    destroy: Object.freeze({
      method: "DELETE",
      path: "/api/client-fields/:id",
    }),
  }),
  fieldTypes: LEGACY_CLIENT_CUSTOM_FIELD_TYPES,
  fieldDtoProperties: Object.freeze([
    "id",
    "name",
    "fieldType",
    "options",
    "createdAt",
  ]),
  valuesContainer: "record<fieldId, scalar>",
});

function unsupportedProperties(payload, allowedProperties) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return [];
  }
  const allowed = new Set(allowedProperties);
  return Object.keys(payload).filter((key) => !allowed.has(key)).sort();
}

export function validateLegacyClientFieldDefinitionPayload(payload, operation) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return "Некорректное описание пользовательского поля клиента";
  }

  const allowedProperties = operation === "create"
    ? CREATE_PROPERTIES
    : UPDATE_PROPERTIES;
  const unsupported = unsupportedProperties(payload, allowedProperties);
  if (unsupported.length > 0) {
    return `Legacy-поля клиентов не поддерживают свойства: ${unsupported.join(", ")}`;
  }

  if (
    operation === "create"
    && payload.fieldType !== undefined
    && !LEGACY_CLIENT_CUSTOM_FIELD_TYPES.includes(String(payload.fieldType))
  ) {
    return "Недопустимый тип пользовательского поля клиента";
  }

  return null;
}

export function validateLegacyClientCustomValuesPayload(customValues) {
  if (customValues === undefined || customValues === null) return null;
  if (typeof customValues !== "object" || Array.isArray(customValues)) {
    return "Значения пользовательских полей клиента должны быть объектом";
  }

  for (const value of Object.values(customValues)) {
    if (
      value !== null
      && typeof value !== "string"
      && typeof value !== "number"
      && typeof value !== "boolean"
    ) {
      return "Legacy-поля клиентов поддерживают только скалярные значения";
    }
  }

  return null;
}
