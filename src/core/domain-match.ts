import type { Account } from './types';

/**
 * Curated issuer -> domain suffixes map for zero-configuration smart site matching.
 */
const ISSUER_DOMAIN_ALIASES: Record<string, string[]> = {
  github: ['github.com'],
  gitlab: ['gitlab.com'],
  google: ['google.com', 'accounts.google.com', 'gmail.com', 'youtube.com'],
  microsoft: ['microsoft.com', 'live.com', 'microsoftonline.com', 'office.com', 'azure.com'],
  aws: ['aws.amazon.com', 'signin.aws.amazon.com', 'amazon.com'],
  amazon: ['amazon.com', 'amazon.co.uk', 'amazon.in', 'aws.amazon.com'],
  cloudflare: ['cloudflare.com', 'dash.cloudflare.com'],
  discord: ['discord.com'],
  slack: ['slack.com'],
  npm: ['npmjs.com'],
  npmjs: ['npmjs.com'],
  stripe: ['stripe.com', 'dashboard.stripe.com'],
  vercel: ['vercel.com'],
  netlify: ['netlify.com'],
  digitalocean: ['digitalocean.com'],
  heroku: ['heroku.com'],
  bitbucket: ['bitbucket.org', 'atlassian.com'],
  atlassian: ['atlassian.com', 'jira.com', 'trello.com'],
  dropbox: ['dropbox.com'],
  reddit: ['reddit.com'],
  twitter: ['twitter.com', 'x.com'],
  x: ['x.com', 'twitter.com'],
  facebook: ['facebook.com', 'meta.com'],
  instagram: ['instagram.com'],
  linkedin: ['linkedin.com'],
  paypal: ['paypal.com'],
  coinbase: ['coinbase.com'],
  binance: ['binance.com'],
  kraken: ['kraken.com'],
  steam: ['steampowered.com', 'steamcommunity.com'],
  epic: ['epicgames.com'],
  epicgames: ['epicgames.com'],
  twitch: ['twitch.tv'],
  proton: ['proton.me', 'protonmail.com'],
  protonmail: ['proton.me', 'protonmail.com'],
  bitwarden: ['bitwarden.com'],
  '1password': ['1password.com'],
  figma: ['figma.com'],
  notion: ['notion.so'],
  linear: ['linear.app'],
  openai: ['openai.com', 'chatgpt.com'],
  anthropic: ['anthropic.com', 'claude.ai'],
  docker: ['docker.com'],
  pypi: ['pypi.org'],
  rubygems: ['rubygems.org'],
  namecheap: ['namecheap.com'],
  godaddy: ['godaddy.com'],
  porkbun: ['porkbun.com'],
  supabase: ['supabase.com'],
  firebase: ['firebase.google.com', 'console.firebase.google.com'],
  shopify: ['shopify.com'],
  wordpress: ['wordpress.com'],
  yahoo: ['yahoo.com'],
  apple: ['apple.com', 'icloud.com'],
  icloud: ['icloud.com', 'apple.com'],
  tailscale: ['tailscale.com'],
  fly: ['fly.io'],
  render: ['render.com'],
  railway: ['railway.app'],
  sentry: ['sentry.io'],
  battlenet: ['battle.net', 'blizzard.com'],
  blizzard: ['battle.net', 'blizzard.com'],
  yandex: ['yandex.ru', 'yandex.com', 'ya.ru'],
};

/**
 * Extracts a clean lowercase hostname from a URL or domain string.
 */
