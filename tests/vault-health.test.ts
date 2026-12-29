import { describe, expect, it } from 'vitest';
import { hasAutoDomainCoverage } from '../src/core/domain-match';
import { sanitizeAccount } from '../src/core/importers';
import type { Account, BackupMeta } from '../src/core/types';
import {
  MAX_TIME_OFFSET_SECONDS,
  MIN_TIME_OFFSET_SECONDS,
  STALE_ACCOUNT_DAYS,
  VERY_STALE_ACCOUNT_DAYS,
  analyzeVaultHealth,
  applyTimeOffset,
  clampTimeOffsetSeconds,
  formatAccountActivity,
  formatTimeOffset,
} from '../src/core/vault-health';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 29);

function makeAccount(id: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    type: 'totp',
    issuer: 'GitHub',
    label: `${id}@example.com`,
    secret: `JBSWY3DPEHPK3PX${id.toUpperCase().slice(0, 1) || 'P'}`,
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: [],
    folder: '',
    pinned: false,
    order: 0,
    createdAt: NOW - 10 * DAY_MS,
    ...overrides,
  };
}

const freshBackup: BackupMeta = {
  lastBackupAt: NOW - 1_000,
  lastModifiedAt: NOW - 2_000,
  changesSinceBackup: 0,
  snoozedUntil: null,
};

describe('vault-health time offset helpers', () => {
  it('clamps, truncates, and normalizes time offsets strictly', () => {
    expect(clampTimeOffsetSeconds(0)).toBe(0);
    expect(Object.is(clampTimeOffsetSeconds(-0), 0)).toBe(true);
    expect(clampTimeOffsetSeconds(12.9)).toBe(12);
    expect(clampTimeOffsetSeconds(-12.9)).toBe(-12);
    expect(clampTimeOffsetSeconds(999)).toBe(MAX_TIME_OFFSET_SECONDS);
    expect(clampTimeOffsetSeconds(-999)).toBe(MIN_TIME_OFFSET_SECONDS);
    expect(clampTimeOffsetSeconds(Number.NaN)).toBe(0);
    expect(clampTimeOffsetSeconds('15')).toBe(0);
  });

  it('applies and formats time offsets accurately', () => {
    expect(applyTimeOffset(1_000_000, 30)).toBe(1_030_000);
    expect(applyTimeOffset(1_000_000, -15)).toBe(985_000);
    expect(formatTimeOffset(0)).toBe('0s');
    expect(formatTimeOffset(30)).toBe('+30s');
    expect(formatTimeOffset(-15)).toBe('-15s');
    expect(formatTimeOffset(500)).toBe('+300s');
  });
});

describe('hasAutoDomainCoverage', () => {
  it('recognizes explicit domains, known aliases, and domain-like issuers', () => {
    expect(hasAutoDomainCoverage({ issuer: 'Private App', domains: ['app.internal'] })).toBe(true);
    expect(hasAutoDomainCoverage({ issuer: 'GitHub', domains: [] })).toBe(true);
    expect(hasAutoDomainCoverage({ issuer: 'sso.acme.org', domains: [] })).toBe(true);
    expect(hasAutoDomainCoverage({ issuer: 'Local Bank', domains: [] })).toBe(false);
    expect(hasAutoDomainCoverage({ issuer: 'Local Bank', domains: ['   '] })).toBe(false);
    expect(hasAutoDomainCoverage({ issuer: 'Constructor', domains: [] })).toBe(false);
    expect(hasAutoDomainCoverage({ issuer: 'toString', domains: [] })).toBe(false);
  });
});

