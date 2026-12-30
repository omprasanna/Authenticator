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

  it('records lastUsedAt without marking backup dirty or moving timestamps backwards', async () => {
    const {
      getBackupMeta,
      loadVaultState,
      mutateAccounts,
      recordAccountUsage,
      recordVaultBackup,
    } = await import('../src/shared/vault-store');

    await mutateAccounts(() => [makeAccount('a'), makeAccount('b')]);
    await recordVaultBackup(1_000);

    const afterFirst = await recordAccountUsage('a', 5_000.9);
    expect(afterFirst.find((a) => a.id === 'a')?.lastUsedAt).toBe(5_000);
    expect(afterFirst.find((a) => a.id === 'b')?.lastUsedAt).toBeUndefined();
    expect((await getBackupMeta()).changesSinceBackup).toBe(0);

    // Earlier timestamp must not overwrite a newer lastUsedAt
    const afterEarlier = await recordAccountUsage('a', 3_000);
    expect(afterEarlier.find((a) => a.id === 'a')?.lastUsedAt).toBe(5_000);

    // Invalid timestamps are safely ignored
    expect((await recordAccountUsage('a', Number.NaN)).find((a) => a.id === 'a')?.lastUsedAt).toBe(
      5_000,
    );
    expect((await recordAccountUsage('a', 0)).find((a) => a.id === 'a')?.lastUsedAt).toBe(5_000);
    expect((await recordAccountUsage('a', -100)).find((a) => a.id === 'a')?.lastUsedAt).toBe(
      5_000,
    );

    // Updates within the 5-minute throttle window do not rewrite lastUsedAt
    const afterThrottled = await recordAccountUsage('a', 5_000 + 60_000);
    expect(afterThrottled.find((a) => a.id === 'a')?.lastUsedAt).toBe(5_000);

    // Updates at or after the 5-minute throttle window persist the new timestamp
    const afterWindow = await recordAccountUsage('a', 5_000 + 5 * 60_000);
    expect(afterWindow.find((a) => a.id === 'a')?.lastUsedAt).toBe(305_000);

    // Missing account ID is a safe no-op
    const afterMissing = await recordAccountUsage('missing', 900_000);
    expect(afterMissing.map((a) => a.id)).toEqual(['a', 'b']);
    expect((await getBackupMeta()).changesSinceBackup).toBe(0);

    const reloaded = await loadVaultState();
    expect(reloaded.accounts.find((a) => a.id === 'a')?.lastUsedAt).toBe(305_000);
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

  it('defaults privacyMode and clipboardClearSeconds when storage is empty or legacy settings exist', async () => {
    const { getSettings } = await import('../src/shared/vault-store');

    const emptyDefaults = await getSettings();
    expect(emptyDefaults.privacyMode).toBe(false);
    expect(emptyDefaults.clipboardClearSeconds).toBe(0);
    expect(emptyDefaults.compactMode).toBe(false);
    expect(emptyDefaults.timeOffsetSeconds).toBe(0);
    expect(emptyDefaults.language).toBe('auto');
    expect(emptyDefaults.phishingGuardEnabled).toBe(true);
    expect(emptyDefaults.strictDomainLock).toBe(false);

    local.store.set('authenticator_settings_v1', {
      theme: 'dark',
      autoLockMinutes: 30,
      showNextCode: false,
      language: 'invalid-lang',
    });

    const migrated = await getSettings();
    expect(migrated).toEqual({
      theme: 'dark',
      autoLockMinutes: 30,
      showNextCode: false,
      privacyMode: false,
      clipboardClearSeconds: 0,
      backupRemindersEnabled: true,
      syncEnabled: false,
      compactMode: false,
      timeOffsetSeconds: 0,
      language: 'auto',
      phishingGuardEnabled: true,
      strictDomainLock: false,
      smartExpiryRollover: false,
      autoSubmitAfterAutofill: false,
    });
  });

  it('persists privacyMode and clipboardClearSeconds while preserving other settings', async () => {
    const { getSettings, saveSettings } = await import('../src/shared/vault-store');

    await saveSettings({ theme: 'light', autoLockMinutes: 5 });
    const updated = await saveSettings({
      privacyMode: true,
      clipboardClearSeconds: -1,
      compactMode: true,
      timeOffsetSeconds: 15,
      language: 'es',
      phishingGuardEnabled: false,
      strictDomainLock: true,
    });

    expect(updated).toEqual({
      theme: 'light',
      autoLockMinutes: 5,
      showNextCode: true,
      privacyMode: true,
      clipboardClearSeconds: -1,
      backupRemindersEnabled: true,
      syncEnabled: false,
      compactMode: true,
      timeOffsetSeconds: 15,
      language: 'es',
      phishingGuardEnabled: false,
      strictDomainLock: true,
      smartExpiryRollover: false,
      autoSubmitAfterAutofill: false,
    });

    const updatedFixed = await saveSettings({ clipboardClearSeconds: 30, timeOffsetSeconds: 999 });
    expect(updatedFixed.clipboardClearSeconds).toBe(30);
    expect(updatedFixed.timeOffsetSeconds).toBe(300);

    const reloaded = await getSettings();
    expect(reloaded.privacyMode).toBe(true);
    expect(reloaded.clipboardClearSeconds).toBe(30);
    expect(reloaded.compactMode).toBe(true);
    expect(reloaded.timeOffsetSeconds).toBe(300);
    expect(reloaded.language).toBe('es');
    expect(reloaded.phishingGuardEnabled).toBe(false);
    expect(reloaded.strictDomainLock).toBe(true);
    expect(reloaded.theme).toBe('light');
    expect(reloaded.autoLockMinutes).toBe(5);
  });
});

