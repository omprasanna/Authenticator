import type { BackupFileV1, LocalSyncFolderMeta } from './types';

export const DEFAULT_LOCAL_SYNC_META: LocalSyncFolderMeta = {
  enabled: false,
  autoBackup: false,
  folderName: '',
  lastBackupAt: null,
  lastError: null,
  lastFilename: null,
};

const DEFAULT_IDB_NAME = 'authenticator_fs_db';
const STORE_NAME = 'handles';
const HANDLE_KEY = 'sync_directory';

/**
 * Checks whether the File System Access API is supported in the current environment.
 * Gracefully returns false in Firefox and unsupported contexts.
 */
export function isFileSystemAccessSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'showDirectoryPicker' in window &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function' &&
    typeof indexedDB !== 'undefined'
  );
}

/**
 * Generates an ISO-based timestamped snapshot filename for the backup.
 */
export function formatSnapshotFilename(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = date.getUTCFullYear();
  const m = pad(date.getUTCMonth() + 1);
  const d = pad(date.getUTCDate());
  const h = pad(date.getUTCHours());
  const min = pad(date.getUTCMinutes());
  const s = pad(date.getUTCSeconds());
  return `authenticator-backup-${y}-${m}-${d}-${h}${min}${s}.authbackup.json`;
}

/**
 * Opens or initializes the IndexedDB database used to store directory handles.
 */
export async function openHandleDatabase(dbName = DEFAULT_IDB_NAME): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    throw new Error('IndexedDB is not available in this environment');
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open handle database'));
  });
}

/**
 * Persists a FileSystemDirectoryHandle into IndexedDB.
 */
export async function storeDirectoryHandle(
  handle: FileSystemDirectoryHandle,
  dbName = DEFAULT_IDB_NAME,
): Promise<void> {
  const db = await openHandleDatabase(dbName);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(handle, HANDLE_KEY);
    req.onsuccess = () => {
      db.close();
      resolve();
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Failed to store directory handle'));
    };
  });
}

/**
 * Retrieves the stored FileSystemDirectoryHandle from IndexedDB, or null if none is saved.
 */
export async function getStoredDirectoryHandle(
  dbName = DEFAULT_IDB_NAME,
): Promise<FileSystemDirectoryHandle | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    const db = await openHandleDatabase(dbName);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(HANDLE_KEY);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as FileSystemDirectoryHandle) ?? null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to get directory handle'));
      };
    });
  } catch {
    return null;
  }
}

/**
 * Removes the stored directory handle from IndexedDB.
 */
export async function removeStoredDirectoryHandle(
  dbName = DEFAULT_IDB_NAME,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openHandleDatabase(dbName);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(HANDLE_KEY);
      req.onsuccess = () => {
        db.close();
        resolve();
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to remove directory handle'));
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

type PermissionableDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
};

/**
 * Checks or requests readwrite permission on a directory handle.
 */
export async function verifyDirectoryPermission(
  handle: FileSystemDirectoryHandle,
  requestIfNeeded = false,
): Promise<boolean> {
  const permHandle = handle as PermissionableDirectoryHandle;
  if (typeof permHandle.queryPermission !== 'function') {
    return true;
  }
  try {
    const status = await permHandle.queryPermission({ mode: 'readwrite' });
    if (status === 'granted') {
      return true;
    }
    if (requestIfNeeded && typeof permHandle.requestPermission === 'function') {
      const requested = await permHandle.requestPermission({ mode: 'readwrite' });
      return requested === 'granted';
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Writes an encrypted .authbackup.json snapshot into the chosen local directory.
 * Strictly verifies the backup is encrypted before writing to disk.
 */
export async function writeEncryptedSnapshot(
  handle: FileSystemDirectoryHandle,
  backup: BackupFileV1,
  filename?: string,
): Promise<{ filename: string; writtenAt: number }> {
  if (!backup.encrypted || !backup.ciphertext || !backup.salt || !backup.iv) {
    throw new Error('Refusing to write snapshot: backup payload must be encrypted');
  }

  const name = filename || formatSnapshotFilename();
  const fileHandle = await handle.getFileHandle(name, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(backup, null, 2));
  await writable.close();

  return { filename: name, writtenAt: Date.now() };
}