describe('formatAccountActivity', () => {
  it('formats used and never-used activity ages accurately', () => {
    expect(
      formatAccountActivity({ createdAt: NOW - 10 * DAY_MS, lastUsedAt: NOW }, NOW).label,
    ).toBe('Today');
    expect(
      formatAccountActivity({ createdAt: NOW - 10 * DAY_MS, lastUsedAt: NOW - 5 * DAY_MS }, NOW)
        .label,
    ).toBe('5d ago');
    expect(
      formatAccountActivity({ createdAt: NOW - 200 * DAY_MS, lastUsedAt: NOW - 90 * DAY_MS }, NOW)
        .label,
    ).toBe('3mo ago');
    expect(
      formatAccountActivity({ createdAt: NOW - 500 * DAY_MS, lastUsedAt: NOW - 400 * DAY_MS }, NOW)
        .label,
    ).toBe('1y ago');
    expect(formatAccountActivity({ createdAt: NOW - 10 * DAY_MS }, NOW).label).toBe('Never');
    expect(formatAccountActivity({ createdAt: NOW - 180 * DAY_MS }, NOW).label).toBe(
      'Unused (6mo)',
    );
    expect(
      formatAccountActivity({ createdAt: NOW - 400 * DAY_MS, lastUsedAt: NOW - 362 * DAY_MS }, NOW)
        .label,
    ).toBe('11mo ago');
    expect(formatAccountActivity({ createdAt: NOW - 362 * DAY_MS }, NOW).label).toBe(
      'Unused (11mo)',
    );
    expect(formatAccountActivity({ createdAt: NOW - 365 * DAY_MS }, NOW).label).toBe('Unused (1y)');
  });
});

