import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  DEFAULT_BACKUP_META,
  formatBackupAge,
  getBackupReminderState,
} from '../core/backup-reminder';
import { createBackupFile } from '../core/crypto';
import {
  buildExportFilename,
  formatExportScopeLabel,
  getExportFolders,
  isFullVaultExport,
  selectAccountsForExport,
  type ExportScope,
} from '../core/export-selection';
import {
  UNCAT_FOLDER_FILTER,
  bulkAddDomains,
  bulkMoveToFolder,
  filterAccountsForManager,
  parseDomainsInput,
} from '../core/bulk-actions';
import {
  FAVICON_CACHE_KEY,
  resolveFaviconForAccount,
  type FaviconCacheMap,
} from '../core/favicon-cache';
import {
  createAccountFromParsed,
  exportPlaintextUris,
  mergeImportedAccounts,
  parseImportText,
} from '../core/importers';
import {
  export2FasJson,
  exportAegisJson,
  exportBitwardenJson,
  exportKeepassxcCsv,
} from '../core/exporters';
import { decodeQrFromBlob, parseScannedQrPayload } from '../core/qr-decode';
import {
  PASSKEY_UNLOCK_KEY,
  formatWebAuthnError,
} from '../core/passkey-unlock';
import { getRecoveryCodeStats } from '../core/recovery-codes';
import {
  DEFAULT_SYNC_STATUS,
  SYNC_MAX_TOTAL_BYTES,
  isSyncStorageKey,
} from '../core/sync-chunks';
import { getDaysRemainingInTrash } from '../core/trash';
import {
  MAX_TIME_OFFSET_SECONDS,
  MIN_TIME_OFFSET_SECONDS,
  analyzeVaultHealth,
  applyTimeOffset,
  clampTimeOffsetSeconds,
  formatAccountActivity,
  formatTimeOffset,
} from '../core/vault-health';
import { LANGUAGE_OPTIONS, type MessageKey } from '../core/i18n';
import {
  DEFAULT_SETTINGS,
  type Account,
  type BackupMeta,
  type LanguagePreference,
  type PasskeyUnlockConfig,
  type Settings,
  type SyncEnvelopeMeta,
  type SyncStatus,
  type ThemePreference,
  type TrashedAccount,
  type LocalSyncFolderMeta,
} from '../core/types';
import {
  DEFAULT_LOCAL_SYNC_META,
  getStoredDirectoryHandle,
  isFileSystemAccessSupported,
  removeStoredDirectoryHandle,
  storeDirectoryHandle,
  verifyDirectoryPermission,
} from '../core/local-sync-folder';
import { AccountAvatar } from '../shared/AccountAvatar';
import { ext, sendRuntimeMessage } from '../shared/browser';
import { clearFaviconCache, loadFaviconCache } from '../shared/favicon-store';
import { applyDocumentLanguage, t } from '../shared/i18n';
import { checkPasskeyPrfAvailability } from '../shared/webauthn-prf';
import {
  FingerprintIcon,
  FolderIcon,
  HeartIcon,
  HeartPulseIcon,
  LockIcon,
  PrinterIcon,
  QrIcon,
  RefreshIcon,
  SettingsIcon,
  ShieldIcon,
  TrashIcon,
  UploadIcon,
} from '../shared/Icons';
import { EmergencySheetView } from './EmergencySheetView';
import { MobileTransferModal } from './MobileTransferModal';
import { applyTheme } from '../shared/theme';
import { useAutoLockActivity } from '../shared/useAutoLockActivity';
import {
  changeVaultPassphrase,
  deleteTrashedAccountPermanently,
  disableBrowserSync,
  disablePasskeyUnlock,
  disableVaultEncryption,
  emptyTrash,
  enableBrowserSync,
  enablePasskeyUnlock,
  enableVaultEncryption,
  getBackupMeta,
  getLocalSyncMeta,
  getPasskeyUnlockConfig,
  getSyncStatus,
  inspectRemoteSyncVault,
  loadVaultState,
  lockVault,
  moveAccountToTrash,
  moveAccountsToTrash,
  mutateAccounts,
  pullVaultFromSync,
  pushVaultToSync,
  recordVaultBackup,
  restoreTrashedAccount,
  restoreTrashedAccounts,
  saveSettings,
  setLocalSyncMeta,
  touchVaultActivity,
  triggerLocalFolderSnapshot,
  unlockVault,
  unlockVaultWithPasskey,
  wipeVault,
} from '../shared/vault-store';

type Section = 'security' | 'backup' | 'appearance' | 'accounts' | 'health' | 'trash';

function sectionFromHash(hash: string): Section {
  if (hash === '#trash') return 'trash';
  if (hash === '#backup') return 'backup';
  if (hash === '#health') return 'health';
  return 'security';
}

function formatUtcClock(ms: number): string {
  return `${new Date(ms).toISOString().slice(11, 19)} UTC`;
}

