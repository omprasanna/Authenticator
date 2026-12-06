import type {
  Account,
  BackupFileV1,
  EncryptedVaultEnvelope,
  VaultPayload,
} from './types';

export const PBKDF2_ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function getCrypto(): Crypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API is unavailable');
  }
  return globalThis.crypto;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  getCrypto().getRandomValues(buf);
  return buf;
}

export async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS,
  extractable = true,
): Promise<CryptoKey> {
  const subtle = getCrypto().subtle;
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt'],
  );
}

export async function exportSessionKey(key: CryptoKey): Promise<JsonWebKey> {
  return getCrypto().subtle.exportKey('jwk', key);
}

export async function importSessionKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return getCrypto().subtle.importKey(
    'jwk',
    jwk,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

export async function encryptVaultWithKey(
  payload: VaultPayload,
  key: CryptoKey,
  saltBase64: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<EncryptedVaultEnvelope> {
  const subtle = getCrypto().subtle;
  const iv = randomBytes(IV_BYTES);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext,
  );

  return {
    version: 1,
    encrypted: true,
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: saltBase64,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

export async function encryptVaultWithPassphrase(
  payload: VaultPayload,
  passphrase: string,
  iterations = PBKDF2_ITERATIONS,
): Promise<{ envelope: EncryptedVaultEnvelope; key: CryptoKey }> {
  const salt = randomBytes(SALT_BYTES);
  const key = await deriveAesKey(passphrase, salt, iterations, true);
  const envelope = await encryptVaultWithKey(payload, key, bytesToBase64(salt), iterations);
  return { envelope, key };
}

export async function decryptVaultWithKey(
  envelope: EncryptedVaultEnvelope,
  key: CryptoKey,
): Promise<VaultPayload> {
  const subtle = getCrypto().subtle;
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  try {
    const decrypted = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as VaultPayload;
    if (!parsed || !Array.isArray(parsed.accounts)) {
      throw new Error('Corrupted vault payload');
    }
    return parsed;
  } catch {
    throw new Error('Incorrect passphrase or corrupted vault data');
  }
}

export async function decryptVaultWithPassphrase(
  envelope: EncryptedVaultEnvelope,
  passphrase: string,
): Promise<{ payload: VaultPayload; key: CryptoKey }> {
  const salt = base64ToBytes(envelope.salt);
  const key = await deriveAesKey(passphrase, salt, envelope.iterations, true);
  const payload = await decryptVaultWithKey(envelope, key);
  return { payload, key };
}

/**
 * Creates a downloadable backup JSON object (optionally encrypted with a password).
 */
export async function createBackupFile(
  accounts: Account[],
  password?: string,
): Promise<BackupFileV1> {
  const exportedAt = new Date().toISOString();
  if (!password) {
    return {
      format: 'authenticator-backup',
      version: 1,
      exportedAt,
      encrypted: false,
      accounts,
    };
  }

  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveAesKey(password, salt, PBKDF2_ITERATIONS, false);
  const plaintext = new TextEncoder().encode(JSON.stringify({ accounts }));
  const encrypted = await getCrypto().subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext,
  );

  return {
    format: 'authenticator-backup',
    version: 1,
    exportedAt,
    encrypted: true,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

/**
 * Decrypts or reads accounts from a BackupFileV1 object.
 */
export async function readBackupFile(
  backup: BackupFileV1,
  password?: string,
): Promise<Account[]> {
  if (backup.format !== 'authenticator-backup' || backup.version !== 1) {
    throw new Error('Unrecognized backup file format');
  }

  if (!backup.encrypted) {
    if (!Array.isArray(backup.accounts)) {
      throw new Error('Backup file contains no accounts array');
    }
    return backup.accounts;
  }

  if (!password) {
    throw new Error('PASSWORD_REQUIRED');
  }
  if (!backup.salt || !backup.iv || !backup.ciphertext) {
    throw new Error('Encrypted backup is missing cryptographic metadata');
  }

  const salt = base64ToBytes(backup.salt);
  const iv = base64ToBytes(backup.iv);
  const ciphertext = base64ToBytes(backup.ciphertext);
  const key = await deriveAesKey(password, salt, backup.iterations ?? PBKDF2_ITERATIONS, false);

  try {
    const decrypted = await getCrypto().subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as { accounts?: Account[] };
    if (!Array.isArray(parsed.accounts)) {
      throw new Error('Decrypted backup is invalid');
    }
    return parsed.accounts;
  } catch {
    throw new Error('Incorrect backup password or corrupted file');
  }
}
