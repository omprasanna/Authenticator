import { isValidBase32, normalizeBase32 } from './base32';
import { isValidHexColor } from './brand-icons';
import { base64ToBytes, readBackupFile } from './crypto';
import { extractHostname } from './domain-match';
import { parseGoogleMigrationUri } from './google-migration';
import { buildOtpAuthUri, parseOtpAuthUri, type ParsedOtpAccount } from './otpauth';
import { sanitizeRecoveryCodes } from './recovery-codes';
import { hexToBytes, scryptDeriveBytes } from './scrypt';
import { decryptAccountShare, isEncryptedAccountShare } from './account-share';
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
    domains?: string[];
    notes?: string;
    pinned?: boolean;
  } = {},
): Account {
  const domains: string[] = [];
  if (options.domains) {
    for (const d of options.domains) {
      const h = extractHostname(d) ?? d.trim().toLowerCase();
      if (h && !domains.includes(h)) domains.push(h);
    }
  }
  const host = extractHostname(options.hostname);
  if (host && !domains.includes(host)) domains.push(host);

  const notes = options.notes?.trim() ?? '';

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
    pinned: Boolean(options.pinned),
    order: options.order ?? Date.now(),
    createdAt: Date.now(),
    ...(notes ? { notes } : {}),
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
  const type: OtpType =
    rawType === 'hotp'
      ? 'hotp'
      : rawType === 'steam'
        ? 'steam'
        : rawType === 'battlenet' || rawType === 'battle'
          ? 'battlenet'
          : rawType === 'yandex'
            ? 'yandex'
            : 'totp';

  const rawAlg = String(obj.algorithm ?? 'SHA-1').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const algorithm: OtpAlgorithm =
    rawAlg === 'SHA256' ? 'SHA-256' : rawAlg === 'SHA512' ? 'SHA-512' : 'SHA-1';

  const digitsRaw = Number(obj.digits);
  const defaultDigits = type === 'steam' ? 5 : type === 'battlenet' || type === 'yandex' ? 8 : 6;
  const digits =
    type === 'steam'
      ? 5
      : Number.isFinite(digitsRaw) && digitsRaw >= 4 && digitsRaw <= 10
        ? Math.floor(digitsRaw)
        : defaultDigits;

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
  const rawColor = typeof obj.color === 'string' ? obj.color.trim().toLowerCase() : '';
  const color = isValidHexColor(rawColor) ? rawColor : '';
  const lastUsedAt =
    typeof obj.lastUsedAt === 'number' &&
    Number.isFinite(obj.lastUsedAt) &&
    obj.lastUsedAt > 0
      ? Math.floor(obj.lastUsedAt)
      : undefined;

  const defaultForDomains = Array.isArray(obj.defaultForDomains)
    ? Array.from(
        new Set(
          obj.defaultForDomains
            .map((d) => extractHostname(String(d)) ?? String(d).trim().toLowerCase())
            .filter(Boolean),
        ),
      )
    : [];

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
    ...(color ? { color } : {}),
    ...(obj.strictDomainLock === true ? { strictDomainLock: true } : {}),
    ...(typeof obj.autoSubmit === 'boolean' ? { autoSubmit: obj.autoSubmit } : {}),
    ...(defaultForDomains.length > 0 ? { defaultForDomains } : {}),
    ...(lastUsedAt !== undefined ? { lastUsedAt } : {}),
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

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

function parseTotpFieldValue(
  rawValue: string,
  defaults: {
    issuer?: string;
    label?: string;
    folder?: string;
    domains?: string[];
    notes?: string;
    pinned?: boolean;
  } = {},
): Account | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  let resolvedIssuer = defaults.issuer?.trim() || '';
  let resolvedLabel = defaults.label?.trim() || '';
  if (resolvedIssuer.includes(':') && (!resolvedLabel || resolvedLabel === resolvedIssuer)) {
    const colonIdx = resolvedIssuer.indexOf(':');
    const issPart = resolvedIssuer.slice(0, colonIdx).trim();
    const lblPart = resolvedIssuer.slice(colonIdx + 1).trim();
    if (issPart) resolvedIssuer = issPart;
    if (lblPart) resolvedLabel = lblPart;
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('otpauth://') || lower.startsWith('yaotp://')) {
    try {
      const parsed = parseOtpAuthUri(trimmed);
      const enteMeta = parseEnteCodeDisplay(trimmed);
      return createAccountFromParsed(
        {
          ...parsed,
          issuer:
            parsed.issuer === 'Account' && resolvedIssuer ? resolvedIssuer : parsed.issuer,
          label:
            parsed.label === parsed.issuer && resolvedLabel
              ? resolvedLabel
              : parsed.label,
        },
        {
          folder: defaults.folder || enteMeta.folder,
          domains: defaults.domains,
          notes: defaults.notes || enteMeta.notes,
          pinned: defaults.pinned ?? enteMeta.pinned,
        },
      );
    } catch {
      return null;
    }
  }

  if (lower.startsWith('steam://')) {
    const secret = normalizeBase32(trimmed.slice('steam://'.length));
    if (!isValidBase32(secret)) return null;
    const issuer = resolvedIssuer || 'Steam';
    return createAccountFromParsed(
      {
        type: 'steam',
        issuer,
        label: resolvedLabel || issuer,
        secret,
        algorithm: 'SHA-1',
        digits: 5,
        period: 30,
        counter: 0,
      },
      {
        folder: defaults.folder,
        domains: defaults.domains?.length ? defaults.domains : ['steampowered.com'],
        notes: defaults.notes,
        pinned: defaults.pinned,
      },
    );
  }

  const secret = normalizeBase32(trimmed);
  if (!isValidBase32(secret)) return null;
  const issuer = resolvedIssuer || 'Account';
  const issuerLower = issuer.toLowerCase();

  let type: OtpType = 'totp';
  let digits = 6;
  if (
    issuerLower === 'battle.net' ||
    issuerLower === 'blizzard' ||
    issuerLower === 'battlenet'
  ) {
    type = 'battlenet';
    digits = 8;
  } else if (issuerLower === 'yandex' || issuerLower === 'яндекс') {
    type = 'yandex';
    digits = 8;
  }

  return createAccountFromParsed(
    {
      type,
      issuer,
      label: resolvedLabel || issuer,
      secret,
      algorithm: 'SHA-1',
      digits,
      period: 30,
      counter: 0,
    },
    {
      folder: defaults.folder,
      domains: defaults.domains,
      notes: defaults.notes,
      pinned: defaults.pinned,
    },
  );
}

