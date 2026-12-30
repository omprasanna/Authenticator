import { describe, expect, it } from 'vitest';
import { encodeBase32 } from '../src/core/base32';
import {
  generateAccountCode,
  getEffectiveAccountCode,
  shouldRolloverCode,
} from '../src/core/otp';
import type { Account } from '../src/core/types';

const TEST_SECRET = encodeBase32(new TextEncoder().encode('12345678901234567890'));

const totpAccount: Account = {
  id: 'totp-1',
  issuer: 'Example',
  label: 'user@example.com',
  secret: TEST_SECRET,
  type: 'totp',
  algorithm: 'SHA-1',
  digits: 6,
  period: 30,
  counter: 0,
  domains: [],
  folder: '',
  pinned: false,
  order: 0,
  createdAt: 1000,
};

const steamAccount: Account = {
  id: 'steam-1',
  issuer: 'Steam',
  label: 'gamer',
  secret: TEST_SECRET,
  type: 'steam',
  algorithm: 'SHA-1',
  digits: 5,
  period: 30,
  counter: 0,
  domains: [],
  folder: '',
  pinned: false,
  order: 0,
  createdAt: 1000,
};

const hotpAccount: Account = {
  id: 'hotp-1',
  issuer: 'ExampleHOTP',
  label: 'user@example.com',
  secret: TEST_SECRET,
  type: 'hotp',
  algorithm: 'SHA-1',
  digits: 6,
  period: 30,
  counter: 0,
  domains: [],
  folder: '',
  pinned: false,
  order: 0,
  createdAt: 1000,
};

describe('Smart Expiry Rollover', () => {
  describe('shouldRolloverCode', () => {
    it('returns false when smartExpiryRollover is disabled', () => {
      expect(shouldRolloverCode(totpAccount, 1, false)).toBe(false);
      expect(shouldRolloverCode(totpAccount, 2, false)).toBe(false);
      expect(shouldRolloverCode(totpAccount, 0, false)).toBe(false);
    });

    it('returns false for HOTP accounts regardless of remaining or setting', () => {
      expect(shouldRolloverCode(hotpAccount, 1, true)).toBe(false);
      expect(shouldRolloverCode(hotpAccount, 0, true)).toBe(false);
    });

    it('returns true for TOTP when remaining < 3 and smartExpiryRollover is enabled', () => {
      expect(shouldRolloverCode(totpAccount, 2.9, true)).toBe(true);
      expect(shouldRolloverCode(totpAccount, 2, true)).toBe(true);
      expect(shouldRolloverCode(totpAccount, 1, true)).toBe(true);
      expect(shouldRolloverCode(totpAccount, 0, true)).toBe(true);
    });

    it('returns false for TOTP when remaining >= 3', () => {
      expect(shouldRolloverCode(totpAccount, 3, true)).toBe(false);
      expect(shouldRolloverCode(totpAccount, 15, true)).toBe(false);
      expect(shouldRolloverCode(totpAccount, 30, true)).toBe(false);
    });

    it('works for Steam TOTP accounts', () => {
      expect(shouldRolloverCode(steamAccount, 1, true)).toBe(true);
      expect(shouldRolloverCode(steamAccount, 5, true)).toBe(false);
    });
  });

  describe('getEffectiveAccountCode', () => {
    it('returns current code when remaining >= 3 with smartExpiryRollover enabled', async () => {
      // Period is 30s. At 15s into epoch (15000ms), remaining is 15s.
      const timestampMs = 15_000;
      const direct = await generateAccountCode(totpAccount, timestampMs, true);
      const effective = await getEffectiveAccountCode(totpAccount, {
        timestampMs,
        smartExpiryRollover: true,
      });

      expect(effective.isRollover).toBe(false);
      expect(effective.code).toBe(direct.code);
      expect(effective.remainingSeconds).toBe(direct.remainingSeconds);
    });

    it('returns next code when remaining < 3 and smartExpiryRollover is enabled', async () => {
      // At 28.5s into epoch (28500ms), remaining is 1.5s (< 3).
      const timestampMs = 28_500;
      const direct = await generateAccountCode(totpAccount, timestampMs, true);
      const effective = await getEffectiveAccountCode(totpAccount, {
        timestampMs,
        smartExpiryRollover: true,
      });

      expect(direct.remainingSeconds).toBeLessThan(3);
      expect(effective.isRollover).toBe(true);
      expect(effective.code).toBe(direct.nextCode);
      expect(effective.code).not.toBe(direct.code);
      expect(effective.remainingSeconds).toBe(direct.remainingSeconds + direct.period);
    });

    it('returns current code when remaining < 3 but smartExpiryRollover is false', async () => {
      const timestampMs = 28_500;
      const direct = await generateAccountCode(totpAccount, timestampMs, true);
      const effective = await getEffectiveAccountCode(totpAccount, {
        timestampMs,
        smartExpiryRollover: false,
      });

      expect(effective.isRollover).toBe(false);
      expect(effective.code).toBe(direct.code);
    });

    it('returns next code when forceNext is true even if remaining >= 3', async () => {
      const timestampMs = 15_000;
      const direct = await generateAccountCode(totpAccount, timestampMs, true);
      const effective = await getEffectiveAccountCode(totpAccount, {
        timestampMs,
        forceNext: true,
      });

      expect(effective.isRollover).toBe(true);
      expect(effective.code).toBe(direct.nextCode);
    });

    it('never rolls over HOTP accounts even with forceNext or rollover', async () => {
      const direct = await generateAccountCode(hotpAccount, 0, true);
      const effective = await getEffectiveAccountCode(hotpAccount, {
        smartExpiryRollover: true,
        forceNext: true,
      });

      expect(effective.isRollover).toBe(false);
      expect(effective.code).toBe(direct.code);
    });

    it('respects timeOffsetSeconds in rollover calculation', async () => {
      // At timestamp 15_000, but timeOffsetSeconds is 14s -> effective time is 29_000 -> remaining is 1s (< 3).
      const timestampMs = 15_000;
      const effective = await getEffectiveAccountCode(totpAccount, {
        timestampMs,
        timeOffsetSeconds: 14,
        smartExpiryRollover: true,
      });

      expect(effective.isRollover).toBe(true);
    });
  });
});
