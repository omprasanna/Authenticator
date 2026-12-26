import { describe, expect, it } from 'vitest';
import {
  FAVICON_CACHE_TTL_MS,
  MAX_FAVICON_CACHE_ENTRIES,
  MAX_FAVICON_DATA_URL_LENGTH,
  isFaviconCacheFresh,
  isSafeFaviconDataUrl,
  resolveFaviconForAccount,
  sanitizeFaviconCache,
  upsertFaviconCacheEntry,
  type FaviconCacheMap,
} from '../src/core/favicon-cache';

const PNG_ICON = 'data:image/png;base64,iVBORw0KGgo=';
const JPEG_ICON = 'data:image/jpeg;base64,/9j/4AAQ';
const WEBP_ICON = 'data:image/webp;base64,UklGRh4A';

describe('favicon-cache', () => {
  it('allows only bounded base64 raster data URLs', () => {
    expect(isSafeFaviconDataUrl(PNG_ICON)).toBe(true);
    expect(isSafeFaviconDataUrl(JPEG_ICON)).toBe(true);
    expect(isSafeFaviconDataUrl(WEBP_ICON)).toBe(true);

    expect(isSafeFaviconDataUrl('https://example.com/favicon.ico')).toBe(false);
    expect(isSafeFaviconDataUrl('http://example.com/favicon.ico')).toBe(false);
    expect(isSafeFaviconDataUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isSafeFaviconDataUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeFaviconDataUrl('data:image/png;base64,not valid!')).toBe(false);
    expect(isSafeFaviconDataUrl('')).toBe(false);
    expect(
      isSafeFaviconDataUrl(`data:image/png;base64,${'A'.repeat(MAX_FAVICON_DATA_URL_LENGTH)}`),
    ).toBe(false);
  });

  it('normalizes hostnames, drops invalid entries, and caps cache size to newest entries', () => {
    const raw: Record<string, unknown> = {
      'https://www.Example.COM/login': { dataUrl: PNG_ICON, updatedAt: 1000 },
      'bad-host': { dataUrl: 'https://evil.test/x.png', updatedAt: 2000 },
      'svg.example.com': { dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=', updatedAt: 3000 },
      'no-time.example.com': { dataUrl: PNG_ICON, updatedAt: 0 },
      'not-object.example.com': 'oops',
    };

    const sanitized = sanitizeFaviconCache(raw);
    expect(Object.keys(sanitized)).toEqual(['example.com']);
    expect(sanitized['example.com']).toEqual({ dataUrl: PNG_ICON, updatedAt: 1000 });

    const oversized: Record<string, unknown> = {};
    for (let i = 1; i <= MAX_FAVICON_CACHE_ENTRIES + 10; i++) {
      oversized[`site${i}.example.com`] = { dataUrl: PNG_ICON, updatedAt: i * 100 };
    }
    const capped = sanitizeFaviconCache(oversized);
    expect(Object.keys(capped)).toHaveLength(MAX_FAVICON_CACHE_ENTRIES);
    expect(capped['site1.example.com']).toBeUndefined();
    expect(capped[`site${MAX_FAVICON_CACHE_ENTRIES + 10}.example.com`]).toBeDefined();
  });

  it('upserts valid entries, ignores invalid input, and checks freshness TTL', () => {
    const now = 1_700_000_000_000;
    let cache: FaviconCacheMap = {};

    cache = upsertFaviconCacheEntry(cache, 'https://www.Acme.io/auth', PNG_ICON, now);
    expect(cache['acme.io']).toEqual({ dataUrl: PNG_ICON, updatedAt: now });

    const unchanged = upsertFaviconCacheEntry(
      cache,
      'acme.io',
      'https://acme.io/favicon.ico',
      now + 1000,
    );
    expect(unchanged).toBe(cache);

    expect(isFaviconCacheFresh(cache, 'www.acme.io', now + 1000)).toBe(true);
    expect(isFaviconCacheFresh(cache, 'acme.io', now + FAVICON_CACHE_TTL_MS)).toBe(false);
    expect(isFaviconCacheFresh(cache, 'missing.io', now)).toBe(false);
  });

  it('resolves favicons by exact domain, subdomain/parent, issuer domain, and SLD score', () => {
    const cache: FaviconCacheMap = {
      'exact.example.com': { dataUrl: PNG_ICON, updatedAt: 1000 },
      'corp.example.org': { dataUrl: JPEG_ICON, updatedAt: 1000 },
      'app.acmecorp.dev': { dataUrl: WEBP_ICON, updatedAt: 1000 },
    };

    expect(
      resolveFaviconForAccount({ issuer: 'Exact App', domains: ['exact.example.com'] }, cache),
    ).toBe(PNG_ICON);

    // Parent/subdomain match
    expect(
      resolveFaviconForAccount({ issuer: 'Sub', domains: ['example.org'] }, cache),
    ).toBe(JPEG_ICON);
    expect(
      resolveFaviconForAccount({ issuer: 'Child', domains: ['sso.exact.example.com'] }, cache),
    ).toBe(PNG_ICON);

    // Domain embedded in issuer
    expect(
      resolveFaviconForAccount({ issuer: 'corp.example.org', domains: [] }, cache),
    ).toBe(JPEG_ICON);

    // SLD score match (>= 70)
    expect(
      resolveFaviconForAccount({ issuer: 'AcmeCorp', domains: [] }, cache),
    ).toBe(WEBP_ICON);

    // Unmatched account returns null
    expect(
      resolveFaviconForAccount({ issuer: 'Totally Unknown', domains: [] }, cache),
    ).toBeNull();
    expect(
      resolveFaviconForAccount({ issuer: 'Exact App', domains: ['exact.example.com'] }, undefined),
    ).toBeNull();
  });

  it('rejects prototype-pollution host keys across sanitize, upsert, freshness, and lookup', () => {
    const poisoned = Object.create(null) as Record<string, unknown>;
    poisoned['__proto__'] = { dataUrl: PNG_ICON, updatedAt: 1000 };
    poisoned['constructor'] = { dataUrl: PNG_ICON, updatedAt: 1000 };
    poisoned['prototype'] = { dataUrl: PNG_ICON, updatedAt: 1000 };
    poisoned['safe.example.com'] = { dataUrl: PNG_ICON, updatedAt: 1000 };

    const sanitized = sanitizeFaviconCache(poisoned);
    expect(Object.keys(sanitized)).toEqual(['safe.example.com']);

    for (const badKey of ['__proto__', 'constructor', 'prototype']) {
      expect(upsertFaviconCacheEntry(sanitized, badKey, JPEG_ICON, 2000)).toBe(sanitized);
      expect(isFaviconCacheFresh(sanitized, badKey, 1500)).toBe(false);
      expect(
        resolveFaviconForAccount({ issuer: badKey, domains: [badKey] }, sanitized),
      ).toBeNull();
    }
  });
});