function parseEnteCodeDisplay(uri: string): {
  folder?: string;
  notes?: string;
  pinned?: boolean;
} {
  try {
    const parsedUrl = new URL(uri);
    const rawDisplay = parsedUrl.searchParams.get('codeDisplay');
    if (!rawDisplay) return {};
    const display = JSON.parse(rawDisplay) as {
      pinned?: unknown;
      tags?: unknown;
      note?: unknown;
    };
    const tags = Array.isArray(display.tags)
      ? display.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];
    return {
      pinned: Boolean(display.pinned),
      folder: tags[0] || undefined,
      notes: typeof display.note === 'string' && display.note.trim() ? display.note.trim() : undefined,
    };
  } catch {
    return {};
  }
}

function extractDomainsFromUrls(urls: string[]): string[] {
  const out: string[] = [];
  for (const raw of urls) {
    const host = extractHostname(raw);
    if (host && !out.includes(host)) {
      out.push(host);
    }
  }
  return out;
}

function parseAegisJson(json: Record<string, unknown>): Account[] {
  const db = json.db as {
    entries?: Array<Record<string, unknown>>;
    groups?: Array<Record<string, unknown>>;
  } | undefined;
  if (!db || !Array.isArray(db.entries)) return [];

  const groupMap = new Map<string, string>();
  if (Array.isArray(db.groups)) {
    for (const grp of db.groups as Array<Record<string, unknown>>) {
      const uuid = typeof grp.uuid === 'string' ? grp.uuid : '';
      const name = typeof grp.name === 'string' ? grp.name.trim() : '';
      if (uuid && name) groupMap.set(uuid, name);
    }
  }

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
    const rawGroup = typeof entry.group === 'string' ? entry.group : '';
    const folder = groupMap.get(rawGroup) ?? (rawGroup && !rawGroup.includes('-') ? rawGroup : '');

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
      folder,
      pinned: Boolean(entry.favorite),
      order: results.length,
      createdAt: Date.now(),
      ...(note ? { notes: note } : {}),
    });
  }
  return results;
}

