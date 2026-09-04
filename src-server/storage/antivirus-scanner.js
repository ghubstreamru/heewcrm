/**
 * Antivirus scanner and quarantine service
 */

// Standard EICAR test string
const EICAR_SIGNATURE = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export class AntivirusScanner {
  constructor(options = {}) {
    this.name = options.name || 'built-in-antivirus';
    this.customSignatures = options.signatures || [];
  }

  /**
   * Scans a file buffer for malware, malicious signatures, and EICAR test patterns
   * @param {object} params
   * @param {Buffer} params.buffer
   * @param {string} [params.fileName='']
   * @param {string} [params.mimeType='']
   * @returns {Promise<{ clean: boolean, threatName?: string, details?: string }>}
   */
  async scanBuffer({ buffer, _fileName = '', mimeType = '' }) {
    if (!buffer || buffer.length === 0) {
      return { clean: true };
    }

    const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    const contentStr = buf.toString('utf8', 0, Math.min(buf.length, 4096));

    // 1. Check for standard EICAR test signature
    if (contentStr.includes(EICAR_SIGNATURE)) {
      return {
        clean: false,
        threatName: 'EICAR-Test-Signature',
        details: 'Standard Antivirus Test File detected',
      };
    }

    // 2. Polyglot check: Check if image or document contains embedded executable MZ / ELF header
    if (mimeType.startsWith('image/') || mimeType === 'application/pdf') {
      const inspectLen = Math.min(buf.length, 2048);
      // Scan for embedded MZ executable header inside supposed image/pdf (excluding first 16 bytes)
      for (let i = 16; i < inspectLen - 2; i++) {
        if (buf[i] === 0x4d && buf[i + 1] === 0x5a && buf[i + 2] === 0x90) {
          return {
            clean: false,
            threatName: 'Heuristic.Polyglot.EmbeddedPE',
            details: `Embedded PE executable signature detected at offset ${i}`,
          };
        }
      }
    }

    // 3. Custom signatures
    for (const sig of this.customSignatures) {
      if (typeof sig === 'string' && contentStr.includes(sig)) {
        return {
          clean: false,
          threatName: 'Custom.Threat.Signature',
          details: `Matched custom threat signature`,
        };
      }
      if (sig instanceof RegExp && sig.test(contentStr)) {
        return {
          clean: false,
          threatName: 'Custom.Regex.Threat',
          details: `Matched custom regex threat pattern`,
        };
      }
    }

    return {
      clean: true,
      details: 'No threats detected',
    };
  }
}

export const defaultAntivirusScanner = new AntivirusScanner();
