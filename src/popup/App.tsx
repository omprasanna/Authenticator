import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveBrandForAccount } from '../core/brand-icons';
import { DEFAULT_BACKUP_META, getBackupReminderState } from '../core/backup-reminder';
import {
  canAutofillAccountOnHost,
  extractHostname,
  getMatchingAccounts,
  isDefaultAccountForDomain,
  isStrictDomainLocked,
  matchesStrictDomain,
  scoreDomainMatch,
} from '../core/domain-match';
import {
  FAVICON_CACHE_KEY,
  isFaviconCacheFresh,
  resolveFaviconForAccount,
  type FaviconCacheMap,
} from '../core/favicon-cache';
import { createAccountFromParsed, mergeImportedAccounts } from '../core/importers';
import { resolvePopupShortcut, stepSelectionIndex } from '../core/keyboard-nav';
import { generateAccountCode, shouldRolloverCode, type GeneratedCodeInfo } from '../core/otp';
import { shouldAutoSubmit } from '../core/autofill-engine';
import { assessActivePageSecurity } from '../core/phishing-guard';
import { formatTimeOffset } from '../core/vault-health';
import { PASSKEY_UNLOCK_KEY } from '../core/passkey-unlock';
import type { MessageKey } from '../core/i18n';
import { applyDocumentLanguage, t } from '../shared/i18n';
import { parseScannedQrPayload } from '../core/qr-decode';
import {
  DEFAULT_SETTINGS,
  type Account,
  type BackupMeta,
  type BgResponse,
  type PendingScan,
  type Settings,
  type TrashedAccount,
} from '../core/types';
import { autofillCodeInTab } from '../shared/autofill-client';
import { ext, getActiveTab, sendRuntimeMessage } from '../shared/browser';
import { scheduleClipboardAutoClear } from '../shared/clipboard';
import {
  captureActiveTabFavicon,
  loadFaviconCache,
  saveFaviconForHost,
} from '../shared/favicon-store';
import {
  AlertTriangleIcon,
  CompactListIcon,
  EyeIcon,
  EyeOffIcon,
  HeartIcon,
  LockIcon,
  PlusIcon,
  ScanIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  SidePanelIcon,
} from '../shared/Icons';
import {
  isSidePanelSupported,
  openSidePanelFromPopup,
  type UiSurface,
} from '../shared/side-panel';
import { ModalDialog } from '../shared/ModalDialog';
import { applyTheme } from '../shared/theme';
import { useAutoLockActivity } from '../shared/useAutoLockActivity';
import {
  inspectRemoteSyncVault,
  loadVaultState,
  lockVault,
  moveAccountToTrash,
  mutateAccounts,
  recordAccountUsage,
  removePendingScans,
  restoreTrashedAccount,
  saveSettings,
  snoozeBackupReminder,
  touchVaultActivity,
  unlockVault,
  unlockVaultWithPasskey,
} from '../shared/vault-store';
import { AccountRow } from './components/AccountRow';
import { AddAccountModal } from './components/AddAccountModal';
import { EditAccountModal } from './components/EditAccountModal';
import { RecoveryCodesModal } from './components/RecoveryCodesModal';
import { ShowQrModal } from './components/ShowQrModal';
import { UnlockView } from './components/UnlockView';

