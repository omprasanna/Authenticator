import { useState, type FormEvent } from 'react';
import type { LanguagePreference } from '../../core/types';
import { t } from '../../shared/i18n';
import { LockIcon } from '../../shared/Icons';

interface UnlockViewProps {
  pendingCount: number;
  language?: LanguagePreference;
  onUnlock: (passphrase: string) => Promise<void>;
}

export function UnlockView({ pendingCount, language = 'auto', onUnlock }: UnlockViewProps) {
  const [passphrase, setPassphrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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

      <form className="unlock-form" onSubmit={(e) => void handleSubmit(e)}>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="field">
          <label htmlFor="unlock-passphrase">{t('masterPassphrase', undefined, language)}</label>
          <input
            id="unlock-passphrase"
            type="password"
            className="input"
            autoFocus
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder={t('enterPassphrase', undefined, language)}
            required
          />
        </div>
        <button
          type="submit"
          className="btn btn-primary"
          style={{ width: '100%' }}
          disabled={busy || !passphrase}
        >
          {busy ? t('decrypting', undefined, language) : t('unlockVault', undefined, language)}
        </button>
      </form>
    </div>
  );
}
