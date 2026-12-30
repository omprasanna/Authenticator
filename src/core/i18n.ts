import arMessages from '../../public/_locales/ar/messages.json';
import deMessages from '../../public/_locales/de/messages.json';
import enMessages from '../../public/_locales/en/messages.json';
import esMessages from '../../public/_locales/es/messages.json';
import frMessages from '../../public/_locales/fr/messages.json';
import hiMessages from '../../public/_locales/hi/messages.json';
import idMessages from '../../public/_locales/id/messages.json';
import jaMessages from '../../public/_locales/ja/messages.json';
import koMessages from '../../public/_locales/ko/messages.json';
import plMessages from '../../public/_locales/pl/messages.json';
import ptBrMessages from '../../public/_locales/pt_BR/messages.json';
import trMessages from '../../public/_locales/tr/messages.json';
import zhCnMessages from '../../public/_locales/zh_CN/messages.json';
import type { LanguagePreference, SupportedLocale } from './types';

export type MessageKey = keyof typeof enMessages;

interface MessageEntry {
  message: string;
}

type MessageCatalog = Record<string, MessageEntry>;

export const SUPPORTED_LOCALES: readonly SupportedLocale[] = [
  'en',
  'es',
  'fr',
  'de',
  'hi',
  'ja',
  'pt_BR',
  'zh_CN',
  'ko',
  'tr',
  'pl',
  'id',
  'ar',
];

export const LANGUAGE_OPTIONS: readonly { value: LanguagePreference; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'ja', label: '日本語' },
  { value: 'pt_BR', label: 'Português (Brasil)' },
  { value: 'zh_CN', label: '简体中文' },
  { value: 'ko', label: '한국어' },
  { value: 'tr', label: 'Türkçe' },
  { value: 'pl', label: 'Polski' },
  { value: 'id', label: 'Bahasa Indonesia' },
  { value: 'ar', label: 'العربية' },
];

export const LOCALE_CATALOGS: Record<SupportedLocale, MessageCatalog> = {
  en: enMessages,
  es: esMessages,
  fr: frMessages,
  de: deMessages,
  hi: hiMessages,
  ja: jaMessages,
  pt_BR: ptBrMessages,
  zh_CN: zhCnMessages,
  ko: koMessages,
  tr: trMessages,
  pl: plMessages,
  id: idMessages,
  ar: arMessages,
};

const SUPPORTED_SET = new Set<string>(SUPPORTED_LOCALES);

const LOCALE_ALIASES: Record<string, SupportedLocale> = {
  en: 'en',
  es: 'es',
  fr: 'fr',
  de: 'de',
  hi: 'hi',
  ja: 'ja',
  pt: 'pt_BR',
  'pt-br': 'pt_BR',
  'pt-pt': 'pt_BR',
  'pt_br': 'pt_BR',
  zh: 'zh_CN',
  'zh-cn': 'zh_CN',
  'zh-hans': 'zh_CN',
  'zh-sg': 'zh_CN',
  'zh_cn': 'zh_CN',
  ko: 'ko',
  'ko-kr': 'ko',
  tr: 'tr',
  'tr-tr': 'tr',
  pl: 'pl',
  'pl-pl': 'pl',
  id: 'id',
  'id-id': 'id',
  ar: 'ar',
};

export function isRtlLocale(locale: string): boolean {
  const norm = (locale || '').trim().toLowerCase().replace(/_/g, '-');
  return norm === 'ar' || norm.startsWith('ar-');
}

export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  if (typeof value === 'string') {
    if (SUPPORTED_SET.has(value)) {
      return value as SupportedLocale;
    }
    const alias = LOCALE_ALIASES[value.toLowerCase().replace(/_/g, '-')];
    if (alias) {
      return alias;
    }
  }
  return 'auto';
}

export function resolveLocale(
  pref: LanguagePreference,
  browserLanguage = 'en',
): SupportedLocale {
  if (pref !== 'auto') {
    if (SUPPORTED_SET.has(pref)) {
      return pref;
    }
    const alias = LOCALE_ALIASES[pref.toLowerCase().replace(/_/g, '-')];
    if (alias) {
      return alias;
    }
  }
  const normalized = (browserLanguage || 'en').trim().toLowerCase().replace(/_/g, '-');
  if (LOCALE_ALIASES[normalized]) {
    return LOCALE_ALIASES[normalized];
  }
  const base = normalized.split('-')[0];
  if (LOCALE_ALIASES[base]) {
    return LOCALE_ALIASES[base];
  }
  return 'en';
}

export function translateMessage(
  locale: SupportedLocale,
  key: MessageKey,
  substitutions?: string | number | Array<string | number>,
): string {
  const catalog = LOCALE_CATALOGS[locale] ?? LOCALE_CATALOGS.en;
  const template = catalog[key]?.message ?? LOCALE_CATALOGS.en[key]?.message ?? key;
  if (substitutions === undefined) {
    return template.replace(/\$\$/g, '$');
  }
  const list = Array.isArray(substitutions) ? substitutions : [substitutions];
  return template.replace(/\$\$|\$([1-9])/g, (match, digit?: string) => {
    if (match === '$$') return '$';
    const idx = Number(digit) - 1;
    return idx >= 0 && idx < list.length ? String(list[idx]) : '';
  });
}
