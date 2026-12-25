import { isValidBase32, normalizeBase32 } from './base32';
import { readBackupFile } from './crypto';
import { extractHostname } from './domain-match';
import { parseGoogleMigrationUri } from './google-migration';
import { buildOtpAuthUri, parseOtpAuthUri, type ParsedOtpAccount } from './otpauth';
import { sanitizeRecoveryCodes } from './recovery-codes';
import type { Account, BackupFileV1, OtpAlgorithm, OtpType } from './types';

export interface ImportResult {
  added: Account[];
  skippedDuplicates: number;
  errors: string[];
}

export function createAccountFromParsed(
  parsed: ParsedOtpAccount,
  options: {
    folder?: string;
    hostname?: string | null;
    order?: number;
  } = {},
): Account {
  const domains: string[] = [];
  const host = extractHostname(options.hostname);
  if (host) domains.push(host);

  return {
    id: crypto.randomUUID(),
    type: parsed.type,
    issuer: parsed.issuer,
    label: parsed.label,
    secret: normalizeBase32(parsed.secret),
    algorithm: parsed.algorithm,
    digits: parsed.digits,
    period: parsed.period,
    counter: parsed.counter,
    domains,
    folder: options.folder?.trim() ?? '',
    pinned: false,
    order: options.order ?? Date.now(),
    createdAt: Date.now(),
  };
}

function accountFingerprint(acc: Pick<Account, 'secret' | 'issuer' | 'label' | 'type'>): string {
  return `${acc.type}|${normalizeBase32(acc.secret)}|${acc.issuer.toLowerCase()}|${acc.label.toLowerCase()}`;
}

/**
 * Validates and normalizes an untrusted/imported account object, returning null if invalid.
 */
export function sanitizeAccount(raw: unknown, fallbackOrder = 0): Account | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const secret = normalizeBase32(String(obj.secret ?? ''));
  if (!isValidBase32(secret)) return null;

  const rawType = String(obj.type ?? 'totp').toLowerCase();
  const type: OtpType = rawType === 'hotp' ? 'hotp' : rawType === 'steam' ? 'steam' : 'totp';

  const rawAlg = String(obj.algorithm ?? 'SHA-1').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const algorithm: OtpAlgorithm =
    rawAlg === 'SHA256' ? 'SHA-256' : rawAlg === 'SHA512' ? 'SHA-512' : 'SHA-1';

  const digitsRaw = Number(obj.digits);
  const digits =
    type === 'steam'
      ? 5
      : Number.isFinite(digitsRaw) && digitsRaw >= 4 && digitsRaw <= 10
        ? Math.floor(digitsRaw)
        : 6;

  const periodRaw = Number(obj.period);
  const period =
    Number.isFinite(periodRaw) && periodRaw >= 5 && periodRaw <= 300
      ? Math.floor(periodRaw)
      : 30;

  const counterRaw = Number(obj.counter);
  const counter = Number.isFinite(counterRaw) && counterRaw >= 0 ? Math.floor(counterRaw) : 0;

  const issuer = String(obj.issuer ?? '').trim() || 'Account';
  const label = String(obj.label ?? '').trim() || issuer;
  const domains = Array.isArray(obj.domains)
    ? Array.from(
        new Set(
          obj.domains
            .map((d) => extractHostname(String(d)) ?? String(d).trim().toLowerCase())
            .filter(Boolean),
        ),
      )
    : [];

  const recoveryCodes = sanitizeRecoveryCodes(obj.recoveryCodes);
  const notes = typeof obj.notes === 'string' ? obj.notes.trim() : '';

  return {
    id: typeof obj.id === 'string' && obj.id.trim() ? obj.id : crypto.randomUUID(),
    type,
    issuer,
    label,
    secret,
    algorithm,
    digits,
    period,
    counter,
    domains,
    folder: typeof obj.folder === 'string' ? obj.folder.trim() : '',
    pinned: Boolean(obj.pinned),
    order: typeof obj.order === 'number' && Number.isFinite(obj.order) ? obj.order : fallbackOrder,
    createdAt:
      typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
        ? obj.createdAt
        : Date.now(),
    ...(recoveryCodes.length > 0 ? { recoveryCodes } : {}),
    ...(notes ? { notes } : {}),
  };
}

/**
 * Merges incoming accounts into existing accounts while preventing exact duplicates
 * and filtering out any malformed entries.
 */
export function mergeImportedAccounts(
  existing: Account[],
  incoming: Account[],
): { merged: Account[]; added: Account[]; skippedDuplicates: number; skipped: Account[] } {
  const seen = new Set(existing.map(accountFingerprint));
  const usedIds = new Set(existing.map((a) => a.id));
  const added: Account[] = [];
  const skipped: Account[] = [];
  let skippedDuplicates = 0;
  let nextOrder = existing.reduce((max, a) => Math.max(max, a.order), -1) + 1;

  for (const candidate of incoming) {
    const clean = sanitizeAccount(candidate, nextOrder);
    if (!clean) continue;
    const fp = accountFingerprint(clean);
    if (seen.has(fp)) {
      skippedDuplicates++;
      skipped.push(clean);
      continue;
    }
    seen.add(fp);

    // Preserve the incoming ID when it is free, but never allow two accounts to
    // share one. Imported IDs can collide after the existing account was edited
    // (the fingerprint changes) or when a backup is crafted with a duplicate ID.
    let id = clean.id;
    while (usedIds.has(id)) {
      id = crypto.randomUUID();
    }
    usedIds.add(id);

    added.push({
      ...clean,
      id,
      order: nextOrder++,
    });
  }

  return {
    merged: [...existing, ...added],
    added,
    skippedDuplicates,
    skipped,
  };
}

