import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LANGUAGE_OPTIONS,
  LOCALE_CATALOGS,
  SUPPORTED_LOCALES,
  isRtlLocale,
  normalizeLanguagePreference,
  resolveLocale,
  translateMessage,
} from '../src/core/i18n';
import { applyDocumentLanguage } from '../src/shared/i18n';

const ROOT = process.cwd();

describe('i18n _locales catalogs', () => {
  it('maintains exact key parity, valid keys, non-empty messages, and <= 132 char descriptions across all locales', () => {
    expect(SUPPORTED_LOCALES.length).toBe(13);
    const enKeys = Object.keys(LOCALE_CATALOGS.en).sort();
    expect(enKeys.length).toBeGreaterThan(50);

    for (const locale of SUPPORTED_LOCALES) {
      const catalog = LOCALE_CATALOGS[locale];
      expect(catalog).toBeDefined();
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
    expect(normalizeLanguagePreference('pt_BR')).toBe('pt_BR');
    expect(normalizeLanguagePreference('pt-br')).toBe('pt_BR');
    expect(normalizeLanguagePreference('zh_CN')).toBe('zh_CN');
    expect(normalizeLanguagePreference('auto')).toBe('auto');
    expect(normalizeLanguagePreference('zz')).toBe('auto');
    expect(normalizeLanguagePreference(null)).toBe('auto');

    expect(resolveLocale('fr', 'en-US')).toBe('fr');
    expect(resolveLocale('auto', 'es-MX')).toBe('es');
    expect(resolveLocale('auto', 'fr_CA')).toBe('fr');
    expect(resolveLocale('auto', 'ja-JP')).toBe('ja');
    expect(resolveLocale('auto', 'pt-BR')).toBe('pt_BR');
    expect(resolveLocale('auto', 'pt_BR')).toBe('pt_BR');
    expect(resolveLocale('auto', 'pt')).toBe('pt_BR');
    expect(resolveLocale('auto', 'zh-CN')).toBe('zh_CN');
    expect(resolveLocale('auto', 'zh')).toBe('zh_CN');
    expect(resolveLocale('auto', 'ko-KR')).toBe('ko');
    expect(resolveLocale('auto', 'ko')).toBe('ko');
    expect(resolveLocale('auto', 'tr-TR')).toBe('tr');
    expect(resolveLocale('auto', 'tr')).toBe('tr');
    expect(resolveLocale('auto', 'pl-PL')).toBe('pl');
    expect(resolveLocale('auto', 'pl')).toBe('pl');
    expect(resolveLocale('auto', 'id-ID')).toBe('id');
    expect(resolveLocale('auto', 'id')).toBe('id');
    expect(resolveLocale('auto', 'ar-SA')).toBe('ar');
    expect(resolveLocale('auto', 'ar')).toBe('ar');
    expect(resolveLocale('auto', '')).toBe('en');
  });

  it('correctly detects RTL locales', () => {
    expect(isRtlLocale('ar')).toBe(true);
    expect(isRtlLocale('ar-SA')).toBe(true);
    expect(isRtlLocale('ar_EG')).toBe(true);
    expect(isRtlLocale('en')).toBe(false);
    expect(isRtlLocale('pt_BR')).toBe(false);
    expect(isRtlLocale('zh_CN')).toBe(false);
    expect(isRtlLocale('')).toBe(false);
  });

  it('translates messages and substitutes $1 placeholders cleanly across languages', () => {
    expect(translateMessage('en', 'allFilter', 12)).toBe('All (12)');
    expect(translateMessage('es', 'allFilter', 12)).toBe('Todas (12)');
    expect(translateMessage('fr', 'trashLabel', 3)).toBe('Corbeille (3)');
    expect(translateMessage('de', 'clockOffsetBadge', '+15s')).toBe('Uhr +15s');
    expect(translateMessage('ja', 'navAccounts', 5)).toBe('アカウント (5)');
    expect(translateMessage('hi', 'scanBtn')).toBe('स्कैन');
    expect(translateMessage('pt_BR', 'allFilter', 12)).toBe('Todas (12)');
    expect(translateMessage('zh_CN', 'navAccounts', 5)).toBe('账户 (5)');
    expect(translateMessage('ko', 'navAccounts', 5)).toBe('계정 (5)');
    expect(translateMessage('tr', 'allFilter', 12)).toBe('Tümü (12)');
    expect(translateMessage('pl', 'allFilter', 12)).toBe('Wszystkie (12)');
    expect(translateMessage('id', 'allFilter', 12)).toBe('Semua (12)');
    expect(translateMessage('ar', 'allFilter', 12)).toBe('الكل (12)');
    expect(translateMessage('en', 'noSearchMatch', 'GitHub')).toBe('No accounts match "GitHub".');
  });

  it('applies document language and dir attribute', () => {
    const fakeDoc = {
      documentElement: {
        lang: '',
        dir: '',
      },
      title: '',
    };
    const origDoc = globalThis.document;
    try {
      (globalThis as unknown as { document: unknown }).document = fakeDoc;

      applyDocumentLanguage('ar');
      expect(fakeDoc.documentElement.lang).toBe('ar');
      expect(fakeDoc.documentElement.dir).toBe('rtl');

      applyDocumentLanguage('pt_BR');
      expect(fakeDoc.documentElement.lang).toBe('pt-BR');
      expect(fakeDoc.documentElement.dir).toBe('ltr');

      applyDocumentLanguage('zh_CN');
      expect(fakeDoc.documentElement.lang).toBe('zh-CN');
      expect(fakeDoc.documentElement.dir).toBe('ltr');

      applyDocumentLanguage('en');
      expect(fakeDoc.documentElement.lang).toBe('en');
      expect(fakeDoc.documentElement.dir).toBe('ltr');
    } finally {
      (globalThis as unknown as { document: unknown }).document = origDoc;
    }
  });
});

