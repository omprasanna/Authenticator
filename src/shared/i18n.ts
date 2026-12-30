import {
  isRtlLocale,
  resolveLocale,
  translateMessage,
  type MessageKey,
} from '../core/i18n';
import type { LanguagePreference, SupportedLocale } from '../core/types';
import { ext } from './browser';

export function getBrowserUiLanguage(): string {
  try {
    const extLang = ext.i18n?.getUILanguage?.();
    if (extLang) return extLang;
  } catch {
    // Ignore when i18n API is unavailable in tests
  }
  return globalThis.navigator?.language ?? 'en';
}

export function getEffectiveLocale(pref: LanguagePreference = 'auto'): SupportedLocale {
  return resolveLocale(pref, getBrowserUiLanguage());
}

export function t(
  key: MessageKey,
  substitutions?: string | number | Array<string | number>,
  pref: LanguagePreference = 'auto',
): string {
  if (pref === 'auto') {
    try {
      const normalizedSubs =
        substitutions === undefined
          ? undefined
          : Array.isArray(substitutions)
            ? substitutions.map(String)
            : String(substitutions);
      const fromBrowser = ext.i18n?.getMessage?.(key, normalizedSubs);
      if (fromBrowser) {
        return fromBrowser;
      }
    } catch {
      // Fallback to bundled catalogs below
    }
  }
  return translateMessage(getEffectiveLocale(pref), key, substitutions);
}

export function applyDocumentLanguage(
  pref: LanguagePreference,
  titleKey?: MessageKey,
): void {
  if (typeof document === 'undefined') return;
  const locale = getEffectiveLocale(pref);
  document.documentElement.lang = locale.replace('_', '-');
  document.documentElement.dir = isRtlLocale(locale) ? 'rtl' : 'ltr';
  if (titleKey) {
    document.title = t(titleKey, undefined, pref);
  }
}
