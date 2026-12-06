import { extractHostname } from '../core/domain-match';
import { createAccountFromParsed, mergeImportedAccounts } from '../core/importers';
import { decodeQrFromDataUrl, parseScannedQrPayload } from '../core/qr-decode';
import type { Account, BgMessage, BgResponse, CaptureRect } from '../core/types';
import {
  ext,
  getActiveTab,
  storageSessionGet,
  storageSessionRemove,
  storageSessionSet,
} from '../shared/browser';
import {
  AUTOLOCK_ALARM_NAME,
  addPendingScan,
  getPendingScans,
  loadVaultState,
  lockVault,
  mutateAccounts,
  scheduleAutoLock,
} from '../shared/vault-store';

const CONTEXT_MENU_SCAN_IMAGE = 'authenticator-scan-qr-image';
const CAPTURE_CACHE_KEY = 'authenticator_capture_cache';

interface CaptureCacheEntry {
  tabId: number;
  screenshotDataUrl: string;
  hostname?: string;
  capturedAt: number;
}

async function showPageToast(
  tabId: number,
  text: string,
  variant: 'success' | 'warning' | 'error' = 'success',
): Promise<void> {
  try {
    await ext.scripting.executeScript({
      target: { tabId },
      files: ['content/toast.js'],
    });
    await ext.tabs.sendMessage(tabId, {
      type: 'AUTH_SHOW_TOAST',
      text,
      variant,
    });
  } catch (err) {
    console.warn('Could not show on-page toast:', err);
  }
}

async function setPendingBadge(count: number): Promise<void> {
  try {
    if (count > 0) {
      await ext.action.setBadgeText({ text: `+${count}` });
      await ext.action.setBadgeBackgroundColor({ color: '#4f46e5' });
    } else {
      await ext.action.setBadgeText({ text: '' });
    }
  } catch (err) {
    console.warn('Could not update badge:', err);
  }
}

async function saveDecodedPayload(
  qrText: string,
  tabId: number,
  hostname?: string,
): Promise<void> {
  let parsedList;
  try {
    parsedList = parseScannedQrPayload(qrText);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'QR code is not a valid 2FA secret';
    await showPageToast(tabId, msg, 'error');
    return;
  }

  const state = await loadVaultState();
  if (state.locked) {
    const pending = await addPendingScan(qrText, hostname);
    await setPendingBadge(pending.length);
    await showPageToast(
      tabId,
      `Scanned ${parsedList.length === 1 ? parsedList[0].issuer : `${parsedList.length} accounts`}. Unlock Authenticator to save.`,
      'warning',
    );
    return;
  }

  const incoming = parsedList.map((p) =>
    createAccountFromParsed(p, { hostname }),
  );
  let added: Account[] = [];
  let skipped: Account[] = [];
  await mutateAccounts((latest) => {
    const result = mergeImportedAccounts(latest, incoming);
    added = result.added;
    skipped = result.skipped;
    return result.merged;
  });

  if (added.length === 0 && skipped.length > 0) {
    const text =
      skipped.length === 1
        ? `${skipped[0].issuer} (${skipped[0].label}) is already in Authenticator.`
        : `${skipped.length} accounts are already in Authenticator.`;
    await showPageToast(tabId, text, 'warning');
    return;
  }

  const labelText =
    added.length === 1
      ? `Added ${added[0].issuer} (${added[0].label}) to Authenticator`
      : `Added ${added.length} accounts to Authenticator`;
  await showPageToast(tabId, labelText, 'success');
}

async function startScreenCaptureForTab(
  tabId: number,
  windowId: number,
  existingScreenshot?: string,
  hostname?: string,
): Promise<void> {
  const screenshotDataUrl =
    existingScreenshot ??
    (await ext.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 95 }));

  const cache: CaptureCacheEntry = {
    tabId,
    screenshotDataUrl,
    hostname,
    capturedAt: Date.now(),
  };
  await storageSessionSet({ [CAPTURE_CACHE_KEY]: cache });

  await ext.scripting.executeScript({
    target: { tabId },
    files: ['content/qr-capture.js'],
  });
}

