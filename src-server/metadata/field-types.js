export const BASIC_FIELD_DATA_TYPES = Object.freeze([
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

const OPTION_CODE_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_PATTERN =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-](\d{2}):(\d{2}))$/;
const DECIMAL_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.(\d+))?$/;

const DEFAULT_SCALES = Object.freeze({ number: 6, money: 2, percent: 4 });
const TEXT_LIMITS = Object.freeze({ text: 2000, long_text: 50000 });

export function normalizeBasicFieldDefinition(
  input,
  { allowEmptySelectOptions = false } = {},
) {
  const dataType = requireBasicDataType(input.dataType);
  const expectedCardinality = dataType === "multi_select" ? "many" : "one";
  const cardinality = input.cardinality || expectedCardinality;
  if (cardinality !== expectedCardinality) {
    throw new TypeError(
      `${dataType} fields must use cardinality ${expectedCardinality}`,
    );
  }

  const validation = normalizeValidation(
    dataType,
    input.validation,
    allowEmptySelectOptions,
  );
  const defaultConfig = normalizeDefaultConfig(
    dataType,
    input.defaultConfig,
    validation,
  );
  return Object.freeze({
    dataType,
    cardinality,
    defaultConfig: deepFreeze(defaultConfig),
    validation: deepFreeze(validation),
  });
}

export function normalizeBasicFieldValue(
  dataType,
  value,
  validation = {},
  { allowNull = true, allowInactiveOptions = false } = {},
) {
  const normalizedType = requireBasicDataType(dataType);
  if (value === null) {
    if (!allowNull) throw new TypeError(`${normalizedType} value cannot be null`);
    return null;
  }

  switch (normalizedType) {
    case "text":
    case "long_text":
      return normalizeTextValue(normalizedType, value, validation);
    case "number":
    case "money":
    case "percent":
      return normalizeDecimalValue(normalizedType, value, validation);
    case "boolean":
      if (typeof value !== "boolean") {
        throw new TypeError("boolean value must be true or false");
      }
      return value;
    case "date":
      return normalizeDateValue(value);
    case "datetime":
      return normalizeDateTimeValue(value);
    case "select":
      return normalizeSelectValue(value, validation, allowInactiveOptions);
    case "multi_select":
      return normalizeMultiSelectValue(value, validation, allowInactiveOptions);
    default:
      throw new TypeError(`unsupported basic data type: ${normalizedType}`);
  }
}

function requireBasicDataType(value) {
  if (!BASIC_FIELD_DATA_TYPES.includes(value)) {
    throw new TypeError(
      `dataType must be one of: ${BASIC_FIELD_DATA_TYPES.join(", ")}`,
    );
  }
  return value;
}

