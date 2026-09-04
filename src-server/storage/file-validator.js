/**
 * File content validator: Magic Bytes detection, executable blocking, and quota enforcement
 */

// Common magic bytes definitions
const SIGNATURES = [
  // PDF: %PDF- (25 50 44 46)
  {
    mime: 'application/pdf',
    format: 'pdf',
    matches: (buf) => buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46,
  },
  // PNG: \x89PNG\r\n\x1a\n (89 50 4e 47 0d 0a 1a 0a)
  {
    mime: 'image/png',
    format: 'png',
    matches: (buf) =>
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a,
  },
  // JPEG: FF D8 FF
  {
    mime: 'image/jpeg',
    format: 'jpeg',
    matches: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  // GIF: GIF87a or GIF89a (47 49 46 38 37/39 61)
  {
    mime: 'image/gif',
    format: 'gif',
    matches: (buf) =>
      buf.length >= 6 &&
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38 &&
      (buf[4] === 0x37 || buf[4] === 0x39) &&
      buf[5] === 0x61,
  },
  // WebP: RIFF....WEBP (52 49 46 46 .... 57 45 42 50)
  {
    mime: 'image/webp',
    format: 'webp',
    matches: (buf) =>
      buf.length >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50,
  },
  // DICOM medical imaging: "DICM" at offset 128
  {
    mime: 'application/dicom',
    format: 'dicom',
    matches: (buf) =>
      buf.length >= 132 &&
      buf[128] === 0x44 &&
      buf[129] === 0x49 &&
      buf[130] === 0x43 &&
      buf[131] === 0x4d,
  },
  // ZIP / OpenXML (docx, xlsx): PK\x03\x04
  {
    mime: 'application/zip',
    format: 'zip',
    matches: (buf) => buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04,
  },
];

// Dangerous executable signatures to reject unconditionally
const EXECUTABLE_SIGNATURES = [
  // Windows PE (EXE, DLL, SYS): "MZ" (4D 5A)
  {
    type: 'windows_pe',
    matches: (buf) => buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a,
  },
  // Linux ELF: \x7fELF (7F 45 4C 46)
  {
    type: 'linux_elf',
    matches: (buf) => buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46,
  },
  // Mach-O (macOS binaries): FEEDFACE, FEEDFACF, etc.
  {
    type: 'macos_macho',
    matches: (buf) =>
      buf.length >= 4 &&
      ((buf[0] === 0xfe && buf[1] === 0xed && buf[2] === 0xfa && (buf[3] === 0xce || buf[3] === 0xcf)) ||
        (buf[0] === 0xcf && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe) ||
        (buf[0] === 0xce && buf[1] === 0xfa && buf[2] === 0xed && buf[3] === 0xfe)),
  },
  // Shell scripts: #!/
  {
    type: 'shell_script',
    matches: (buf) => buf.length >= 3 && buf[0] === 0x23 && buf[1] === 0x21 && buf[2] === 0x2f,
  },
];

/**
 * Checks if a buffer represents valid plain text / JSON / CSV
 * @param {Buffer} buf
 * @returns {boolean}
 */
export function isPlainTextBuffer(buf) {
  if (!buf || buf.length === 0) return true;
  // Check the first 1024 bytes for null bytes or control characters (excluding newline, carriage return, tab)
  const inspectLength = Math.min(buf.length, 1024);
  for (let i = 0; i < inspectLength; i++) {
    const b = buf[i];
    if (b === 0x00) return false; // Null byte indicates binary
    if (b < 0x09 && b !== 0x07 && b !== 0x08) return false;
    if (b > 0x0d && b < 0x20) return false;
  }
  return true;
}

/**
 * Inspects buffer magic bytes and returns detected MIME type and safety flags
 * @param {Buffer} buffer
 * @param {string} [fileName='']
 * @returns {object} { detectedMime, isExecutable, format, isBinary }
 */
export function inspectBufferMagic(buffer, fileName = '') {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);

  // 1. Check for dangerous executables
  for (const exeSig of EXECUTABLE_SIGNATURES) {
    if (exeSig.matches(buf)) {
      return {
        detectedMime: 'application/x-executable',
        isExecutable: true,
        format: exeSig.type,
        isBinary: true,
      };
    }
  }

  // Check filename extension for dangerous extensions
  const lowerName = fileName.toLowerCase();
  const dangerousExts = ['.exe', '.dll', '.so', '.dylib', '.bat', '.cmd', '.sh', '.vbs', '.ps1', '.msi', '.com'];
  if (dangerousExts.some((ext) => lowerName.endsWith(ext))) {
    return {
      detectedMime: 'application/x-executable',
      isExecutable: true,
      format: 'forbidden_extension',
      isBinary: true,
    };
  }

  // 2. Check standard signatures
  for (const sig of SIGNATURES) {
    if (sig.matches(buf)) {
      return {
        detectedMime: sig.mime,
        isExecutable: false,
        format: sig.format,
        isBinary: true,
      };
    }
  }

  // 3. Plain text formats (txt, csv, json, xml)
  if (isPlainTextBuffer(buf)) {
    let mime = 'text/plain';
    if (lowerName.endsWith('.json')) mime = 'application/json';
    else if (lowerName.endsWith('.csv')) mime = 'text/csv';
    else if (lowerName.endsWith('.xml')) mime = 'application/xml';

    return {
      detectedMime: mime,
      isExecutable: false,
      format: 'text',
      isBinary: false,
    };
  }

  // Fallback binary
  return {
    detectedMime: 'application/octet-stream',
    isExecutable: false,
    format: 'unknown_binary',
    isBinary: true,
  };
}

