import { normalizeBase32 } from './base32';
import { buildOtpAuthUri } from './otpauth';
import type { Account } from './types';

export interface EmergencySheetOptions {
  includeQrCodes: boolean;
  includeRecoveryCodes: boolean;
  includeUsedRecoveryCodes: boolean;
  includeNotes: boolean;
}

export const DEFAULT_EMERGENCY_SHEET_OPTIONS: EmergencySheetOptions = {
  includeQrCodes: true,
  includeRecoveryCodes: true,
  includeUsedRecoveryCodes: false,
  includeNotes: true,
};

export interface EmergencySheetEntry {
  id: string;
  issuer: string;
  label: string;
  folder: string;
  otpUri: string;
  formattedSecret: string;
  paramsSummary: string;
  recoveryCodes: Array<{ id: string; code: string; used: boolean }>;
  notes?: string;
}

/**
 * Formats a Base32 secret into 4-character groups for error-free paper transcription.
 */
export function formatBase32ForPrint(secret: string): string {
  const clean = normalizeBase32(secret);
  return clean.replace(/(.{4})(?=.)/g, '$1 ');
}

/**
 * Formats a concise human-readable OTP parameter summary for an account.
 */
export function formatOtpParamsSummary(account: Account): string {
  const period = account.period > 0 ? account.period : 30;
  if (account.type === 'steam') {
    return `Steam Guard · 5 chars · ${period}s`;
  }
  if (account.type === 'battlenet') {
    return `Battle.net · ${account.digits} digits · ${period}s`;
  }
  if (account.type === 'yandex') {
    return `Yandex · ${account.digits} digits · ${period}s · ${account.algorithm}`;
  }
  if (account.type === 'hotp') {
    return `HOTP · ${account.digits} digits · Counter ${account.counter} · ${account.algorithm}`;
  }
  return `TOTP · ${account.digits} digits · ${period}s · ${account.algorithm}`;
}

/**
 * Builds sorted, print-ready emergency sheet entries honoring user export options.
 */
export function buildEmergencySheetEntries(
  accounts: Account[],
  options: EmergencySheetOptions = DEFAULT_EMERGENCY_SHEET_OPTIONS,
): EmergencySheetEntry[] {
  const sorted = [...accounts].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return a.order - b.order;
  });

  return sorted.map((acc) => {
    const recoveryCodes = options.includeRecoveryCodes
      ? (acc.recoveryCodes ?? [])
          .filter((rc) => options.includeUsedRecoveryCodes || !rc.used)
          .map((rc) => ({ id: rc.id, code: rc.code, used: rc.used }))
      : [];

    const trimmedNotes = acc.notes?.trim() ?? '';
    const notes = options.includeNotes && trimmedNotes ? trimmedNotes : undefined;

    return {
      id: acc.id,
      issuer: acc.issuer,
      label: acc.label,
      folder: acc.folder.trim(),
      otpUri: buildOtpAuthUri(acc),
      formattedSecret: formatBase32ForPrint(acc.secret),
      paramsSummary: formatOtpParamsSummary(acc),
      recoveryCodes,
      ...(notes ? { notes } : {}),
    };
  });
}
