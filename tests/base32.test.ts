import { describe, expect, it } from 'vitest';
import { decodeBase32, encodeBase32, isValidBase32, normalizeBase32 } from '../src/core/base32';

describe('Base32 (RFC 4648)', () => {
  it('decodes and encodes RFC 4648 test vectors accurately', () => {
    const vectors: [string, string][] = [
      ['f', 'MY'],
      ['fo', 'MZXQ'],
      ['foo', 'MZXW6'],
      ['foob', 'MZXW6YQ'],
      ['fooba', 'MZXW6YTB'],
      ['foobar', 'MZXW6YTBOI'],
    ];

    for (const [plain, encoded] of vectors) {
      const bytes = new TextEncoder().encode(plain);
      expect(encodeBase32(bytes)).toBe(encoded);
      expect(new TextDecoder().decode(decodeBase32(encoded))).toBe(plain);
    }
  });

  it('normalizes whitespace, hyphens, lowercase, and padding', () => {
    expect(normalizeBase32('jbsw-y3dp ehpk 3pxp===')).toBe('JBSWY3DPEHPK3PXP');
    expect(isValidBase32('jbsw y3dp-ehpk=3pxp')).toBe(true);
  });

  it('rejects empty or invalid characters', () => {
    expect(isValidBase32('')).toBe(false);
    expect(isValidBase32('INVALID1089')).toBe(false);
    expect(() => decodeBase32('12345678')).toThrow();
  });

  it('rejects a single character that decodes to zero bytes', () => {
    expect(decodeBase32('A')).toHaveLength(0);
    expect(isValidBase32('A')).toBe(false);
    expect(isValidBase32('AB')).toBe(true);
  });
});
