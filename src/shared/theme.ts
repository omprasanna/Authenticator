import type { ThemePreference } from '../core/types';

/**
 * Applies the user's color-scheme preference to <meta name="color-scheme"> and :root[data-theme].
 */
export function applyTheme(theme: ThemePreference): void {
  const metaContent = theme === 'system' ? 'light dark' : theme;
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    document.head.appendChild(meta);
  }
  meta.content = metaContent;

  if (theme === 'system') {
    delete document.documentElement.dataset.theme;
  } else {
    document.documentElement.dataset.theme = theme;
  }
}
