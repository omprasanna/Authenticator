import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decryptVaultWithKey,
  encryptVaultWithPassphrase,
} from '../src/core/crypto';
import {
  PASSKEY_UNLOCK_KEY,
  formatWebAuthnError,
  isValidPasskeyUnlockConfig,
  unwrapVaultKeyWithPrf,
  wrapVaultKeyWithPrf,
} from '../src/core/passkey-unlock';
import type { Account } from '../src/core/types';

function createMemoryStorage() {
  const store = new Map<string, unknown>();
  return {
    store,
    async get(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (store.has(k)) out[k] = store.get(k);
      }
      return out;
    },
    async set(items: Record<string, unknown>) {
      for (const [k, v] of Object.entries(items)) {
        store.set(k, v);
      }
    },
    async remove(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const k of list) store.delete(k);
    },
  };
}

function makeAccount(id: string): Account {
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
  };
}

describe('passkey-unlock crypto & helpers', () => {
  it('wraps and unwraps a real vault AES key and decrypts an encrypted vault envelope', async () => {
    const payload = { version: 1 as const, accounts: [makeAccount('a')] };
    const { envelope, key } = await encryptVaultWithPassphrase(payload, 'master-pass-123');
    const prfOutput = crypto.getRandomValues(new Uint8Array(32));
    const wrongPrf = crypto.getRandomValues(new Uint8Array(32));
    const credentialId = crypto.getRandomValues(new Uint8Array(24));
    const prfSalt = crypto.getRandomValues(new Uint8Array(32));

    const config = await wrapVaultKeyWithPrf(key, prfOutput, {
      credentialId,
      prfSalt,
      label: 'Windows Hello',
      transports: ['internal'],
      now: 1_700_000_000_000,
    });

    expect(isValidPasskeyUnlockConfig(config)).toBe(true);
    expect(config.label).toBe('Windows Hello');
    expect(config.transports).toEqual(['internal']);

    const unwrapped = await unwrapVaultKeyWithPrf(config, prfOutput);
    const decrypted = await decryptVaultWithKey(envelope, unwrapped);
    expect(decrypted.accounts.map((a) => a.id)).toEqual(['a']);

    await expect(unwrapVaultKeyWithPrf(config, wrongPrf)).rejects.toThrow(/unwrap vault key/i);
  });

  it('validates config shape and formats WebAuthn errors cleanly', () => {
    expect(isValidPasskeyUnlockConfig(null)).toBe(false);
    expect(isValidPasskeyUnlockConfig({ version: 2 })).toBe(false);
    expect(
      isValidPasskeyUnlockConfig({
        version: 1,
        credentialId: 'abc',
        prfSalt: 'def',
        hkdfSalt: 'ghi',
        iv: 'jkl',
        wrappedKey: 'mno',
        label: 'YubiKey',
        createdAt: 1000,
        transports: [123],
      }),
    ).toBe(false);

    expect(formatWebAuthnError({ name: 'NotAllowedError' })).toMatch(/cancelled or timed out/i);
    expect(formatWebAuthnError({ name: 'SecurityError' })).toMatch(/security policy/i);
    expect(formatWebAuthnError({ name: 'NotSupportedError' })).toMatch(/WebAuthn PRF/i);
    expect(formatWebAuthnError(new Error('Custom boom'))).toBe('Custom boom');
  });
});