async function decryptAegisBackup(
  json: Record<string, unknown>,
  password?: string,
): Promise<Account[]> {
  if (!password) {
    throw new Error('PASSWORD_REQUIRED');
  }

  const header = json.header as {
    slots?: Array<Record<string, unknown>>;
    params?: { nonce?: string; tag?: string };
  };
  if (!header || !Array.isArray(header.slots) || !header.params?.nonce || !header.params?.tag) {
    throw new Error('Encrypted Aegis backup is missing header parameters');
  }

  const passwordSlots = header.slots.filter((s) => Number(s.type) === 1);
  if (passwordSlots.length === 0) {
    throw new Error('Encrypted Aegis backup does not contain a password slot');
  }

  const subtle = globalThis.crypto.subtle;
  const passwordBytes = new TextEncoder().encode(password);
  let masterKeyBytes: Uint8Array | null = null;
  let kdfError: Error | null = null;
  let attemptedSlotDecrypt = false;

  for (const slot of passwordSlots) {
    const n = Number(slot.n);
    const r = Number(slot.r);
    const p = Number(slot.p);
    const saltHex = String(slot.salt ?? '');
    const keyHex = String(slot.key ?? '');
    const kp = slot.key_params as { nonce?: string; tag?: string } | undefined;
    if (!saltHex || !keyHex || !kp?.nonce || !kp?.tag) continue;

    let derived: Uint8Array;
    try {
      derived = await scryptDeriveBytes(passwordBytes, hexToBytes(saltHex), n, r, p, 32);
    } catch (err) {
      kdfError = err instanceof Error ? err : new Error(String(err));
      continue;
    }

    attemptedSlotDecrypt = true;
    try {
      const slotKey = await subtle.importKey('raw', derived as BufferSource, 'AES-GCM', false, [
        'decrypt',
      ]);
      const wrapped = concatBytes(hexToBytes(keyHex), hexToBytes(kp.tag));
      const unwrapped = await subtle.decrypt(
        { name: 'AES-GCM', iv: hexToBytes(kp.nonce) as BufferSource },
        slotKey,
        wrapped as BufferSource,
      );
      masterKeyBytes = new Uint8Array(unwrapped);
      break;
    } catch {
      // Wrong password for this slot — try next slot
    }
  }

  if (!masterKeyBytes) {
    if (!attemptedSlotDecrypt && kdfError) {
      throw kdfError;
    }
    throw new Error('Incorrect Aegis backup password or corrupted file');
  }

  let dbObj: Record<string, unknown>;
  try {
    const masterKey = await subtle.importKey(
      'raw',
      masterKeyBytes as BufferSource,
      'AES-GCM',
      false,
      ['decrypt'],
    );
    const dbCipher = concatBytes(base64ToBytes(String(json.db)), hexToBytes(header.params.tag));
    const decrypted = await subtle.decrypt(
      { name: 'AES-GCM', iv: hexToBytes(header.params.nonce) as BufferSource },
      masterKey,
      dbCipher as BufferSource,
    );
    dbObj = JSON.parse(new TextDecoder().decode(decrypted)) as Record<string, unknown>;
  } catch {
    throw new Error('Could not decrypt Aegis vault payload (corrupted file)');
  }
  return parseAegisJson({ db: dbObj });
}

function parse2FasJson(json: Record<string, unknown>): Account[] {
  const services = json.services as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(services)) return [];

  const groupMap = new Map<string, string>();
  if (Array.isArray(json.groups)) {
    for (const grp of json.groups as Array<Record<string, unknown>>) {
      const id = typeof grp.id === 'string' ? grp.id : '';
      const name = typeof grp.name === 'string' ? grp.name.trim() : '';
      if (id && name) groupMap.set(id, name);
    }
  }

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
    const groupId = typeof svc.groupId === 'string' ? svc.groupId : '';
    const folder = groupMap.get(groupId) ?? '';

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
      folder,
      pinned: false,
      order: results.length,
      createdAt: Date.now(),
    });
  }
  return results;
}

