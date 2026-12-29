import { describe, expect, it } from 'vitest';
import {
  getMatchingAccounts,
  isDefaultAccountForDomain,
  sortMatchedAccountsForDomain,
} from '../src/core/domain-match';
import { resolveInstantAutofillAccount } from '../src/core/keyboard-nav';
import type { Account } from '../src/core/types';

function createAccount(id: string, overrides?: Partial<Account>): Account {
  return {
    id,
    type: 'totp',
    issuer: 'GitHub',
    label: `user-${id}@github.com`,
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: ['github.com'],
    folder: '',
    pinned: false,
    order: 0,
    createdAt: 1000,
    ...overrides,
  };
}

describe('Default Account per Domain & Usage Sorting', () => {
  describe('isDefaultAccountForDomain', () => {
    it('returns true when domain matches defaultForDomains entry', () => {
      const acc = createAccount('1', { defaultForDomains: ['github.com', 'gist.github.com'] });
      expect(isDefaultAccountForDomain(acc, 'github.com')).toBe(true);
      expect(isDefaultAccountForDomain(acc, 'gist.github.com')).toBe(true);
      expect(isDefaultAccountForDomain(acc, 'GITHUB.COM')).toBe(true);
      expect(isDefaultAccountForDomain(acc, 'https://github.com/login')).toBe(true);
    });

    it('supports wildcard * default', () => {
      const acc = createAccount('1', { defaultForDomains: ['*'] });
      expect(isDefaultAccountForDomain(acc, 'github.com')).toBe(true);
      expect(isDefaultAccountForDomain(acc, 'google.com')).toBe(true);
    });

    it('returns false when defaultForDomains does not match or is missing', () => {
      const accNoDefaults = createAccount('1');
      expect(isDefaultAccountForDomain(accNoDefaults, 'github.com')).toBe(false);

      const accOtherDomain = createAccount('2', { defaultForDomains: ['gitlab.com'] });
      expect(isDefaultAccountForDomain(accOtherDomain, 'github.com')).toBe(false);
    });
  });

  describe('sortMatchedAccountsForDomain & MRU sorting', () => {
    it('prioritizes explicit default account first over newer MRU', () => {
      const accDefault = createAccount('acc-default', {
        defaultForDomains: ['github.com'],
        lastUsedAt: 10_000,
        order: 5,
      });
      const accRecent = createAccount('acc-recent', {
        lastUsedAt: 50_000, // Used more recently
        order: 1,
      });
      const accOld = createAccount('acc-old', {
        lastUsedAt: 1_000,
        order: 2,
      });

      const sorted = sortMatchedAccountsForDomain(
        [accOld, accRecent, accDefault],
        'github.com',
      );

      expect(sorted[0].id).toBe('acc-default');
      expect(sorted[1].id).toBe('acc-recent');
      expect(sorted[2].id).toBe('acc-old');
    });

    it('sorts non-default accounts by lastUsedAt descending (MRU)', () => {
      const acc1 = createAccount('1', { lastUsedAt: 2000, order: 1 });
      const acc2 = createAccount('2', { lastUsedAt: 5000, order: 2 });
      const acc3 = createAccount('3', { lastUsedAt: undefined, order: 3 });
      const acc4 = createAccount('4', { lastUsedAt: 1000, order: 4 });

      const sorted = sortMatchedAccountsForDomain([acc1, acc2, acc3, acc4], 'github.com');

      expect(sorted.map((a) => a.id)).toEqual(['2', '1', '4', '3']);
    });

    it('falls back to order when lastUsedAt values are equal', () => {
      const acc1 = createAccount('1', { order: 3 });
      const acc2 = createAccount('2', { order: 1 });
      const acc3 = createAccount('3', { order: 2 });

      const sorted = sortMatchedAccountsForDomain([acc1, acc2, acc3], 'github.com');
      expect(sorted.map((a) => a.id)).toEqual(['2', '3', '1']);
    });

    it('getMatchingAccounts applies default and MRU sorting', () => {
      const accDefault = createAccount('default', {
        domains: ['example.com'],
        defaultForDomains: ['example.com'],
        lastUsedAt: 100,
      });
      const accActive = createAccount('active', {
        domains: ['example.com'],
        lastUsedAt: 9999,
      });
      const accOther = createAccount('other', {
        domains: ['unrelated.org'],
      });

      const matches = getMatchingAccounts([accOther, accActive, accDefault], 'example.com');
      expect(matches.length).toBe(2);
      expect(matches[0].id).toBe('default');
      expect(matches[1].id).toBe('active');
    });
  });

  describe('resolveInstantAutofillAccount with designated default', () => {
    it('returns ready with explicit default account when multiple accounts match domain', () => {
      const acc1 = createAccount('acc-1', {
        domains: ['github.com'],
        lastUsedAt: 5000,
      });
      const acc2 = createAccount('acc-2', {
        domains: ['github.com'],
        defaultForDomains: ['github.com'], // Explicit default
        lastUsedAt: 1000,
      });

      const decision = resolveInstantAutofillAccount({
        locked: false,
        accounts: [acc1, acc2],
        url: 'https://github.com/login',
      });

      expect(decision.status).toBe('ready');
      if (decision.status === 'ready') {
        expect(decision.account.id).toBe('acc-2');
        expect(decision.hostname).toBe('github.com');
      }
    });

    it('returns multiple_matches when multiple accounts match and none is designated default', () => {
      const acc1 = createAccount('acc-1', { domains: ['github.com'], lastUsedAt: 5000 });
      const acc2 = createAccount('acc-2', { domains: ['github.com'], lastUsedAt: 1000 });

      const decision = resolveInstantAutofillAccount({
        locked: false,
        accounts: [acc1, acc2],
        url: 'https://github.com/login',
      });

      expect(decision.status).toBe('multiple_matches');
      if (decision.status === 'multiple_matches') {
        expect(decision.accounts.length).toBe(2);
        // Matched accounts are sorted by MRU
        expect(decision.accounts[0].id).toBe('acc-1');
        expect(decision.accounts[1].id).toBe('acc-2');
      }
    });

    it('works on secondary iframe fallback URL when top URL has no match', () => {
      const acc1 = createAccount('acc-1', {
        domains: ['idp.example.com'],
        defaultForDomains: ['idp.example.com'],
      });
      const acc2 = createAccount('acc-2', {
        domains: ['idp.example.com'],
      });

      const decision = resolveInstantAutofillAccount({
        locked: false,
        accounts: [acc1, acc2],
        url: 'https://unrelated-portal.com',
        fallbackUrl: 'https://idp.example.com/oauth/authorize',
      });

      expect(decision.status).toBe('ready');
      if (decision.status === 'ready') {
        expect(decision.account.id).toBe('acc-1');
        expect(decision.hostname).toBe('idp.example.com');
      }
    });
  });
});