function normalizeValidation(dataType, input, allowEmptySelectOptions) {
  const validation = requirePlainObject(input ?? {}, "validation");
  if (dataType === "text" || dataType === "long_text") {
    assertOnlyKeys(validation, ["minLength", "maxLength"], "validation");
    const hardLimit = TEXT_LIMITS[dataType];
    const minLength = normalizeInteger(validation.minLength ?? 0, "minLength", 0, hardLimit);
    const maxLength = normalizeInteger(
      validation.maxLength ?? hardLimit,
      "maxLength",
      1,
      hardLimit,
    );
    if (minLength > maxLength) {
      throw new TypeError("minLength cannot exceed maxLength");
    }
    return { minLength, maxLength };
  }

  if (dataType === "number" || dataType === "money" || dataType === "percent") {
    assertOnlyKeys(validation, ["scale", "minimum", "maximum"], "validation");
    const scale = normalizeInteger(
      validation.scale ?? DEFAULT_SCALES[dataType],
      "scale",
      0,
      6,
    );
    const minimum = validation.minimum === undefined
      ? null
      : normalizeDecimalValue(dataType, validation.minimum, { scale });
    const maximum = validation.maximum === undefined
      ? null
      : normalizeDecimalValue(dataType, validation.maximum, { scale });
    if (
      minimum !== null &&
      maximum !== null &&
      compareCanonicalDecimals(minimum, maximum, scale) > 0
    ) {
      throw new TypeError("minimum cannot exceed maximum");
    }
    return {
      scale,
      ...(minimum === null ? {} : { minimum }),
      ...(maximum === null ? {} : { maximum }),
    };
  }

  if (dataType === "select" || dataType === "multi_select") {
    assertOnlyKeys(validation, ["options"], "validation");
    const options = validation.options ?? [];
    if (!Array.isArray(options) || options.length > 200) {
      throw new TypeError("select options must be an array with no more than 200 items");
    }
    if (!allowEmptySelectOptions && options.length === 0) {
      throw new TypeError("select fields must contain at least one option");
    }
    const seenCodes = new Set();
    const normalizedOptions = options.map((option, index) => {
      const normalized = requirePlainObject(option, `options[${index}]`);
      assertOnlyKeys(normalized, ["code", "label", "status"], `options[${index}]`);
      const code = String(normalized.code || "").trim().toLowerCase();
      if (!OPTION_CODE_PATTERN.test(code)) {
        throw new TypeError(`options[${index}].code is invalid`);
      }
      if (seenCodes.has(code)) {
        throw new TypeError(`duplicate select option code: ${code}`);
      }
      seenCodes.add(code);
      const label = requireText(normalized.label, `options[${index}].label`, 120);
      const status = normalized.status || "active";
      if (status !== "active" && status !== "deactivated") {
        throw new TypeError(`options[${index}].status is invalid`);
      }
      return { code, label, status };
    });
    return { options: normalizedOptions };
  }

  assertOnlyKeys(validation, [], "validation");
  return {};
}

function normalizeDefaultConfig(dataType, input, validation) {
  const config = requirePlainObject(input ?? {}, "defaultConfig");
  if (Object.keys(config).length === 0) return { kind: "none" };
  if (config.kind === "none") {
    assertOnlyKeys(config, ["kind"], "defaultConfig");
    return { kind: "none" };
  }
  if (config.kind !== "constant") {
    throw new TypeError("defaultConfig.kind must be none or constant");
  }
  assertOnlyKeys(config, ["kind", "value"], "defaultConfig");
  if (!("value" in config)) {
    throw new TypeError("constant defaultConfig must contain value");
  }
  return {
    kind: "constant",
    value: normalizeBasicFieldValue(dataType, config.value, validation),
  };
}

function normalizeTextValue(dataType, value, validation) {
  if (typeof value !== "string") {
    throw new TypeError(`${dataType} value must be a string`);
  }
  const length = [...value].length;
  const minLength = validation.minLength ?? 0;
  const maxLength = validation.maxLength ?? TEXT_LIMITS[dataType];
  if (length < minLength || length > maxLength) {
    throw new TypeError(
      `${dataType} value length must be between ${minLength} and ${maxLength}`,
    );
  }
  return value;
}

function normalizeDecimalValue(dataType, value, validation) {
  if (typeof value !== "string" || !DECIMAL_PATTERN.test(value)) {
    throw new TypeError(`${dataType} value must be a canonical decimal string`);
  }
  const scale = validation.scale ?? DEFAULT_SCALES[dataType];
  const unsigned = value.startsWith("-") ? value.slice(1) : value;
  const [integerPart, fractionalPart = ""] = unsigned.split(".");
  if (fractionalPart.length > scale) {
    throw new TypeError(`${dataType} value supports no more than ${scale} decimals`);
  }
  if (integerPart.length + scale > 18) {
    throw new TypeError(`${dataType} value contains too many digits`);
  }
  const normalizedFraction = fractionalPart.replace(/0+$/, "");
  const isZero = /^0+$/.test(integerPart) && !/[1-9]/.test(normalizedFraction);
  const sign = value.startsWith("-") && !isZero ? "-" : "";
  const normalized = `${sign}${integerPart}${normalizedFraction ? `.${normalizedFraction}` : ""}`;
  if (
    validation.minimum !== undefined &&
    validation.minimum !== null &&
    compareCanonicalDecimals(normalized, validation.minimum, scale) < 0
  ) {
    throw new TypeError(`${dataType} value cannot be less than ${validation.minimum}`);
  }
  if (
    validation.maximum !== undefined &&
    validation.maximum !== null &&
    compareCanonicalDecimals(normalized, validation.maximum, scale) > 0
  ) {
    throw new TypeError(`${dataType} value cannot exceed ${validation.maximum}`);
  }
  return normalized;
}

