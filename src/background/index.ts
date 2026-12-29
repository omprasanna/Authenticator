import { computeClipboardClearDelaySeconds } from '../core/clipboard';
import {
  extractHostname,
  isStrictDomainLocked,
  matchesStrictDomain,
} from '../core/domain-match';
import { createAccountFromParsed, mergeImportedAccounts } from '../core/importers';
import { resolveInstantAutofillAccount } from '../core/keyboard-nav';
import { generateAccountCode, getEffectiveAccountCode } from '../core/otp';
import { assessActivePageSecurity } from '../core/phishing-guard';
import { decodeQrFromDataUrl, parseScannedQrPayload } from '../core/qr-decode';
import { isSyncStorageKey } from '../core/sync-chunks';
import type { Account, BgMessage, BgResponse, CaptureRect } from '../core/types';
import { shouldAutoSubmit } from '../core/autofill-engine';
import { autofillCodeInTab } from '../shared/autofill-client';
import {
  ext,
  getActiveTab,
  storageSessionGet,
  storageSessionRemove,
  storageSessionSet,
} from '../shared/browser';
import { writeDomClipboard } from '../shared/clipboard';
import { t } from '../shared/i18n';
import {
  AUTOLOCK_ALARM_NAME,
  addPendingScan,
  getPendingScans,
  getSettings,
  loadVaultState,
  lockVault,
  mutateAccounts,
  pullVaultFromSync,
  recordAccountUsage,
  scheduleAutoLock,
  touchVaultActivity,
} from '../shared/vault-store';

const CONTEXT_MENU_SCAN_IMAGE = 'authenticator-scan-qr-image';
const CONTEXT_MENU_FILL_OTP = 'authenticator-fill-otp';
const CONTEXT_MENU_COPY_OTP = 'authenticator-copy-otp';
const CAPTURE_CACHE_KEY = 'authenticator_capture_cache';
const CLIPBOARD_CLEAR_ALARM_NAME = 'authenticator_clipboard_clear';
const CLIPBOARD_CLEAR_AT_KEY = 'authenticator_clipboard_clear_at';
const OFFSCREEN_CLIPBOARD_PATH = 'offscreen/clipboard.html';

let clipboardClearTimer: ReturnType<typeof setTimeout> | null = null;
let clipboardOpQueue: Promise<unknown> = Promise.resolve();

