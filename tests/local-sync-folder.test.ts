import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCAL_SYNC_META,
  formatSnapshotFilename,
  getStoredDirectoryHandle,
  isFileSystemAccessSupported,
  removeStoredDirectoryHandle,
  storeDirectoryHandle,
  verifyDirectoryPermission,
  writeEncryptedSnapshot,
} from '../src/core/local-sync-folder';
import type { BackupFileV1 } from '../src/core/types';

function createMockIndexedDb() {
  const stores = new Map<string, Map<string, unknown>>();
  return {
    open(name: string) {
      const req: any = {
        result: {
          objectStoreNames: {
            contains(storeName: string) {
              return stores.has(storeName);
            },
          },
          createObjectStore(storeName: string) {
            stores.set(storeName, new Map());
          },
          transaction(storeName: string) {
            let storeMap = stores.get(storeName);
            if (!storeMap) {
              storeMap = new Map();
              stores.set(storeName, storeMap);
            }
            return {
              objectStore() {
                return {
                  put(val: unknown, key: string) {
                    storeMap!.set(key, val);
                    const r: any = {};
                    setTimeout(() => r.onsuccess?.({ target: r }), 0);
                    return r;
                  },
                  get(key: string) {
                    const val = storeMap!.get(key);
                    const r: any = { result: val };
                    setTimeout(() => r.onsuccess?.({ target: r }), 0);
                    return r;
                  },
                  delete(key: string) {
                    storeMap!.delete(key);
                    const r: any = {};
                    setTimeout(() => r.onsuccess?.({ target: r }), 0);
                    return r;
                  },
                };
              },
            };
          },
          close() {},
        },
      };
      setTimeout(() => {
        req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      }, 0);
      return req;
    },
  };
}

function createMockDirectoryHandle(initialPermission: 'granted' | 'prompt' | 'denied' = 'granted') {
  let permission = initialPermission;
  const files = new Map<string, string>();

  const handle: any = {
    name: '2FA-Backups',
    kind: 'directory',
    async queryPermission() {
      return permission;
    },
    async requestPermission() {
      permission = 'granted';
      return 'granted';
    },
    async getFileHandle(filename: string) {
      return {
        name: filename,
        kind: 'file',
        async createWritable() {
          let writtenData = '';
          return {
            async write(data: string) {
              writtenData = data;
            },
            async close() {
              files.set(filename, writtenData);
            },
          };
        },
      };
    },
    _getWrittenFiles() {
      return files;
    },
  };
  return handle;
}