function downloadTextFile(filename: string, content: string, mime = 'application/json'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function OptionsApp() {
  const [section, setSection] = useState<Section>(() =>
    sectionFromHash(window.location.hash),
  );
  const [loading, setLoading] = useState(true);
  const [encrypted, setEncrypted] = useState(false);
  const [locked, setLocked] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [trash, setTrash] = useState<TrashedAccount[]>([]);
  const [backupMeta, setBackupMeta] = useState<BackupMeta>(DEFAULT_BACKUP_META);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(DEFAULT_SYNC_STATUS);
  const [remoteSync, setRemoteSync] = useState<{
    available: boolean;
    exists: boolean;
    meta?: SyncEnvelopeMeta;
  }>({ available: true, exists: false });
  const [syncBusy, setSyncBusy] = useState(false);
  const [confirmClearSync, setConfirmClearSync] = useState(false);
  const [confirmPullOverwrite, setConfirmPullOverwrite] = useState(false);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [showEmergencySheet, setShowEmergencySheet] = useState(false);
  const [transferModal, setTransferModal] = useState<{
    accounts: Account[];
    scopeLabel?: string;
    initialMode: 'batched' | 'single';
  } | null>(null);
  const [exportMode, setExportMode] = useState<'all' | 'folder' | 'selected'>('all');
  const [exportFolder, setExportFolder] = useState('');
  const [selectedExportIds, setSelectedExportIds] = useState<Set<string>>(() => new Set());
  const [exportPickerFilter, setExportPickerFilter] = useState('');
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkSearch, setBulkSearch] = useState('');
  const [bulkFolderFilter, setBulkFolderFilter] = useState<string>('ALL');
  const [bulkFolderInput, setBulkFolderInput] = useState('');
  const [bulkDomainsInput, setBulkDomainsInput] = useState('');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [faviconCache, setFaviconCache] = useState<FaviconCacheMap>({});
  const [passkeyConfig, setPasskeyConfig] = useState<PasskeyUnlockConfig | null>(null);
  const [passkeyAvail, setPasskeyAvail] = useState<{
    supported: boolean;
    platformAvailable: boolean;
    reason?: string;
  }>({ supported: true, platformAvailable: false });
  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [offsetDraft, setOffsetDraft] = useState('0');
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  );

  const [notice, setNotice] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
    undoAccountIds?: string[];
  } | null>(null);

  // Unlock form
  const [unlockInput, setUnlockInput] = useState('');

  // Security forms
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [currentPass, setCurrentPass] = useState('');
  const [disablePass, setDisablePass] = useState('');

  // Backup / Import state
  const [exportPass, setExportPass] = useState('');
  const [importText, setImportText] = useState('');
  const [importPass, setImportPass] = useState('');
  const [needsImportPass, setNeedsImportPass] = useState(false);

  // Local sync folder state
  const [localSyncMeta, setLocalSyncMetaState] = useState<LocalSyncFolderMeta>(DEFAULT_LOCAL_SYNC_META);
  const [localSyncSupported, setLocalSyncSupported] = useState(false);
  const [localSyncHasHandle, setLocalSyncHasHandle] = useState(false);
  const [localSyncPermissionGranted, setLocalSyncPermissionGranted] = useState(false);
  const [localSyncBusy, setLocalSyncBusy] = useState(false);
  const [localSyncPassword, setLocalSyncPassword] = useState('');

  // Wipe confirmation
  const [wipeConfirm, setWipeConfirm] = useState('');

  const refresh = useCallback(async () => {
    const [state, status, remote, cache, passkey, avail, lsMeta] = await Promise.all([
      loadVaultState(),
      getSyncStatus(),
      inspectRemoteSyncVault(),
      loadFaviconCache(),
      getPasskeyUnlockConfig(),
      checkPasskeyPrfAvailability(),
      getLocalSyncMeta(),
    ]);
    setEncrypted(state.encrypted);
    setLocked(state.locked);
    setAccounts(state.accounts);
    setTrash(state.trash);
    setSettings(state.settings);
    setBackupMeta(state.backupMeta);
    setSyncStatus(status);
    setRemoteSync(remote);
    setFaviconCache(cache);
    setPasskeyConfig(state.encrypted ? passkey : null);
    setPasskeyAvail(avail);
    setLocalSyncMetaState(lsMeta);

    const supported = isFileSystemAccessSupported();
    setLocalSyncSupported(supported);
    if (supported) {
      try {
        const handle = await getStoredDirectoryHandle();
        if (handle) {
          setLocalSyncHasHandle(true);
          const granted = await verifyDirectoryPermission(handle, false);
          setLocalSyncPermissionGranted(granted);
        } else {
          setLocalSyncHasHandle(false);
          setLocalSyncPermissionGranted(false);
        }
      } catch {
        setLocalSyncHasHandle(false);
        setLocalSyncPermissionGranted(false);
      }
    }

    applyTheme(state.settings.theme);
    applyDocumentLanguage(state.settings.language, 'optionsTitle');
    setLoading(false);
  }, []);

  useAutoLockActivity(encrypted && !locked);

  useEffect(() => {
    if (section !== 'trash' || locked || trash.length === 0) {
      setConfirmEmptyTrash(false);
    }
  }, [section, locked, trash.length]);

  useEffect(() => {
    if (section !== 'backup' || locked || !settings.syncEnabled) {
      setConfirmClearSync(false);
    }
    if (section !== 'backup' || locked || settings.syncEnabled || accounts.length === 0) {
      setConfirmPullOverwrite(false);
    }
  }, [section, locked, settings.syncEnabled, accounts.length]);

  const { folders: exportFolders, hasUncategorized: hasUncategorizedExport } = useMemo(
    () => getExportFolders(accounts),
    [accounts],
  );
  const effectiveExportMode: 'all' | 'folder' | 'selected' =
    exportMode === 'folder' &&
    exportFolder !== '' &&
    !exportFolders.includes(exportFolder)
      ? 'all'
      : exportMode === 'folder' &&
          exportFolder === '' &&
          (!hasUncategorizedExport || exportFolders.length === 0)
        ? 'all'
        : exportMode;

  const cleanSelectedIds = useMemo(() => {
    const liveAccountIds = new Set(accounts.map((a) => a.id));
    const next = new Set<string>();
    for (const id of selectedExportIds) {
      if (liveAccountIds.has(id)) next.add(id);
    }
    return next;
  }, [accounts, selectedExportIds]);

  const cleanBulkIds = useMemo(() => {
    const liveAccountIds = new Set(accounts.map((a) => a.id));
    const next = new Set<string>();
    for (const id of bulkSelectedIds) {
      if (liveAccountIds.has(id)) next.add(id);
    }
    return next;
  }, [accounts, bulkSelectedIds]);

  const effectiveBulkFolderFilter =
    bulkFolderFilter === 'ALL' ||
    (bulkFolderFilter === UNCAT_FOLDER_FILTER &&
      hasUncategorizedExport &&
      exportFolders.length > 0) ||
    exportFolders.includes(bulkFolderFilter)
      ? bulkFolderFilter
      : 'ALL';

  const visibleManagerAccounts = useMemo(
    () => filterAccountsForManager(accounts, bulkSearch, effectiveBulkFolderFilter),
    [accounts, bulkSearch, effectiveBulkFolderFilter],
  );

  const visibleSelectedCount = useMemo(
    () => visibleManagerAccounts.reduce((n, a) => n + (cleanBulkIds.has(a.id) ? 1 : 0), 0),
    [visibleManagerAccounts, cleanBulkIds],
  );
  const hiddenSelectedCount = cleanBulkIds.size - visibleSelectedCount;
  const allVisibleSelected =
    visibleManagerAccounts.length > 0 && visibleSelectedCount === visibleManagerAccounts.length;
  const someVisibleSelected =
    visibleSelectedCount > 0 && visibleSelectedCount < visibleManagerAccounts.length;

  const healthReport = useMemo(
    () =>
      analyzeVaultHealth({
        accounts,
        encrypted,
        backupMeta,
        timeOffsetSeconds: settings.timeOffsetSeconds,
      }),
    [accounts, encrypted, backupMeta, settings.timeOffsetSeconds],
  );

  useEffect(() => {
    setOffsetDraft(String(settings.timeOffsetSeconds));
  }, [settings.timeOffsetSeconds]);

  useEffect(() => {
    if (section !== 'health' || locked) return;
    setClockNowMs(Date.now());
    const id = setInterval(() => setClockNowMs(Date.now()), 500);
    return () => clearInterval(id);
  }, [section, locked]);

  useEffect(() => {
    if (section !== 'accounts' || locked || cleanBulkIds.size === 0) {
      setConfirmBulkDelete(false);
    }
  }, [section, locked, cleanBulkIds.size]);

  const exportScope: ExportScope = useMemo(
    () =>
      effectiveExportMode === 'folder'
        ? { mode: 'folder', folder: exportFolder }
        : effectiveExportMode === 'selected'
          ? { mode: 'selected', ids: cleanSelectedIds }
          : { mode: 'all' },
    [effectiveExportMode, exportFolder, cleanSelectedIds],
  );

  const exportAccounts = useMemo(
    () => selectAccountsForExport(accounts, exportScope),
    [accounts, exportScope],
  );
  const isFullExport = isFullVaultExport(accounts.length, exportAccounts);
  const exportScopeLabel = useMemo(
    () => formatExportScopeLabel(exportScope),
    [exportScope],
  );

  useEffect(() => {
    if (locked || exportAccounts.length === 0) {
      setShowEmergencySheet(false);
    }
    if (locked) {
      setTransferModal(null);
      setExportMode('all');
      setExportFolder('');
      setSelectedExportIds(new Set());
      setExportPickerFilter('');
      setBulkSelectedIds(new Set());
      setBulkSearch('');
      setBulkFolderFilter('ALL');
      setBulkFolderInput('');
      setBulkDomainsInput('');
      setConfirmBulkDelete(false);
    }
  }, [locked, exportAccounts.length]);

  useEffect(() => {
    void refresh();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);

    const onHashChange = () => {
      if (
        window.location.hash === '#trash' ||
        window.location.hash === '#backup' ||
        window.location.hash === '#health'
      ) {
        setSection(sectionFromHash(window.location.hash));
      }
    };
    window.addEventListener('hashchange', onHashChange);

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ) => {
      if (areaName === 'local' || areaName === 'session') {
        if (
          'authenticator_vault_v1' in changes ||
          'authenticator_settings_v1' in changes ||
          'authenticator_backup_meta_v1' in changes ||
          'authenticator_sync_status_v1' in changes ||
          'authenticator_session_aes_jwk' in changes ||
          FAVICON_CACHE_KEY in changes ||
          PASSKEY_UNLOCK_KEY in changes
        ) {
          void refresh();
        }
      } else if (areaName === 'sync' && Object.keys(changes).some(isSyncStorageKey)) {
        void refresh();
      }
    };
    ext.storage.onChanged.addListener(onStorageChanged);

    return () => {
      mq.removeEventListener('change', onChange);
      window.removeEventListener('hashchange', onHashChange);
      ext.storage.onChanged.removeListener(onStorageChanged);
    };
  }, [refresh]);

  async function handleUnlock(e: FormEvent): Promise<void> {
    e.preventDefault();
    setNotice(null);
    try {
      await unlockVault(unlockInput);
      setUnlockInput('');
      await refresh();
      setNotice({ type: 'success', text: 'Vault unlocked.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Incorrect passphrase',
      });
    }
  }

  async function handleEnableEncryption(e: FormEvent): Promise<void> {
    e.preventDefault();
    setNotice(null);
    if (newPass.length < 8) {
      setNotice({ type: 'error', text: 'Use a master passphrase of at least 8 characters.' });
      return;
    }
    if (newPass !== confirmPass) {
      setNotice({ type: 'error', text: 'Passphrases do not match.' });
      return;
    }
    try {
      await enableVaultEncryption(newPass);
      setEncrypted(true);
      setNewPass('');
      setConfirmPass('');
      setNotice({ type: 'success', text: 'AES-256-GCM vault encryption is now enabled!' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to enable encryption' });
    }
  }

  async function handleUnlockWithPasskey(): Promise<void> {
    setNotice(null);
    setPasskeyBusy(true);
    try {
      await unlockVaultWithPasskey();
      await sendRuntimeMessage({ type: 'RESET_AUTOLOCK' }).catch(() => {});
      await refresh();
      setNotice({ type: 'success', text: 'Vault unlocked with passkey.' });
    } catch (err) {
      setNotice({ type: 'error', text: formatWebAuthnError(err) });
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleEnablePasskey(e: FormEvent): Promise<void> {
    e.preventDefault();
    setNotice(null);
    setPasskeyBusy(true);
    try {
      const cfg = await enablePasskeyUnlock(passkeyLabel);
      setPasskeyConfig(cfg);
      setPasskeyLabel('');
      setNotice({
        type: 'success',
        text: `Passkey / Biometric Unlock enabled ("${cfg.label}").`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: formatWebAuthnError(err) });
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleDisablePasskey(): Promise<void> {
    setNotice(null);
    setPasskeyBusy(true);
    try {
      await disablePasskeyUnlock();
      setPasskeyConfig(null);
      setNotice({
        type: 'warning',
        text: 'Passkey / Biometric Unlock removed. Use your master passphrase to unlock.',
      });
    } catch (err) {
      setNotice({ type: 'error', text: formatWebAuthnError(err) });
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleChangePassphrase(e: FormEvent): Promise<void> {
    e.preventDefault();
    setNotice(null);
    if (newPass.length < 8) {
      setNotice({ type: 'error', text: 'New passphrase must be at least 8 characters.' });
      return;
    }
    if (newPass !== confirmPass) {
      setNotice({ type: 'error', text: 'New passphrases do not match.' });
      return;
    }
    try {
      const hadPasskey = passkeyConfig !== null;
      await changeVaultPassphrase(currentPass, newPass);
      setCurrentPass('');
      setNewPass('');
      setConfirmPass('');
      if (hadPasskey) {
        setPasskeyConfig(null);
      }
      setNotice({
        type: 'success',
        text: hadPasskey
          ? 'Master passphrase updated. Passkey Unlock was cleared — re-enable it below if needed.'
          : 'Master passphrase updated successfully.',
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Could not change passphrase' });
    }
  }

  async function handleDisableEncryption(e: FormEvent): Promise<void> {
    e.preventDefault();
    setNotice(null);
    try {
      await disableVaultEncryption(disablePass);
      setEncrypted(false);
      setPasskeyConfig(null);
      setPasskeyLabel('');
      setDisablePass('');
      setNotice({ type: 'warning', text: 'Vault encryption disabled. Accounts are now stored locally without a passphrase.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Incorrect passphrase' });
    }
  }

  async function handleUpdateSettings(partial: Partial<Settings>): Promise<void> {
    const updated = await saveSettings(partial);
    setSettings(updated);
    if (partial.theme) {
      applyTheme(partial.theme);
    }
    if (partial.language) {
      applyDocumentLanguage(partial.language, 'optionsTitle');
    }
  }

  async function handleExportEncrypted(): Promise<void> {
    setNotice(null);
    if (exportAccounts.length === 0) {
      setNotice({ type: 'warning', text: 'Select at least one account to export.' });
      return;
    }
    if (exportPass.length < 6) {
      setNotice({ type: 'error', text: 'Enter a backup password (at least 6 characters).' });
      return;
    }
    const backup = await createBackupFile(exportAccounts, exportPass);
    if (encrypted && !locked) {
      await touchVaultActivity({ force: true });
    }
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      buildExportFilename('authenticator-backup', 'authbackup.json', exportScope, stamp),
      JSON.stringify(backup, null, 2),
    );
    if (isFullExport) {
      const meta = await recordVaultBackup();
      setBackupMeta(meta);
    }
    setExportPass('');
    setNotice({
      type: 'success',
      text: `Exported ${exportAccounts.length} account(s)${exportScopeLabel ? ` (${exportScopeLabel})` : ''} to encrypted backup.`,
    });
  }

  async function handleExportPlaintextUris(): Promise<void> {
    if (exportAccounts.length === 0) {
      setNotice({ type: 'warning', text: 'Select at least one account to export.' });
      return;
    }
    const content = exportPlaintextUris(exportAccounts);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      buildExportFilename('authenticator-uris', 'txt', exportScope, stamp),
      content,
      'text/plain',
    );
    if (isFullExport) {
      const meta = await recordVaultBackup();
      setBackupMeta(meta);
    }
    setNotice({
      type: 'warning',
      text: `Exported ${exportAccounts.length} unencrypted otpauth:// URI(s)${exportScopeLabel ? ` (${exportScopeLabel})` : ''}. Store this file securely and delete it when done.`,
    });
  }

  async function handleExportAegis(): Promise<void> {
    if (exportAccounts.length === 0) {
      setNotice({ type: 'warning', text: 'Select at least one account to export.' });
      return;
    }
    const content = exportAegisJson(exportAccounts);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      buildExportFilename('aegis-backup', 'json', exportScope, stamp),
      content,
      'application/json',
    );
    if (isFullExport) {
      const meta = await recordVaultBackup();
      setBackupMeta(meta);
    }
    setNotice({
      type: 'warning',
      text: `Exported ${exportAccounts.length} account(s)${exportScopeLabel ? ` (${exportScopeLabel})` : ''} to Aegis JSON. Store this file securely and delete it when done.`,
    });
  }

  async function handleExport2Fas(): Promise<void> {
    if (exportAccounts.length === 0) {
      setNotice({ type: 'warning', text: 'Select at least one account to export.' });
      return;
    }
    const content = export2FasJson(exportAccounts);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      buildExportFilename('2fas-backup', '2fas', exportScope, stamp),
      content,
      'application/json',
    );
    if (isFullExport) {
      const meta = await recordVaultBackup();
      setBackupMeta(meta);
    }
    setNotice({
      type: 'warning',
      text: `Exported ${exportAccounts.length} account(s)${exportScopeLabel ? ` (${exportScopeLabel})` : ''} to 2FAS format. Store this file securely and delete it when done.`,
    });
  }

  async function handleExportBitwarden(): Promise<void> {
    if (exportAccounts.length === 0) {
      setNotice({ type: 'warning', text: 'Select at least one account to export.' });
      return;
    }
    const content = exportBitwardenJson(exportAccounts);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      buildExportFilename('bitwarden-export', 'json', exportScope, stamp),
      content,
      'application/json',
    );
    if (isFullExport) {
      const meta = await recordVaultBackup();
      setBackupMeta(meta);
    }
    setNotice({
      type: 'warning',
      text: `Exported ${exportAccounts.length} account(s)${exportScopeLabel ? ` (${exportScopeLabel})` : ''} to Bitwarden JSON. Store this file securely and delete it when done.`,
    });
  }

  async function handleExportKeepassxc(): Promise<void> {
    if (exportAccounts.length === 0) {
      setNotice({ type: 'warning', text: 'Select at least one account to export.' });
      return;
    }
    const content = exportKeepassxcCsv(exportAccounts);
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(
      buildExportFilename('keepassxc-export', 'csv', exportScope, stamp),
      content,
      'text/csv',
    );
    if (isFullExport) {
      const meta = await recordVaultBackup();
      setBackupMeta(meta);
    }
    setNotice({
      type: 'warning',
      text: `Exported ${exportAccounts.length} account(s)${exportScopeLabel ? ` (${exportScopeLabel})` : ''} to KeePassXC CSV. Store this file securely and delete it when done.`,
    });
  }

  async function handleChooseFolder(): Promise<void> {
    setNotice(null);
    try {
      if (typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker !== 'function') {
        throw new Error('File System Access API is not supported in this browser.');
      }
      const picker = (window as unknown as { showDirectoryPicker: (opts?: unknown) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
      const handle = await picker({
        id: 'authenticator-backup-folder',
        mode: 'readwrite',
      });
      await storeDirectoryHandle(handle);
      setLocalSyncHasHandle(true);
      setLocalSyncPermissionGranted(true);
      const updated = await setLocalSyncMeta({
        enabled: true,
        autoBackup: true,
        folderName: handle.name || 'Selected Folder',
        lastError: null,
      });
      setLocalSyncMetaState(updated);
      setNotice({
        type: 'success',
        text: `Connected local backup folder "${handle.name}". Encrypted snapshots will be saved here.`,
      });
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not access folder',
      });
    }
  }

  async function handleDisconnectFolder(): Promise<void> {
    await removeStoredDirectoryHandle();
    setLocalSyncHasHandle(false);
    setLocalSyncPermissionGranted(false);
    const updated = await setLocalSyncMeta({
      enabled: false,
      autoBackup: false,
      folderName: '',
      lastError: null,
    });
    setLocalSyncMetaState(updated);
    setNotice({ type: 'warning', text: 'Disconnected local sync folder.' });
  }

  async function handleGrantPermission(): Promise<void> {
    const handle = await getStoredDirectoryHandle();
    if (!handle) return;
    const granted = await verifyDirectoryPermission(handle, true);
    setLocalSyncPermissionGranted(granted);
    if (granted) {
      setNotice({ type: 'success', text: 'Folder access permission granted.' });
    } else {
      setNotice({ type: 'error', text: 'Folder access permission was not granted.' });
    }
  }

  async function handleTriggerLocalSnapshot(): Promise<void> {
    setNotice(null);
    setLocalSyncBusy(true);
    try {
      const res = await triggerLocalFolderSnapshot(encrypted ? undefined : localSyncPassword);
      const updated = await getLocalSyncMeta();
      setLocalSyncMetaState(updated);
      setNotice({
        type: 'success',
        text: `Created encrypted snapshot "${res.filename}" in ${localSyncMeta.folderName || 'folder'}.`,
      });
      if (isFullExport) {
        const meta = await recordVaultBackup(res.writtenAt);
        setBackupMeta(meta);
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to write snapshot',
      });
    } finally {
      setLocalSyncBusy(false);
    }
  }

  async function runTextImport(content: string, password?: string): Promise<void> {
    setNotice(null);
    try {
      const { accounts: incoming, errors } = await parseImportText(content, password);
      if (incoming.length === 0) {
        setNotice({ type: 'error', text: errors[0] || 'No valid accounts found to import.' });
        return;
      }
      let addedCount = 0;
      let skippedDuplicates = 0;
      const merged = await mutateAccounts((latest) => {
        const result = mergeImportedAccounts(latest, incoming);
        addedCount = result.added.length;
        skippedDuplicates = result.skippedDuplicates;
        return result.added.length > 0 ? result.merged : latest;
      });
      setAccounts(merged);
      setImportText('');
      setImportPass('');
      setNeedsImportPass(false);
      setNotice({
        type: 'success',
        text: `Imported ${addedCount} account(s)${skippedDuplicates ? ` (${skippedDuplicates} duplicate skipped)` : ''}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'PASSWORD_REQUIRED') {
        setNeedsImportPass(true);
        setNotice({ type: 'warning', text: 'This backup is encrypted. Enter its password below and click Import.' });
      } else {
        setNotice({ type: 'error', text: msg });
      }
    }
  }

  async function handleImportQrImage(file: File): Promise<void> {
    setNotice(null);
    try {
      const decoded = await decodeQrFromBlob(file);
      if (!decoded) {
        setNotice({ type: 'error', text: 'No QR code detected in that image.' });
        return;
      }
      const parsed = parseScannedQrPayload(decoded);
      const incoming = parsed.map((p) => createAccountFromParsed(p));
      let addedCount = 0;
      let skippedDuplicates = 0;
      const merged = await mutateAccounts((latest) => {
        const result = mergeImportedAccounts(latest, incoming);
        addedCount = result.added.length;
        skippedDuplicates = result.skippedDuplicates;
        return result.added.length > 0 ? result.merged : latest;
      });
      setAccounts(merged);
      setNotice({
        type: 'success',
        text: `Imported ${addedCount} account(s) from QR image${skippedDuplicates ? ` (${skippedDuplicates} duplicate skipped)` : ''}.`,
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to decode QR image' });
    }
  }

  async function handleDeleteAccount(id: string): Promise<void> {
    const res = await moveAccountToTrash(id);
    setAccounts(res.accounts);
    setTrash(res.trash);
    if (res.removed) {
      setNotice({
        type: 'success',
        text: `Moved ${res.removed.issuer} to Trash (kept for 30 days).`,
        undoAccountIds: [res.removed.id],
      });
    }
  }

  async function handleRestoreFromTrash(id: string): Promise<void> {
    const res = await restoreTrashedAccount(id);
    setAccounts(res.accounts);
    setTrash(res.trash);
    if (res.restored) {
      setNotice({
        type: 'success',
        text: `Restored ${res.restored.issuer} to your vault.`,
      });
    } else {
      setNotice({
        type: 'warning',
        text: 'Account is no longer in Trash.',
      });
    }
  }

  async function handleUndoTrash(ids: string[]): Promise<void> {
    if (ids.length === 1) {
      await handleRestoreFromTrash(ids[0]);
      return;
    }
    const res = await restoreTrashedAccounts(ids);
    setAccounts(res.accounts);
    setTrash(res.trash);
    if (res.restored.length > 0) {
      setNotice({
        type: 'success',
        text: `Restored ${res.restored.length} account(s) to your vault.`,
      });
    } else {
      setNotice({
        type: 'warning',
        text: 'Those accounts are no longer in Trash.',
      });
    }
  }

  function handleToggleSelectAllVisible(): void {
    setBulkSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const acc of visibleManagerAccounts) next.delete(acc.id);
      } else {
        for (const acc of visibleManagerAccounts) next.add(acc.id);
      }
      return next;
    });
  }

  function handleToggleSelectAccount(id: string): void {
    setBulkSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleBulkMoveFolder(e?: FormEvent): Promise<void> {
    e?.preventDefault();
    if (cleanBulkIds.size === 0) return;
    let changedCount = 0;
    const updated = await mutateAccounts((latest) => {
      const res = bulkMoveToFolder(latest, cleanBulkIds, bulkFolderInput);
      changedCount = res.changedCount;
      return res.accounts;
    });
    setAccounts(updated);
    const target = bulkFolderInput.trim();
    setBulkFolderInput('');
    if (changedCount === 0) {
      setNotice({
        type: 'warning',
        text: target
          ? `Selected account(s) are already in "${target}".`
          : 'Selected account(s) already have no folder.',
      });
    } else {
      setNotice({
        type: 'success',
        text: target
          ? `Moved ${changedCount} account(s) to folder "${target}".`
          : `Cleared folder for ${changedCount} account(s).`,
      });
    }
  }

  async function handleBulkAddDomains(e?: FormEvent): Promise<void> {
    e?.preventDefault();
    if (cleanBulkIds.size === 0) return;
    const parsedDomains = parseDomainsInput(bulkDomainsInput);
    if (parsedDomains.length === 0) {
      setNotice({ type: 'warning', text: 'Enter one or more valid domains separated by commas.' });
      return;
    }
    let changedCount = 0;
    const updated = await mutateAccounts((latest) => {
      const res = bulkAddDomains(latest, cleanBulkIds, bulkDomainsInput);
      changedCount = res.changedCount;
      return res.accounts;
    });
    setAccounts(updated);
    setBulkDomainsInput('');
    if (changedCount === 0) {
      setNotice({
        type: 'warning',
        text: `Selected account(s) already include ${parsedDomains.join(', ')}.`,
      });
    } else {
      setNotice({
        type: 'success',
        text: `Added ${parsedDomains.join(', ')} to ${changedCount} account(s).`,
      });
    }
  }

  function handleBulkExportSelected(): void {
    if (cleanBulkIds.size === 0) return;
    const count = cleanBulkIds.size;
    setExportMode('selected');
    setSelectedExportIds(new Set(cleanBulkIds));
    setExportPickerFilter('');
    setSection('backup');
    setNotice({
      type: 'success',
      text: `Pre-selected ${count} account(s) for export below.`,
    });
  }

  async function handleBulkMoveToTrash(): Promise<void> {
    if (cleanBulkIds.size === 0) return;
    const ids = Array.from(cleanBulkIds);
    const res = await moveAccountsToTrash(ids);
    setAccounts(res.accounts);
    setTrash(res.trash);
    setBulkSelectedIds(new Set());
    setConfirmBulkDelete(false);
    if (res.removed.length > 0) {
      setNotice({
        type: 'success',
        text: `Moved ${res.removed.length} account(s) to Trash (kept for 30 days).`,
        undoAccountIds: res.removed.map((a) => a.id),
      });
    }
  }

  function jumpToAccountsWithSelection(ids: string[], message: string): void {
    setBulkSearch('');
    setBulkFolderFilter('ALL');
    setBulkSelectedIds(new Set(ids));
    setConfirmBulkDelete(false);
    setSection('accounts');
    setNotice({ type: 'warning', text: message });
  }

  async function handleApplyTimeOffset(rawSeconds: number): Promise<void> {
    const clamped = clampTimeOffsetSeconds(rawSeconds);
    await handleUpdateSettings({ timeOffsetSeconds: clamped });
    setOffsetDraft(String(clamped));
    setNotice({
      type: 'success',
      text:
        clamped === 0
          ? 'TOTP clock offset reset to 0s (using device UTC).'
          : `TOTP clock offset set to ${formatTimeOffset(clamped)}.`,
    });
  }

  async function handleDeletePermanently(id: string, issuer: string): Promise<void> {
    const nextTrash = await deleteTrashedAccountPermanently(id);
    setTrash(nextTrash);
    setNotice({ type: 'warning', text: `Permanently deleted ${issuer}.` });
  }

  async function handleEmptyTrash(): Promise<void> {
    await emptyTrash();
    setTrash([]);
    setConfirmEmptyTrash(false);
    setNotice({ type: 'warning', text: 'Trash emptied permanently.' });
  }

  async function handleEnableSync(strategy: 'push' | 'pull'): Promise<void> {
    setNotice(null);
    setConfirmPullOverwrite(false);
    setSyncBusy(true);
    try {
      const res = await enableBrowserSync(strategy);
      await refresh();
      setNotice({
        type: 'success',
        text:
          strategy === 'pull'
            ? res.lockedRequired
              ? 'Encrypted vault downloaded from browser sync. Enter your master passphrase to unlock.'
              : 'Encrypted vault synced from your browser account.'
            : 'Zero-knowledge browser sync enabled. Your encrypted vault is now synced.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to enable browser sync',
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleSyncNow(): Promise<void> {
    setNotice(null);
    setSyncBusy(true);
    try {
      const [remote, latestStatus, latestBackupMeta] = await Promise.all([
        inspectRemoteSyncVault(),
        getSyncStatus(),
        getBackupMeta(),
      ]);
      const remoteIsNewer =
        remote.exists &&
        remote.meta &&
        remote.meta.revisionId !== latestStatus.lastRevisionId &&
        (latestStatus.lastSyncedAt === null ||
          remote.meta.updatedAt > latestStatus.lastSyncedAt);
      const localHasNewerEdits =
        remote.meta !== undefined &&
        latestBackupMeta.lastModifiedAt !== null &&
        latestBackupMeta.lastModifiedAt > remote.meta.updatedAt &&
        (latestStatus.lastSyncedAt === null ||
          latestBackupMeta.lastModifiedAt > latestStatus.lastSyncedAt);

      if (remoteIsNewer && !localHasNewerEdits) {
        const pulled = await pullVaultFromSync({ force: true });
        await refresh();
        if (!pulled.updated) {
          setNotice({
            type: 'warning',
            text: 'Remote sync data is incomplete — waiting for browser sync to finish.',
          });
          return;
        }
        setNotice({
          type: 'success',
          text: pulled.lockedRequired
            ? 'Pulled newer encrypted vault. Enter your master passphrase to unlock.'
            : 'Pulled latest changes from browser sync.',
        });
      } else {
        const status = await pushVaultToSync();
        setSyncStatus(status);
        setNotice({ type: 'success', text: 'Encrypted vault synced.' });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Sync failed',
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleDisableSync(clearRemote: boolean): Promise<void> {
    setNotice(null);
    setSyncBusy(true);
    try {
      await disableBrowserSync({ clearRemote });
      setConfirmClearSync(false);
      await refresh();
      setNotice({
        type: clearRemote ? 'warning' : 'success',
        text: clearRemote
          ? 'Browser sync disabled and encrypted cloud copy deleted.'
          : 'Browser sync disabled on this browser.',
      });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not disable browser sync',
      });
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleWipeVault(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (wipeConfirm.trim().toUpperCase() !== 'DELETE') return;
    await wipeVault();
    setAccounts([]);
    setTrash([]);
    setBackupMeta(DEFAULT_BACKUP_META);
    setEncrypted(false);
    setLocked(false);
    setPasskeyConfig(null);
    setPasskeyLabel('');
    setShowEmergencySheet(false);
    setTransferModal(null);
    setExportMode('all');
    setExportFolder('');
    setSelectedExportIds(new Set());
    setExportPickerFilter('');
    setBulkSelectedIds(new Set());
    setBulkSearch('');
    setBulkFolderFilter('ALL');
    setBulkFolderInput('');
    setBulkDomainsInput('');
    setConfirmBulkDelete(false);
    setWipeConfirm('');
    setNotice({ type: 'warning', text: 'Vault wiped cleanly.' });
  }

  const tr = useCallback(
    (key: MessageKey, subs?: string | number | Array<string | number>) =>
      t(key, subs, settings.language),
    [settings.language],
  );

  if (loading) {
    return (
      <div className="options-shell">
        <p style={{ color: 'var(--text-secondary)' }}>Loading Vault Manager…</p>
      </div>
    );
  }

  return (
    <div className="options-shell">
      <header className="options-topbar no-print">
        <div className="options-brand">
          <div className="options-brand-mark">
            <ShieldIcon size={20} />
          </div>
          <div>
            <h1>{tr('optionsTitle')}</h1>
            <p>{tr('optionsSubtitle')}</p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className={`badge-pill${encrypted ? ' encrypted' : ''}`}>
            {encrypted
              ? locked
                ? tr('badgeLocked')
                : tr('badgeUnlocked')
              : tr('badgeLocal')}
          </span>
          {encrypted && !locked && (
            <button
              type="button"
              className="btn"
              onClick={async () => {
                await lockVault();
                await sendRuntimeMessage({ type: 'LOCK_VAULT' });
                setLocked(true);
                setShowEmergencySheet(false);
                setTransferModal(null);
                setExportMode('all');
                setExportFolder('');
                setSelectedExportIds(new Set());
                setExportPickerFilter('');
                setBulkSelectedIds(new Set());
                setBulkSearch('');
                setBulkFolderFilter('ALL');
                setBulkFolderInput('');
                setBulkDomainsInput('');
                setConfirmBulkDelete(false);
                setAccounts([]);
                setTrash([]);
                setNotice(null);
              }}
            >
              <LockIcon size={14} /> {tr('lockVault')}
            </button>
          )}
        </div>
      </header>

      {notice && (
        <div
          className={`alert alert-${notice.type} no-print${notice.undoAccountIds?.length ? ' alert-row' : ''}`}
        >
          <span>{notice.text}</span>
          {notice.undoAccountIds && notice.undoAccountIds.length > 0 && (
            <button
              type="button"
              className="btn"
              style={{ padding: '4px 10px', fontSize: 12 }}
              onClick={() => void handleUndoTrash(notice.undoAccountIds!)}
            >
              Undo
            </button>
          )}
        </div>
      )}

      {locked ? (
        <div className="card" style={{ maxWidth: 420, margin: '40px auto' }}>
          <h2>{tr('unlockVault')}</h2>
          <p className="card-desc">
            Enter your master passphrase to manage accounts, backups, and security settings.
          </p>
          {passkeyConfig && (
            <>
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                disabled={passkeyBusy}
                onClick={() => void handleUnlockWithPasskey()}
              >
                <FingerprintIcon size={15} />
                {passkeyBusy
                  ? 'Verifying passkey…'
                  : `Unlock with ${passkeyConfig.label}`}
              </button>
              <div className="unlock-divider">
                <span>or enter master passphrase</span>
              </div>
            </>
          )}
          <form onSubmit={(e) => void handleUnlock(e)}>
            <div className="field">
              <label htmlFor="opt-unlock">{tr('masterPassphrase')}</label>
              <input
                id="opt-unlock"
                type="password"
                className="input"
                placeholder={tr('enterPassphrase')}
                value={unlockInput}
                onChange={(e) => setUnlockInput(e.target.value)}
                autoFocus={!passkeyConfig}
                required
              />
            </div>
            <button
              type="submit"
              className={passkeyConfig ? 'btn' : 'btn btn-primary'}
              style={{ width: '100%' }}
            >
              {tr('unlockVault')}
            </button>
          </form>
        </div>
      ) : showEmergencySheet ? (
        <EmergencySheetView
          accounts={exportAccounts}
          scopeLabel={exportScopeLabel}
          onClose={() => setShowEmergencySheet(false)}
          onPrintTriggered={async () => {
            if (encrypted && !locked) {
              await touchVaultActivity({ force: true });
            }
            if (isFullExport) {
              const meta = await recordVaultBackup();
              setBackupMeta(meta);
            }
          }}
        />
      ) : (
        <div className="options-layout">
          <nav className="options-nav" aria-label="Settings sections">
            <button
              type="button"
              className={`nav-btn${section === 'security' ? ' active' : ''}`}
              onClick={() => setSection('security')}
            >
              <LockIcon size={15} /> {tr('navSecurity')}
            </button>
            <button
              type="button"
              className={`nav-btn${section === 'backup' ? ' active' : ''}`}
              onClick={() => setSection('backup')}
            >
              <UploadIcon size={15} /> {tr('navBackup')}
            </button>
            <button
              type="button"
              className={`nav-btn${section === 'appearance' ? ' active' : ''}`}
              onClick={() => setSection('appearance')}
            >
              <SettingsIcon size={15} /> {tr('navAppearance')}
            </button>
            <button
              type="button"
              className={`nav-btn${section === 'accounts' ? ' active' : ''}`}
              onClick={() => setSection('accounts')}
            >
              <QrIcon size={15} /> {tr('navAccounts', accounts.length)}
            </button>
            <button
              type="button"
              className={`nav-btn${section === 'health' ? ' active' : ''}`}
              onClick={() => setSection('health')}
            >
              <HeartPulseIcon size={15} /> {tr('navHealth')}{healthReport.issueCount > 0 ? ` (${healthReport.issueCount})` : ''}
            </button>
            <button
              type="button"
              className={`nav-btn${section === 'trash' ? ' active' : ''}`}
              onClick={() => setSection('trash')}
            >
              <TrashIcon size={15} /> {trash.length > 0 ? tr('trashLabel', trash.length) : tr('navTrash')}
            </button>
            <a
              className="nav-btn nav-donate"
              href="https://github.com/sponsors/omprasanna"
              target="_blank"
              rel="noopener noreferrer"
              title={tr('donateTitle')}
            >
              <HeartIcon size={15} /> {tr('donateLabel')}
            </a>
          </nav>

          <div>
            {section === 'security' && (
              <>
                <div className="card">
                  <h2>{encrypted ? 'Change Master Passphrase' : 'Enable Vault Encryption'}</h2>
                  <p className="card-desc">
                    Encrypts all stored 2FA secrets using AES-256-GCM with a key derived via PBKDF2-SHA256 (600,000 iterations). Your passphrase is never stored.
                  </p>

                  {!encrypted ? (
                    <form onSubmit={(e) => void handleEnableEncryption(e)}>
                      <div className="form-row">
                        <div className="field">
                          <label htmlFor="sec-new-pass">Master Passphrase</label>
                          <input
                            id="sec-new-pass"
                            type="password"
                            className="input"
                            minLength={8}
                            value={newPass}
                            onChange={(e) => setNewPass(e.target.value)}
                            placeholder="At least 8 characters"
                            required
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="sec-confirm-pass">Confirm Passphrase</label>
                          <input
                            id="sec-confirm-pass"
                            type="password"
                            className="input"
                            minLength={8}
                            value={confirmPass}
                            onChange={(e) => setConfirmPass(e.target.value)}
                            placeholder="Repeat passphrase"
                            required
                          />
                        </div>
                      </div>
                      <button type="submit" className="btn btn-primary">
                        Enable AES-256 Encryption
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={(e) => void handleChangePassphrase(e)}>
                      <div className="field">
                        <label htmlFor="sec-curr-pass">Current Passphrase</label>
                        <input
                          id="sec-curr-pass"
                          type="password"
                          className="input"
                          value={currentPass}
                          onChange={(e) => setCurrentPass(e.target.value)}
                          required
                        />
                      </div>
                      <div className="form-row">
                        <div className="field">
                          <label htmlFor="sec-next-pass">New Passphrase</label>
                          <input
                            id="sec-next-pass"
                            type="password"
                            className="input"
                            minLength={8}
                            value={newPass}
                            onChange={(e) => setNewPass(e.target.value)}
                            required
                          />
                        </div>
                        <div className="field">
                          <label htmlFor="sec-next-confirm">Confirm New Passphrase</label>
                          <input
                            id="sec-next-confirm"
                            type="password"
                            className="input"
                            minLength={8}
                            value={confirmPass}
                            onChange={(e) => setConfirmPass(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                      <button type="submit" className="btn btn-primary">
                        Update Passphrase
                      </button>
                    </form>
                  )}
                </div>

                <div className="card">
                  <div className="card-header-row" style={{ marginBottom: 8 }}>
                    <div>
                      <h2>Passkey / Biometric Unlock (WebAuthn PRF)</h2>
                      <p className="card-desc" style={{ marginBottom: 0 }}>
                        Unlock faster with Windows Hello, Touch ID, or a FIDO2 security key alongside your master passphrase. The wrapped key stays strictly local and is never synced.
                      </p>
                    </div>
                    {encrypted && passkeyConfig ? (
                      <span className="badge-pill encrypted">Enabled</span>
                    ) : !passkeyAvail.supported ? (
                      <span className="badge-pill warning">Unavailable</span>
                    ) : null}
                  </div>

                  {!encrypted ? (
                    <p style={{ color: 'var(--text-secondary)', fontSize: 12.5, marginBottom: 0 }}>
                      Enable vault encryption with a master passphrase above first to use Passkey / Biometric Unlock.
                    </p>
                  ) : passkeyConfig ? (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap',
                        marginTop: 10,
                      }}
                    >
                      <div style={{ fontSize: 12.5 }}>
                        <strong>{passkeyConfig.label}</strong>
                        <div style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                          Added {new Date(passkeyConfig.createdAt).toLocaleDateString()} · Master passphrase always remains valid as fallback.
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger"
                        disabled={passkeyBusy}
                        onClick={() => void handleDisablePasskey()}
                      >
                        Remove Passkey Unlock
                      </button>
                    </div>
                  ) : (
                    <form
                      onSubmit={(e) => void handleEnablePasskey(e)}
                      style={{ marginTop: 12 }}
                    >
                      {!passkeyAvail.supported && (
                        <div className="alert alert-warning" style={{ marginBottom: 10 }}>
                          {passkeyAvail.reason || 'WebAuthn PRF is not supported in this browser.'}
                        </div>
                      )}
                      {passkeyAvail.supported && !passkeyAvail.platformAvailable && (
                        <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 0 }}>
                          No built-in biometric authenticator was detected, but you can still try a roaming FIDO2 security key (e.g. YubiKey).
                        </p>
                      )}
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                        <input
                          type="text"
                          className="input"
                          style={{ maxWidth: 260 }}
                          placeholder="Label (e.g. Windows Hello, YubiKey)"
                          aria-label="Passkey label"
                          value={passkeyLabel}
                          onChange={(e) => setPasskeyLabel(e.target.value)}
                        />
                        <button
                          type="submit"
                          className="btn btn-primary"
                          disabled={!passkeyAvail.supported || passkeyBusy}
                        >
                          <FingerprintIcon size={15} />
                          {passkeyBusy ? 'Waiting for authenticator…' : 'Enable Passkey / Biometric Unlock'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>

                <div className="card">
                  <h2>Domain Protection &amp; Anti-Phishing</h2>
                  <p className="card-desc">
                    Checks the active tab locally before copying or autofilling a code—zero background tab tracking and zero extra permissions.
                  </p>
                  <div className="toggle-row" style={{ borderTop: 0, paddingTop: 0 }}>
                    <div>
                      <label htmlFor="phishing-guard-toggle">Warn on suspicious domains</label>
                      <small>
                        Warns on punycode/homograph domains (<code>xn--…</code>), typosquatted lookalikes of saved accounts, and unencrypted HTTP logins (localhost/LAN excluded).
                      </small>
                    </div>
                    <input
                      id="phishing-guard-toggle"
                      type="checkbox"
                      checked={settings.phishingGuardEnabled}
                      onChange={(e) =>
                        void handleUpdateSettings({ phishingGuardEnabled: e.target.checked })
                      }
                    />
                  </div>
                  <div className="toggle-row">
                    <div>
                      <label htmlFor="strict-domain-lock-toggle">Strict Domain-Lock Mode (Global)</label>
                      <small>
                        Block <code>Alt+Shift+A</code>, right-click Fill, and one-click Fill on unmatched or fuzzy-matched domains across all accounts. You can also lock individual accounts in Edit Account.
                      </small>
                    </div>
                    <input
                      id="strict-domain-lock-toggle"
                      type="checkbox"
                      checked={settings.strictDomainLock}
                      onChange={(e) =>
                        void handleUpdateSettings({ strictDomainLock: e.target.checked })
                      }
                    />
                  </div>
                  <div className="toggle-row">
                    <div>
                      <label htmlFor="auto-submit-toggle">Auto-Submit After Autofill (Global)</label>
                      <small>
                        Automatically submit the 2FA form right after autofilling the code. Disabled automatically if a phishing or domain warning is detected.
                      </small>
                    </div>
                    <input
                      id="auto-submit-toggle"
                      type="checkbox"
                      checked={settings.autoSubmitAfterAutofill}
                      onChange={(e) =>
                        void handleUpdateSettings({ autoSubmitAfterAutofill: e.target.checked })
                      }
                    />
                  </div>
                </div>

                <div className="card">
                  <h2>Clipboard Auto-Clear</h2>
                  <p className="card-desc">
                    Automatically clear copied 2FA and recovery codes from your clipboard, even after the popup closes. Requires no clipboard-read permission.
                  </p>
                  <div className="field" style={{ maxWidth: 320, marginBottom: 0 }}>
                    <label htmlFor="clipboard-clear-select">Clear clipboard</label>
                    <select
                      id="clipboard-clear-select"
                      className="select"
                      value={settings.clipboardClearSeconds}
                      onChange={(e) => {
                        const nextVal = Number(e.target.value);
                        void handleUpdateSettings({ clipboardClearSeconds: nextVal });
                        if (nextVal === 0) {
                          void sendRuntimeMessage({ type: 'CANCEL_CLIPBOARD_CLEAR' }).catch(
                            () => {},
                          );
                        }
                      }}
                    >
                      <option value={0}>Disabled (keep in clipboard)</option>
                      <option value={-1}>When TOTP code expires (30s for HOTP/recovery)</option>
                      <option value={15}>After 15 seconds</option>
                      <option value={30}>After 30 seconds</option>
                      <option value={60}>After 60 seconds</option>
                    </select>
                  </div>
                </div>

                {encrypted && (
                  <>
                    <div className="card">
                      <h2>Auto-Lock Timer</h2>
                      <p className="card-desc">
                        Automatically clear the decrypted session key after inactivity.
                      </p>
                      <div className="field" style={{ maxWidth: 260 }}>
                        <label htmlFor="autolock-select">Lock vault after</label>
                        <select
                          id="autolock-select"
                          className="select"
                          value={settings.autoLockMinutes}
                          onChange={(e) =>
                            void handleUpdateSettings({ autoLockMinutes: Number(e.target.value) })
                          }
                        >
                          <option value={1}>1 minute</option>
                          <option value={5}>5 minutes</option>
                          <option value={15}>15 minutes</option>
                          <option value={30}>30 minutes</option>
                          <option value={60}>1 hour</option>
                          <option value={0}>Only when browser closes</option>
                        </select>
                      </div>
                    </div>

                    <div className="card">
                      <h2>Disable Encryption</h2>
                      <p className="card-desc">
                        Verify your current passphrase to return to an unencrypted local vault.
                      </p>
                      <form
                        onSubmit={(e) => void handleDisableEncryption(e)}
                        style={{ display: 'flex', gap: 10, maxWidth: 420 }}
                      >
                        <input
                          type="password"
                          className="input"
                          placeholder="Current master passphrase"
                          value={disablePass}
                          onChange={(e) => setDisablePass(e.target.value)}
                          required
                        />
                        <button type="submit" className="btn btn-danger">
                          Disable
                        </button>
                      </form>
                    </div>
                  </>
                )}
              </>
            )}

            {section === 'backup' && (() => {
              const backupReminder = getBackupReminderState(
                backupMeta,
                accounts.length,
                settings.backupRemindersEnabled,
              );
              const displayChanges = Math.max(1, backupReminder.changesSinceBackup);
              return (
              <>
                <div className="card">
                  <h2>Export Vault</h2>
                  <p className="card-desc">
                    Create an encrypted backup file (recommended) or export directly to Google Authenticator via QR code.
                  </p>

                  <div className="backup-status-row">
                    {accounts.length === 0 ? (
                      <span>No accounts to back up yet.</span>
                    ) : backupReminder.reason === 'never_backed_up' ? (
                      <>
                        <span className="badge-pill warning">Never backed up</span>
                        <span>Export an encrypted backup to protect against device loss.</span>
                      </>
                    ) : backupReminder.reason === 'changes_since_backup' ? (
                      <>
                        <span className="badge-pill warning">
                          Last backup {formatBackupAge(backupMeta.lastBackupAt)}
                        </span>
                        <span>
                          {displayChanges}{' '}
                          {displayChanges === 1 ? 'change' : 'changes'} since last export.
                        </span>
                      </>
                    ) : (
                      <span className="badge-pill encrypted">
                        Up to date · Last backed up {formatBackupAge(backupMeta.lastBackupAt)}
                      </span>
                    )}
                  </div>

                  {accounts.length > 0 && (
                    <div className="field" style={{ maxWidth: 380 }}>
                      <label htmlFor="export-scope-select">Export Scope</label>
                      <select
                        id="export-scope-select"
                        className="select"
                        value={
                          effectiveExportMode === 'all'
                            ? 'ALL'
                            : effectiveExportMode === 'selected'
                              ? 'SELECTED'
                              : exportFolder === ''
                                ? 'UNCAT'
                                : `FOLDER:${exportFolder}`
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === 'ALL') {
                            setExportMode('all');
                          } else if (val === 'SELECTED') {
                            setExportMode('selected');
                          } else if (val === 'UNCAT') {
                            setExportMode('folder');
                            setExportFolder('');
                          } else if (val.startsWith('FOLDER:')) {
                            setExportMode('folder');
                            setExportFolder(val.slice('FOLDER:'.length));
                          }
                        }}
                      >
                        <option value="ALL">All accounts ({accounts.length})</option>
                        {exportFolders.map((folder) => {
                          const count = accounts.filter((a) => a.folder.trim() === folder).length;
                          return (
                            <option key={folder} value={`FOLDER:${folder}`}>
                              Folder: {folder} ({count})
                            </option>
                          );
                        })}
                        {hasUncategorizedExport && exportFolders.length > 0 && (
                          <option value="UNCAT">
                            Uncategorized ({accounts.filter((a) => !a.folder.trim()).length})
                          </option>
                        )}
                        <option value="SELECTED">Select specific accounts…</option>
                      </select>
                    </div>
                  )}

                  {accounts.length > 0 && effectiveExportMode === 'selected' && (() => {
                    const q = exportPickerFilter.trim().toLowerCase();
                    const isFiltered = q.length > 0;
                    const filteredPickerAccounts = isFiltered
                      ? accounts.filter(
                          (acc) =>
                            acc.issuer.toLowerCase().includes(q) ||
                            acc.label.toLowerCase().includes(q) ||
                            acc.folder.toLowerCase().includes(q),
                        )
                      : accounts;

                    return (
                      <div className="export-picker">
                        <div className="export-picker-toolbar">
                          <input
                            type="search"
                            className="input"
                            style={{ maxWidth: 220, padding: '5px 8px', fontSize: 12 }}
                            placeholder="Filter accounts…"
                            value={exportPickerFilter}
                            onChange={(e) => setExportPickerFilter(e.target.value)}
                          />
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '4px 9px', fontSize: 11.5 }}
                            disabled={isFiltered && filteredPickerAccounts.length === 0}
                            onClick={() => {
                              if (isFiltered) {
                                setSelectedExportIds(
                                  (prev) =>
                                    new Set([
                                      ...prev,
                                      ...filteredPickerAccounts.map((a) => a.id),
                                    ]),
                                );
                              } else {
                                setSelectedExportIds(new Set(accounts.map((a) => a.id)));
                              }
                            }}
                          >
                            {isFiltered ? 'Select Visible' : 'Select All'}
                          </button>
                          <button
                            type="button"
                            className="btn"
                            style={{ padding: '4px 9px', fontSize: 11.5 }}
                            onClick={() => {
                              setSelectedExportIds(new Set());
                            }}
                          >
                            Clear
                          </button>
                          <span className="badge-pill">
                            {exportAccounts.length} / {accounts.length} selected
                          </span>
                        </div>

                        <div className="export-picker-list">
                          {filteredPickerAccounts.map((acc) => (
                            <label key={acc.id} className="export-picker-item">
                              <input
                                type="checkbox"
                                checked={cleanSelectedIds.has(acc.id)}
                                onChange={(e) => {
                                  setSelectedExportIds((prev) => {
                                    const next = new Set(prev);
                                    if (e.target.checked) {
                                      next.add(acc.id);
                                    } else {
                                      next.delete(acc.id);
                                    }
                                    return next;
                                  });
                                }}
                              />
                              <span className="export-picker-meta">
                                <strong>{acc.issuer}</strong>
                                <span className="label">{acc.label}</span>
                                {acc.folder && <span className="badge-pill">{acc.folder}</span>}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  <div className="field" style={{ maxWidth: 380 }}>
                    <label htmlFor="export-pass">Backup Password (AES-256-GCM)</label>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <input
                        id="export-pass"
                        type="password"
                        className="input"
                        placeholder="Choose a strong backup password"
                        value={exportPass}
                        onChange={(e) => setExportPass(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={exportAccounts.length === 0}
                        onClick={() => void handleExportEncrypted()}
                      >
                        {isFullExport || exportAccounts.length === 0
                          ? 'Export Encrypted'
                          : `Export Encrypted (${exportAccounts.length})`}
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
                    <button
                      type="button"
                      className="btn"
                      disabled={exportAccounts.length === 0}
                      onClick={() =>
                        setTransferModal({
                          accounts: exportAccounts,
                          scopeLabel: exportScopeLabel ?? undefined,
                          initialMode: exportAccounts.length === 1 ? 'single' : 'batched',
                        })
                      }
                    >
                      <QrIcon size={14} />{' '}
                      {isFullExport || exportAccounts.length === 0
                        ? 'Mobile Transfer QR'
                        : `Mobile Transfer QR (${exportAccounts.length})`}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={exportAccounts.length === 0}
                      onClick={() => void handleExportPlaintextUris()}
                    >
                      Export Plaintext otpauth:// (.txt)
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={exportAccounts.length === 0}
                      onClick={() => setShowEmergencySheet(true)}
                    >
                      <PrinterIcon size={14} /> Printable Emergency Sheet
                    </button>
                  </div>

                  <div style={{ marginTop: 14 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 650, marginBottom: 8, color: 'var(--text-secondary)' }}>
                      Universal Formats (Zero Vendor Lock-In)
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      <button
                        type="button"
                        className="btn"
                        disabled={exportAccounts.length === 0}
                        onClick={() => void handleExportAegis()}
                        title="Export Aegis Authenticator JSON format"
                      >
                        Aegis JSON
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={exportAccounts.length === 0}
                        onClick={() => void handleExport2Fas()}
                        title="Export 2FAS Authenticator format (.2fas)"
                      >
                        2FAS (.2fas)
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={exportAccounts.length === 0}
                        onClick={() => void handleExportBitwarden()}
                        title="Export Bitwarden Vault JSON format"
                      >
                        Bitwarden JSON
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={exportAccounts.length === 0}
                        onClick={() => void handleExportKeepassxc()}
                        title="Export KeePassXC compatible CSV format"
                      >
                        KeePassXC CSV
                      </button>
                    </div>
                  </div>

                  <div className="toggle-row" style={{ marginTop: 16 }}>
                    <div>
                      <label htmlFor="backup-reminders-toggle">Backup Reminder Nudges</label>
                      <small>
                        Show a snoozable reminder in the popup when accounts are added or edited since your last backup.
                      </small>
                    </div>
                    <input
                      id="backup-reminders-toggle"
                      type="checkbox"
                      checked={settings.backupRemindersEnabled}
                      onChange={(e) =>
                        void handleUpdateSettings({ backupRemindersEnabled: e.target.checked })
                      }
                    />
                  </div>
                </div>

                <div className="card">
                  <div className="card-header-row">
                    <div>
                      <h2>Zero-Knowledge Browser Sync (Opt-In)</h2>
                      <p className="card-desc">
                        Sync only your AES-256-GCM encrypted vault across signed-in browsers using built-in browser sync storage (no external servers). Your master passphrase never leaves this device.
                      </p>
                    </div>
                    {encrypted && settings.syncEnabled && (
                      <span className="badge-pill encrypted">Sync Active</span>
                    )}
                  </div>

                  {!remoteSync.available ? (
                    <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      Browser sync storage is unavailable in this environment.
                    </p>
                  ) : !encrypted ? (
                    <div>
                      <p style={{ marginTop: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                        Enable AES-256-GCM vault encryption first — unencrypted vaults are never uploaded to browser sync.
                      </p>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => setSection('security')}
                        >
                          <LockIcon size={14} /> Go to Security & Lock
                        </button>
                        {remoteSync.exists && remoteSync.meta && (
                          confirmPullOverwrite && accounts.length > 0 ? (
                            <>
                              <button
                                type="button"
                                className="btn"
                                disabled={syncBusy}
                                onClick={() => setConfirmPullOverwrite(false)}
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger"
                                disabled={syncBusy}
                                onClick={() => void handleEnableSync('pull')}
                              >
                                Replace {accounts.length} Local Account
                                {accounts.length === 1 ? '' : 's'}
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="btn"
                              disabled={syncBusy}
                              onClick={() => {
                                if (accounts.length > 0) {
                                  setConfirmPullOverwrite(true);
                                } else {
                                  void handleEnableSync('pull');
                                }
                              }}
                            >
                              Restore Encrypted Vault ({formatBackupAge(remoteSync.meta.updatedAt)})
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  ) : !settings.syncEnabled ? (
                    <div>
                      {remoteSync.exists && remoteSync.meta ? (
                        <>
                          <p style={{ marginTop: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                            An encrypted vault was found in browser sync (updated {formatBackupAge(remoteSync.meta.updatedAt)}). Choose which copy to keep:
                          </p>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={syncBusy}
                              onClick={() => void handleEnableSync('pull')}
                            >
                              Download from Sync (Replace Local)
                            </button>
                            <button
                              type="button"
                              className="btn"
                              disabled={syncBusy}
                              onClick={() => void handleEnableSync('push')}
                            >
                              Upload Local (Overwrite Sync)
                            </button>
                          </div>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={syncBusy}
                          onClick={() => void handleEnableSync('push')}
                        >
                          Enable Encrypted Browser Sync
                        </button>
                      )}
                    </div>
                  ) : (
                    <div>
                      <div className="backup-status-row">
                        <span className="badge-pill">
                          Last synced: {formatBackupAge(syncStatus.lastSyncedAt)}
                        </span>
                        <span className="badge-pill">
                          {(syncStatus.bytesUsed / 1024).toFixed(1)} KB /{' '}
                          {Math.round(SYNC_MAX_TOTAL_BYTES / 1024)} KB
                        </span>
                      </div>

                      {syncStatus.lastError && (
                        <div className="alert alert-error">{syncStatus.lastError}</div>
                      )}

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={syncBusy}
                          onClick={() => void handleSyncNow()}
                        >
                          <RefreshIcon size={13} /> {syncBusy ? 'Syncing…' : 'Sync Now'}
                        </button>
                        <button
                          type="button"
                          className="btn"
                          disabled={syncBusy}
                          onClick={() => void handleDisableSync(false)}
                        >
                          Disable Sync
                        </button>
                        {confirmClearSync ? (
                          <>
                            <button
                              type="button"
                              className="btn"
                              disabled={syncBusy}
                              onClick={() => setConfirmClearSync(false)}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger"
                              disabled={syncBusy}
                              onClick={() => void handleDisableSync(true)}
                            >
                              Confirm Delete Cloud Copy
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={syncBusy}
                            onClick={() => setConfirmClearSync(true)}
                          >
                            <TrashIcon size={13} /> Delete Cloud Copy
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="card">
                  <div className="card-header-row">
                    <div>
                      <h2>Local Sync Folder Auto-Backup (File System Access API)</h2>
                      <p className="card-desc">
                        Automatically save encrypted <code>.authbackup.json</code> snapshots directly to a folder on your computer (e.g. OneDrive, iCloud Drive, Dropbox, or Syncthing) with zero cloud accounts or OAuth setup.
                      </p>
                    </div>
                    {localSyncMeta.enabled && localSyncHasHandle && (
                      <span className="badge-pill encrypted">Folder Connected</span>
                    )}
                  </div>

                  {!localSyncSupported ? (
                    <div className="alert alert-info" style={{ marginTop: 8 }}>
                      <strong>Browser Notice:</strong> The File System Access API is supported in Chromium browsers (Chrome, Edge, Brave, Opera). On Firefox, use manual Encrypted Backup exports or Zero-Knowledge Browser Sync above.
                    </div>
                  ) : !localSyncHasHandle ? (
                    <div>
                      <p style={{ marginTop: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                        Choose a folder on your computer to enable automated or manual encrypted snapshots.
                      </p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void handleChooseFolder()}
                      >
                        <FolderIcon size={14} /> Choose Backup Folder…
                      </button>
                    </div>
                  ) : (
                    <div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '10px 12px',
                          background: 'var(--bg-secondary)',
                          borderRadius: 'var(--radius-sm)',
                          marginBottom: 12,
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 650 }}>
                            📁 {localSyncMeta.folderName || 'Selected Folder'}
                          </div>
                          <div
                            style={{
                              fontSize: 11.5,
                              color: localSyncPermissionGranted
                                ? 'var(--text-success)'
                                : 'var(--text-warning)',
                              marginTop: 2,
                            }}
                          >
                            {localSyncPermissionGranted
                              ? '● Read/write permission granted'
                              : '⚠️ Permission needed'}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {!localSyncPermissionGranted && (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ fontSize: 12 }}
                              onClick={() => void handleGrantPermission()}
                            >
                              Grant Permission
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn"
                            style={{ fontSize: 12 }}
                            onClick={() => void handleChooseFolder()}
                          >
                            Change Folder
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            style={{ fontSize: 12 }}
                            onClick={() => void handleDisconnectFolder()}
                          >
                            Disconnect
                          </button>
                        </div>
                      </div>

                      <div className="toggle-row" style={{ marginBottom: 12 }}>
                        <div>
                          <label htmlFor="local-sync-auto-toggle">Automatic Snapshots on Vault Changes</label>
                          <small>
                            Automatically write an encrypted backup snapshot whenever accounts are added, edited, or removed (requires vault encryption).
                          </small>
                        </div>
                        <input
                          id="local-sync-auto-toggle"
                          type="checkbox"
                          checked={localSyncMeta.autoBackup}
                          onChange={async (e) => {
                            const next = await setLocalSyncMeta({ autoBackup: e.target.checked });
                            setLocalSyncMetaState(next);
                          }}
                        />
                      </div>

                      {!encrypted && (
                        <div className="alert alert-warning" style={{ fontSize: 12, marginBottom: 12 }}>
                          Vault encryption is currently disabled. Encrypted snapshots protect your secrets. Enter a backup password below to snapshot now, or enable Master Passphrase encryption in Security &amp; Lock for automatic snapshots.
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {!encrypted && (
                          <input
                            type="password"
                            className="input"
                            style={{ maxWidth: 240 }}
                            placeholder="Backup password (min 6 chars)"
                            value={localSyncPassword}
                            onChange={(e) => setLocalSyncPassword(e.target.value)}
                          />
                        )}
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={localSyncBusy || (!encrypted && localSyncPassword.length < 6)}
                          onClick={() => void handleTriggerLocalSnapshot()}
                        >
                          {localSyncBusy ? 'Writing Snapshot…' : 'Snapshot Now'}
                        </button>
                        {localSyncMeta.lastBackupAt && (
                          <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            Last snapshot: {new Date(localSyncMeta.lastBackupAt).toLocaleString()}{' '}
                            {localSyncMeta.lastFilename && `(${localSyncMeta.lastFilename})`}
                          </span>
                        )}
                      </div>

                      {localSyncMeta.lastError && (
                        <div className="alert alert-error" style={{ marginTop: 10, fontSize: 12 }}>
                          {localSyncMeta.lastError}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="card">
                  <h2>Import Accounts</h2>
                  <p className="card-desc">
                    Supports Authenticator encrypted backups (<code>.authbackup.json</code>), Aegis JSON (plain &amp; encrypted), 2FAS backups (plain &amp; encrypted <code>.2fas</code>), Google Authenticator migration QRs/URIs, Ente Auth, Bitwarden / Vaultwarden (JSON/CSV), 1Password (JSON/CSV), KeePassXC (CSV/XML), Proton Authenticator JSON, and <code>otpauth://</code> text lists.
                  </p>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                    <label className="btn btn-primary" style={{ cursor: 'pointer' }}>
                      <UploadIcon size={14} /> Import Backup / JSON / CSV / XML / .txt
                      <input
                        type="file"
                        accept=".json,.txt,.authbackup,.2fas,.csv,.xml,.data"
                        hidden
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          void (async () => {
                            const text = await file.text();
                            setImportText(text);
                            await runTextImport(text, importPass || undefined);
                          })();
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <label className="btn" style={{ cursor: 'pointer' }}>
                      <QrIcon size={14} /> Import QR / Google Migration Image
                      <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) void handleImportQrImage(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  <div className="field">
                    <label htmlFor="import-paste">Or paste JSON / CSV / XML / otpauth:// / otpauth-migration:// data</label>
                    <textarea
                      id="import-paste"
                      className="textarea"
                      placeholder="Paste JSON, CSV, XML, otpauth://, or otpauth-migration:// data..."
                      value={importText}
                      onChange={(e) => setImportText(e.target.value)}
                    />
                  </div>

                  {needsImportPass && (
                    <div className="field" style={{ maxWidth: 320 }}>
                      <label htmlFor="import-pass">Encrypted Backup Password</label>
                      <input
                        id="import-pass"
                        type="password"
                        className="input"
                        value={importPass}
                        onChange={(e) => setImportPass(e.target.value)}
                        autoFocus
                      />
                    </div>
                  )}

                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={!importText.trim()}
                    onClick={() => void runTextImport(importText, importPass || undefined)}
                  >
                    Import Pasted Data
                  </button>
                </div>
              </>
              );
            })()}

            {section === 'appearance' && (
              <div className="card">
                <h2>{tr('appearanceTitle')}</h2>
                <p className="card-desc">
                  {tr('appearanceDesc')}
                </p>

                <div className="field" style={{ marginBottom: 14 }}>
                  <label htmlFor="language-select">{tr('languageTitle')}</label>
                  <select
                    id="language-select"
                    className="select"
                    style={{ maxWidth: 260 }}
                    value={settings.language}
                    onChange={(e) =>
                      void handleUpdateSettings({
                        language: e.target.value as LanguagePreference,
                      })
                    }
                  >
                    <option value="auto">{tr('languageAuto')}</option>
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <small style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                    {tr('languageDesc')}
                  </small>
                </div>

                <div className="field">
                  <label>Color Theme</label>
                  <div className="theme-grid">
                    {(
                      [
                        {
                          value: 'system',
                          title: tr('themeSystem'),
                          desc: `Follow OS (currently ${systemDark ? 'dark' : 'light'})`,
                        },
                        { value: 'dark', title: tr('themeDark'), desc: 'High-contrast dark security UI' },
                        { value: 'light', title: tr('themeLight'), desc: 'Clean bright workspace' },
                      ] as { value: ThemePreference; title: string; desc: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`theme-card${settings.theme === opt.value ? ' active' : ''}`}
                        onClick={() => void handleUpdateSettings({ theme: opt.value })}
                      >
                        <strong>{opt.title}</strong>
                        <span>{opt.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="toggle-row" style={{ marginTop: 14 }}>
                  <div>
                    <label htmlFor="next-code-toggle">{tr('showNextCodeLabel')}</label>
                    <small>Preview the upcoming token when 5 seconds or less remain.</small>
                  </div>
                  <input
                    id="next-code-toggle"
                    type="checkbox"
                    checked={settings.showNextCode}
                    onChange={(e) =>
                      void handleUpdateSettings({ showNextCode: e.target.checked })
                    }
                  />
                </div>

                <div className="toggle-row">
                  <div>
                    <label htmlFor="smart-rollover-toggle">Smart Expiry Rollover ("Auto-Use Next Code")</label>
                    <small>
                      Automatically copy or autofill the next TOTP code when less than 3 seconds remain, preventing login failures due to submission delays or network lag.
                    </small>
                  </div>
                  <input
                    id="smart-rollover-toggle"
                    type="checkbox"
                    checked={settings.smartExpiryRollover}
                    onChange={(e) =>
                      void handleUpdateSettings({ smartExpiryRollover: e.target.checked })
                    }
                  />
                </div>

                <div className="toggle-row">
                  <div>
                    <label htmlFor="privacy-mode-toggle">{tr('privacyModeLabel')}</label>
                    <small>
                      Mask OTP codes (••• •••) in the popup to prevent shoulder-surfing. Click any masked code to copy or use the eye icon to reveal it.
                    </small>
                  </div>
                  <input
                    id="privacy-mode-toggle"
                    type="checkbox"
                    checked={settings.privacyMode}
                    onChange={(e) =>
                      void handleUpdateSettings({ privacyMode: e.target.checked })
                    }
                  />
                </div>

                <div className="toggle-row">
                  <div>
                    <label htmlFor="compact-mode-toggle">{tr('compactModeLabel')}</label>
                    <small>
                      Use a tighter single-line row layout in the popup to view more accounts at once.
                    </small>
                  </div>
                  <input
                    id="compact-mode-toggle"
                    type="checkbox"
                    checked={settings.compactMode}
                    onChange={(e) =>
                      void handleUpdateSettings({ compactMode: e.target.checked })
                    }
                  />
                </div>

                <div className="toggle-row">
                  <div>
                    <label>{tr('cachedIconsLabel', Object.keys(faviconCache).length)}</label>
                    <small>
                      Fallback favicons captured locally from matching active tabs (stored only on this device, never synced or fetched remotely when opening the popup).
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn"
                    disabled={Object.keys(faviconCache).length === 0}
                    onClick={async () => {
                      await clearFaviconCache();
                      setFaviconCache({});
                      setNotice({ type: 'success', text: 'Cleared cached site icons.' });
                    }}
                  >
                    {tr('clearCacheBtn')}
                  </button>
                </div>
              </div>
            )}

            {section === 'accounts' && (
              <>
                <div className="card">
                  <h2>Stored Accounts ({accounts.length})</h2>
                  <p className="card-desc">
                    Overview of all 2FA tokens, folders, and associated website domains.
                  </p>

                  {accounts.length === 0 ? (
                    <p style={{ color: 'var(--text-secondary)' }}>
                      Your vault is empty. Click the Authenticator toolbar icon to scan or add accounts.
                    </p>
                  ) : (
                    <>
                      <div className="accounts-filter-bar">
                        <input
                          type="search"
                          className="input"
                          placeholder="Filter by service, account, folder, or domain…"
                          aria-label="Filter stored accounts"
                          value={bulkSearch}
                          onChange={(e) => setBulkSearch(e.target.value)}
                        />
                        <select
                          className="select"
                          aria-label="Filter by folder"
                          value={effectiveBulkFolderFilter}
                          onChange={(e) => setBulkFolderFilter(e.target.value)}
                        >
                          <option value="ALL">All folders ({accounts.length})</option>
                          {hasUncategorizedExport && exportFolders.length > 0 && (
                            <option value={UNCAT_FOLDER_FILTER}>Uncategorized</option>
                          )}
                          {exportFolders.map((folder) => (
                            <option key={folder} value={folder}>
                              {folder}
                            </option>
                          ))}
                        </select>
                        {(bulkSearch.trim() || effectiveBulkFolderFilter !== 'ALL') && (
                          <span className="badge-pill">
                            {visibleManagerAccounts.length} shown
                          </span>
                        )}
                      </div>

                      {cleanBulkIds.size > 0 && (
                        <div className="bulk-toolbar" role="region" aria-label="Bulk account actions">
                          <div className="bulk-toolbar-top">
                            <strong>
                              {cleanBulkIds.size} selected
                              {hiddenSelectedCount > 0 ? ` (${hiddenSelectedCount} hidden by filter)` : ''}
                            </strong>
                            <div className="bulk-toolbar-actions">
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: '4px 9px', fontSize: 12 }}
                                onClick={() => {
                                  setBulkSelectedIds(new Set());
                                  setConfirmBulkDelete(false);
                                }}
                              >
                                Clear
                              </button>
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: '4px 9px', fontSize: 12 }}
                                onClick={handleBulkExportSelected}
                              >
                                Export Selected
                              </button>
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: '4px 9px', fontSize: 12 }}
                                onClick={() =>
                                  setTransferModal({
                                    accounts: accounts.filter((a) => cleanBulkIds.has(a.id)),
                                    scopeLabel: `${cleanBulkIds.size} selected`,
                                    initialMode: cleanBulkIds.size === 1 ? 'single' : 'batched',
                                  })
                                }
                              >
                                <QrIcon size={13} /> Transfer QR
                              </button>
                              {confirmBulkDelete ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn"
                                    style={{ padding: '4px 9px', fontSize: 12 }}
                                    onClick={() => setConfirmBulkDelete(false)}
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger"
                                    style={{ padding: '4px 9px', fontSize: 12 }}
                                    onClick={() => void handleBulkMoveToTrash()}
                                  >
                                    Confirm Trash ({cleanBulkIds.size})
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-danger"
                                  style={{ padding: '4px 9px', fontSize: 12 }}
                                  onClick={() => setConfirmBulkDelete(true)}
                                >
                                  <TrashIcon size={13} /> Move to Trash
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="bulk-toolbar-forms">
                            <form
                              className="bulk-inline-form"
                              onSubmit={(e) => void handleBulkMoveFolder(e)}
                            >
                              <input
                                className="input"
                                list="bulk-folders-list"
                                placeholder="Folder name (empty clears)"
                                aria-label="Target folder for selected accounts"
                                value={bulkFolderInput}
                                onChange={(e) => setBulkFolderInput(e.target.value)}
                              />
                              <datalist id="bulk-folders-list">
                                {exportFolders.map((f) => (
                                  <option key={f} value={f} />
                                ))}
                              </datalist>
                              <button type="submit" className="btn">
                                Move Folder
                              </button>
                            </form>

                            <form
                              className="bulk-inline-form"
                              onSubmit={(e) => void handleBulkAddDomains(e)}
                            >
                              <input
                                className="input"
                                placeholder="Add domains (comma-separated)"
                                aria-label="Domains to add to selected accounts"
                                value={bulkDomainsInput}
                                onChange={(e) => setBulkDomainsInput(e.target.value)}
                              />
                              <button type="submit" className="btn">
                                Add Domains
                              </button>
                            </form>
                          </div>
                        </div>
                      )}

                      {visibleManagerAccounts.length === 0 ? (
                        <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>
                          No accounts match the current filter.
                        </p>
                      ) : (
                        <table className="vault-table">
                          <thead>
                            <tr>
                              <th className="col-check">
                                <input
                                  type="checkbox"
                                  aria-label="Select all visible accounts"
                                  checked={allVisibleSelected}
                                  ref={(el) => {
                                    if (el) el.indeterminate = someVisibleSelected;
                                  }}
                                  onChange={handleToggleSelectAllVisible}
                                />
                              </th>
                              <th>Service</th>
                              <th>Account</th>
                              <th>Type</th>
                              <th>Folder</th>
                              <th>Domains</th>
                              <th>Recovery</th>
                              <th>Last Used</th>
                              <th />
                            </tr>
                          </thead>
                          <tbody>
                            {visibleManagerAccounts.map((acc) => {
                              const stats = getRecoveryCodeStats(acc.recoveryCodes);
                              const hasNotes = Boolean(acc.notes?.trim());
                              const isSelected = cleanBulkIds.has(acc.id);
                              const activity = formatAccountActivity(acc);
                              const activityTooltip =
                                typeof acc.lastUsedAt === 'number' &&
                                Number.isFinite(acc.lastUsedAt) &&
                                acc.lastUsedAt > 0
                                  ? `Last used ${new Date(acc.lastUsedAt).toLocaleDateString()}`
                                  : typeof acc.createdAt === 'number' &&
                                      Number.isFinite(acc.createdAt) &&
                                      acc.createdAt > 0
                                    ? `Added ${new Date(acc.createdAt).toLocaleDateString()} — never used`
                                    : 'Never used';
                              return (
                                <tr
                                  key={acc.id}
                                  className={isSelected ? 'selected-row' : undefined}
                                >
                                  <td className="col-check">
                                    <input
                                      type="checkbox"
                                      aria-label={`Select ${acc.issuer} (${acc.label})`}
                                      checked={isSelected}
                                      onChange={() => handleToggleSelectAccount(acc.id)}
                                    />
                                  </td>
                                  <td>
                                    <div className="table-service-cell">
                                      <AccountAvatar
                                        account={acc}
                                        faviconUrl={resolveFaviconForAccount(acc, faviconCache)}
                                        size={22}
                                        className="table-avatar"
                                      />
                                      <strong>{acc.issuer}</strong>
                                    </div>
                                  </td>
                                  <td>{acc.label}</td>
                                  <td><span className="badge-pill">{acc.type.toUpperCase()}</span></td>
                                  <td>{acc.folder || '—'}</td>
                                  <td>
                                    {acc.domains.join(', ') || 'Auto'}
                                    {acc.strictDomainLock && (
                                      <>
                                        {' '}
                                        <span
                                          className="badge-pill"
                                          title="Strict Domain-Lock enabled for this account"
                                        >
                                          Strict
                                        </span>
                                      </>
                                    )}
                                  </td>
                                  <td>
                                    {stats.total > 0 ? (
                                      <span
                                        className="badge-pill"
                                        style={
                                          stats.unused === 0
                                            ? { borderColor: 'var(--warning)', color: 'var(--warning)' }
                                            : undefined
                                        }
                                        title={hasNotes ? `${stats.unused}/${stats.total} unused • Has notes` : undefined}
                                      >
                                        {stats.unused}/{stats.total} left
                                      </span>
                                    ) : hasNotes ? (
                                      <span className="badge-pill">Notes</span>
                                    ) : (
                                      '—'
                                    )}
                                  </td>
                                  <td>
                                    {activity.isStale ? (
                                      <span className="badge-pill warning" title={activityTooltip}>
                                        {activity.label}
                                      </span>
                                    ) : (
                                      <span
                                        style={{ color: 'var(--text-secondary)' }}
                                        title={activityTooltip}
                                      >
                                        {activity.label}
                                      </span>
                                    )}
                                  </td>
                                  <td>
                                    <div className="trash-actions">
                                      <button
                                        type="button"
                                        className="btn-icon"
                                        title={`Show QR for ${acc.issuer}`}
                                        aria-label={`Show QR for ${acc.issuer}`}
                                        onClick={() =>
                                          setTransferModal({
                                            accounts: [acc],
                                            initialMode: 'single',
                                          })
                                        }
                                      >
                                        <QrIcon size={14} />
                                      </button>
                                      <button
                                        type="button"
                                        className="btn-icon"
                                        title="Delete account"
                                        aria-label={`Delete ${acc.issuer}`}
                                        onClick={() => void handleDeleteAccount(acc.id)}
                                      >
                                        <TrashIcon size={14} />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </>
                  )}
                </div>

                <div className="card" style={{ borderColor: 'var(--danger)' }}>
                  <h2 style={{ color: 'var(--danger)' }}>Danger Zone — Wipe Vault</h2>
                  <p className="card-desc">
                    Permanently deletes all accounts and resets encryption settings. Type <strong>DELETE</strong> to confirm.
                  </p>
                  <form
                    onSubmit={(e) => void handleWipeVault(e)}
                    style={{ display: 'flex', gap: 10, maxWidth: 380 }}
                  >
                    <input
                      className="input"
                      placeholder="Type DELETE"
                      value={wipeConfirm}
                      onChange={(e) => setWipeConfirm(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn btn-danger"
                      disabled={wipeConfirm.trim().toUpperCase() !== 'DELETE'}
                    >
                      Wipe Vault
                    </button>
                  </form>
                </div>
              </>
            )}

            {section === 'health' && (() => {
              const adjustedNowMs = applyTimeOffset(clockNowMs, settings.timeOffsetSeconds);
              const totpWindowRemaining = Math.ceil(30 - ((adjustedNowMs / 1000) % 30));
              const duplicateIds = Array.from(
                new Set(
                  healthReport.duplicateSecretGroups.flatMap((g) => g.accounts.map((a) => a.id)),
                ),
              );
              const unmappedIds = healthReport.unmappedDomainAccounts.map((a) => a.id);
              const exhaustedIds = healthReport.exhaustedRecoveryAccounts.map((a) => a.id);
              const missingRecoveryIds = healthReport.missingRecoveryAccounts.map((a) => a.id);
              const staleIds = healthReport.staleAccounts.map((a) => a.id);
              const veryStaleIds = healthReport.veryStaleAccounts.map((a) => a.id);
              const hasRecoveryIssue = exhaustedIds.length > 0 || missingRecoveryIds.length > 0;
              const hasBackupIssue = healthReport.backupMissing || healthReport.backupOutdated;

              return (
                <>
                  <div className="card">
                    <div className="card-header-row" style={{ marginBottom: 14 }}>
                      <div>
                        <h2>Vault Health Check</h2>
                        <p className="card-desc" style={{ marginBottom: 0 }}>
                          100% local audit of your accounts, backups, and security posture. No data leaves your browser.
                        </p>
                      </div>
                      <span
                        className={`badge-pill${healthReport.issueCount === 0 ? ' encrypted' : ' warning'}`}
                      >
                        {healthReport.issueCount === 0
                          ? 'All checks passed'
                          : `${healthReport.issueCount} ${healthReport.issueCount === 1 ? 'issue' : 'issues'} found`}
                      </span>
                    </div>

                    <div className="health-list">
                      <div className={`health-item${healthReport.unencryptedVault ? ' warn' : ' ok'}`}>
                        <div className="health-item-main">
                          <div>
                            <strong>Vault Encryption</strong>
                            <small>
                              {accounts.length === 0
                                ? 'No accounts stored yet.'
                                : encrypted
                                  ? 'Protected with AES-256-GCM master passphrase.'
                                  : 'Accounts are stored unencrypted on this device.'}
                            </small>
                          </div>
                          {healthReport.unencryptedVault ? (
                            <button
                              type="button"
                              className="btn"
                              style={{ padding: '5px 10px', fontSize: 12 }}
                              onClick={() => setSection('security')}
                            >
                              Enable Encryption
                            </button>
                          ) : (
                            <span className="badge-pill encrypted">OK</span>
                          )}
                        </div>
                      </div>

                      <div className={`health-item${hasBackupIssue ? ' warn' : ' ok'}`}>
                        <div className="health-item-main">
                          <div>
                            <strong>Backup Status</strong>
                            <small>
                              {accounts.length === 0
                                ? 'No accounts to back up yet.'
                                : healthReport.backupMissing
                                  ? 'You have never exported a full vault backup.'
                                  : healthReport.backupOutdated
                                    ? `${Math.max(1, healthReport.changesSinceBackup)} change(s) since last backup (${formatBackupAge(backupMeta.lastBackupAt)}).`
                                    : `Last full backup ${formatBackupAge(backupMeta.lastBackupAt)}.`}
                            </small>
                          </div>
                          {hasBackupIssue ? (
                            <button
                              type="button"
                              className="btn"
                              style={{ padding: '5px 10px', fontSize: 12 }}
                              onClick={() => setSection('backup')}
                            >
                              Open Backup
                            </button>
                          ) : (
                            <span className="badge-pill encrypted">OK</span>
                          )}
                        </div>
                      </div>

                      <div
                        className={`health-item${healthReport.duplicateSecretGroups.length > 0 ? ' warn' : ' ok'}`}
                      >
                        <div className="health-item-main">
                          <div>
                            <strong>Duplicate Secrets</strong>
                            <small>
                              {healthReport.duplicateSecretGroups.length === 0
                                ? 'No duplicate Base32 secrets detected.'
                                : `${healthReport.duplicateSecretGroups.length} secret(s) shared across ${duplicateIds.length} accounts.`}
                            </small>
                          </div>
                          {duplicateIds.length > 0 ? (
                            <button
                              type="button"
                              className="btn"
                              style={{ padding: '5px 10px', fontSize: 12 }}
                              onClick={() =>
                                jumpToAccountsWithSelection(
                                  duplicateIds,
                                  `Selected ${duplicateIds.length} account(s) sharing duplicate secrets.`,
                                )
                              }
                            >
                              Select Duplicates
                            </button>
                          ) : (
                            <span className="badge-pill encrypted">OK</span>
                          )}
                        </div>
                        {healthReport.duplicateSecretGroups.length > 0 && (
                          <div className="health-sublist">
                            {healthReport.duplicateSecretGroups.map((group, idx) => (
                              <div key={group.accounts.map((a) => a.id).join(',')}>
                                <strong>Group {idx + 1}:</strong>{' '}
                                {group.accounts.map((a) => `${a.issuer} (${a.label})`).join(' · ')}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div
                        className={`health-item${healthReport.unmappedDomainAccounts.length > 0 ? ' warn' : ' ok'}`}
                      >
                        <div className="health-item-main">
                          <div>
                            <strong>Autofill Domain Mapping</strong>
                            <small>
                              {healthReport.unmappedDomainAccounts.length === 0
                                ? 'All accounts have explicit or auto-matched website domains.'
                                : `${healthReport.unmappedDomainAccounts.length} account(s) have no mapped domain for smart matching and autofill.`}
                            </small>
                          </div>
                          {unmappedIds.length > 0 ? (
                            <button
                              type="button"
                              className="btn"
                              style={{ padding: '5px 10px', fontSize: 12 }}
                              onClick={() =>
                                jumpToAccountsWithSelection(
                                  unmappedIds,
                                  `Selected ${unmappedIds.length} account(s) with no mapped domain. Use Add Domains below to map them.`,
                                )
                              }
                            >
                              Select Unmapped
                            </button>
                          ) : (
                            <span className="badge-pill encrypted">OK</span>
                          )}
                        </div>
                        {healthReport.unmappedDomainAccounts.length > 0 && (
                          <div className="health-sublist">
                            <span>
                              {healthReport.unmappedDomainAccounts
                                .map((a) => `${a.issuer} (${a.label})`)
                                .join(' · ')}
                            </span>
                          </div>
                        )}
                      </div>

                      <div className={`health-item${hasRecoveryIssue ? ' warn' : ' ok'}`}>
                        <div className="health-item-main">
                          <div>
                            <strong>Recovery Code Coverage</strong>
                            <small>
                              {accounts.length === 0
                                ? 'No accounts stored yet.'
                                : exhaustedIds.length > 0 && missingRecoveryIds.length > 0
                                  ? `${healthReport.coveredRecoveryCount} of ${accounts.length} account(s) (${healthReport.recoveryCoveragePercent}%) have usable recovery codes. ${exhaustedIds.length} exhausted and ${missingRecoveryIds.length} missing recovery codes.`
                                  : exhaustedIds.length > 0
                                    ? `${healthReport.coveredRecoveryCount} of ${accounts.length} account(s) (${healthReport.recoveryCoveragePercent}%) have usable recovery codes. ${exhaustedIds.length} exhausted — regenerate fresh ones soon.`
                                    : missingRecoveryIds.length > 0
                                      ? `${healthReport.coveredRecoveryCount} of ${accounts.length} account(s) (${healthReport.recoveryCoveragePercent}%) have usable recovery codes. ${missingRecoveryIds.length} missing recovery codes.`
                                      : `${healthReport.coveredRecoveryCount} of ${accounts.length} account(s) (${healthReport.recoveryCoveragePercent}%) have usable recovery codes stored inside the vault.`}
                            </small>
                          </div>
                          <div className="health-actions">
                            {exhaustedIds.length > 0 && (
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: '5px 10px', fontSize: 12 }}
                                onClick={() =>
                                  jumpToAccountsWithSelection(
                                    exhaustedIds,
                                    `Selected ${exhaustedIds.length} account(s) with exhausted recovery codes.`,
                                  )
                                }
                              >
                                Select Exhausted ({exhaustedIds.length})
                              </button>
                            )}
                            {missingRecoveryIds.length > 0 && (
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: '5px 10px', fontSize: 12 }}
                                onClick={() =>
                                  jumpToAccountsWithSelection(
                                    missingRecoveryIds,
                                    `Selected ${missingRecoveryIds.length} account(s) missing recovery codes.`,
                                  )
                                }
                              >
                                Select Missing ({missingRecoveryIds.length})
                              </button>
                            )}
                            {!hasRecoveryIssue && (
                              <span className="badge-pill encrypted">OK</span>
                            )}
                          </div>
                        </div>
                        {hasRecoveryIssue && (
                          <div className="health-sublist">
                            {exhaustedIds.length > 0 && (
                              <div>
                                <strong>Exhausted:</strong>{' '}
                                {healthReport.exhaustedRecoveryAccounts
                                  .map((a) => `${a.issuer} (${a.label})`)
                                  .join(' · ')}
                              </div>
                            )}
                            {missingRecoveryIds.length > 0 && (
                              <div>
                                <strong>Missing:</strong>{' '}
                                {healthReport.missingRecoveryAccounts
                                  .slice(0, 10)
                                  .map((a) => `${a.issuer} (${a.label})`)
                                  .join(' · ')}
                                {missingRecoveryIds.length > 10
                                  ? ` +${missingRecoveryIds.length - 10} more`
                                  : ''}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className={`health-item${staleIds.length > 0 ? ' warn' : ' ok'}`}>
                        <div className="health-item-main">
                          <div>
                            <strong>Stale / Unused Accounts (6+ months)</strong>
                            <small>
                              {accounts.length === 0
                                ? 'No accounts stored yet.'
                                : staleIds.length === 0
                                  ? 'All accounts have been added or used within the last 6 months.'
                                  : `${staleIds.length} account(s) untouched for 6+ months${veryStaleIds.length > 0 ? ` (${veryStaleIds.length} for 12+ months)` : ''}. Review or remove obsolete accounts.`}
                            </small>
                          </div>
                          <div className="health-actions">
                            {veryStaleIds.length > 0 && veryStaleIds.length < staleIds.length ? (
                              <>
                                <button
                                  type="button"
                                  className="btn"
                                  style={{ padding: '5px 10px', fontSize: 12 }}
                                  onClick={() =>
                                    jumpToAccountsWithSelection(
                                      veryStaleIds,
                                      `Selected ${veryStaleIds.length} account(s) untouched for 12+ months.`,
                                    )
                                  }
                                >
                                  Select 12m+ ({veryStaleIds.length})
                                </button>
                                <button
                                  type="button"
                                  className="btn"
                                  style={{ padding: '5px 10px', fontSize: 12 }}
                                  onClick={() =>
                                    jumpToAccountsWithSelection(
                                      staleIds,
                                      `Selected ${staleIds.length} stale account(s) untouched for 6+ months.`,
                                    )
                                  }
                                >
                                  Select All Stale ({staleIds.length})
                                </button>
                              </>
                            ) : staleIds.length > 0 ? (
                              <button
                                type="button"
                                className="btn"
                                style={{ padding: '5px 10px', fontSize: 12 }}
                                onClick={() =>
                                  jumpToAccountsWithSelection(
                                    staleIds,
                                    `Selected ${staleIds.length} stale account(s) untouched for 6+ months.`,
                                  )
                                }
                              >
                                Select Stale ({staleIds.length})
                              </button>
                            ) : (
                              <span className="badge-pill encrypted">OK</span>
                            )}
                          </div>
                        </div>
                        {staleIds.length > 0 && (
                          <div className="health-sublist">
                            <span>
                              {healthReport.staleAccounts
                                .slice(0, 10)
                                .map((a) => `${a.issuer} (${a.label}) — ${formatAccountActivity(a).label}`)
                                .join(' · ')}
                              {staleIds.length > 10 ? ` +${staleIds.length - 10} more` : ''}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="card">
                    <h2>Clock &amp; Time-Drift Offset (TOTP)</h2>
                    <p className="card-desc">
                      TOTP codes depend on UTC time (your time zone does not affect codes). If a computer clock is slightly skewed and 2FA codes are rejected, apply a manual offset here between {MIN_TIME_OFFSET_SECONDS}s and +{MAX_TIME_OFFSET_SECONDS}s. No external network call is made.
                    </p>

                    <div className="clock-grid">
                      <div className="clock-box">
                        <div className="clock-box-label">Device UTC</div>
                        <div className="clock-value">{formatUtcClock(clockNowMs)}</div>
                        <div className="clock-meta">Unadjusted system clock</div>
                      </div>
                      <div className="clock-box">
                        <div className="clock-box-label">Adjusted TOTP UTC</div>
                        <div className="clock-value">{formatUtcClock(adjustedNowMs)}</div>
                        <div className="clock-meta">
                          Offset: <strong>{formatTimeOffset(settings.timeOffsetSeconds)}</strong> · {totpWindowRemaining}s left in 30s window
                        </div>
                      </div>
                    </div>

                    <div className="offset-presets">
                      {[-30, -5, -1].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          className="btn"
                          disabled={settings.timeOffsetSeconds <= MIN_TIME_OFFSET_SECONDS}
                          onClick={() =>
                            void handleApplyTimeOffset(settings.timeOffsetSeconds + delta)
                          }
                        >
                          {delta}s
                        </button>
                      ))}
                      <button
                        type="button"
                        className="btn"
                        disabled={settings.timeOffsetSeconds === 0}
                        onClick={() => void handleApplyTimeOffset(0)}
                      >
                        Reset (0s)
                      </button>
                      {[1, 5, 30].map((delta) => (
                        <button
                          key={delta}
                          type="button"
                          className="btn"
                          disabled={settings.timeOffsetSeconds >= MAX_TIME_OFFSET_SECONDS}
                          onClick={() =>
                            void handleApplyTimeOffset(settings.timeOffsetSeconds + delta)
                          }
                        >
                          +{delta}s
                        </button>
                      ))}
                    </div>

                    <form
                      className="offset-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const parsed = Number(offsetDraft);
                        if (offsetDraft.trim() === '' || !Number.isFinite(parsed)) {
                          setNotice({
                            type: 'error',
                            text: 'Enter a valid number of seconds.',
                          });
                          return;
                        }
                        void handleApplyTimeOffset(parsed);
                      }}
                    >
                      <label htmlFor="time-offset-input" style={{ fontSize: 12.5, fontWeight: 600 }}>
                        Manual offset (seconds):
                      </label>
                      <input
                        id="time-offset-input"
                        type="number"
                        className="input"
                        min={MIN_TIME_OFFSET_SECONDS}
                        max={MAX_TIME_OFFSET_SECONDS}
                        step={1}
                        value={offsetDraft}
                        onChange={(e) => setOffsetDraft(e.target.value)}
                      />
                      <button type="submit" className="btn btn-primary">
                        Apply Offset
                      </button>
                    </form>
                  </div>
                </>
              );
            })()}

            {section === 'trash' && (
              <div className="card">
                <div className="card-header-row">
                  <div>
                    <h2>Trash ({trash.length})</h2>
                    <p className="card-desc">
                      Deleted accounts are {encrypted ? 'kept encrypted in your vault' : 'kept in your local vault'} for 30 days before automatic purge. They are excluded from OTP generation and backups.
                    </p>
                  </div>
                  {trash.length > 0 && (
                    <div className="trash-actions">
                      {confirmEmptyTrash ? (
                        <>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => setConfirmEmptyTrash(false)}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger"
                            onClick={() => void handleEmptyTrash()}
                          >
                            Confirm Empty Trash
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger"
                          onClick={() => setConfirmEmptyTrash(true)}
                        >
                          <TrashIcon size={14} /> Empty Trash
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {trash.length === 0 ? (
                  <p style={{ color: 'var(--text-secondary)', marginBottom: 0 }}>
                    Trash is empty. Accounts you delete will stay here for 30 days in case you need to restore them.
                  </p>
                ) : (
                  <table className="vault-table">
                    <thead>
                      <tr>
                        <th>Service</th>
                        <th>Account</th>
                        <th>Folder</th>
                        <th>Expires In</th>
                        <th style={{ textAlign: 'right' }}>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trash.map((entry) => {
                        const daysLeft = getDaysRemainingInTrash(entry.deletedAt);
                        return (
                          <tr key={entry.account.id}>
                            <td><strong>{entry.account.issuer}</strong></td>
                            <td>{entry.account.label}</td>
                            <td>{entry.account.folder || '—'}</td>
                            <td>
                              <span
                                className="badge-pill"
                                style={
                                  daysLeft <= 3
                                    ? { borderColor: 'var(--warning)', color: 'var(--warning)' }
                                    : undefined
                                }
                              >
                                {daysLeft <= 1 ? '< 1d left' : `${daysLeft}d left`}
                              </span>
                            </td>
                            <td>
                              <div className="trash-actions">
                                <button
                                  type="button"
                                  className="btn"
                                  style={{ padding: '4px 9px', fontSize: 12 }}
                                  title={`Restore ${entry.account.issuer}`}
                                  onClick={() => void handleRestoreFromTrash(entry.account.id)}
                                >
                                  <RefreshIcon size={12} /> Restore
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  title={`Delete ${entry.account.issuer} forever`}
                                  aria-label={`Delete ${entry.account.issuer} forever`}
                                  style={{ color: 'var(--danger)' }}
                                  onClick={() =>
                                    void handleDeletePermanently(
                                      entry.account.id,
                                      entry.account.issuer,
                                    )
                                  }
                                >
                                  <TrashIcon size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {!locked && !showEmergencySheet && (
        <MobileTransferModal
          open={Boolean(transferModal)}
          accounts={transferModal?.accounts ?? []}
          scopeLabel={transferModal?.scopeLabel}
          initialMode={transferModal?.initialMode}
          clipboardClearSeconds={settings.clipboardClearSeconds}
          onClose={() => setTransferModal(null)}
          onTouchActivity={async () => {
            if (encrypted && !locked) {
              await touchVaultActivity({ force: true });
            }
          }}
        />
      )}
    </div>
  );
}