function withClipboardQueue<T>(task: () => Promise<T>): Promise<T> {
  const run = clipboardOpQueue.then(task, task);
  clipboardOpQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

interface OffscreenApiLike {
  createDocument(options: {
    url: string;
    reasons: string[];
    justification: string;
  }): Promise<void>;
  closeDocument(): Promise<void>;
}

interface RuntimeGetContextsLike {
  getContexts?: (filter: { contextTypes: string[] }) => Promise<Array<{ documentUrl?: string }>>;
}

async function writeClipboardFromBackground(text: string): Promise<boolean> {
  // Firefox MV3 event pages have a DOM and can access the clipboard directly.
  if (typeof document !== 'undefined') {
    return writeDomClipboard(text);
  }

  // Chromium MV3 service workers must use a short-lived offscreen document.
  const offscreen = (ext as unknown as { offscreen?: OffscreenApiLike }).offscreen;
  if (!offscreen) return false;

  let created = false;
  try {
    const runtimeWithContexts = ext.runtime as unknown as RuntimeGetContextsLike;
    const existingContexts = await runtimeWithContexts.getContexts?.({
      contextTypes: ['OFFSCREEN_DOCUMENT'],
    });
    const hasOffscreen = Boolean(existingContexts && existingContexts.length > 0);
    if (!hasOffscreen) {
      await offscreen.createDocument({
        url: OFFSCREEN_CLIPBOARD_PATH,
        reasons: ['CLIPBOARD'],
        justification: text
          ? 'Copy 2FA code to clipboard from context menu'
          : 'Clear copied 2FA code from clipboard after configured timeout',
      });
      created = true;
    }

    const res = (await ext.runtime.sendMessage(
      text
        ? { target: 'offscreen', type: 'WRITE_CLIPBOARD', text }
        : { target: 'offscreen', type: 'CLEAR_CLIPBOARD' },
    )) as { ok?: boolean } | undefined;
    return Boolean(res?.ok);
  } catch (err) {
    console.warn('Could not access clipboard via offscreen document:', err);
    return false;
  } finally {
    if (created) {
      try {
        await offscreen.closeDocument();
      } catch {
        // Ignore if already closed
      }
    }
  }
}

async function clearClipboardFromBackground(): Promise<void> {
  await writeClipboardFromBackground('');
}

async function cancelClipboardClearInternal(): Promise<void> {
  if (clipboardClearTimer !== null) {
    clearTimeout(clipboardClearTimer);
    clipboardClearTimer = null;
  }
  await storageSessionRemove(CLIPBOARD_CLEAR_AT_KEY);
  await ext.alarms.clear(CLIPBOARD_CLEAR_ALARM_NAME);
}

async function cancelClipboardClear(): Promise<void> {
  await withClipboardQueue(cancelClipboardClearInternal);
}

async function executeClipboardClear(
  options: { expectedClearAt?: number; force?: boolean } = {},
): Promise<void> {
  await withClipboardQueue(async () => {
    const data = await storageSessionGet<Record<string, unknown>>([CLIPBOARD_CLEAR_AT_KEY]);
    const stored = data[CLIPBOARD_CLEAR_AT_KEY];
    if (typeof stored !== 'number') {
      return;
    }
    if (options.expectedClearAt !== undefined && stored !== options.expectedClearAt) {
      return;
    }
    if (!options.force && Date.now() + 250 < stored) {
      return;
    }
    await cancelClipboardClearInternal();
    await clearClipboardFromBackground();
  });
}

async function scheduleClipboardClearInternal(delaySeconds: number): Promise<void> {
  const delayMs = Math.max(1000, Math.round(delaySeconds * 1000));
  const clearAt = Date.now() + delayMs;
  if (clipboardClearTimer !== null) {
    clearTimeout(clipboardClearTimer);
    clipboardClearTimer = null;
  }
  await storageSessionSet({ [CLIPBOARD_CLEAR_AT_KEY]: clearAt });
  await ext.alarms.create(CLIPBOARD_CLEAR_ALARM_NAME, { when: clearAt });
  clipboardClearTimer = setTimeout(() => {
    void executeClipboardClear({ expectedClearAt: clearAt });
  }, delayMs);
}

async function scheduleClipboardClear(delaySeconds: number): Promise<void> {
  await withClipboardQueue(() => scheduleClipboardClearInternal(delaySeconds));
}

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
    return result.added.length > 0 ? result.merged : latest;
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

let contextMenuQueue: Promise<void> = Promise.resolve();

function registerContextMenus(): Promise<void> {
  const run = async () => {
    try {
      const settings = await getSettings();
      const lang = settings.language;
      await ext.contextMenus.removeAll();
      ext.contextMenus.create({
        id: CONTEXT_MENU_SCAN_IMAGE,
        title: t('menuScanQrImage', undefined, lang),
        contexts: ['image'],
      });
      ext.contextMenus.create({
        id: CONTEXT_MENU_FILL_OTP,
        title: t('menuFillOtp', undefined, lang),
        contexts: ['editable'],
      });
      ext.contextMenus.create({
        id: CONTEXT_MENU_COPY_OTP,
        title: t('menuCopyOtp', undefined, lang),
        contexts: ['editable'],
      });
    } catch (err) {
      console.warn('Context menu setup warning:', err);
    }
  };
  contextMenuQueue = contextMenuQueue.then(run, run);
  return contextMenuQueue;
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
    return;
  }
  if (!tab?.id) return;

  if (info.menuItemId === CONTEXT_MENU_FILL_OTP) {
    void runTabOtpAction({
      tabId: tab.id,
      pageUrl: tab.url ?? info.pageUrl,
      frameUrl: info.frameUrl,
      preferredFrameId: typeof info.frameId === 'number' ? info.frameId : undefined,
      mode: 'fill',
    });
  } else if (info.menuItemId === CONTEXT_MENU_COPY_OTP) {
    void runTabOtpAction({
      tabId: tab.id,
      pageUrl: tab.url ?? info.pageUrl,
      frameUrl: info.frameUrl,
      preferredFrameId: typeof info.frameId === 'number' ? info.frameId : undefined,
      mode: 'copy',
    });
  }
});

