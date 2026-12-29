import { useState, type FormEvent } from 'react';
import { formatWebAuthnError } from '../../core/passkey-unlock';
import type { LanguagePreference } from '../../core/types';
import { t } from '../../shared/i18n';
import { FingerprintIcon, LockIcon } from '../../shared/Icons';

interface UnlockViewProps {
  pendingCount: number;
  language?: LanguagePreference;
  passkeyEnabled?: boolean;
  onUnlock: (passphrase: string) => Promise<void>;
  onUnlockWithPasskey?: () => Promise<void>;
  onOpenTabUnlock?: () => void;
}

export function UnlockView({
  pendingCount,
  language = 'auto',
  passkeyEnabled = false,
  onUnlock,
  onUnlockWithPasskey,
  onOpenTabUnlock,
}: UnlockViewProps) {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handlePasskeyUnlock(): Promise<void> {
    if (!onUnlockWithPasskey) return;
    setError(null);
    setBusy(true);
    try {
      await onUnlockWithPasskey();
    } catch (err) {
      setError(formatWebAuthnError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!passphrase) return;
    setError(null);
    setBusy(true);
    try {
      await onUnlock(passphrase);
      setPassphrase('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect passphrase');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="unlock-wrap">
      <div className="empty-icon">
        <LockIcon size={24} />
      </div>
      <h2 className="empty-title" style={{ marginTop: 10 }}>
        {t('vaultLockedTitle', undefined, language)}
      </h2>
      <p className="empty-desc">
        {t('vaultLockedDesc', undefined, language)}
      </p>

      {pendingCount > 0 && (
        <div className="alert alert-warning" style={{ marginTop: 12, width: '100%', maxWidth: 270 }}>
          {pendingCount} scanned QR {pendingCount === 1 ? 'code is' : 'codes are'} waiting to be saved once unlocked.
        </div>
      )}

      {passkeyEnabled && onUnlockWithPasskey && (
        <div className="unlock-passkey-box">
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={busy}
            onClick={() => void handlePasskeyUnlock()}
          >
            <FingerprintIcon size={15} />
            {busy ? 'Verifying…' : 'Unlock with Passkey / Biometrics'}
          </button>
          {onOpenTabUnlock && (
            <button
              type="button"
              className="footer-link unlock-tab-link"
              onClick={onOpenTabUnlock}
            >
              Prompt closed? Unlock in full tab
            </button>
          )}
          <div className="unlock-divider">
            <span>or use master passphrase</span>
          </div>
        </div>
      )}

      <form className="unlock-form" onSubmit={(e) => void handleSubmit(e)}>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="field">
          <label htmlFor="unlock-passphrase">{t('masterPassphrase', undefined, language)}</label>
          <input
            id="unlock-passphrase"
            type="password"
            className="input"
            autoFocus={!passkeyEnabled}
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder={t('enterPassphrase', undefined, language)}
            required
          />
        </div>
        <button
          type="submit"
          className={passkeyEnabled ? 'btn' : 'btn btn-primary'}
          style={{ width: '100%' }}
          disabled={busy || !passphrase}
        >
          {busy ? t('decrypting', undefined, language) : t('unlockVault', undefined, language)}
        </button>
      </form>
    </div>
  );
}
