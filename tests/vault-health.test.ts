import { describe, expect, it } from 'vitest';
import { hasAutoDomainCoverage } from '../src/core/domain-match';
import type { Account, BackupMeta } from '../src/core/types';
import {
  MAX_TIME_OFFSET_SECONDS,
  MIN_TIME_OFFSET_SECONDS,
  analyzeVaultHealth,
  applyTimeOffset,
  clampTimeOffsetSeconds,
  formatTimeOffset,
} from '../src/core/vault-health';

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
    createdAt: 1,
    ...overrides,
  };
}

const freshBackup: BackupMeta = {
  lastBackupAt: 2_000,
  lastModifiedAt: 1_000,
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

describe('analyzeVaultHealth', () => {
  it('reports zero issues for a healthy encrypted backed-up vault', () => {
    const report = analyzeVaultHealth({
      accounts: [
        makeAccount('a', {
          secret: 'JBSWY3DPEHPK3PXP',
          issuer: 'GitHub',
          recoveryCodes: [{ id: 'r1', code: 'AAAA-BBBB', used: false }],
        }),
        makeAccount('b', {
          secret: 'GEZDGNBVGY3TQOJQ',
          issuer: 'Custom Portal',
          domains: ['portal.company.com'],
        }),
      ],
      encrypted: true,
      backupMeta: freshBackup,
      timeOffsetSeconds: 0,
    });

    expect(report.issueCount).toBe(0);
    expect(report.duplicateSecretGroups).toEqual([]);
    expect(report.unmappedDomainAccounts).toEqual([]);
    expect(report.exhaustedRecoveryAccounts).toEqual([]);
    expect(report.withRecoveryCount).toBe(1);
    expect(report.unencryptedVault).toBe(false);
    expect(report.backupMissing).toBe(false);
    expect(report.backupOutdated).toBe(false);
  });

  it('detects duplicate secrets, unmapped domains, exhausted recovery codes, missing backup, and unencrypted vault', () => {
    const report = analyzeVaultHealth({
      accounts: [
        makeAccount('a', {
          secret: 'jbsw y3dp ehpk 3pxp',
          issuer: 'GitHub',
        }),
        makeAccount('b', {
          secret: 'JBSWY3DPEHPK3PXP',
          issuer: 'Mystery VPN',
          domains: [],
          recoveryCodes: [{ id: 'r1', code: '1111-2222', used: true }],
        }),
      ],
      encrypted: false,
      backupMeta: {
        lastBackupAt: null,
        lastModifiedAt: 5_000,
        changesSinceBackup: 2,
        snoozedUntil: null,
      },
      timeOffsetSeconds: 45,
    });

    expect(report.issueCount).toBe(5);
    expect(report.duplicateSecretGroups).toHaveLength(1);
    expect(report.duplicateSecretGroups[0].accounts.map((a) => a.id)).toEqual(['a', 'b']);
    expect(report.unmappedDomainAccounts.map((a) => a.id)).toEqual(['b']);
    expect(report.exhaustedRecoveryAccounts.map((a) => a.id)).toEqual(['b']);
    expect(report.unencryptedVault).toBe(true);
    expect(report.backupMissing).toBe(true);
    expect(report.timeOffsetSeconds).toBe(45);
  });
});
