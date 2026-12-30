import type { Account } from './types';

export interface BrandDefinition {
  id: string;
  name: string;
  color: string;
  keywords: readonly string[];
  domains?: readonly string[];
  /** SVG path `d` strings rendered inside a 24x24 viewBox */
  paths: readonly string[];
  /** If true, render paths with stroke instead of fill */
  strokeOnly?: boolean;
}

/** Curated accessible badge colors with good contrast against white icons/initials */
export const CUSTOM_COLOR_PALETTE: readonly string[] = [
  '#4f46e5', // Indigo
  '#7c3aed', // Violet
  '#2563eb', // Blue
  '#0891b2', // Cyan
  '#059669', // Emerald
  '#65a30d', // Lime
  '#d97706', // Amber
  '#ea580c', // Orange
  '#e11d48', // Rose
  '#475569', // Slate
];

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim());
}

/**
 * Picks a legible foreground color (`#0f172a` or `#ffffff`) for a hex badge background.
 */
export function getContrastForeground(hexColor: string): '#ffffff' | '#0f172a' {
  const clean = hexColor.trim();
  if (!HEX_COLOR_RE.test(clean)) return '#ffffff';
  const r = parseInt(clean.slice(1, 3), 16) / 255;
  const g = parseInt(clean.slice(3, 5), 16) / 255;
  const b = parseInt(clean.slice(5, 7), 16) / 255;
  const linearize = (c: number) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const luminance =
    0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
  return luminance > 0.45 ? '#0f172a' : '#ffffff';
}

/**
 * Local inline SVG brand icon pack (24x24 viewBox, zero external network requests).
 */
