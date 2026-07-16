export const MASKED_FIELD_VALUE = "••••";

export function redactSensitiveFieldValues(values, fields, canViewSensitive) {
  const safe = { ...(values && typeof values === "object" ? values : {}) };
  if (canViewSensitive) return safe;
  for (const field of fields || []) {
    if ((field.isSensitive === true || field.is_sensitive === 1) && Object.hasOwn(safe, field.code)) {
      safe[field.code] = MASKED_FIELD_VALUE;
    }
  }
  return safe;
}

// Единственная граница подготовки record DTO для будущих AI tools: вызывающий
// передает уже permission-filtered fields, поэтому no-access поля не появляются.
export function sanitizeForAiContext(record, fields, canViewSensitive) {
  if (!record || typeof record !== "object") return record;
  return { ...record, values: redactSensitiveFieldValues(record.values, fields, canViewSensitive) };
}
