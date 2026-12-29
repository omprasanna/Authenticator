import { decodeBase32, encodeBase32 } from './base32';
import type { ParsedOtpAccount } from './otpauth';
import type { Account, OtpAlgorithm, OtpType } from './types';

/**
 * Pure TypeScript Protobuf wire-format decoder and encoder for Google Authenticator's
 * `otpauth-migration://offline?data=...` format.
 *
 * Schema:
 * message MigrationPayload {
 *   repeated OtpParameters otp_parameters = 1;
 *   int32 version = 2;
 *   int32 batch_size = 3;
 *   int32 batch_index = 4;
 *   int32 batch_id = 5;
 * }
 * message OtpParameters {
 *   bytes secret = 1;
 *   string name = 2;
 *   string issuer = 3;
 *   enum Algorithm { UNSPECIFIED=0; SHA1=1; SHA256=2; SHA512=3; MD5=4; } algorithm = 4;
 *   enum DigitCount { UNSPECIFIED=0; SIX=1; EIGHT=2; } digits = 5;
 *   enum OtpType { UNSPECIFIED=0; HOTP=1; TOTP=2; } type = 6;
 *   int64 counter = 7;
 * }
 */

function base64ToBytes(b64: string): Uint8Array {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function readVarintBigInt(buf: Uint8Array, pos: number): [bigint, number] {
  let result = 0n;
  let shift = 0n;
  let p = pos;
  let bytesRead = 0;
  while (p < buf.length && bytesRead < 10) {
    const byte = buf[p++];
    bytesRead++;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return [result, p];
    }
    shift += 7n;
  }
  throw new Error('Unexpected end or overflow in protobuf varint');
}

function readVarint(buf: Uint8Array, pos: number): [number, number] {
  const [big, next] = readVarintBigInt(buf, pos);
  return [Number(big & 0x1fffffffffffffn), next];
}

function writeVarint(value: number, out: number[]): void {
  let v = Math.max(0, Math.floor(value));
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v = Math.floor(v / 128);
  }
  out.push(v & 0x7f);
}

function writeTag(fieldNumber: number, wireType: number, out: number[]): void {
  writeVarint((fieldNumber << 3) | wireType, out);
}

function writeBytesField(fieldNumber: number, bytes: Uint8Array, out: number[]): void {
  if (bytes.length === 0) return;
  writeTag(fieldNumber, 2, out);
  writeVarint(bytes.length, out);
  for (let i = 0; i < bytes.length; i++) {
    out.push(bytes[i]);
  }
}

function writeStringField(fieldNumber: number, str: string, out: number[]): void {
  if (!str) return;
  writeBytesField(fieldNumber, new TextEncoder().encode(str), out);
}

function writeVarintField(fieldNumber: number, value: number, out: number[]): void {
  if (value === 0) return;
  writeTag(fieldNumber, 0, out);
  writeVarint(value, out);
}

function skipField(buf: Uint8Array, pos: number, wireType: number): number {
  if (wireType === 0) {
    const [, next] = readVarintBigInt(buf, pos);
    return next;
  }
  if (wireType === 1) return pos + 8;
  if (wireType === 2) {
    const [len, next] = readVarint(buf, pos);
    return next + len;
  }
  if (wireType === 5) return pos + 4;
  throw new Error(`Unsupported protobuf wire type ${wireType}`);
}

