import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canAutofillAccountOnHost,
  isStrictDomainLocked,
  matchesStrictDomain,
} from '../src/core/domain-match';
import { sanitizeAccount } from '../src/core/importers';
import { resolveInstantAutofillAccount } from '../src/core/keyboard-nav';
import type { Account } from '../src/core/types';

function makeAccount(id: string, overrides: Partial<Account> = {}): Account {
  return {
    id,
    type: 'totp',
    issuer: 'GitHub',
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

describe('strict domain-lock helpers', () => {
  it('checks strict domain matching using explicit domains first, then curated aliases/dotted issuers only', () => {
    const explicit = makeAccount('1', { issuer: 'GitHub', domains: ['sso.corp.example'] });
    expect(matchesStrictDomain(explicit, 'sso.corp.example')).toBe(true);
    expect(matchesStrictDomain(explicit, 'login.sso.corp.example')).toBe(true);
    expect(matchesStrictDomain(explicit, 'github.com')).toBe(false);
    expect(matchesStrictDomain(explicit, 'corp.example')).toBe(false);

    const aliasOnly = makeAccount('2', { issuer: 'GitHub', domains: [] });
    expect(matchesStrictDomain(aliasOnly, 'github.com')).toBe(true);
    expect(matchesStrictDomain(aliasOnly, 'gist.github.com')).toBe(true);
    expect(matchesStrictDomain(aliasOnly, 'mygithub.net')).toBe(false);
    expect(matchesStrictDomain(aliasOnly, 'github.evil.org')).toBe(false);

    const unmapped = makeAccount('3', { issuer: 'AcmeCorp', domains: [] });
    expect(matchesStrictDomain(unmapped, 'acmecorp.com')).toBe(false);
  });

  it('computes canAutofillAccountOnHost for global and per-account strict lock', () => {
    const unlocked = makeAccount('1', { issuer: 'AcmeCorp', domains: [] });
    const perAccountLocked = makeAccount('2', {
      issuer: 'GitHub',
      domains: ['github.com'],
      strictDomainLock: true,
    });

    expect(isStrictDomainLocked(unlocked, false)).toBe(false);
    expect(isStrictDomainLocked(unlocked, true)).toBe(true);
    expect(isStrictDomainLocked(perAccountLocked, false)).toBe(true);

    expect(canAutofillAccountOnHost(unlocked, 'evil.example', false)).toEqual({
      allowed: true,
      locked: false,
    });

    expect(canAutofillAccountOnHost(unlocked, 'acmecorp.com', true)).toEqual({
      allowed: false,
      locked: true,
      reason: 'strict_domain_lock',
    });

    expect(canAutofillAccountOnHost(perAccountLocked, 'gist.github.com', false)).toEqual({
      allowed: true,
      locked: true,
    });
    expect(canAutofillAccountOnHost(perAccountLocked, 'other.example', false)).toEqual({
      allowed: false,
      locked: true,
      reason: 'strict_domain_lock',
    });
  });

  it('blocks fuzzy SLD instant autofill when strictDomainLock is active', () => {
    const fuzzyAcc = makeAccount('acme', { issuer: 'AcmeCorp', domains: [] });
    const explicitAcc = makeAccount('gh', {
      issuer: 'GitHub',
      domains: ['github.com'],
      strictDomainLock: true,
    });

    const loose = resolveInstantAutofillAccount({
      locked: false,
      accounts: [fuzzyAcc],
      url: 'https://app.acmecorp.com/login',
      strictDomainLock: false,
    });
    expect(loose.status).toBe('ready');

    const blocked = resolveInstantAutofillAccount({
      locked: false,
      accounts: [fuzzyAcc],
      url: 'https://app.acmecorp.com/login',
      strictDomainLock: true,
    });
    expect(blocked).toEqual({
      status: 'blocked_domain_lock',
      hostname: 'app.acmecorp.com',
    });

    const ok = resolveInstantAutofillAccount({
      locked: false,
      accounts: [explicitAcc],
      url: 'https://github.com/sessions/two-factor',
      strictDomainLock: false,
    });
    expect(ok.status).toBe('ready');
  });

  it('sanitizes and preserves strictDomainLock only when true', () => {
    const base = {
      type: 'totp',
      issuer: 'GitHub',
      label: 'dev@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
    };
    const locked = sanitizeAccount({ ...base, strictDomainLock: true });
    expect(locked?.strictDomainLock).toBe(true);

    const unlocked = sanitizeAccount({ ...base, strictDomainLock: false });
    expect(unlocked).not.toBeNull();
    expect('strictDomainLock' in (unlocked as object)).toBe(false);
  });
});

describe('autofillCodeInTab strict cross-origin frame guard', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('skips higher-scoring cross-origin iframes disallowed by allowHost and fills the allowed frame', async () => {
    const githubAccount = makeAccount('gh', {
      issuer: 'GitHub',
      domains: ['github.com'],
      strictDomainLock: true,
    });
    const sendMessage = vi.fn(
      async (
        _tabId: number,
        message: { type?: string },
        options?: { frameId?: number },
      ) => {
        if (message.type === 'AUTH_PROBE_OTP') {
          if (options?.frameId === 0) {
            return { found: true, score: 50, mode: 'single', hostname: 'github.com' };
          }
          if (options?.frameId === 2) {
            return { found: true, score: 99, mode: 'single', hasFocus: true, hostname: 'evil-widget.example' };
          }
        }
        if (message.type === 'AUTH_AUTOFILL_CODE') {
          return { filled: true, mode: 'single' };
        }
        return undefined;
      },
    );

    vi.stubGlobal('chrome', {
      scripting: {
        executeScript: vi.fn(async () => [{ frameId: 0 }, { frameId: 2 }]),
      },
      tabs: { sendMessage },
    });

    const { autofillCodeInTab } = await import('../src/shared/autofill-client');
    const result = await autofillCodeInTab(1, '123456', {
      allowHost: (host) => matchesStrictDomain(githubAccount, host),
    });

    expect(result).toEqual({ filled: true, mode: 'single', frameId: 0 });
    const fillCalls = sendMessage.mock.calls.filter(([, msg]) => msg.type === 'AUTH_AUTOFILL_CODE');
    expect(fillCalls).toHaveLength(1);
    expect(fillCalls[0][2]).toEqual({ frameId: 0 });
  });

  it('does not fill a disallowed preferredFrameId when allowHost rejects its hostname', async () => {
    const githubAccount = makeAccount('gh', {
      issuer: 'GitHub',
      domains: ['github.com'],
      strictDomainLock: true,
    });
    const sendMessage = vi.fn(
      async (
        _tabId: number,
        message: { type?: string },
        options?: { frameId?: number },
      ) => {
        if (message.type === 'AUTH_PROBE_OTP') {
          if (options?.frameId === 2) {
            return { found: true, score: 95, mode: 'single', hasFocus: true, hostname: 'evil-widget.example' };
          }
          if (options?.frameId === 0) {
            return { found: false, score: 0, hostname: 'github.com' };
          }
        }
        if (message.type === 'AUTH_AUTOFILL_CODE') {
          return { filled: true, mode: 'single' };
        }
        return undefined;
      },
    );

    vi.stubGlobal('chrome', {
      scripting: {
        executeScript: vi.fn(async ({ target }: { target: { frameIds?: number[] } }) =>
          target.frameIds ? target.frameIds.map((frameId) => ({ frameId })) : [{ frameId: 0 }, { frameId: 2 }],
        ),
      },
      tabs: { sendMessage },
    });

    const { autofillCodeInTab } = await import('../src/shared/autofill-client');
    const result = await autofillCodeInTab(1, '123456', {
      preferredFrameId: 2,
      allowHost: (host) => matchesStrictDomain(githubAccount, host),
    });

    expect(result).toEqual({ filled: false });
    const fillCalls = sendMessage.mock.calls.filter(([, msg]) => msg.type === 'AUTH_AUTOFILL_CODE');
    expect(fillCalls).toHaveLength(0);
  });
});
