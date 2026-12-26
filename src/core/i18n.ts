import deMessages from '../../public/_locales/de/messages.json';
import enMessages from '../../public/_locales/en/messages.json';
import esMessages from '../../public/_locales/es/messages.json';
import frMessages from '../../public/_locales/fr/messages.json';
import hiMessages from '../../public/_locales/hi/messages.json';
import jaMessages from '../../public/_locales/ja/messages.json';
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
];

export const LANGUAGE_OPTIONS: readonly { value: LanguagePreference; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'fr', label: 'Français' },
  { value: 'de', label: 'Deutsch' },
  { value: 'hi', label: 'हिन्दी' },
  { value: 'ja', label: '日本語' },
];

export const LOCALE_CATALOGS: Record<SupportedLocale, MessageCatalog> = {
  en: enMessages,
  es: esMessages,
  fr: frMessages,
  de: deMessages,
  hi: hiMessages,
  ja: jaMessages,
};

const SUPPORTED_SET = new Set<string>(SUPPORTED_LOCALES);

export function normalizeLanguagePreference(value: unknown): LanguagePreference {
  if (typeof value === 'string' && SUPPORTED_SET.has(value)) {
    return value as SupportedLocale;
  }
  return 'auto';
}

export function resolveLocale(
  pref: LanguagePreference,
  browserLanguage = 'en',
): SupportedLocale {
  if (pref !== 'auto' && SUPPORTED_SET.has(pref)) {
    return pref;
  }
  const normalized = (browserLanguage || 'en').trim().toLowerCase().replace(/_/g, '-');
  if (SUPPORTED_SET.has(normalized)) {
    return normalized as SupportedLocale;
  }
  const base = normalized.split('-')[0];
  if (SUPPORTED_SET.has(base)) {
    return base as SupportedLocale;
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