function decodeOtpParameters(buf: Uint8Array): ParsedOtpAccount {
  const decoder = new TextDecoder();
  let secretBytes = new Uint8Array(0);
  let name = '';
  let issuer = '';
  let algCode = 1;
  let digitsCode = 1;
  let typeCode = 2;
  let counter = 0;

  let pos = 0;
  while (pos < buf.length) {
    const [tag, afterTag] = readVarint(buf, pos);
    pos = afterTag;
    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x07;

    if (fieldNumber === 1 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      secretBytes = buf.slice(next, next + len);
      pos = next + len;
    } else if (fieldNumber === 2 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      name = decoder.decode(buf.slice(next, next + len));
      pos = next + len;
    } else if (fieldNumber === 3 && wireType === 2) {
      const [len, next] = readVarint(buf, pos);
      issuer = decoder.decode(buf.slice(next, next + len));
      pos = next + len;
    } else if (fieldNumber === 4 && wireType === 0) {
      [algCode, pos] = readVarint(buf, pos);
    } else if (fieldNumber === 5 && wireType === 0) {
      [digitsCode, pos] = readVarint(buf, pos);
    } else if (fieldNumber === 6 && wireType === 0) {
      [typeCode, pos] = readVarint(buf, pos);
    } else if (fieldNumber === 7 && wireType === 0) {
      [counter, pos] = readVarint(buf, pos);
    } else {
      pos = skipField(buf, pos, wireType);
    }
  }

  if (secretBytes.length === 0) {
    throw new Error('Migration account missing secret bytes');
  }

  let parsedIssuer = issuer.trim();
  let label = name.trim();
  const colonIdx = label.indexOf(':');
  if (colonIdx !== -1) {
    const prefix = label.slice(0, colonIdx).trim();
    const rest = label.slice(colonIdx + 1).trim();
    if (!parsedIssuer) parsedIssuer = prefix;
    label = rest || label;
  }

  const algorithm: OtpAlgorithm =
    algCode === 2 ? 'SHA-256' : algCode === 3 ? 'SHA-512' : 'SHA-1';
  const digits = digitsCode === 2 ? 8 : 6;
  const type: OtpType = typeCode === 1 ? 'hotp' : 'totp';

  return {
    type,
    issuer: parsedIssuer || 'Account',
    label: label || parsedIssuer || 'Account',
    secret: encodeBase32(secretBytes),
    algorithm,
    digits,
    period: 30,
    counter,
  };
}

export const DEFAULT_MIGRATION_BATCH_SIZE = 10;
export const MAX_MIGRATION_BATCH_SIZE = 10;
export const DEFAULT_MAX_MIGRATION_URI_LENGTH = 1800;

export interface ParsedGoogleMigrationPayload {
  accounts: ParsedOtpAccount[];
  version: number;
  batchSize: number;
  batchIndex: number;
  batchId: number;
}

export interface BuildGoogleMigrationUriOptions {
  batchSize?: number;
  batchIndex?: number;
  batchId?: number;
}

export interface GoogleMigrationBatch<
  T extends GoogleMigrationExportAccount = GoogleMigrationExportAccount,
> {
  uri: string;
  accounts: T[];
  batchIndex: number;
  batchSize: number;
  batchId: number;
}

function writeSignedVarintField(fieldNumber: number, value: number, out: number[]): void {
  const truncated = Math.trunc(value);
  if (truncated === 0) return;
  if (truncated > 0) {
    writeVarintField(fieldNumber, truncated, out);
    return;
  }
  writeTag(fieldNumber, 0, out);
  let unsigned = BigInt.asUintN(64, BigInt(truncated));
  while (unsigned >= 0x80n) {
    out.push(Number((unsigned & 0x7fn) | 0x80n));
    unsigned >>= 7n;
  }
  out.push(Number(unsigned & 0x7fn));
}

function generateMigrationBatchId(): number {
  const buf = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
    const positive = buf[0] & 0x7fffffff;
    return positive === 0 ? 1 : positive;
  }
  const fallback = Math.floor(Math.random() * 0x7fffffff);
  return fallback === 0 ? 1 : fallback;
}

/**
 * Decodes a Google Authenticator `otpauth-migration://offline?data=...` URI including
 * batch metadata (`version`, `batchSize`, `batchIndex`, signed `batchId`).
 */
export function parseGoogleMigrationPayload(rawUri: string): ParsedGoogleMigrationPayload {
  let url: URL;
  try {
    url = new URL(rawUri.trim());
  } catch {
    throw new Error('Invalid otpauth-migration:// URI');
  }

  if (url.protocol !== 'otpauth-migration:') {
    throw new Error('Not a Google Authenticator migration URI');
  }

  // Standard Base64 can contain a literal "+". URLSearchParams decodes "+" as a
  // space, which would corrupt the payload, so escape it before query parsing.
  const dataParam = new URLSearchParams(url.search.replace(/\+/g, '%2B')).get('data');
  if (!dataParam) {
    throw new Error('Migration URI missing data parameter');
  }

  const bytes = base64ToBytes(dataParam);
  const accounts: ParsedOtpAccount[] = [];
  let version = 1;
  let batchSize = 1;
  let batchIndex = 0;
  let batchId = 0;
  let pos = 0;

  while (pos < bytes.length) {
    const [tag, afterTag] = readVarint(bytes, pos);
    pos = afterTag;
    const fieldNumber = tag >>> 3;
    const wireType = tag & 0x07;

    if (fieldNumber === 1 && wireType === 2) {
      const [len, next] = readVarint(bytes, pos);
      const entryBuf = bytes.slice(next, next + len);
      pos = next + len;
      accounts.push(decodeOtpParameters(entryBuf));
    } else if (fieldNumber === 2 && wireType === 0) {
      [version, pos] = readVarint(bytes, pos);
    } else if (fieldNumber === 3 && wireType === 0) {
      [batchSize, pos] = readVarint(bytes, pos);
    } else if (fieldNumber === 4 && wireType === 0) {
      [batchIndex, pos] = readVarint(bytes, pos);
    } else if (fieldNumber === 5 && wireType === 0) {
      const [big, next] = readVarintBigInt(bytes, pos);
      batchId = Number(BigInt.asIntN(32, big));
      pos = next;
    } else {
      pos = skipField(bytes, pos, wireType);
    }
  }

  if (accounts.length === 0) {
    throw new Error('No accounts found in migration payload');
  }
  return {
    accounts,
    version,
    batchSize: batchSize > 0 ? batchSize : 1,
    batchIndex,
    batchId,
  };
}

