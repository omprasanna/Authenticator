import { describe, expect, it } from 'vitest';
import { bytesToHex, hexToBytes, scryptDeriveBytes } from '../src/core/scrypt';

const enc = new TextEncoder();

describe('RFC 7914 scrypt KDF', () => {
  it('matches official RFC 7914 Section 12 test vector 1 (empty password/salt)', async () => {
    const derived = await scryptDeriveBytes(enc.encode(''), enc.encode(''), 16, 1, 1, 64);
    expect(bytesToHex(derived)).toBe(
      '77d6576238657b203b19ca42c18a0497f16b4844e3074ae8dfdffa3fede21442fcd0069ded0948f8326a753a0fc81f17e8d3e0fb2e0d3628cf35e20c38d18906',
    );
  });

  it('matches official RFC 7914 Section 12 test vector 2 (password / NaCl)', async () => {
    const derived = await scryptDeriveBytes(
      enc.encode('password'),
      enc.encode('NaCl'),
      1024,
      8,
      16,
      64,
    );
    expect(bytesToHex(derived)).toBe(
      'fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b3731622eaf30d92e22a3886ff109279d9830dac727afb94a83ee6d8360cbdfa2cc0640',
    );
  });

  it('validates parameters and hex conversions', async () => {
    await expect(scryptDeriveBytes(enc.encode('a'), enc.encode('b'), 12, 1, 1, 32)).rejects.toThrow(
      'power of 2',
    );
    await expect(
      scryptDeriveBytes(enc.encode('a'), enc.encode('b'), 1 << 20, 8, 1, 32),
    ).rejects.toThrow('memory limit');
    await expect(
      scryptDeriveBytes(enc.encode('a'), enc.encode('b'), 2 ** 32 + 16, 1, 1, 32),
    ).rejects.toThrow('Invalid scrypt N');
    await expect(
      scryptDeriveBytes(enc.encode('a'), enc.encode('b'), 1024, 8, 10_000_000, 32),
    ).rejects.toThrow('Invalid scrypt p');
    await expect(
      scryptDeriveBytes(enc.encode('a'), enc.encode('b'), 16, 1, 1, 4096),
    ).rejects.toThrow('Invalid scrypt dkLen');
    expect(bytesToHex(hexToBytes('deadBEEF'))).toBe('deadbeef');
    expect(() => hexToBytes('abc')).toThrow('hexadecimal');
  });
});