describe('passkey-unlock vault-store lifecycle', () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  beforeEach(() => {
    vi.resetModules();
    local.store.clear();
    session.store.clear();

    vi.stubGlobal('chrome', {
      storage: { local, session },
      alarms: {
        create: vi.fn(async () => {}),
        clear: vi.fn(async () => true),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('enrolls via direct PRF output, unlocks after lock, and clears on passphrase change / disable / wipe', async () => {
    const prfBytes = new Uint8Array(32).fill(7);
    const credId = new Uint8Array(16).fill(3);

    vi.stubGlobal('PublicKeyCredential', class {});
    vi.stubGlobal('navigator', {
      credentials: {
        create: vi.fn(async () => ({
          rawId: credId.buffer,
          response: { getTransports: () => ['internal'] },
          getClientExtensionResults: () => ({
            prf: { enabled: true, results: { first: prfBytes.buffer } },
          }),
        })),
        get: vi.fn(async () => ({
          rawId: credId.buffer,
          getClientExtensionResults: () => ({
            prf: { results: { first: prfBytes.buffer } },
          }),
        })),
      },
    });

    const store = await import('../src/shared/vault-store');
    await store.mutateAccounts(() => [makeAccount('pk-1')]);
    await store.enableVaultEncryption('strong-passphrase');

    const config = await store.enablePasskeyUnlock('Touch ID');
    expect(config.label).toBe('Touch ID');
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(true);

    await store.lockVault();
    const lockedState = await store.loadVaultState();
    expect(lockedState.locked).toBe(true);
    expect(lockedState.passkeyEnabled).toBe(true);

    const unlocked = await store.unlockVaultWithPasskey();
    expect(unlocked.map((a) => a.id)).toEqual(['pk-1']);

    // Changing passphrase must clear stale passkey metadata
    await store.changeVaultPassphrase('strong-passphrase', 'newer-passphrase');
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(false);

    // Re-enroll and verify disableVaultEncryption clears it
    await store.enablePasskeyUnlock('YubiKey');
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(true);
    await store.disableVaultEncryption('newer-passphrase');
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(false);

    // Re-encrypt, re-enroll, and verify wipeVault clears it
    await store.enableVaultEncryption('final-passphrase');
    await store.enablePasskeyUnlock('Windows Hello');
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(true);
    await store.wipeVault();
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(false);
  }, 15_000);

  it('uses two-step PRF fallback when create() returns enabled: true without results.first', async () => {
    const prfBytes = new Uint8Array(32).fill(9);
    const credId = new Uint8Array(16).fill(4);
    const getSpy = vi.fn(async () => ({
      rawId: credId.buffer,
      getClientExtensionResults: () => ({
        prf: { results: { first: prfBytes.buffer } },
      }),
    }));

    vi.stubGlobal('PublicKeyCredential', class {});
    vi.stubGlobal('navigator', {
      credentials: {
        create: vi.fn(async () => ({
          rawId: credId.buffer,
          response: { getTransports: () => ['usb'] },
          getClientExtensionResults: () => ({
            prf: { enabled: true },
          }),
        })),
        get: getSpy,
      },
    });

    const store = await import('../src/shared/vault-store');
    await store.enableVaultEncryption('strong-passphrase');
    await store.enablePasskeyUnlock('Security Key');

    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(true);
  });

  it('rejects authenticators that report prf.enabled === false', async () => {
    const credId = new Uint8Array(16).fill(5);
    vi.stubGlobal('PublicKeyCredential', class {});
    vi.stubGlobal('navigator', {
      credentials: {
        create: vi.fn(async () => ({
          rawId: credId.buffer,
          response: {},
          getClientExtensionResults: () => ({
            prf: { enabled: false },
          }),
        })),
        get: vi.fn(),
      },
    });

    const store = await import('../src/shared/vault-store');
    await store.enableVaultEncryption('strong-passphrase');
    await expect(store.enablePasskeyUnlock('Old Key')).rejects.toThrow(/PRF/i);
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(false);
  });

  it('fails immediately without a second prompt when create() omits prf extension results', async () => {
    const credId = new Uint8Array(16).fill(6);
    const getSpy = vi.fn();
    vi.stubGlobal('PublicKeyCredential', class {});
    vi.stubGlobal('navigator', {
      credentials: {
        create: vi.fn(async () => ({
          rawId: credId.buffer,
          response: {},
          getClientExtensionResults: () => ({}),
        })),
        get: getSpy,
      },
    });

    const store = await import('../src/shared/vault-store');
    await store.enableVaultEncryption('strong-passphrase');
    await expect(store.enablePasskeyUnlock('No PRF')).rejects.toThrow(/PRF/i);
    expect(getSpy).not.toHaveBeenCalled();
    expect(local.store.has(PASSKEY_UNLOCK_KEY)).toBe(false);
  });

  it('reads WebAuthn L3 userVerifyingPlatformAuthenticator and extension:prf capabilities', async () => {
    const getCaps = vi.fn(async () => ({
      userVerifyingPlatformAuthenticator: true,
      'extension:prf': true,
    }));
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('PublicKeyCredential', { getClientCapabilities: getCaps });
    vi.stubGlobal('navigator', {
      credentials: { create: vi.fn(), get: vi.fn() },
    });

    const { checkPasskeyPrfAvailability } = await import('../src/shared/webauthn-prf');
    expect(await checkPasskeyPrfAvailability()).toEqual({
      supported: true,
      platformAvailable: true,
    });

    getCaps.mockResolvedValueOnce({
      userVerifyingPlatformAuthenticator: true,
      'extension:prf': false,
    });
    const unsupported = await checkPasskeyPrfAvailability();
    expect(unsupported.supported).toBe(false);
    expect(unsupported.platformAvailable).toBe(true);
    expect(unsupported.reason).toMatch(/PRF/i);
  });
});
