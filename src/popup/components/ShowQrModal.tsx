import QRCode from 'qrcode';
import { useEffect, useRef, useState } from 'react';
import { createEncryptedAccountShare } from '../../core/account-share';
import { buildOtpAuthUri } from '../../core/otpauth';
import type { Account } from '../../core/types';
import { scheduleClipboardAutoClear } from '../../shared/clipboard';
import { CheckIcon, CopyIcon, LockIcon, RefreshIcon } from '../../shared/Icons';
import { ModalDialog } from '../../shared/ModalDialog';

interface ShowQrModalProps {
  account: Account | null;
  clipboardClearSeconds?: number;
  onClose: () => void;
  onTouchActivity?: () => Promise<void>;
  onOpenMultiTransfer?: () => void;
}

function formatOtpParamBadge(account: Account): string {
  if (account.type === 'steam') return 'STEAM · 5 chars';
  if (account.type === 'battlenet') return `BATTLENET · ${account.digits} digits`;
  if (account.type === 'yandex') return `YANDEX · ${account.digits} digits`;
  if (account.type === 'hotp') return `HOTP · Counter ${account.counter}`;
  return `TOTP · ${account.digits} digits · ${account.period}s`;
}

function generateRandomPassphrase(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function ShowQrModal({
  account,
  clipboardClearSeconds = 0,
  onClose,
  onTouchActivity,
  onOpenMultiTransfer,
}: ShowQrModalProps) {
  const [tab, setTab] = useState<'plain' | 'encrypted'>('plain');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUri, setCopiedUri] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [copiedPass, setCopiedPass] = useState(false);

  // Encrypted share state
  const [sharePassphrase, setSharePassphrase] = useState<string>(() => generateRandomPassphrase());
  const [encryptedSnippet, setEncryptedSnippet] = useState<string>('');
  const [encrypting, setEncrypting] = useState(false);

  const copyTimersRef = useRef<Record<string, number>>({});

  const plainUri = account ? buildOtpAuthUri(account) : '';

  const clearAllCopyTimers = () => {
    for (const timerId of Object.values(copyTimersRef.current)) {
      window.clearTimeout(timerId);
    }
    copyTimersRef.current = {};
  };

  useEffect(() => {
    return () => {
      clearAllCopyTimers();
    };
  }, []);

  // Reset modal tab and generate a fresh passphrase whenever opening a new account
  useEffect(() => {
    clearAllCopyTimers();
    setCopiedUri(false);
    setCopiedSnippet(false);
    setCopiedPass(false);
    setTab('plain');
    setSharePassphrase(generateRandomPassphrase());
  }, [account?.id]);

  // Update encrypted share payload whenever account or passphrase changes
  useEffect(() => {
    if (!account || tab !== 'encrypted') {
      setEncryptedSnippet('');
      return;
    }
    const cleanPass = sharePassphrase.trim();
    if (cleanPass.length < 4) {
      setEncryptedSnippet('');
      setQrDataUrl('');
      return;
    }

    let cancelled = false;
    setEncrypting(true);

    void (async () => {
      try {
        const { token, snippet } = await createEncryptedAccountShare(account, cleanPass);
        if (cancelled) return;
        setEncryptedSnippet(snippet);

        const url = await QRCode.toDataURL(token, {
          width: 240,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        if (!cancelled) {
          setQrDataUrl(url);
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Encrypted share error:', err);
          setQrDataUrl('');
        }
      } finally {
        if (!cancelled) setEncrypting(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [account, tab, sharePassphrase]);

  // Update plain QR code when in plain tab
  useEffect(() => {
    clearAllCopyTimers();
    setCopiedUri(false);
    setCopiedSnippet(false);
    setCopiedPass(false);

    if (!account || tab !== 'plain' || !plainUri) {
      if (tab === 'plain') setQrDataUrl('');
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const url = await QRCode.toDataURL(plainUri, {
          width: 240,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        if (!cancelled) setQrDataUrl(url);
      } catch (err) {
        console.error('QR generation error:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [account, tab, plainUri]);

  async function copyText(
    key: 'uri' | 'snippet' | 'pass',
    text: string,
    setCopied: (v: boolean) => void,
  ): Promise<void> {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      void scheduleClipboardAutoClear(clipboardClearSeconds);
      await onTouchActivity?.();
      if (copyTimersRef.current[key] !== undefined) {
        window.clearTimeout(copyTimersRef.current[key]);
      }
      setCopied(true);
      copyTimersRef.current[key] = window.setTimeout(() => {
        delete copyTimersRef.current[key];
        setCopied(false);
      }, 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <ModalDialog
      open={Boolean(account)}
      title={account ? `${account.issuer} — QR & Share` : 'Account QR & Share'}
      onClose={onClose}
      width={330}
    >
      {account && (
        <div className="qr-preview-box">
          <div className="modal-tabs" style={{ width: '100%' }}>
            <button
              type="button"
              className={`modal-tab ${tab === 'plain' ? 'active' : ''}`}
              onClick={() => setTab('plain')}
            >
              Direct Transfer
            </button>
            <button
              type="button"
              className={`modal-tab ${tab === 'encrypted' ? 'active' : ''}`}
              onClick={() => setTab('encrypted')}
            >
              <LockIcon size={12} /> Encrypted Share
            </button>
          </div>

          {tab === 'plain' ? (
            <>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', textAlign: 'center' }}>
                Scan this QR code with another authenticator app to transfer{' '}
                <strong>{account.label}</strong>.
              </div>

              <span className="badge-pill">{formatOtpParamBadge(account)}</span>

              {qrDataUrl && (
                <div className="qr-frame">
                  <img src={qrDataUrl} alt={`QR code for ${account.issuer}`} />
                </div>
              )}

              <button
                type="button"
                className="btn"
                style={{ width: '100%' }}
                onClick={() => void copyText('uri', plainUri, setCopiedUri)}
              >
                {copiedUri ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                {copiedUri ? 'Copied otpauth:// URI' : 'Copy otpauth:// URI'}
              </button>

              {onOpenMultiTransfer && (
                <button
                  type="button"
                  className="btn"
                  style={{ width: '100%' }}
                  onClick={() => {
                    onClose();
                    onOpenMultiTransfer();
                  }}
                >
                  Transfer multiple accounts (QR)…
                </button>
              )}
            </>
          ) : (
            <>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', textAlign: 'center' }}>
                End-to-end encrypted with <strong>AES-256-GCM</strong>. Safely share over chat or QR without a central server.
              </div>

              <div style={{ width: '100%', margin: '4px 0' }}>
                <label
                  htmlFor="share-passphrase-input"
                  style={{ fontSize: 11.5, fontWeight: 650, color: 'var(--text-secondary)', display: 'block', marginBottom: 4 }}
                >
                  Decryption Passphrase
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="share-passphrase-input"
                    type="text"
                    className="input"
                    style={{ flex: 1, fontFamily: 'monospace', fontSize: 13 }}
                    value={sharePassphrase}
                    onChange={(e) => setSharePassphrase(e.target.value)}
                    placeholder="Enter passphrase (min 4 chars)"
                  />
                  <button
                    type="button"
                    className="btn"
                    title="Generate new random passphrase"
                    onClick={() => setSharePassphrase(generateRandomPassphrase())}
                  >
                    <RefreshIcon size={14} />
                  </button>
                </div>
              </div>

              {sharePassphrase.trim().length >= 4 ? (
                <>
                  {qrDataUrl && (
                    <div className="qr-frame">
                      <img src={qrDataUrl} alt={`Encrypted share QR for ${account.issuer}`} />
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, width: '100%' }}>
                    <button
                      type="button"
                      className="btn"
                      disabled={!encryptedSnippet || encrypting}
                      onClick={() => void copyText('snippet', encryptedSnippet, setCopiedSnippet)}
                    >
                      {copiedSnippet ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                      {copiedSnippet ? 'Copied Snippet' : 'Copy Snippet'}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void copyText('pass', sharePassphrase.trim(), setCopiedPass)}
                    >
                      {copiedPass ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
                      {copiedPass ? 'Copied Pass' : 'Copy Passphrase'}
                    </button>
                  </div>
                </>
              ) : (
                <div style={{ fontSize: 12, color: 'var(--danger)', textAlign: 'center', padding: '12px 0' }}>
                  Enter at least 4 characters to generate the encrypted payload.
                </div>
              )}
            </>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