describe('trash bin & soft delete', () => {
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

  it('moves accounts to trash, preserves trash across mutateAccounts, restores, deletes forever, and empties trash', async () => {
    const {
      deleteTrashedAccountPermanently,
      emptyTrash,
      loadVaultState,
      moveAccountToTrash,
      mutateAccounts,
      restoreTrashedAccount,
    } = await import('../src/shared/vault-store');

    await mutateAccounts(() => [makeAccount('a'), makeAccount('b'), makeAccount('c')]);

    const now = Date.now();
    const delA = await moveAccountToTrash('a', now);
    expect(delA.removed?.id).toBe('a');
    expect(delA.accounts.map((x) => x.id)).toEqual(['b', 'c']);
    expect(delA.trash.map((t) => t.account.id)).toEqual(['a']);

    // Mutating active accounts must preserve trashed entries
    await mutateAccounts((latest) => [...latest, makeAccount('d')]);
    const afterMutate = await loadVaultState();
    expect(afterMutate.trash.map((t) => t.account.id)).toEqual(['a']);

    const restored = await restoreTrashedAccount('a', now + 5_000);
    expect(restored.restored?.id).toBe('a');
    expect(restored.trash).toEqual([]);
    expect(restored.accounts.map((x) => x.id).sort()).toEqual(['a', 'b', 'c', 'd']);

    await moveAccountToTrash('b');
    await moveAccountToTrash('c');
    const afterPerm = await deleteTrashedAccountPermanently('b');
    expect(afterPerm.map((t) => t.account.id)).toEqual(['c']);

    await emptyTrash();
    const afterEmpty = await loadVaultState();
    expect(afterEmpty.trash).toEqual([]);
  });

  it('bulk moves accounts to trash and restores them atomically in a single backup-dirty update', async () => {
    const {
      getBackupMeta,
      loadVaultState,
      moveAccountsToTrash,
      mutateAccounts,
      recordVaultBackup,
      restoreTrashedAccounts,
    } = await import('../src/shared/vault-store');

    await mutateAccounts(() => [makeAccount('a'), makeAccount('b'), makeAccount('c')]);
    await recordVaultBackup(Date.now());

    const delRes = await moveAccountsToTrash(['a', 'c']);
    expect(delRes.removed.map((x) => x.id)).toEqual(['a', 'c']);
    expect(delRes.accounts.map((x) => x.id)).toEqual(['b']);
    expect(delRes.trash.map((t) => t.account.id)).toEqual(['a', 'c']);
    expect((await getBackupMeta()).changesSinceBackup).toBe(1);

    const restRes = await restoreTrashedAccounts(['a', 'c']);
    expect(restRes.restored.map((x) => x.id)).toEqual(['a', 'c']);
    expect(restRes.trash).toEqual([]);
    expect((await loadVaultState()).accounts.map((x) => x.id).sort()).toEqual(['a', 'b', 'c']);
    expect((await getBackupMeta()).changesSinceBackup).toBe(2);
  });

  it('automatically prunes trash entries older than 30 days on loadVaultState', async () => {
    const { loadVaultState } = await import('../src/shared/vault-store');
    const { TRASH_RETENTION_MS } = await import('../src/core/trash');

    const now = Date.now();
    local.store.set('authenticator_vault_v1', {
      version: 1,
      encrypted: false,
      payload: {
        version: 1,
        accounts: [makeAccount('live')],
        trash: [
          { account: makeAccount('fresh'), deletedAt: now - 10_000 },
          { account: makeAccount('expired'), deletedAt: now - TRASH_RETENTION_MS - 1_000 },
        ],
      },
    });

    const state = await loadVaultState();
    expect(state.trash.map((t) => t.account.id)).toEqual(['fresh']);

    const rawStored = local.store.get('authenticator_vault_v1') as {
      payload: { trash?: Array<{ account: Account }> };
    };
    expect(rawStored.payload.trash?.map((t) => t.account.id)).toEqual(['fresh']);
  });

  it('encrypts trash inside the vault payload and hides it while locked', async () => {
    const {
      enableVaultEncryption,
      loadVaultState,
      lockVault,
      moveAccountToTrash,
      mutateAccounts,
      unlockVault,
    } = await import('../src/shared/vault-store');

    await mutateAccounts(() => [makeAccount('keep'), makeAccount('trashed')]);
    await moveAccountToTrash('trashed');

    await enableVaultEncryption('strong-passphrase');
    await lockVault();

    const lockedState = await loadVaultState();
    expect(lockedState.locked).toBe(true);
    expect(lockedState.accounts).toEqual([]);
    expect(lockedState.trash).toEqual([]);

    await unlockVault('strong-passphrase');
    const unlockedState = await loadVaultState();
    expect(unlockedState.locked).toBe(false);
    expect(unlockedState.accounts.map((a) => a.id)).toEqual(['keep']);
    expect(unlockedState.trash.map((t) => t.account.id)).toEqual(['trashed']);
  });
});