export function App({ surface = 'popup' }: { surface?: UiSurface } = {}) {
  const showSidePanelBtn = surface === 'popup' && isSidePanelSupported();
  const [loading, setLoading] = useState(true);
  const [encrypted, setEncrypted] = useState(false);
  const [locked, setLocked] = useState(false);
  const [passkeyEnabled, setPasskeyEnabled] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [trash, setTrash] = useState<TrashedAccount[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [backupMeta, setBackupMeta] = useState<BackupMeta>(DEFAULT_BACKUP_META);
  const [hasRemoteSyncVault, setHasRemoteSyncVault] = useState(false);
  const [pendingScans, setPendingScans] = useState<PendingScan[]>([]);

  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [activeWindowId, setActiveWindowId] = useState<number | null>(null);
  const [activeHostname, setActiveHostname] = useState<string | null>(null);
  const [activeTabInfo, setActiveTabInfo] = useState<{
    id?: number;
    url?: string;
    favIconUrl?: string;
  } | null>(null);
  const [faviconCache, setFaviconCache] = useState<FaviconCacheMap>({});

  const [search, setSearch] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string>('ALL');
  const [codes, setCodes] = useState<Record<string, GeneratedCodeInfo>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [undoAccountId, setUndoAccountId] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(() => new Set());
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  const [addOpen, setAddOpen] = useState(false);
  const [qrAccount, setQrAccount] = useState<Account | null>(null);
  const [editAccount, setEditAccount] = useState<Account | null>(null);
  const [recoveryAccountId, setRecoveryAccountId] = useState<string | null>(null);
  const [deleteAccount, setDeleteAccount] = useState<Account | null>(null);
  const [acknowledgedWarningOrigin, setAcknowledgedWarningOrigin] = useState<string | null>(null);
  const [pendingRiskyAction, setPendingRiskyAction] = useState<{
    kind: 'copy' | 'autofill';
    account: Account;
    code: string;
    isForceNext?: boolean;
  } | null>(null);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptedFaviconHostsRef = useRef<Set<string>>(new Set());

  const tr = useCallback(
    (key: MessageKey, subs?: string | number | Array<string | number>) =>
      t(key, subs, settings.language),
    [settings.language],
  );

  const flashStatus = useCallback((msg: string, options?: { undoAccountId?: string }) => {
    setStatusMsg(msg);
    setUndoAccountId(options?.undoAccountId ?? null);
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    const duration = options?.undoAccountId ? 5000 : 2600;
    statusTimerRef.current = setTimeout(() => {
      setStatusMsg(null);
      setUndoAccountId(null);
    }, duration);
  }, []);

  const refreshState = useCallback(async () => {
    const [state, tab, cache] = await Promise.all([
      loadVaultState(),
      getActiveTab(),
      loadFaviconCache(),
    ]);
    setEncrypted(state.encrypted);
    setLocked(state.locked);
    setPasskeyEnabled(state.passkeyEnabled);
    setAccounts(state.accounts);
    setTrash(state.trash);
    setSettings(state.settings);
    setBackupMeta(state.backupMeta);
    setPendingScans(state.pendingScans);
    setFaviconCache(cache);
    if (state.pendingScans.length === 0) {
      try {
        await sendRuntimeMessage({ type: 'CLEAR_PENDING_BADGE' });
      } catch {
        // Ignore if background is not listening
      }
    }
    applyTheme(state.settings.theme);
    applyDocumentLanguage(state.settings.language, 'extName');

    if (state.accounts.length === 0 && !state.encrypted && !state.locked) {
      void inspectRemoteSyncVault()
        .then((res) => setHasRemoteSyncVault(res.exists))
        .catch(() => setHasRemoteSyncVault(false));
    } else {
      setHasRemoteSyncVault(false);
    }

    if (tab?.id !== undefined) setActiveTabId(tab.id);
    if (tab?.windowId !== undefined) setActiveWindowId(tab.windowId);
    setActiveTabInfo(tab ? { id: tab.id, url: tab.url, favIconUrl: tab.favIconUrl } : null);
    setActiveHostname(extractHostname(tab?.url));
    setLoading(false);
  }, []);

  useAutoLockActivity(encrypted && !locked);

  useEffect(() => {
    setRevealedIds(new Set());
    if (locked) {
      setRecoveryAccountId(null);
      setDeleteAccount(null);
      setPendingRiskyAction(null);
      setAcknowledgedWarningOrigin(null);
      setStatusMsg(null);
      setUndoAccountId(null);
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
        statusTimerRef.current = null;
      }
    }
  }, [settings.privacyMode, locked]);

  useEffect(() => {
    void refreshState();
    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName === 'local' || areaName === 'session') {
        if (
          'authenticator_vault_v1' in changes ||
          'authenticator_settings_v1' in changes ||
          'authenticator_backup_meta_v1' in changes ||
          'authenticator_session_aes_jwk' in changes ||
          'authenticator_pending_scans' in changes ||
          FAVICON_CACHE_KEY in changes ||
          PASSKEY_UNLOCK_KEY in changes
        ) {
          void refreshState();
        }
      }
    };
    ext.storage.onChanged.addListener(onStorageChanged);
    return () => ext.storage.onChanged.removeListener(onStorageChanged);
  }, [refreshState]);

  useEffect(() => {
    if (surface !== 'sidepanel') return;
    let cancelled = false;
    const syncActiveTab = () => {
      void getActiveTab().then((tab) => {
        if (cancelled) return;
        setActiveTabId(tab?.id ?? null);
        setActiveWindowId(tab?.windowId ?? null);
        setActiveTabInfo(tab ? { id: tab.id, url: tab.url, favIconUrl: tab.favIconUrl } : null);
        setActiveHostname(extractHostname(tab?.url));
      });
    };
    const onTabUpdated = (
      _tabId: number,
      changeInfo: { url?: string; status?: string },
      tab: { active?: boolean },
    ) => {
      if (tab.active && (changeInfo.url !== undefined || changeInfo.status === 'complete')) {
        syncActiveTab();
      }
    };
    ext.tabs?.onActivated?.addListener(syncActiveTab);
    ext.tabs?.onUpdated?.addListener(onTabUpdated);
    return () => {
      cancelled = true;
      ext.tabs?.onActivated?.removeListener(syncActiveTab);
      ext.tabs?.onUpdated?.removeListener(onTabUpdated);
    };
  }, [surface]);

  const domainSecurity = useMemo(
    () =>
      settings.phishingGuardEnabled
        ? assessActivePageSecurity(activeTabInfo?.url, accounts)
        : {
            safe: true,
            hostname: activeHostname,
            protocol: null,
            warnings: [],
            highestSeverity: 'none' as const,
          },
    [settings.phishingGuardEnabled, activeTabInfo?.url, activeHostname, accounts],
  );

  const domainSecurityOrigin =
    domainSecurity.protocol && domainSecurity.hostname
      ? `${domainSecurity.protocol}//${domainSecurity.hostname}`
      : null;

  useEffect(() => {
    setAcknowledgedWarningOrigin(null);
    setPendingRiskyAction(null);
  }, [domainSecurity.protocol, domainSecurity.hostname, settings.phishingGuardEnabled]);

  // Capture & cache active tab favicon locally when a matching non-brand account lacks a fresh icon
  useEffect(() => {
    if (locked || !activeHostname || !activeTabInfo) return;
    if (attemptedFaviconHostsRef.current.has(activeHostname)) return;
    if (isFaviconCacheFresh(faviconCache, activeHostname)) return;

    const needsFavicon = accounts.some(
      (acc) => scoreDomainMatch(acc, activeHostname) >= 70 && !resolveBrandForAccount(acc),
    );
    if (!needsFavicon) return;

    attemptedFaviconHostsRef.current.add(activeHostname);
    let cancelled = false;

    void (async () => {
      const captured = await captureActiveTabFavicon(activeTabInfo);
      if (!captured) return;
      const updated = await saveFaviconForHost(captured.hostname, captured.dataUrl);
      if (!cancelled) {
        setFaviconCache(updated);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [locked, accounts, activeHostname, activeTabInfo, faviconCache]);

  // Live code & countdown ticker
  useEffect(() => {
    if (locked || accounts.length === 0) {
      setCodes({});
      return;
    }

    let cancelled = false;
    const updateCodes = async () => {
      const now = Date.now();
      const entries = await Promise.all(
        accounts.map(async (acc) => {
          try {
            const info = await generateAccountCode(
              acc,
              now,
              settings.showNextCode || settings.smartExpiryRollover,
              settings.timeOffsetSeconds,
            );
            return [acc.id, info] as const;
          } catch {
            return [
              acc.id,
              {
                code: 'ERROR',
                remainingSeconds: 0,
                period: acc.period || 30,
                progress: 0,
              },
            ] as const;
          }
        }),
      );
      if (!cancelled) {
        setCodes(Object.fromEntries(entries));
      }
    };

    void updateCodes();
    const timer = setInterval(() => {
      void updateCodes();
    }, 300);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [accounts, locked, settings.showNextCode, settings.smartExpiryRollover, settings.timeOffsetSeconds]);

  // Keyboard shortcut: "/" focuses search (replaced with full nav handler below)
  const folders = useMemo(() => {
    const set = new Set<string>();
    for (const acc of accounts) {
      if (acc.folder.trim()) set.add(acc.folder.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [accounts]);

  const sortedAccounts = useMemo(() => {
    return [...accounts].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.order - b.order;
    });
  }, [accounts]);

  const matchedAccounts = useMemo(() => {
    if (search.trim() || selectedFolder !== 'ALL') return [];
    return getMatchingAccounts(sortedAccounts, activeHostname);
  }, [sortedAccounts, activeHostname, search, selectedFolder]);

  const matchedIds = useMemo(
    () => new Set(matchedAccounts.map((a) => a.id)),
    [matchedAccounts],
  );

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedAccounts.filter((acc) => {
      if (selectedFolder === 'PINNED' && !acc.pinned) return false;
      if (selectedFolder !== 'ALL' && selectedFolder !== 'PINNED' && acc.folder !== selectedFolder) {
        return false;
      }
      if (!q) return !matchedIds.has(acc.id);
      return (
        acc.issuer.toLowerCase().includes(q) ||
        acc.label.toLowerCase().includes(q) ||
        acc.folder.toLowerCase().includes(q) ||
        acc.domains.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [sortedAccounts, search, selectedFolder, matchedIds]);

  const visibleAccounts = useMemo(
    () => [...matchedAccounts, ...filteredAccounts],
    [matchedAccounts, filteredAccounts],
  );

  // Reset highlighted row whenever search or folder filter changes
  useEffect(() => {
    setSelectedIndex(visibleAccounts.length > 0 ? 0 : -1);
  }, [search, selectedFolder]);

  // Clamp highlighted row when account count changes
  useEffect(() => {
    setSelectedIndex((curr) => {
      if (visibleAccounts.length === 0) return -1;
      if (curr < 0) return 0;
      return Math.min(curr, visibleAccounts.length - 1);
    });
  }, [visibleAccounts.length]);

  // Keep keyboard-selected row visible inside the scroll container
  useEffect(() => {
    if (selectedIndex < 0) return;
    const el = document.querySelector('[data-selected="true"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  async function updateAccounts(
    updater: (latest: Account[]) => Account[],
    options?: { markBackupDirty?: boolean },
  ): Promise<Account[]> {
    const next = await mutateAccounts(updater, options);
    setAccounts(next);
    return next;
  }

  async function handleUnlock(passphrase: string): Promise<void> {
    await unlockVault(passphrase);
    await sendRuntimeMessage({ type: 'RESET_AUTOLOCK' });
    await refreshState();
  }

  async function handleUnlockWithPasskey(): Promise<void> {
    await unlockVaultWithPasskey();
    await sendRuntimeMessage({ type: 'RESET_AUTOLOCK' });
    await refreshState();
  }

  function openUnlockTab(): void {
    void ext.tabs
      .create({ url: ext.runtime.getURL('options/index.html#unlock') })
      .catch(() => openOptionsPage());
  }

  async function handleOpenSidePanel(): Promise<void> {
    try {
      const opened = await openSidePanelFromPopup({
        windowId: activeWindowId,
        tabId: activeTabId,
      });
      if (opened) {
        window.close();
      } else {
        flashStatus('Side panel is unavailable in this browser');
      }
    } catch {
      flashStatus('Could not open side panel');
    }
  }

  async function handleLock(): Promise<void> {
    await lockVault();
    await sendRuntimeMessage({ type: 'LOCK_VAULT' });
    setLocked(true);
    setAccounts([]);
    setTrash([]);
  }

  async function handleImportPendingScans(): Promise<void> {
    const batch = pendingScans;
    const incoming: Account[] = [];
    for (const scan of batch) {
      try {
        const parsed = parseScannedQrPayload(scan.uri);
        for (const p of parsed) {
          incoming.push(createAccountFromParsed(p, { hostname: scan.hostname }));
        }
      } catch {
        // skip invalid pending item
      }
    }
    let addedCount = 0;
    await updateAccounts((latest) => {
      const { merged, added } = mergeImportedAccounts(latest, incoming);
      addedCount = added.length;
      return added.length > 0 ? merged : latest;
    });
    const remaining = await removePendingScans(batch.map((scan) => scan.id));
    setPendingScans(remaining);
    await sendRuntimeMessage({ type: 'CLEAR_PENDING_BADGE' });
    flashStatus(addedCount > 0 ? `Saved ${addedCount} scanned account(s)` : 'Already in vault');
  }

  async function handleDismissPending(): Promise<void> {
    const remaining = await removePendingScans(pendingScans.map((scan) => scan.id));
    setPendingScans(remaining);
    await sendRuntimeMessage({ type: 'CLEAR_PENDING_BADGE' });
  }

  async function handleAddAccounts(incoming: Account[]): Promise<void> {
    let addedAccounts: Account[] = [];
    let skippedDuplicates = 0;
    await updateAccounts((latest) => {
      const result = mergeImportedAccounts(latest, incoming);
      addedAccounts = result.added;
      skippedDuplicates = result.skippedDuplicates;
      return result.added.length > 0 ? result.merged : latest;
    });
    if (addedAccounts.length > 0) {
      flashStatus(
        addedAccounts.length === 1
          ? `Added ${addedAccounts[0].issuer}`
          : `Added ${addedAccounts.length} accounts`,
      );
    } else if (skippedDuplicates > 0) {
      flashStatus('Account already exists in vault');
    }
  }

  async function handleStartScreenCapture(): Promise<void> {
    if (activeTabId === null || activeWindowId === null || !activeHostname) {
      flashStatus(
        surface === 'sidepanel'
          ? 'Press Alt+Shift+Q to scan the active page, or click + to upload/paste a QR image.'
          : 'Open a regular webpage (http/https) to capture QR codes',
      );
      return;
    }

    try {
      // Capture visible tab immediately while activeTab permission is freshly granted
      const screenshotDataUrl = await ext.tabs.captureVisibleTab(activeWindowId, {
        format: 'jpeg',
        quality: 95,
      });
      const res = await sendRuntimeMessage<BgResponse>({
        type: 'START_SCREEN_CAPTURE',
        tabId: activeTabId,
        windowId: activeWindowId,
        screenshotDataUrl,
        hostname: activeHostname,
      });
      if (!res?.ok) {
        flashStatus(res?.error || 'Could not start capture on this page');
        return;
      }
      if (surface === 'popup') {
        window.close();
      }
    } catch {
      flashStatus(
        surface === 'sidepanel'
          ? 'Press Alt+Shift+Q to scan the active page, or click + to upload/paste a QR image.'
          : 'Cannot capture restricted browser pages — use Image Upload instead',
      );
    }
  }

  function shouldConfirmRiskyAction(kind: 'copy' | 'autofill'): boolean {
    if (!settings.phishingGuardEnabled || domainSecurity.safe) return false;
    if (acknowledgedWarningOrigin && acknowledgedWarningOrigin === domainSecurityOrigin) {
      return false;
    }
    if (domainSecurity.highestSeverity === 'high') return true;
    return (
      kind === 'autofill' &&
      domainSecurity.warnings.some((w) => w.reason === 'insecure_http')
    );
  }

  function getClipboardClearSeconds(account: Account, isRollover: boolean): number | undefined {
    if (account.type === 'hotp') return undefined;
    const info = codes[account.id];
    if (!info) return undefined;
    return info.remainingSeconds + (isRollover ? info.period : 0);
  }

  async function executeCopy(account: Account, code: string, isRollover = false): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      void scheduleClipboardAutoClear(
        settings.clipboardClearSeconds,
        getClipboardClearSeconds(account, isRollover),
      );
      if (encrypted && !locked) {
        await touchVaultActivity({ force: true });
      }
      void recordAccountUsage(account.id).catch(() => {});
      setCopiedId(account.id);
      setTimeout(() => {
        setCopiedId((curr) => (curr === account.id ? null : curr));
      }, 1500);
      if (isRollover) {
        flashStatus(`Copied next code for ${account.issuer} (current expiring)`);
      }
    } catch {
      flashStatus('Clipboard copy failed');
    }
  }

  async function handleCopy(account: Account, code: string, forceNext = false): Promise<void> {
    const info = codes[account.id];
    const isRollover =
      forceNext ||
      Boolean(
        settings.smartExpiryRollover &&
          shouldRolloverCode(account, info?.remainingSeconds ?? 30, true),
      );
    const effectiveCode = isRollover && info?.nextCode ? info.nextCode : code;

    if (shouldConfirmRiskyAction('copy')) {
      setPendingRiskyAction({ kind: 'copy', account, code: effectiveCode, isForceNext: forceNext });
      return;
    }
    await executeCopy(account, effectiveCode, isRollover);
  }

  async function executeAutofill(account: Account, code: string, isRollover = false): Promise<void> {
    if (activeTabId === null) return;
    if (encrypted && !locked) {
      await touchVaultActivity({ force: true });
    }
    try {
      const strictLocked = isStrictDomainLocked(account, settings.strictDomainLock);
      const autofillAllowed = canAutofillAccountOnHost(
        account,
        activeHostname,
        settings.strictDomainLock,
      ).allowed;
      const canAutoSubmit = shouldAutoSubmit({
        account,
        settings,
        isPhishingWarning: !domainSecurity.safe,
        isDomainBlocked: !autofillAllowed,
      });

      const res = await autofillCodeInTab(activeTabId, code, {
        allowHost: strictLocked
          ? (host) => matchesStrictDomain(account, host)
          : undefined,
        autoSubmit: canAutoSubmit,
      });

      if (res.filled) {
        await recordAccountUsage(account.id).catch(() => {});
        const submitSuffix = res.submitted ? ' & submitted form' : '';
        flashStatus(
          isRollover
            ? `Filled next ${account.issuer} code${submitSuffix} (expiring soon)`
            : `Filled ${account.issuer} code${submitSuffix}`,
        );
        if (surface === 'popup') {
          setTimeout(() => window.close(), 450);
        }
      } else {
        await navigator.clipboard.writeText(code);
        void scheduleClipboardAutoClear(
          settings.clipboardClearSeconds,
          getClipboardClearSeconds(account, isRollover),
        );
        void recordAccountUsage(account.id).catch(() => {});
        flashStatus(
          surface === 'sidepanel'
            ? 'Code copied — press Alt+Shift+A or right-click to autofill from Side Panel'
            : isRollover
              ? 'No OTP box found — copied next code'
              : 'No OTP box found — code copied to clipboard',
        );
      }
    } catch {
      await navigator.clipboard.writeText(code);
      void scheduleClipboardAutoClear(
        settings.clipboardClearSeconds,
        getClipboardClearSeconds(account, isRollover),
      );
      void recordAccountUsage(account.id).catch(() => {});
      flashStatus(
        surface === 'sidepanel'
          ? 'Code copied — press Alt+Shift+A or right-click to autofill from Side Panel'
          : 'Autofill unavailable on this page — code copied',
      );
    }
  }

  async function handleAutofill(account: Account, code: string, forceNext = false): Promise<void> {
    const check = canAutofillAccountOnHost(account, activeHostname, settings.strictDomainLock);
    if (!check.allowed && check.reason === 'strict_domain_lock') {
      flashStatus(
        `Fill blocked by Strict Domain-Lock on ${activeHostname || 'this page'}`,
      );
      return;
    }

    const info = codes[account.id];
    const isRollover =
      forceNext ||
      Boolean(
        settings.smartExpiryRollover &&
          shouldRolloverCode(account, info?.remainingSeconds ?? 30, true),
      );
    const effectiveCode = isRollover && info?.nextCode ? info.nextCode : code;

    if (shouldConfirmRiskyAction('autofill')) {
      setPendingRiskyAction({
        kind: 'autofill',
        account,
        code: effectiveCode,
        isForceNext: forceNext,
      });
      return;
    }
    await executeAutofill(account, effectiveCode, isRollover);
  }

  async function handleTogglePin(account: Account): Promise<void> {
    await updateAccounts((latest) =>
      latest.map((a) => (a.id === account.id ? { ...a, pinned: !a.pinned } : a)),
    );
  }

  async function handleSetDefaultDomain(account: Account): Promise<void> {
    if (!activeHostname) return;
    const host = extractHostname(activeHostname) ?? activeHostname.toLowerCase();
    const isCurrentlyDefault = isDefaultAccountForDomain(account, host);

    await updateAccounts((latest) =>
      latest.map((a) => {
        const currentDefaults = (a.defaultForDomains ?? []).filter(
          (d) => (extractHostname(d) ?? d.trim().toLowerCase()) !== host,
        );
        if (a.id === account.id) {
          if (isCurrentlyDefault) {
            return {
              ...a,
              defaultForDomains: currentDefaults.length > 0 ? currentDefaults : undefined,
            };
          }
          return {
            ...a,
            defaultForDomains: [...currentDefaults, host],
          };
        }
        return {
          ...a,
          defaultForDomains: currentDefaults.length > 0 ? currentDefaults : undefined,
        };
      }),
    );

    flashStatus(
      isCurrentlyDefault
        ? `Removed default for ${activeHostname}`
        : `Set ${account.issuer} as default for ${activeHostname} (Alt+Shift+A)`,
    );
  }

  async function handleTogglePrivacyMode(): Promise<void> {
    const next = await saveSettings({ privacyMode: !settings.privacyMode });
    setSettings(next);
    setRevealedIds(new Set());
    flashStatus(
      next.privacyMode
        ? 'Privacy Mode on — codes hidden'
        : 'Privacy Mode off — codes visible',
    );
  }

  async function handleToggleCompactMode(): Promise<void> {
    const next = await saveSettings({ compactMode: !settings.compactMode });
    setSettings(next);
    flashStatus(
      next.compactMode ? 'Compact View enabled' : 'Comfortable View enabled',
    );
  }

  function handleToggleReveal(accountId: string): void {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(accountId)) {
        next.delete(accountId);
      } else {
        next.add(accountId);
      }
      return next;
    });
  }

  async function handleIncrementHotp(account: Account): Promise<void> {
    const now = Math.floor(Date.now());
    await updateAccounts(
      (latest) =>
        latest.map((a) =>
          a.id === account.id
            ? { ...a, counter: a.counter + 1, lastUsedAt: Math.max(a.lastUsedAt ?? 0, now) }
            : a,
        ),
      { markBackupDirty: false },
    );
  }

  async function handleSaveEdit(updated: Account): Promise<void> {
    await updateAccounts((latest) =>
      latest.map((a) => (a.id === updated.id ? updated : a)),
    );
    flashStatus(`Updated ${updated.issuer}`);
  }

  async function handleSaveRecovery(
    accountId: string,
    updater: (latest: Account) => Account,
  ): Promise<void> {
    await updateAccounts((latest) => {
      let changed = false;
      const mapped = latest.map((a) => {
        if (a.id !== accountId) return a;
        const next = updater(a);
        if (next !== a) changed = true;
        return next;
      });
      return changed ? mapped : latest;
    });
  }

  async function handleConfirmDelete(): Promise<void> {
    if (!deleteAccount) return;
    const target = deleteAccount;
    const res = await moveAccountToTrash(target.id);
    setAccounts(res.accounts);
    setTrash(res.trash);
    setDeleteAccount(null);
    if (res.removed) {
      flashStatus(`Moved ${res.removed.issuer} to Trash`, { undoAccountId: res.removed.id });
    }
  }

  async function handleUndoDelete(): Promise<void> {
    if (!undoAccountId) return;
    const targetId = undoAccountId;
    setUndoAccountId(null);
    const res = await restoreTrashedAccount(targetId);
    setAccounts(res.accounts);
    setTrash(res.trash);
    flashStatus(res.restored ? `Restored ${res.restored.issuer}` : 'Account is no longer in Trash');
  }

  async function handleReorderDrop(targetId: string): Promise<void> {
    if (!dragId || dragId === targetId) {
      setDragId(null);
      setDragOverId(null);
      return;
    }
    setDragId(null);
    setDragOverId(null);
    await updateAccounts(
      (latest) => {
        const list = [...latest].sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return a.order - b.order;
        });
        const fromIdx = list.findIndex((a) => a.id === dragId);
        const toIdx = list.findIndex((a) => a.id === targetId);
        if (fromIdx === -1 || toIdx === -1) return latest;

        const [moved] = list.splice(fromIdx, 1);
        list.splice(toIdx, 0, moved);
        return list.map((acc, idx) => ({ ...acc, order: idx }));
      },
      { markBackupDirty: false },
    );
  }

  function openOptionsPage(): void {
    void ext.runtime.openOptionsPage();
  }

  async function openTrashPage(): Promise<void> {
    try {
      await ext.tabs.create({ url: ext.runtime.getURL('options/index.html#trash') });
    } catch {
      openOptionsPage();
    }
  }

  async function openBackupPage(): Promise<void> {
    try {
      await ext.tabs.create({ url: ext.runtime.getURL('options/index.html#backup') });
    } catch {
      openOptionsPage();
    }
  }

  async function openHealthPage(): Promise<void> {
    try {
      await ext.tabs.create({ url: ext.runtime.getURL('options/index.html#health') });
    } catch {
      openOptionsPage();
    }
  }

  async function handleSnoozeBackupReminder(): Promise<void> {
    const next = await snoozeBackupReminder();
    setBackupMeta(next);
    flashStatus('Backup reminder snoozed for 7 days');
  }

  const backupReminder = useMemo(
    () =>
      getBackupReminderState(
        backupMeta,
        accounts.length,
        settings.backupRemindersEnabled,
      ),
    [backupMeta, accounts.length, settings.backupRemindersEnabled],
  );

  const recoveryAccount = useMemo(
    () => accounts.find((a) => a.id === recoveryAccountId) ?? null,
    [accounts, recoveryAccountId],
  );

  const canAutofill = activeTabId !== null && Boolean(activeHostname);
  const canReorder = !search.trim() && selectedFolder === 'ALL';

  // Keyboard-first popup navigation: "/", ArrowUp/Down, Enter, Shift+Enter, 1-9, Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const active = document.activeElement;
      const tag = active?.tagName ?? '';
      const isSearchInput = active === searchInputRef.current;
      const isTextInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      const isInteractiveControl = !isSearchInput && (tag === 'BUTTON' || tag === 'A');
      const hasOpenModal = Boolean(
        addOpen ||
          qrAccount ||
          editAccount ||
          recoveryAccountId ||
          deleteAccount ||
          pendingRiskyAction,
      );

      const action = resolvePopupShortcut({
        key: e.key,
        shiftKey: e.shiftKey,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        altKey: e.altKey,
        locked,
        hasOpenModal,
        isSearchInput,
        isTextInput,
        isInteractiveControl,
        visibleCount: visibleAccounts.length,
        selectedIndex,
      });

      switch (action.type) {
        case 'FOCUS_SEARCH':
          e.preventDefault();
          searchInputRef.current?.focus();
          return;
        case 'CLEAR_SEARCH':
          e.preventDefault();
          if (search) {
            setSearch('');
          } else {
            searchInputRef.current?.blur();
          }
          return;
        case 'MOVE_SELECTION':
          e.preventDefault();
          setSelectedIndex((curr) =>
            stepSelectionIndex(curr, action.delta, visibleAccounts.length),
          );
          return;
        case 'ACTIVATE_SELECTED': {
          const acc = visibleAccounts[action.index];
          const code = acc ? codes[acc.id]?.code : undefined;
          if (!acc || !code || code === 'ERROR') return;
          e.preventDefault();
          if (action.action === 'autofill' && canAutofill) {
            void handleAutofill(acc, code);
          } else {
            void handleCopy(acc, code);
          }
          return;
        }
        case 'QUICK_COPY': {
          const acc = visibleAccounts[action.index];
          const code = acc ? codes[acc.id]?.code : undefined;
          if (!acc || !code || code === 'ERROR') return;
          e.preventDefault();
          setSelectedIndex(action.index);
          void handleCopy(acc, code);
          return;
        }
        case 'NONE':
          return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    addOpen,
    qrAccount,
    editAccount,
    recoveryAccountId,
    deleteAccount,
    locked,
    visibleAccounts,
    selectedIndex,
    search,
    codes,
    canAutofill,
  ]);

  return (
    <div className={`popup-shell${surface === 'sidepanel' ? ' sidepanel' : ''}`}>
      <header className="popup-header">
        <div className="brand">
          <div className="brand-mark">
            <ShieldIcon size={15} />
          </div>
          <h1 className="brand-title">Authenticator</h1>
        </div>

        <div className="header-actions">
          {!locked && (
            <>
              <button
                type="button"
                className="scan-chip"
                title="Capture a QR code from the current webpage (Alt+Shift+Q)"
                onClick={() => void handleStartScreenCapture()}
              >
                <ScanIcon size={13} />
                {tr('scanBtn')}
              </button>
              <button
                type="button"
                className="btn-icon"
                title={tr('addAccountTitle')}
                aria-label={tr('addAccountTitle')}
                onClick={() => setAddOpen(true)}
              >
                <PlusIcon size={16} />
              </button>
              <button
                type="button"
                className={`btn-icon${settings.privacyMode ? ' active' : ''}`}
                title={tr(settings.privacyMode ? 'privacyModeOn' : 'privacyModeOff')}
                aria-label={tr(settings.privacyMode ? 'privacyModeOn' : 'privacyModeOff')}
                aria-pressed={settings.privacyMode}
                onClick={() => void handleTogglePrivacyMode()}
              >
                {settings.privacyMode ? <EyeOffIcon size={15} /> : <EyeIcon size={15} />}
              </button>
            </>
          )}

          {showSidePanelBtn && (
            <button
              type="button"
              className="btn-icon"
              title={tr('openSidePanel')}
              aria-label={tr('openSidePanel')}
              onClick={() => void handleOpenSidePanel()}
            >
              <SidePanelIcon size={15} />
            </button>
          )}

          {encrypted && !locked && (
            <button
              type="button"
              className="btn-icon"
              title={tr('lockVault')}
              aria-label={tr('lockVault')}
              onClick={() => void handleLock()}
            >
              <LockIcon size={15} />
            </button>
          )}

          <button
            type="button"
            className="btn-icon"
            title={tr('openSettings')}
            aria-label={tr('openSettings')}
            onClick={openOptionsPage}
          >
            <SettingsIcon size={15} />
          </button>
        </div>
      </header>

      {loading ? (
        <div className="empty-state">
          <p className="empty-desc">Loading vault…</p>
        </div>
      ) : locked ? (
        <UnlockView
          pendingCount={pendingScans.length}
          language={settings.language}
          passkeyEnabled={passkeyEnabled}
          onUnlock={handleUnlock}
          onUnlockWithPasskey={handleUnlockWithPasskey}
          onOpenTabUnlock={surface === 'popup' ? openUnlockTab : undefined}
        />
      ) : (
        <>
          {accounts.length > 0 && (
            <div className="search-bar-wrap">
              <div className="search-row">
                <div className="search-box">
                  <span className="search-icon">
                    <SearchIcon size={13} />
                  </span>
                  <input
                    ref={searchInputRef}
                    type="search"
                    className="search-input"
                    placeholder={tr('searchPlaceholder')}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className={`btn-icon density-toggle${settings.compactMode ? ' active' : ''}`}
                  title={tr(settings.compactMode ? 'compactViewOn' : 'compactViewOff')}
                  aria-label={tr(settings.compactMode ? 'compactViewOn' : 'compactViewOff')}
                  aria-pressed={settings.compactMode}
                  onClick={() => void handleToggleCompactMode()}
                >
                  <CompactListIcon size={14} />
                </button>
              </div>

              {(folders.length > 0 || accounts.some((a) => a.pinned)) && (
                <div className="folder-pills" role="tablist" aria-label="Filter accounts">
                  <button
                    type="button"
                    className={`pill${selectedFolder === 'ALL' ? ' active' : ''}`}
                    onClick={() => setSelectedFolder('ALL')}
                  >
                    {tr('allFilter', accounts.length)}
                  </button>
                  {accounts.some((a) => a.pinned) && (
                    <button
                      type="button"
                      className={`pill${selectedFolder === 'PINNED' ? ' active' : ''}`}
                      onClick={() => setSelectedFolder('PINNED')}
                    >
                      {tr('pinnedFilter')}
                    </button>
                  )}
                  {folders.map((f) => (
                    <button
                      key={f}
                      type="button"
                      className={`pill${selectedFolder === f ? ' active' : ''}`}
                      onClick={() => setSelectedFolder(f)}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {!domainSecurity.safe && (
            <div
              className={`banner phishing-banner ${domainSecurity.highestSeverity === 'high' ? 'banner-danger' : 'banner-warning'}`}
              role="alert"
            >
              <AlertTriangleIcon size={15} style={{ flexShrink: 0 }} />
              <div className="banner-text">
                <strong>{domainSecurity.warnings[0].title}</strong>
                <div className="phishing-banner-detail">
                  {domainSecurity.warnings[0].detail}
                </div>
              </div>
            </div>
          )}

          {pendingScans.length > 0 ? (
            <div className="banner banner-warning">
              <span className="banner-text">
                {pendingScans.length} scanned QR {pendingScans.length === 1 ? 'code' : 'codes'} ready
              </span>
              <button
                type="button"
                className="btn btn-primary"
                style={{ padding: '4px 8px', fontSize: 11 }}
                onClick={() => void handleImportPendingScans()}
              >
                Save
              </button>
              <button
                type="button"
                className="btn"
                style={{ padding: '4px 8px', fontSize: 11 }}
                onClick={() => void handleDismissPending()}
              >
                Dismiss
              </button>
            </div>
          ) : backupReminder.shouldShowBanner ? (
            (() => {
              const displayChanges = Math.max(1, backupReminder.changesSinceBackup);
              return (
                <div className="banner banner-warning">
                  <span className="banner-text">
                    {backupReminder.reason === 'never_backed_up'
                      ? `Back up your ${accounts.length === 1 ? 'account' : `${accounts.length} accounts`} to avoid lockout`
                      : `${displayChanges} vault ${displayChanges === 1 ? 'change' : 'changes'} since last backup`}
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    onClick={() => void openBackupPage()}
                  >
                    {tr('backupNow')}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    style={{ padding: '4px 8px', fontSize: 11 }}
                    title="Snooze reminder for 7 days"
                    onClick={() => void handleSnoozeBackupReminder()}
                  >
                    {tr('snoozeLater')}
                  </button>
                </div>
              );
            })()
          ) : !encrypted && accounts.length >= 2 ? (
            <div className="banner">
              <span className="banner-text">{tr('encryptNudge')}</span>
              <button type="button" className="footer-link" onClick={openOptionsPage}>
                {tr('enableBtn')}
              </button>
            </div>
          ) : null}

          <main className={`account-scroll${settings.compactMode ? ' compact' : ''}`}>
            {accounts.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">
                  <ScanIcon size={24} />
                </div>
                <h2 className="empty-title">{tr('emptyTitle')}</h2>
                <p className="empty-desc">
                  {tr('emptyDesc')}
                </p>
                <div className="empty-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handleStartScreenCapture()}
                  >
                    <ScanIcon size={14} />
                    {tr('scanOnPage')}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setAddOpen(true)}
                  >
                    <PlusIcon size={14} />
                    {tr('uploadOrManual')}
                  </button>
                  {hasRemoteSyncVault && (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void openBackupPage()}
                    >
                      {tr('restoreFromSync')}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {matchedAccounts.length > 0 && (
                  <section aria-label="Matched website accounts">
                    <div className="section-label">
                      <span>{tr('currentSite')}</span>
                      <span className="site-badge">● {activeHostname}</span>
                    </div>
                    {matchedAccounts.map((acc, idx) => {
                      const fillCheck = canAutofillAccountOnHost(
                        acc,
                        activeHostname,
                        settings.strictDomainLock,
                      );
                      const autofillBlocked = canAutofill && !fillCheck.allowed;
                      return (
                      <AccountRow
                        key={acc.id}
                        account={acc}
                        codeInfo={codes[acc.id]}
                        faviconUrl={resolveFaviconForAccount(acc, faviconCache)}
                        matched
                        isDefaultDomain={isDefaultAccountForDomain(acc, activeHostname)}
                        onSetDefaultDomain={(a) => void handleSetDefaultDomain(a)}
                        selected={selectedIndex === idx}
                        shortcutNumber={idx < 9 ? idx + 1 : undefined}
                        copied={copiedId === acc.id}
                        showNextCode={settings.showNextCode}
                        privacyMode={settings.privacyMode}
                        revealed={revealedIds.has(acc.id)}
                        compact={settings.compactMode}
                        language={settings.language}
                        canAutofill={canAutofill}
                        autofillBlocked={autofillBlocked}
                        autofillBlockedTitle={
                          autofillBlocked
                            ? `Blocked by Strict Domain-Lock on ${activeHostname || 'this site'}`
                            : undefined
                        }
                        onCopy={(a, c) => void handleCopy(a, c)}
                        onAutofill={(a, c) => void handleAutofill(a, c)}
                        onAutofillNext={(a) => void handleAutofill(a, '', true)}
                        onToggleReveal={handleToggleReveal}
                        onTogglePin={(a) => void handleTogglePin(a)}
                        onOpenRecovery={(a) => setRecoveryAccountId(a.id)}
                        onIncrementHotp={(a) => void handleIncrementHotp(a)}
                        onShowQr={setQrAccount}
                        onEdit={setEditAccount}
                        onDelete={setDeleteAccount}
                      />
                      );
                    })}
                  </section>
                )}

                {filteredAccounts.length > 0 && (
                  <section aria-label="All accounts">
                    {matchedAccounts.length > 0 && (
                      <div className="section-label" style={{ marginTop: 6 }}>
                        <span>{tr('otherAccounts')}</span>
                        <span>{filteredAccounts.length}</span>
                      </div>
                    )}
                    {filteredAccounts.map((acc, idx) => {
                      const globalIdx = matchedAccounts.length + idx;
                      const fillCheck = canAutofillAccountOnHost(
                        acc,
                        activeHostname,
                        settings.strictDomainLock,
                      );
                      const autofillBlocked = canAutofill && !fillCheck.allowed;
                      return (
                      <AccountRow
                        key={acc.id}
                        account={acc}
                        codeInfo={codes[acc.id]}
                        faviconUrl={resolveFaviconForAccount(acc, faviconCache)}
                        selected={selectedIndex === globalIdx}
                        shortcutNumber={globalIdx < 9 ? globalIdx + 1 : undefined}
                        copied={copiedId === acc.id}
                        showNextCode={settings.showNextCode}
                        privacyMode={settings.privacyMode}
                        revealed={revealedIds.has(acc.id)}
                        compact={settings.compactMode}
                        language={settings.language}
                        canAutofill={canAutofill}
                        autofillBlocked={autofillBlocked}
                        autofillBlockedTitle={
                          autofillBlocked
                            ? `Blocked by Strict Domain-Lock on ${activeHostname || 'this site'}`
                            : undefined
                        }
                        draggable={canReorder}
                        isDragging={dragId === acc.id}
                        isDragOver={dragOverId === acc.id && dragId !== acc.id}
                        onCopy={(a, c) => void handleCopy(a, c)}
                        onAutofill={(a, c) => void handleAutofill(a, c)}
                        onAutofillNext={(a) => void handleAutofill(a, '', true)}
                        onToggleReveal={handleToggleReveal}
                        onTogglePin={(a) => void handleTogglePin(a)}
                        onOpenRecovery={(a) => setRecoveryAccountId(a.id)}
                        onIncrementHotp={(a) => void handleIncrementHotp(a)}
                        onShowQr={setQrAccount}
                        onEdit={setEditAccount}
                        onDelete={setDeleteAccount}
                        onDragStart={setDragId}
                        onDragOver={setDragOverId}
                        onDrop={(id) => void handleReorderDrop(id)}
                        onDragEnd={() => {
                          setDragId(null);
                          setDragOverId(null);
                        }}
                      />
                      );
                    })}
                  </section>
                )}

                {matchedAccounts.length === 0 && filteredAccounts.length === 0 && (
                  <div className="empty-state" style={{ padding: '28px 16px' }}>
                    <p className="empty-desc">{tr('noSearchMatch', search)}</p>
                  </div>
                )}
              </>
            )}
          </main>
        </>
      )}

      <footer className="popup-footer">
        <span>
          {encrypted
            ? settings.syncEnabled
              ? tr('footerAesSynced')
              : tr('footerAesEncrypted')
            : tr('footerLocalVault')}
        </span>
        <div className="footer-links">
          {!locked && settings.timeOffsetSeconds !== 0 && (
            <button
              type="button"
              className="footer-link"
              title="Manual TOTP clock offset is active — click to adjust"
              onClick={() => void openHealthPage()}
            >
              {tr('clockOffsetBadge', formatTimeOffset(settings.timeOffsetSeconds))}
            </button>
          )}
          {!locked && trash.length > 0 && (
            <button type="button" className="footer-link" onClick={() => void openTrashPage()}>
              {tr('trashLabel', trash.length)}
            </button>
          )}
          <a
            className="footer-link donate-link"
            href="https://github.com/sponsors/omprasanna"
            target="_blank"
            rel="noopener noreferrer"
            title={tr('donateTitle')}
          >
            <HeartIcon size={11} /> {tr('donateLabel')}
          </a>
          <button type="button" className="footer-link" onClick={openOptionsPage}>
            {tr('backupAndSettings')}
          </button>
        </div>
      </footer>

      {statusMsg && (
        <div className="status-toast" role="status" aria-live="polite">
          <span>{statusMsg}</span>
          {undoAccountId && (
            <button
              type="button"
              className="toast-action"
              onClick={() => void handleUndoDelete()}
            >
              Undo
            </button>
          )}
        </div>
      )}

      <AddAccountModal
        open={addOpen}
        activeHostname={activeHostname}
        existingFolders={folders}
        onClose={() => setAddOpen(false)}
        onStartScreenCapture={() => void handleStartScreenCapture()}
        onAddAccounts={handleAddAccounts}
      />

      <ShowQrModal
        account={qrAccount}
        clipboardClearSeconds={settings.clipboardClearSeconds}
        onClose={() => setQrAccount(null)}
        onTouchActivity={async () => {
          if (encrypted && !locked) {
            await touchVaultActivity({ force: true });
          }
        }}
        onOpenMultiTransfer={accounts.length > 1 ? () => void openBackupPage() : undefined}
      />

      <EditAccountModal
        account={editAccount}
        faviconCache={faviconCache}
        existingFolders={folders}
        onClose={() => setEditAccount(null)}
        onSave={handleSaveEdit}
      />

      <RecoveryCodesModal
        account={recoveryAccount}
        encrypted={encrypted}
        privacyMode={settings.privacyMode}
        clipboardClearSeconds={settings.clipboardClearSeconds}
        onClose={() => setRecoveryAccountId(null)}
        onUpdateAccount={handleSaveRecovery}
        onTouchActivity={async () => {
          if (encrypted && !locked) {
            await touchVaultActivity({ force: true });
          }
        }}
      />

      <ModalDialog
        open={Boolean(pendingRiskyAction)}
        title={
          domainSecurity.highestSeverity === 'high'
            ? 'Potential Phishing Site Detected'
            : 'Unencrypted HTTP Connection'
        }
        onClose={() => setPendingRiskyAction(null)}
        width={326}
      >
        {pendingRiskyAction && (
          <div>
            <p style={{ marginTop: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
              You are about to {pendingRiskyAction.kind === 'autofill' ? 'autofill' : 'copy'} the{' '}
              <strong>{pendingRiskyAction.account.issuer}</strong> code on{' '}
              <strong>{domainSecurity.hostname}</strong>.
            </p>
            {domainSecurity.warnings.map((w, idx) => (
              <div
                key={`${w.reason}-${idx}`}
                className={`alert ${w.severity === 'high' ? 'alert-error' : 'alert-warning'}`}
              >
                <strong>{w.title}:</strong> {w.detail}
              </div>
            ))}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                onClick={() => setPendingRiskyAction(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                style={{ flex: 1 }}
                onClick={() => {
                  const action = pendingRiskyAction;
                  const info = codes[action.account.id];
                  const liveIsRollover = Boolean(
                    action.isForceNext ||
                      (settings.smartExpiryRollover &&
                        shouldRolloverCode(
                          action.account,
                          info?.remainingSeconds ?? 30,
                          true,
                        )),
                  );
                  const liveCode =
                    liveIsRollover && info?.nextCode
                      ? info.nextCode
                      : info?.code ?? action.code;
                  setAcknowledgedWarningOrigin(domainSecurityOrigin);
                  setPendingRiskyAction(null);
                  if (action.kind === 'autofill') {
                    void executeAutofill(action.account, liveCode, liveIsRollover);
                  } else {
                    void executeCopy(action.account, liveCode, liveIsRollover);
                  }
                }}
              >
                Continue Anyway
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(deleteAccount)}
        title={tr('deleteModalTitle')}
        onClose={() => setDeleteAccount(null)}
        width={310}
      >
        {deleteAccount && (
          <div>
            <p style={{ marginTop: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Move <strong>{deleteAccount.issuer}</strong> ({deleteAccount.label}) to Trash? You can restore it within 30 days from Settings → Trash.
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button
                type="button"
                className="btn"
                style={{ flex: 1 }}
                onClick={() => setDeleteAccount(null)}
              >
                {tr('cancelBtn')}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                style={{ flex: 1 }}
                onClick={() => void handleConfirmDelete()}
              >
                {tr('moveToTrash')}
              </button>
            </div>
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