function parseAegisJson(json: Record<string, unknown>): Account[] {
  const db = json.db as { entries?: Array<Record<string, unknown>> } | undefined;
  if (!db || !Array.isArray(db.entries)) return [];

  const results: Account[] = [];
  for (const entry of db.entries) {
    const info = (entry.info ?? {}) as Record<string, unknown>;
    const secret = normalizeBase32(String(info.secret ?? ''));
    if (!isValidBase32(secret)) continue;

    const rawType = String(entry.type ?? 'totp').toLowerCase();
    const type: OtpType = rawType === 'hotp' ? 'hotp' : rawType === 'steam' ? 'steam' : 'totp';
    const rawAlgo = String(info.algo ?? 'SHA1').toUpperCase();
    const algorithm: OtpAlgorithm =
      rawAlgo === 'SHA256' ? 'SHA-256' : rawAlgo === 'SHA512' ? 'SHA-512' : 'SHA-1';

    const note = typeof entry.note === 'string' ? entry.note.trim() : '';

    results.push({
      id: crypto.randomUUID(),
      type,
      issuer: String(entry.issuer ?? 'Account') || 'Account',
      label: String(entry.name ?? entry.issuer ?? 'Account') || 'Account',
      secret,
      algorithm,
      digits: Number(info.digits) || (type === 'steam' ? 5 : 6),
      period: Number(info.period) || 30,
      counter: Number(info.counter) || 0,
      domains: [],
      folder: '',
      pinned: false,
      order: results.length,
      createdAt: Date.now(),
      ...(note ? { notes: note } : {}),
    });
  }
  return results;
}

function parse2FasJson(json: Record<string, unknown>): Account[] {
  const services = json.services as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(services)) return [];

  const results: Account[] = [];
  for (const svc of services) {
    const secret = normalizeBase32(String(svc.secret ?? ''));
    if (!isValidBase32(secret)) continue;

    const otp = (svc.otp ?? {}) as Record<string, unknown>;
    const rawType = String(otp.tokenType ?? 'TOTP').toLowerCase();
    const type: OtpType = rawType === 'hotp' ? 'hotp' : rawType === 'steam' ? 'steam' : 'totp';
    const rawAlgo = String(otp.algorithm ?? 'SHA1').toUpperCase();
    const algorithm: OtpAlgorithm =
      rawAlgo === 'SHA256' ? 'SHA-256' : rawAlgo === 'SHA512' ? 'SHA-512' : 'SHA-1';

    results.push({
      id: crypto.randomUUID(),
      type,
      issuer: String(otp.issuer ?? svc.name ?? 'Account') || 'Account',
      label: String(otp.account ?? svc.name ?? 'Account') || 'Account',
      secret,
      algorithm,
      digits: Number(otp.digits) || (type === 'steam' ? 5 : 6),
      period: Number(otp.period) || 30,
      counter: Number(otp.counter) || 0,
      domains: [],
      folder: '',
      pinned: false,
      order: results.length,
      createdAt: Date.now(),
    });
  }
  return results;
}

/**
 * Parses text or JSON import content (Authenticator backups, Aegis, 2FAS, otpauth:// lines, Google migration URIs).
 */
export async function parseImportText(
  content: string,
  password?: string,
): Promise<{ accounts: Account[]; errors: string[] }> {
  const trimmed = content.trim();
  if (!trimmed) {
    return { accounts: [], errors: ['Import content is empty'] };
  }

  // Try JSON formats first
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return { accounts: [], errors: ['Invalid JSON file'] };
    }

    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      if (obj.format === 'authenticator-backup') {
        const rawAccounts = await readBackupFile(obj as unknown as BackupFileV1, password);
        const accounts: Account[] = [];
        const errors: string[] = [];
        for (const item of rawAccounts) {
          const clean = sanitizeAccount(item, accounts.length);
          if (clean) {
            accounts.push(clean);
          } else {
            errors.push('Skipped malformed account entry in backup file');
          }
        }
        return { accounts, errors };
      }
      if ('db' in obj && typeof obj.db === 'string' && 'header' in obj) {
        return {
          accounts: [],
          errors: [
            'Encrypted Aegis JSON backups are not supported directly. Export an unencrypted Aegis JSON or transfer via QR codes.',
          ],
        };
      }
      if ('db' in obj && obj.db && typeof obj.db === 'object') {
        const accounts = parseAegisJson(obj);
        if (accounts.length > 0) return { accounts, errors: [] };
      }
      if (Array.isArray(obj.services)) {
        const accounts = parse2FasJson(obj);
        if (accounts.length > 0) return { accounts, errors: [] };
      }
    }

    return { accounts: [], errors: ['Unsupported JSON backup schema'] };
  }

  // Line-by-line URI parsing (otpauth:// and otpauth-migration://)
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  const accounts: Account[] = [];
  const errors: string[] = [];

  for (const line of lines) {
    try {
      if (line.toLowerCase().startsWith('otpauth-migration://')) {
        const parsedList = parseGoogleMigrationUri(line);
        for (const p of parsedList) {
          accounts.push(createAccountFromParsed(p));
        }
      } else if (line.toLowerCase().startsWith('otpauth://')) {
        accounts.push(createAccountFromParsed(parseOtpAuthUri(line)));
      } else {
        errors.push(`Skipped unrecognized line: "${line.slice(0, 40)}"`);
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  return { accounts, errors };
}

/**
 * Exports accounts as newline-separated otpauth:// URIs.
 */
export function exportPlaintextUris(accounts: Account[]): string {
  return accounts.map((acc) => buildOtpAuthUri(acc)).join('\n') + '\n';
}