async function decrypt2FasBackup(
  json: Record<string, unknown>,
  password?: string,
): Promise<Account[]> {
  if (!password) {
    throw new Error('PASSWORD_REQUIRED');
  }

  const encryptedStr = String(json.servicesEncrypted ?? '');
  const parts = encryptedStr.split(':');
  if (parts.length !== 3) {
    throw new Error('Encrypted 2FAS backup format is invalid');
  }
  const [ciphertextB64, saltB64, ivB64] = parts;
  const subtle = globalThis.crypto.subtle;

  try {
    const keyMaterial = await subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    const key = await subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: base64ToBytes(saltB64) as BufferSource,
        iterations: 10_000,
        hash: 'SHA-256',
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    );
    const decrypted = await subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(ivB64) as BufferSource },
      key,
      base64ToBytes(ciphertextB64) as BufferSource,
    );
    const services = JSON.parse(new TextDecoder().decode(decrypted)) as unknown;
    if (!Array.isArray(services)) {
      throw new Error('Decrypted 2FAS payload is invalid');
    }
    return parse2FasJson({ services, groups: json.groups });
  } catch {
    throw new Error('Incorrect 2FAS backup password or corrupted file');
  }
}

function parseProtonAuthenticatorJson(json: Record<string, unknown>): Account[] {
  const entries = json.entries as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(entries)) return [];

  const results: Account[] = [];
  for (const entry of entries) {
    const content = (entry.content ?? {}) as Record<string, unknown>;
    const uri = typeof content.uri === 'string' ? content.uri : '';
    const note = typeof entry.note === 'string' ? entry.note.trim() : '';
    const fallbackLabel = typeof content.name === 'string' ? content.name.trim() : undefined;
    if (!uri) continue;

    const acc = parseTotpFieldValue(uri, { label: fallbackLabel, notes: note });
    if (acc) results.push(acc);
  }
  return results;
}

function parseBitwardenJson(json: Record<string, unknown>): Account[] {
  const items = json.items as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(items)) return [];

  const folderMap = new Map<string, string>();
  if (Array.isArray(json.folders)) {
    for (const folder of json.folders as Array<Record<string, unknown>>) {
      const id = typeof folder.id === 'string' ? folder.id : '';
      const name = typeof folder.name === 'string' ? folder.name.trim() : '';
      if (id && name) folderMap.set(id, name);
    }
  }

  const results: Account[] = [];
  for (const item of items) {
    const login = (item.login ?? {}) as Record<string, unknown>;
    const totp = typeof login.totp === 'string' ? login.totp.trim() : '';
    if (!totp) continue;

    const issuer = typeof item.name === 'string' ? item.name.trim() : undefined;
    const label = typeof login.username === 'string' ? login.username.trim() : undefined;
    const folderId = typeof item.folderId === 'string' ? item.folderId : '';
    const folder = folderMap.get(folderId) ?? '';
    const notes = typeof item.notes === 'string' ? item.notes.trim() : undefined;
    const uris = Array.isArray(login.uris)
      ? (login.uris as Array<Record<string, unknown>>)
          .map((u) => (typeof u.uri === 'string' ? u.uri : ''))
          .filter(Boolean)
      : [];

    const acc = parseTotpFieldValue(totp, {
      issuer,
      label,
      folder,
      domains: extractDomainsFromUrls(uris),
      notes,
    });
    if (acc) results.push(acc);
  }
  return results;
}

function parse1PasswordJson(json: Record<string, unknown>): Account[] {
  const accountsArr = json.accounts as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(accountsArr)) return [];

  const results: Account[] = [];
  for (const account of accountsArr) {
    const vaults = (account.vaults ?? []) as Array<Record<string, unknown>>;
    for (const vault of vaults) {
      const attrs = (vault.attrs ?? {}) as Record<string, unknown>;
      const vaultName = typeof attrs.name === 'string' ? attrs.name.trim() : '';
      const items = (vault.items ?? []) as Array<Record<string, unknown>>;

      for (const item of items) {
        const overview = (item.overview ?? {}) as Record<string, unknown>;
        const details = (item.details ?? {}) as Record<string, unknown>;
        const title = typeof overview.title === 'string' ? overview.title.trim() : undefined;
        const notes = typeof details.notesPlain === 'string' ? details.notesPlain.trim() : undefined;
        const urlList = Array.isArray(overview.urls)
          ? (overview.urls as Array<Record<string, unknown>>)
              .map((u) => (typeof u.url === 'string' ? u.url : ''))
              .filter(Boolean)
          : [];
        const domains = extractDomainsFromUrls(urlList);

        let username: string | undefined;
        const loginFields = (details.loginFields ?? []) as Array<Record<string, unknown>>;
        for (const lf of loginFields) {
          if (lf.designation === 'username' && typeof lf.value === 'string' && lf.value.trim()) {
            username = lf.value.trim();
            break;
          }
        }

        const sections = (details.sections ?? []) as Array<Record<string, unknown>>;
        for (const section of sections) {
          const fields = (section.fields ?? []) as Array<Record<string, unknown>>;
          for (const field of fields) {
            const valObj = (field.value ?? {}) as Record<string, unknown>;
            const totpRaw = typeof valObj.totp === 'string' ? valObj.totp.trim() : '';
            if (!totpRaw) continue;
            const acc = parseTotpFieldValue(totpRaw, {
              issuer: title,
              label: username,
              folder: vaultName,
              domains,
              notes,
            });
            if (acc) results.push(acc);
          }
        }
      }
    }
  }
  return results;
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

function normalizeCsvHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
}

function cleanFolderValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.replace(/^root\//i, '').trim();
}

function parseCsvImport(text: string): { accounts: Account[]; recognizedHeader: boolean } {
  const rows = parseCsvRows(text);
  if (rows.length < 2) {
    return { accounts: [], recognizedHeader: false };
  }

  const headers = rows[0].map(normalizeCsvHeader);
  const findCol = (names: string[]) => headers.findIndex((h) => names.includes(h));

  const totpCol = findCol([
    'login totp',
    'totp',
    'otpauth',
    'one time password',
    'otp',
    '2fa',
    'secret',
    'security key',
    'secret key',
    'verification code',
    'verificationcode',
    'key',
    'seed',
  ]);
  if (totpCol === -1) {
    return { accounts: [], recognizedHeader: false };
  }

  const issuerCol = findCol(['name', 'title', 'issuer', 'service', 'account name']);
  const labelCol = findCol(['login username', 'username', 'account', 'email', 'label', 'user']);
  const urlCol = findCol(['login uri', 'url', 'website', 'urls', 'domain']);
  const folderCol = findCol(['folder', 'group', 'vault', 'category']);
  const notesCol = findCol(['notes', 'note']);
  const typeCol = findCol(['type', 'otp type', 'token type']);
  const periodCol = findCol(['interval', 'period', 'step', 'time step']);
  const digitsCol = findCol(['digits', 'length', 'code length']);
  const algCol = findCol(['algorithm', 'algo']);
  const counterCol = findCol(['counter']);

  const accounts: Account[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const totpValue = (row[totpCol] ?? '').trim();
    if (!totpValue) continue;

    const rawUrls = urlCol >= 0 ? (row[urlCol] ?? '') : '';
    const urls = rawUrls
      .split(/[\r\n\s,]+/)
      .map((u) => u.trim())
      .filter(Boolean);

    const acc = parseTotpFieldValue(totpValue, {
      issuer: issuerCol >= 0 ? row[issuerCol] : undefined,
      label: labelCol >= 0 ? row[labelCol] : undefined,
      folder: folderCol >= 0 ? cleanFolderValue(row[folderCol] ?? '') : undefined,
      domains: extractDomainsFromUrls(urls),
      notes: notesCol >= 0 ? row[notesCol] : undefined,
    });
    if (!acc) continue;

    if (typeCol >= 0 && row[typeCol]) {
      const rawType = row[typeCol].trim().toLowerCase();
      if (rawType === 'hotp') {
        acc.type = 'hotp';
      } else if (rawType === 'steam') {
        acc.type = 'steam';
        acc.digits = 5;
      } else if (rawType === 'battlenet' || rawType === 'battle') {
        acc.type = 'battlenet';
        acc.digits = 8;
      } else if (rawType === 'yandex') {
        acc.type = 'yandex';
        acc.digits = 8;
      } else if (rawType === 'totp') {
        acc.type = 'totp';
      }
    }

    if (periodCol >= 0 && row[periodCol]) {
      const p = Number(row[periodCol]);
      if (Number.isFinite(p) && p >= 5 && p <= 300) acc.period = Math.floor(p);
    }

    if (digitsCol >= 0 && row[digitsCol]) {
      const d = Number(row[digitsCol]);
      if (Number.isFinite(d) && d >= 4 && d <= 10) acc.digits = Math.floor(d);
    }

    if (algCol >= 0 && row[algCol]) {
      const alg = row[algCol].toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (alg.includes('SHA256')) acc.algorithm = 'SHA-256';
      else if (alg.includes('SHA512')) acc.algorithm = 'SHA-512';
      else if (alg.includes('SHA1')) acc.algorithm = 'SHA-1';
    }

    if (counterCol >= 0 && row[counterCol]) {
      const c = Number(row[counterCol]);
      if (Number.isFinite(c) && c >= 0) acc.counter = Math.floor(c);
    }

    accounts.push(acc);
  }

  return { accounts, recognizedHeader: true };
}

