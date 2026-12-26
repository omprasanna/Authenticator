import { describe, expect, it } from 'vitest';
import {
  UNCAT_FOLDER_FILTER,
  bulkAddDomains,
  bulkMoveToFolder,
  filterAccountsForManager,
  parseDomainsInput,
} from '../src/core/bulk-actions';
import type { Account } from '../src/core/types';

function makeAccount(
  id: string,
  overrides: Partial<Account> = {},
): Account {
  return {
    id,
    type: 'totp',
    issuer: `Service-${id}`,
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
    ...overrides,
  };
}

describe('bulk-actions helpers', () => {
  it('parses, normalizes, and deduplicates domains input', () => {
    expect(
      parseDomainsInput('https://www.GitHub.com/login, gist.github.com\nauth.example.org   github.com'),
    ).toEqual(['github.com', 'gist.github.com', 'auth.example.org']);

    expect(
      parseDomainsInput('javascript:alert(1), chrome://extensions, file:///etc/passwd, example.com'),
    ).toEqual(['example.com']);

    expect(parseDomainsInput('   , \n  ')).toEqual([]);
  });

  it('moves selected accounts to a folder and preserves reference on no-op', () => {
    const accounts = [
      makeAccount('a', { folder: 'Personal' }),
      makeAccount('b', { folder: 'Work' }),
      makeAccount('c', { folder: 'Personal' }),
    ];

    const moved = bulkMoveToFolder(accounts, new Set(['a', 'b']), '  Work  ');
    expect(moved.changedCount).toBe(1);
    expect(moved.accounts.map((a) => a.folder)).toEqual(['Work', 'Work', 'Personal']);

    const noop = bulkMoveToFolder(moved.accounts, new Set(['a', 'b']), 'Work');
    expect(noop.changedCount).toBe(0);
    expect(noop.accounts).toBe(moved.accounts);

    const cleared = bulkMoveToFolder(moved.accounts, new Set(['a']), '   ');
    expect(cleared.changedCount).toBe(1);
    expect(cleared.accounts[0].folder).toBe('');

    const emptySel = bulkMoveToFolder(accounts, new Set(), 'Finance');
    expect(emptySel.changedCount).toBe(0);
    expect(emptySel.accounts).toBe(accounts);
  });

  it('adds domains without duplicating existing entries and preserves reference on no-op', () => {
    const accounts = [
      makeAccount('a', { domains: ['github.com'] }),
      makeAccount('b', { domains: [] }),
      makeAccount('c', { domains: ['gitlab.com'] }),
    ];

    const res = bulkAddDomains(
      accounts,
      new Set(['a', 'b']),
      'https://github.com/settings, sso.company.io',
    );
    expect(res.parsedDomains).toEqual(['github.com', 'sso.company.io']);
    expect(res.changedCount).toBe(2);
    expect(res.accounts[0].domains).toEqual(['github.com', 'sso.company.io']);
    expect(res.accounts[1].domains).toEqual(['github.com', 'sso.company.io']);
    expect(res.accounts[2].domains).toEqual(['gitlab.com']);

    const dup = bulkAddDomains(res.accounts, new Set(['a', 'b']), 'GITHUB.COM');
    expect(dup.changedCount).toBe(0);
    expect(dup.accounts).toBe(res.accounts);

    const empty = bulkAddDomains(accounts, new Set(['a']), ' , ');
    expect(empty.changedCount).toBe(0);
    expect(empty.parsedDomains).toEqual([]);
    expect(empty.accounts).toBe(accounts);
  });

  it('filters Vault Manager accounts by folder and search query', () => {
    const accounts = [
      makeAccount('1', { issuer: 'GitHub', label: 'dev@acme.com', folder: 'Work', domains: ['github.com'] }),
      makeAccount('2', { issuer: 'Gmail', label: 'me@gmail.com', folder: '', domains: ['google.com'] }),
      makeAccount('3', { issuer: 'Stripe', label: 'billing@acme.com', folder: 'Finance', domains: ['dashboard.stripe.com'] }),
    ];

    expect(filterAccountsForManager(accounts, '', 'ALL')).toHaveLength(3);
    expect(filterAccountsForManager(accounts, '', UNCAT_FOLDER_FILTER).map((a) => a.id)).toEqual(['2']);
    expect(filterAccountsForManager(accounts, '', 'Work').map((a) => a.id)).toEqual(['1']);
    expect(filterAccountsForManager(accounts, 'stripe.com', 'ALL').map((a) => a.id)).toEqual(['3']);
    expect(filterAccountsForManager(accounts, 'acme.com', 'Work').map((a) => a.id)).toEqual(['1']);
    expect(filterAccountsForManager(accounts, 'finance', 'ALL').map((a) => a.id)).toEqual(['3']);
  });
});
