import crypto from 'node:crypto';
import path from 'node:path';
import { readFile, writeFile, chmod } from 'node:fs/promises';

const MAGIC_HEADER = Buffer.from('HEEW_ENC_V1'); // 11 bytes

function getMasterSecretFilePath() {
  return process.env.HEEW_STORAGE_KEY_FILE || path.join(process.cwd(), '.heew-storage-key');
}

/**
 * Retrieves or initializes the 256-bit storage master encryption key
 * @returns {Promise<Buffer>}
 */
export async function getStorageMasterKey() {
  if (process.env.HEEW_STORAGE_ENCRYPTION_KEY) {
    return crypto.createHash('sha256').update(process.env.HEEW_STORAGE_ENCRYPTION_KEY).digest();
  }

  const filePath = getMasterSecretFilePath();
  try {
    const raw = await readFile(filePath, 'utf8');
    return Buffer.from(raw.trim(), 'base64');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const newKey = crypto.randomBytes(32);
    try {
      await writeFile(filePath, newKey.toString('base64'), { mode: 0o600, flag: 'wx' });
      await chmod(filePath, 0o600);
    } catch {
      // In concurrent or read-only environments, return in-memory key
    }
    return newKey;
  }
}

/**
 * Derives a cryptographically isolated 256-bit AES key for a specific clinic (tenant)
 * Uses HKDF-SHA256 with tenant-scoped salt and info
 * @param {number|string} clinicId
 * @param {Buffer} masterKey
 * @returns {Buffer}
 */
export function deriveTenantKey(clinicId, masterKey) {
  if (!clinicId) {
    throw new Error('[CRITICAL] clinicId is required to derive tenant encryption key');
  }
  if (!masterKey || !Buffer.isBuffer(masterKey)) {
    throw new Error('[CRITICAL] Valid Buffer masterKey is required for key derivation');
  }

  const salt = Buffer.from(`heew_tenant_salt_${clinicId}`, 'utf8');
  const info = Buffer.from(`heew_storage_tenant_aes256_${clinicId}`, 'utf8');

  return Buffer.from(crypto.hkdfSync('sha256', masterKey, salt, info, 32));
}

/**
 * Encrypts a binary buffer using AES-256-GCM with a tenant-derived key
 * Container structure: [MAGIC_HEADER 11B][IV 12B][TAG 16B][CIPHERTEXT ...]
 * @param {Buffer} buffer
 * @param {Buffer|ArrayBuffer} tenantKey
 * @returns {Buffer}
 */
export function encryptBuffer(buffer, tenantKey) {
  if (!Buffer.isBuffer(buffer)) {
    buffer = Buffer.from(buffer);
  }
  const keyBuf = Buffer.isBuffer(tenantKey) ? tenantKey : Buffer.from(tenantKey);
  if (!keyBuf || keyBuf.length !== 32) {
    throw new Error('[CRITICAL] 32-byte tenantKey is required for AES-256-GCM');
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);

  const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([MAGIC_HEADER, iv, tag, ciphertext]);
}

/**
 * Decrypts a binary buffer previously encrypted by encryptBuffer
 * Validates magic bytes, extracts IV and auth tag, and performs authenticated decryption
 * @param {Buffer} encryptedBuffer
 * @param {Buffer|ArrayBuffer} tenantKey
 * @returns {Buffer}
 */
export function decryptBuffer(encryptedBuffer, tenantKey) {
  if (!Buffer.isBuffer(encryptedBuffer)) {
    encryptedBuffer = Buffer.from(encryptedBuffer);
  }
  const keyBuf = Buffer.isBuffer(tenantKey) ? tenantKey : Buffer.from(tenantKey);
  if (!keyBuf || keyBuf.length !== 32) {
    throw new Error('[CRITICAL] 32-byte tenantKey is required for AES-256-GCM');
  }

  const minLength = MAGIC_HEADER.length + 12 + 16;
  if (encryptedBuffer.length < minLength) {
    throw new Error('[CRITICAL] Buffer too small to be a valid encrypted object');
  }

  const header = encryptedBuffer.subarray(0, MAGIC_HEADER.length);
  if (!header.equals(MAGIC_HEADER)) {
    throw new Error('[CRITICAL] Invalid encrypted object format: magic header mismatch');
  }

  const iv = encryptedBuffer.subarray(MAGIC_HEADER.length, MAGIC_HEADER.length + 12);
  const tag = encryptedBuffer.subarray(MAGIC_HEADER.length + 12, MAGIC_HEADER.length + 28);
  const ciphertext = encryptedBuffer.subarray(MAGIC_HEADER.length + 28);

  const decipher = crypto.createDecipheriv('aes-256-gcm', tenantKey, iv);
  decipher.setAuthTag(tag);

  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch (error) {
    throw new Error(`[CRITICAL] Decryption failed: authentication tag verification error (${error.message})`);
  }
}