async function handleDecodeCaptureRegion(
  tabId: number,
  rect: CaptureRect | undefined,
  fullScreen: boolean,
): Promise<void> {
  const data = await storageSessionGet<Record<string, unknown>>([CAPTURE_CACHE_KEY]);
  const cache = data[CAPTURE_CACHE_KEY] as CaptureCacheEntry | undefined;
  await storageSessionRemove(CAPTURE_CACHE_KEY);

  if (!cache || cache.tabId !== tabId || !cache.screenshotDataUrl) {
    await showPageToast(tabId, 'Screen capture expired. Please try again.', 'error');
    return;
  }

  const crop =
    !fullScreen && rect
      ? {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          dpr: rect.dpr,
          viewportWidth: rect.viewportWidth,
          viewportHeight: rect.viewportHeight,
        }
      : undefined;

  const decoded = await decodeQrFromDataUrl(cache.screenshotDataUrl, crop);
  if (!decoded) {
    await showPageToast(
      tabId,
      'No QR code found in the selected area. Try dragging slightly wider around the QR code.',
      'error',
    );
    return;
  }

  await saveDecodedPayload(decoded, tabId, cache.hostname);
}

async function handleContextMenuScanImage(
  info: chrome.contextMenus.OnClickData,
  tab: chrome.tabs.Tab | undefined,
): Promise<void> {
  if (!tab?.id || tab.windowId === undefined) return;
  const tabId = tab.id;
  const hostname = extractHostname(tab.url) ?? undefined;

  try {
    // 1. Direct data: URL (fast path)
    if (info.srcUrl && info.srcUrl.startsWith('data:image/')) {
      const decoded = await decodeQrFromDataUrl(info.srcUrl);
      if (decoded) {
        await saveDecodedPayload(decoded, tabId, hostname);
        return;
      }
    }

    // 2. Capture screenshot eagerly while activeTab is freshly granted (fallback for cross-origin images)
    let fallbackScreenshot: string | null = null;
    try {
      fallbackScreenshot = await ext.tabs.captureVisibleTab(tab.windowId, {
        format: 'jpeg',
        quality: 95,
      });
    } catch {
      fallbackScreenshot = null;
    }

    // 3. Inject image extractor to pull pixels directly from the clicked <img>/<svg>/<canvas>
    const target: chrome.scripting.InjectionTarget =
      typeof info.frameId === 'number'
        ? { tabId, frameIds: [info.frameId] }
        : { tabId };

    await ext.scripting.executeScript({
      target,
      files: ['content/image-extract.js'],
    });

    const extracted = (
      typeof info.frameId === 'number'
        ? await ext.tabs.sendMessage(
            tabId,
            { type: 'AUTH_EXTRACT_IMAGE', srcUrl: info.srcUrl ?? '' },
            { frameId: info.frameId },
          )
        : await ext.tabs.sendMessage(tabId, {
            type: 'AUTH_EXTRACT_IMAGE',
            srcUrl: info.srcUrl ?? '',
          })
    ) as { dataUrl?: string; rect?: CaptureRect } | undefined;

    if (extracted?.dataUrl) {
      const decoded = await decodeQrFromDataUrl(extracted.dataUrl);
      if (decoded) {
        await saveDecodedPayload(decoded, tabId, hostname);
        return;
      }
    }

    // 4. Fallback: crop the image's bounding box from the visible tab screenshot
    if (fallbackScreenshot && extracted?.rect && extracted.rect.width >= 16 && extracted.rect.height >= 16) {
      const r = extracted.rect;
      const pad = 12;
      const decoded = await decodeQrFromDataUrl(fallbackScreenshot, {
        x: Math.max(0, r.x - pad),
        y: Math.max(0, r.y - pad),
        width: r.width + pad * 2,
        height: r.height + pad * 2,
        dpr: r.dpr,
        viewportWidth: r.viewportWidth,
        viewportHeight: r.viewportHeight,
      });
      if (decoded) {
        await saveDecodedPayload(decoded, tabId, hostname);
        return;
      }
    }

    // 5. Final fallback: try scanning full screenshot
    if (fallbackScreenshot) {
      const decoded = await decodeQrFromDataUrl(fallbackScreenshot);
      if (decoded) {
        await saveDecodedPayload(decoded, tabId, hostname);
        return;
      }
    }

    await showPageToast(
      tabId,
      'Could not decode a 2FA QR code from that image. Try Live Screen Capture instead.',
      'error',
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to scan QR image';
    await showPageToast(tabId, msg, 'error');
  }
}

async function registerContextMenus(): Promise<void> {
  try {
    await ext.contextMenus.removeAll();
    ext.contextMenus.create({
      id: CONTEXT_MENU_SCAN_IMAGE,
      title: 'Scan QR code with Authenticator',
      contexts: ['image'],
    });
  } catch (err) {
    console.warn('Context menu setup warning:', err);
  }
}

ext.runtime.onInstalled.addListener(() => {
  void registerContextMenus();
});

ext.runtime.onStartup?.addListener(() => {
  void registerContextMenus();
});

ext.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === CONTEXT_MENU_SCAN_IMAGE) {
    void handleContextMenuScanImage(info, tab);
  }
});

