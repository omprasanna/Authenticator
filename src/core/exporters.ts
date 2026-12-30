import { normalizeBase32 } from './base32';
import { buildOtpAuthUri } from './otpauth';
import type { Account, OtpType } from './types';

function escapeCsvCell(val: string): string {
  const str = String(val ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Serializes accounts to Aegis Authenticator plaintext JSON export format.
 * Compatible with Aegis Android app and parseAegisJson importer.
 */
export function exportAegisJson(accounts: Account[]): string {
  const folderNames = Array.from(
    new Set(accounts.map((a) => a.folder.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  const groupMap = new Map<string, string>();
  const groups = folderNames.map((name) => {
    const uuid = crypto.randomUUID();
    groupMap.set(name, uuid);
    return { uuid, name };
  });

  const entries = accounts.map((acc) => {
    const rawType = acc.type.toLowerCase();
    const type =
      rawType === 'hotp'
        ? 'hotp'
        : rawType === 'steam'
          ? 'steam'
          : rawType === 'battlenet'
            ? 'battlenet'
            : rawType === 'yandex'
              ? 'yandex'
              : 'totp';
    const algo = acc.algorithm.replace('-', '').toUpperCase(); // SHA1, SHA256, SHA512
    const groupUuid = acc.folder.trim() ? groupMap.get(acc.folder.trim()) ?? null : null;

    return {
      type,
      uuid: acc.id || crypto.randomUUID(),
      name: acc.label,
      issuer: acc.issuer,
      note: acc.notes || '',
      favorite: Boolean(acc.pinned),
      icon: null,
      info: {
        secret: normalizeBase32(acc.secret),
        algo,
        digits: acc.digits,
        ...(type === 'hotp' ? { counter: acc.counter } : { period: acc.period }),
      },
      group: groupUuid,
    };
  });

  const aegisDoc = {
    version: 1,
    header: {
      slots: null,
      params: null,
    },
    db: {
      version: 1,
      entries,
      groups,
    },
  };

  return JSON.stringify(aegisDoc, null, 2);
}

/**
 * Serializes accounts to 2FAS Authenticator JSON export format (.2fas).
 * Compatible with 2FAS Android/iOS apps and parse2FasJson importer.
 */
export function export2FasJson(accounts: Account[]): string {
  const folderNames = Array.from(
    new Set(accounts.map((a) => a.folder.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  const groupMap = new Map<string, string>();
  const groups = folderNames.map((name) => {
    const id = crypto.randomUUID();
    groupMap.set(name, id);
    return { id, name };
  });

  const services = accounts.map((acc) => {
    const rawType = acc.type.toUpperCase();
    const tokenType =
      rawType === 'HOTP'
        ? 'HOTP'
        : rawType === 'STEAM'
          ? 'STEAM'
          : rawType === 'BATTLENET'
            ? 'BATTLENET'
            : rawType === 'YANDEX'
              ? 'YANDEX'
              : 'TOTP';
    const algo = acc.algorithm.replace('-', '').toUpperCase(); // SHA1, SHA256, SHA512
    const groupId = acc.folder.trim() ? groupMap.get(acc.folder.trim()) ?? null : null;

    return {
      name: acc.issuer || acc.label,
      secret: normalizeBase32(acc.secret),
      updatedAt: acc.createdAt || Date.now(),
      otp: {
        tokenType,
        issuer: acc.issuer,
        account: acc.label,
        algorithm: algo,
        digits: acc.digits,
        period: acc.period,
        counter: acc.counter,
      },
      groupId,
    };
  });

  const twoFasDoc = {
    schemaVersion: 4,
    appVersion: 4,
    services,
    groups,
  };

  return JSON.stringify(twoFasDoc, null, 2);
}

/**
 * Serializes accounts to Bitwarden JSON export format.
 * Compatible with Bitwarden web/desktop/mobile vault import and parseBitwardenJson importer.
 */
export function exportBitwardenJson(accounts: Account[]): string {
  const folderNames = Array.from(
    new Set(accounts.map((a) => a.folder.trim()).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));

  const folderMap = new Map<string, string>();
  const folders = folderNames.map((name) => {
    const id = crypto.randomUUID();
    folderMap.set(name, id);
    return { id, name };
  });

  const items = accounts.map((acc) => {
    const folderId = acc.folder.trim() ? folderMap.get(acc.folder.trim()) ?? null : null;
    const uris = (acc.domains || []).map((domain) => {
      const clean = domain.trim();
      const uri = clean.startsWith('http://') || clean.startsWith('https://') ? clean : `https://${clean}`;
      return { match: null, uri };
    });

    return {
      id: acc.id || crypto.randomUUID(),
      organizationId: null,
      folderId,
      type: 1, // Login item type in Bitwarden
      name: acc.issuer || acc.label,
      notes: acc.notes || null,
      favorite: Boolean(acc.pinned),
      login: {
        username: acc.label,
        password: null,
        totp: buildOtpAuthUri(acc),
        uris,
      },
    };
  });

  const bitwardenDoc = {
    encrypted: false,
    folders,
    items,
  };

  return JSON.stringify(bitwardenDoc, null, 2);
}

/**
 * Serializes accounts to KeePassXC compatible CSV export format.
 * Header: Group,Title,Username,Password,URL,Notes,TOTP
 * Compatible with KeePassXC CSV import and parseCsvImport.
 */
export function exportKeepassxcCsv(accounts: Account[]): string {
  const headers = ['Group', 'Title', 'Username', 'Password', 'URL', 'Notes', 'TOTP'];
  const rows = [headers.map(escapeCsvCell).join(',')];

  for (const acc of accounts) {
    const group = acc.folder.trim() || 'Root';
    const title = acc.issuer || acc.label;
    const username = acc.label;
    const password = '';
    const firstDomain = (acc.domains || [])[0] ?? '';
    const url = firstDomain
      ? firstDomain.startsWith('http://') || firstDomain.startsWith('https://')
        ? firstDomain
        : `https://${firstDomain}`
      : '';
    const notes = acc.notes || '';
    const totp = buildOtpAuthUri(acc);

    rows.push(
      [
        escapeCsvCell(group),
        escapeCsvCell(title),
        escapeCsvCell(username),
        escapeCsvCell(password),
        escapeCsvCell(url),
        escapeCsvCell(notes),
        escapeCsvCell(totp),
      ].join(','),
    );
  }

  return rows.join('\r\n') + '\r\n';
}

/**
 * Re-export plaintext otpauth:// URI export for convenience.
 */
export function exportPlaintextUris(accounts: Account[]): string {
  return accounts.map((acc) => buildOtpAuthUri(acc)).join('\n') + '\n';
}
