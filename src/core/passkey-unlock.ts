import { base64ToBytes, bytesToBase64, randomBytes } from './crypto';
import type { PasskeyUnlockConfig } from './types';

export const PASSKEY_UNLOCK_KEY = 'authenticator_passkey_unlock_v1';
export const PRF_SALT_BYTES = 32;
export const HKDF_SALT_BYTES = 16;
export const WRAP_IV_BYTES = 12;

const HKDF_INFO = new TextEncoder().encode('authenticator-webauthn-prf-vault-key-v1');

function getSubtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API is unavailable');
  }
  return globalThis.crypto.subtle;
}

export function isValidPasskeyUnlockConfig(raw: unknown): raw is PasskeyUnlockConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return false;
  for (const field of ['credentialId', 'prfSalt', 'hkdfSalt', 'iv', 'wrappedKey', 'label'] as const) {
    if (typeof obj[field] !== 'string' || obj[field].trim().length === 0) {
      return false;
    }
  }
  if (typeof obj.createdAt !== 'number' || !Number.isFinite(obj.createdAt) || obj.createdAt <= 0) {
    return false;
  }
  if (
    obj.transports !== undefined &&
    (!Array.isArray(obj.transports) || obj.transports.some((t) => typeof t !== 'string'))
  ) {
    return false;
  }
  return true;
}

/**
 * Derives an AES-256-GCM key-wrapping key from WebAuthn PRF output using HKDF-SHA256.
 */
export async function derivePrfWrapKey(
  prfOutput: Uint8Array,
  hkdfSalt: Uint8Array,
): Promise<CryptoKey> {
  if (prfOutput.byteLength < 16) {
    throw new Error('Authenticator returned an invalid PRF secret.');
  }
  const subtle = getSubtle();
  const baseKey = await subtle.importKey(
    'raw',
    prfOutput as BufferSource,
    'HKDF',
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: hkdfSalt as BufferSource,
      info: HKDF_INFO as BufferSource,
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * Wraps the active extractable vault AES-256-GCM key with a key derived from WebAuthn PRF output.
 */
export async function wrapVaultKeyWithPrf(
  vaultKey: CryptoKey,
  prfOutput: Uint8Array,
  metadata: {
    credentialId: Uint8Array;
    prfSalt: Uint8Array;
    label?: string;
    transports?: string[];
    now?: number;
  },
): Promise<PasskeyUnlockConfig> {
  const subtle = getSubtle();
  const rawVaultKey = new Uint8Array(await subtle.exportKey('raw', vaultKey));
  const hkdfSalt = randomBytes(HKDF_SALT_BYTES);
  const iv = randomBytes(WRAP_IV_BYTES);
  let wrapped: Uint8Array;
  try {
    const wrapKey = await derivePrfWrapKey(prfOutput, hkdfSalt);
    wrapped = new Uint8Array(
      await subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, wrapKey, rawVaultKey),
    );
  } finally {
    rawVaultKey.fill(0);
  }

  const cleanTransports = metadata.transports?.filter((t) => typeof t === 'string' && t.trim());
  return {
    version: 1,
    credentialId: bytesToBase64(metadata.credentialId),
    prfSalt: bytesToBase64(metadata.prfSalt),
    hkdfSalt: bytesToBase64(hkdfSalt),
    iv: bytesToBase64(iv),
    wrappedKey: bytesToBase64(wrapped),
    label: metadata.label?.trim() || 'Passkey / Biometrics',
    createdAt: metadata.now ?? Date.now(),
    ...(cleanTransports && cleanTransports.length > 0 ? { transports: cleanTransports } : {}),
  };
}

/**
 * Unwraps the stored vault AES-256-GCM key (extractable so it can be cached in storage.session).
 */
export async function unwrapVaultKeyWithPrf(
  config: PasskeyUnlockConfig,
  prfOutput: Uint8Array,
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const hkdfSalt = base64ToBytes(config.hkdfSalt);
  const iv = base64ToBytes(config.iv);
  const wrappedKey = base64ToBytes(config.wrappedKey);
  const wrapKey = await derivePrfWrapKey(prfOutput, hkdfSalt);

  try {
    const rawVaultKey = new Uint8Array(
      await subtle.decrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        wrapKey,
        wrappedKey as BufferSource,
      ),
    );
    try {
      return await subtle.importKey(
        'raw',
        rawVaultKey as BufferSource,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt'],
      );
    } finally {
      rawVaultKey.fill(0);
    }
  } catch {
    throw new Error(
      'Could not unwrap vault key with this passkey. Unlock with your master passphrase and re-enable Passkey Unlock.',
    );
  }
}

export function formatWebAuthnError(err: unknown): string {
  const name =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name ?? '')
      : '';
  const message = err instanceof Error ? err.message : String(err ?? '');

  switch (name) {
    case 'NotAllowedError':
      return 'Passkey prompt was cancelled or timed out. If the popup closed automatically, use "Unlock in full tab".';
    case 'InvalidStateError':
      return 'A matching passkey credential already exists on this authenticator.';
    case 'SecurityError':
      return 'Passkey unlock is blocked by browser security policy on this origin.';
    case 'NotSupportedError':
      return 'This browser or authenticator does not support WebAuthn PRF.';
    case 'AbortError':
      return 'Passkey request was aborted.';
    default:
      return message || 'Passkey verification failed.';
  }
}