/**
 * Decodes a Google Authenticator `otpauth-migration://offline?data=...` URI into accounts.
 */
export function parseGoogleMigrationUri(rawUri: string): ParsedOtpAccount[] {
  return parseGoogleMigrationPayload(rawUri).accounts;
}

export type GoogleMigrationExportAccount = Pick<
  Account,
  'type' | 'issuer' | 'label' | 'secret' | 'algorithm' | 'digits' | 'counter'
> & {
  period?: number;
};

export interface IncompatibleMigrationEntry<T> {
  account: T;
  reasons: string[];
}

/**
 * Returns human-readable incompatibility reasons for accounts that Google Authenticator's
 * `otpauth-migration://` protobuf schema cannot faithfully represent.
 */
export function getGoogleMigrationIncompatibilityReasons(
  account: Pick<Account, 'type' | 'digits'> & { period?: number },
): string[] {
  const reasons: string[] = [];
  if (account.type === 'steam') {
    reasons.push('Steam Guard tokens are not supported by Google Authenticator migration');
    return reasons;
  }
  if (account.type === 'battlenet') {
    reasons.push('Battle.net tokens are not supported by Google Authenticator migration');
    return reasons;
  }
  if (account.type === 'yandex') {
    reasons.push('Yandex tokens are not supported by Google Authenticator migration');
    return reasons;
  }
  const period = account.period ?? 30;
  if (account.type === 'totp' && period !== 30) {
    reasons.push(`custom ${period}s period (only 30s is supported)`);
  }
  if (account.digits !== 6 && account.digits !== 8) {
    reasons.push(`${account.digits} digits (only 6 or 8 digits are supported)`);
  }
  return reasons;
}

/**
 * Splits accounts into those that can be losslessly exported via Google Authenticator
 * migration QR vs those requiring Encrypted JSON Backup or standard otpauth:// export.
 */
export function partitionGoogleMigrationAccounts<T extends GoogleMigrationExportAccount>(
  accounts: T[],
): { compatible: T[]; incompatible: IncompatibleMigrationEntry<T>[] } {
  const compatible: T[] = [];
  const incompatible: IncompatibleMigrationEntry<T>[] = [];

  for (const account of accounts) {
    const reasons = getGoogleMigrationIncompatibilityReasons(account);
    if (reasons.length > 0) {
      incompatible.push({ account, reasons });
    } else {
      compatible.push(account);
    }
  }

  return { compatible, incompatible };
}

/**
 * Encodes accounts into a Google Authenticator compatible `otpauth-migration://offline?data=...` URI.
 * Throws if any account has settings that the migration protobuf format cannot represent faithfully.
 */
