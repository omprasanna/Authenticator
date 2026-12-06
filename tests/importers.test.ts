import { describe, expect, it } from 'vitest';
import { mergeImportedAccounts } from '../src/core/importers';
import type { Account } from '../src/core/types';

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'existing-id',
    type: 'totp',
    issuer: 'GitHub',
    label: 'dev@example.com',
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
    ...overrides,
  };
}

describe('mergeImportedAccounts', () => {
  it('preserves an incoming id when it does not collide', () => {
    const { added } = mergeImportedAccounts([], [makeAccount({ id: 'free-id' })]);

    expect(added).toHaveLength(1);
    expect(added[0].id).toBe('free-id');
  });

  it('skips exact duplicates and reports the skipped account', () => {
    const existing = [makeAccount({ id: 'same-id' })];
    const incoming = [makeAccount({ id: 'same-id' })];

    const { added, skippedDuplicates, skipped, merged } = mergeImportedAccounts(
      existing,
      incoming,
    );

    expect(added).toHaveLength(0);
    expect(skippedDuplicates).toBe(1);
    expect(skipped).toHaveLength(1);
    expect(skipped[0].id).toBe('same-id');
    expect(merged).toHaveLength(1);
  });

  it('assigns a new id when a renamed account is imported with its old id', () => {
    // The backup was taken before the label was changed, so the fingerprint
    // differs but the stored id still matches the existing account.
    const existing = [makeAccount({ id: 'shared-id', label: 'renamed@example.com' })];
    const incoming = [makeAccount({ id: 'shared-id', label: 'old@example.com' })];

    const { added, skippedDuplicates, merged } = mergeImportedAccounts(existing, incoming);

    expect(skippedDuplicates).toBe(0);
    expect(added).toHaveLength(1);
    expect(added[0].id).not.toBe('shared-id');
    expect(merged).toHaveLength(2);
    expect(new Set(merged.map((a) => a.id)).size).toBe(2);
  });

  it('de-duplicates ids across multiple incoming accounts', () => {
    const incoming = [
      makeAccount({ id: 'duplicate-id', label: 'one' }),
      makeAccount({ id: 'duplicate-id', label: 'two' }),
    ];

    const { added } = mergeImportedAccounts([], incoming);

    expect(added).toHaveLength(2);
    expect(new Set(added.map((a) => a.id)).size).toBe(2);
  });

  it('drops entries whose secret decodes to zero bytes', () => {
    const { added } = mergeImportedAccounts([], [makeAccount({ secret: 'A' })]);

    expect(added).toHaveLength(0);
  });
});