function parseMicrosoftAuthenticatorJson(json: Record<string, unknown>): Account[] {
  const accountsRaw = (json.Accounts || json.accounts) as Array<Record<string, unknown>> | undefined;
  if (!Array.isArray(accountsRaw)) return [];

  const results: Account[] = [];
  for (const item of accountsRaw) {
    if (!item || typeof item !== 'object') continue;
    const rawSecret = String(
      item.SecretKey ??
        item.secretKey ??
        item.Secret ??
        item.secret ??
        item['Security key'] ??
        item['Secret key'] ??
        item.Key ??
        item.key ??
        '',
    );
    const secret = normalizeBase32(rawSecret);
    if (!isValidBase32(secret)) continue;

    let rawIssuer = String(
      item.Issuer ?? item.issuer ?? item.Name ?? item.name ?? item['Account name'] ?? '',
    ).trim();
    let rawLabel = String(
      item.Account ??
        item.account ??
        item.Username ??
        item.username ??
        item.Label ??
        item.label ??
        '',
    ).trim();

    if (rawIssuer.includes(':') && (!rawLabel || rawLabel === rawIssuer)) {
      const colonIdx = rawIssuer.indexOf(':');
      const issPart = rawIssuer.slice(0, colonIdx).trim();
      const lblPart = rawIssuer.slice(colonIdx + 1).trim();
      if (issPart) rawIssuer = issPart;
      if (lblPart) rawLabel = lblPart;
    }

    const issuer = rawIssuer || 'Account';
    const label = rawLabel || issuer;

    const rawType = String(item.Type ?? item.type ?? 'TOTP').toLowerCase();
    const type: OtpType =
      rawType === 'hotp'
        ? 'hotp'
        : rawType === 'steam'
          ? 'steam'
          : rawType === 'battlenet' || rawType === 'battle'
            ? 'battlenet'
            : rawType === 'yandex'
              ? 'yandex'
              : 'totp';

    const rawAlgo = String(item.Algorithm ?? item.algorithm ?? 'SHA1')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const algorithm: OtpAlgorithm =
      rawAlgo === 'SHA256' ? 'SHA-256' : rawAlgo === 'SHA512' ? 'SHA-512' : 'SHA-1';

    const digitsRaw = Number(item.Digits ?? item.digits);
    const defaultDigits =
      type === 'steam' ? 5 : type === 'battlenet' || type === 'yandex' ? 8 : 6;
    const digits =
      type === 'steam'
        ? 5
        : Number.isFinite(digitsRaw) && digitsRaw >= 4 && digitsRaw <= 10
          ? Math.floor(digitsRaw)
          : defaultDigits;

    const periodRaw = Number(
      item.Interval ?? item.interval ?? item.Period ?? item.period,
    );
    const period =
      Number.isFinite(periodRaw) && periodRaw >= 5 && periodRaw <= 300
        ? Math.floor(periodRaw)
        : 30;

    const counterRaw = Number(item.Counter ?? item.counter);
    const counter = Number.isFinite(counterRaw) && counterRaw >= 0 ? Math.floor(counterRaw) : 0;

    results.push({
      id: crypto.randomUUID(),
      type,
      issuer,
      label,
      secret,
      algorithm,
      digits,
      period,
      counter,
      domains: [],
      folder: '',
      pinned: false,
      order: results.length,
      createdAt: Date.now(),
    });
  }

  return results;
}

function safeFromCodePoint(raw: string, radix: number): string {
  const cp = parseInt(raw, radix);
  if (!Number.isInteger(cp) || cp < 0 || cp > 0x10ffff) return '';
  return String.fromCodePoint(cp);
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => safeFromCodePoint(n, 10))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => safeFromCodePoint(h, 16))
    .replace(/&amp;/g, '&');
}

