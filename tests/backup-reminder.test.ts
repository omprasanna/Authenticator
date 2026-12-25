import { describe, expect, it } from 'vitest';
import {
  BACKUP_SNOOZE_MS,
  DEFAULT_BACKUP_META,
  formatBackupAge,
  getBackupReminderState,
} from '../src/core/backup-reminder';

describe('backup-reminder helpers', () => {
  const now = 1_800_000_000_000;

  it('returns no reminder when the vault is empty', () => {
    expect(getBackupReminderState(DEFAULT_BACKUP_META, 0, true, now)).toEqual({
      needsBackup: false,
      shouldShowBanner: false,
      reason: 'none',
      changesSinceBackup: 0,
      snoozed: false,
    });
  });

  it('flags never-backed-up vaults and respects enabled toggle and snooze window', () => {
    const active = getBackupReminderState(DEFAULT_BACKUP_META, 3, true, now);
    expect(active).toEqual({
      needsBackup: true,
      shouldShowBanner: true,
      reason: 'never_backed_up',
      changesSinceBackup: 0,
      snoozed: false,
    });

    const disabled = getBackupReminderState(DEFAULT_BACKUP_META, 3, false, now);
    expect(disabled.needsBackup).toBe(true);
    expect(disabled.shouldShowBanner).toBe(false);

    const snoozedMeta = { ...DEFAULT_BACKUP_META, snoozedUntil: now + BACKUP_SNOOZE_MS };
    const snoozed = getBackupReminderState(snoozedMeta, 3, true, now + 1_000);
    expect(snoozed.snoozed).toBe(true);
    expect(snoozed.shouldShowBanner).toBe(false);

    const expiredSnooze = getBackupReminderState(
      snoozedMeta,
      3,
      true,
      now + BACKUP_SNOOZE_MS,
    );
    expect(expiredSnooze.snoozed).toBe(false);
    expect(expiredSnooze.shouldShowBanner).toBe(true);
  });

  it('detects clean vs dirty vaults using changesSinceBackup and lastModifiedAt', () => {
    const clean = getBackupReminderState(
      {
        lastBackupAt: now - 10_000,
        lastModifiedAt: now - 20_000,
        changesSinceBackup: 0,
        snoozedUntil: null,
      },
      2,
      true,
      now,
    );
    expect(clean.needsBackup).toBe(false);
    expect(clean.shouldShowBanner).toBe(false);
    expect(clean.reason).toBe('none');

    const dirtyCount = getBackupReminderState(
      {
        lastBackupAt: now - 10_000,
        lastModifiedAt: now - 5_000,
        changesSinceBackup: 3,
        snoozedUntil: null,
      },
      2,
      true,
      now,
    );
    expect(dirtyCount.needsBackup).toBe(true);
    expect(dirtyCount.shouldShowBanner).toBe(true);
    expect(dirtyCount.reason).toBe('changes_since_backup');
    expect(dirtyCount.changesSinceBackup).toBe(3);

    const dirtyTimestampOnly = getBackupReminderState(
      {
        lastBackupAt: now - 10_000,
        lastModifiedAt: now - 1_000,
        changesSinceBackup: 0,
        snoozedUntil: null,
      },
      2,
      true,
      now,
    );
    expect(dirtyTimestampOnly.needsBackup).toBe(true);
    expect(dirtyTimestampOnly.reason).toBe('changes_since_backup');
  });

  it('formats relative backup ages cleanly', () => {
    expect(formatBackupAge(null, now)).toBe('Never');
    expect(formatBackupAge(now + 5_000, now)).toBe('just now');
    expect(formatBackupAge(now - 30_000, now)).toBe('just now');
    expect(formatBackupAge(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatBackupAge(now - 3 * 3_600_000, now)).toBe('3h ago');
    expect(formatBackupAge(now - 4 * 86_400_000, now)).toBe('4d ago');
  });
});
