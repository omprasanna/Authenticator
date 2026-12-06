import { useState, type FormEvent } from 'react';
import { LockIcon } from '../../shared/Icons';

interface UnlockViewProps {
  pendingCount: number;
  onUnlock: (passphrase: string) => Promise<void>;
}

export function UnlockView({ pendingCount, onUnlock }: UnlockViewProps) {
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
        Vault Locked
      </h2>
      <p className="empty-desc">
        Enter your master passphrase to decrypt your 2FA codes.
      </p>

      {pendingCount > 0 && (
        <div className="alert alert-warning" style={{ marginTop: 12, width: '100%', maxWidth: 270 }}>
          {pendingCount} scanned QR {pendingCount === 1 ? 'code is' : 'codes are'} waiting to be saved once unlocked.
        </div>
      )}

      <form className="unlock-form" onSubmit={(e) => void handleSubmit(e)}>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="field">
          <label htmlFor="unlock-passphrase">Master Passphrase</label>
          <input
            id="unlock-passphrase"
            type="password"
            className="input"
            autoFocus
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Enter passphrase"
            required
          />
        </div>
        <button
          type="submit"
          className="btn btn-primary"
          style={{ width: '100%' }}
          disabled={busy || !passphrase}
        >
          {busy ? 'Decrypting…' : 'Unlock Vault'}
        </button>
      </form>
    </div>
  );
}