async function runTabOtpAction(options: {
  tabId: number;
  pageUrl?: string;
  frameUrl?: string;
  preferredFrameId?: number;
  mode: 'fill' | 'copy';
}): Promise<void> {
  try {
    const state = await loadVaultState();
    const isSubframeContext =
      typeof options.preferredFrameId === 'number' &&
      options.preferredFrameId > 0 &&
      Boolean(options.frameUrl);
    const decision = resolveInstantAutofillAccount({
      locked: state.locked,
      accounts: state.accounts,
      url: isSubframeContext ? options.frameUrl : options.pageUrl,
      fallbackUrl: isSubframeContext ? options.pageUrl : options.frameUrl,
      strictDomainLock: state.settings.strictDomainLock,
    });

    if (decision.status === 'unsupported_page') return;
    if (decision.status === 'locked') {
      await showPageToast(
        options.tabId,
        'Authenticator is locked. Open the extension to unlock.',
        'warning',
      );
      return;
    }

    const guardUrls = state.settings.phishingGuardEnabled
      ? Array.from(
          new Set(
            (isSubframeContext
              ? [options.frameUrl, options.pageUrl]
              : [options.pageUrl, options.frameUrl]
            ).filter((u): u is string => Boolean(u)),
          ),
        )
      : [];
    const guardAssessments = guardUrls.map((u) =>
      assessActivePageSecurity(u, state.accounts),
    );

    const highRisk = guardAssessments.find((a) => a.highestSeverity === 'high');
    if (highRisk) {
      await showPageToast(
        options.tabId,
        `Blocked: ${highRisk.warnings[0].title} (${highRisk.hostname}). Open Authenticator to review.`,
        'error',
      );
      return;
    }

    if (decision.status === 'no_match') {
      await showPageToast(
        options.tabId,
        `No 2FA account matches ${decision.hostname}.`,
        'warning',
      );
      return;
    }
    if (decision.status === 'blocked_domain_lock') {
      await showPageToast(
        options.tabId,
        `Blocked by Strict Domain-Lock on ${decision.hostname}. Map this domain in Authenticator to allow ${options.mode === 'copy' ? 'copying' : 'autofill'}.`,
        'warning',
      );
      return;
    }
    if (decision.status === 'multiple_matches') {
      await showPageToast(
        options.tabId,
        `${decision.accounts.length} accounts match ${decision.hostname}. Open Authenticator to choose one.`,
        'warning',
      );
      return;
    }

    const accountStrictLocked = isStrictDomainLocked(
      decision.account,
      state.settings.strictDomainLock,
    );
    if (isSubframeContext && accountStrictLocked) {
      const frameHost = extractHostname(options.frameUrl);
      if (!frameHost || !matchesStrictDomain(decision.account, frameHost)) {
        await showPageToast(
          options.tabId,
          `Blocked by Strict Domain-Lock on ${frameHost || 'this frame'}. Map this domain in Authenticator to allow ${options.mode === 'copy' ? 'copying' : 'autofill'}.`,
          'warning',
        );
        return;
      }
    }

    if (options.mode === 'fill') {
      const insecureHttp = guardAssessments.find((a) =>
        a.warnings.some((w) => w.reason === 'insecure_http'),
      );
      if (insecureHttp) {
        await showPageToast(
          options.tabId,
          `Blocked autofill on unencrypted HTTP (${insecureHttp.hostname}). Open Authenticator to copy manually.`,
          'warning',
        );
        return;
      }
    }

    const { code, isRollover, remainingSeconds } = await getEffectiveAccountCode(
      decision.account,
      {
        timeOffsetSeconds: state.settings.timeOffsetSeconds,
        smartExpiryRollover: Boolean(state.settings.smartExpiryRollover),
      },
    );

    if (options.mode === 'fill') {
      const canAutoSubmit = shouldAutoSubmit({
        account: decision.account,
        settings: state.settings,
      });
      const result = await autofillCodeInTab(options.tabId, code, {
        preferredFrameId: options.preferredFrameId,
        allowHost: accountStrictLocked
          ? (host) => matchesStrictDomain(decision.account, host)
          : undefined,
        autoSubmit: canAutoSubmit,
      });
      if (state.encrypted && !state.locked) {
        await touchVaultActivity({ force: true });
      }

      if (result.filled) {
        await recordAccountUsage(decision.account.id).catch(() => {});
        const submitSuffix = result.submitted ? ' & submitted form' : '';
        await showPageToast(
          options.tabId,
          isRollover
            ? `Filled next ${decision.account.issuer} code${submitSuffix} (expiring soon)`
            : `Filled ${decision.account.issuer} code${submitSuffix}`,
          'success',
        );
      } else {
        await showPageToast(
          options.tabId,
          `No 2FA input box found on ${decision.hostname}. Open Authenticator to copy.`,
          'warning',
        );
      }
      return;
    }

    const clearDelay = computeClipboardClearDelaySeconds(
      state.settings.clipboardClearSeconds,
      decision.account.type === 'hotp' ? undefined : remainingSeconds,
    );
    const copied = await withClipboardQueue(async () => {
      const ok = await writeClipboardFromBackground(code);
      if (!ok) return false;
      if (clearDelay !== null) {
        await scheduleClipboardClearInternal(clearDelay);
      } else {
        await cancelClipboardClearInternal();
      }
      return true;
    });
    if (!copied) {
      await showPageToast(
        options.tabId,
        'Could not copy 2FA code to clipboard.',
        'error',
      );
      return;
    }

    if (state.encrypted && !state.locked) {
      await touchVaultActivity({ force: true });
    }
    await recordAccountUsage(decision.account.id).catch(() => {});
    await showPageToast(
      options.tabId,
      isRollover
        ? `Copied next ${decision.account.issuer} code (expiring soon)`
        : `Copied ${decision.account.issuer} code`,
      'success',
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : '2FA action failed';
    await showPageToast(options.tabId, msg, 'error');
  }
}

async function handleInstantAutofillCommand(): Promise<void> {
  const tab = await getActiveTab();
  if (!tab?.id) return;
  await runTabOtpAction({
    tabId: tab.id,
    pageUrl: tab.url,
    mode: 'fill',
  });
}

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
  } else if (command === 'autofill-otp') {
    void handleInstantAutofillCommand();
  }
});

