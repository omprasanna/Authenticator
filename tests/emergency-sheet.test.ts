import { describe, expect, it } from 'vitest';
import {
  buildEmergencySheetEntries,
  formatBase32ForPrint,
  formatOtpParamsSummary,
} from '../src/core/emergency-sheet';
import type { Account } from '../src/core/types';

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc-1',
    type: 'totp',
    issuer: 'GitHub',
    label: 'dev@example.com',
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: [],
    folder: 'Work',
    pinned: false,
    order: 0,
    createdAt: 1,
    ...overrides,
  };
}

describe('emergency-sheet helpers', () => {
  it('groups Base32 secrets in 4-character blocks for transcription', () => {
    expect(formatBase32ForPrint('jbsw y3dp ehpk 3pxp')).toBe('JBSW Y3DP EHPK 3PXP');
    expect(formatBase32ForPrint('ABCDEFGHJK')).toBe('ABCD EFGH JK');
  });

  it('formats concise OTP parameter summaries for TOTP, HOTP, and Steam', () => {
    expect(formatOtpParamsSummary(makeAccount())).toBe('TOTP · 6 digits · 30s · SHA-1');
    expect(
      formatOtpParamsSummary(
        makeAccount({ algorithm: 'SHA-256', digits: 8, period: 60 }),
      ),
    ).toBe('TOTP · 8 digits · 60s · SHA-256');
    expect(
      formatOtpParamsSummary(makeAccount({ type: 'hotp', counter: 7 })),
    ).toBe('HOTP · 6 digits · Counter 7 · SHA-1');
    expect(
      formatOtpParamsSummary(makeAccount({ type: 'steam', digits: 5 })),
    ).toBe('Steam Guard · 5 chars · 30s');
  });

  it('sorts pinned first and honors recovery code and notes options', () => {
    const first = makeAccount({
      id: 'a',
      issuer: 'Alpha',
      order: 2,
      pinned: true,
      notes: '  Primary account  ',
      recoveryCodes: [
        { id: 'r1', code: 'AAAA-1111', used: false },
        { id: 'r2', code: 'BBBB-2222', used: true, usedAt: 123 },
      ],
    });
    const second = makeAccount({
      id: 'b',
      issuer: 'Beta',
      order: 0,
      pinned: false,
      notes: 'Secondary note',
    });

    const defaultEntries = buildEmergencySheetEntries([second, first]);
    expect(defaultEntries.map((e) => e.id)).toEqual(['a', 'b']);
    expect(defaultEntries[0].otpUri).toContain('otpauth://totp/');
    expect(defaultEntries[0].formattedSecret).toBe('JBSW Y3DP EHPK 3PXP');
    expect(defaultEntries[0].recoveryCodes).toEqual([
      { id: 'r1', code: 'AAAA-1111', used: false },
    ]);
    expect(defaultEntries[0].notes).toBe('Primary account');

    const withUsed = buildEmergencySheetEntries([first], {
      includeQrCodes: true,
      includeRecoveryCodes: true,
      includeUsedRecoveryCodes: true,
      includeNotes: false,
    });
    expect(withUsed[0].recoveryCodes).toHaveLength(2);
    expect(withUsed[0].notes).toBeUndefined();

    const minimal = buildEmergencySheetEntries([first], {
      includeQrCodes: false,
      includeRecoveryCodes: false,
      includeUsedRecoveryCodes: true,
      includeNotes: false,
    });
    expect(minimal[0].recoveryCodes).toEqual([]);
    expect(minimal[0].notes).toBeUndefined();
  });
});
