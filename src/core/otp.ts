import { decodeBase32 } from './base32';
import type { Account, OtpAlgorithm } from './types';
import { applyTimeOffset } from './vault-health';

const STEAM_ALPHABET = '23456789BCDFGHJKMNPQRTVWXY';

function getSubtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API is unavailable in this context');
  }
  return globalThis.crypto.subtle;
}

function counterToBytes(counter: number): Uint8Array {
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  const hi = Math.floor(counter / 0x100000000);
  const lo = counter >>> 0;
  view.setUint32(0, hi, false);
  view.setUint32(4, lo, false);
  return new Uint8Array(buf);
}

async function computeHmac(
  secretBytes: Uint8Array,
  counter: number,
  algorithm: OtpAlgorithm,
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const key = await subtle.importKey(
    'raw',
    secretBytes as BufferSource,
    { name: 'HMAC', hash: { name: algorithm } },
    false,
    ['sign'],
  );
  const msg = counterToBytes(counter);
  const sig = await subtle.sign('HMAC', key, msg as BufferSource);
  return new Uint8Array(sig);
}

function dynamicTruncate(hmac: Uint8Array): number {
  const offset = hmac[hmac.length - 1] & 0x0f;
  return (
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff)
  );
}

/**
 * Generates an RFC 4226 HOTP token for a given counter.
 */
export async function generateHOTP(
  secretBase32: string,
  counter: number,
  digits = 6,
  algorithm: OtpAlgorithm = 'SHA-1',
): Promise<string> {
  const secretBytes = decodeBase32(secretBase32);
  const hmac = await computeHmac(secretBytes, counter, algorithm);
  const binCode = dynamicTruncate(hmac);
  const mod = 10 ** digits;
  return (binCode % mod).toString().padStart(digits, '0');
}

/**
 * Generates an RFC 6238 TOTP token for a given Unix timestamp in milliseconds.
 */
export async function generateTOTP(
  secretBase32: string,
  options: {
    timestampMs?: number;
    period?: number;
    digits?: number;
    algorithm?: OtpAlgorithm;
  } = {},
): Promise<string> {
  const timestampMs = options.timestampMs ?? Date.now();
  const period = options.period ?? 30;
  const digits = options.digits ?? 6;
  const algorithm = options.algorithm ?? 'SHA-1';
  const counter = Math.floor(timestampMs / 1000 / period);
  return generateHOTP(secretBase32, counter, digits, algorithm);
}

/**
 * Generates a 5-character Steam Guard code (SHA-1, 30s period, custom 26-char alphabet).
 */
export async function generateSteamCode(
  secretBase32: string,
  timestampMs = Date.now(),
  period = 30,
): Promise<string> {
  const secretBytes = decodeBase32(secretBase32);
  const counter = Math.floor(timestampMs / 1000 / period);
  const hmac = await computeHmac(secretBytes, counter, 'SHA-1');
  let fullCode = dynamicTruncate(hmac);

  let code = '';
  for (let i = 0; i < 5; i++) {
    code += STEAM_ALPHABET[fullCode % STEAM_ALPHABET.length];
    fullCode = Math.floor(fullCode / STEAM_ALPHABET.length);
  }
  return code;
}

export interface GeneratedCodeInfo {
  code: string;
  nextCode?: string;
  remainingSeconds: number;
  period: number;
  progress: number;
}

/**
 * Generates the current (and optional next) code for any Account.
 */
export async function generateAccountCode(
  account: Account,
  timestampMs = Date.now(),
  includeNext = false,
  timeOffsetSeconds = 0,
): Promise<GeneratedCodeInfo> {
  if (account.type === 'hotp') {
    const code = await generateHOTP(
      account.secret,
      account.counter,
      account.digits,
      account.algorithm,
    );
    return {
      code,
      remainingSeconds: 0,
      period: 0,
      progress: 1,
    };
  }

  const effectiveMs = applyTimeOffset(timestampMs, timeOffsetSeconds);
  const period = account.period > 0 ? account.period : 30;
  const epochSec = effectiveMs / 1000;
  const elapsed = epochSec % period;
  const remainingSeconds = Math.ceil(period - elapsed);
  const progress = Math.max(0, Math.min(1, (period - elapsed) / period));

  if (account.type === 'steam') {
    const code = await generateSteamCode(account.secret, effectiveMs, period);
    const nextCode = includeNext
      ? await generateSteamCode(account.secret, effectiveMs + period * 1000, period)
      : undefined;
    return { code, nextCode, remainingSeconds, period, progress };
  }

  const code = await generateTOTP(account.secret, {
    timestampMs: effectiveMs,
    period,
    digits: account.digits,
    algorithm: account.algorithm,
  });
  const nextCode = includeNext
    ? await generateTOTP(account.secret, {
        timestampMs: effectiveMs + period * 1000,
        period,
        digits: account.digits,
        algorithm: account.algorithm,
      })
    : undefined;

  return { code, nextCode, remainingSeconds, period, progress };
}

/**
 * Formats OTP digits for visual readability (e.g., "482 910" or "1234 5678").
 */
export function formatOtpDisplay(code: string, type: Account['type']): string {
  if (type === 'steam' || code.length <= 5) return code;
  if (code.length === 6) return `${code.slice(0, 3)} ${code.slice(3)}`;
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`;
  return code;
}

/**
 * Masks OTP digits for Privacy Mode (e.g., "••• •••" or "•••••").
 */
export function formatMaskedOtpDisplay(code: string, type: Account['type']): string {
  return formatOtpDisplay(code, type).replace(/\S/g, '•');
}

export const SMART_ROLLOVER_THRESHOLD_SECONDS = 3;

/**
 * Determines whether a code should rollover to the next window.
 * Strictly ignores HOTP accounts (counter-based).
 */
export function shouldRolloverCode(
  account: Account,
  remainingSeconds: number,
  smartExpiryRollover: boolean,
): boolean {
  if (!smartExpiryRollover) return false;
  if (account.type === 'hotp') return false;
  return remainingSeconds < SMART_ROLLOVER_THRESHOLD_SECONDS;
}

/**
 * Returns the effective code for copying or autofilling, applying smart rollover if active.
 */
export async function getEffectiveAccountCode(
  account: Account,
  options: {
    timestampMs?: number;
    timeOffsetSeconds?: number;
    smartExpiryRollover?: boolean;
    forceNext?: boolean;
  } = {},
): Promise<{ code: string; isRollover: boolean; remainingSeconds: number }> {
  const timestampMs = options.timestampMs ?? Date.now();
  const timeOffsetSeconds = options.timeOffsetSeconds ?? 0;
  const smartExpiryRollover = options.smartExpiryRollover ?? false;

  const info = await generateAccountCode(account, timestampMs, true, timeOffsetSeconds);

  if (account.type === 'hotp') {
    return { code: info.code, isRollover: false, remainingSeconds: 0 };
  }

  const rollover =
    options.forceNext ||
    shouldRolloverCode(account, info.remainingSeconds, smartExpiryRollover);

  if (rollover && info.nextCode) {
    return {
      code: info.nextCode,
      isRollover: true,
      remainingSeconds: info.remainingSeconds + info.period,
    };
  }

  return {
    code: info.code,
    isRollover: false,
    remainingSeconds: info.remainingSeconds,
  };
}

