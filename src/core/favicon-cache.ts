import { extractHostname, scoreDomainMatch } from './domain-match';
import type { Account } from './types';

export const FAVICON_CACHE_KEY = 'authenticator_favicon_cache_v1';
export const FAVICON_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_FAVICON_CACHE_ENTRIES = 150;
export const MAX_FAVICON_DATA_URL_LENGTH = 16_384;

export interface FaviconCacheEntry {
  dataUrl: string;
  updatedAt: number;
}

export type FaviconCacheMap = Record<string, FaviconCacheEntry>;

const SAFE_FAVICON_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const DISALLOWED_HOST_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function normalizeCacheHost(raw: string): string | null {
  const host = extractHostname(raw);
  if (!host || DISALLOWED_HOST_KEYS.has(host)) return null;
  return host;
}

/**
 * Validates that a favicon URL is a bounded base64 raster data URI (PNG, JPEG, or WebP).
 * Rejects remote http(s) URLs, SVG data URIs, and javascript: URIs.
 */
export function isSafeFaviconDataUrl(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_FAVICON_DATA_URL_LENGTH &&
    SAFE_FAVICON_DATA_URL_RE.test(value)
  );
}

/**
 * Normalizes hostnames, drops invalid entries, and caps the cache at the newest entries.
 */
export function sanitizeFaviconCache(raw: unknown): FaviconCacheMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }

  const deduped = new Map<string, FaviconCacheEntry>();
  for (const [rawKey, rawEntry] of Object.entries(raw as Record<string, unknown>)) {
    const host = normalizeCacheHost(rawKey);
    if (!host || !rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      continue;
    }
    const entry = rawEntry as Record<string, unknown>;
    if (!isSafeFaviconDataUrl(entry.dataUrl)) continue;
    if (
      typeof entry.updatedAt !== 'number' ||
      !Number.isFinite(entry.updatedAt) ||
      entry.updatedAt <= 0
    ) {
      continue;
    }

    const existing = deduped.get(host);
    if (!existing || entry.updatedAt >= existing.updatedAt) {
      deduped.set(host, {
        dataUrl: entry.dataUrl,
        updatedAt: entry.updatedAt,
      });
    }
  }

  const entries = Array.from(deduped.entries());
  if (entries.length > MAX_FAVICON_CACHE_ENTRIES) {
    entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
    entries.length = MAX_FAVICON_CACHE_ENTRIES;
  }

  const out: FaviconCacheMap = {};
  for (const [host, entry] of entries) {
    out[host] = entry;
  }
  return out;
}

/**
 * Inserts or updates a cached favicon for a host and enforces cache caps.
 */
export function upsertFaviconCacheEntry(
  cache: FaviconCacheMap,
  hostOrUrl: string,
  dataUrl: string,
  now = Date.now(),
): FaviconCacheMap {
  const host = normalizeCacheHost(hostOrUrl);
  if (!host || !isSafeFaviconDataUrl(dataUrl)) {
    return cache;
  }
  return sanitizeFaviconCache({
    ...cache,
    [host]: { dataUrl, updatedAt: now },
  });
}

/**
 * Returns true when the cached favicon exists, is valid, and has not expired.
 */
export function isFaviconCacheFresh(
  cache: FaviconCacheMap,
  hostOrUrl: string,
  now = Date.now(),
): boolean {
  const host = normalizeCacheHost(hostOrUrl);
  if (!host || !Object.prototype.hasOwnProperty.call(cache, host)) return false;
  const entry = cache[host];
  if (!entry || !isSafeFaviconDataUrl(entry.dataUrl)) return false;
  return now - entry.updatedAt < FAVICON_CACHE_TTL_MS;
}

function getValidCachedUrl(cache: FaviconCacheMap, host: string): string | null {
  if (!Object.prototype.hasOwnProperty.call(cache, host)) return null;
  const entry = cache[host];
  return entry && isSafeFaviconDataUrl(entry.dataUrl) ? entry.dataUrl : null;
}

function findExactOrRelated(
  cache: FaviconCacheMap,
  cachedHosts: string[],
  targetHost: string,
): string | null {
  const exact = getValidCachedUrl(cache, targetHost);
  if (exact) return exact;

  for (const cachedHost of cachedHosts) {
    if (
      cachedHost.endsWith(`.${targetHost}`) ||
      targetHost.endsWith(`.${cachedHost}`)
    ) {
      const match = getValidCachedUrl(cache, cachedHost);
      if (match) return match;
    }
  }
  return null;
}

/**
 * Resolves a locally cached raster favicon data URL for an account.
 */
export function resolveFaviconForAccount(
  account: Pick<Account, 'issuer' | 'domains'>,
  cache: FaviconCacheMap | undefined,
): string | null {
  if (!cache) return null;
  const cachedHosts = Object.keys(cache);
  if (cachedHosts.length === 0) return null;

  // 1. Explicit account domains (exact, then subdomain/parent)
  for (const rawDomain of account.domains ?? []) {
    const domain = extractHostname(rawDomain);
    if (!domain) continue;
    const found = findExactOrRelated(cache, cachedHosts, domain);
    if (found) return found;
  }

  // 2. Domain embedded in issuer (e.g. "gitlab.mycompany.com")
  const issuer = (account.issuer ?? '').trim();
  if (issuer.includes('.')) {
    const issuerHost = extractHostname(issuer);
    if (issuerHost) {
      const found = findExactOrRelated(cache, cachedHosts, issuerHost);
      if (found) return found;
    }
  }

  // 3. Domain-score match against cached hostnames (SLD/alias match >= 70)
  let bestHost: string | null = null;
  let bestScore = 0;
  for (const cachedHost of cachedHosts) {
    if (!getValidCachedUrl(cache, cachedHost)) continue;
    const score = scoreDomainMatch(account as Account, cachedHost);
    if (score >= 70 && score > bestScore) {
      bestScore = score;
      bestHost = cachedHost;
    }
  }

  return bestHost ? getValidCachedUrl(cache, bestHost) : null;
}