function parseKeePassXml(text: string): Account[] {
  // Strip <History>...</History> so overwritten versions are never imported as duplicates.
  const withoutHistory = text.replace(/<History\b[^>]*>[\s\S]*?<\/History>/gi, '');
  const entryRegex = /<Entry\b[^>]*>([\s\S]*?)<\/Entry>/gi;
  const stringRegex =
    /<String\b[^>]*>\s*<Key>([\s\S]*?)<\/Key>\s*<Value\b[^>]*>([\s\S]*?)<\/Value>\s*<\/String>/gi;

  const results: Account[] = [];
  let entryMatch: RegExpExecArray | null;
  while ((entryMatch = entryRegex.exec(withoutHistory)) !== null) {
    const body = entryMatch[1];
    const fields = new Map<string, string>();

    stringRegex.lastIndex = 0;
    let strMatch: RegExpExecArray | null;
    while ((strMatch = stringRegex.exec(body)) !== null) {
      const key = decodeXmlEntities(strMatch[1]).trim();
      const val = decodeXmlEntities(strMatch[2]).trim();
      if (key) fields.set(key, val);
    }

    const otpUri = fields.get('otp') ?? '';
    const secretField = fields.get('TimeOtp-Secret-Base32') || fields.get('TOTP Seed') || '';
    const otpVal = otpUri || secretField;
    if (!otpVal) continue;

    const urlVal = fields.get('URL') ?? '';
    const acc = parseTotpFieldValue(otpVal, {
      issuer: fields.get('Title'),
      label: fields.get('UserName'),
      domains: urlVal ? extractDomainsFromUrls([urlVal]) : undefined,
      notes: fields.get('Notes'),
    });
    if (!acc) continue;

    if (!otpUri) {
      const periodRaw = Number(fields.get('TimeOtp-Period'));
      if (Number.isFinite(periodRaw) && periodRaw >= 5 && periodRaw <= 300) {
        acc.period = Math.floor(periodRaw);
      }
      const lengthRaw = Number(fields.get('TimeOtp-Length'));
      if (Number.isFinite(lengthRaw) && lengthRaw >= 4 && lengthRaw <= 10) {
        acc.digits = Math.floor(lengthRaw);
      }
      const algRaw = (fields.get('TimeOtp-Algorithm') ?? '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      if (algRaw.includes('SHA256')) {
        acc.algorithm = 'SHA-256';
      } else if (algRaw.includes('SHA512')) {
        acc.algorithm = 'SHA-512';
      }
    }

    results.push(acc);
  }

  return results;
}

/**
 * Parses text, JSON, CSV, XML, or URI import content across Authenticator backups,
 * Aegis (plain & encrypted), 2FAS (plain & encrypted), Proton Authenticator,
 * Ente Auth, Bitwarden / Vaultwarden, 1Password, KeePassXC, and Google migration URIs.
 */