describe('backup reminder tracking', () => {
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

  it('tracks vault edits, skips non-dirty mutations, records backups, snoozes, and resets on wipe', async () => {
    const { BACKUP_SNOOZE_MS } = await import('../src/core/backup-reminder');
    const {
      getBackupMeta,
      moveAccountToTrash,
      mutateAccounts,
      recordVaultBackup,
      restoreTrashedAccount,
      snoozeBackupReminder,
      wipeVault,
    } = await import('../src/shared/vault-store');

    await mutateAccounts(() => [makeAccount('a')]);
    let meta = await getBackupMeta();
    expect(meta.changesSinceBackup).toBe(1);
    expect(meta.lastModifiedAt).not.toBeNull();
    expect(meta.lastBackupAt).toBeNull();

    // Non-dirty mutation (HOTP increment / reorder) should not bump counter
    await mutateAccounts((latest) => latest, { markBackupDirty: false });
    meta = await getBackupMeta();
    expect(meta.changesSinceBackup).toBe(1);

    // No-op mutation (returning latest unchanged) should not bump counter even with default options
    await mutateAccounts((latest) => latest);
    meta = await getBackupMeta();
    expect(meta.changesSinceBackup).toBe(1);

    const snoozeAt = Date.now();
    await snoozeBackupReminder(snoozeAt);
    meta = await getBackupMeta();
    expect(meta.snoozedUntil).toBe(snoozeAt + BACKUP_SNOOZE_MS);

    const backupAt = snoozeAt + 1_000;
    await recordVaultBackup(backupAt);
    meta = await getBackupMeta();
    expect(meta).toMatchObject({
      lastBackupAt: backupAt,
      changesSinceBackup: 0,
      snoozedUntil: null,
    });

    // Clock skew: recording a backup earlier than lastModifiedAt clamps lastModifiedAt so reminder clears
    const { getBackupReminderState } = await import('../src/core/backup-reminder');
    local.store.set('authenticator_backup_meta_v1', {
      lastBackupAt: null,
      lastModifiedAt: backupAt + 60_000,
      changesSinceBackup: 2,
      snoozedUntil: null,
    });
    const clamped = await recordVaultBackup(backupAt);
    expect(clamped.lastModifiedAt).toBe(backupAt);
    expect(getBackupReminderState(clamped, 1, true, backupAt).needsBackup).toBe(false);

    await moveAccountToTrash('a', backupAt + 2_000);
    meta = await getBackupMeta();
    expect(meta.changesSinceBackup).toBe(1);

    await restoreTrashedAccount('a', backupAt + 3_000);
    meta = await getBackupMeta();
    expect(meta.changesSinceBackup).toBe(2);

    local.store.set('authenticator_favicon_cache_v1', {
      'example.com': {
        dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
        updatedAt: backupAt,
      },
    });
    local.store.set('authenticator_local_sync_meta_v1', {
      enabled: true,
      autoBackup: true,
      folderName: 'Backups',
      lastBackupAt: backupAt,
      lastError: null,
      lastFilename: 'snap.authbackup.json',
    });

    const { getLocalSyncMeta } = await import('../src/shared/vault-store');
    const { DEFAULT_LOCAL_SYNC_META } = await import('../src/core/local-sync-folder');

    await wipeVault();
    meta = await getBackupMeta();
    expect(meta).toEqual({
      lastBackupAt: null,
      lastModifiedAt: null,
      changesSinceBackup: 0,
      snoozedUntil: null,
    });
    expect(await getLocalSyncMeta()).toEqual(DEFAULT_LOCAL_SYNC_META);
    expect(local.store.has('authenticator_favicon_cache_v1')).toBe(false);
  });
});