export const BRAND_ICONS: readonly BrandDefinition[] = [
  {
    id: 'github',
    name: 'GitHub',
    color: '#24292f',
    keywords: ['github'],
    domains: ['github.com', 'gist.github.com'],
    paths: [
      'M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z',
    ],
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    color: '#c2410c',
    keywords: ['gitlab'],
    domains: ['gitlab.com'],
    paths: [
      'M22.65 14.39 12 22.13 1.35 14.39a.84.84 0 0 1-.3-.94l1.22-3.78 2.44-7.51A.42.42 0 0 1 5.1 1.9a.43.43 0 0 1 .41.29l2.44 7.49h8.1l2.44-7.49a.43.43 0 0 1 .8 0l2.44 7.51 1.22 3.78a.84.84 0 0 1-.3.94Z',
    ],
  },
  {
    id: 'google',
    name: 'Google',
    color: '#2563eb',
    keywords: ['google', 'gmail', 'youtube', 'google workspace'],
    domains: ['google.com', 'accounts.google.com', 'youtube.com', 'gmail.com'],
    paths: [
      'M21.35 11.1H12v3.2h5.38c-.23 1.48-1.72 4.34-5.38 4.34-3.24 0-5.88-2.68-5.88-5.99s2.64-5.99 5.88-5.99c1.84 0 3.07.79 3.78 1.47l2.58-2.49C16.71 4.1 14.57 3.15 12 3.15 7.11 3.15 3.15 7.11 3.15 12S7.11 20.85 12 20.85c5.11 0 8.5-3.59 8.5-8.65 0-.58-.06-1.02-.15-1.1Z',
    ],
  },
  {
    id: 'microsoft',
    name: 'Microsoft',
    color: '#0369a1',
    keywords: ['microsoft', 'outlook', 'office365', 'azure', 'live.com', 'hotmail', 'xbox'],
    domains: ['microsoft.com', 'login.microsoftonline.com', 'live.com', 'outlook.com', 'office.com', 'xbox.com'],
    paths: [
      'M3 3h8.5v8.5H3V3Zm9.5 0H21v8.5h-8.5V3ZM3 12.5h8.5V21H3v-8.5Zm9.5 0H21V21h-8.5v-8.5Z',
    ],
  },
  {
    id: 'apple',
    name: 'Apple',
    color: '#1f2937',
    keywords: ['apple', 'icloud', 'appleid'],
    domains: ['apple.com', 'icloud.com', 'appleid.apple.com'],
    paths: [
      'M16.36 12.48c.02 2.27 1.99 3.02 2.01 3.03-.02.05-.31 1.08-1.04 2.14-.63.92-1.28 1.83-2.31 1.85-1.01.02-1.33-.6-2.49-.6-1.15 0-1.51.58-2.47.62-.99.04-1.75-1-2.38-1.91-1.3-1.88-2.29-5.31-.96-7.62.66-1.15 1.84-1.88 3.12-1.9.97-.02 1.89.66 2.49.66.59 0 1.71-.81 2.88-.69.49.02 1.87.2 2.75 1.49-.07.04-1.64.96-1.6 2.93ZM14.5 6.8c.53-.64.88-1.53.79-2.42-.76.03-1.68.51-2.22 1.15-.49.56-.91 1.47-.8 2.34.85.07 1.71-.43 2.23-1.07Z',
    ],
  },
  {
    id: 'aws',
    name: 'AWS',
    color: '#c2410c',
    keywords: ['aws', 'amazon web services', 'amazon'],
    domains: ['amazon.com', 'aws.amazon.com', 'signin.aws.amazon.com'],
    paths: [
      'M4 15.5c4.2 3.1 10.6 3.5 15.2.9',
      'M16.5 15.6l3.2.5-.9 3.1',
      'M6 12.5 8.5 6l2.5 6.5M6.8 10.5h3.4M13 6l1.5 6.5L16 8l1.5 4.5L19 6',
    ],
    strokeOnly: true,
  },
  {
    id: 'cloudflare',
    name: 'Cloudflare',
    color: '#ea580c',
    keywords: ['cloudflare'],
    domains: ['cloudflare.com', 'dash.cloudflare.com'],
    paths: [
      'M17.5 18H7a4 4 0 0 1-.8-7.92A5.5 5.5 0 0 1 16.8 9a3.5 3.5 0 0 1 3.7 3.5A3.5 3.5 0 0 1 17.5 18Z',
    ],
  },
  {
    id: 'discord',
    name: 'Discord',
    color: '#5865f2',
    keywords: ['discord'],
    domains: ['discord.com', 'discordapp.com'],
    paths: [
      'M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.25a18.3 18.3 0 0 0-5.48 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04A19.7 19.7 0 0 0 3.68 4.37a.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 6 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1-.01-.13c.13-.09.25-.19.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01c.12.1.25.2.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.9a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6.01-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42Z',
    ],
  },
  {
    id: 'stripe',
    name: 'Stripe',
    color: '#635bff',
    keywords: ['stripe'],
    domains: ['stripe.com', 'dashboard.stripe.com'],
    paths: [
      'M13.98 10.67c0-1.1-.9-1.52-2.4-1.52-1.97 0-4.46.6-4.46.6L6.68 6.9s2.24-.75 5.18-.75c3.52 0 5.73 1.72 5.73 4.86 0 4.5-6.28 3.79-6.28 5.79 0 .9.77 1.23 2.02 1.23 1.79 0 3.92-.7 3.92-.7l.48 2.86s-1.93.86-4.74.86c-3.58 0-5.8-1.7-5.8-4.88 0-4.72 6.79-3.93 6.79-5.5Z',
    ],
  },
  {
    id: 'slack',
    name: 'Slack',
    color: '#4a154b',
    keywords: ['slack'],
    domains: ['slack.com'],
    paths: [
      'M6 15a2 2 0 1 1-2-2h2v2Zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5ZM9 6a2 2 0 1 1 2-2v2H9Zm0 1a2 2 0 1 1 0 4H4a2 2 0 1 1 0-4h5Zm9 2a2 2 0 1 1 2 2h-2V9Zm-1 0a2 2 0 1 1-4 0V4a2 2 0 1 1 4 0v5Zm-2 9a2 2 0 1 1-2 2v-2h2Zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5Z',
    ],
  },
  {
    id: 'vercel',
    name: 'Vercel',
    color: '#111827',
    keywords: ['vercel', 'zeit'],
    domains: ['vercel.com'],
    paths: ['M12 4 21 20H3L12 4Z'],
  },
  {
    id: 'netlify',
    name: 'Netlify',
    color: '#0e7490',
    keywords: ['netlify'],
    domains: ['netlify.com', 'app.netlify.com'],
    paths: ['M12 2.5 21.5 12 12 21.5 2.5 12 12 2.5Z'],
  },
  {
    id: 'digitalocean',
    name: 'DigitalOcean',
    color: '#0069ff',
    keywords: ['digitalocean', 'digital ocean'],
    domains: ['digitalocean.com', 'cloud.digitalocean.com'],
    paths: [
      'M12 3a9 9 0 0 1 0 18v-3.5a5.5 5.5 0 1 0-5.5-5.5H3a9 9 0 0 1 9-9Zm-3.5 12.5H12V19H8.5v-3.5Zm-2.5 2h2.5V20H6v-2.5Z',
    ],
  },
  {
    id: 'proton',
    name: 'Proton',
    color: '#6d4aff',
    keywords: ['proton', 'protonmail', 'protonvpn', 'protonpass'],
    domains: ['proton.me', 'protonmail.com', 'account.proton.me'],
    paths: [
      'M4 7.5 12 13l8-5.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7.5Zm0-1A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5L12 11.8 4 6.5Z',
    ],
  },
  {
    id: 'bitwarden',
    name: 'Bitwarden',
    color: '#175ddc',
    keywords: ['bitwarden', 'vaultwarden'],
    domains: ['bitwarden.com', 'vault.bitwarden.com'],
    paths: [
      'M12 2 4 5v6.2c0 5 3.4 9.5 8 10.8 4.6-1.3 8-5.8 8-10.8V5l-8-3Zm0 2.6v14.8c-2.9-1.1-5.5-4.3-5.5-8.2V6.8l5.5-2.2Z',
    ],
  },
  {
    id: '1password',
    name: '1Password',
    color: '#0a65d6',
    keywords: ['1password', 'onepassword'],
    domains: ['1password.com', 'my.1password.com'],
    paths: [
      'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1.5 5.2v2.4l-1.1 1.1 1.1 1.1v5h-3v-5l1.1-1.1-1.1-1.1V7.2h3Z',
    ],
  },
  {
    id: 'steam',
    name: 'Steam',
    color: '#1b2838',
    keywords: ['steam', 'steampowered', 'valve'],
    domains: ['steampowered.com', 'steamcommunity.com'],
    paths: [
      'M12 2a10 10 0 0 0-9.95 9.03l5.37 2.22a2.84 2.84 0 0 1 1.6-.49l2.4-3.48v-.05a3.79 3.79 0 1 1 3.79 3.79h-.09l-3.42 2.45a2.85 2.85 0 0 1-5.65.58L2.24 14.5A10 10 0 1 0 12 2Zm-2.95 14.5a2.14 2.14 0 1 0 2.09-2.19l1.02.42a1.61 1.61 0 1 1-1.22 2.98l-1.06-.44a2.13 2.13 0 0 0-.83-.77Zm6.16-9.81a2.53 2.53 0 1 0 0 5.06 2.53 2.53 0 0 0 0-5.06Zm0 .95a1.58 1.58 0 1 1 0 3.16 1.58 1.58 0 0 1 0-3.16Z',
    ],
  },
  {
    id: 'paypal',
    name: 'PayPal',
    color: '#003087',
    keywords: ['paypal'],
    domains: ['paypal.com'],
    paths: [
      'M7.4 20.5H4.2L6.9 4h6.4c3.4 0 5.5 1.8 5 5-.6 3.5-3.2 5.4-6.9 5.4H9.1l-1.7 6.1Zm3-9.3h1.6c1.9 0 3-.9 3.3-2.4.2-1.3-.6-2-2.2-2h-1.8l-.9 4.4Z',
    ],
  },
  {
    id: 'coinbase',
    name: 'Coinbase',
    color: '#0052ff',
    keywords: ['coinbase'],
    domains: ['coinbase.com'],
    paths: [
      'M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm0 5.2a4.3 4.3 0 0 1 4.1 3h-2.9a1.5 1.5 0 1 0 0 2.6h2.9A4.3 4.3 0 1 1 12 7.7Z',
    ],
  },
  {
    id: 'binance',
    name: 'Binance',
    color: '#b45309',
    keywords: ['binance'],
    domains: ['binance.com', 'binance.us'],
    paths: [
      'M12 2.5 15.8 6.3 13.7 8.4 12 6.7 10.3 8.4 8.2 6.3 12 2.5Zm6.2 6.2L20.3 10.8 18.2 12.9 16.1 10.8 18.2 8.7ZM5.8 8.7 7.9 10.8 5.8 12.9 3.7 10.8 5.8 8.7Zm6.2 1.2 2.1 2.1-2.1 2.1-2.1-2.1 2.1-2.1Zm-1.7 5.7L12 17.3l1.7-1.7 2.1 2.1L12 21.5l-3.8-3.8 2.1-2.1Z',
    ],
  },
  {
    id: 'x',
    name: 'X / Twitter',
    color: '#18181b',
    keywords: ['x', 'twitter'],
    domains: ['x.com', 'twitter.com'],
    paths: [
      'M17.8 3h3l-6.6 7.5L22 21h-6.1l-4.8-6.3L5.6 21H2.5l7.1-8.1L2 3h6.2l4.3 5.7L17.8 3Zm-1.1 16.2h1.7L7.3 4.7H5.5l11.2 14.5Z',
    ],
  },
  {
    id: 'meta',
    name: 'Meta / Facebook / Instagram',
    color: '#0866ff',
    keywords: ['meta', 'facebook', 'instagram', 'whatsapp', 'threads'],
    domains: ['facebook.com', 'instagram.com', 'meta.com', 'threads.net'],
    paths: [
      'M4.5 14.5c0-3.3 1.7-6.5 3.8-6.5 1.7 0 2.9 1.9 3.7 3.6.8-1.7 2-3.6 3.7-3.6 2.1 0 3.8 3.2 3.8 6.5 0 1.9-1 3.5-2.6 3.5-1.7 0-2.9-1.7-4.9-5-2 3.3-3.2 5-4.9 5-1.6 0-2.6-1.6-2.6-3.5Z',
    ],
    strokeOnly: true,
  },
  {
    id: 'reddit',
    name: 'Reddit',
    color: '#ea580c',
    keywords: ['reddit'],
    domains: ['reddit.com'],
    paths: [
      'M19.5 12.2a2.2 2.2 0 0 0-3.7-1.6 9.1 9.1 0 0 0-3.3-.9l.7-3 2.1.5a1.5 1.5 0 1 0 .2-1l-2.5-.6a.5.5 0 0 0-.6.4l-.8 3.7a9.2 9.2 0 0 0-3.4.9 2.2 2.2 0 1 0-2.3 3.7v.3c0 2.8 2.8 5 6.3 5s6.3-2.2 6.3-5v-.3a2.2 2.2 0 0 0 1-1.9Zm-10 .8a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Zm5 0a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Zm-5.1 3.7a.55.55 0 0 1 .77-.06c1.05.87 2.61.87 3.66 0a.55.55 0 1 1 .7.84c-1.45 1.2-3.61 1.2-5.07 0a.55.55 0 0 1-.06-.78Z',
    ],
  },
  {
    id: 'linkedin',
    name: 'LinkedIn',
    color: '#0a66c2',
    keywords: ['linkedin'],
    domains: ['linkedin.com'],
    paths: [
      'M6.5 9.5v9M6.5 6.2v.1M11 18.5v-5.2a3.3 3.3 0 0 1 6.5 0v5.2M11 9.5v9',
    ],
    strokeOnly: true,
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    color: '#0061ff',
    keywords: ['dropbox'],
    domains: ['dropbox.com'],
    paths: [
      'M7.5 3.5 2.5 6.8 7.5 10l5-3.2-5-3.3Zm9 0L11.5 6.8l5 3.2 5-3.2-5-3.3ZM2.5 13.3l5 3.3 5-3.3-5-3.3-5 3.3Zm14-3.3-5 3.3 5 3.3 5-3.3-5-3.3ZM7.5 17.7l5 3.3 5-3.3-5-3.3-5 3.3Z',
    ],
  },
  {
    id: 'notion',
    name: 'Notion',
    color: '#1f2937',
    keywords: ['notion'],
    domains: ['notion.so', 'notion.site'],
    paths: [
      'M5 4h11l3 3v13H8l-3-3V4Zm2 2.5v10.7l1.8 1.3H17V7.8L15.2 6H7Zm2.2 2h1.9l3.1 5.1V8.5h1.6v8h-1.8l-3.2-5.2v5.2H9.2v-8Z',
    ],
  },
  {
    id: 'npm',
    name: 'npm',
    color: '#cb3837',
    keywords: ['npm', 'npmjs'],
    domains: ['npmjs.com'],
    paths: [
      'M3 3h18v18H3V3Zm3.6 3.6v10.8h5.4V9.3h2.7v8.1h2.7V6.6H6.6Z',
    ],
  },
  {
    id: 'atlassian',
    name: 'Atlassian / Jira / Bitbucket',
    color: '#0052cc',
    keywords: ['atlassian', 'jira', 'confluence', 'bitbucket', 'trello'],
    domains: ['atlassian.net', 'atlassian.com', 'id.atlassian.com', 'bitbucket.org', 'trello.com'],
    paths: [
      'M7.8 11.4a.6.6 0 0 0-1 .1L3.1 19a.6.6 0 0 0 .5.9h5.3a.6.6 0 0 0 .6-.5c.5-2.6 0-5.8-1.7-8Zm5-7.4a9.8 9.8 0 0 0-.6 9.5l2.7 5.5a.6.6 0 0 0 .5.4h5.3a.6.6 0 0 0 .5-.9L13.8 4a.6.6 0 0 0-1 0Z',
    ],
  },
  {
    id: 'linear',
    name: 'Linear',
    color: '#5e6ad2',
    keywords: ['linear'],
    domains: ['linear.app'],
    paths: [
      'M3.2 13.8 10.2 20.8A9.5 9.5 0 0 1 3.2 13.8Zm-.2-2.7 9.9 9.9c.7-.1 1.4-.3 2-.6L3.6 9.1c-.3.6-.5 1.3-.6 2Zm1.9-4.1 12.1 12.1c.5-.4 1-.9 1.4-1.4L6.3 5.6c-.5.4-1 .9-1.4 1.4Zm3.2-2.5 11.4 11.4A9.5 9.5 0 0 0 8.1 4.5Z',
    ],
  },
  {
    id: 'supabase',
    name: 'Supabase',
    color: '#059669',
    keywords: ['supabase'],
    domains: ['supabase.com', 'supabase.io'],
    paths: [
      'M13.2 20.8a.8.8 0 0 1-1.4-.5V13h7.3a.8.8 0 0 1 .6 1.3l-6.5 6.5Zm-2.4-17.6a.8.8 0 0 1 1.4.5V11H4.9a.8.8 0 0 1-.6-1.3l6.5-6.5Z',
    ],
  },
  {
    id: 'docker',
    name: 'Docker',
    color: '#1d63ed',
    keywords: ['docker', 'dockerhub'],
    domains: ['docker.com', 'hub.docker.com'],
    paths: [
      'M5 10h2.5v2.2H5V10Zm3 0h2.5v2.2H8V10Zm3 0h2.5v2.2H11V10Zm0-2.7h2.5v2.2H11V7.3Zm3 2.7h2.5v2.2H14V10Zm6.8 1.5c-.6-.4-1.7-.5-2.6-.2-.2-1-.9-1.8-1.8-2.2l-.4-.2-.3.4c-.4.7-.5 1.8-.1 2.7-.3.2-1 .5-1.9.5H3.2l-.1.6c-.2 2.2.4 4.2 1.8 5.5 1.4 1.3 3.4 2 5.9 2 4.7 0 8.2-2.2 9.8-6.4.7.1 1.9 0 2.5-1.1l.2-.3-.5-.3-.5-.5c-.4-.3-1-.5-1.5-.5Z',
    ],
  },
  {
    id: 'twitch',
    name: 'Twitch',
    color: '#7c3aed',
    keywords: ['twitch'],
    domains: ['twitch.tv'],
    paths: [
      'M4.5 3h16v11l-4 4h-4l-2.5 2.5H7.5V18h-3V3Zm2 2v11h3v2.5l2.5-2.5h4l2.5-2.5V5h-12Zm4.5 2.5h1.8V12H11V7.5Zm4 0h1.8V12H15V7.5Z',
    ],
  },
  {
    id: 'battlenet',
    name: 'Battle.net',
    color: '#0e86ca',
    keywords: ['battlenet', 'battle.net', 'blizzard'],
    domains: ['battle.net', 'blizzard.com'],
    paths: [
      'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm0 3c1.93 0 3.68.78 4.95 2.05l-2.12 2.12A4 4 0 0 0 12 8c-2.21 0-4 1.79-4 4 0 1.05.4 2 1.05 2.71l-2.12 2.12A6.98 6.98 0 0 1 5 12c0-3.87 3.13-7 7-7Zm4.95 11.95A6.98 6.98 0 0 1 12 19c-1.93 0-3.68-.78-4.95-2.05l2.12-2.12A4 4 0 0 0 12 16c2.21 0 4-1.79 4-4 0-1.05-.4-2-1.05-2.71l2.12-2.12c1.27 1.27 2.05 3.02 2.05 4.95 0 1.93-.78 3.68-2.05 4.95Z',
    ],
  },
  {
    id: 'yandex',
    name: 'Yandex',
    color: '#fc3f1d',
    keywords: ['yandex', 'яндекс', 'yaotp'],
    domains: ['yandex.ru', 'yandex.com', 'ya.ru'],
    paths: [
      'M13.5 2.5h2.2v19H12.6v-6.3h-1.6l-3.3 6.3H4.4l3.8-7.1c-2.4-1.1-3.6-2.9-3.6-5.4 0-3.8 2.6-6.5 8.9-6.5ZM12.6 5.2h-3.3c-3.6 0-5.1 1.4-5.1 3.9 0 2.2 1.2 3.6 4.3 3.6h4.1V5.2Z',
    ],
  },
];

