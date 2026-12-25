import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

const local = createMemoryStorage();
const session = createMemoryStorage();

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

describe('vault account mutations', () => {
  beforeEach(() => {
    vi.resetModules();
    local.store.clear();
    session.store.clear();

    vi.stubGlobal('chrome', {
      storage: {
        local,
        session,
      },
      alarms: {
        create: vi.fn(async () => {}),
        clear: vi.fn(async () => true),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serializes concurrent mutations against the latest stored accounts', async () => {
    const { loadVaultState, mutateAccounts } = await import('../src/shared/vault-store');

    await mutateAccounts(() => [makeAccount('a')]);

    await Promise.all([
      mutateAccounts((latest) => [...latest, makeAccount('b')]),
      mutateAccounts((latest) => [...latest, makeAccount('c')]),
    ]);

    const state = await loadVaultState();
    expect(state.accounts.map((a) => a.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('does not lose a write when an updater is slow', async () => {
    const { loadVaultState, mutateAccounts } = await import('../src/shared/vault-store');

    await mutateAccounts(() => [makeAccount('a')]);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    const slow = mutateAccounts(async (latest) => {
      await gate;
      return [...latest, makeAccount('b')];
    });
    const fast = mutateAccounts((latest) => [...latest, makeAccount('c')]);
    release();

    await Promise.all([slow, fast]);

    const state = await loadVaultState();
    expect(state.accounts.map((a) => a.id).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('pending scan concurrency', () => {
  beforeEach(() => {
    vi.resetModules();
    local.store.clear();
    session.store.clear();

    vi.stubGlobal('chrome', {
      storage: {
        local,
        session,
      },
      alarms: {
        create: vi.fn(async () => {}),
        clear: vi.fn(async () => true),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('serializes concurrent addPendingScan calls without losing scans', async () => {
    const delayedSession = {
      async get(keys: string | string[]) {
        await Promise.resolve();
        return session.get(keys);
      },
      async set(items: Record<string, unknown>) {
        await Promise.resolve();
        return session.set(items);
      },
      async remove(keys: string | string[]) {
        await Promise.resolve();
        return session.remove(keys);
      },
    };
    vi.stubGlobal('chrome', {
      storage: { local, session: delayedSession },
      alarms: {
        create: vi.fn(async () => {}),
        clear: vi.fn(async () => true),
      },
    });

    const { addPendingScan, getPendingScans } = await import('../src/shared/vault-store');

    await Promise.all([
      addPendingScan('otpauth://totp/One?secret=JBSWY3DPEHPK3PXP', 'one.example'),
      addPendingScan('otpauth://totp/Two?secret=MZXW6YTBOI', 'two.example'),
      addPendingScan('otpauth://totp/Three?secret=GEZDGNBVGY3TQOJQ', 'three.example'),
    ]);

    const pending = await getPendingScans();
    expect(pending.map((s) => s.hostname).sort()).toEqual([
      'one.example',
      'three.example',
      'two.example',
    ]);
  });

  it('preserves concurrently added scans when removing processed scan IDs', async () => {
    const { addPendingScan, getPendingScans, removePendingScans } = await import(
      '../src/shared/vault-store'
    );

    const firstList = await addPendingScan('otpauth://totp/First?secret=JBSWY3DPEHPK3PXP', 'first.example');
    const firstId = firstList[0].id;

    // Remove only the first scan while a second scan is added concurrently
    const [remaining] = await Promise.all([
      removePendingScans([firstId]),
      addPendingScan('otpauth://totp/Second?secret=MZXW6YTBOI', 'second.example'),
    ]);

    const stored = await getPendingScans();
    expect(stored).toHaveLength(1);
    expect(stored[0].hostname).toBe('second.example');
    expect(remaining.every((s) => s.id !== firstId)).toBe(true);
  });

  it('serializes clearPendingScans with concurrent addPendingScan calls', async () => {
    const { addPendingScan, clearPendingScans, getPendingScans } = await import(
      '../src/shared/vault-store'
    );

    await addPendingScan('otpauth://totp/Old?secret=JBSWY3DPEHPK3PXP', 'old.example');
    await Promise.all([
      clearPendingScans(),
      addPendingScan('otpauth://totp/New?secret=MZXW6YTBOI', 'new.example'),
    ]);

    const stored = await getPendingScans();
    expect(stored).toHaveLength(1);
    expect(stored[0].hostname).toBe('new.example');
  });
});

describe('settings persistence', () => {
  beforeEach(() => {
    vi.resetModules();
    local.store.clear();
    session.store.clear();

    vi.stubGlobal('chrome', {
      storage: {
        local,
        session,
      },
      alarms: {
        create: vi.fn(async () => {}),
        clear: vi.fn(async () => true),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults privacyMode to false when storage is empty or legacy settings exist', async () => {
    const { getSettings } = await import('../src/shared/vault-store');

    const emptyDefaults = await getSettings();
    expect(emptyDefaults.privacyMode).toBe(false);

    local.store.set('authenticator_settings_v1', {
      theme: 'dark',
      autoLockMinutes: 30,
      showNextCode: false,
    });

    const migrated = await getSettings();
    expect(migrated).toEqual({
      theme: 'dark',
      autoLockMinutes: 30,
      showNextCode: false,
      privacyMode: false,
    });
  });

  it('persists privacyMode while preserving other settings', async () => {
    const { getSettings, saveSettings } = await import('../src/shared/vault-store');

    await saveSettings({ theme: 'light', autoLockMinutes: 5 });
    const updated = await saveSettings({ privacyMode: true });

    expect(updated).toEqual({
      theme: 'light',
      autoLockMinutes: 5,
      showNextCode: true,
      privacyMode: true,
    });

    const reloaded = await getSettings();
    expect(reloaded.privacyMode).toBe(true);
    expect(reloaded.theme).toBe('light');
    expect(reloaded.autoLockMinutes).toBe(5);
  });
});
