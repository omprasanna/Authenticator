import { BACKUP_SNOOZE_MS, DEFAULT_BACKUP_META } from '../core/backup-reminder';
import { normalizeLanguagePreference } from '../core/i18n';
import {
  DEFAULT_SYNC_STATUS,
  SYNC_META_KEY,
  estimateSyncItemsBytes,
  getAllSyncKeys,
  getObsoleteSyncChunkKeys,
  isValidSyncMeta,
  packEncryptedVaultForSync,
  syncChunkKey,
  unpackEncryptedVaultFromSync,
} from '../core/sync-chunks';
import {
  base64ToBytes,
  decryptVaultWithKey,
  decryptVaultWithPassphrase,
  encryptVaultWithKey,
  encryptVaultWithPassphrase,
  exportSessionKey,
  importSessionKey,
} from '../core/crypto';
import {
  PASSKEY_UNLOCK_KEY,
  isValidPasskeyUnlockConfig,
  unwrapVaultKeyWithPrf,
  wrapVaultKeyWithPrf,
} from '../core/passkey-unlock';
import {
  permanentlyDeleteFromTrash,
  pruneExpiredTrash,
  restoreAccountFromTrash,
  restoreAccountsFromTrash,
  softDeleteAccountFromVault,
  softDeleteAccountsFromVault,
} from '../core/trash';
import { clampTimeOffsetSeconds } from '../core/vault-health';
import {
  DEFAULT_SETTINGS,
  type Account,
  type BackupMeta,
  type EncryptedVaultEnvelope,
  type PasskeyUnlockConfig,
  type PendingScan,
  type PlainVaultEnvelope,
  type Settings,
  type StoredVault,
  type SyncEnvelopeMeta,
  type SyncStatus,
  type TrashedAccount,
  type VaultPayload,
  type BackupFileV1,
  type LocalSyncFolderMeta,
} from '../core/types';
import {
  DEFAULT_LOCAL_SYNC_META,
  getStoredDirectoryHandle,
  removeStoredDirectoryHandle,
  verifyDirectoryPermission,
  writeEncryptedSnapshot,
} from '../core/local-sync-folder';
import { createBackupFile } from '../core/crypto';
import {
  ext,
  isStorageSyncAvailable,
  storageLocalGet,
  storageLocalRemove,
  storageLocalSet,
  storageSessionGet,
  storageSessionRemove,
  storageSessionSet,
  storageSyncGet,
  storageSyncRemove,
  storageSyncSet,
} from './browser';
import { clearFaviconCache } from './favicon-store';
import {
  createPrfPasskeyCredential,
  evaluatePrfAssertion,
} from './webauthn-prf';

const VAULT_KEY = 'authenticator_vault_v1';
const SETTINGS_KEY = 'authenticator_settings_v1';
const BACKUP_META_KEY = 'authenticator_backup_meta_v1';
const SYNC_STATUS_KEY = 'authenticator_sync_status_v1';
const LOCAL_SYNC_META_KEY = 'authenticator_local_sync_meta_v1';
const SESSION_AES_JWK_KEY = 'authenticator_session_aes_jwk';
const SESSION_PENDING_SCANS_KEY = 'authenticator_pending_scans';
export const AUTOLOCK_ALARM_NAME = 'authenticator_autolock';

const VAULT_WRITE_LOCK_NAME = 'authenticator-vault-write';
const PENDING_SCANS_LOCK_NAME = 'authenticator-pending-scans';
const BACKUP_META_LOCK_NAME = 'authenticator-backup-meta';
const SYNC_OP_LOCK_NAME = 'authenticator-sync-op';
const LOCAL_SYNC_LOCK_NAME = 'authenticator-local-sync';

interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

function getLockManager(): LockManagerLike | null {
  const nav = globalThis.navigator as unknown as
    | { locks?: LockManagerLike }
    | undefined;
  return nav?.locks ?? null;
}

const localWriteQueues = new Map<string, Promise<unknown>>();

/**
 * Serializes storage read-modify-write operations. Web Locks coordinates across
 * the popup, options page, and background service worker; the promise queue is
 * a fallback for environments without Web Locks.
 */