function matchDomain(accountDomains: string[], brandDomains?: readonly string[]): boolean {
  if (!brandDomains?.length || !accountDomains.length) return false;
  for (const raw of accountDomains) {
    const host = raw.trim().toLowerCase();
    if (!host) continue;
    for (const bd of brandDomains) {
      if (host === bd || host.endsWith(`.${bd}`)) {
        return true;
      }
    }
  }
  return false;
}

function matchIssuerKeyword(issuerLower: string, keyword: string): boolean {
  const kw = keyword.toLowerCase();
  if (kw.length <= 4) {
    if (issuerLower === kw) return true;
    const tokens = issuerLower.split(/[\s._\-/():]+/).filter(Boolean);
    return tokens.includes(kw);
  }
  return issuerLower.includes(kw);
}

/**
 * Matches an account to a local brand definition by domain, issuer keyword, or OTP type.
 */
export function resolveBrandForAccount(
  account: Pick<Account, 'issuer' | 'domains' | 'type'>,
): BrandDefinition | null {
  const domains = account.domains ?? [];
  for (const brand of BRAND_ICONS) {
    if (matchDomain(domains, brand.domains)) {
      return brand;
    }
  }

  const issuerLower = (account.issuer ?? '').trim().toLowerCase();
  if (issuerLower) {
    for (const brand of BRAND_ICONS) {
      if (brand.keywords.some((kw) => matchIssuerKeyword(issuerLower, kw))) {
        return brand;
      }
    }
  }

  if (account.type === 'steam') {
    return BRAND_ICONS.find((b) => b.id === 'steam') ?? null;
  }
  if (account.type === 'battlenet') {
    return BRAND_ICONS.find((b) => b.id === 'battlenet') ?? null;
  }
  if (account.type === 'yandex') {
    return BRAND_ICONS.find((b) => b.id === 'yandex') ?? null;
  }

  return null;
}

/**
 * Badge background color priority:
 * 1. User's custom valid hex color on the account
 * 2. Matched local brand color
 * 3. Deterministic hash color from the issuer name
 */
export function resolveAccountBadgeColor(
  account: Pick<Account, 'issuer' | 'domains' | 'type' | 'color'>,
  fallbackHashColor: (issuer: string) => string,
): string {
  if (isValidHexColor(account.color)) {
    return account.color.trim().toLowerCase();
  }
  const brand = resolveBrandForAccount(account);
  if (brand) {
    return brand.color;
  }
  return fallbackHashColor(account.issuer);
}
