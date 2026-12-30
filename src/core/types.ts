export type OtpType = 'totp' | 'hotp' | 'steam' | 'battlenet' | 'yandex';

export type OtpAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512';

export interface RecoveryCode {
  id: string;
  code: string;
  used: boolean;
  usedAt?: number;
}

export interface Account {
  id: string;
  type: OtpType;
  issuer: string;
  label: string;
  /** Uppercase unpadded Base32 secret */
  secret: string;
  algorithm: OtpAlgorithm;
  digits: number;
  /** Seconds (default 30 for TOTP/Steam) */
  period: number;
  /** Counter for HOTP */
  counter: number;
  /** Associated hostnames for smart domain matching */
  domains: string[];
  folder: string;
  pinned: boolean;
  order: number;
  createdAt: number;
  /** Optional single-use recovery / backup codes stored inside the vault */
  recoveryCodes?: RecoveryCode[];
  /** Optional freeform notes stored inside the vault */
  notes?: string;
  /** Optional custom hex badge color (e.g. "#4f46e5") */
  color?: string;
  /** Optional per-account strict domain lock blocking autofill on unmatched domains */
  strictDomainLock?: boolean;
  /** Timestamp (ms) when this account's code was last copied, autofilled, or incremented */
  lastUsedAt?: number;
  /** Optional per-account override to auto-submit the 2FA form after autofill */
  autoSubmit?: boolean;
  /** Specific hostnames where this account is the primary/default for Alt+Shift+A */
  defaultForDomains?: string[];
}

export type ThemePreference = 'system' | 'dark' | 'light';

export type SupportedLocale =
  | 'en'
  | 'es'
  | 'fr'
  | 'de'
  | 'hi'
  | 'ja'
  | 'pt_BR'
  | 'zh_CN'
  | 'ko'
  | 'tr'
  | 'pl'
  | 'id'
  | 'ar';

export type LanguagePreference = 'auto' | SupportedLocale;

export interface Settings {
  theme: ThemePreference;
  /** Auto-lock delay in minutes when encryption is enabled; 0 = only on browser close */
  autoLockMinutes: number;
  /** Preview next code when <= 5 seconds remain */
  showNextCode: boolean;
  /** Mask OTP codes in the popup to prevent shoulder-surfing */
  privacyMode: boolean;
  /** Auto-clear clipboard after N seconds (0 = disabled, -1 = when TOTP code expires) */
  clipboardClearSeconds: number;
  /** Show a subtle reminder banner when accounts change since the last backup */
  backupRemindersEnabled: boolean;
  /** Opt-in zero-knowledge browser sync (requires vault encryption) */
  syncEnabled: boolean;
  /** Use a tighter single-line row layout in the popup for large vaults */
  compactMode: boolean;
  /** Manual clock offset in seconds applied to TOTP/Steam generation (-300 to +300) */
  timeOffsetSeconds: number;
  /** UI display language ('auto' follows browser locale) */
  language: LanguagePreference;
  /** Warn and guard against punycode, lookalike, and non-HTTPS pages before autofill/copy */
  phishingGuardEnabled: boolean;
  /** Block Alt+Shift+A and one-click Fill on unmatched domains across all accounts */
  strictDomainLock: boolean;
  /** Automatically copy or autofill next code when < 3s remain */
  smartExpiryRollover: boolean;
  /** Automatically submit the 2FA form right after autofill */
  autoSubmitAfterAutofill: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  autoLockMinutes: 15,
  showNextCode: true,
  privacyMode: false,
  clipboardClearSeconds: 0,
  backupRemindersEnabled: true,
  syncEnabled: false,
  compactMode: false,
  timeOffsetSeconds: 0,
  language: 'auto',
  phishingGuardEnabled: true,
  strictDomainLock: false,
  smartExpiryRollover: false,
  autoSubmitAfterAutofill: false,
};

export interface SyncEnvelopeMeta {
  version: 1;
  updatedAt: number;
  revisionId: string;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  chunkCount: number;
  ciphertextLength: number;
}

export interface SyncStatus {
  lastSyncedAt: number | null;
  lastRevisionId: string | null;
  lastError: string | null;
  bytesUsed: number;
}

export interface LocalSyncFolderMeta {
  enabled: boolean;
  autoBackup: boolean;
  folderName: string;
  lastBackupAt: number | null;
  lastError: string | null;
  lastFilename: string | null;
}

export interface BackupMeta {
  /** Timestamp (ms) of the last full backup export */
  lastBackupAt: number | null;
  /** Timestamp (ms) when accounts were last added, edited, or deleted */
  lastModifiedAt: number | null;
  /** Number of qualifying vault edits since lastBackupAt */
  changesSinceBackup: number;
  /** Optional timestamp (ms) until which the popup reminder banner is snoozed */
  snoozedUntil: number | null;
}

export interface TrashedAccount {
  account: Account;
  deletedAt: number;
}

export interface VaultPayload {
  version: 1;
  accounts: Account[];
  /** Soft-deleted accounts retained for 30 days before automatic purge */
  trash?: TrashedAccount[];
}

export interface EncryptedVaultEnvelope {
  version: 1;
  encrypted: true;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  /** Base64 encoded 16-byte salt */
  salt: string;
  /** Base64 encoded 12-byte IV */
  iv: string;
  /** Base64 encoded AES-GCM ciphertext + auth tag */
  ciphertext: string;
}

export interface PasskeyUnlockConfig {
  version: 1;
  /** Base64 encoded WebAuthn credential ID */
  credentialId: string;
  /** Base64 encoded 32-byte PRF evaluation salt */
  prfSalt: string;
  /** Base64 encoded 16-byte HKDF salt */
  hkdfSalt: string;
  /** Base64 encoded 12-byte AES-GCM IV */
  iv: string;
  /** Base64 encoded AES-GCM wrapped raw vault AES key */
  wrappedKey: string;
  /** User-facing authenticator label */
  label: string;
  createdAt: number;
  transports?: string[];
}

export interface PlainVaultEnvelope {
  version: 1;
  encrypted: false;
  payload: VaultPayload;
}

export type StoredVault = EncryptedVaultEnvelope | PlainVaultEnvelope;

export interface BackupFileV1 {
  format: 'authenticator-backup';
  version: 1;
  exportedAt: string;
  encrypted: boolean;
  kdf?: 'PBKDF2-SHA256';
  iterations?: number;
  salt?: string;
  iv?: string;
  ciphertext?: string;
  accounts?: Account[];
}

export interface PendingScan {
  id: string;
  uri: string;
  hostname?: string;
  scannedAt: number;
}

export interface CaptureRect {
  x: number;
  y: number;
  width: number;
  height: number;
  dpr: number;
  viewportWidth?: number;
  viewportHeight?: number;
}

export type BgMessage =
  | { type: 'START_SCREEN_CAPTURE'; tabId?: number; windowId?: number; screenshotDataUrl?: string; hostname?: string }
  | { type: 'DECODE_CAPTURE_REGION'; rect?: CaptureRect; fullScreen: boolean }
  | { type: 'CANCEL_SCREEN_CAPTURE' }
  | { type: 'RESET_AUTOLOCK' }
  | { type: 'LOCK_VAULT' }
  | { type: 'CLEAR_PENDING_BADGE' }
  | { type: 'SCHEDULE_CLIPBOARD_CLEAR'; delaySeconds: number }
  | { type: 'CANCEL_CLIPBOARD_CLEAR' };

export interface BgResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