export async function parseImportText(
  content: string,
  password?: string,
): Promise<{ accounts: Account[]; errors: string[] }> {
  const trimmed = content.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { accounts: [], errors: ['Import content is empty'] };
  }

  // 0. One-time encrypted account share (URI, text snippet, or JSON)
  if (isEncryptedAccountShare(trimmed)) {
    const acc = await decryptAccountShare(trimmed, password);
    return { accounts: [acc], errors: [] };
  }

  // 1. JSON formats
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

      if ('db' in obj && typeof obj.db === 'string' && obj.header && typeof obj.header === 'object') {
        const accounts = await decryptAegisBackup(obj, password);
        return { accounts, errors: [] };
      }

      if ('db' in obj && obj.db && typeof obj.db === 'object') {
        const accounts = parseAegisJson(obj);
        if (accounts.length > 0) return { accounts, errors: [] };
      }

      if (typeof obj.servicesEncrypted === 'string' && obj.servicesEncrypted.length > 0) {
        const accounts = await decrypt2FasBackup(obj, password);
        return { accounts, errors: [] };
      }

      if (Array.isArray(obj.services)) {
        const accounts = parse2FasJson(obj);
        if (accounts.length > 0) return { accounts, errors: [] };
      }

      if (Array.isArray(obj.entries)) {
        const accounts = parseProtonAuthenticatorJson(obj);
        if (accounts.length > 0) return { accounts, errors: [] };
      }

      if (obj.encrypted === true && ('encKeyValidation_DO_NOT_EDIT' in obj || Array.isArray(obj.items))) {
        return {
          accounts: [],
          errors: [
            'Encrypted Bitwarden JSON exports are not supported directly. Export an unencrypted Bitwarden JSON or CSV to import TOTP accounts.',
          ],
        };
      }

      if (Array.isArray(obj.items)) {
        const accounts = parseBitwardenJson(obj);
        return {
          accounts,
          errors: accounts.length === 0 ? ['No items with 2FA TOTP secrets found in Bitwarden JSON'] : [],
        };
      }

      if (Array.isArray(obj.accounts)) {
        const looksLike1Password = obj.accounts.some(
          (a) => a && typeof a === 'object' && Array.isArray((a as Record<string, unknown>).vaults),
        );
        const accounts = parse1PasswordJson(obj);
        if (accounts.length > 0) return { accounts, errors: [] };
        if (looksLike1Password) {
          return {
            accounts: [],
            errors: ['No items with 2FA TOTP secrets found in 1Password JSON'],
          };
        }
      }

      if (
        Array.isArray(obj.Accounts) ||
        (obj.authenticator === 'microsoft' && Array.isArray(obj.accounts)) ||
        (Array.isArray(obj.accounts) &&
          obj.accounts.some(
            (a) =>
              a &&
              typeof a === 'object' &&
              ('SecretKey' in (a as Record<string, unknown>) ||
                'secretKey' in (a as Record<string, unknown>) ||
                'Security key' in (a as Record<string, unknown>)),
          ))
      ) {
        const accounts = parseMicrosoftAuthenticatorJson(obj);
        if (accounts.length > 0) return { accounts, errors: [] };
      }

      if ('kdfParams' in obj && 'encryptedData' in obj) {
        return {
          accounts: [],
          errors: [
            'Encrypted Ente Auth exports use Argon2id and are not supported directly. Export as Plain Text (.txt) from Ente Auth instead.',
          ],
        };
      }
    } else if (Array.isArray(parsed)) {
      const accounts = parseMicrosoftAuthenticatorJson({ accounts: parsed });
      if (accounts.length > 0) return { accounts, errors: [] };
    }

    return { accounts: [], errors: ['Unsupported JSON backup schema'] };
  }

  // 2. KeePassXC XML format
  if (trimmed.startsWith('<') && (/<KeePassFile\b/i.test(trimmed) || /<Entry\b/i.test(trimmed))) {
    const accounts = parseKeePassXml(trimmed);
    return {
      accounts,
      errors: accounts.length === 0 ? ['No entries with 2FA secrets found in KeePassXC XML'] : [],
    };
  }

  // 3. CSV format (Bitwarden, 1Password, KeePassXC, Apple Passwords, Microsoft Authenticator, generic TOTP CSV)
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  if (
    !firstLine.toLowerCase().startsWith('otpauth://') &&
    !firstLine.toLowerCase().startsWith('otpauth-migration://') &&
    !firstLine.toLowerCase().startsWith('yaotp://') &&
    firstLine.includes(',')
  ) {
    const csvRes = parseCsvImport(trimmed);
    if (csvRes.recognizedHeader) {
      return {
        accounts: csvRes.accounts,
        errors:
          csvRes.accounts.length === 0
            ? ['No rows with 2FA TOTP secrets found in CSV file']
            : [],
      };
    }
  }

  // 4. Line-by-line URI parsing (otpauth://, yaotp:// including Ente Auth metadata, and otpauth-migration://)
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
      } else if (
        line.toLowerCase().startsWith('otpauth://') ||
        line.toLowerCase().startsWith('yaotp://')
      ) {
        const parsed = parseOtpAuthUri(line);
        const enteMeta = parseEnteCodeDisplay(line);
        accounts.push(
          createAccountFromParsed(parsed, {
            folder: enteMeta.folder,
            notes: enteMeta.notes,
            pinned: enteMeta.pinned,
          }),
        );
      } else {
        errors.push(`Skipped unrecognized line: "${line.slice(0, 40)}"`);
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  return { accounts, errors };
}

export {
  export2FasJson,
  exportAegisJson,
  exportBitwardenJson,
  exportKeepassxcCsv,
  exportPlaintextUris,
} from './exporters';

