import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function createMemoryStorage() {
  const store = new Map<string, unknown>();
  return {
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

describe('Auto-lock activity timer', () => {
  const createAlarm = vi.fn(async () => {});
  const clearAlarm = vi.fn(async () => true);

  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'));
    createAlarm.mockClear();
    clearAlarm.mockClear();

    vi.stubGlobal('chrome', {
      storage: {
        local: createMemoryStorage(),
        session: createMemoryStorage(),
      },
      alarms: {
        create: createAlarm,
        clear: clearAlarm,
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('resets auto-lock on forced user activity (copy/autofill) and throttles passive activity', async () => {
    const store = await import('../src/shared/vault-store');
    await store.enableVaultEncryption('strong-passphrase');
    createAlarm.mockClear();

    // Passive touch immediately after enable is throttled
    expect(await store.touchVaultActivity()).toBe(false);
    expect(createAlarm).not.toHaveBeenCalled();

    // Forced touch (e.g. copy or autofill) always resets the alarm immediately
    expect(await store.touchVaultActivity({ force: true })).toBe(true);
    expect(createAlarm).toHaveBeenCalledTimes(1);
    expect(createAlarm).toHaveBeenCalledWith(store.AUTOLOCK_ALARM_NAME, {
      delayInMinutes: 15,
    });

    // After 16 seconds, passive touch resets the alarm again
    vi.advanceTimersByTime(16_000);
    expect(await store.touchVaultActivity()).toBe(true);
    expect(createAlarm).toHaveBeenCalledTimes(2);
  });

  it('does not schedule an auto-lock alarm when the vault is locked', async () => {
    const store = await import('../src/shared/vault-store');
    await store.enableVaultEncryption('strong-passphrase');
    await store.lockVault();
    createAlarm.mockClear();

    await store.touchVaultActivity({ force: true });
    expect(createAlarm).not.toHaveBeenCalled();
  });
});
