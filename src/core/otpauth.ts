import { isValidBase32, normalizeBase32 } from './base32';
import type { Account, OtpAlgorithm, OtpType } from './types';

export interface ParsedOtpAccount {
  type: OtpType;
  issuer: string;
  label: string;
  secret: string;
  algorithm: OtpAlgorithm;
  digits: number;
  period: number;
  counter: number;
}

function normalizeAlgorithm(raw: string | null): OtpAlgorithm {
  const upper = (raw ?? 'SHA1').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (upper === 'SHA256') return 'SHA-256';
  if (upper === 'SHA512') return 'SHA-512';
  return 'SHA-1';
}

function algorithmToUriParam(alg: OtpAlgorithm): string {
  if (alg === 'SHA-256') return 'SHA256';
  if (alg === 'SHA-512') return 'SHA512';
  return 'SHA1';
}

/**
 * Parses an otpauth://totp/... or otpauth://hotp/... URI into structured account fields.
 */
export function parseOtpAuthUri(rawUri: string): ParsedOtpAccount {
  const trimmed = rawUri.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error('Invalid otpauth:// URI format');
  }

  if (url.protocol !== 'otpauth:' && url.protocol !== 'yaotp:') {
    throw new Error(`Unsupported URI scheme "${url.protocol}" (expected otpauth: or yaotp:)`);
  }

  const hostType = url.hostname.toLowerCase();
  let type: OtpType;
  if (url.protocol === 'yaotp:' || hostType === 'yandex') {
    type = 'yandex';
  } else if (hostType === 'totp') {
    type = 'totp';
  } else if (hostType === 'hotp') {
    type = 'hotp';
  } else if (hostType === 'steam') {
    type = 'steam';
  } else if (hostType === 'battlenet' || hostType === 'battle') {
    type = 'battlenet';
  } else {
    throw new Error(`Unsupported OTP type "${hostType}"`);
  }

  const secretRaw = url.searchParams.get('secret') ?? '';
  const secret = normalizeBase32(secretRaw);
  if (!isValidBase32(secret)) {
    throw new Error('Missing or invalid Base32 secret in otpauth:// URI');
  }

  const rawPath = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  let pathIssuer = '';
  let label = rawPath;

  const colonIdx = rawPath.indexOf(':');
  if (colonIdx !== -1) {
    pathIssuer = rawPath.slice(0, colonIdx).trim();
    label = rawPath.slice(colonIdx + 1).trim();
  }

  const paramIssuer = (url.searchParams.get('issuer') ?? '').trim();
  const issuer = paramIssuer || pathIssuer || (type === 'battlenet' ? 'Battle.net' : type === 'yandex' ? 'Yandex' : 'Account');

  // Detect Steam Guard, Battle.net, and Yandex tokens
  const encoder = (url.searchParams.get('encoder') ?? '').toLowerCase();
  const issuerLower = issuer.toLowerCase();
  if (
    encoder === 'steam' ||
    (type === 'totp' && issuerLower === 'steam' && url.searchParams.get('digits') === '5')
  ) {
    type = 'steam';
  } else if (
    encoder === 'battlenet' ||
    encoder === 'battle' ||
    (type === 'totp' &&
      (issuerLower === 'battle.net' || issuerLower === 'blizzard' || issuerLower === 'battlenet'))
  ) {
    type = 'battlenet';
  } else if (
    encoder === 'yandex' ||
    url.protocol === 'yaotp:' ||
    (type === 'totp' && (issuerLower === 'yandex' || issuerLower === 'яндекс'))
  ) {
    type = 'yandex';
  }

  const algorithm = normalizeAlgorithm(url.searchParams.get('algorithm'));

  const digitsParam = parseInt(url.searchParams.get('digits') ?? '', 10);
  const defaultDigits =
    type === 'steam' ? 5 : type === 'battlenet' || type === 'yandex' ? 8 : 6;
  const digits =
    type === 'steam'
      ? 5
      : Number.isFinite(digitsParam) && digitsParam >= 4 && digitsParam <= 10
        ? digitsParam
        : defaultDigits;

  const periodParam = parseInt(url.searchParams.get('period') ?? '', 10);
  const period =
    Number.isFinite(periodParam) && periodParam >= 5 && periodParam <= 300
      ? periodParam
      : 30;

  const counterParam = parseInt(url.searchParams.get('counter') ?? '', 10);
  const counter = Number.isFinite(counterParam) && counterParam >= 0 ? counterParam : 0;

  return {
    type,
    issuer,
    label: label || issuer,
    secret,
    algorithm,
    digits,
    period,
    counter,
  };
}

/**
 * Serializes an Account back into a standard otpauth:// URI (for QR display or export).
 */
export function buildOtpAuthUri(account: Pick<Account, 'type' | 'issuer' | 'label' | 'secret' | 'algorithm' | 'digits' | 'period' | 'counter'>): string {
  const uriType = account.type === 'hotp' ? 'hotp' : 'totp';
  const issuer = account.issuer.trim();
  const label = account.label.trim();
  const pathPart = issuer && label && label !== issuer
    ? `${encodeURIComponent(issuer)}:${encodeURIComponent(label)}`
    : encodeURIComponent(label || issuer || 'Account');

  const params = new URLSearchParams();
  params.set('secret', normalizeBase32(account.secret));
  if (issuer) params.set('issuer', issuer);
  if (account.algorithm !== 'SHA-1') {
    params.set('algorithm', algorithmToUriParam(account.algorithm));
  }
  if (account.type === 'steam') {
    params.set('digits', '5');
    params.set('encoder', 'steam');
  } else if (account.type === 'battlenet') {
    params.set('digits', String(account.digits || 8));
    params.set('encoder', 'battlenet');
  } else if (account.type === 'yandex') {
    params.set('digits', String(account.digits || 8));
    params.set('encoder', 'yandex');
  } else if (account.digits !== 6) {
    params.set('digits', String(account.digits));
  }
  if (account.type === 'hotp') {
    params.set('counter', String(account.counter));
  } else if (account.period !== 30) {
    params.set('period', String(account.period));
  }

  return `otpauth://${uriType}/${pathPart}?${params.toString()}`;
}
