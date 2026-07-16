export const ROLE_OBJECT_DEFAULT_KEYS = Object.freeze([
  "view",
  "create",
  "update",
  "deactivate",
  "restore",
  "destroy",
]);

const COLUMN_BY_KEY = Object.freeze({
  view: "can_view",
  create: "can_create",
  update: "can_update",
  deactivate: "can_deactivate",
  restore: "can_restore",
  destroy: "can_destroy",
});

export function emptyRoleObjectDefaults(value = false) {
  return Object.fromEntries(ROLE_OBJECT_DEFAULT_KEYS.map((key) => [key, value]));
}

export function normalizeRoleObjectDefaults(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return Object.fromEntries(
    ROLE_OBJECT_DEFAULT_KEYS.map((key) => [key, source[key] === true]),
  );
}

export function roleObjectDefaultsFromRow(row, { owner = false } = {}) {
  if (owner) return emptyRoleObjectDefaults(true);
  return Object.fromEntries(
    ROLE_OBJECT_DEFAULT_KEYS.map((key) => [key, Number(row?.[COLUMN_BY_KEY[key]]) === 1]),
  );
}

export async function initializeRoleObjectDefaults(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS role_object_defaults (
      clinic_id INTEGER NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      role_id INTEGER NOT NULL REFERENCES clinic_roles(id) ON DELETE CASCADE,
      can_view INTEGER NOT NULL DEFAULT 0 CHECK(can_view IN (0,1)),
      can_create INTEGER NOT NULL DEFAULT 0 CHECK(can_create IN (0,1)),
      can_update INTEGER NOT NULL DEFAULT 0 CHECK(can_update IN (0,1)),
      can_deactivate INTEGER NOT NULL DEFAULT 0 CHECK(can_deactivate IN (0,1)),
      can_restore INTEGER NOT NULL DEFAULT 0 CHECK(can_restore IN (0,1)),
      can_destroy INTEGER NOT NULL DEFAULT 0 CHECK(can_destroy IN (0,1)),
      updated_by_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(clinic_id, role_id)
    );
    CREATE INDEX IF NOT EXISTS idx_role_object_defaults_role
      ON role_object_defaults(role_id, clinic_id);
  `);
}

export async function saveRoleObjectDefaults(
  db,
  { clinicId, roleId, defaults, accountId },
) {
  const value = normalizeRoleObjectDefaults(defaults);
  await db.run(
    `INSERT INTO role_object_defaults
      (clinic_id, role_id, can_view, can_create, can_update, can_deactivate, can_restore, can_destroy, updated_by_account_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(clinic_id, role_id) DO UPDATE SET
       can_view=excluded.can_view,
       can_create=excluded.can_create,
       can_update=excluded.can_update,
       can_deactivate=excluded.can_deactivate,
       can_restore=excluded.can_restore,
       can_destroy=excluded.can_destroy,
       updated_by_account_id=excluded.updated_by_account_id,
       updated_at=CURRENT_TIMESTAMP`,
    [
      clinicId,
      roleId,
      value.view ? 1 : 0,
      value.create ? 1 : 0,
      value.update ? 1 : 0,
      value.deactivate ? 1 : 0,
      value.restore ? 1 : 0,
      value.destroy ? 1 : 0,
      accountId || null,
    ],
  );
  return value;
}
