import { describe, expect, it } from 'vitest';
import { getKnownDomainsForAccount } from '../src/core/domain-match';
import {
  assessActivePageSecurity,
  damerauLevenshtein,
  getBaseDomain,
  isLocalOrPrivateHost,
} from '../src/core/phishing-guard';
import type { Account } from '../src/core/types';

function makeAccount(id: string, issuer: string, domains: string[] = []): Account {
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
    domains,
    folder: '',
    pinned: false,
    order: 0,
    createdAt: 1,
  };
}

describe('phishing-guard primitives', () => {
  it('computes Damerau-Levenshtein distance including single transpositions', () => {
    expect(damerauLevenshtein('github', 'github')).toBe(0);
    expect(damerauLevenshtein('github', 'githuh')).toBe(1);
    expect(damerauLevenshtein('github', 'gihtub')).toBe(1);
    expect(damerauLevenshtein('google', 'goggle')).toBe(1);
    expect(damerauLevenshtein('cloudflare', 'cloudflrae')).toBe(1);
  });

  it('handles multi-part public suffixes and local/private hosts', () => {
    expect(getBaseDomain('www.amazon.co.uk')).toEqual({ baseDomain: 'amazon.co.uk', sld: 'amazon' });
    expect(getBaseDomain('signin.aws.amazon.com')).toEqual({ baseDomain: 'amazon.com', sld: 'amazon' });
    expect(getBaseDomain('app.github.com')).toEqual({ baseDomain: 'github.com', sld: 'github' });

    expect(isLocalOrPrivateHost('localhost')).toBe(true);
    expect(isLocalOrPrivateHost('127.0.0.1')).toBe(true);
    expect(isLocalOrPrivateHost('192.168.1.10')).toBe(true);
    expect(isLocalOrPrivateHost('10.0.0.5')).toBe(true);
    expect(isLocalOrPrivateHost('172.16.0.2')).toBe(true);
    expect(isLocalOrPrivateHost('app.local')).toBe(true);
    expect(isLocalOrPrivateHost('app.internal')).toBe(true);
    expect(isLocalOrPrivateHost('github.com')).toBe(false);
    expect(isLocalOrPrivateHost('172.32.0.1')).toBe(false);
  });
});

describe('assessActivePageSecurity', () => {
  const accounts = [
    makeAccount('1', 'GitHub', ['github.com']),
    makeAccount('2', 'Microsoft'),
    makeAccount('3', 'PayPal', ['paypal.com']),
    makeAccount('4', 'Cloudflare', ['cloudflare.com']),
  ];

  it('allows legitimate HTTPS pages, subdomains, aliases, and local HTTP dev servers', () => {
    expect(assessActivePageSecurity('https://github.com/login', accounts).safe).toBe(true);
    expect(assessActivePageSecurity('https://gist.github.com', accounts).safe).toBe(true);
    expect(assessActivePageSecurity('https://login.microsoftonline.com', accounts).safe).toBe(true);
    expect(assessActivePageSecurity('http://localhost:3000/login', accounts).safe).toBe(true);
    expect(assessActivePageSecurity('http://192.168.0.5:8080', accounts).safe).toBe(true);
    expect(assessActivePageSecurity('chrome://extensions', accounts).safe).toBe(true);
  });

  it('flags punycode domains unless explicitly saved in an account', () => {
    const res = assessActivePageSecurity('https://xn--gthub-qsa.com/login', accounts);
    expect(res.safe).toBe(false);
    expect(res.highestSeverity).toBe('high');
    expect(res.warnings.some((w) => w.reason === 'punycode')).toBe(true);

    const saved = [makeAccount('idn', 'IDN Bank', ['xn--bcher-kva.example'])];
    const ok = assessActivePageSecurity('https://xn--bcher-kva.example/login', saved);
    expect(ok.warnings.some((w) => w.reason === 'punycode')).toBe(false);
  });

  it('flags typosquats, transpositions, homoglyphs, subdomain spoofing, auth bait, and different TLDs', () => {
    const cases = [
      'https://githuh.com/login',
      'https://gihtub.com/login',
      'https://rnicrosoft.com/auth',
      'https://paypa1.com/signin',
      'https://github.com.evil.net/login',
      'https://github-login.net',
      'https://github.co/session',
      'https://cl0udflare.com',
    ];

    for (const url of cases) {
      const res = assessActivePageSecurity(url, accounts);
      expect(res.highestSeverity, `Expected high risk for ${url}`).toBe('high');
      expect(res.warnings.some((w) => w.reason === 'lookalike'), `Expected lookalike for ${url}`).toBe(true);
    }
  });

  it('flags non-HTTPS public sites with medium severity', () => {
    const res = assessActivePageSecurity('http://example-portal.org/signin', accounts);
    expect(res.safe).toBe(false);
    expect(res.highestSeverity).toBe('medium');
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0].reason).toBe('insecure_http');
  });

  it('ignores prototype-key issuer names without throwing', () => {
    const protoAccounts = [
      makeAccount('proto1', 'constructor'),
      makeAccount('proto2', 'toString'),
    ];
    expect(getKnownDomainsForAccount(protoAccounts[0])).toEqual([]);
    expect(getKnownDomainsForAccount(protoAccounts[1])).toEqual([]);
    expect(() => assessActivePageSecurity('https://example.com', protoAccounts)).not.toThrow();
    expect(assessActivePageSecurity('https://example.com', protoAccounts).safe).toBe(true);
  });

  it('enforces label boundaries to avoid *.com.<ccTLD> false positives while catching subdomain spoofing', () => {
    const guardAccounts = [
      makeAccount('gh', 'GitHub', ['github.com']),
      makeAccount('x', 'Twitter'),
      makeAccount('ms', 'Microsoft'),
    ];

    expect(assessActivePageSecurity('https://fedex.com.mx/login', guardAccounts).safe).toBe(true);
    expect(assessActivePageSecurity('https://dropbox.com.au', guardAccounts).safe).toBe(true);
    expect(assessActivePageSecurity('https://alive.com.au', guardAccounts).safe).toBe(true);

    for (const spoofUrl of [
      'https://login.github.com-verify.net',
      'https://auth.github.com.evil.net',
    ]) {
      const res = assessActivePageSecurity(spoofUrl, guardAccounts);
      expect(res.highestSeverity, `Expected high risk for ${spoofUrl}`).toBe('high');
      expect(res.warnings.some((w) => w.reason === 'lookalike')).toBe(true);
    }
  });
});
