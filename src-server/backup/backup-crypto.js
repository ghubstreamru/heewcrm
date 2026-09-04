import crypto from 'node:crypto';
import path from 'node:path';
import { readFile, writeFile, chmod } from 'node:fs/promises';
import fs from 'node:fs';

export const BACKUP_MAGIC_HEADER = Buffer.from('HEEW_BAK_V1'); // 11 bytes

function getBackupKeyFilePath() {
  return process.env.HEEW_BACKUP_KEY_FILE || path.join(process.cwd(), '.heew-backup-key');
}

/**
 * Retrieves or initializes the 256-bit backup master encryption key
 * @returns {Promise<Buffer>}
 */
export async function getBackupMasterKey() {
  if (process.env.HEEW_BACKUP_ENCRYPTION_KEY) {
    return crypto.createHash('sha256').update(process.env.HEEW_BACKUP_ENCRYPTION_KEY).digest();
  }

  const filePath = getBackupKeyFilePath();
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
 * Derives a cryptographically isolated 256-bit AES-256 key for backups
 * Uses HKDF-SHA256 with backup-specific salt and info
 * @param {Buffer} masterKey
 * @param {string} [context='database_backup']
 * @returns {Buffer}
 */
export function deriveBackupKey(masterKey, context = 'database_backup') {
  if (!masterKey || !Buffer.isBuffer(masterKey)) {
    throw new Error('[CRITICAL] Valid Buffer masterKey is required for key derivation');
  }

  const salt = Buffer.from(`heew_backup_salt_${context}`, 'utf8');
  const info = Buffer.from(`heew_backup_aes256_gcm_${context}`, 'utf8');

  return Buffer.from(crypto.hkdfSync('sha256', masterKey, salt, info, 32));
}

/**
 * Encrypts a binary buffer using AES-256-GCM
 * Container structure: [MAGIC_HEADER 11B][IV 12B][TAG 16B][CIPHERTEXT ...]
 * @param {Buffer} buffer
 * @param {Buffer} key
 * @returns {Buffer}
 */
export function encryptBackupBuffer(buffer, key) {
  if (!Buffer.isBuffer(buffer)) {
    buffer = Buffer.from(buffer);
  }
  const keyBuf = Buffer.isBuffer(key) ? key : Buffer.from(key);
  if (!keyBuf || keyBuf.length !== 32) {
    throw new Error('[CRITICAL] 32-byte key is required for AES-256-GCM backup encryption');
  }

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);

  const ciphertext = Buffer.concat([cipher.update(buffer), cipher.final()]);
  const tag = cipher.getAuthTag();

  return Buffer.concat([BACKUP_MAGIC_HEADER, iv, tag, ciphertext]);
}

/**
 * Decrypts an authenticated binary buffer previously encrypted by encryptBackupBuffer
 * @param {Buffer} encryptedBuffer
 * @param {Buffer} key
 * @returns {Buffer}
 */
export function decryptBackupBuffer(encryptedBuffer, key) {
  if (!Buffer.isBuffer(encryptedBuffer)) {
    encryptedBuffer = Buffer.from(encryptedBuffer);
  }
  const keyBuf = Buffer.isBuffer(key) ? key : Buffer.from(key);
  if (!keyBuf || keyBuf.length !== 32) {
    throw new Error('[CRITICAL] 32-byte key is required for AES-256-GCM backup decryption');
  }

  const minLength = BACKUP_MAGIC_HEADER.length + 12 + 16;
  if (encryptedBuffer.length < minLength) {
    throw new Error('[CRITICAL] Backup buffer too short to be a valid encrypted container');
  }

  const header = encryptedBuffer.subarray(0, BACKUP_MAGIC_HEADER.length);
  if (!header.equals(BACKUP_MAGIC_HEADER)) {
    throw new Error('[CRITICAL] Invalid backup container magic header');
  }

  const iv = encryptedBuffer.subarray(BACKUP_MAGIC_HEADER.length, BACKUP_MAGIC_HEADER.length + 12);
  const tag = encryptedBuffer.subarray(BACKUP_MAGIC_HEADER.length + 12, BACKUP_MAGIC_HEADER.length + 28);
  const ciphertext = encryptedBuffer.subarray(BACKUP_MAGIC_HEADER.length + 28);

  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
  decipher.setAuthTag(tag);

  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error('[CRITICAL] Authenticated decryption failed: bad auth tag or corrupted backup');
  }
}

/**
 * Encrypts a source file to a target file on disk
 */
export function encryptBackupFile(sourcePath, targetPath, key) {
  if (!fs.existsSync(sourcePath)) {
    throw new Error(`[CRITICAL] Source file does not exist: ${sourcePath}`);
  }
  const plainBuffer = fs.readFileSync(sourcePath);
  const encryptedBuffer = encryptBackupBuffer(plainBuffer, key);
  fs.writeFileSync(targetPath, encryptedBuffer);
  return {
    sourceSizeBytes: plainBuffer.length,
    encryptedSizeBytes: encryptedBuffer.length,
  };
}

/**
 * Decrypts an encrypted backup file to a target file on disk
 */
export function decryptBackupFile(encryptedPath, targetPath, key) {
  if (!fs.existsSync(encryptedPath)) {
    throw new Error(`[CRITICAL] Encrypted backup file does not exist: ${encryptedPath}`);
  }
  const encryptedBuffer = fs.readFileSync(encryptedPath);
  const decryptedBuffer = decryptBackupBuffer(encryptedBuffer, key);
  fs.writeFileSync(targetPath, decryptedBuffer);
  return {
    encryptedSizeBytes: encryptedBuffer.length,
    decryptedSizeBytes: decryptedBuffer.length,
  };
}
