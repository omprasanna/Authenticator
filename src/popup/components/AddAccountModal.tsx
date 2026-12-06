import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { isValidBase32, normalizeBase32 } from '../../core/base32';
import { createAccountFromParsed } from '../../core/importers';
import { decodeQrFromBlob, parseScannedQrPayload } from '../../core/qr-decode';
import type { Account, OtpAlgorithm, OtpType } from '../../core/types';
import { ScanIcon, UploadIcon } from '../../shared/Icons';
import { ModalDialog } from '../../shared/ModalDialog';

interface AddAccountModalProps {
  open: boolean;
  activeHostname: string | null;
  existingFolders: string[];
  onClose: () => void;
  onStartScreenCapture: () => void;
  onAddAccounts: (accounts: Account[]) => Promise<void>;
}

export function AddAccountModal({
  open,
  activeHostname,
  existingFolders,
  onClose,
  onStartScreenCapture,
  onAddAccounts,
}: AddAccountModalProps) {
  const [tab, setTab] = useState<'qr' | 'manual'>('qr');
  const [dragActive, setDragActive] = useState(false);
  const [uriInput, setUriInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Manual entry fields
  const [issuer, setIssuer] = useState('');
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');
  const [otpType, setOtpType] = useState<OtpType>('totp');
  const [algorithm, setAlgorithm] = useState<OtpAlgorithm>('SHA-1');
  const [digits, setDigits] = useState(6);
  const [period, setPeriod] = useState(30);
  const [folder, setFolder] = useState('');
  const [domain, setDomain] = useState(activeHostname ?? '');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const handleImageBlobRef = useRef<(blob: Blob) => Promise<void>>(async () => {});

  useEffect(() => {
    if (open) {
      setError(null);
      setUriInput('');
      setDomain(activeHostname ?? '');
    }
  }, [open, activeHostname]);

  // Listen for Ctrl+V image paste while modal is open on QR tab
  useEffect(() => {
    if (!open || tab !== 'qr') return;

    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            void handleImageBlobRef.current(blob);
            return;
          }
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [open, tab]);

  async function handleImageBlob(blob: Blob): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      const decoded = await decodeQrFromBlob(blob);
      if (!decoded) {
        setError('No QR code detected in that image. Try a clearer or higher-resolution image.');
        return;
      }
      const parsed = parseScannedQrPayload(decoded);
      const accounts = parsed.map((p) =>
        createAccountFromParsed(p, { hostname: activeHostname }),
      );
      await onAddAccounts(accounts);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decode QR image');
    } finally {
      setBusy(false);
    }
  }
  handleImageBlobRef.current = handleImageBlob;

  async function handleUriSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!uriInput.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const parsed = parseScannedQrPayload(uriInput);
      const accounts = parsed.map((p) =>
        createAccountFromParsed(p, { hostname: activeHostname }),
      );
      await onAddAccounts(accounts);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid URI');
    } finally {
      setBusy(false);
    }
  }

  async function handleManualSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);

    const cleanSecret = normalizeBase32(secret);
    if (!isValidBase32(cleanSecret)) {
      setError(
        'Please enter a valid Base32 secret key (letters A–Z and digits 2–7, at least 2 characters).',
      );
      return;
    }

    const cleanIssuer = issuer.trim() || 'Account';
    const cleanLabel = label.trim() || cleanIssuer;

    setBusy(true);
    try {
      const account = createAccountFromParsed(
        {
          type: otpType,
          issuer: cleanIssuer,
          label: cleanLabel,
          secret: cleanSecret,
          algorithm,
          digits: otpType === 'steam' ? 5 : digits,
          period,
          counter: 0,
        },
        { folder, hostname: domain || null },
      );
      await onAddAccounts([account]);
      setIssuer('');
      setLabel('');
      setSecret('');
      setFolder('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save account');
    } finally {
      setBusy(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>): void {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      void handleImageBlob(file);
    } else {
      setError('Please drop a PNG, JPG, WebP, or GIF QR code image.');
    }
  }

  return (
    <ModalDialog open={open} title="Add 2FA Account" onClose={onClose}>
      <div className="modal-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'qr'}
          className={`modal-tab${tab === 'qr' ? ' active' : ''}`}
          onClick={() => {
            setTab('qr');
            setError(null);
          }}
        >
          QR Code / URI
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'manual'}
          className={`modal-tab${tab === 'manual' ? ' active' : ''}`}
          onClick={() => {
            setTab('manual');
            setError(null);
          }}
        >
          Manual Entry
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {tab === 'qr' ? (
        <div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', marginBottom: 10 }}
            onClick={() => {
              onClose();
              onStartScreenCapture();
            }}
          >
            <ScanIcon size={15} />
            Capture QR from Current Page
          </button>

          <div
            className={`dropzone${dragActive ? ' active' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
          >
            <UploadIcon size={20} style={{ color: 'var(--accent)' }} />
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>
              {busy ? 'Decoding QR image…' : 'Upload, Drop, or Paste (Ctrl+V) QR Image'}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              Supports standard 2FA & Google Authenticator export QRs
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageBlob(file);
                e.target.value = '';
              }}
            />
          </div>

          <form onSubmit={(e) => void handleUriSubmit(e)}>
            <div className="field">
              <label htmlFor="otp-uri-input">Or paste otpauth:// / migration URI</label>
              <input
                id="otp-uri-input"
                type="text"
                className="input"
                placeholder="otpauth://totp/GitHub:you@example.com?secret=..."
                value={uriInput}
                onChange={(e) => setUriInput(e.target.value)}
              />
            </div>
            <button
              type="submit"
              className="btn"
              style={{ width: '100%' }}
              disabled={busy || !uriInput.trim()}
            >
              Import URI
            </button>
          </form>
        </div>
      ) : (
        <form onSubmit={(e) => void handleManualSubmit(e)}>
          <div className="field">
            <label htmlFor="manual-issuer">Service / Issuer</label>
            <input
              id="manual-issuer"
              className="input"
              placeholder="e.g. GitHub, Cloudflare"
              value={issuer}
              onChange={(e) => setIssuer(e.target.value)}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="manual-label">Account / Email</label>
            <input
              id="manual-label"
              className="input"
              placeholder="e.g. you@example.com"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="manual-secret">Secret Key (Base32)</label>
            <input
              id="manual-secret"
              className="input"
              style={{ fontFamily: 'var(--font-mono)' }}
              placeholder="JBSW Y3DP EHPK 3PXP"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              required
            />
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="manual-type">Type</label>
              <select
                id="manual-type"
                className="select"
                value={otpType}
                onChange={(e) => setOtpType(e.target.value as OtpType)}
              >
                <option value="totp">TOTP (Time)</option>
                <option value="hotp">HOTP (Counter)</option>
                <option value="steam">Steam Guard</option>
              </select>
            </div>

            <div className="field">
              <label htmlFor="manual-alg">Algorithm</label>
              <select
                id="manual-alg"
                className="select"
                value={algorithm}
                onChange={(e) => setAlgorithm(e.target.value as OtpAlgorithm)}
                disabled={otpType === 'steam'}
              >
                <option value="SHA-1">SHA-1</option>
                <option value="SHA-256">SHA-256</option>
                <option value="SHA-512">SHA-512</option>
              </select>
            </div>
          </div>

          {otpType !== 'steam' && (
            <div className="grid-2">
              <div className="field">
                <label htmlFor="manual-digits">Digits</label>
                <select
                  id="manual-digits"
                  className="select"
                  value={digits}
                  onChange={(e) => setDigits(Number(e.target.value))}
                >
                  <option value={6}>6 digits</option>
                  <option value={8}>8 digits</option>
                </select>
              </div>
              {otpType === 'totp' && (
                <div className="field">
                  <label htmlFor="manual-period">Period (sec)</label>
                  <input
                    id="manual-period"
                    type="number"
                    min={10}
                    max={120}
                    className="input"
                    value={period}
                    onChange={(e) => setPeriod(Number(e.target.value) || 30)}
                  />
                </div>
              )}
            </div>
          )}

          <div className="grid-2">
            <div className="field">
              <label htmlFor="manual-folder">Folder (optional)</label>
              <input
                id="manual-folder"
                className="input"
                list="existing-folders-list"
                placeholder="Work, Personal..."
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
              />
              <datalist id="existing-folders-list">
                {existingFolders.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </div>
            <div className="field">
              <label htmlFor="manual-domain">Website Domain</label>
              <input
                id="manual-domain"
                className="input"
                placeholder="github.com"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              />
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%', marginTop: 4 }}
            disabled={busy}
          >
            Save Account
          </button>
        </form>
      )}
    </ModalDialog>
  );
}