async function withStorageLock<T>(name: string, task: () => Promise<T>): Promise<T> {
  const locks = getLockManager();
  if (locks) {
    return locks.request(name, task);
  }

  const previous = localWriteQueues.get(name) ?? Promise.resolve();
  const run = previous.then(task, task);
  localWriteQueues.set(
    name,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

function withVaultWriteLock<T>(task: () => Promise<T>): Promise<T> {
  return withStorageLock(VAULT_WRITE_LOCK_NAME, task);
}

function withPendingScansLock<T>(task: () => Promise<T>): Promise<T> {
  return withStorageLock(PENDING_SCANS_LOCK_NAME, task);
}

export interface VaultState {
  encrypted: boolean;
  locked: boolean;
  passkeyEnabled: boolean;
  accounts: Account[];
  trash: TrashedAccount[];
  settings: Settings;
  backupMeta: BackupMeta;
  pendingScans: PendingScan[];
}

export async function getBackupMeta(): Promise<BackupMeta> {
  const data = await storageLocalGet<Record<string, unknown>>([BACKUP_META_KEY]);
  const raw = data[BACKUP_META_KEY] as Partial<BackupMeta> | undefined;
  return {
    ...DEFAULT_BACKUP_META,
    ...(raw ?? {}),
  };
}

export async function markVaultModified(now = Date.now()): Promise<BackupMeta> {
  return withStorageLock(BACKUP_META_LOCK_NAME, async () => {
    const current = await getBackupMeta();
    const next: BackupMeta = {
      ...current,
      lastModifiedAt: now,
      changesSinceBackup: Math.max(0, current.changesSinceBackup) + 1,
    };
    await storageLocalSet({ [BACKUP_META_KEY]: next });
    return next;
  });
}

export async function recordVaultBackup(now = Date.now()): Promise<BackupMeta> {
  return withStorageLock(BACKUP_META_LOCK_NAME, async () => {
    const current = await getBackupMeta();
    const next: BackupMeta = {
      ...current,
      lastBackupAt: now,
      lastModifiedAt:
        current.lastModifiedAt !== null ? Math.min(current.lastModifiedAt, now) : null,
      changesSinceBackup: 0,
      snoozedUntil: null,
    };
    await storageLocalSet({ [BACKUP_META_KEY]: next });
    return next;
  });
}

export async function snoozeBackupReminder(now = Date.now()): Promise<BackupMeta> {
  return withStorageLock(BACKUP_META_LOCK_NAME, async () => {
    const current = await getBackupMeta();
    const next: BackupMeta = {
      ...current,
      snoozedUntil: now + BACKUP_SNOOZE_MS,
    };
    await storageLocalSet({ [BACKUP_META_KEY]: next });
    return next;
  });
}

function buildPayload(
  accounts: Account[],
  trash: TrashedAccount[] | undefined,
  now = Date.now(),
): { payload: VaultPayload; activeTrash: TrashedAccount[]; expiredCount: number } {
  const { active, expiredCount } = pruneExpiredTrash(trash, now);
  const payload: VaultPayload = {
    version: 1,
    accounts,
    ...(active.length > 0 ? { trash: active } : {}),
  };
  return { payload, activeTrash: active, expiredCount };
}

export async function getSettings(): Promise<Settings> {
  const data = await storageLocalGet<Record<string, unknown>>([SETTINGS_KEY]);
  const raw = data[SETTINGS_KEY] as Partial<Settings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...(raw ?? {}),
    timeOffsetSeconds: clampTimeOffsetSeconds(
      raw?.timeOffsetSeconds ?? DEFAULT_SETTINGS.timeOffsetSeconds,
    ),
    language: normalizeLanguagePreference(raw?.language ?? DEFAULT_SETTINGS.language),
  };
}

export async function saveSettings(partial: Partial<Settings>): Promise<Settings> {
  const current = await getSettings();
  const next: Settings = {
    ...current,
    ...partial,
    timeOffsetSeconds: clampTimeOffsetSeconds(
      partial.timeOffsetSeconds ?? current.timeOffsetSeconds,
    ),
    language: normalizeLanguagePreference(partial.language ?? current.language),
  };
  await storageLocalSet({ [SETTINGS_KEY]: next });
  await scheduleAutoLock(next.autoLockMinutes);
  return next;
}

export async function getStoredVault(): Promise<StoredVault> {
  const data = await storageLocalGet<Record<string, unknown>>([VAULT_KEY]);
  const vault = data[VAULT_KEY] as StoredVault | undefined;
  if (!vault) {
    return {
      version: 1,
      encrypted: false,
      payload: { version: 1, accounts: [] },
    };
  }
  return vault;
}

async function getSessionCryptoKey(): Promise<CryptoKey | null> {
  const data = await storageSessionGet<Record<string, unknown>>([SESSION_AES_JWK_KEY]);
  const jwk = data[SESSION_AES_JWK_KEY] as JsonWebKey | undefined;
  if (!jwk) return null;
  try {
    return await importSessionKey(jwk);
  } catch {
    await storageSessionRemove(SESSION_AES_JWK_KEY);
    return null;
  }
}

const ACTIVITY_THROTTLE_MS = 15_000;
let lastActivityResetAt = 0;

export async function scheduleAutoLock(minutes?: number): Promise<void> {
  const vault = await getStoredVault();
  if (!vault.encrypted) {
    await ext.alarms.clear(AUTOLOCK_ALARM_NAME);
    return;
  }

  const key = await getSessionCryptoKey();
  if (!key) {
    await ext.alarms.clear(AUTOLOCK_ALARM_NAME);
    return;
  }

  const delay = minutes ?? (await getSettings()).autoLockMinutes;
  await ext.alarms.clear(AUTOLOCK_ALARM_NAME);
  if (delay > 0) {
    await ext.alarms.create(AUTOLOCK_ALARM_NAME, { delayInMinutes: delay });
  }
  lastActivityResetAt = Date.now();
}

/**
 * Resets the inactivity auto-lock timer in response to user activity.
 * Throttled by default for passive pointer/keyboard events; pass `{ force: true }`
 * for discrete actions like copying or autofilling a code.
 */
export async function touchVaultActivity(options: { force?: boolean } = {}): Promise<boolean> {
  const now = Date.now();
  if (!options.force && now - lastActivityResetAt < ACTIVITY_THROTTLE_MS) {
    return false;
  }
  lastActivityResetAt = now;
  await scheduleAutoLock();
  return true;
}

export async function lockVault(): Promise<void> {
  lastActivityResetAt = 0;
  await storageSessionRemove(SESSION_AES_JWK_KEY);
  await ext.alarms.clear(AUTOLOCK_ALARM_NAME);
}

const PENDING_SCAN_TTL_MS = 5 * 60 * 1000;

async function readPendingScans(): Promise<PendingScan[]> {
  const data = await storageSessionGet<Record<string, unknown>>([SESSION_PENDING_SCANS_KEY]);
  return (data[SESSION_PENDING_SCANS_KEY] as PendingScan[] | undefined) ?? [];
}

function prunePendingScans(scans: PendingScan[]): PendingScan[] {
  const cutoff = Date.now() - PENDING_SCAN_TTL_MS;
  return scans.filter((item) => item.scannedAt >= cutoff);
}

async function readFreshPendingScans(): Promise<PendingScan[]> {
  const raw = await readPendingScans();
  const fresh = prunePendingScans(raw);
  if (fresh.length !== raw.length) {
    await storageSessionSet({ [SESSION_PENDING_SCANS_KEY]: fresh });
  }
  return fresh;
}

export async function getPendingScans(): Promise<PendingScan[]> {
  return withPendingScansLock(readFreshPendingScans);
}

export async function addPendingScan(uri: string, hostname?: string): Promise<PendingScan[]> {
  return withPendingScansLock(async () => {
    const current = await readFreshPendingScans();
    const next: PendingScan[] = [
      ...current,
      {
        id: crypto.randomUUID(),
        uri,
        hostname,
        scannedAt: Date.now(),
      },
    ];
    await storageSessionSet({ [SESSION_PENDING_SCANS_KEY]: next });
    return next;
  });
}

/**
 * Removes only the given pending scans and returns the remaining fresh scans.
 * Scans added concurrently are preserved.
 */
export async function removePendingScans(ids: Iterable<string>): Promise<PendingScan[]> {
  const idSet = new Set(ids);
  if (idSet.size === 0) return getPendingScans();

  return withPendingScansLock(async () => {
    const raw = await readPendingScans();
    const cutoff = Date.now() - PENDING_SCAN_TTL_MS;
    const next = raw.filter((scan) => scan.scannedAt >= cutoff && !idSet.has(scan.id));
    if (next.length !== raw.length) {
      if (next.length === 0) {
        await storageSessionRemove(SESSION_PENDING_SCANS_KEY);
      } else {
        await storageSessionSet({ [SESSION_PENDING_SCANS_KEY]: next });
      }
    }
    return next;
  });
}

export async function clearPendingScans(): Promise<void> {
  await withPendingScansLock(async () => {
    await storageSessionRemove(SESSION_PENDING_SCANS_KEY);
  });
}

export async function getPasskeyUnlockConfig(): Promise<PasskeyUnlockConfig | null> {
  const data = await storageLocalGet<Record<string, unknown>>([PASSKEY_UNLOCK_KEY]);
  const raw = data[PASSKEY_UNLOCK_KEY];
  return isValidPasskeyUnlockConfig(raw) ? raw : null;
}

/**
 * Loads full VaultState (checking encryption & session unlock status).
 */
export async function loadVaultState(): Promise<VaultState> {
  const [vault, settings, backupMeta, pendingScans, passkeyConfig] = await Promise.all([
    getStoredVault(),
    getSettings(),
    getBackupMeta(),
    getPendingScans(),
    getPasskeyUnlockConfig(),
  ]);
  const passkeyEnabled = vault.encrypted && passkeyConfig !== null;

  if (!vault.encrypted) {
    let accounts = vault.payload.accounts;
    let { active, expiredCount } = pruneExpiredTrash(vault.payload.trash);
    if (expiredCount > 0) {
      const prunedResult = await withVaultWriteLock(async () => {
        const latest = await readPayloadForWrite();
        const pruned = pruneExpiredTrash(latest.trash);
        if (pruned.expiredCount > 0) {
          await writePayload(latest.vault, latest.accounts, pruned.active);
        }
        return { accounts: latest.accounts, trash: pruned.active };
      });
      accounts = prunedResult.accounts;
      active = prunedResult.trash;
    }
    return {
      encrypted: false,
      locked: false,
      passkeyEnabled: false,
      accounts,
      trash: active,
      settings,
      backupMeta,
      pendingScans,
    };
  }

  const key = await getSessionCryptoKey();
  if (!key) {
    return {
      encrypted: true,
      locked: true,
      passkeyEnabled,
      accounts: [],
      trash: [],
      settings,
      backupMeta,
      pendingScans,
    };
  }

  try {
    const payload = await decryptVaultWithKey(vault, key);
    let accounts = payload.accounts;
    let { active, expiredCount } = pruneExpiredTrash(payload.trash);
    if (expiredCount > 0) {
      const prunedResult = await withVaultWriteLock(async () => {
        const latest = await readPayloadForWrite();
        const pruned = pruneExpiredTrash(latest.trash);
        if (pruned.expiredCount > 0) {
          await writePayload(latest.vault, latest.accounts, pruned.active);
        }
        return { accounts: latest.accounts, trash: pruned.active };
      });
      accounts = prunedResult.accounts;
      active = prunedResult.trash;
    }
    await scheduleAutoLock(settings.autoLockMinutes);
    return {
      encrypted: true,
      locked: false,
      passkeyEnabled,
      accounts,
      trash: active,
      settings,
      backupMeta,
      pendingScans,
    };
  } catch {
    await lockVault();
    return {
      encrypted: true,
      locked: true,
      passkeyEnabled,
      accounts: [],
      trash: [],
      settings,
      backupMeta,
      pendingScans,
    };
  }
}

/**
 * Unlocks an encrypted vault with the user's master passphrase.
 */
export async function unlockVault(passphrase: string): Promise<Account[]> {
  return withVaultWriteLock(async () => {
    const vault = await getStoredVault();
    if (!vault.encrypted) {
      return vault.payload.accounts;
    }

    const { payload, key } = await decryptVaultWithPassphrase(vault, passphrase);
    const jwk = await exportSessionKey(key);
    await storageSessionSet({ [SESSION_AES_JWK_KEY]: jwk });
    await scheduleAutoLock();
    return payload.accounts;
  });
}

/**
 * Enrolls a WebAuthn PRF passkey to wrap the active vault AES key for faster local unlock.
 * Must NOT hold VAULT_WRITE_LOCK_NAME while awaiting the user's biometric prompt.
 */
export async function enablePasskeyUnlock(label?: string): Promise<PasskeyUnlockConfig> {
  const vault = await getStoredVault();
  if (!vault.encrypted) {
    throw new Error('Enable vault encryption with a master passphrase first.');
  }
  const initialKey = await getSessionCryptoKey();
  if (!initialKey) {
    throw new Error('Unlock your vault before enabling Passkey Unlock.');
  }

  const enrolled = await createPrfPasskeyCredential({ label });

  return withVaultWriteLock(async () => {
    const latestVault = await getStoredVault();
    if (!latestVault.encrypted) {
      throw new Error('Vault encryption was disabled before enrollment completed.');
    }
    const activeKey = await getSessionCryptoKey();
    if (!activeKey) {
      throw new Error('Vault locked before enrollment completed. Unlock and try again.');
    }
    const config = await wrapVaultKeyWithPrf(activeKey, enrolled.prfOutput, {
      credentialId: enrolled.credentialId,
      prfSalt: enrolled.prfSalt,
      label,
      transports: enrolled.transports,
    });
    await storageLocalSet({ [PASSKEY_UNLOCK_KEY]: config });
    return config;
  });
}

/**
 * Removes locally enrolled Passkey / Biometric Unlock metadata.
 */
export async function disablePasskeyUnlock(): Promise<void> {
  await withVaultWriteLock(async () => {
    await storageLocalRemove([PASSKEY_UNLOCK_KEY]);
  });
}

/**
 * Unlocks an encrypted vault via the enrolled WebAuthn PRF passkey.
 * Must NOT hold VAULT_WRITE_LOCK_NAME while awaiting the user's biometric prompt.
 */
export async function unlockVaultWithPasskey(): Promise<Account[]> {
  const vault = await getStoredVault();
  if (!vault.encrypted) {
    return vault.payload.accounts;
  }
  const config = await getPasskeyUnlockConfig();
  if (!config) {
    throw new Error('Passkey unlock is not enabled on this browser.');
  }

  const prfOutput = await evaluatePrfAssertion(
    base64ToBytes(config.credentialId),
    base64ToBytes(config.prfSalt),
    config.transports,
  );
  const vaultKey = await unwrapVaultKeyWithPrf(config, prfOutput);

  return withVaultWriteLock(async () => {
    const latestVault = await getStoredVault();
    if (!latestVault.encrypted) {
      return latestVault.payload.accounts;
    }
    let payload: VaultPayload;
    try {
      payload = await decryptVaultWithKey(latestVault, vaultKey);
    } catch {
      throw new Error(
        'Passkey could not decrypt this vault. Unlock with your master passphrase and re-enable Passkey Unlock.',
      );
    }
    const jwk = await exportSessionKey(vaultKey);
    await storageSessionSet({ [SESSION_AES_JWK_KEY]: jwk });
    await scheduleAutoLock();
    return payload.accounts;
  });
}

async function readPayloadForWrite(): Promise<{
  vault: StoredVault;
  accounts: Account[];
  trash: TrashedAccount[];
}> {
  const vault = await getStoredVault();
  if (!vault.encrypted) {
    return {
      vault,
      accounts: vault.payload.accounts,
      trash: vault.payload.trash ?? [],
    };
  }

  const key = await getSessionCryptoKey();
  if (!key) {
    throw new Error('Vault is locked. Unlock your vault before making changes.');
  }

  const payload = await decryptVaultWithKey(vault, key);
  return {
    vault,
    accounts: payload.accounts,
    trash: payload.trash ?? [],
  };
}

async function writePayload(
  vault: StoredVault,
  accounts: Account[],
  trash: TrashedAccount[],
  now = Date.now(),
): Promise<TrashedAccount[]> {
  const { payload, activeTrash } = buildPayload(accounts, trash, now);

  if (!vault.encrypted) {
    const plain: PlainVaultEnvelope = {
      version: 1,
      encrypted: false,
      payload,
    };
    await storageLocalSet({ [VAULT_KEY]: plain });
    return activeTrash;
  }

  const key = await getSessionCryptoKey();
  if (!key) {
    throw new Error('Vault is locked. Unlock your vault before making changes.');
  }

  const encrypted: EncryptedVaultEnvelope = await encryptVaultWithKey(
    payload,
    key,
    vault.salt,
    vault.iterations,
  );
  await storageLocalSet({ [VAULT_KEY]: encrypted });
  await scheduleAutoLock();
  return activeTrash;
}

/**
 * Applies an account mutation against the latest stored vault under a
 * cross-context lock, so concurrent popup/options saves cannot overwrite each
 * other. The updater must derive the next list from the `latest` argument.
 */
export async function mutateAccounts(
  updater: (accounts: Account[]) => Account[] | Promise<Account[]>,
  options?: { markBackupDirty?: boolean; skipSync?: boolean },
): Promise<Account[]> {
  const { accounts: next, changed } = await withVaultWriteLock(async () => {
    const { vault, accounts, trash } = await readPayloadForWrite();
    const updated = await updater(accounts);
    if (updated === accounts) {
      return { accounts, changed: false };
    }
    await writePayload(vault, updated, trash);
    return { accounts: updated, changed: true };
  });
  if (changed && options?.markBackupDirty !== false) {
    await markVaultModified();
  }
  if (changed && options?.skipSync !== true) {
    await maybeAutoPushSync();
  }
  if (changed) {
    await maybeAutoSnapshotLocalFolder();
  }
  return next;
}

const USAGE_RECORD_THROTTLE_MS = 5 * 60 * 1000;

/**
 * Updates an account's local `lastUsedAt` timestamp without marking the backup
 * dirty or triggering an automatic sync push.
 */
export async function recordAccountUsage(
  accountId: string,
  now = Date.now(),
): Promise<Account[]> {
  const ts = Number.isFinite(now) && now > 0 ? Math.floor(now) : null;
  return mutateAccounts(
    (latest) => {
      if (ts === null) return latest;
      const idx = latest.findIndex((a) => a.id === accountId);
      if (idx === -1) return latest;
      const target = latest[idx];
      if (
        typeof target.lastUsedAt === 'number' &&
        Number.isFinite(target.lastUsedAt) &&
        (target.lastUsedAt >= ts || ts - target.lastUsedAt < USAGE_RECORD_THROTTLE_MS)
      ) {
        return latest;
      }
      const next = [...latest];
      next[idx] = { ...target, lastUsedAt: ts };
      return next;
    },
    { markBackupDirty: false, skipSync: true },
  );
}

/**
 * Soft-deletes an account by moving it into the 30-day Trash bin inside the vault.
 */
export async function moveAccountToTrash(
  accountId: string,
  now = Date.now(),
): Promise<{ accounts: Account[]; trash: TrashedAccount[]; removed: Account | null }> {
  const outcome = await withVaultWriteLock(async () => {
    const { vault, accounts, trash } = await readPayloadForWrite();
    const result = softDeleteAccountFromVault(accounts, trash, accountId, now);
    const activeTrash = await writePayload(vault, result.accounts, result.trash, now);
    return { accounts: result.accounts, trash: activeTrash, removed: result.removed };
  });
  if (outcome.removed !== null) {
    await markVaultModified(now);
    await maybeAutoPushSync();
    await maybeAutoSnapshotLocalFolder();
  }
  return outcome;
}

/**
 * Restores a trashed account back to the active vault account list.
 */
export async function restoreTrashedAccount(
  accountId: string,
  now = Date.now(),
): Promise<{ accounts: Account[]; trash: TrashedAccount[]; restored: Account | null }> {
  const outcome = await withVaultWriteLock(async () => {
    const { vault, accounts, trash } = await readPayloadForWrite();
    const result = restoreAccountFromTrash(accounts, trash, accountId, now);
    const activeTrash = await writePayload(vault, result.accounts, result.trash, now);
    return { accounts: result.accounts, trash: activeTrash, restored: result.restored };
  });
  if (outcome.restored !== null) {
    await markVaultModified(now);
    await maybeAutoPushSync();
    await maybeAutoSnapshotLocalFolder();
  }
  return outcome;
}

/**
 * Soft-deletes multiple accounts in a single vault write lock.
 */
export async function moveAccountsToTrash(
  accountIds: string[],
  now = Date.now(),
): Promise<{ accounts: Account[]; trash: TrashedAccount[]; removed: Account[] }> {
  const outcome = await withVaultWriteLock(async () => {
    const { vault, accounts, trash } = await readPayloadForWrite();
    const result = softDeleteAccountsFromVault(accounts, trash, accountIds, now);
    const activeTrash = await writePayload(vault, result.accounts, result.trash, now);
    return { accounts: result.accounts, trash: activeTrash, removed: result.removed };
  });
  if (outcome.removed.length > 0) {
    await markVaultModified(now);
    await maybeAutoPushSync();
    await maybeAutoSnapshotLocalFolder();
  }
  return outcome;
}

/**
 * Restores multiple trashed accounts in a single vault write lock.
 */
export async function restoreTrashedAccounts(
  accountIds: string[],
  now = Date.now(),
): Promise<{ accounts: Account[]; trash: TrashedAccount[]; restored: Account[] }> {
  const outcome = await withVaultWriteLock(async () => {
    const { vault, accounts, trash } = await readPayloadForWrite();
    const result = restoreAccountsFromTrash(accounts, trash, accountIds, now);
    const activeTrash = await writePayload(vault, result.accounts, result.trash, now);
    return { accounts: result.accounts, trash: activeTrash, restored: result.restored };
  });
  if (outcome.restored.length > 0) {
    await markVaultModified(now);
    await maybeAutoPushSync();
    await maybeAutoSnapshotLocalFolder();
  }
  return outcome;
}

/**
 * Permanently deletes a single account from Trash.
 */
export async function deleteTrashedAccountPermanently(
  accountId: string,
): Promise<TrashedAccount[]> {
  const nextTrash = await withVaultWriteLock(async () => {
    const { vault, accounts, trash } = await readPayloadForWrite();
    const updatedTrash = permanentlyDeleteFromTrash(trash, accountId);
    return writePayload(vault, accounts, updatedTrash);
  });
  await maybeAutoPushSync();
  await maybeAutoSnapshotLocalFolder();
  return nextTrash;
}

/**
 * Permanently removes all accounts from Trash.
 */
export async function emptyTrash(): Promise<void> {
  await withVaultWriteLock(async () => {
    const { vault, accounts } = await readPayloadForWrite();
    await writePayload(vault, accounts, []);
  });
  await maybeAutoPushSync();
  await maybeAutoSnapshotLocalFolder();
}

/**
 * Enables AES-256-GCM encryption on a plaintext vault with a new master passphrase.
 */
export async function enableVaultEncryption(passphrase: string): Promise<void> {
  await withVaultWriteLock(async () => {
    const { accounts, trash } = await readPayloadForWrite();
    const { payload } = buildPayload(accounts, trash);
    const { envelope, key } = await encryptVaultWithPassphrase(payload, passphrase);
    const jwk = await exportSessionKey(key);
    await storageLocalSet({ [VAULT_KEY]: envelope });
    await storageLocalRemove([PASSKEY_UNLOCK_KEY]);
    await storageSessionSet({ [SESSION_AES_JWK_KEY]: jwk });
    await scheduleAutoLock();
  });
  await maybeAutoSnapshotLocalFolder();
}

/**
 * Changes the master passphrase on an already-encrypted vault.
 */
export async function changeVaultPassphrase(
  currentPassphrase: string,
  newPassphrase: string,
): Promise<void> {
  await withVaultWriteLock(async () => {
    const vault = await getStoredVault();
    if (!vault.encrypted) {
      throw new Error('Vault encryption is not enabled');
    }

    const { payload: rawPayload } = await decryptVaultWithPassphrase(vault, currentPassphrase);
    const { payload } = buildPayload(rawPayload.accounts, rawPayload.trash);
    const { envelope, key } = await encryptVaultWithPassphrase(payload, newPassphrase);
    const jwk = await exportSessionKey(key);
    await storageLocalSet({ [VAULT_KEY]: envelope });
    await storageLocalRemove([PASSKEY_UNLOCK_KEY]);
    await storageSessionSet({ [SESSION_AES_JWK_KEY]: jwk });
    await scheduleAutoLock();
  });
  await maybeAutoPushSync();
  await maybeAutoSnapshotLocalFolder();
}

/**
 * Disables vault encryption after verifying the current master passphrase.
 * Also turns off browser sync so plaintext secrets are never synced.
 */
export async function disableVaultEncryption(currentPassphrase: string): Promise<void> {
  await withVaultWriteLock(async () => {
    const vault = await getStoredVault();
    if (!vault.encrypted) return;

    const { payload: rawPayload } = await decryptVaultWithPassphrase(vault, currentPassphrase);
    const { payload } = buildPayload(rawPayload.accounts, rawPayload.trash);
    const plain: PlainVaultEnvelope = {
      version: 1,
      encrypted: false,
      payload,
    };
    await storageLocalSet({ [VAULT_KEY]: plain });
    await storageLocalRemove([PASSKEY_UNLOCK_KEY]);
    await lockVault();
  });
  const settings = await getSettings();
  if (settings.syncEnabled) {
    await saveSettings({ syncEnabled: false });
  }
}

/**
 * Wipes the entire local vault back to an empty unencrypted state.
 * Disables local sync without deleting any remote cloud copy.
 */
export async function wipeVault(): Promise<void> {
  await withVaultWriteLock(async () => {
    const empty: PlainVaultEnvelope = {
      version: 1,
      encrypted: false,
      payload: { version: 1, accounts: [] },
    };
    await withStorageLock(BACKUP_META_LOCK_NAME, async () => {
      await storageLocalSet({
        [VAULT_KEY]: empty,
        [BACKUP_META_KEY]: DEFAULT_BACKUP_META,
        [SYNC_STATUS_KEY]: DEFAULT_SYNC_STATUS,
        [LOCAL_SYNC_META_KEY]: DEFAULT_LOCAL_SYNC_META,
      });
    });
    await clearFaviconCache();
    await storageLocalRemove([PASSKEY_UNLOCK_KEY]);
    await clearPendingScans();
    await removeStoredDirectoryHandle();
    await lockVault();
  });
  const settings = await getSettings();
  if (settings.syncEnabled) {
    await saveSettings({ syncEnabled: false });
  }
}

// =========================================================================
// Zero-Knowledge Browser Sync (Opt-In, Encrypted Envelopes Only)
// =========================================================================

export async function getSyncStatus(): Promise<SyncStatus> {
  const data = await storageLocalGet<Record<string, unknown>>([SYNC_STATUS_KEY]);
  const raw = data[SYNC_STATUS_KEY] as Partial<SyncStatus> | undefined;
  return {
    ...DEFAULT_SYNC_STATUS,
    ...(raw ?? {}),
  };
}

async function setSyncStatus(next: SyncStatus): Promise<SyncStatus> {
  await storageLocalSet({ [SYNC_STATUS_KEY]: next });
  return next;
}

export async function inspectRemoteSyncVault(): Promise<{
  available: boolean;
  exists: boolean;
  meta?: SyncEnvelopeMeta;
}> {
  if (!isStorageSyncAvailable()) {
    return { available: false, exists: false };
  }
  const data = await storageSyncGet<Record<string, unknown>>([SYNC_META_KEY]);
  const meta = data[SYNC_META_KEY];
  if (!isValidSyncMeta(meta)) {
    return { available: true, exists: false };
  }
  return { available: true, exists: true, meta };
}

/**
 * Pushes the local AES-256-GCM encrypted vault envelope to `storage.sync`.
 * Strictly refuses unencrypted vaults.
 */
export async function pushVaultToSync(now = Date.now()): Promise<SyncStatus> {
  return withStorageLock(SYNC_OP_LOCK_NAME, async () => {
    if (!isStorageSyncAvailable()) {
      throw new Error('Browser sync storage is unavailable in this browser.');
    }

    const vault = await getStoredVault();
    if (!vault.encrypted) {
      throw new Error('Enable vault encryption before using browser sync.');
    }

    try {
      const existingData = await storageSyncGet<Record<string, unknown>>([SYNC_META_KEY]);
      const previousMeta = existingData[SYNC_META_KEY];
      const previousChunkCount = isValidSyncMeta(previousMeta) ? previousMeta.chunkCount : 0;

      const { items, meta, bytesUsed } = packEncryptedVaultForSync(vault, { updatedAt: now });
      await storageSyncSet(items);

      const obsoleteKeys = getObsoleteSyncChunkKeys(previousChunkCount, meta.chunkCount);
      if (obsoleteKeys.length > 0) {
        await storageSyncRemove(obsoleteKeys);
      }

      return setSyncStatus({
        lastSyncedAt: now,
        lastRevisionId: meta.revisionId,
        lastError: null,
        bytesUsed,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const current = await getSyncStatus();
      await setSyncStatus({ ...current, lastError: msg });
      throw err;
    }
  });
}

/**
 * Pulls the encrypted vault envelope from `storage.sync` into local storage.
 * If the local session key can no longer decrypt the pulled vault, locks the vault.
 */
export async function pullVaultFromSync(
  options?: { force?: boolean },
): Promise<{ updated: boolean; lockedRequired: boolean; status: SyncStatus }> {
  return withStorageLock(SYNC_OP_LOCK_NAME, async () => {
    const currentStatus = await getSyncStatus();
    if (!isStorageSyncAvailable()) {
      return { updated: false, lockedRequired: false, status: currentStatus };
    }

    const metaData = await storageSyncGet<Record<string, unknown>>([SYNC_META_KEY]);
    const remoteMeta = metaData[SYNC_META_KEY];
    if (!isValidSyncMeta(remoteMeta)) {
      return { updated: false, lockedRequired: false, status: currentStatus };
    }

    if (!options?.force && remoteMeta.revisionId === currentStatus.lastRevisionId) {
      return { updated: false, lockedRequired: false, status: currentStatus };
    }

    const chunkKeys: string[] = [];
    for (let i = 0; i < remoteMeta.chunkCount; i++) {
      chunkKeys.push(syncChunkKey(i));
    }
    const chunkData = await storageSyncGet<Record<string, unknown>>(chunkKeys);
    const combined: Record<string, unknown> = {
      [SYNC_META_KEY]: remoteMeta,
      ...chunkData,
    };

    const unpacked = unpackEncryptedVaultFromSync(combined);
    if (!unpacked) {
      return { updated: false, lockedRequired: false, status: currentStatus };
    }

    let lockedRequired = false;
    await withVaultWriteLock(async () => {
      const previousVault = await getStoredVault();
      const previousSalt = previousVault.encrypted ? previousVault.salt : null;
      await storageLocalSet({ [VAULT_KEY]: unpacked.envelope });
      const key = await getSessionCryptoKey();
      if (!key) {
        lockedRequired = true;
      } else {
        try {
          await decryptVaultWithKey(unpacked.envelope, key);
        } catch {
          await lockVault();
          lockedRequired = true;
        }
      }
      if (lockedRequired && previousSalt !== unpacked.envelope.salt) {
        await storageLocalRemove([PASSKEY_UNLOCK_KEY]);
      }
    });

    const packedBytes = estimateSyncItemsBytes(combined);
    const status = await setSyncStatus({
      lastSyncedAt: Date.now(),
      lastRevisionId: unpacked.meta.revisionId,
      lastError: null,
      bytesUsed: packedBytes,
    });

    return { updated: true, lockedRequired, status };
  });
}

/**
 * Opts in to zero-knowledge browser sync using either local push or remote pull.
 */
export async function enableBrowserSync(
  strategy: 'push' | 'pull' = 'push',
): Promise<{ status: SyncStatus; lockedRequired: boolean }> {
  if (strategy === 'pull') {
    const res = await pullVaultFromSync({ force: true });
    if (!res.updated) {
      throw new Error('No complete encrypted vault found in browser sync.');
    }
    await saveSettings({ syncEnabled: true });
    return { status: res.status, lockedRequired: res.lockedRequired };
  }

  const status = await pushVaultToSync();
  await saveSettings({ syncEnabled: true });
  return { status, lockedRequired: false };
}

/**
 * Disables browser sync and optionally deletes the remote encrypted copy.
 */
export async function disableBrowserSync(options?: { clearRemote?: boolean }): Promise<void> {
  await saveSettings({ syncEnabled: false });
  if (options?.clearRemote && isStorageSyncAvailable()) {
    await withStorageLock(SYNC_OP_LOCK_NAME, async () => {
      const data = await storageSyncGet<Record<string, unknown>>([SYNC_META_KEY]);
      const meta = data[SYNC_META_KEY];
      const chunkCount = isValidSyncMeta(meta) ? meta.chunkCount : 16;
      await storageSyncRemove(getAllSyncKeys(chunkCount));
      await setSyncStatus(DEFAULT_SYNC_STATUS);
    });
  }
}

async function maybeAutoPushSync(): Promise<void> {
  if (!isStorageSyncAvailable()) return;
  try {
    const settings = await getSettings();
    if (!settings.syncEnabled) return;
    await pushVaultToSync();
  } catch {
    // Sync errors are recorded in SyncStatus.lastError; never fail local vault writes.
  }
}

/**
 * Returns current metadata and status for local sync folder auto-backup.
 */
export async function getLocalSyncMeta(): Promise<LocalSyncFolderMeta> {
  const data = await storageLocalGet<Record<string, unknown>>([LOCAL_SYNC_META_KEY]);
  const raw = data[LOCAL_SYNC_META_KEY] as Partial<LocalSyncFolderMeta> | undefined;
  return {
    ...DEFAULT_LOCAL_SYNC_META,
    ...(raw ?? {}),
  };
}

/**
 * Updates metadata for local sync folder auto-backup.
 */
export async function setLocalSyncMeta(
  patch: Partial<LocalSyncFolderMeta>,
): Promise<LocalSyncFolderMeta> {
  const current = await getLocalSyncMeta();
  const next: LocalSyncFolderMeta = {
    ...current,
    ...patch,
  };
  await storageLocalSet({ [LOCAL_SYNC_META_KEY]: next });
  return next;
}

/**
 * Manually creates an encrypted backup snapshot in the connected local folder.
 */
export async function triggerLocalFolderSnapshot(
  password?: string,
): Promise<{ filename: string; writtenAt: number }> {
  return withStorageLock(LOCAL_SYNC_LOCK_NAME, async () => {
    const meta = await getLocalSyncMeta();
    if (!meta.enabled) {
      throw new Error('Local sync folder is not enabled.');
    }

    const handle = await getStoredDirectoryHandle();
    if (!handle) {
      throw new Error('No local sync folder is connected. Select a folder in settings.');
    }

    const hasPermission = await verifyDirectoryPermission(handle, true);
    if (!hasPermission) {
      throw new Error('Permission to write to the selected local folder was denied.');
    }

    const vault = await getStoredVault();
    let backup: BackupFileV1;

    if (vault.encrypted) {
      backup = {
        format: 'authenticator-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        encrypted: true,
        kdf: vault.kdf,
        iterations: vault.iterations,
        salt: vault.salt,
        iv: vault.iv,
        ciphertext: vault.ciphertext,
      };
    } else {
      if (!password || password.trim().length < 6) {
        throw new Error(
          'Backup password (at least 6 characters) is required to encrypt local snapshots when vault encryption is disabled.',
        );
      }
      backup = await createBackupFile(vault.payload.accounts, password.trim());
    }

    try {
      const { filename, writtenAt } = await writeEncryptedSnapshot(handle, backup);
      await setLocalSyncMeta({
        lastBackupAt: writtenAt,
        lastFilename: filename,
        lastError: null,
      });
      await recordVaultBackup(writtenAt);
      return { filename, writtenAt };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await setLocalSyncMeta({ lastError: msg });
      throw err;
    }
  });
}

/**
 * Automatically saves an encrypted snapshot to the local sync folder if enabled and permission is granted.
 * Strictly verifies the vault is encrypted before writing to disk. Never writes plaintext.
 */
export async function maybeAutoSnapshotLocalFolder(): Promise<void> {
  return withStorageLock(LOCAL_SYNC_LOCK_NAME, async () => {
    try {
      const meta = await getLocalSyncMeta();
      if (!meta.enabled || !meta.autoBackup) return;

      const handle = await getStoredDirectoryHandle();
      if (!handle) return;

      const hasPermission = await verifyDirectoryPermission(handle, false);
      if (!hasPermission) return;

      const vault = await getStoredVault();
      if (!vault.encrypted) return;

      const backup: BackupFileV1 = {
        format: 'authenticator-backup',
        version: 1,
        exportedAt: new Date().toISOString(),
        encrypted: true,
        kdf: vault.kdf,
        iterations: vault.iterations,
        salt: vault.salt,
        iv: vault.iv,
        ciphertext: vault.ciphertext,
      };

      const { filename, writtenAt } = await writeEncryptedSnapshot(handle, backup);
      await setLocalSyncMeta({
        lastBackupAt: writtenAt,
        lastFilename: filename,
        lastError: null,
      });
      await recordVaultBackup(writtenAt);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const current = await getLocalSyncMeta();
      await setLocalSyncMeta({ ...current, lastError: msg });
    }
  });
}
