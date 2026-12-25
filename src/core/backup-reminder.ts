import type { BackupMeta } from './types';

export const BACKUP_SNOOZE_DAYS = 7;
export const BACKUP_SNOOZE_MS = BACKUP_SNOOZE_DAYS * 24 * 60 * 60 * 1000;

export const DEFAULT_BACKUP_META: BackupMeta = {
  lastBackupAt: null,
  lastModifiedAt: null,
  changesSinceBackup: 0,
  snoozedUntil: null,
};

export interface BackupReminderState {
  needsBackup: boolean;
  shouldShowBanner: boolean;
  reason: 'none' | 'never_backed_up' | 'changes_since_backup';
  changesSinceBackup: number;
  snoozed: boolean;
}

/**
 * Evaluates whether the vault needs a backup and whether the popup reminder banner
 * should be displayed right now.
 */
export function getBackupReminderState(
  meta: BackupMeta,
  accountCount: number,
  enabled: boolean,
  now = Date.now(),
): BackupReminderState {
  if (accountCount <= 0) {
    return {
      needsBackup: false,
      shouldShowBanner: false,
      reason: 'none',
      changesSinceBackup: 0,
      snoozed: false,
    };
  }

  const neverBackedUp = meta.lastBackupAt === null;
  const hasChanges =
    !neverBackedUp &&
    (meta.changesSinceBackup > 0 ||
      (meta.lastModifiedAt !== null && meta.lastModifiedAt > (meta.lastBackupAt ?? 0)));
  const needsBackup = neverBackedUp || hasChanges;
  const snoozed = meta.snoozedUntil !== null && now < meta.snoozedUntil;
  const shouldShowBanner = enabled && needsBackup && !snoozed;
  const reason: BackupReminderState['reason'] = neverBackedUp
    ? 'never_backed_up'
    : hasChanges
      ? 'changes_since_backup'
      : 'none';

  return {
    needsBackup,
    shouldShowBanner,
    reason,
    changesSinceBackup: Math.max(0, meta.changesSinceBackup),
    snoozed,
  };
}

/**
 * Formats a human-readable relative age string for the last backup timestamp.
 */
export function formatBackupAge(timestampMs: number | null, now = Date.now()): string {
  if (timestampMs === null || !Number.isFinite(timestampMs)) {
    return 'Never';
  }

  const diff = Math.max(0, now - timestampMs);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;

  if (diff < minute) return 'just now';
  if (diff < hour) return `${Math.floor(diff / minute)}m ago`;
  if (diff < day) return `${Math.floor(diff / hour)}h ago`;
  return `${Math.floor(diff / day)}d ago`;
}
