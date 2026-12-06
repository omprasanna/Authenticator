import { describe, expect, it } from 'vitest';
import {
  buildGoogleMigrationUri,
  parseGoogleMigrationUri,
  partitionGoogleMigrationAccounts,
} from '../src/core/google-migration';

describe('Google Authenticator otpauth-migration:// protobuf', () => {
  it('round-trips multiple TOTP and HOTP accounts accurately', () => {
    const input = [
      {
        type: 'totp' as const,
        issuer: 'GitHub',
        label: 'dev@example.com',
        secret: 'JBSWY3DPEHPK3PXP',
        algorithm: 'SHA-1' as const,
        digits: 6,
        counter: 0,
      },
      {
        type: 'totp' as const,
        issuer: 'Cloudflare',
        label: 'ops@example.com',
        secret: 'MZXW6YTBOI',
        algorithm: 'SHA-256' as const,
        digits: 8,
        counter: 0,
      },
      {
        type: 'hotp' as const,
        issuer: 'LegacyVPN',
        label: 'admin',
        secret: 'GEZDGNBVGY3TQOJQ',
        algorithm: 'SHA-512' as const,
        digits: 6,
        counter: 7,
      },
    ];

    const uri = buildGoogleMigrationUri(input);
    expect(uri.startsWith('otpauth-migration://offline?data=')).toBe(true);

    const decoded = parseGoogleMigrationUri(uri);
    expect(decoded).toHaveLength(3);

    expect(decoded[0]).toMatchObject({
      type: 'totp',
      issuer: 'GitHub',
      label: 'dev@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1',
      digits: 6,
    });
    expect(decoded[1]).toMatchObject({
      type: 'totp',
      issuer: 'Cloudflare',
      label: 'ops@example.com',
      secret: 'MZXW6YTBOI',
      algorithm: 'SHA-256',
      digits: 8,
    });
    expect(decoded[2]).toMatchObject({
      type: 'hotp',
      issuer: 'LegacyVPN',
      label: 'admin',
      secret: 'GEZDGNBVGY3TQOJQ',
      algorithm: 'SHA-512',
      digits: 6,
      counter: 7,
    });
  });

  it('decodes payloads containing negative signed int32 batch_id (10-byte 64-bit varint)', () => {
    // Build a valid payload and append field 5 (batch_id) = -1 encoded as 10-byte two's-complement varint
    const baseUri = buildGoogleMigrationUri([
      {
        type: 'totp',
        issuer: 'Google',
        label: 'test@gmail.com',
        secret: 'JBSWY3DPEHPK3PXP',
        algorithm: 'SHA-1',
        digits: 6,
        counter: 0,
      },
    ]);
    const b64 = decodeURIComponent(new URL(baseUri).searchParams.get('data')!);
    const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    // Tag for field 5, wire type 0 = (5 << 3) | 0 = 0x28; value -1 = 9x 0xff + 0x01
    const negBatchId = new Uint8Array([
      0x28, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01,
    ]);
    const combined = new Uint8Array(raw.length + negBatchId.length);
    combined.set(raw, 0);
    combined.set(negBatchId, raw.length);
    let bin = '';
    for (let i = 0; i < combined.length; i++) bin += String.fromCharCode(combined[i]);
    const mutatedUri = `otpauth-migration://offline?data=${encodeURIComponent(btoa(bin))}`;

    const decoded = parseGoogleMigrationUri(mutatedUri);
    expect(decoded).toHaveLength(1);
    expect(decoded[0]).toMatchObject({
      issuer: 'Google',
      label: 'test@gmail.com',
      secret: 'JBSWY3DPEHPK3PXP',
    });
  });

  it('rejects accounts with custom TOTP periods, non-6/8 digit counts, or Steam Guard', () => {
    const standard = {
      type: 'totp' as const,
      issuer: 'GitHub',
      label: 'ok',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1' as const,
      digits: 6,
      period: 30,
      counter: 0,
    };
    const customPeriod = { ...standard, issuer: 'Custom60', period: 60 };
    const sevenDigits = { ...standard, issuer: 'SevenDigit', digits: 7 };
    const steam = { ...standard, type: 'steam' as const, issuer: 'Steam', digits: 5 };

    expect(() => buildGoogleMigrationUri([customPeriod])).toThrow(/custom 60s period/);
    expect(() => buildGoogleMigrationUri([sevenDigits])).toThrow(/7 digits/);
    expect(() => buildGoogleMigrationUri([steam])).toThrow(/Steam Guard/);

    const { compatible, incompatible } = partitionGoogleMigrationAccounts([
      standard,
      customPeriod,
      sevenDigits,
      steam,
    ]);
    expect(compatible.map((a) => a.issuer)).toEqual(['GitHub']);
    expect(incompatible.map((e) => e.account.issuer)).toEqual([
      'Custom60',
      'SevenDigit',
      'Steam',
    ]);
  });

  it('accepts a literal "+" in the data query parameter', () => {
    // Standard Base64 payload from the account above; the "+" is literal in the
    // QR text (not percent-encoded), as Google Authenticator exports it.
    const b64 = 'CiAKChJ+6kFCQ0RFRkcSBlRlc3Q6YRoEVGVzdCABKAEwAhABGAE=';
    const literalUri = `otpauth-migration://offline?data=${b64}`;
    const encodedUri = `otpauth-migration://offline?data=${encodeURIComponent(b64)}`;

    const literal = parseGoogleMigrationUri(literalUri);
    expect(literal).toHaveLength(1);
    expect(literal[0]).toMatchObject({
      issuer: 'Test',
      label: 'a',
      secret: 'CJ7OUQKCINCEKRSH',
    });
    expect(parseGoogleMigrationUri(encodedUri)).toEqual(literal);
  });
});
