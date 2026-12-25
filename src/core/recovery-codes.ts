import type { RecoveryCode } from './types';

function normalizeRecoveryCodeLine(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:[-*•]+|\d+[.)])\s+/, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * Parses raw user-pasted recovery codes (newline, comma, or semicolon separated),
 * strips common list prefixes (bullets / numbers), normalizes internal spacing,
 * and deduplicates case-insensitively while preserving order and original casing.
 */
export function parseRecoveryCodesInput(rawText: string): string[] {
  const parts = rawText.split(/[\r\n,;]+/);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of parts) {
    const cleaned = normalizeRecoveryCodeLine(raw);

    if (!cleaned) continue;

    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

/**
 * Appends parsed recovery codes to an existing list while skipping duplicates
 * (case-insensitive).
 */
export function appendRecoveryCodes(
  existing: RecoveryCode[],
  rawText: string,
): { next: RecoveryCode[]; addedCount: number; skippedDuplicates: number } {
  const parsed = parseRecoveryCodesInput(rawText);
  const existingKeys = new Set(existing.map((item) => item.code.trim().toLowerCase()));
  const rawPartsCount = rawText
    .split(/[\r\n,;]+/)
    .map(normalizeRecoveryCodeLine)
    .filter(Boolean).length;

  const added: RecoveryCode[] = [];
  for (const code of parsed) {
    const key = code.toLowerCase();
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    added.push({
      id: crypto.randomUUID(),
      code,
      used: false,
    });
  }

  return {
    next: [...existing, ...added],
    addedCount: added.length,
    skippedDuplicates: Math.max(0, rawPartsCount - added.length),
  };
}

/**
 * Validates and normalizes untrusted/imported recovery code entries.
 * Accepts either RecoveryCode-shaped objects or plain strings.
 */
export function sanitizeRecoveryCodes(raw: unknown): RecoveryCode[] {
  if (!Array.isArray(raw)) return [];

  const usedIds = new Set<string>();
  const seenCodes = new Set<string>();
  const result: RecoveryCode[] = [];

  for (const item of raw) {
    let rawCode = '';
    let id = '';
    let used = false;
    let usedAt: number | undefined;

    if (typeof item === 'string') {
      rawCode = item;
    } else if (item && typeof item === 'object') {
      const obj = item as Record<string, unknown>;
      rawCode = typeof obj.code === 'string' ? obj.code : '';
      id = typeof obj.id === 'string' ? obj.id.trim() : '';
      used = Boolean(obj.used);
      if (used && typeof obj.usedAt === 'number' && Number.isFinite(obj.usedAt)) {
        usedAt = obj.usedAt;
      }
    } else {
      continue;
    }

    const code = rawCode.replace(/\s+/g, ' ').trim();
    if (!code) continue;

    const codeKey = code.toLowerCase();
    if (seenCodes.has(codeKey)) continue;
    seenCodes.add(codeKey);

    let finalId = id || crypto.randomUUID();
    while (usedIds.has(finalId)) {
      finalId = crypto.randomUUID();
    }
    usedIds.add(finalId);

    const entry: RecoveryCode = { id: finalId, code, used };
    if (used && usedAt !== undefined) {
      entry.usedAt = usedAt;
    }
    result.push(entry);
  }

  return result;
}

/**
 * Masks recovery code characters while preserving spaces and hyphens
 * (e.g. "ABCD-EFGH" -> "••••-••••", "1234 5678" -> "•••• ••••").
 */
export function maskRecoveryCode(code: string): string {
  return code.replace(/[^\s-]/g, '•');
}

/**
 * Computes total, unused, and used counts for an account's recovery codes.
 */
export function getRecoveryCodeStats(codes?: RecoveryCode[]): {
  total: number;
  unused: number;
  used: number;
} {
  if (!codes || codes.length === 0) {
    return { total: 0, unused: 0, used: 0 };
  }
  let used = 0;
  for (const entry of codes) {
    if (entry.used) used++;
  }
  return {
    total: codes.length,
    unused: codes.length - used,
    used,
  };
}