function compareCanonicalDecimals(left, right, scale) {
  const toScaledInteger = (value) => {
    const negative = value.startsWith("-");
    const unsigned = negative ? value.slice(1) : value;
    const [integerPart, fractionalPart = ""] = unsigned.split(".");
    const digits = `${integerPart}${fractionalPart.padEnd(scale, "0")}`;
    const scaled = BigInt(digits || "0");
    return negative ? -scaled : scaled;
  };
  const leftValue = toScaledInteger(left);
  const rightValue = toScaledInteger(right);
  return leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0;
}

function normalizeDateValue(value) {
  if (typeof value !== "string") throw new TypeError("date value must be YYYY-MM-DD");
  const match = DATE_PATTERN.exec(value);
  if (!match) throw new TypeError("date value must be YYYY-MM-DD");
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new TypeError("date value must be a real calendar date");
  }
  return value;
}

function normalizeDateTimeValue(value) {
  if (typeof value !== "string") {
    throw new TypeError("datetime value must be an ISO string with timezone");
  }
  const match = DATETIME_PATTERN.exec(value);
  if (!match) throw new TypeError("datetime value must be an ISO string with timezone");
  normalizeDateValue(match[1]);
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = Number(match[4]);
  if (hour > 23 || minute > 59 || second > 59) {
    throw new TypeError("datetime value contains an invalid time");
  }
  if (match[5] !== "Z") {
    const offsetHour = Number(match[6]);
    const offsetMinute = Number(match[7]);
    if (offsetHour > 14 || offsetMinute > 59 || (offsetHour === 14 && offsetMinute !== 0)) {
      throw new TypeError("datetime value contains an invalid timezone offset");
    }
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new TypeError("datetime value is invalid");
  return new Date(timestamp).toISOString();
}

function normalizeSelectValue(value, validation, allowInactiveOptions) {
  if (typeof value !== "string") throw new TypeError("select value must be an option code");
  const code = value.trim().toLowerCase();
  const option = (validation.options || []).find((item) => item.code === code);
  if (!option || (!allowInactiveOptions && option.status !== "active")) {
    throw new TypeError(`select option is not available: ${code}`);
  }
  return code;
}

function normalizeMultiSelectValue(value, validation, allowInactiveOptions) {
  if (!Array.isArray(value)) {
    throw new TypeError("multi_select value must be an array of option codes");
  }
  if (value.length > 200) throw new TypeError("multi_select value contains too many options");
  const normalized = value.map((item) =>
    normalizeSelectValue(item, validation, allowInactiveOptions),
  );
  if (new Set(normalized).size !== normalized.length) {
    throw new TypeError("multi_select value must contain unique option codes");
  }
  return normalized;
}

function daysInMonth(year, month) {
  if (month === 2) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    return leap ? 29 : 28;
  }
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function normalizeInteger(value, field, minimum, maximum) {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new TypeError(`${field} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}

function requireText(value, field, maxLength) {
  const normalized = String(value || "").trim();
  if (!normalized || normalized.length > maxLength) {
    throw new TypeError(`${field} must contain 1-${maxLength} characters`);
  }
  return normalized;
}

function requirePlainObject(value, field) {
  const prototype = typeof value === "object" && value !== null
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
