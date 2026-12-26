import { normalizeBase32 } from './base32';
import { hasAutoDomainCoverage } from './domain-match';
import { getRecoveryCodeStats } from './recovery-codes';
import type { Account, BackupMeta } from './types';

export const MIN_TIME_OFFSET_SECONDS = -300;
export const MAX_TIME_OFFSET_SECONDS = 300;

export function clampTimeOffsetSeconds(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 0;
  }
  const truncated = Math.trunc(value);
  const clamped = Math.max(
    MIN_TIME_OFFSET_SECONDS,
    Math.min(MAX_TIME_OFFSET_SECONDS, truncated),
  );
  return clamped === 0 ? 0 : clamped;
}

export function applyTimeOffset(
  timestampMs: number,
  timeOffsetSeconds: number,
): number {
  return timestampMs + clampTimeOffsetSeconds(timeOffsetSeconds) * 1000;
}

export function formatTimeOffset(seconds: number): string {
  const n = clampTimeOffsetSeconds(seconds);
  if (n === 0) return '0s';
  return n > 0 ? `+${n}s` : `${n}s`;
}

export interface DuplicateSecretGroup {
  accounts: Account[];
}

export interface VaultHealthReport {
  totalAccounts: number;
  duplicateSecretGroups: DuplicateSecretGroup[];
  unmappedDomainAccounts: Account[];
  exhaustedRecoveryAccounts: Account[];
  withRecoveryCount: number;
  unencryptedVault: boolean;
  backupMissing: boolean;
  backupOutdated: boolean;
  changesSinceBackup: number;
  timeOffsetSeconds: number;
  issueCount: number;
}

export function analyzeVaultHealth(input: {
  accounts: Account[];
  encrypted: boolean;
  backupMeta: BackupMeta;
  timeOffsetSeconds: number;
}): VaultHealthReport {
  const { accounts, encrypted, backupMeta } = input;
  const timeOffsetSeconds = clampTimeOffsetSeconds(input.timeOffsetSeconds);

  const bySecret = new Map<string, Account[]>();
  const unmappedDomainAccounts: Account[] = [];
  const exhaustedRecoveryAccounts: Account[] = [];
  let withRecoveryCount = 0;

  for (const acc of accounts) {
    const normSecret = normalizeBase32(acc.secret);
    if (normSecret) {
      const group = bySecret.get(normSecret);
      if (group) group.push(acc);
      else bySecret.set(normSecret, [acc]);
    }

    if (!hasAutoDomainCoverage(acc)) {
      unmappedDomainAccounts.push(acc);
    }

    const stats = getRecoveryCodeStats(acc.recoveryCodes);
    if (stats.total > 0) {
      withRecoveryCount++;
      if (stats.unused === 0) {
        exhaustedRecoveryAccounts.push(acc);
      }
    }
  }

  const duplicateSecretGroups: DuplicateSecretGroup[] = [];
  for (const group of bySecret.values()) {
    if (group.length >= 2) {
      duplicateSecretGroups.push({ accounts: group });
    }
  }

  const hasAccounts = accounts.length > 0;
  const unencryptedVault = hasAccounts && !encrypted;
  const backupMissing = hasAccounts && backupMeta.lastBackupAt === null;
  const backupOutdated =
    hasAccounts &&
    backupMeta.lastBackupAt !== null &&
    (backupMeta.changesSinceBackup > 0 ||
      (backupMeta.lastModifiedAt !== null &&
        backupMeta.lastModifiedAt > backupMeta.lastBackupAt));

  let issueCount = 0;
  if (duplicateSecretGroups.length > 0) issueCount++;
  if (unmappedDomainAccounts.length > 0) issueCount++;
  if (exhaustedRecoveryAccounts.length > 0) issueCount++;
  if (unencryptedVault) issueCount++;
  if (backupMissing || backupOutdated) issueCount++;

  return {
    totalAccounts: accounts.length,
    duplicateSecretGroups,
    unmappedDomainAccounts,
    exhaustedRecoveryAccounts,
    withRecoveryCount,
    unencryptedVault,
    backupMissing,
    backupOutdated,
    changesSinceBackup: backupMeta.changesSinceBackup,
    timeOffsetSeconds,
    issueCount,
  };
}