/**
 * Checks whether a buffer contains the HEEW_ENC_V1 magic header
 * @param {Buffer} buffer
 * @returns {boolean}
 */
export function isEncryptedBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < MAGIC_HEADER.length) return false;
  return buffer.subarray(0, MAGIC_HEADER.length).equals(MAGIC_HEADER);
}

/**
 * Generates an HMAC-SHA256 signature for a signed URL
 * @param {object} params
 * @param {number|string} params.clinicId
 * @param {number|string} [params.fileId]
 * @param {string} [params.storageKey]
 * @param {'download'|'upload'} params.action
 * @param {number} params.expires Unix timestamp in seconds
 * @param {Buffer|string} secretKey
 * @returns {string} base64url encoded HMAC
 */
export function computeSignedUrlSignature({ clinicId, fileId = '', storageKey = '', action, expires, secretKey }) {
  const payload = `${clinicId}:${fileId}:${storageKey}:${action}:${expires}`;
  return crypto.createHmac('sha256', secretKey).update(payload).digest('base64url');
}

/**
 * Generates a signed URL for secure, temporary file operations
 * @param {object} options
 * @param {number|string} options.clinicId
 * @param {number|string} [options.fileId]
 * @param {string} [options.storageKey]
 * @param {'download'|'upload'} [options.action='download']
 * @param {number} [options.expiresInSeconds=900] 15 minutes default
 * @param {Buffer|string} [options.secretKey]
 * @returns {object} { url, expires, signature, action, fileId, clinicId }
 */
export function generateSignedUrl({
  clinicId,
  fileId = '',
  storageKey = '',
  action = 'download',
  expiresInSeconds = 900,
  secretKey,
}) {
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for signed URL');
  if (!secretKey) throw new Error('[CRITICAL] secretKey is required for signed URL generation');

  const nowSec = Math.floor(Date.now() / 1000);
  const expires = nowSec + expiresInSeconds;

  const signature = computeSignedUrlSignature({
    clinicId,
    fileId,
    storageKey,
    action,
    expires,
    secretKey,
  });

  const queryParams = new URLSearchParams({
    action,
    clinicId: String(clinicId),
    expires: String(expires),
    sig: signature,
  });

  if (fileId) queryParams.set('fileId', String(fileId));
  if (storageKey) queryParams.set('key', storageKey);

  const url = `/api/storage/signed?${queryParams.toString()}`;

  return {
    url,
    expires,
    signature,
    action,
    fileId: fileId ? String(fileId) : null,
    storageKey: storageKey || null,
    clinicId: Number(clinicId),
  };
}

/**
 * Validates an HMAC-SHA256 signed URL request
 * Checks expiration and constant-time signature match
 * @param {object} params
 * @param {number|string} params.clinicId
 * @param {number|string} [params.fileId]
 * @param {string} [params.storageKey]
 * @param {'download'|'upload'} params.action
 * @param {number|string} params.expires Unix timestamp in seconds
 * @param {string} params.signature
 * @param {Buffer|string} params.secretKey
 * @returns {{ valid: boolean, reason?: string }}
 */
export function verifySignedUrl({
  clinicId,
  fileId = '',
  storageKey = '',
  action,
  expires,
  signature,
  secretKey,
}) {
  if (!clinicId || !action || !expires || !signature || !secretKey) {
    return { valid: false, reason: 'missing_parameters' };
  }

  const exp = parseInt(expires, 10);
  if (Number.isNaN(exp)) {
    return { valid: false, reason: 'invalid_expiration_format' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec > exp) {
    return { valid: false, reason: 'expired' };
  }

  const expectedSignature = computeSignedUrlSignature({
    clinicId,
    fileId,
    storageKey,
    action,
    expires: exp,
    secretKey,
  });

  // Constant-time comparison to prevent timing attacks
  const sigBuf = Buffer.from(signature, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');

  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, reason: 'signature_mismatch' };
  }

  return { valid: true };
}
