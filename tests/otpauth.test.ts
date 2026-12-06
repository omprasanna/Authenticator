import { describe, expect, it } from 'vitest';
import { buildOtpAuthUri, parseOtpAuthUri } from '../src/core/otpauth';

describe('otpauth:// URI parser and builder', () => {
  it('parses standard TOTP URI with issuer prefix and parameters', () => {
    const uri =
      'otpauth://totp/GitHub:alice%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&algorithm=SHA256&digits=8&period=60';
    const parsed = parseOtpAuthUri(uri);
    expect(parsed).toEqual({
      type: 'totp',
      issuer: 'GitHub',
      label: 'alice@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-256',
      digits: 8,
      period: 60,
      counter: 0,
    });

    const rebuilt = buildOtpAuthUri(parsed);
    expect(parseOtpAuthUri(rebuilt)).toEqual(parsed);
  });

  it('parses HOTP URI with counter', () => {
    const parsed = parseOtpAuthUri(
      'otpauth://hotp/CorpVPN:bob?secret=MZXW6YTBOI&counter=42',
    );
    expect(parsed.type).toBe('hotp');
    expect(parsed.counter).toBe(42);
    expect(parsed.issuer).toBe('CorpVPN');
    expect(parsed.label).toBe('bob');
  });

  it('detects Steam Guard URIs', () => {
    const parsed = parseOtpAuthUri(
      'otpauth://totp/Steam:gamer123?secret=JBSWY3DPEHPK3PXP&issuer=Steam&digits=5&encoder=steam',
    );
    expect(parsed.type).toBe('steam');
    expect(parsed.digits).toBe(5);
  });

  it('rejects non-otpauth URIs or invalid secrets', () => {
    expect(() => parseOtpAuthUri('https://example.com')).toThrow();
    expect(() => parseOtpAuthUri('otpauth://totp/Test?secret=INVALID01')).toThrow();
  });
});
