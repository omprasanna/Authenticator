import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SYNC_CHUNK_SIZE,
  SYNC_MAX_CHUNKS,
  SYNC_MAX_TOTAL_BYTES,
  SYNC_META_KEY,
  getObsoleteSyncChunkKeys,
  isSyncStorageKey,
  isValidSyncMeta,
  packEncryptedVaultForSync,
  syncChunkKey,
  unpackEncryptedVaultFromSync,
} from '../src/core/sync-chunks';
import type { Account, EncryptedVaultEnvelope } from '../src/core/types';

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

function makeAccount(id: string, secret = 'JBSWY3DPEHPK3PXP'): Account {
  return {
    id,
    type: 'totp',
    issuer: `Service-${id}`,
    label: `${id}@example.com`,
    secret,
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

describe('sync-chunks helpers', () => {
  it('packs and unpacks single-chunk and multi-chunk encrypted envelopes', () => {
    const envelope: EncryptedVaultEnvelope = {
      version: 1,
      encrypted: true,
      kdf: 'PBKDF2-SHA256',
      iterations: 600_000,
      salt: 'c2FsdA==',
      iv: 'aXY=',
      ciphertext: 'A'.repeat(SYNC_CHUNK_SIZE * 2 + 123),
    };

    const packed = packEncryptedVaultForSync(envelope, {
      updatedAt: 123456,
      revisionId: 'rev-1',
    });

    expect(packed.meta.chunkCount).toBe(3);
    expect(packed.meta.ciphertextLength).toBe(envelope.ciphertext.length);
    expect((packed.items[syncChunkKey(0)] as string).length).toBe(SYNC_CHUNK_SIZE);
    expect((packed.items[syncChunkKey(2)] as string).length).toBe(123);

    const unpacked = unpackEncryptedVaultFromSync(packed.items);
    expect(unpacked?.envelope).toEqual(envelope);
    expect(unpacked?.meta.revisionId).toBe('rev-1');
  });

  it('refuses unencrypted vaults and rejects oversized vaults', () => {
    expect(() =>
      packEncryptedVaultForSync({
        version: 1,
        encrypted: false,
        payload: { version: 1, accounts: [] },
      } as unknown as EncryptedVaultEnvelope),
    ).toThrow('Enable vault encryption');

    const huge: EncryptedVaultEnvelope = {
      version: 1,
      encrypted: true,
      kdf: 'PBKDF2-SHA256',
      iterations: 600_000,
      salt: 'c2FsdA==',
      iv: 'aXY=',
      ciphertext: 'B'.repeat(SYNC_MAX_TOTAL_BYTES + 1000),
    };
    expect(() => packEncryptedVaultForSync(huge)).toThrow('100 KB');
  });

  it('returns null for missing or truncated chunks (torn sync protection)', () => {
    const envelope: EncryptedVaultEnvelope = {
      version: 1,
      encrypted: true,
      kdf: 'PBKDF2-SHA256',
      iterations: 600_000,
      salt: 'c2FsdA==',
      iv: 'aXY=',
      ciphertext: 'Z'.repeat(SYNC_CHUNK_SIZE + 50),
    };
    const packed = packEncryptedVaultForSync(envelope);

    const missingChunk = { ...packed.items };
    delete missingChunk[syncChunkKey(1)];
    expect(unpackEncryptedVaultFromSync(missingChunk)).toBeNull();

    const truncated = { ...packed.items, [syncChunkKey(1)]: 'Z'.repeat(10) };
    expect(unpackEncryptedVaultFromSync(truncated)).toBeNull();
  });

  it('computes obsolete trailing chunk keys when vault shrinks', () => {
    expect(getObsoleteSyncChunkKeys(5, 2)).toEqual([
      syncChunkKey(2),
      syncChunkKey(3),
      syncChunkKey(4),
    ]);
    expect(getObsoleteSyncChunkKeys(2, 2)).toEqual([]);
    expect(getObsoleteSyncChunkKeys(1, 4)).toEqual([]);
  });

  it('bounds chunkCount in isValidSyncMeta and recognizes sync storage keys', () => {
    const validMeta = {
      version: 1,
      updatedAt: 123456,
      revisionId: 'rev-1',
      kdf: 'PBKDF2-SHA256',
      iterations: 600_000,
      salt: 'c2FsdA==',
      iv: 'aXY=',
      chunkCount: SYNC_MAX_CHUNKS,
      ciphertextLength: 100,
    };
    expect(isValidSyncMeta(validMeta)).toBe(true);
    expect(isValidSyncMeta({ ...validMeta, chunkCount: SYNC_MAX_CHUNKS + 1 })).toBe(false);

    expect(isSyncStorageKey(SYNC_META_KEY)).toBe(true);
    expect(isSyncStorageKey(syncChunkKey(0))).toBe(true);
    expect(isSyncStorageKey(syncChunkKey(12))).toBe(true);
    expect(isSyncStorageKey('authenticator_vault_v1')).toBe(false);
    expect(isSyncStorageKey('other_key')).toBe(false);
  });
});

describe('zero-knowledge browser sync store integration', () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  const sync = createMemoryStorage();

  beforeEach(() => {
    vi.resetModules();
    local.store.clear();
    session.store.clear();
    sync.store.clear();

    vi.stubGlobal('chrome', {
      storage: { local, session, sync },
      alarms: {
        create: vi.fn(async () => {}),
        clear: vi.fn(async () => true),
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('refuses to push an unencrypted vault to storage.sync', async () => {
    const { enableBrowserSync, mutateAccounts } = await import('../src/shared/vault-store');
    await mutateAccounts(() => [makeAccount('plain')]);

    await expect(enableBrowserSync('push')).rejects.toThrow('Enable vault encryption');
    expect(sync.store.size).toBe(0);
  });

  it('pushes only ciphertext, auto-pushes updates, pulls on a fresh device, disables on decrypt, and deletes cloud copy', async () => {
    const {
      disableBrowserSync,
      disableVaultEncryption,
      enableBrowserSync,
      enableVaultEncryption,
      getSettings,
      loadVaultState,
      mutateAccounts,
      unlockVault,
    } = await import('../src/shared/vault-store');

    const secret = 'JBSWY3DPEHPK3PXP';
    await mutateAccounts(() => [makeAccount('one', secret)]);
    await enableVaultEncryption('sync-master-pass');

    const pushStatus = await enableBrowserSync('push');
    const dumpedSync = JSON.stringify(Object.fromEntries(sync.store.entries()));
    expect(dumpedSync).not.toContain(secret);
    expect(dumpedSync).not.toContain('Service-one');
    expect(sync.store.has(SYNC_META_KEY)).toBe(true);

    // Local mutation auto-pushes a new revision
    const firstRev = (sync.store.get(SYNC_META_KEY) as { revisionId: string }).revisionId;
    await mutateAccounts((latest) => [...latest, makeAccount('two', 'MZXW6YTBOI')]);
    const secondRev = (sync.store.get(SYNC_META_KEY) as { revisionId: string }).revisionId;
    expect(secondRev).not.toBe(firstRev);

    const { getSyncStatus } = await import('../src/shared/vault-store');
    const latestPushStatus = await getSyncStatus();

    // Simulate a fresh browser device restoring from sync
    local.store.clear();
    session.store.clear();
    const pulled = await enableBrowserSync('pull');
    expect(pulled.lockedRequired).toBe(true);
    expect(pulled.status.bytesUsed).toBe(latestPushStatus.bytesUsed);
    expect(pushStatus.status.bytesUsed).toBeGreaterThan(0);

    const lockedState = await loadVaultState();
    expect(lockedState.locked).toBe(true);

    const accounts = await unlockVault('sync-master-pass');
    expect(accounts.map((a) => a.id).sort()).toEqual(['one', 'two']);

    // Disabling vault encryption must automatically turn sync off
    await disableVaultEncryption('sync-master-pass');
    expect((await getSettings()).syncEnabled).toBe(false);

    // Deleting cloud copy removes all sync keys
    await disableBrowserSync({ clearRemote: true });
    expect(sync.store.size).toBe(0);
  });

  it('cleans up stale trailing chunks when synced vault shrinks', async () => {
    const { enableVaultEncryption, mutateAccounts, pushVaultToSync } = await import(
      '../src/shared/vault-store'
    );

    const manyAccounts = Array.from({ length: 40 }, (_, i) => ({
      ...makeAccount(`acc-${i}`),
      notes: 'N'.repeat(300),
    }));
    await mutateAccounts(() => manyAccounts);
    await enableVaultEncryption('chunk-passphrase');
    await pushVaultToSync();

    const metaBefore = sync.store.get(SYNC_META_KEY) as { chunkCount: number };
    expect(metaBefore.chunkCount).toBeGreaterThan(1);

    await mutateAccounts(() => [makeAccount('only-one')]);
    await pushVaultToSync();

    const metaAfter = sync.store.get(SYNC_META_KEY) as { chunkCount: number };
    expect(metaAfter.chunkCount).toBe(1);
    expect(sync.store.has(syncChunkKey(1))).toBe(false);
  });
});
