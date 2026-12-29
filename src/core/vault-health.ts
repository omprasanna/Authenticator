import { normalizeBase32 } from './base32';
import { hasAutoDomainCoverage } from './domain-match';
import { getRecoveryCodeStats } from './recovery-codes';
import type { Account, BackupMeta } from './types';

export const MIN_TIME_OFFSET_SECONDS = -300;
export const MAX_TIME_OFFSET_SECONDS = 300;

export const STALE_ACCOUNT_DAYS = 180;
export const VERY_STALE_ACCOUNT_DAYS = 365;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const STALE_ACCOUNT_MS = STALE_ACCOUNT_DAYS * MS_PER_DAY;
export const VERY_STALE_ACCOUNT_MS = VERY_STALE_ACCOUNT_DAYS * MS_PER_DAY;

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

export function getAccountLastActivityAt(
  account: Pick<Account, 'createdAt' | 'lastUsedAt'>,
): number | null {
  if (
    typeof account.lastUsedAt === 'number' &&
    Number.isFinite(account.lastUsedAt) &&
    account.lastUsedAt > 0
  ) {
    return account.lastUsedAt;
  }
  if (
    typeof account.createdAt === 'number' &&
    Number.isFinite(account.createdAt) &&
    account.createdAt > 0
  ) {
    return account.createdAt;
  }
  return null;
}

export function getAccountInactivityDays(
  account: Pick<Account, 'createdAt' | 'lastUsedAt'>,
  now = Date.now(),
): number | null {
  const activityAt = getAccountLastActivityAt(account);
  if (activityAt === null) return null;
  return Math.max(0, Math.floor((now - activityAt) / MS_PER_DAY));
}

export function isAccountStale(
  account: Pick<Account, 'createdAt' | 'lastUsedAt'>,
  now = Date.now(),
  thresholdMs = STALE_ACCOUNT_MS,
): boolean {
  const activityAt = getAccountLastActivityAt(account);
  if (activityAt === null) return false;
  return now - activityAt >= thresholdMs;
}

export interface AccountActivityInfo {
  label: string;
  isStale: boolean;
  isVeryStale: boolean;
  neverUsed: boolean;
  ageDays: number | null;
  lastActivityAt: number | null;
}

export function formatAccountActivity(
  account: Pick<Account, 'createdAt' | 'lastUsedAt'>,
  now = Date.now(),
): AccountActivityInfo {
  const neverUsed = !(
    typeof account.lastUsedAt === 'number' &&
    Number.isFinite(account.lastUsedAt) &&
    account.lastUsedAt > 0
  );
  const lastActivityAt = getAccountLastActivityAt(account);
  const ageDays = getAccountInactivityDays(account, now);
  const isStale = isAccountStale(account, now, STALE_ACCOUNT_MS);
  const isVeryStale = isAccountStale(account, now, VERY_STALE_ACCOUNT_MS);

  let label: string;
  if (!neverUsed && ageDays !== null) {
    if (ageDays === 0) label = 'Today';
    else if (ageDays < 30) label = `${ageDays}d ago`;
    else if (ageDays < 365) label = `${Math.min(11, Math.floor(ageDays / 30))}mo ago`;
    else label = `${Math.floor(ageDays / 365)}y ago`;
  } else if (ageDays !== null && ageDays >= VERY_STALE_ACCOUNT_DAYS) {
    label = `Unused (${Math.floor(ageDays / 365)}y)`;
  } else if (ageDays !== null && ageDays >= STALE_ACCOUNT_DAYS) {
    label = `Unused (${Math.min(11, Math.floor(ageDays / 30))}mo)`;
  } else {
    label = 'Never';
  }

  return {
    label,
    isStale,
    isVeryStale,
    neverUsed,
    ageDays,
    lastActivityAt,
  };
}

export interface DuplicateSecretGroup {
  accounts: Account[];
}

export interface VaultHealthReport {
  totalAccounts: number;
  duplicateSecretGroups: DuplicateSecretGroup[];
  unmappedDomainAccounts: Account[];
  exhaustedRecoveryAccounts: Account[];
  missingRecoveryAccounts: Account[];
  withRecoveryCount: number;
  coveredRecoveryCount: number;
  recoveryCoveragePercent: number;
  staleAccounts: Account[];
  veryStaleAccounts: Account[];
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
  now?: number;
}): VaultHealthReport {
  const { accounts, encrypted, backupMeta } = input;
  const now = input.now ?? Date.now();
  const timeOffsetSeconds = clampTimeOffsetSeconds(input.timeOffsetSeconds);

  const bySecret = new Map<string, Account[]>();
  const unmappedDomainAccounts: Account[] = [];
  const exhaustedRecoveryAccounts: Account[] = [];
  const missingRecoveryAccounts: Account[] = [];
  const staleAccounts: Account[] = [];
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
    } else {
      missingRecoveryAccounts.push(acc);
    }

    if (isAccountStale(acc, now, STALE_ACCOUNT_MS)) {
      staleAccounts.push(acc);
    }
  }

  staleAccounts.sort(
    (a, b) => (getAccountLastActivityAt(a) ?? 0) - (getAccountLastActivityAt(b) ?? 0),
  );
  const veryStaleAccounts = staleAccounts.filter((acc) =>
    isAccountStale(acc, now, VERY_STALE_ACCOUNT_MS),
  );

  const coveredRecoveryCount = withRecoveryCount - exhaustedRecoveryAccounts.length;
  const recoveryCoveragePercent =
    accounts.length === 0 ? 100 : Math.round((coveredRecoveryCount / accounts.length) * 100);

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
  if (exhaustedRecoveryAccounts.length > 0 || missingRecoveryAccounts.length > 0) issueCount++;
  if (staleAccounts.length > 0) issueCount++;
  if (unencryptedVault) issueCount++;
  if (backupMissing || backupOutdated) issueCount++;

  return {
    totalAccounts: accounts.length,
    duplicateSecretGroups,
    unmappedDomainAccounts,
    exhaustedRecoveryAccounts,
    missingRecoveryAccounts,
    withRecoveryCount,
    coveredRecoveryCount,
    recoveryCoveragePercent,
    staleAccounts,
    veryStaleAccounts,
    unencryptedVault,
    backupMissing,
    backupOutdated,
    changesSinceBackup: backupMeta.changesSinceBackup,
    timeOffsetSeconds,
    issueCount,
  };
}
