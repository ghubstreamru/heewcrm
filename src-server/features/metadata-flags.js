export const METADATA_FEATURE_FLAG_CATALOG = Object.freeze([
  Object.freeze({
    code: "metadata_registry_read",
    label: "Чтение metadata registry",
    description: "Разрешает чтение опубликованной metadata schema новым runtime.",
    risk: "low",
    dependencies: Object.freeze([]),
  }),
  Object.freeze({
    code: "metadata_shadow_read",
    label: "Теневое чтение metadata",
    description: "Сравнивает результат нового adapter с текущим legacy read path.",
    risk: "medium",
    dependencies: Object.freeze(["metadata_registry_read"]),
  }),
  Object.freeze({
    code: "metadata_ui",
    label: "Новый metadata UI",
    description: "Показывает новый интерфейс metadata только выбранной клинике.",
    risk: "medium",
    dependencies: Object.freeze(["metadata_registry_read"]),
  }),
  Object.freeze({
    code: "metadata_write",
    label: "Запись через metadata adapter",
    description: "Назначает новый metadata adapter владельцем записи.",
    risk: "critical",
    dependencies: Object.freeze(["metadata_shadow_read"]),
  }),
]);

export async function initializeMetadataFeatureFlags(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS clinic_feature_flags (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      flag_code TEXT NOT NULL,
      enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0, 1)),
      reason TEXT NOT NULL DEFAULT '',
      updated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(clinic_id, flag_code)
    );

    CREATE INDEX IF NOT EXISTS idx_clinic_feature_flags_updated
      ON clinic_feature_flags(clinic_id, updated_at);
  `);
}

export function resolveMetadataFeatureFlags(rows, { globallyDisabled = false } = {}) {
  const stored = new Map(
    rows
      .filter((row) => METADATA_FEATURE_FLAG_CATALOG.some((flag) => flag.code === row.flagCode))
      .map((row) => [row.flagCode, row]),
  );
  const items = METADATA_FEATURE_FLAG_CATALOG.map((definition) => {
    const row = stored.get(definition.code);
    const storedEnabled = row?.enabled === 1 || row?.enabled === true;
    return {
      ...definition,
      storedEnabled,
      effectiveEnabled: storedEnabled && !globallyDisabled,
      reason: row?.reason || "",
      updatedAt: row?.updatedAt || null,
    };
  });
  return {
    globallyDisabled,
    flags: Object.fromEntries(items.map((item) => [item.code, item.effectiveEnabled])),
    items,
  };
}

export async function loadMetadataFeatureFlags(
  db,
  clinicId,
  { globallyDisabled = false } = {},
) {
  const rows = await db.all(
    `SELECT flag_code AS flagCode, enabled, reason, updated_at AS updatedAt
     FROM clinic_feature_flags WHERE clinic_id = ?`,
    [clinicId],
  );
  return resolveMetadataFeatureFlags(rows, { globallyDisabled });
}

export function validateMetadataFeatureFlagTransition(state, code, enabled) {
  const target = state.items.find((item) => item.code === code);
  if (!target) return { status: 404, error: "Feature flag не найден" };

  if (enabled) {
    const missingDependencies = target.dependencies.filter(
      (dependency) => !state.items.find((item) => item.code === dependency)?.storedEnabled,
    );
    if (missingDependencies.length > 0) {
      return {
        status: 409,
        error: `Сначала включите зависимости: ${missingDependencies.join(", ")}`,
      };
    }
  } else {
    const activeDependents = state.items
      .filter((item) => item.storedEnabled && item.dependencies.includes(code))
      .map((item) => item.code);
    if (activeDependents.length > 0) {
      return {
        status: 409,
        error: `Сначала выключите зависимые flags: ${activeDependents.join(", ")}`,
      };
    }
  }

  return null;
}
