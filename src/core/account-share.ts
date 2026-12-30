import { base64ToBytes, bytesToBase64, deriveAesKey, randomBytes } from './crypto';
import { sanitizeAccount } from './importers';
import type { Account } from './types';

export const SHARE_DEFAULT_ITERATIONS = 100_000;
export const SHARE_MIN_ITERATIONS = 10_000;
export const SHARE_MAX_ITERATIONS = 2_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

function validateShareIterations(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') {
    return SHARE_DEFAULT_ITERATIONS;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < SHARE_MIN_ITERATIONS || n > SHARE_MAX_ITERATIONS) {
    throw new Error(
      `Invalid PBKDF2 iterations: must be an integer between ${SHARE_MIN_ITERATIONS} and ${SHARE_MAX_ITERATIONS}`,
    );
  }
  return n;
}

export interface EncryptedAccountShare {
  format: 'authenticator-share';
  version: 1;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface SharedAccountPayload {
  version: 1;
  account: Partial<Account>;
  createdAt: number;
}

/**
 * Checks if a string or URI represents an encrypted account share payload.
 */
export function isEncryptedAccountShare(input: string): boolean {
  if (typeof input !== 'string') return false;
  const trimmed = input.trim();
  if (trimmed.startsWith('authshare://')) return true;
  if (trimmed.startsWith('AUTHARE1:')) return true;
  if (trimmed.includes('AUTHENTICATOR ENCRYPTED SHARE')) return true;
  if (trimmed.startsWith('{') && trimmed.includes('"format"') && trimmed.includes('"authenticator-share"')) {
    return true;
  }
  return false;
}

/**
 * Parses an encrypted account share envelope from various formats
 * (URI, snippet, compact token, or JSON).
 */
export function parseShareEnvelope(input: string): EncryptedAccountShare {
  const trimmed = input.trim();

  // 1. Check for BEGIN/END snippet wrapper
  const snippetMatch = trimmed.match(
    /-----BEGIN AUTHENTICATOR ENCRYPTED SHARE-----([\s\S]*?)-----END AUTHENTICATOR ENCRYPTED SHARE-----/,
  );
  const rawBody = snippetMatch ? snippetMatch[1].trim() : trimmed;

  // 2. Check for authshare:// URI scheme
  if (rawBody.startsWith('authshare://')) {
    try {
      const url = new URL(rawBody);
      const s = url.searchParams.get('s') || url.searchParams.get('salt');
      const i = url.searchParams.get('i') || url.searchParams.get('iv');
      const c = url.searchParams.get('c') || url.searchParams.get('ciphertext');
      const iterStr = url.searchParams.get('iter') || url.searchParams.get('iterations');
      const iterations = validateShareIterations(iterStr);

      if (!s || !i || !c) {
        throw new Error('Missing parameters in authshare:// URI');
      }

      return {
        format: 'authenticator-share',
        version: 1,
        kdf: 'PBKDF2-SHA256',
        iterations,
        salt: s,
        iv: i,
        ciphertext: c,
      };
    } catch (err) {
      throw new Error(`Invalid authshare URI: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // 3. Check for compact token format: AUTHARE1:<salt>:<iv>:<iter>:<ciphertext>
  if (rawBody.startsWith('AUTHARE1:')) {
    const parts = rawBody.split(':');
    if (parts.length >= 5) {
      const [, salt, iv, iterStr, ...cipherParts] = parts;
      const ciphertext = cipherParts.join(':');
      return {
        format: 'authenticator-share',
        version: 1,
        kdf: 'PBKDF2-SHA256',
        iterations: validateShareIterations(iterStr),
        salt,
        iv,
        ciphertext,
      };
    }
    throw new Error('Invalid AUTHARE1 token format');
  }

  // 4. Check for JSON envelope format
  if (rawBody.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawBody) as Record<string, unknown>;
      if (parsed.format !== 'authenticator-share' || parsed.version !== 1) {
        throw new Error('Invalid share envelope JSON: unexpected format or version');
      }
      if (!parsed.salt || !parsed.iv || !parsed.ciphertext) {
        throw new Error('Missing cryptographic fields in share envelope JSON');
      }
      return {
        format: 'authenticator-share',
        version: 1,
        kdf: 'PBKDF2-SHA256',
        iterations: validateShareIterations(parsed.iterations),
        salt: String(parsed.salt),
        iv: String(parsed.iv),
        ciphertext: String(parsed.ciphertext),
      };
    } catch (err) {
      throw new Error(`Invalid share envelope JSON: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  throw new Error('Unrecognized encrypted account share format');
}

/**
 * Encrypts an individual account into an authenticated, passphrase-protected share envelope,
 * returning a URI token suitable for QR codes and a formatted chat snippet.
 */
export async function createEncryptedAccountShare(
  account: Account,
  passphrase: string,
  iterations = SHARE_DEFAULT_ITERATIONS,
): Promise<{
  envelope: EncryptedAccountShare;
  token: string;
  snippet: string;
}> {
  const cleanPassphrase = passphrase.trim();
  if (cleanPassphrase.length < 4) {
    throw new Error('Passphrase must be at least 4 characters');
  }
  const validatedIterations = validateShareIterations(iterations);

  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveAesKey(cleanPassphrase, salt, validatedIterations, false);

  const payload: SharedAccountPayload = {
    version: 1,
    account: {
      type: account.type,
      issuer: account.issuer,
      label: account.label,
      secret: account.secret,
      algorithm: account.algorithm,
      digits: account.digits,
      period: account.period,
      counter: account.counter,
      domains: account.domains ? [...account.domains] : [],
      folder: account.folder || '',
      notes: account.notes || '',
      recoveryCodes: account.recoveryCodes ? [...account.recoveryCodes] : [],
    },
    createdAt: Date.now(),
  };

  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource },
    key,
    plaintext,
  );

  const envelope: EncryptedAccountShare = {
    format: 'authenticator-share',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: validatedIterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };

  const token = `authshare://v1?s=${encodeURIComponent(envelope.salt)}&i=${encodeURIComponent(envelope.iv)}&iter=${envelope.iterations}&c=${encodeURIComponent(envelope.ciphertext)}`;

  const snippet = [
    '-----BEGIN AUTHENTICATOR ENCRYPTED SHARE-----',
    token,
    '-----END AUTHENTICATOR ENCRYPTED SHARE-----',
  ].join('\n');

  return { envelope, token, snippet };
}

/**
 * Decrypts an encrypted account share payload using the provided passphrase.
 * Uses AES-256-GCM authentication to reject tampered data or wrong passphrases.
 */
export async function decryptAccountShare(
  input: string,
  passphrase?: string,
): Promise<Account> {
  if (!passphrase || !passphrase.trim()) {
    throw new Error('PASSWORD_REQUIRED');
  }

  const envelope = parseShareEnvelope(input);
  const salt = base64ToBytes(envelope.salt);
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);

  const key = await deriveAesKey(passphrase.trim(), salt, envelope.iterations, false);

  let decryptedBytes: ArrayBuffer;
  try {
    decryptedBytes = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ciphertext as BufferSource,
    );
  } catch {
    throw new Error('Incorrect passphrase or corrupted share payload');
  }

  let payload: SharedAccountPayload;
  try {
    payload = JSON.parse(new TextDecoder().decode(decryptedBytes)) as SharedAccountPayload;
  } catch {
    throw new Error('Corrupted shared account data');
  }

  if (!payload || !payload.account) {
    throw new Error('Invalid shared account data payload');
  }

  const clean = sanitizeAccount(payload.account);
  if (!clean) {
    throw new Error('Decrypted account data is missing a valid 2FA secret');
  }

  return clean;
}
