import { describe, expect, it } from 'vitest';
import { encodeBase32 } from '../src/core/base32';
import {
  formatMaskedOtpDisplay,
  formatOtpDisplay,
  generateAccountCode,
  generateHOTP,
  generateSteamCode,
  generateTOTP,
} from '../src/core/otp';
import type { Account } from '../src/core/types';

// RFC 4226 / RFC 6238 standard test secrets
const SECRET_20 = encodeBase32(new TextEncoder().encode('12345678901234567890'));
const SECRET_32 = encodeBase32(new TextEncoder().encode('12345678901234567890123456789012'));
const SECRET_64 = encodeBase32(
  new TextEncoder().encode('1234567890123456789012345678901234567890123456789012345678901234'),
);

describe('HOTP (RFC 4226 Appendix D)', () => {
  const expected = [
    '755224',
    '287082',
    '359152',
    '969429',
    '338314',
    '254676',
    '287922',
    '162583',
    '399871',
    '520489',
  ];

  it('matches all 10 official RFC 4226 test counters', async () => {
    for (let counter = 0; counter < expected.length; counter++) {
      const code = await generateHOTP(SECRET_20, counter, 6, 'SHA-1');
      expect(code).toBe(expected[counter]);
    }
  });
});

describe('TOTP (RFC 6238 Appendix B)', () => {
  const cases: { timeSec: number; sha1: string; sha256: string; sha512: string }[] = [
    { timeSec: 59, sha1: '94287082', sha256: '46119246', sha512: '90693936' },
    { timeSec: 1111111109, sha1: '07081804', sha256: '68084774', sha512: '25091201' },
    { timeSec: 1111111111, sha1: '14050471', sha256: '67062674', sha512: '99943326' },
    { timeSec: 1234567890, sha1: '89005924', sha256: '91819424', sha512: '93441116' },
    { timeSec: 2000000000, sha1: '69279037', sha256: '90698825', sha512: '38618901' },
  ];

  it('matches official RFC 6238 vectors for SHA-1, SHA-256, and SHA-512', async () => {
    for (const c of cases) {
      const ms = c.timeSec * 1000;
      expect(await generateTOTP(SECRET_20, { timestampMs: ms, digits: 8, algorithm: 'SHA-1' })).toBe(c.sha1);
      expect(await generateTOTP(SECRET_32, { timestampMs: ms, digits: 8, algorithm: 'SHA-256' })).toBe(c.sha256);
      expect(await generateTOTP(SECRET_64, { timestampMs: ms, digits: 8, algorithm: 'SHA-512' })).toBe(c.sha512);
    }
  });
});

describe('Steam Guard & Formatting', () => {
  it('generates deterministic 5-character Steam Guard codes using the Steam alphabet', async () => {
    const code = await generateSteamCode('JBSWY3DPEHPK3PXP', 1700000000000);
    expect(code).toMatch(/^[23456789BCDFGHJKMNPQRTVWXY]{5}$/);
    const same = await generateSteamCode('JBSWY3DPEHPK3PXP', 1700000000000);
    expect(code).toBe(same);
  });

  it('formats 6-digit, 8-digit, and Steam codes clearly', () => {
    expect(formatOtpDisplay('482910', 'totp')).toBe('482 910');
    expect(formatOtpDisplay('12345678', 'totp')).toBe('1234 5678');
    expect(formatOtpDisplay('K7M9P', 'steam')).toBe('K7M9P');
  });

  it('masks 6-digit, 8-digit, Steam, and placeholder codes for Privacy Mode', () => {
    expect(formatMaskedOtpDisplay('482910', 'totp')).toBe('••• •••');
    expect(formatMaskedOtpDisplay('12345678', 'totp')).toBe('•••• ••••');
    expect(formatMaskedOtpDisplay('K7M9P', 'steam')).toBe('•••••');
    expect(formatMaskedOtpDisplay('------', 'totp')).toBe('••• •••');
  });

  it('applies timeOffsetSeconds to TOTP and Steam codes and ignores it for HOTP', async () => {
    const baseMs = 1_700_000_010_000;
    const totpAcc: Account = {
      id: 't1',
      type: 'totp',
      issuer: 'GitHub',
      label: 'dev@example.com',
      secret: SECRET_20,
      algorithm: 'SHA-1',
      digits: 6,
      period: 30,
      counter: 0,
      domains: [],
      folder: '',
      pinned: false,
      order: 0,
      createdAt: 1,
    };

    const shifted = await generateAccountCode(totpAcc, baseMs, false, 30);
    const futureDirect = await generateAccountCode(totpAcc, baseMs + 30_000, false, 0);
    expect(shifted.code).toBe(futureDirect.code);

    const backShifted = await generateAccountCode(totpAcc, baseMs + 30_000, false, -30);
    const nowDirect = await generateAccountCode(totpAcc, baseMs, false, 0);
    expect(backShifted.code).toBe(nowDirect.code);

    const steamAcc: Account = { ...totpAcc, type: 'steam', digits: 5 };
    const steamShifted = await generateAccountCode(steamAcc, baseMs, false, 30);
    const steamFuture = await generateAccountCode(steamAcc, baseMs + 30_000, false, 0);
    expect(steamShifted.code).toBe(steamFuture.code);

    const hotpAcc: Account = { ...totpAcc, type: 'hotp', counter: 3 };
    const hotpBase = await generateAccountCode(hotpAcc, baseMs, false, 0);
    const hotpShifted = await generateAccountCode(hotpAcc, baseMs, false, 120);
    expect(hotpShifted.code).toBe(hotpBase.code);
  });
});
