import { extractHostname } from '../core/domain-match';
import {
  FAVICON_CACHE_KEY,
  MAX_FAVICON_DATA_URL_LENGTH,
  isSafeFaviconDataUrl,
  sanitizeFaviconCache,
  upsertFaviconCacheEntry,
  type FaviconCacheMap,
} from '../core/favicon-cache';
import {
  ext,
  storageLocalGet,
  storageLocalRemove,
  storageLocalSet,
} from './browser';

let faviconWriteQueue: Promise<unknown> = Promise.resolve();

function withFaviconWriteQueue<T>(task: () => Promise<T>): Promise<T> {
  const run = faviconWriteQueue.then(task, task);
  faviconWriteQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function loadFaviconCache(): Promise<FaviconCacheMap> {
  const data = await storageLocalGet<Record<string, unknown>>([FAVICON_CACHE_KEY]);
  return sanitizeFaviconCache(data[FAVICON_CACHE_KEY]);
}

export async function saveFaviconForHost(
  hostname: string,
  dataUrl: string,
  now = Date.now(),
): Promise<FaviconCacheMap> {
  return withFaviconWriteQueue(async () => {
    const current = await loadFaviconCache();
    const updated = upsertFaviconCacheEntry(current, hostname, dataUrl, now);
    if (updated !== current) {
      await storageLocalSet({ [FAVICON_CACHE_KEY]: updated });
    }
    return updated;
  });
}

export async function clearFaviconCache(): Promise<void> {
  await withFaviconWriteQueue(async () => {
    await storageLocalRemove([FAVICON_CACHE_KEY]);
  });
}

async function rasterizeDataUrlToPng(
  dataUrl: string,
  size = 32,
): Promise<string | null> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) {
    return null;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load image'));
      el.src = dataUrl;
    });

    const rawW = img.naturalWidth || img.width;
    const rawH = img.naturalHeight || img.height;
    const isSvg = dataUrl.startsWith('data:image/svg+xml');
    const w = rawW || (isSvg ? size : 0);
    const h = rawH || (isSvg ? size : 0);
    if (!w || !h) return null;

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const scale = Math.min(size / w, size / h);
    const dw = w * scale;
    const dh = h * scale;
    ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);

    const png = canvas.toDataURL('image/png');
    return isSafeFaviconDataUrl(png) ? png : null;
  } catch {
    return null;
  }
}

/**
 * Self-contained page script injected via scripting.executeScript.
 * Must NOT reference any outer imports, variables, or closures.
 */
async function capturePageFaviconInTab(
  tabFavIconUrl: string,
  targetSize: number,
  maxDataUrlLength: number,
): Promise<string | null> {
  const MAX_CANDIDATES = 5;
  const MAX_BLOB_BYTES = 512 * 1024;
  const FETCH_TIMEOUT_MS = 3000;

  const drawImageToPng = async (src: string, isSvg = false): Promise<string | null> => {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = src;
      });
      const rawW = img.naturalWidth || img.width;
      const rawH = img.naturalHeight || img.height;
      const w = rawW || (isSvg ? targetSize : 0);
      const h = rawH || (isSvg ? targetSize : 0);
      if (!w || !h) return null;

      const canvas = document.createElement('canvas');
      canvas.width = targetSize;
      canvas.height = targetSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      const scale = Math.min(targetSize / w, targetSize / h);
      const dw = w * scale;
      const dh = h * scale;
      ctx.drawImage(img, (targetSize - dw) / 2, (targetSize - dh) / 2, dw, dh);

      const png = canvas.toDataURL('image/png');
      if (png.startsWith('data:image/png;base64,') && png.length <= maxDataUrlLength) {
        return png;
      }
      return null;
    } catch {
      return null;
    }
  };

  try {
    const rawCandidates: string[] = [];
    if (tabFavIconUrl) rawCandidates.push(tabFavIconUrl.trim());

    const links = Array.from(
      document.querySelectorAll('link[rel*="icon"][href]'),
    ) as HTMLLinkElement[];
    for (const link of links) {
      if (link.href) rawCandidates.push(link.href.trim());
    }

    if (window.location.origin && window.location.origin !== 'null') {
      rawCandidates.push(`${window.location.origin}/favicon.ico`);
    }

    const seen = new Set<string>();
    const preferred: string[] = [];
    const crossOrigin: string[] = [];

    for (const raw of rawCandidates) {
      if (!raw || seen.has(raw)) continue;
      seen.add(raw);

      if (raw.startsWith('data:image/')) {
        preferred.push(raw);
        continue;
      }

      try {
        const parsed = new URL(raw, window.location.href);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
        const normalized = parsed.toString();
        if (normalized !== raw && seen.has(normalized)) continue;
        seen.add(normalized);

        if (parsed.origin === window.location.origin) {
          preferred.push(normalized);
        } else {
          crossOrigin.push(normalized);
        }
      } catch {
        continue;
      }
    }

    const ordered = [...preferred, ...crossOrigin].slice(0, MAX_CANDIDATES);

    for (const candidate of ordered) {
      if (candidate.startsWith('data:image/')) {
        const png = await drawImageToPng(
          candidate,
          candidate.startsWith('data:image/svg+xml'),
        );
        if (png) return png;
        continue;
      }

      const parsed = new URL(candidate);
      const isSameOrigin = parsed.origin === window.location.origin;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

      try {
        const res = await fetch(candidate, {
          credentials: isSameOrigin ? 'same-origin' : 'omit',
          mode: isSameOrigin ? 'same-origin' : 'cors',
          signal: controller.signal,
        });
        if (!res.ok) continue;

        const blob = await res.blob();
        if (blob.size <= 0 || blob.size > MAX_BLOB_BYTES) continue;
        if (blob.type && !blob.type.startsWith('image/')) continue;

        const isSvg =
          blob.type === 'image/svg+xml' ||
          parsed.pathname.toLowerCase().endsWith('.svg');
        const objectUrl = URL.createObjectURL(blob);
        try {
          const png = await drawImageToPng(objectUrl, isSvg);
          if (png) return png;
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      } catch {
        continue;
      } finally {
        clearTimeout(timeoutId);
      }
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Captures and rasterizes the active tab's favicon into a bounded 32x32 PNG data URL.
 * Returns null on restricted pages or when no favicon can be read locally.
 */
export async function captureActiveTabFavicon(
  tab: Pick<chrome.tabs.Tab, 'id' | 'url' | 'favIconUrl'>,
): Promise<{ hostname: string; dataUrl: string } | null> {
  const hostname = extractHostname(tab.url);
  if (!hostname) return null;

  if (tab.favIconUrl?.startsWith('data:image/')) {
    const dataUrl = await rasterizeDataUrlToPng(tab.favIconUrl, 32);
    if (dataUrl) {
      return { hostname, dataUrl };
    }
  }

  if (tab.id === undefined || !ext.scripting?.executeScript) {
    return null;
  }

  try {
    const results = await ext.scripting.executeScript({
      target: { tabId: tab.id },
      func: capturePageFaviconInTab,
      args: [tab.favIconUrl ?? '', 32, MAX_FAVICON_DATA_URL_LENGTH],
    });
    const rawResult = results?.[0]?.result;
    if (isSafeFaviconDataUrl(rawResult)) {
      return { hostname, dataUrl: rawResult };
    }
  } catch {
    return null;
  }

  return null;
}