ext.commands?.onCommand.addListener((command) => {
  if (command === 'scan-qr') {
    void (async () => {
      const tab = await getActiveTab();
      if (!tab?.id || tab.windowId === undefined) return;
      try {
        await startScreenCaptureForTab(
          tab.id,
          tab.windowId,
          undefined,
          extractHostname(tab.url) ?? undefined,
        );
      } catch (err) {
        console.error('Command scan-qr failed:', err);
      }
    })();
  }
});

ext.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTOLOCK_ALARM_NAME) {
    void lockVault();
  }
});

ext.runtime.onMessage.addListener(
  (message: BgMessage, sender, sendResponse: (res: BgResponse) => void) => {
    void (async () => {
      try {
        switch (message.type) {
          case 'START_SCREEN_CAPTURE': {
            let tabId = message.tabId;
            let windowId = message.windowId;
            let hostname = message.hostname;
            if (tabId === undefined || windowId === undefined) {
              const tab = await getActiveTab();
              if (!tab?.id || tab.windowId === undefined) {
                sendResponse({ ok: false, error: 'No active tab available for capture' });
                return;
              }
              tabId = tab.id;
              windowId = tab.windowId;
              hostname = hostname ?? (extractHostname(tab.url) ?? undefined);
            }
            await startScreenCaptureForTab(
              tabId,
              windowId,
              message.screenshotDataUrl,
              hostname,
            );
            sendResponse({ ok: true });
            return;
          }

          case 'DECODE_CAPTURE_REGION': {
            const tabId = sender.tab?.id;
            if (tabId === undefined) {
              sendResponse({ ok: false, error: 'Missing sender tab' });
              return;
            }
            await handleDecodeCaptureRegion(tabId, message.rect, message.fullScreen);
            sendResponse({ ok: true });
            return;
          }

          case 'CANCEL_SCREEN_CAPTURE': {
            await storageSessionRemove(CAPTURE_CACHE_KEY);
            sendResponse({ ok: true });
            return;
          }

          case 'RESET_AUTOLOCK': {
            await scheduleAutoLock();
            sendResponse({ ok: true });
            return;
          }

          case 'LOCK_VAULT': {
            await lockVault();
            sendResponse({ ok: true });
            return;
          }

          case 'CLEAR_PENDING_BADGE': {
            const pending = await getPendingScans();
            await setPendingBadge(pending.length);
            sendResponse({ ok: true });
            return;
          }

          default:
            sendResponse({ ok: false, error: 'Unknown message type' });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sendResponse({ ok: false, error: msg });
      }
    })();

    return true;
  },
);
