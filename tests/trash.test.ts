import { describe, expect, it } from 'vitest';
import {
  TRASH_RETENTION_MS,
  getDaysRemainingInTrash,
  permanentlyDeleteFromTrash,
  pruneExpiredTrash,
  restoreAccountFromTrash,
  restoreAccountsFromTrash,
  softDeleteAccountFromVault,
  softDeleteAccountsFromVault,
} from '../src/core/trash';
import type { Account, TrashedAccount } from '../src/core/types';

function makeAccount(id: string, issuer = 'GitHub'): Account {
  return {
    id,
    type: 'totp',
    issuer,
    label: `${id}@example.com`,
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: [],
    folder: '',
    pinned: false,
    order: 0,
    createdAt: 1,
  };
}

describe('trash helpers', () => {
  const now = 1_700_000_000_000;

  it('prunes expired and malformed trash entries while keeping active ones', () => {
    const fresh: TrashedAccount = { account: makeAccount('fresh'), deletedAt: now - 5_000 };
    const exactBoundary: TrashedAccount = {
      account: makeAccount('expired-exact'),
      deletedAt: now - TRASH_RETENTION_MS,
    };
    const old: TrashedAccount = {
      account: makeAccount('old'),
      deletedAt: now - TRASH_RETENTION_MS - 1_000,
    };
    const badTimestamp: TrashedAccount = {
      account: makeAccount('bad'),
      deletedAt: Number.NaN,
    };

    const result = pruneExpiredTrash([fresh, exactBoundary, old, badTimestamp], now);
    expect(result.expiredCount).toBe(3);
    expect(result.active).toEqual([fresh]);
  });

  it('computes days remaining and clamps expired entries to 0', () => {
    expect(getDaysRemainingInTrash(now, now)).toBe(30);
    expect(getDaysRemainingInTrash(now - 5 * 24 * 60 * 60 * 1000, now)).toBe(25);
    expect(getDaysRemainingInTrash(now - TRASH_RETENTION_MS + 1000, now)).toBe(1);
    expect(getDaysRemainingInTrash(now - TRASH_RETENTION_MS - 1000, now)).toBe(0);
    expect(getDaysRemainingInTrash(Number.NaN, now)).toBe(0);
  });

  it('soft-deletes an account into trash, deduplicates existing id, and ignores missing ids', () => {
    const a = makeAccount('a');
    const b = makeAccount('b');
    const expired: TrashedAccount = {
      account: makeAccount('old'),
      deletedAt: now - TRASH_RETENTION_MS - 10,
    };
    const dup: TrashedAccount = {
      account: a,
      deletedAt: now - 10_000,
    };

    const missing = softDeleteAccountFromVault([a, b], [expired], 'missing', now);
    expect(missing.removed).toBeNull();
    expect(missing.accounts).toEqual([a, b]);
    expect(missing.trash).toEqual([]);

    const res = softDeleteAccountFromVault([a, b], [expired, dup], 'a', now);
    expect(res.removed).toEqual(a);
    expect(res.accounts).toEqual([b]);
    expect(res.trash).toEqual([{ account: a, deletedAt: now }]);
  });

  it('restores a trashed account and regenerates its id on collision', () => {
    const existing = makeAccount('same-id', 'Current');
    const trashed: TrashedAccount = {
      account: makeAccount('same-id', 'Deleted'),
      deletedAt: now - 1_000,
    };

    const restoredCollision = restoreAccountFromTrash([existing], [trashed], 'same-id', now);
    expect(restoredCollision.trash).toEqual([]);
    expect(restoredCollision.accounts).toHaveLength(2);
    expect(restoredCollision.restored).not.toBeNull();
    expect(restoredCollision.restored?.id).not.toBe('same-id');
    expect(restoredCollision.restored?.issuer).toBe('Deleted');

    const cleanRes = restoreAccountFromTrash([], [trashed], 'same-id', now);
    expect(cleanRes.restored?.id).toBe('same-id');
    expect(cleanRes.accounts).toEqual([trashed.account]);
  });

  it('permanently deletes only the targeted entry from trash', () => {
    const t1: TrashedAccount = { account: makeAccount('1'), deletedAt: now };
    const t2: TrashedAccount = { account: makeAccount('2'), deletedAt: now };

    expect(permanentlyDeleteFromTrash([t1, t2], '1')).toEqual([t2]);
    expect(permanentlyDeleteFromTrash([t1, t2], 'missing')).toEqual([t1, t2]);
  });

  it('soft-deletes and restores multiple accounts atomically, handling collisions and expired trash', () => {
    const a = makeAccount('a', 'Alpha');
    const b = makeAccount('b', 'Beta');
    const c = makeAccount('c', 'Gamma');
    const expired: TrashedAccount = {
      account: makeAccount('old'),
      deletedAt: now - TRASH_RETENTION_MS - 10,
    };

    const deleted = softDeleteAccountsFromVault([a, b, c], [expired], ['a', 'c', 'missing'], now);
    expect(deleted.removed.map((x) => x.id)).toEqual(['a', 'c']);
    expect(deleted.accounts.map((x) => x.id)).toEqual(['b']);
    expect(deleted.trash.map((t) => t.account.id)).toEqual(['a', 'c']);

    // Restoring when one ID already exists regenerates only the colliding ID
    const colliding = makeAccount('a', 'ExistingAlpha');
    const restored = restoreAccountsFromTrash(
      [colliding, b],
      deleted.trash,
      ['a', 'c'],
      now + 1000,
    );
    expect(restored.trash).toEqual([]);
    expect(restored.restored).toHaveLength(2);
    expect(restored.restored[0].id).not.toBe('a');
    expect(restored.restored[0].issuer).toBe('Alpha');
    expect(restored.restored[1].id).toBe('c');
    expect(restored.accounts).toHaveLength(4);
  });
});
