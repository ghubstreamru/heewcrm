import {
  initializeSigningKeysTable,
  signExtensionManifest,
  verifyExtensionSignature,
} from "./extension-signer.js";

function parseJson(text, defaultValue = {}) {
  try {
    return JSON.parse(text);
  } catch {
    return defaultValue;
  }
}

/**
 * Инициализация схемы каталога, модерации и реестра подписей
 */
export async function initializeExtensionCatalog(db) {
  // 1. Инициализация реестра ключей
  await initializeSigningKeysTable(db);

  // 2. Добавление колонок в platform_extensions
  const peCols = await db.all("PRAGMA table_info(platform_extensions)");
  const peColNames = new Set(peCols.map((c) => c.name));

  const peAdditions = [
    { name: "review_status", sql: "ALTER TABLE platform_extensions ADD COLUMN review_status TEXT NOT NULL DEFAULT 'approved'" },
    { name: "reviewed_by_account_id", sql: "ALTER TABLE platform_extensions ADD COLUMN reviewed_by_account_id INTEGER" },
    { name: "reviewed_at", sql: "ALTER TABLE platform_extensions ADD COLUMN reviewed_at DATETIME" },
    { name: "review_notes", sql: "ALTER TABLE platform_extensions ADD COLUMN review_notes TEXT" },
    { name: "rejection_reason", sql: "ALTER TABLE platform_extensions ADD COLUMN rejection_reason TEXT" },
    { name: "signature_json", sql: "ALTER TABLE platform_extensions ADD COLUMN signature_json TEXT" },
    { name: "is_verified_publisher", sql: "ALTER TABLE platform_extensions ADD COLUMN is_verified_publisher INTEGER NOT NULL DEFAULT 0" },
  ];

  for (const col of peAdditions) {
    if (!peColNames.has(col.name)) {
      try {
        await db.run(col.sql);
      } catch {
        // Игнорируем ошибку повторного добавления
      }
    }
  }

  // 3. Добавление колонок в platform_extension_versions
  const pevCols = await db.all("PRAGMA table_info(platform_extension_versions)");
  const pevColNames = new Set(pevCols.map((c) => c.name));

  const pevAdditions = [
    { name: "review_status", sql: "ALTER TABLE platform_extension_versions ADD COLUMN review_status TEXT NOT NULL DEFAULT 'approved'" },
    { name: "signature_json", sql: "ALTER TABLE platform_extension_versions ADD COLUMN signature_json TEXT" },
    { name: "reviewed_by_account_id", sql: "ALTER TABLE platform_extension_versions ADD COLUMN reviewed_by_account_id INTEGER" },
    { name: "reviewed_at", sql: "ALTER TABLE platform_extension_versions ADD COLUMN reviewed_at DATETIME" },
    { name: "review_notes", sql: "ALTER TABLE platform_extension_versions ADD COLUMN review_notes TEXT" },
    { name: "rejection_reason", sql: "ALTER TABLE platform_extension_versions ADD COLUMN rejection_reason TEXT" },
  ];

  for (const col of pevAdditions) {
    if (!pevColNames.has(col.name)) {
      try {
        await db.run(col.sql);
      } catch {
        // Игнорируем ошибку повторного добавления
      }
    }
  }
}

/**
 * Отправка пакета расширения на ревью (модерацию)
 */
