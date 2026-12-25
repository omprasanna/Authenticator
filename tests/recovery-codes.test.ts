import { describe, expect, it } from 'vitest';
import {
  appendRecoveryCodes,
  getRecoveryCodeStats,
  maskRecoveryCode,
  parseRecoveryCodesInput,
  sanitizeRecoveryCodes,
} from '../src/core/recovery-codes';
import type { RecoveryCode } from '../src/core/types';

describe('recovery-codes helpers', () => {
  it('parses multiline, comma/semicolon, bulleted, numbered, and spaced codes with case-insensitive dedupe', () => {
    const raw = `
      1. ABCD-EFGH
      2) 1234 5678
      - abcd-efgh
      • WXYZ-9876, QWER-1111;
      * 1234   5678

    `;
    expect(parseRecoveryCodesInput(raw)).toEqual([
      'ABCD-EFGH',
      '1234 5678',
      'WXYZ-9876',
      'QWER-1111',
    ]);
  });

  it('appends only new codes and reports skipped duplicates', () => {
    const existing: RecoveryCode[] = [
      { id: 'c1', code: 'AAAA-1111', used: true, usedAt: 100 },
    ];
    const result = appendRecoveryCodes(existing, 'aaaa-1111\nBBBB-2222\nbbbb-2222\nCCCC-3333');

    expect(result.addedCount).toBe(2);
    expect(result.skippedDuplicates).toBe(2);
    expect(result.next).toHaveLength(3);
    expect(result.next[0]).toEqual(existing[0]);
    expect(result.next[1]).toMatchObject({ code: 'BBBB-2222', used: false });
    expect(result.next[2]).toMatchObject({ code: 'CCCC-3333', used: false });
    expect(new Set(result.next.map((c) => c.id)).size).toBe(3);
  });

  it('sanitizes recovery code objects and plain strings, dedupes ids/codes, normalizes newlines, and drops invalid entries', () => {
    const sanitized = sanitizeRecoveryCodes([
      { id: 'dup', code: '  CODE-1  ', used: true, usedAt: 12345 },
      { id: 'dup', code: 'CODE-2', used: false, usedAt: 99999 },
      '  CODE-3\r\nPART  ',
      { id: 'dupe-code', code: 'code-1', used: false },
      { code: '   ' },
      null,
      42,
    ]);

    expect(sanitized).toHaveLength(3);
    expect(sanitized[0]).toEqual({ id: 'dup', code: 'CODE-1', used: true, usedAt: 12345 });
    expect(sanitized[1]).toMatchObject({ code: 'CODE-2', used: false });
    expect(sanitized[1].id).not.toBe('dup');
    expect(sanitized[1].usedAt).toBeUndefined();
    expect(sanitized[2]).toMatchObject({ code: 'CODE-3 PART', used: false });
  });

  it('returns empty array for non-array input', () => {
    expect(sanitizeRecoveryCodes(undefined)).toEqual([]);
    expect(sanitizeRecoveryCodes('not-an-array')).toEqual([]);
  });

  it('masks characters while preserving spaces and hyphens', () => {
    expect(maskRecoveryCode('ABCD-EFGH')).toBe('••••-••••');
    expect(maskRecoveryCode('1234 5678')).toBe('•••• ••••');
    expect(maskRecoveryCode('ab12cd')).toBe('••••••');
  });

  it('computes total, unused, and used stats accurately', () => {
    expect(getRecoveryCodeStats(undefined)).toEqual({ total: 0, unused: 0, used: 0 });
    expect(getRecoveryCodeStats([])).toEqual({ total: 0, unused: 0, used: 0 });
    expect(
      getRecoveryCodeStats([
        { id: '1', code: 'A', used: false },
        { id: '2', code: 'B', used: true, usedAt: 1 },
        { id: '3', code: 'C', used: false },
      ]),
    ).toEqual({ total: 3, unused: 2, used: 1 });
  });
});