ext.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === AUTOLOCK_ALARM_NAME) {
    void lockVault();
    void executeClipboardClear({ force: true });
  } else if (alarm.name === CLIPBOARD_CLEAR_ALARM_NAME) {
    void executeClipboardClear();
  }
});

ext.storage.onChanged?.addListener((changes, areaName) => {
  if (areaName === 'local' && 'authenticator_settings_v1' in changes) {
    const prevLang = (
      changes.authenticator_settings_v1.oldValue as { language?: unknown } | undefined
    )?.language;
    const nextLang = (
      changes.authenticator_settings_v1.newValue as { language?: unknown } | undefined
    )?.language;
    if (prevLang !== nextLang) {
      void registerContextMenus();
    }
  } else if (areaName === 'sync' && Object.keys(changes).some(isSyncStorageKey)) {
    void (async () => {
      try {
        const settings = await getSettings();
        if (settings.syncEnabled) {
          await pullVaultFromSync();
        }
      } catch (err) {
        console.warn('Sync pull failed:', err);
      }
    })();
  }
});

ext.runtime.onMessage.addListener(
  (message: BgMessage & { target?: string }, sender, sendResponse: (res: BgResponse) => void) => {
    if (message?.target === 'offscreen') {
      return false;
    }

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
            await executeClipboardClear({ force: true });
            sendResponse({ ok: true });
            return;
          }

          case 'SCHEDULE_CLIPBOARD_CLEAR': {
            await scheduleClipboardClear(message.delaySeconds);
            sendResponse({ ok: true });
            return;
          }

          case 'CANCEL_CLIPBOARD_CLEAR': {
            await cancelClipboardClear();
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