export async function submitExtensionForReview(db, { extensionId, version = null, accountId: _accountId = null, notes = "" }) {
  const ext = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
  if (!ext) {
    throw Object.assign(new Error(`Расширение «${extensionId}» не найдено в каталоге платформы`), {
      status: 404,
      code: "extension_not_found",
    });
  }

  const targetVersion = version || ext.version;
  const verRow = await db.get(
    "SELECT * FROM platform_extension_versions WHERE extension_id = ? AND version = ?",
    [extensionId, targetVersion]
  );

  const manifest = parseJson(verRow ? verRow.manifest_json : ext.manifest_json);

  // Валидация подписи перед отправкой на ревью
  const sigCheck = await verifyExtensionSignature(manifest, db);
  if (!sigCheck.valid) {
    throw Object.assign(
      new Error(`Нельзя отправить на ревью неподписанный или поврежденный пакет: ${sigCheck.reason}`),
      { status: 400, code: "extension_signature_invalid" }
    );
  }

  if (ext.review_status === "in_review") {
    throw Object.assign(new Error("Данный пакет расширения уже находится на рассмотрении модератора"), {
      status: 409,
      code: "already_in_review",
    });
  }

  await db.run(
    `UPDATE platform_extensions
     SET review_status = 'in_review', review_notes = ?, rejection_reason = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [notes, extensionId]
  );

  await db.run(
    `UPDATE platform_extension_versions
     SET review_status = 'in_review', review_notes = ?, rejection_reason = NULL
     WHERE extension_id = ? AND version = ?`,
    [notes, extensionId, targetVersion]
  );

  return {
    extensionId,
    version: targetVersion,
    reviewStatus: "in_review",
    notes,
    signature: sigCheck,
  };
}

/**
 * Одобрение расширения по результатам ревью
 */
export async function approveExtensionReview(db, { extensionId, version = null, accountId = null, notes = "" }) {
  const ext = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
  if (!ext) {
    throw Object.assign(new Error(`Расширение «${extensionId}» не найдено в каталоге платформы`), {
      status: 404,
      code: "extension_not_found",
    });
  }

  const targetVersion = version || ext.version;
  const verRow = await db.get(
    "SELECT * FROM platform_extension_versions WHERE extension_id = ? AND version = ?",
    [extensionId, targetVersion]
  );

  const manifest = parseJson(verRow ? verRow.manifest_json : ext.manifest_json);

  // Обязательная криптографическая проверка подписи перед одобрением
  const sigCheck = await verifyExtensionSignature(manifest, db);
  if (!sigCheck.valid) {
    throw Object.assign(
      new Error(`Нельзя одобрить пакет без валидной цифровой подписи: ${sigCheck.reason}`),
      { status: 400, code: "extension_signature_invalid" }
    );
  }

  const isVerified = sigCheck.valid ? 1 : 0;

  await db.run(
    `UPDATE platform_extensions
     SET review_status = 'approved',
         reviewed_by_account_id = ?,
         reviewed_at = CURRENT_TIMESTAMP,
         review_notes = ?,
         rejection_reason = NULL,
         is_verified_publisher = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [accountId, notes, isVerified, extensionId]
  );

  await db.run(
    `UPDATE platform_extension_versions
     SET review_status = 'approved',
         reviewed_by_account_id = ?,
         reviewed_at = CURRENT_TIMESTAMP,
         review_notes = ?,
         rejection_reason = NULL
     WHERE extension_id = ? AND version = ?`,
    [accountId, notes, extensionId, targetVersion]
  );

  return {
    extensionId,
    version: targetVersion,
    reviewStatus: "approved",
    reviewedByAccountId: accountId,
    reviewedAt: new Date().toISOString(),
    isVerifiedPublisher: Boolean(isVerified),
  };
}

/**
 * Отклонение расширения по результатам ревью
 */
