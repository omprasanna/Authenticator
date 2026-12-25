import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { buildOtpAuthUri } from '../../core/otpauth';
import type { Account } from '../../core/types';
import { scheduleClipboardAutoClear } from '../../shared/clipboard';
import { CheckIcon, CopyIcon } from '../../shared/Icons';
import { ModalDialog } from '../../shared/ModalDialog';

interface ShowQrModalProps {
  account: Account | null;
  clipboardClearSeconds?: number;
  onClose: () => void;
  onTouchActivity?: () => Promise<void>;
}

export function ShowQrModal({
  account,
  clipboardClearSeconds = 0,
  onClose,
  onTouchActivity,
}: ShowQrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedUri, setCopiedUri] = useState(false);

  const uri = account ? buildOtpAuthUri(account) : '';

  useEffect(() => {
    if (!account || !uri) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const url = await QRCode.toDataURL(uri, {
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
  }, [account, uri]);

  async function copyUri(): Promise<void> {
    if (!uri) return;
    await navigator.clipboard.writeText(uri);
    void scheduleClipboardAutoClear(clipboardClearSeconds);
    await onTouchActivity?.();
    setCopiedUri(true);
    setTimeout(() => setCopiedUri(false), 1800);
  }

  return (
    <ModalDialog
      open={Boolean(account)}
      title={account ? `${account.issuer} — QR Code` : 'Account QR Code'}
      onClose={onClose}
      width={320}
    >
      {account && (
        <div className="qr-preview-box">
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', textAlign: 'center' }}>
            Scan this QR code with another authenticator app to transfer{' '}
            <strong>{account.label}</strong>.
          </div>

          {qrDataUrl && (
            <div className="qr-frame">
              <img src={qrDataUrl} alt={`QR code for ${account.issuer}`} />
            </div>
          )}

          <button
            type="button"
            className="btn"
            style={{ width: '100%' }}
            onClick={() => void copyUri()}
          >
            {copiedUri ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
            {copiedUri ? 'Copied otpauth:// URI' : 'Copy otpauth:// URI'}
          </button>
        </div>
      )}
    </ModalDialog>
  );
}