describe('analyzeVaultHealth', () => {
  it('reports zero issues for a healthy encrypted backed-up vault', () => {
    const report = analyzeVaultHealth({
      accounts: [
        makeAccount('a', {
          secret: 'JBSWY3DPEHPK3PXP',
          issuer: 'GitHub',
          createdAt: NOW - 30 * DAY_MS,
          lastUsedAt: NOW - 2 * DAY_MS,
          recoveryCodes: [{ id: 'r1', code: 'AAAA-BBBB', used: false }],
        }),
        makeAccount('b', {
          secret: 'GEZDGNBVGY3TQOJQ',
          issuer: 'Custom Portal',
          domains: ['portal.company.com'],
          createdAt: NOW - 400 * DAY_MS,
          lastUsedAt: NOW - 5 * DAY_MS,
          recoveryCodes: [{ id: 'r2', code: 'CCCC-DDDD', used: false }],
        }),
      ],
      encrypted: true,
      backupMeta: freshBackup,
      timeOffsetSeconds: 0,
      now: NOW,
    });

    expect(report.issueCount).toBe(0);
    expect(report.duplicateSecretGroups).toEqual([]);
    expect(report.unmappedDomainAccounts).toEqual([]);
    expect(report.exhaustedRecoveryAccounts).toEqual([]);
    expect(report.missingRecoveryAccounts).toEqual([]);
    expect(report.withRecoveryCount).toBe(2);
    expect(report.coveredRecoveryCount).toBe(2);
    expect(report.recoveryCoveragePercent).toBe(100);
    expect(report.staleAccounts).toEqual([]);
    expect(report.veryStaleAccounts).toEqual([]);
    expect(report.unencryptedVault).toBe(false);
    expect(report.backupMissing).toBe(false);
    expect(report.backupOutdated).toBe(false);
  });

  it('detects duplicate secrets, unmapped domains, recovery gaps, stale accounts, missing backup, and unencrypted vault', () => {
    const report = analyzeVaultHealth({
      accounts: [
        makeAccount('a', {
          secret: 'jbsw y3dp ehpk 3pxp',
          issuer: 'GitHub',
          createdAt: NOW - 200 * DAY_MS,
        }),
        makeAccount('b', {
          secret: 'JBSWY3DPEHPK3PXP',
          issuer: 'Mystery VPN',
          domains: [],
          createdAt: NOW - 500 * DAY_MS,
          lastUsedAt: NOW - 400 * DAY_MS,
          recoveryCodes: [{ id: 'r1', code: '1111-2222', used: true }],
        }),
      ],
      encrypted: false,
      backupMeta: {
        lastBackupAt: null,
        lastModifiedAt: NOW - 5_000,
        changesSinceBackup: 2,
        snoozedUntil: null,
      },
      timeOffsetSeconds: 45,
      now: NOW,
    });

    expect(report.issueCount).toBe(6);
    expect(report.duplicateSecretGroups).toHaveLength(1);
    expect(report.duplicateSecretGroups[0].accounts.map((a) => a.id)).toEqual(['a', 'b']);
    expect(report.unmappedDomainAccounts.map((a) => a.id)).toEqual(['b']);
    expect(report.exhaustedRecoveryAccounts.map((a) => a.id)).toEqual(['b']);
    expect(report.missingRecoveryAccounts.map((a) => a.id)).toEqual(['a']);
    expect(report.withRecoveryCount).toBe(1);
    expect(report.coveredRecoveryCount).toBe(0);
    expect(report.recoveryCoveragePercent).toBe(0);
    expect(report.staleAccounts.map((a) => a.id)).toEqual(['b', 'a']);
    expect(report.veryStaleAccounts.map((a) => a.id)).toEqual(['b']);
    expect(report.unencryptedVault).toBe(true);
    expect(report.backupMissing).toBe(true);
    expect(report.timeOffsetSeconds).toBe(45);
  });

  it('calculates recovery coverage math and flags missing recovery codes alone', () => {
    const report = analyzeVaultHealth({
      accounts: [
        makeAccount('covered', {
          secret: 'JBSWY3DPEHPK3PXP',
          recoveryCodes: [{ id: 'r1', code: '1111', used: false }],
        }),
        makeAccount('exhausted', {
          secret: 'GEZDGNBVGY3TQOJQ',
          recoveryCodes: [{ id: 'r2', code: '2222', used: true }],
        }),
        makeAccount('missing', {
          secret: 'MZXW6YTBOI',
        }),
      ],
      encrypted: true,
      backupMeta: freshBackup,
      timeOffsetSeconds: 0,
      now: NOW,
    });

    expect(report.withRecoveryCount).toBe(2);
    expect(report.coveredRecoveryCount).toBe(1);
    expect(report.recoveryCoveragePercent).toBe(33);
    expect(report.missingRecoveryAccounts.map((a) => a.id)).toEqual(['missing']);
    expect(report.exhaustedRecoveryAccounts.map((a) => a.id)).toEqual(['exhausted']);
    expect(report.issueCount).toBe(1);
  });

  it('applies exact 6-month and 12-month stale boundaries and prefers lastUsedAt over createdAt', () => {
    const report = analyzeVaultHealth({
      accounts: [
        makeAccount('fresh-179d', {
          secret: 'JBSWY3DPEHPK3PXP',
          createdAt: NOW - (STALE_ACCOUNT_DAYS - 1) * DAY_MS,
          recoveryCodes: [{ id: 'r1', code: 'A', used: false }],
        }),
        makeAccount('saved-by-use', {
          secret: 'GEZDGNBVGY3TQOJQ',
          createdAt: NOW - 800 * DAY_MS,
          lastUsedAt: NOW - 10 * DAY_MS,
          recoveryCodes: [{ id: 'r2', code: 'B', used: false }],
        }),
        makeAccount('stale-180d', {
          secret: 'MZXW6YTBOI',
          createdAt: NOW - STALE_ACCOUNT_DAYS * DAY_MS,
          recoveryCodes: [{ id: 'r3', code: 'C', used: false }],
        }),
        makeAccount('very-stale-365d', {
          secret: 'NB2HI4DTHIXS6Y3P',
          createdAt: NOW - 900 * DAY_MS,
          lastUsedAt: NOW - VERY_STALE_ACCOUNT_DAYS * DAY_MS,
          recoveryCodes: [{ id: 'r4', code: 'D', used: false }],
        }),
      ],
      encrypted: true,
      backupMeta: freshBackup,
      timeOffsetSeconds: 0,
      now: NOW,
    });

    expect(report.staleAccounts.map((a) => a.id)).toEqual(['very-stale-365d', 'stale-180d']);
    expect(report.veryStaleAccounts.map((a) => a.id)).toEqual(['very-stale-365d']);
    expect(report.issueCount).toBe(1);
  });
});

describe('sanitizeAccount lastUsedAt', () => {
  it('preserves valid positive lastUsedAt and drops invalid values', () => {
    const base = {
      issuer: 'GitHub',
      label: 'me@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
    };

    const valid = sanitizeAccount({ ...base, lastUsedAt: 1_700_000_000_000.9 });
    expect(valid?.lastUsedAt).toBe(1_700_000_000_000);

    expect('lastUsedAt' in (sanitizeAccount({ ...base, lastUsedAt: 0 }) ?? {})).toBe(false);
    expect('lastUsedAt' in (sanitizeAccount({ ...base, lastUsedAt: -123 }) ?? {})).toBe(false);
    expect('lastUsedAt' in (sanitizeAccount({ ...base, lastUsedAt: Number.NaN }) ?? {})).toBe(false);
    expect('lastUsedAt' in (sanitizeAccount({ ...base, lastUsedAt: '12345' }) ?? {})).toBe(false);
    expect('lastUsedAt' in (sanitizeAccount(base) ?? {})).toBe(false);
  });
});
