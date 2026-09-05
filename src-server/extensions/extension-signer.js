import crypto from "node:crypto";

export const HEEW_ROOT_KEY_ID = "heew-root-key-2026";
export const HEEW_ROOT_KEY_NAME = "Официальный корневой ключ Heew Platform";
export const HEEW_ROOT_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAzuO/QTG1sm6O85sjcXv4GFrbq20In/7UjbXzoecu6vw=
-----END PUBLIC KEY-----
`;
export const HEEW_ROOT_PRIVATE_KEY_PEM = `-----BEGIN PRIVATE KEY-----
MC4CAQAwBQYDK2VwBCIEIFbpd9yPwSFVjrVT6OGq4iEcZeV6U6XV9x5UfgVepiAR
-----END PRIVATE KEY-----
`;

/**
 * Рекурсивная сортировка ключей объекта для детерминированной сериализации
 */
export function deepSortKeys(obj) {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(deepSortKeys);
  }
  const sortedKeys = Object.keys(obj).sort();
  const result = {};
  for (const key of sortedKeys) {
    if (key === "signature") continue; // Исключаем конверт подписи из канонизации
    result[key] = deepSortKeys(obj[key]);
  }
  return result;
}

/**
 * Канонизация манифеста в детерминированную строку JSON
 */
export function canonicalizeManifest(manifest) {
  const sorted = deepSortKeys(manifest);
  return JSON.stringify(sorted);
}

/**
 * Вычисление SHA-256 хэша канонического манифеста
 */
export function computeManifestDigest(manifest) {
  const canonical = canonicalizeManifest(manifest);
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Генерация пары ключей Ed25519 для подписи расширений
 */
export function generateSigningKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

/**
 * Инициализация реестра публичных ключей доверенных издателей
 */
export async function initializeSigningKeysTable(db) {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS platform_extension_signing_keys (
      key_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      public_key_pem TEXT NOT NULL,
      algorithm TEXT NOT NULL DEFAULT 'ed25519',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'revoked')),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      revoked_at DATETIME
    );
  `);

  const existingRoot = await db.get(
    "SELECT key_id FROM platform_extension_signing_keys WHERE key_id = ?",
    [HEEW_ROOT_KEY_ID]
  );

  if (!existingRoot) {
    await db.run(
      `INSERT INTO platform_extension_signing_keys (key_id, name, public_key_pem, algorithm, status)
       VALUES (?, ?, ?, 'ed25519', 'active')`,
      [HEEW_ROOT_KEY_ID, HEEW_ROOT_KEY_NAME, HEEW_ROOT_PUBLIC_KEY_PEM]
    );
  }
}

/**
 * Подписание манифеста расширения цифровой подписью Ed25519
 */
export function signExtensionManifest(
  manifest,
  privateKeyPem = HEEW_ROOT_PRIVATE_KEY_PEM,
  keyId = HEEW_ROOT_KEY_ID
) {
  const canonical = canonicalizeManifest(manifest);
  const canonicalDigest = crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
  const signatureBuffer = crypto.sign(null, Buffer.from(canonical, "utf8"), privateKeyPem);

  const signatureEnvelope = {
    algorithm: "ed25519",
    keyId,
    value: signatureBuffer.toString("base64"),
    canonicalDigest,
    signedAt: new Date().toISOString(),
  };

  return {
    ...manifest,
    signature: signatureEnvelope,
  };
}

/**
 * Проверка цифровой подписи пакета расширения
 */