describe('local-sync-folder', () => {
  const originalIndexedDb = globalThis.indexedDB;
  const originalWindow = (globalThis as any).window;

  beforeEach(() => {
    (globalThis as any).indexedDB = createMockIndexedDb();
    (globalThis as any).window = {
      showDirectoryPicker: async () => createMockDirectoryHandle(),
    };
  });

  afterEach(() => {
    (globalThis as any).indexedDB = originalIndexedDb;
    (globalThis as any).window = originalWindow;
  });

  describe('isFileSystemAccessSupported', () => {
    it('returns true when showDirectoryPicker and indexedDB are available', () => {
      expect(isFileSystemAccessSupported()).toBe(true);
    });

    it('returns false when showDirectoryPicker is missing (Firefox / unsupported)', () => {
      (globalThis as any).window = {};
      expect(isFileSystemAccessSupported()).toBe(false);
    });

    it('returns false when indexedDB is missing', () => {
      (globalThis as any).indexedDB = undefined;
      expect(isFileSystemAccessSupported()).toBe(false);
    });
  });

  describe('formatSnapshotFilename', () => {
    it('formats a timestamped .authbackup.json filename', () => {
      const fixedDate = new Date('2026-12-29T15:30:45.000Z');
      const filename = formatSnapshotFilename(fixedDate);
      expect(filename).toBe('authenticator-backup-2026-12-29-153045.authbackup.json');
    });
  });

  describe('directory handle persistence in IndexedDB', () => {
    it('persists and retrieves directory handle across calls', async () => {
      const mockHandle = createMockDirectoryHandle();
      await storeDirectoryHandle(mockHandle as unknown as FileSystemDirectoryHandle);

      const retrieved = await getStoredDirectoryHandle();
      expect(retrieved).not.toBeNull();
      expect(retrieved?.name).toBe('2FA-Backups');
    });

    it('removes stored directory handle', async () => {
      const mockHandle = createMockDirectoryHandle();
      await storeDirectoryHandle(mockHandle as unknown as FileSystemDirectoryHandle);
      await removeStoredDirectoryHandle();

      const retrieved = await getStoredDirectoryHandle();
      expect(retrieved).toBeNull();
    });
  });

  describe('verifyDirectoryPermission', () => {
    it('returns true when permission is already granted', async () => {
      const handle = createMockDirectoryHandle('granted');
      const granted = await verifyDirectoryPermission(handle);
      expect(granted).toBe(true);
    });

    it('returns false when permission is prompt and requestIfNeeded is false', async () => {
      const handle = createMockDirectoryHandle('prompt');
      const granted = await verifyDirectoryPermission(handle, false);
      expect(granted).toBe(false);
    });

    it('requests permission and returns true when requestIfNeeded is true', async () => {
      const handle = createMockDirectoryHandle('prompt');
      const granted = await verifyDirectoryPermission(handle, true);
      expect(granted).toBe(true);
    });
  });

  describe('writeEncryptedSnapshot', () => {
    const validEncryptedBackup: BackupFileV1 = {
      format: 'authenticator-backup',
      version: 1,
      exportedAt: '2026-12-29T15:00:00.000Z',
      encrypted: true,
      kdf: 'PBKDF2-SHA256',
      iterations: 600000,
      salt: 'c2FsdDEyMzQ1Njc4OTA=',
      iv: 'aXYxMjM0NTY3OA==',
      ciphertext: 'Y2lwaGVydGV4dGRhdGE=',
    };

    it('writes encrypted backup JSON to directory handle', async () => {
      const handle = createMockDirectoryHandle();
      const res = await writeEncryptedSnapshot(handle, validEncryptedBackup, 'custom-test.authbackup.json');

      expect(res.filename).toBe('custom-test.authbackup.json');
      expect(res.writtenAt).toBeGreaterThan(0);

      const written = handle._getWrittenFiles().get('custom-test.authbackup.json');
      expect(written).toBeDefined();
      const parsed = JSON.parse(written!);
      expect(parsed.format).toBe('authenticator-backup');
      expect(parsed.encrypted).toBe(true);
      expect(parsed.ciphertext).toBe('Y2lwaGVydGV4dGRhdGE=');
    });

    it('strictly rejects unencrypted backup files and never writes plaintext', async () => {
      const handle = createMockDirectoryHandle();
      const unencryptedBackup: BackupFileV1 = {
        format: 'authenticator-backup',
        version: 1,
        exportedAt: '2026-12-29T15:00:00.000Z',
        encrypted: false,
        accounts: [],
      };

      await expect(
        writeEncryptedSnapshot(handle, unencryptedBackup),
      ).rejects.toThrow('Refusing to write snapshot: backup payload must be encrypted');

      expect(handle._getWrittenFiles().size).toBe(0);
    });

    it('strictly rejects incomplete encrypted backups without salt or iv', async () => {
      const handle = createMockDirectoryHandle();
      const brokenBackup: BackupFileV1 = {
        format: 'authenticator-backup',
        version: 1,
        exportedAt: '2026-12-29T15:00:00.000Z',
        encrypted: true,
        ciphertext: 'only-cipher',
      };

      await expect(
        writeEncryptedSnapshot(handle, brokenBackup),
      ).rejects.toThrow('Refusing to write snapshot: backup payload must be encrypted');

      expect(handle._getWrittenFiles().size).toBe(0);
    });
  });
});
