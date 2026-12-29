import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_MIGRATION_URI_LENGTH,
  buildGoogleMigrationBatches,
  buildGoogleMigrationUri,
  parseGoogleMigrationPayload,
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

  it('extracts batch metadata and signed batch_id in parseGoogleMigrationPayload', () => {
    const uri = buildGoogleMigrationUri(
      [
        {
          type: 'totp',
          issuer: 'GitHub',
          label: 'me@example.com',
          secret: 'JBSWY3DPEHPK3PXP',
          algorithm: 'SHA-1',
          digits: 6,
          counter: 0,
        },
      ],
      { batchSize: 3, batchIndex: 1, batchId: 42_123 },
    );

    const payload = parseGoogleMigrationPayload(uri);
    expect(payload.version).toBe(1);
    expect(payload.batchSize).toBe(3);
    expect(payload.batchIndex).toBe(1);
    expect(payload.batchId).toBe(42_123);
    expect(payload.accounts).toHaveLength(1);

    const negativeUri = buildGoogleMigrationUri(
      [
        {
          type: 'totp',
          issuer: 'Google',
          label: 'neg@example.com',
          secret: 'JBSWY3DPEHPK3PXP',
          algorithm: 'SHA-1',
          digits: 6,
          counter: 0,
        },
      ],
      { batchSize: 2, batchIndex: 0, batchId: -1 },
    );
    expect(parseGoogleMigrationPayload(negativeUri).batchId).toBe(-1);

    expect(() =>
      buildGoogleMigrationUri(
        [
          {
            type: 'totp',
            issuer: 'GitHub',
            label: 'bad',
            secret: 'JBSWY3DPEHPK3PXP',
            algorithm: 'SHA-1',
            digits: 6,
            counter: 0,
          },
        ],
        { batchSize: 0 },
      ),
    ).toThrow(/batchSize/);

    expect(() =>
      buildGoogleMigrationUri(
        [
          {
            type: 'totp',
            issuer: 'GitHub',
            label: 'bad',
            secret: 'JBSWY3DPEHPK3PXP',
            algorithm: 'SHA-1',
            digits: 6,
            counter: 0,
          },
        ],
        { batchSize: 2, batchIndex: 2 },
      ),
    ).toThrow(/batchIndex/);
  });

  it('splits 25 compatible accounts into sequential 10/10/5 batches with shared batchId', () => {
    const accounts = Array.from({ length: 25 }, (_, i) => ({
      type: 'totp' as const,
      issuer: `Service ${i + 1}`,
      label: `user${i + 1}@example.com`,
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1' as const,
      digits: 6,
      period: 30,
      counter: 0,
    }));

    const { batches, incompatible } = buildGoogleMigrationBatches(accounts);
    expect(incompatible).toEqual([]);
    expect(batches).toHaveLength(3);
    expect(batches.map((b) => b.accounts.length)).toEqual([10, 10, 5]);

    const sharedBatchId = batches[0].batchId;
    expect(sharedBatchId).toBeGreaterThan(0);

    const decodedIssuers: string[] = [];
    for (let i = 0; i < batches.length; i++) {
      const b = batches[i];
      expect(b.batchSize).toBe(3);
      expect(b.batchIndex).toBe(i);
      expect(b.batchId).toBe(sharedBatchId);

      const parsed = parseGoogleMigrationPayload(b.uri);
      expect(parsed.batchSize).toBe(3);
      expect(parsed.batchIndex).toBe(i);
      expect(parsed.batchId).toBe(sharedBatchId);
      decodedIssuers.push(...parsed.accounts.map((a) => a.issuer));
    }

    expect(decodedIssuers).toEqual(accounts.map((a) => a.issuer));
  });

  it('filters incompatible accounts, clamps maxPerBatch, and handles empty results', () => {
    const compatible = Array.from({ length: 4 }, (_, i) => ({
      type: 'totp' as const,
      issuer: `App${i + 1}`,
      label: 'user',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1' as const,
      digits: 6,
      period: 30,
      counter: 0,
    }));
    const steam = {
      type: 'steam' as const,
      issuer: 'Steam',
      label: 'gamer',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1' as const,
      digits: 5,
      period: 30,
      counter: 0,
    };

    const clampedLow = buildGoogleMigrationBatches([...compatible, steam], {
      maxPerBatch: 0,
      batchId: 99,
    });
    expect(clampedLow.incompatible.map((e) => e.account.issuer)).toEqual(['Steam']);
    expect(clampedLow.batches).toHaveLength(4);
    expect(clampedLow.batches.every((b) => b.accounts.length === 1 && b.batchId === 99)).toBe(true);

    const clampedHigh = buildGoogleMigrationBatches(compatible, { maxPerBatch: 50 });
    expect(clampedHigh.batches).toHaveLength(1);
    expect(clampedHigh.batches[0].accounts).toHaveLength(4);

    expect(buildGoogleMigrationBatches([])).toEqual({ batches: [], incompatible: [] });
    const onlyIncompatible = buildGoogleMigrationBatches([steam]);
    expect(onlyIncompatible.batches).toEqual([]);
    expect(onlyIncompatible.incompatible).toHaveLength(1);
  });

  it('normalizes out-of-int32 batchId consistently across build and parse', () => {
    const outOfRange = 3_000_000_000;
    const expectedInt32 = outOfRange | 0;
    const account = {
      type: 'totp' as const,
      issuer: 'GitHub',
      label: 'int32@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1' as const,
      digits: 6,
      period: 30,
      counter: 0,
    };

    const uri = buildGoogleMigrationUri([account], {
      batchSize: 1,
      batchIndex: 0,
      batchId: outOfRange,
    });
    expect(parseGoogleMigrationPayload(uri).batchId).toBe(expectedInt32);

    const { batches } = buildGoogleMigrationBatches([account], { batchId: outOfRange });
    expect(batches).toHaveLength(1);
    expect(batches[0].batchId).toBe(expectedInt32);
    expect(parseGoogleMigrationPayload(batches[0].uri).batchId).toBe(expectedInt32);
  });

  it('splits accounts with long metadata to keep every batch URI within max length', () => {
    const longAccounts = Array.from({ length: 10 }, (_, i) => ({
      type: 'totp' as const,
      issuer: `Enterprise Identity Service ${i + 1}`,
      label: `${'very-long-account-identifier-'.repeat(7)}${i + 1}@example.com`,
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1' as const,
      digits: 6,
      period: 30,
      counter: 0,
    }));

    const { batches, incompatible } = buildGoogleMigrationBatches(longAccounts, { batchId: 777 });
    expect(incompatible).toEqual([]);
    expect(batches.length).toBeGreaterThan(1);

    const decodedIssuers: string[] = [];
    for (let i = 0; i < batches.length; i++) {
      expect(batches[i].uri.length).toBeLessThanOrEqual(DEFAULT_MAX_MIGRATION_URI_LENGTH);
      const parsed = parseGoogleMigrationPayload(batches[i].uri);
      expect(parsed.batchId).toBe(777);
      expect(parsed.batchIndex).toBe(i);
      expect(parsed.batchSize).toBe(batches.length);
      decodedIssuers.push(...parsed.accounts.map((a) => a.issuer));
    }

    expect(decodedIssuers).toEqual(longAccounts.map((a) => a.issuer));
  });
});
