import type { Account, TrashedAccount } from './types';

export const TRASH_RETENTION_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const TRASH_RETENTION_MS = TRASH_RETENTION_DAYS * MS_PER_DAY;

/**
 * Drops trash entries with invalid timestamps or older than the 30-day retention window.
 */
export function pruneExpiredTrash(
  trash: TrashedAccount[] | undefined,
  now = Date.now(),
): { active: TrashedAccount[]; expiredCount: number } {
  if (!trash || trash.length === 0) {
    return { active: [], expiredCount: 0 };
  }

  const active: TrashedAccount[] = [];
  let expiredCount = 0;

  for (const entry of trash) {
    if (
      !entry ||
      !entry.account ||
      typeof entry.deletedAt !== 'number' ||
      !Number.isFinite(entry.deletedAt) ||
      now - entry.deletedAt >= TRASH_RETENTION_MS
    ) {
      expiredCount++;
      continue;
    }
    active.push(entry);
  }

  return { active, expiredCount };
}

/**
 * Returns remaining whole days before a trashed account expires (clamped at 0).
 */
export function getDaysRemainingInTrash(deletedAt: number, now = Date.now()): number {
  if (!Number.isFinite(deletedAt)) return 0;
  return Math.max(0, Math.ceil((deletedAt + TRASH_RETENTION_MS - now) / MS_PER_DAY));
}

/**
 * Moves an account from `accounts` into `trash` (pruning expired trash first).
 */
export function softDeleteAccountFromVault(
  accounts: Account[],
  trash: TrashedAccount[],
  accountId: string,
  now = Date.now(),
): { accounts: Account[]; trash: TrashedAccount[]; removed: Account | null } {
  const { active } = pruneExpiredTrash(trash, now);
  const removed = accounts.find((a) => a.id === accountId) ?? null;
  if (!removed) {
    return { accounts, trash: active, removed: null };
  }

  const nextAccounts = accounts.filter((a) => a.id !== accountId);
  const nextTrash: TrashedAccount[] = [
    { account: removed, deletedAt: now },
    ...active.filter((entry) => entry.account.id !== accountId),
  ];

  return { accounts: nextAccounts, trash: nextTrash, removed };
}

/**
 * Restores a trashed account back to `accounts`, regenerating its ID only if it collides.
 */
export function restoreAccountFromTrash(
  accounts: Account[],
  trash: TrashedAccount[],
  accountId: string,
  now = Date.now(),
): { accounts: Account[]; trash: TrashedAccount[]; restored: Account | null } {
  const { active } = pruneExpiredTrash(trash, now);
  const entry = active.find((item) => item.account.id === accountId);
  if (!entry) {
    return { accounts, trash: active, restored: null };
  }

  const nextTrash = active.filter((item) => item.account.id !== accountId);
  const existingIds = new Set(accounts.map((a) => a.id));
  let restoredId = entry.account.id;
  while (existingIds.has(restoredId)) {
    restoredId = crypto.randomUUID();
  }

  const restoredAccount: Account =
    restoredId === entry.account.id ? entry.account : { ...entry.account, id: restoredId };

  return {
    accounts: [...accounts, restoredAccount],
    trash: nextTrash,
    restored: restoredAccount,
  };
}

/**
 * Removes a single account permanently from trash.
 */
export function permanentlyDeleteFromTrash(
  trash: TrashedAccount[],
  accountId: string,
): TrashedAccount[] {
  return trash.filter((entry) => entry.account.id !== accountId);
}
