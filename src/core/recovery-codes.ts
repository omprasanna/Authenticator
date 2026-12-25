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

const PROSE_WORDS = new Set([
  'keep',
  'your',
  'code',
  'codes',
  'safe',
  'save',
  'here',
  'each',
  'only',
  'used',
  'once',
  'time',
  'need',
  'more',
  'date',
  'this',
  'that',
  'with',
  'from',
  'have',
  'they',
  'them',
  'when',
  'will',
  'lost',
  'back',
  'backup',
  'recovery',
  'factor',
  'single',
  'account',
  'store',
  'these',
  'print',
  'secure',
  'warning',
  'important',
  'note',
  'notes',
  'please',
  'never',
  'share',
]);

function hasConsistentAlphaCase(parts: string[]): boolean {
  return parts.every((p) => /^[a-z]+$/.test(p)) || parts.every((p) => /^[A-Z]+$/.test(p));
}

function looksLikeRecoveryCode(candidate: string): boolean {
  if (!candidate || candidate.length < 4 || candidate.length > 64) {
    return false;
  }
  const lower = candidate.toLowerCase();
  if (lower.includes('://') || lower.includes('www.') || candidate.includes('@')) {
    return false;
  }
  if (/[?!.:()]/.test(candidate)) {
    return false;
  }

  const tokens = candidate.split(' ').filter(Boolean);
  if (tokens.length === 1) {
    const token = tokens[0];
    if (!/^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/.test(token)) return false;
    if (/^\d+$/.test(token)) return token.length >= 6;
    if (/[-_]/.test(token)) {
      const parts = token.split(/[-_]/);
      if (parts.some((p) => PROSE_WORDS.has(p.toLowerCase()))) return false;
      if (/\d/.test(token)) return token.length >= 6;
      if (parts.some((p) => /^[A-Z][a-z]+$/.test(p))) return false;
      return (
        parts.every((p) => p.length === parts[0].length && p.length >= 4) &&
        hasConsistentAlphaCase(parts)
      );
    }
    return token.length >= 6 && /\d/.test(token);
  }

  if (tokens.length >= 2 && tokens.length <= 6) {
    if (!tokens.every((t) => /^[A-Za-z0-9-]+$/.test(t))) return false;
    if (tokens.some((t) => PROSE_WORDS.has(t.toLowerCase()))) return false;
    if (tokens.every((t) => /^\d+$/.test(t))) {
      const totalDigits = tokens.reduce((sum, t) => sum + t.length, 0);
      return tokens.every((t) => t.length >= 2) && totalDigits >= 6;
    }
    if (tokens.every((t) => /\d/.test(t) && t.length >= 3)) {
      return true;
    }
    if (tokens.every((t) => /^[A-Za-z]+$/.test(t))) {
      return (
        tokens.every((t) => t.length === tokens[0].length && t.length >= 4) &&
        hasConsistentAlphaCase(tokens)
      );
    }
    return false;
  }

  return false;
}

function extractFileCodeCandidates(rawText: string): string[] {
  const withoutBom = rawText.replace(/^\uFEFF/, '');
  const lines = withoutBom.split(/\r?\n/);
  const candidates: string[] = [];

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine || trimmedLine.startsWith('#') || trimmedLine.startsWith('//')) {
      continue;
    }

    const lowerLine = trimmedLine.toLowerCase();
    // Skip metadata / prose lines such as "Date: Dec 25, 2026" or "Visit https://..."
    if (
      lowerLine.includes('://') ||
      lowerLine.includes('www.') ||
      trimmedLine.includes('@') ||
      /[:?!]/.test(trimmedLine)
    ) {
      continue;
    }

    const segments = trimmedLine.split(/\t| {2,}|[,;]+/);
    for (const seg of segments) {
      const cleaned = normalizeRecoveryCodeLine(seg);
      if (!looksLikeRecoveryCode(cleaned)) continue;
      candidates.push(cleaned);
    }
  }

  return candidates;
}

/**
 * Extracts recovery codes from a downloaded provider `.txt` file (GitHub, Google,
 * Discord, Proton, Cloudflare, etc.), skipping headers, comments, URLs, emails,
 * and prose notes while supporting two-column layouts and bullet/number prefixes.
 */
export function parseRecoveryCodesFileText(rawText: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const code of extractFileCodeCandidates(rawText)) {
    const key = code.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(code);
  }

  return result;
}

/**
 * Parses a `.txt` recovery codes file and appends new unique codes to `existing`.
 */
export function appendRecoveryCodesFromFile(
  existing: RecoveryCode[],
  rawText: string,
): { next: RecoveryCode[]; addedCount: number; skippedDuplicates: number } {
  const candidates = extractFileCodeCandidates(rawText);
  const existingKeys = new Set(existing.map((item) => item.code.trim().toLowerCase()));
  const added: RecoveryCode[] = [];

  for (const code of candidates) {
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
    skippedDuplicates: Math.max(0, candidates.length - added.length),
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
