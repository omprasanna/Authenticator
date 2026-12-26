import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LANGUAGE_OPTIONS,
  LOCALE_CATALOGS,
  SUPPORTED_LOCALES,
  normalizeLanguagePreference,
  resolveLocale,
  translateMessage,
} from '../src/core/i18n';

const ROOT = process.cwd();

describe('i18n _locales catalogs', () => {
  it('maintains exact key parity, valid keys, non-empty messages, and <= 132 char descriptions across all locales', () => {
    const enKeys = Object.keys(LOCALE_CATALOGS.en).sort();
    expect(enKeys.length).toBeGreaterThan(50);

    for (const locale of SUPPORTED_LOCALES) {
      const catalog = LOCALE_CATALOGS[locale];
      expect(Object.keys(catalog).sort()).toEqual(enKeys);
      for (const [key, entry] of Object.entries(catalog)) {
        expect(key).toMatch(/^[A-Za-z0-9_@]+$/);
        expect(typeof entry.message).toBe('string');
        expect(entry.message.trim().length).toBeGreaterThan(0);
      }
      expect(catalog.extDescription.message.length).toBeLessThanOrEqual(132);
    }

    expect(LANGUAGE_OPTIONS.map((o) => o.value)).toEqual(SUPPORTED_LOCALES);
  });

  it('references valid __MSG_*__ tokens in manifests/base.json with default_locale "en"', () => {
    const baseManifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'manifests/base.json'), 'utf8'),
    );
    expect(baseManifest.default_locale).toBe('en');

    const raw = JSON.stringify(baseManifest);
    const matches = Array.from(raw.matchAll(/__MSG_([A-Za-z0-9_@]+)__/g), (m) => m[1]);
    expect(matches.length).toBeGreaterThanOrEqual(5);
    for (const key of matches) {
      expect(LOCALE_CATALOGS.en[key]?.message).toBeTruthy();
    }
  });
});

describe('i18n helpers', () => {
  it('normalizes language preferences and resolves browser locales with regional fallbacks', () => {
    expect(normalizeLanguagePreference('es')).toBe('es');
    expect(normalizeLanguagePreference('ja')).toBe('ja');
    expect(normalizeLanguagePreference('auto')).toBe('auto');
    expect(normalizeLanguagePreference('zz')).toBe('auto');
    expect(normalizeLanguagePreference(null)).toBe('auto');

    expect(resolveLocale('fr', 'en-US')).toBe('fr');
    expect(resolveLocale('auto', 'es-MX')).toBe('es');
    expect(resolveLocale('auto', 'fr_CA')).toBe('fr');
    expect(resolveLocale('auto', 'ja-JP')).toBe('ja');
    expect(resolveLocale('auto', 'pt-BR')).toBe('en');
    expect(resolveLocale('auto', '')).toBe('en');
  });

  it('translates messages and substitutes $1 placeholders cleanly', () => {
    expect(translateMessage('en', 'allFilter', 12)).toBe('All (12)');
    expect(translateMessage('es', 'allFilter', 12)).toBe('Todas (12)');
    expect(translateMessage('fr', 'trashLabel', 3)).toBe('Corbeille (3)');
    expect(translateMessage('de', 'clockOffsetBadge', '+15s')).toBe('Uhr +15s');
    expect(translateMessage('ja', 'navAccounts', 5)).toBe('アカウント (5)');
    expect(translateMessage('hi', 'scanBtn')).toBe('स्कैन');
    expect(translateMessage('en', 'noSearchMatch', 'GitHub')).toBe('No accounts match "GitHub".');
  });
});
