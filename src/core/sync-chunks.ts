import type {
  EncryptedVaultEnvelope,
  SyncEnvelopeMeta,
  SyncStatus,
} from './types';

export const SYNC_META_KEY = 'authenticator_sync_meta_v1';
export const SYNC_CHUNK_PREFIX = 'authenticator_sync_c_';
/** Safe chunk size (UTF-8 bytes) leaving >1 KB headroom under the 8,192-byte per-item sync limit */
export const SYNC_CHUNK_SIZE = 7000;
/** Safe total budget leaving headroom under the 102,400-byte total storage.sync limit */
export const SYNC_MAX_TOTAL_BYTES = 96_000;
/** Upper bound on chunk count well above the 100 KB sync quota */
export const SYNC_MAX_CHUNKS = 32;

export function isSyncStorageKey(key: string): boolean {
  return key === SYNC_META_KEY || key.startsWith(SYNC_CHUNK_PREFIX);
}

export const DEFAULT_SYNC_STATUS: SyncStatus = {
  lastSyncedAt: null,
  lastRevisionId: null,
  lastError: null,
  bytesUsed: 0,
};

const utf8Encoder = new TextEncoder();

export function syncChunkKey(index: number): string {
  return `${SYNC_CHUNK_PREFIX}${index}`;
}

export function getAllSyncKeys(chunkCount: number): string[] {
  const keys = [SYNC_META_KEY];
  const count = Math.max(0, Math.floor(chunkCount));
  for (let i = 0; i < count; i++) {
    keys.push(syncChunkKey(i));
  }
  return keys;
}

export function getObsoleteSyncChunkKeys(
  previousChunkCount: number,
  nextChunkCount: number,
): string[] {
  const obsolete: string[] = [];
  for (let i = Math.max(0, nextChunkCount); i < previousChunkCount; i++) {
    obsolete.push(syncChunkKey(i));
  }
  return obsolete;
}

/**
 * Estimates storage.sync byte usage matching Chromium/Firefox accounting:
 * UTF-8 bytes of each key plus its JSON-serialized value.
 */
export function estimateSyncItemsBytes(items: Record<string, unknown>): number {
  let total = 0;
  for (const [key, value] of Object.entries(items)) {
    total += utf8Encoder.encode(key).length;
    total += utf8Encoder.encode(JSON.stringify(value)).length;
  }
  return total;
}

/**
 * Validates basic SyncEnvelopeMeta shape read from untrusted/remote storage.sync.
 */
export function isValidSyncMeta(raw: unknown): raw is SyncEnvelopeMeta {
  if (!raw || typeof raw !== 'object') return false;
  const meta = raw as Record<string, unknown>;
  return (
    meta.version === 1 &&
    meta.kdf === 'PBKDF2-SHA256' &&
    typeof meta.updatedAt === 'number' &&
    Number.isFinite(meta.updatedAt) &&
    typeof meta.revisionId === 'string' &&
    meta.revisionId.length > 0 &&
    typeof meta.iterations === 'number' &&
    Number.isFinite(meta.iterations) &&
    meta.iterations > 0 &&
    typeof meta.salt === 'string' &&
    meta.salt.length > 0 &&
    typeof meta.iv === 'string' &&
    meta.iv.length > 0 &&
    typeof meta.chunkCount === 'number' &&
    Number.isInteger(meta.chunkCount) &&
    meta.chunkCount >= 1 &&
    meta.chunkCount <= SYNC_MAX_CHUNKS &&
    typeof meta.ciphertextLength === 'number' &&
    Number.isInteger(meta.ciphertextLength) &&
    meta.ciphertextLength >= 0
  );
}

/**
 * Splits an AES-256-GCM encrypted vault envelope into storage.sync-safe chunks.
 * Strictly refuses unencrypted payloads.
 */
export function packEncryptedVaultForSync(
  envelope: EncryptedVaultEnvelope,
  options?: { updatedAt?: number; revisionId?: string },
): { items: Record<string, unknown>; meta: SyncEnvelopeMeta; bytesUsed: number } {
  if (!envelope || envelope.encrypted !== true) {
    throw new Error('Enable vault encryption before using browser sync.');
  }

  const ciphertext = envelope.ciphertext;
  const chunks: string[] = [];
  if (ciphertext.length === 0) {
    chunks.push('');
  } else {
    for (let i = 0; i < ciphertext.length; i += SYNC_CHUNK_SIZE) {
      chunks.push(ciphertext.slice(i, i + SYNC_CHUNK_SIZE));
    }
  }

  const meta: SyncEnvelopeMeta = {
    version: 1,
    updatedAt: options?.updatedAt ?? Date.now(),
    revisionId: options?.revisionId ?? crypto.randomUUID(),
    kdf: envelope.kdf,
    iterations: envelope.iterations,
    salt: envelope.salt,
    iv: envelope.iv,
    chunkCount: chunks.length,
    ciphertextLength: ciphertext.length,
  };

  const items: Record<string, unknown> = {
    [SYNC_META_KEY]: meta,
  };
  for (let i = 0; i < chunks.length; i++) {
    items[syncChunkKey(i)] = chunks[i];
  }

  const bytesUsed = estimateSyncItemsBytes(items);
  if (bytesUsed > SYNC_MAX_TOTAL_BYTES) {
    throw new Error(
      'Vault is too large for browser sync (100 KB limit). Use encrypted file backups instead.',
    );
  }

  return { items, meta, bytesUsed };
}

/**
 * Reassembles an encrypted vault envelope from storage.sync items.
 * Returns null if metadata is invalid or any chunk is missing/truncated (torn sync).
 */
export function unpackEncryptedVaultFromSync(
  raw: Record<string, unknown>,
): { envelope: EncryptedVaultEnvelope; meta: SyncEnvelopeMeta } | null {
  const meta = raw[SYNC_META_KEY];
  if (!isValidSyncMeta(meta)) {
    return null;
  }

  let ciphertext = '';
  for (let i = 0; i < meta.chunkCount; i++) {
    const chunk = raw[syncChunkKey(i)];
    if (typeof chunk !== 'string') {
      return null;
    }
    ciphertext += chunk;
  }

  if (ciphertext.length !== meta.ciphertextLength) {
    return null;
  }

  const envelope: EncryptedVaultEnvelope = {
    version: 1,
    encrypted: true,
    kdf: meta.kdf,
    iterations: meta.iterations,
    salt: meta.salt,
    iv: meta.iv,
    ciphertext,
  };

  return { envelope, meta };
}