export async function rejectExtensionReview(
  db,
  { extensionId, version = null, accountId = null, rejectionReason = "" }
) {
  if (!rejectionReason || typeof rejectionReason !== "string" || !rejectionReason.trim()) {
    throw Object.assign(new Error("Укажите причину отклонения публикации пакета"), {
      status: 400,
      code: "rejection_reason_required",
    });
  }

  const ext = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
  if (!ext) {
    throw Object.assign(new Error(`Расширение «${extensionId}» не найдено в каталоге платформы`), {
      status: 404,
      code: "extension_not_found",
    });
  }

  const targetVersion = version || ext.version;

  await db.run(
    `UPDATE platform_extensions
     SET review_status = 'rejected',
         reviewed_by_account_id = ?,
         reviewed_at = CURRENT_TIMESTAMP,
         rejection_reason = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [accountId, rejectionReason.trim(), extensionId]
  );

  await db.run(
    `UPDATE platform_extension_versions
     SET review_status = 'rejected',
         reviewed_by_account_id = ?,
         reviewed_at = CURRENT_TIMESTAMP,
         rejection_reason = ?
     WHERE extension_id = ? AND version = ?`,
    [accountId, rejectionReason.trim(), extensionId, targetVersion]
  );

  return {
    extensionId,
    version: targetVersion,
    reviewStatus: "rejected",
    rejectionReason: rejectionReason.trim(),
    reviewedByAccountId: accountId,
    reviewedAt: new Date().toISOString(),
  };
}

/**
 * Перевод расширения в статус устаревшего (deprecated)
 */
export async function deprecateExtension(db, { extensionId, accountId: _accountId = null, reason = "" }) {
  const ext = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
  if (!ext) {
    throw Object.assign(new Error(`Расширение «${extensionId}» не найдено в каталоге платформы`), {
      status: 404,
      code: "extension_not_found",
    });
  }

  await db.run(
    `UPDATE platform_extensions
     SET review_status = 'deprecated',
         review_notes = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [reason, extensionId]
  );

  await db.run(
    `UPDATE platform_extension_versions
     SET review_status = 'deprecated',
         review_notes = ?
     WHERE extension_id = ?`,
    [reason, extensionId]
  );

  return {
    extensionId,
    reviewStatus: "deprecated",
    reason,
  };
}

/**
 * Подписание манифеста зарегистрированного расширения платформенным ключом
 */
export async function signCatalogExtension(
  db,
  { extensionId, version = null, privateKeyPem = undefined, keyId = undefined }
) {
  const ext = await db.get("SELECT * FROM platform_extensions WHERE id = ?", [extensionId]);
  if (!ext) {
    throw Object.assign(new Error(`Расширение «${extensionId}» не найдено в каталоге платформы`), {
      status: 404,
      code: "extension_not_found",
    });
  }

  const targetVersion = version || ext.version;
  const verRow = await db.get(
    "SELECT * FROM platform_extension_versions WHERE extension_id = ? AND version = ?",
    [extensionId, targetVersion]
  );

  const manifest = parseJson(verRow ? verRow.manifest_json : ext.manifest_json);
  const signedManifest = signExtensionManifest(manifest, privateKeyPem, keyId);
  const sigJson = JSON.stringify(signedManifest.signature);
  const manifestJson = JSON.stringify(signedManifest);

  await db.run(
    `UPDATE platform_extension_versions
     SET manifest_json = ?, signature_json = ?
     WHERE extension_id = ? AND version = ?`,
    [manifestJson, sigJson, extensionId, targetVersion]
  );

  if (targetVersion === ext.version) {
    await db.run(
      `UPDATE platform_extensions
       SET manifest_json = ?, signature_json = ?, is_verified_publisher = 1, updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [manifestJson, sigJson, extensionId]
    );
  }

  return {
    extensionId,
    version: targetVersion,
    signature: signedManifest.signature,
    manifest: signedManifest,
  };
}

/**
 * Список всех расширений глобального каталога с фильтрацией по статусу модерации
 */
export async function listCatalogExtensions(db, { status = null, search = null } = {}) {
  let query = "SELECT * FROM platform_extensions WHERE 1=1";
  const params = [];

  if (status) {
    query += " AND review_status = ?";
    params.push(status);
  }

  if (search && typeof search === "string" && search.trim()) {
    query += " AND (id LIKE ? OR name LIKE ? OR description LIKE ?)";
    const s = `%${search.trim()}%`;
    params.push(s, s, s);
  }

  query += " ORDER BY is_official DESC, name ASC";

  const rows = await db.all(query, params);

  return rows.map((r) => {
    const manifest = parseJson(r.manifest_json);
    return {
      id: r.id,
      version: r.version,
      name: r.name,
      description: r.description,
      isOfficial: Boolean(r.is_official),
      reviewStatus: r.review_status || "approved",
      isVerifiedPublisher: Boolean(r.is_verified_publisher),
      reviewedAt: r.reviewed_at,
      reviewNotes: r.review_notes,
      rejectionReason: r.rejection_reason,
      signature: manifest.signature || null,
      manifest,
    };
  });
}