export function buildGoogleMigrationUri(
  accounts: GoogleMigrationExportAccount[],
  options?: BuildGoogleMigrationUriOptions,
): string {
  if (accounts.length === 0) {
    throw new Error('At least one account is required to build a migration URI');
  }

  const batchSize = options?.batchSize ?? 1;
  const batchIndex = options?.batchIndex ?? 0;
  const rawBatchId = options?.batchId ?? 0;
  const batchId = Number.isFinite(rawBatchId) ? Math.trunc(rawBatchId) | 0 : 0;

  if (!Number.isInteger(batchSize) || batchSize < 1) {
    throw new Error('batchSize must be a positive integer');
  }
  if (!Number.isInteger(batchIndex) || batchIndex < 0 || batchIndex >= batchSize) {
    throw new Error('batchIndex must be an integer between 0 and batchSize - 1');
  }

  const { incompatible } = partitionGoogleMigrationAccounts(accounts);
  if (incompatible.length > 0) {
    const details = incompatible
      .map(({ account, reasons }) => `${account.issuer} (${reasons.join(', ')})`)
      .join('; ');
    throw new Error(
      `Cannot export incompatible account(s) via Google Migration QR: ${details}. Use Encrypted Backup (.authbackup.json) or otpauth:// export instead.`,
    );
  }

  const payloadBytes: number[] = [];

  for (const acc of accounts) {
    const entry: number[] = [];
    const secretBytes = decodeBase32(acc.secret);
    writeBytesField(1, secretBytes, entry);

    const displayName =
      acc.issuer && acc.label && acc.label !== acc.issuer
        ? `${acc.issuer}:${acc.label}`
        : acc.label || acc.issuer;
    writeStringField(2, displayName, entry);
    writeStringField(3, acc.issuer, entry);

    const algCode = acc.algorithm === 'SHA-256' ? 2 : acc.algorithm === 'SHA-512' ? 3 : 1;
    writeVarintField(4, algCode, entry);

    const digitsCode = acc.digits === 8 ? 2 : 1;
    writeVarintField(5, digitsCode, entry);

    const typeCode = acc.type === 'hotp' ? 1 : 2;
    writeVarintField(6, typeCode, entry);

    if (acc.type === 'hotp' && acc.counter > 0) {
      writeVarintField(7, acc.counter, entry);
    }

    writeBytesField(1, new Uint8Array(entry), payloadBytes);
  }

  writeVarintField(2, 1, payloadBytes);
  writeVarintField(3, batchSize, payloadBytes);
  writeVarintField(4, batchIndex, payloadBytes);
  if (batchId !== 0) {
    writeSignedVarintField(5, batchId, payloadBytes);
  }

  const b64 = bytesToBase64(new Uint8Array(payloadBytes));
  return `otpauth-migration://offline?data=${encodeURIComponent(b64)}`;
}

/**
 * Splits compatible accounts into sequential `otpauth-migration://` QR batches
 * sharing a single `batchId` so mobile authenticators can import large vaults.
 */
export function buildGoogleMigrationBatches<T extends GoogleMigrationExportAccount>(
  accounts: T[],
  options?: { maxPerBatch?: number; batchId?: number; maxUriLength?: number },
): { batches: GoogleMigrationBatch<T>[]; incompatible: IncompatibleMigrationEntry<T>[] } {
  const { compatible, incompatible } = partitionGoogleMigrationAccounts(accounts);
  if (compatible.length === 0) {
    return { batches: [], incompatible };
  }

  const rawMax = options?.maxPerBatch ?? DEFAULT_MIGRATION_BATCH_SIZE;
  const perBatch = Number.isFinite(rawMax)
    ? Math.max(1, Math.min(MAX_MIGRATION_BATCH_SIZE, Math.trunc(rawMax)))
    : DEFAULT_MIGRATION_BATCH_SIZE;

  const normalizedBatchId =
    typeof options?.batchId === 'number' && Number.isFinite(options.batchId)
      ? Math.trunc(options.batchId) | 0
      : 0;
  const batchId = normalizedBatchId !== 0 ? normalizedBatchId : generateMigrationBatchId();

  const rawMaxUriLen = options?.maxUriLength ?? DEFAULT_MAX_MIGRATION_URI_LENGTH;
  const maxUriLength =
    Number.isFinite(rawMaxUriLen) && rawMaxUriLen > 0
      ? Math.trunc(rawMaxUriLen)
      : DEFAULT_MAX_MIGRATION_URI_LENGTH;

  const chunks: T[][] = [];
  let current: T[] = [];
  for (const acc of compatible) {
    if (current.length === 0) {
      current.push(acc);
      continue;
    }
    if (current.length >= perBatch) {
      chunks.push(current);
      current = [acc];
      continue;
    }
    const candidate = [...current, acc];
    const probeUri = buildGoogleMigrationUri(candidate, {
      batchSize: compatible.length,
      batchIndex: chunks.length,
      batchId,
    });
    if (probeUri.length > maxUriLength) {
      chunks.push(current);
      current = [acc];
    } else {
      current = candidate;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }

  const batchSize = chunks.length;
  const batches: GoogleMigrationBatch<T>[] = chunks.map((chunk, batchIndex) => ({
    uri: buildGoogleMigrationUri(chunk, { batchSize, batchIndex, batchId }),
    accounts: chunk,
    batchIndex,
    batchSize,
    batchId,
  }));

  return { batches, incompatible };
}
