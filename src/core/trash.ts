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
 * Moves multiple accounts from `accounts` into `trash` (pruning expired trash first).
 */
export function softDeleteAccountsFromVault(
  accounts: Account[],
  trash: TrashedAccount[],
  accountIds: Iterable<string>,
  now = Date.now(),
): { accounts: Account[]; trash: TrashedAccount[]; removed: Account[] } {
  const { active } = pruneExpiredTrash(trash, now);
  const idSet = new Set(accountIds);
  if (idSet.size === 0) {
    return { accounts, trash: active, removed: [] };
  }

  const removed: Account[] = [];
  const nextAccounts: Account[] = [];
  for (const acc of accounts) {
    if (idSet.has(acc.id)) {
      removed.push(acc);
    } else {
      nextAccounts.push(acc);
    }
  }

  if (removed.length === 0) {
    return { accounts, trash: active, removed: [] };
  }

  const removedIdSet = new Set(removed.map((a) => a.id));
  const nextTrash: TrashedAccount[] = [
    ...removed.map((account) => ({ account, deletedAt: now })),
    ...active.filter((entry) => !removedIdSet.has(entry.account.id)),
  ];

  return { accounts: nextAccounts, trash: nextTrash, removed };
}

/**
 * Restores multiple trashed accounts back to `accounts`, regenerating colliding IDs.
 */
export function restoreAccountsFromTrash(
  accounts: Account[],
  trash: TrashedAccount[],
  accountIds: Iterable<string>,
  now = Date.now(),
): { accounts: Account[]; trash: TrashedAccount[]; restored: Account[] } {
  const { active } = pruneExpiredTrash(trash, now);
  const idSet = new Set(accountIds);
  if (idSet.size === 0) {
    return { accounts, trash: active, restored: [] };
  }

  const matched = active.filter((item) => idSet.has(item.account.id));
  if (matched.length === 0) {
    return { accounts, trash: active, restored: [] };
  }

  const matchedIdSet = new Set(matched.map((item) => item.account.id));
  const nextTrash = active.filter((item) => !matchedIdSet.has(item.account.id));
  const existingIds = new Set(accounts.map((a) => a.id));
  const restored: Account[] = [];

  for (const entry of matched) {
    let restoredId = entry.account.id;
    while (existingIds.has(restoredId)) {
      restoredId = crypto.randomUUID();
    }
    existingIds.add(restoredId);
    restored.push(
      restoredId === entry.account.id
        ? entry.account
        : { ...entry.account, id: restoredId },
    );
  }

  return {
    accounts: [...accounts, ...restored],
    trash: nextTrash,
    restored,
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