export async function verifyExtensionSignature(manifest, dbOrKeys = null) {
  if (!manifest || typeof manifest !== "object") {
    return { valid: false, reason: "Манифест расширения не передан или поврежден" };
  }

  const envelope = manifest.signature;
  if (!envelope || typeof envelope !== "object") {
    return { valid: false, reason: "Подпись пакета отсутствует" };
  }

  if (envelope.algorithm !== "ed25519") {
    return {
      valid: false,
      reason: `Неподдерживаемый алгоритм подписи: «${envelope.algorithm || "не указан"}», ожидается «ed25519»`,
    };
  }

  if (!envelope.keyId || !envelope.value) {
    return { valid: false, reason: "Неполные параметры конверта цифровой подписи" };
  }

  let keyRecord = null;

  if (dbOrKeys && typeof dbOrKeys.get === "function") {
    keyRecord = await dbOrKeys.get(
      "SELECT * FROM platform_extension_signing_keys WHERE key_id = ?",
      [envelope.keyId]
    );
  } else if (Array.isArray(dbOrKeys)) {
    keyRecord = dbOrKeys.find((k) => k.key_id === envelope.keyId);
  }

  // Fallback к встроенному официальному корневому ключу
  if (!keyRecord && envelope.keyId === HEEW_ROOT_KEY_ID) {
    keyRecord = {
      key_id: HEEW_ROOT_KEY_ID,
      name: HEEW_ROOT_KEY_NAME,
      public_key_pem: HEEW_ROOT_PUBLIC_KEY_PEM,
      algorithm: "ed25519",
      status: "active",
    };
  }

  if (!keyRecord) {
    return {
      valid: false,
      reason: `Ключ подписи «${envelope.keyId}» не зарегистрирован в доверенном реестре`,
    };
  }

  if (keyRecord.status === "revoked") {
    return {
      valid: false,
      reason: `Ключ подписи «${envelope.keyId}» был отозван администратором платформы`,
    };
  }

  const canonical = canonicalizeManifest(manifest);
  const actualDigest = crypto.createHash("sha256").update(canonical, "utf8").digest("hex");

  if (envelope.canonicalDigest && envelope.canonicalDigest !== actualDigest) {
    return {
      valid: false,
      reason: "Контрольная сумма манифеста не совпадает (манифест был модифицирован после подписания)",
      expectedDigest: envelope.canonicalDigest,
      actualDigest,
    };
  }

  try {
    const verified = crypto.verify(
      null,
      Buffer.from(canonical, "utf8"),
      keyRecord.public_key_pem,
      Buffer.from(envelope.value, "base64")
    );

    if (!verified) {
      return { valid: false, reason: "Криптографическая подпись Ed25519 недействительна" };
    }

    return {
      valid: true,
      keyId: keyRecord.key_id,
      keyName: keyRecord.name,
      canonicalDigest: actualDigest,
      signedAt: envelope.signedAt,
      isOfficialRoot: keyRecord.key_id === HEEW_ROOT_KEY_ID,
    };
  } catch (err) {
    return {
      valid: false,
      reason: `Ошибка верификации криптографической подписи: ${err.message}`,
    };
  }
}

/**
 * Регистрация нового доверенного публичного ключа подписи
 */
export async function registerSigningKey(db, { keyId, name, publicKeyPem, algorithm = "ed25519" }) {
  if (!keyId || typeof keyId !== "string" || !keyId.trim()) {
    throw Object.assign(new Error("Не указан идентификатор ключа (keyId)"), { status: 400, code: "invalid_key_id" });
  }
  if (!name || typeof name !== "string" || !name.trim()) {
    throw Object.assign(new Error("Не указано название ключа или издателя"), { status: 400, code: "invalid_key_name" });
  }
  if (!publicKeyPem || typeof publicKeyPem !== "string" || !publicKeyPem.includes("BEGIN PUBLIC KEY")) {
    throw Object.assign(new Error("Некорректный формат публичного ключа PEM"), { status: 400, code: "invalid_public_key" });
  }

  const existing = await db.get(
    "SELECT key_id FROM platform_extension_signing_keys WHERE key_id = ?",
    [keyId.trim()]
  );
  if (existing) {
    throw Object.assign(new Error(`Ключ подписи с идентификатором «${keyId.trim()}» уже зарегистрирован`), {
      status: 409,
      code: "key_already_exists",
    });
  }

  await db.run(
    `INSERT INTO platform_extension_signing_keys (key_id, name, public_key_pem, algorithm, status)
     VALUES (?, ?, ?, ?, 'active')`,
    [keyId.trim(), name.trim(), publicKeyPem.trim(), algorithm]
  );

  return {
    keyId: keyId.trim(),
    name: name.trim(),
    algorithm,
    status: "active",
  };
}

/**
 * Отзыв публичного ключа подписи
 */
export async function revokeSigningKey(db, keyId) {
  if (!keyId || typeof keyId !== "string") {
    throw Object.assign(new Error("Идентификатор ключа не указан"), { status: 400, code: "invalid_key_id" });
  }

  const existing = await db.get(
    "SELECT * FROM platform_extension_signing_keys WHERE key_id = ?",
    [keyId]
  );
  if (!existing) {
    throw Object.assign(new Error(`Ключ «${keyId}» не найден`), { status: 404, code: "key_not_found" });
  }

  if (existing.status === "revoked") {
    return { keyId, status: "revoked", alreadyRevoked: true };
  }

  await db.run(
    "UPDATE platform_extension_signing_keys SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP WHERE key_id = ?",
    [keyId]
  );

  return { keyId, status: "revoked", revokedAt: new Date().toISOString() };
}

/**
 * Список зарегистрированных ключей подписи
 */
export async function listSigningKeys(db) {
  const rows = await db.all(
    "SELECT key_id, name, algorithm, status, created_at, revoked_at FROM platform_extension_signing_keys ORDER BY created_at DESC"
  );
  return rows.map((r) => ({
    keyId: r.key_id,
    name: r.name,
    algorithm: r.algorithm,
    status: r.status,
    createdAt: r.created_at,
    revokedAt: r.revoked_at,
    isOfficialRoot: r.key_id === HEEW_ROOT_KEY_ID,
  }));
}