/**
 * Validates file content, size limit, and prevents executable uploads
 * @param {object} params
 * @param {Buffer} params.buffer
 * @param {string} [params.fileName='']
 * @param {string} [params.declaredMime='']
 * @param {number} [params.maxSizeBytes=52428800] 50 MB default limit
 * @returns {{ valid: boolean, resolvedMime: string, detectedFormat: string }}
 */
export function validateFileContent({
  buffer,
  fileName = '',
  declaredMime = '',
  maxSizeBytes = 50 * 1024 * 1024,
}) {
  if (!buffer || buffer.length === 0) {
    throw new Error('[CRITICAL] Uploaded file buffer is empty');
  }

  if (buffer.length > maxSizeBytes) {
    throw new Error(
      `[CRITICAL] File size limit exceeded: uploaded ${buffer.length} bytes, maximum allowed is ${maxSizeBytes} bytes`
    );
  }

  const inspection = inspectBufferMagic(buffer, fileName);

  if (inspection.isExecutable) {
    throw new Error(
      `[CRITICAL] Dangerous executable file format detected (${inspection.format}). Uploads of executable binaries and scripts are strictly prohibited.`
    );
  }

  // Resolve best-matching MIME type: if magic byte identified a specific type, prefer it
  let resolvedMime = declaredMime || inspection.detectedMime;
  if (inspection.detectedMime !== 'application/octet-stream' && inspection.detectedMime !== 'text/plain') {
    resolvedMime = inspection.detectedMime;
  }

  return {
    valid: true,
    resolvedMime,
    detectedFormat: inspection.format,
  };
}

/**
 * Checks tenant storage quota
 * @param {object} params
 * @param {import('../db/database-client.js').DatabaseClient} params.client
 * @param {number|string} params.clinicId
 * @param {number} params.newSizeBytes
 * @param {number} [params.maxQuotaBytes=10737418240] 10 GB default quota
 */
export async function checkTenantQuota({
  client,
  clinicId,
  newSizeBytes,
  maxQuotaBytes = 10 * 1024 * 1024 * 1024,
}) {
  if (!client) throw new Error('[CRITICAL] Database client is required for quota check');
  if (!clinicId) throw new Error('[CRITICAL] clinicId is required for quota check');

  const sql = client.dialect === 'postgres'
    ? `SELECT COALESCE(SUM(size_bytes), 0) as total_bytes FROM file_metadata WHERE clinic_id = $1 AND deleted_at IS NULL`
    : `SELECT COALESCE(SUM(size_bytes), 0) as total_bytes FROM file_metadata WHERE clinic_id = ? AND deleted_at IS NULL`;

  const row = await client.get(sql, [clinicId]);
  const currentTotal = Number(row?.total_bytes || 0);

  if (currentTotal + newSizeBytes > maxQuotaBytes) {
    throw new Error(
      `[CRITICAL] Tenant storage quota exceeded for clinic ${clinicId}: currently used ${currentTotal} bytes, attempting to add ${newSizeBytes} bytes, quota limit is ${maxQuotaBytes} bytes`
    );
  }

  return {
    allowed: true,
    currentUsageBytes: currentTotal,
    newUsageBytes: currentTotal + newSizeBytes,
    quotaLimitBytes: maxQuotaBytes,
  };
}
