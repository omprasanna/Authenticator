import { describe, expect, it } from 'vitest';
import {
  BRAND_ICONS,
  CUSTOM_COLOR_PALETTE,
  getContrastForeground,
  isValidHexColor,
  resolveAccountBadgeColor,
  resolveBrandForAccount,
} from '../src/core/brand-icons';
import { sanitizeAccount } from '../src/core/importers';

describe('brand-icons', () => {
  it('defines valid, unique brand icon entries and palette colors', () => {
    const ids = new Set<string>();
    expect(BRAND_ICONS.length).toBeGreaterThanOrEqual(30);

    for (const brand of BRAND_ICONS) {
      expect(ids.has(brand.id)).toBe(false);
      ids.add(brand.id);
      expect(isValidHexColor(brand.color)).toBe(true);
      expect(brand.paths.length).toBeGreaterThan(0);
      expect(brand.paths.every((p) => p.trim().length > 0)).toBe(true);
      expect(brand.keywords.length).toBeGreaterThan(0);
    }

    for (const hex of CUSTOM_COLOR_PALETTE) {
      expect(isValidHexColor(hex)).toBe(true);
    }
  });

  it('validates 6-digit hex colors strictly', () => {
    expect(isValidHexColor('#4f46e5')).toBe(true);
    expect(isValidHexColor('#ABCDEF')).toBe(true);
    expect(isValidHexColor('  #059669  ')).toBe(true);
    expect(isValidHexColor('#fff')).toBe(false);
    expect(isValidHexColor('4f46e5')).toBe(false);
    expect(isValidHexColor('red')).toBe(false);
    expect(isValidHexColor('#12345g')).toBe(false);
    expect(isValidHexColor('')).toBe(false);
    expect(isValidHexColor(undefined)).toBe(false);
  });

  it('matches major issuers, subdomains, and Steam OTP type', () => {
    expect(resolveBrandForAccount({ issuer: 'GitHub', domains: [], type: 'totp' })?.id).toBe('github');
    expect(resolveBrandForAccount({ issuer: 'My Corp SSO', domains: ['gist.github.com'], type: 'totp' })?.id).toBe('github');
    expect(resolveBrandForAccount({ issuer: 'AWS Console', domains: [], type: 'totp' })?.id).toBe('aws');
    expect(resolveBrandForAccount({ issuer: 'Gmail', domains: [], type: 'totp' })?.id).toBe('google');
    expect(resolveBrandForAccount({ issuer: 'Vaultwarden', domains: [], type: 'totp' })?.id).toBe('bitwarden');
    expect(resolveBrandForAccount({ issuer: 'Gaming Account', domains: [], type: 'steam' })?.id).toBe('steam');
    expect(resolveBrandForAccount({ issuer: 'Unknown Private App', domains: ['example.internal'], type: 'totp' })).toBeNull();
  });

  it('does not false-match short keyword "x" inside other words', () => {
    expect(resolveBrandForAccount({ issuer: 'Dropbox', domains: [], type: 'totp' })?.id).toBe('dropbox');
    expect(resolveBrandForAccount({ issuer: 'Xbox', domains: [], type: 'totp' })?.id).toBe('microsoft');
    expect(resolveBrandForAccount({ issuer: 'Nextcloud', domains: [], type: 'totp' })).toBeNull();
    expect(resolveBrandForAccount({ issuer: 'X', domains: [], type: 'totp' })?.id).toBe('x');
    expect(resolveBrandForAccount({ issuer: 'X (Personal)', domains: [], type: 'totp' })?.id).toBe('x');
  });

  it('does not false-match 3-4 letter keywords inside unrelated words', () => {
    expect(resolveBrandForAccount({ issuer: 'MetaMask', domains: [], type: 'totp' })).toBeNull();
    expect(resolveBrandForAccount({ issuer: 'Metabase', domains: [], type: 'totp' })).toBeNull();
    expect(resolveBrandForAccount({ issuer: 'OpenPM', domains: [], type: 'totp' })).toBeNull();
    expect(resolveBrandForAccount({ issuer: 'Laws', domains: [], type: 'totp' })).toBeNull();
    expect(resolveBrandForAccount({ issuer: 'Arbeitszeit', domains: [], type: 'totp' })).toBeNull();

    expect(resolveBrandForAccount({ issuer: 'Meta Business', domains: [], type: 'totp' })?.id).toBe('meta');
    expect(resolveBrandForAccount({ issuer: 'AWS Console', domains: [], type: 'totp' })?.id).toBe('aws');
    expect(resolveBrandForAccount({ issuer: 'npm Registry', domains: [], type: 'totp' })?.id).toBe('npm');
    expect(resolveBrandForAccount({ issuer: 'npmjs.com', domains: [], type: 'totp' })?.id).toBe('npm');
    expect(resolveBrandForAccount({ issuer: 'Jira Cloud', domains: [], type: 'totp' })?.id).toBe('atlassian');
  });

  it('chooses legible foreground contrast for badge backgrounds', () => {
    for (const brand of BRAND_ICONS) {
      expect(getContrastForeground(brand.color)).toBe('#ffffff');
    }
    for (const hex of CUSTOM_COLOR_PALETTE) {
      expect(getContrastForeground(hex)).toBe('#ffffff');
    }
    expect(getContrastForeground('#ffffff')).toBe('#0f172a');
    expect(getContrastForeground('#facc15')).toBe('#0f172a');
    expect(getContrastForeground('#e5e7eb')).toBe('#0f172a');
    expect(getContrastForeground('not-a-hex')).toBe('#ffffff');
  });

  it('prioritizes custom hex color, then brand color, then hash fallback', () => {
    const fallback = () => '#112233';

    expect(
      resolveAccountBadgeColor(
        { issuer: 'GitHub', domains: [], type: 'totp', color: '#E11D48' },
        fallback,
      ),
    ).toBe('#e11d48');

    expect(
      resolveAccountBadgeColor(
        { issuer: 'GitHub', domains: [], type: 'totp', color: 'not-a-hex' },
        fallback,
      ),
    ).toBe('#24292f');

    expect(
      resolveAccountBadgeColor(
        { issuer: 'Custom Service', domains: [], type: 'totp' },
        fallback,
      ),
    ).toBe('#112233');
  });

  it('sanitizes account custom color in importers', () => {
    const base = {
      type: 'totp',
      issuer: 'GitHub',
      label: 'dev@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
    };

    const withValid = sanitizeAccount({ ...base, color: '  #4F46E5 ' });
    expect(withValid?.color).toBe('#4f46e5');

    const withInvalid = sanitizeAccount({ ...base, color: '#fff' });
    expect(withInvalid).not.toBeNull();
    expect('color' in (withInvalid as object)).toBe(false);

    const withEmpty = sanitizeAccount({ ...base, color: '' });
    expect(withEmpty).not.toBeNull();
    expect('color' in (withEmpty as object)).toBe(false);
  });
});
