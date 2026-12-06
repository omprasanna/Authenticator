import { describe, expect, it } from 'vitest';
import { extractHostname, getMatchingAccounts } from '../src/core/domain-match';
import type { Account } from '../src/core/types';

function makeAccount(overrides: Partial<Account>): Account {
  return {
    id: crypto.randomUUID(),
    type: 'totp',
    issuer: 'Test',
    label: 'user',
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: [],
    folder: '',
    pinned: false,
    order: 0,
    createdAt: 0,
    ...overrides,
  };
}

describe('Smart Domain Matching', () => {
  it('extracts normalized hostnames and ignores chrome:// URLs', () => {
    expect(extractHostname('https://www.GitHub.com/login')).toBe('github.com');
    expect(extractHostname('https://accounts.google.com/v3/signin')).toBe('accounts.google.com');
    expect(extractHostname('chrome://extensions')).toBeNull();
    expect(extractHostname('about:debugging')).toBeNull();
  });

  it('matches via explicit domains, curated aliases, and subdomains', () => {
    const gh = makeAccount({ issuer: 'GitHub', label: 'alice' });
    const corp = makeAccount({
      issuer: 'Internal Git',
      label: 'alice',
      domains: ['git.internal.acme.org'],
    });
    const cf = makeAccount({ issuer: 'Cloudflare', label: 'ops' });

    const all = [gh, corp, cf];

    expect(getMatchingAccounts(all, 'github.com').map((a) => a.issuer)).toEqual(['GitHub']);
    expect(getMatchingAccounts(all, 'dash.cloudflare.com').map((a) => a.issuer)).toEqual(['Cloudflare']);
    expect(getMatchingAccounts(all, 'git.internal.acme.org').map((a) => a.issuer)).toEqual(['Internal Git']);
    expect(getMatchingAccounts(all, 'unrelated-site.example')).toEqual([]);
  });
});