export function extractHostname(urlOrHost: string | undefined | null): string | null {
  if (!urlOrHost) return null;
  const trimmed = urlOrHost.trim();
  if (!trimmed) return null;
  try {
    const parsed = trimmed.includes('://') ? new URL(trimmed) : new URL(`https://${trimmed}`);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function hostMatchesDomain(activeHost: string, candidateDomain: string): boolean {
  const host = activeHost.toLowerCase().replace(/^www\./, '');
  const domain = candidateDomain.toLowerCase().replace(/^www\./, '');
  if (!host || !domain) return false;
  return host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`);
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Scores how strongly an account matches an active website hostname (0 = no match, higher = stronger).
 */
export function scoreDomainMatch(account: Account, activeHostname: string | null): number {
  if (!activeHostname) return 0;
  const host = activeHostname.toLowerCase().replace(/^www\./, '');

  // 1. Explicit custom/auto-captured domain match (highest confidence)
  for (const rawDomain of account.domains ?? []) {
    const clean = extractHostname(rawDomain) ?? rawDomain.toLowerCase().trim();
    if (clean === host) return 100;
    if (hostMatchesDomain(host, clean)) return 90;
  }

  // 2. Curated issuer alias lookup
  const issuerNorm = normalizeToken(account.issuer);
  const aliases = Object.prototype.hasOwnProperty.call(ISSUER_DOMAIN_ALIASES, issuerNorm)
    ? ISSUER_DOMAIN_ALIASES[issuerNorm]
    : undefined;
  if (aliases) {
    for (const domain of aliases) {
      if (hostMatchesDomain(host, domain)) return 80;
    }
  }

  // 3. Direct domain-in-issuer match (e.g., issuer = "gitlab.mycompany.com" or "example.io")
  const issuerLower = account.issuer.toLowerCase().trim();
  if (issuerLower.includes('.') && hostMatchesDomain(host, issuerLower)) {
    return 85;
  }

  // 4. Second-level domain label match (e.g., host "app.acme.com" matches issuer "Acme")
  const parts = host.split('.');
  const sld = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  if (sld && sld.length >= 3 && issuerNorm.length >= 3) {
    if (issuerNorm === sld) return 70;
    if (issuerNorm.includes(sld) || sld.includes(issuerNorm)) return 50;
  }

  return 0;
}

/**
 * Returns unique lowercase known domains for an account from explicit mappings,
 * built-in issuer aliases, and domain-like issuer names.
 */
export function getKnownDomainsForAccount(
  account: Pick<Account, 'issuer' | 'domains'>,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (raw: string | undefined | null) => {
    const clean = extractHostname(raw);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  };

  for (const d of account.domains ?? []) {
    add(d);
  }

  const issuer = (account.issuer ?? '').trim();
  if (issuer) {
    const issuerKey = normalizeToken(issuer);
    const aliases = Object.prototype.hasOwnProperty.call(ISSUER_DOMAIN_ALIASES, issuerKey)
      ? ISSUER_DOMAIN_ALIASES[issuerKey]
      : undefined;
    if (aliases) {
      for (const alias of aliases) add(alias);
    }
    if (issuer.includes('.')) {
      add(issuer);
    }
  }

  return out;
}

/**
 * Returns true if the account has explicit domains, a known issuer alias,
 * or a domain-like issuer string that enables smart site matching / autofill.
 */
export function hasAutoDomainCoverage(
  account: Pick<Account, 'issuer' | 'domains'>,
): boolean {
  if ((account.domains ?? []).some((d) => Boolean(d.trim()))) {
    return true;
  }
  const issuer = (account.issuer ?? '').trim();
  if (!issuer) return false;
  if (Object.prototype.hasOwnProperty.call(ISSUER_DOMAIN_ALIASES, normalizeToken(issuer))) {
    return true;
  }
  return issuer.includes('.') && extractHostname(issuer) !== null;
}

/**
 * Returns true if Strict Domain-Lock applies to this account (via global setting or per-account toggle).
 */
export function isStrictDomainLocked(
  account: Pick<Account, 'strictDomainLock'>,
  globalStrictDomainLock: boolean,
): boolean {
  return Boolean(globalStrictDomainLock || account.strictDomainLock);
}

/**
 * Checks whether the active hostname strictly matches an explicit domain on the account
 * (if any explicit domains are configured) or a curated issuer alias / domain-like issuer.
 * Never allows fuzzy SLD substring heuristics.
 */
export function matchesStrictDomain(
  account: Pick<Account, 'issuer' | 'domains'>,
  activeHostname: string | null,
): boolean {
  const host = extractHostname(activeHostname);
  if (!host) return false;

  const explicitDomains: string[] = [];
  for (const raw of account.domains ?? []) {
    const clean = extractHostname(raw);
    if (clean) explicitDomains.push(clean);
  }

  const allowedDomains =
    explicitDomains.length > 0 ? explicitDomains : getKnownDomainsForAccount(account);

  return allowedDomains.some((d) => host === d || host.endsWith(`.${d}`));
}

/**
 * Determines whether one-click Fill / Shift+Enter is permitted for this account on the active host.
 */
export function canAutofillAccountOnHost(
  account: Pick<Account, 'issuer' | 'domains' | 'strictDomainLock'>,
  activeHostname: string | null,
  globalStrictDomainLock: boolean,
): { allowed: boolean; locked: boolean; reason?: 'strict_domain_lock' } {
  const locked = isStrictDomainLocked(account, globalStrictDomainLock);
  if (!activeHostname) {
    return { allowed: false, locked };
  }
  if (!locked) {
    return { allowed: true, locked: false };
  }
  if (matchesStrictDomain(account, activeHostname)) {
    return { allowed: true, locked: true };
  }
  return { allowed: false, locked: true, reason: 'strict_domain_lock' };
}

/**
 * Checks whether an account is explicitly designated as the default for a domain.
 */
export function isDefaultAccountForDomain(
  account: Pick<Account, 'defaultForDomains'>,
  domain: string | null | undefined,
): boolean {
  if (!domain || !Array.isArray(account.defaultForDomains)) return false;
  const cleanDomain = extractHostname(domain) ?? domain.trim().toLowerCase();
  if (!cleanDomain) return false;
  return account.defaultForDomains.some((d) => {
    const cleanD = extractHostname(d) ?? d.trim().toLowerCase();
    return cleanD === cleanDomain || cleanD === '*';
  });
}

/**
 * Sorts matched accounts for an active domain:
 * 1. Explicit default account for this domain comes first.
 * 2. Most Recently Used (lastUsedAt descending).
 * 3. Domain match strength score descending.
 * 4. Account order ascending.
 */
export function sortMatchedAccountsForDomain(
  accounts: Account[],
  activeHostname: string | null,
): Account[] {
  if (!activeHostname || accounts.length <= 1) return accounts;
  const host = extractHostname(activeHostname) ?? activeHostname.toLowerCase();

  return [...accounts].sort((a, b) => {
    const aDef = isDefaultAccountForDomain(a, host);
    const bDef = isDefaultAccountForDomain(b, host);
    if (aDef !== bDef) return aDef ? -1 : 1;

    const aUsed =
      typeof a.lastUsedAt === 'number' && Number.isFinite(a.lastUsedAt) ? a.lastUsedAt : 0;
    const bUsed =
      typeof b.lastUsedAt === 'number' && Number.isFinite(b.lastUsedAt) ? b.lastUsedAt : 0;
    if (aUsed !== bUsed) return bUsed - aUsed;

    const aScore = scoreDomainMatch(a, host);
    const bScore = scoreDomainMatch(b, host);
    if (aScore !== bScore) return bScore - aScore;

    return a.order - b.order;
  });
}

/**
 * Returns matching accounts for the active hostname, sorted by default account,
 * MRU (lastUsedAt), match strength, then order.
 */
export function getMatchingAccounts(accounts: Account[], activeHostname: string | null): Account[] {
  if (!activeHostname) return [];
  const matched = accounts.filter((account) => scoreDomainMatch(account, activeHostname) > 0);
  return sortMatchedAccountsForDomain(matched, activeHostname);
}
