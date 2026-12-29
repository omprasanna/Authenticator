import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildGoogleMigrationBatches,
  partitionGoogleMigrationAccounts,
} from '../core/google-migration';
import { buildOtpAuthUri } from '../core/otpauth';
import type { Account } from '../core/types';
import { scheduleClipboardAutoClear } from '../shared/clipboard';
import { CheckIcon, CopyIcon } from '../shared/Icons';
import { ModalDialog } from '../shared/ModalDialog';

export interface MobileTransferModalProps {
  open: boolean;
  accounts: Account[];
  scopeLabel?: string;
  initialMode?: 'batched' | 'single';
  clipboardClearSeconds?: number;
  onClose: () => void;
  onTouchActivity?: () => Promise<void>;
}

function formatOtpParamBadge(account: Account): string {
  if (account.type === 'steam') return 'STEAM · 5 chars';
  if (account.type === 'battlenet') return `BATTLENET · ${account.digits} digits`;
  if (account.type === 'yandex') return `YANDEX · ${account.digits} digits`;
  if (account.type === 'hotp') return `HOTP · Counter ${account.counter}`;
  return `TOTP · ${account.digits} digits · ${account.period}s`;
}

export function MobileTransferModal({
  open,
  accounts,
  scopeLabel,
  initialMode = 'batched',
  clipboardClearSeconds = 0,
  onClose,
  onTouchActivity,
}: MobileTransferModalProps) {
  const [sessionKey, setSessionKey] = useState(0);
  const wasOpenRef = useRef(false);
  const onTouchActivityRef = useRef(onTouchActivity);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    onTouchActivityRef.current = onTouchActivity;
  }, [onTouchActivity]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function clearCopyState(): void {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopiedUri(false);
  }

  const [mode, setMode] = useState<'batched' | 'single'>(initialMode);
  const [batchIndex, setBatchIndex] = useState(0);
  const [singleIndex, setSingleIndex] = useState(0);
  const [scannedBatches, setScannedBatches] = useState<Set<number>>(() => new Set());
  const [scannedAccounts, setScannedAccounts] = useState<Set<string>>(() => new Set());
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState('');
  const [copiedUri, setCopiedUri] = useState(false);

  const { batches, incompatible } = useMemo(
    () => buildGoogleMigrationBatches(accounts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accounts, sessionKey],
  );

  const compatibleCount = useMemo(
    () => batches.reduce((sum, b) => sum + b.accounts.length, 0),
    [batches],
  );

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setSessionKey((k) => k + 1);
      setBatchIndex(0);
      setSingleIndex(0);
      setScannedBatches(new Set());
      setScannedAccounts(new Set());
      clearCopyState();
      setQrError('');
      const hasBatches = partitionGoogleMigrationAccounts(accounts).compatible.length > 0;
      const defaultMode =
        initialMode === 'single' || accounts.length <= 1 || !hasBatches
          ? 'single'
          : 'batched';
      setMode(defaultMode);
      void onTouchActivityRef.current?.();
    }
    wasOpenRef.current = open;
  }, [open, accounts, initialMode]);

  useEffect(() => {
    setBatchIndex((curr) => (batches.length === 0 ? 0 : Math.min(curr, batches.length - 1)));
  }, [batches.length]);

  useEffect(() => {
    setSingleIndex((curr) => (accounts.length === 0 ? 0 : Math.min(curr, accounts.length - 1)));
  }, [accounts.length]);

  const activeBatch = mode === 'batched' ? batches[batchIndex] ?? null : null;
  const activeAccount = mode === 'single' ? accounts[singleIndex] ?? null : null;
  const activeUri = useMemo(() => {
    if (mode === 'batched') return activeBatch?.uri ?? '';
    return activeAccount ? buildOtpAuthUri(activeAccount) : '';
  }, [mode, activeBatch, activeAccount]);

  const batchRangeLabel = useMemo(() => {
    if (!activeBatch) return '';
    let start = 1;
    for (let i = 0; i < activeBatch.batchIndex; i++) {
      start += batches[i]?.accounts.length ?? 0;
    }
    const end = start + activeBatch.accounts.length - 1;
    return `${start}–${end} of ${compatibleCount}`;
  }, [activeBatch, batches, compatibleCount]);

  useEffect(() => {
    if (!open || !activeUri) {
      setQrDataUrl('');
      setQrError('');
      return;
    }
    let cancelled = false;
    setQrError('');
    void (async () => {
      try {
        let url: string;
        try {
          url = await QRCode.toDataURL(activeUri, {
            width: 256,
            margin: 2,
            errorCorrectionLevel: 'M',
            color: { dark: '#0f172a', light: '#ffffff' },
          });
        } catch {
          url = await QRCode.toDataURL(activeUri, {
            width: 256,
            margin: 2,
            errorCorrectionLevel: 'L',
            color: { dark: '#0f172a', light: '#ffffff' },
          });
        }
        if (!cancelled) setQrDataUrl(url);
      } catch (err) {
        if (!cancelled) {
          setQrDataUrl('');
          setQrError(err instanceof Error ? err.message : 'Failed to render QR code.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, activeUri]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'SELECT' || tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        if (mode === 'batched' && batches.length > 1 && batchIndex > 0) {
          e.preventDefault();
          setBatchIndex((i) => i - 1);
          clearCopyState();
          void onTouchActivityRef.current?.();
        } else if (mode === 'single' && accounts.length > 1 && singleIndex > 0) {
          e.preventDefault();
          setSingleIndex((i) => i - 1);
          clearCopyState();
          void onTouchActivityRef.current?.();
        }
      } else if (e.key === 'ArrowRight') {
        if (mode === 'batched' && batches.length > 1 && batchIndex < batches.length - 1) {
          e.preventDefault();
          setBatchIndex((i) => i + 1);
          clearCopyState();
          void onTouchActivityRef.current?.();
        } else if (mode === 'single' && accounts.length > 1 && singleIndex < accounts.length - 1) {
          e.preventDefault();
          setSingleIndex((i) => i + 1);
          clearCopyState();
          void onTouchActivityRef.current?.();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, mode, batches.length, batchIndex, accounts.length, singleIndex]);

  async function handleCopyUri(): Promise<void> {
    if (!activeUri) return;
    setQrError('');
    try {
      await navigator.clipboard.writeText(activeUri);
      void scheduleClipboardAutoClear(clipboardClearSeconds);
      await onTouchActivityRef.current?.();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      setCopiedUri(true);
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedUri(false);
      }, 1800);
    } catch {
      clearCopyState();
      setQrError('Clipboard copy failed.');
    }
  }

  function handleToggleBatchScanned(): void {
    setScannedBatches((prev) => {
      const next = new Set(prev);
      if (next.has(batchIndex)) next.delete(batchIndex);
      else next.add(batchIndex);
      return next;
    });
    void onTouchActivityRef.current?.();
  }

  function handleToggleAccountScanned(): void {
    if (!activeAccount) return;
    setScannedAccounts((prev) => {
      const next = new Set(prev);
      if (next.has(activeAccount.id)) next.delete(activeAccount.id);
      else next.add(activeAccount.id);
      return next;
    });
    void onTouchActivityRef.current?.();
  }

  function handleNextBatch(): void {
    setScannedBatches((prev) => new Set(prev).add(batchIndex));
    setBatchIndex((i) => Math.min(batches.length - 1, i + 1));
    clearCopyState();
    void onTouchActivityRef.current?.();
  }

  function handleNextAccount(): void {
    if (activeAccount) {
      setScannedAccounts((prev) => new Set(prev).add(activeAccount.id));
    }
    setSingleIndex((i) => Math.min(accounts.length - 1, i + 1));
    clearCopyState();
    void onTouchActivityRef.current?.();
  }

  function jumpToFirstIncompatible(): void {
    if (incompatible.length === 0) return;
    const firstId = incompatible[0].account.id;
    const idx = accounts.findIndex((a) => a.id === firstId);
    setSingleIndex(idx >= 0 ? idx : 0);
    setMode('single');
    clearCopyState();
    void onTouchActivityRef.current?.();
  }

  const title = scopeLabel ? `Mobile Transfer QR — ${scopeLabel}` : 'Mobile Transfer QR';
  const currentBatchScanned = scannedBatches.has(batchIndex);
  const currentAccountScanned = Boolean(activeAccount && scannedAccounts.has(activeAccount.id));

  return (
    <ModalDialog open={open} title={title} onClose={onClose} width={480}>
      {accounts.length === 0 ? (
        <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: 13 }}>
          No accounts selected to transfer.
        </p>
      ) : (
        <div className="transfer-modal">
          <div className="transfer-mode-tabs" role="tablist" aria-label="QR transfer mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'batched'}
              className={`transfer-mode-tab${mode === 'batched' ? ' active' : ''}`}
              onClick={() => {
                setMode('batched');
                clearCopyState();
              }}
            >
              Batched · Google Migration
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'single'}
              className={`transfer-mode-tab${mode === 'single' ? ' active' : ''}`}
              onClick={() => {
                setMode('single');
                clearCopyState();
              }}
            >
              Single-Account · otpauth://
            </button>
          </div>

          {mode === 'batched' ? (
            batches.length === 0 ? (
              <div className="alert alert-warning" style={{ marginBottom: 0 }}>
                <p style={{ margin: '0 0 8px' }}>
                  None of the selected accounts support Google Authenticator&apos;s{' '}
                  <code>otpauth-migration://</code> format:
                </p>
                <p style={{ margin: '0 0 10px', fontSize: 12 }}>
                  {incompatible
                    .map(({ account, reasons }) => `${account.issuer} (${reasons.join(', ')})`)
                    .join('; ')}
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setSingleIndex(0);
                    setMode('single');
                  }}
                >
                  Switch to Single-Account (otpauth://)
                </button>
              </div>
            ) : (
              <>
                <div className="transfer-step-header">
                  <strong>
                    QR {batchIndex + 1} of {batches.length}
                  </strong>
                  <span style={{ color: 'var(--text-secondary)', fontSize: 12 }}>
                    Accounts {batchRangeLabel}
                  </span>
                </div>

                {batches.length > 1 && (
                  <div className="transfer-step-dots" aria-label="Batch steps">
                    {batches.map((b) => (
                      <button
                        key={b.batchIndex}
                        type="button"
                        className={`transfer-step-dot${b.batchIndex === batchIndex ? ' active' : ''}${scannedBatches.has(b.batchIndex) ? ' scanned' : ''}`}
                        onClick={() => {
                          setBatchIndex(b.batchIndex);
                          clearCopyState();
                          void onTouchActivityRef.current?.();
                        }}
                        aria-label={`Batch ${b.batchIndex + 1}${scannedBatches.has(b.batchIndex) ? ' (scanned)' : ''}`}
                      >
                        {scannedBatches.has(b.batchIndex) ? '✓ ' : ''}
                        {b.batchIndex + 1}
                      </button>
                    ))}
                  </div>
                )}

                <div className="transfer-stage">
                  {qrError ? (
                    <div className="alert alert-error" style={{ margin: 0 }}>
                      {qrError}
                    </div>
                  ) : qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`Google Authenticator migration QR ${batchIndex + 1} of ${batches.length}`}
                    />
                  ) : (
                    <span style={{ color: '#475569', fontSize: 12 }}>Generating QR…</span>
                  )}
                </div>

                <div className="transfer-nav-row">
                  <button
                    type="button"
                    className="btn"
                    disabled={batchIndex === 0}
                    onClick={() => {
                      setBatchIndex((i) => Math.max(0, i - 1));
                      clearCopyState();
                      void onTouchActivityRef.current?.();
                    }}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={`btn${currentBatchScanned ? ' btn-scanned' : ''}`}
                    onClick={handleToggleBatchScanned}
                  >
                    {currentBatchScanned ? <CheckIcon size={13} /> : null}
                    {currentBatchScanned ? 'Scanned' : 'Mark Scanned'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={batchIndex >= batches.length - 1}
                    onClick={handleNextBatch}
                  >
                    Next
                  </button>
                </div>

                {activeBatch && (
                  <div className="transfer-account-list">
                    {activeBatch.accounts.map((acc) => (
                      <div key={acc.id} className="transfer-account-chip">
                        <strong>{acc.issuer}</strong>
                        <span>{acc.label}</span>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="btn"
                  style={{ width: '100%' }}
                  disabled={!activeUri}
                  onClick={() => void handleCopyUri()}
                >
                  {copiedUri ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                  {copiedUri ? 'Copied otpauth-migration:// URI' : 'Copy otpauth-migration:// URI'}
                </button>

                {incompatible.length > 0 && (
                  <div className="alert alert-warning" style={{ marginBottom: 0 }}>
                    <div style={{ marginBottom: 8 }}>
                      <strong>Skipped {incompatible.length} incompatible account(s):</strong>{' '}
                      {incompatible
                        .map(({ account, reasons }) => `${account.issuer} (${reasons.join(', ')})`)
                        .join('; ')}
                    </div>
                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '4px 10px', fontSize: 12 }}
                      onClick={jumpToFirstIncompatible}
                    >
                      Switch to Single-Account QRs
                    </button>
                  </div>
                )}
              </>
            )
          ) : (
            activeAccount && (
              <>
                <div className="transfer-step-header">
                  <strong>
                    Account {singleIndex + 1} of {accounts.length}
                  </strong>
                  <span className="badge-pill">{formatOtpParamBadge(activeAccount)}</span>
                </div>

                {accounts.length > 1 && (
                  <select
                    className="select"
                    aria-label="Jump to account"
                    value={singleIndex}
                    onChange={(e) => {
                      setSingleIndex(Number(e.target.value));
                      clearCopyState();
                      void onTouchActivityRef.current?.();
                    }}
                  >
                    {accounts.map((acc, idx) => (
                      <option key={acc.id} value={idx}>
                        {scannedAccounts.has(acc.id) ? '✓ ' : ''}
                        {idx + 1}. {acc.issuer} ({acc.label})
                      </option>
                    ))}
                  </select>
                )}

                <div className="transfer-single-meta">
                  <strong>{activeAccount.issuer}</strong>
                  <span>{activeAccount.label}</span>
                </div>

                <div className="transfer-stage">
                  {qrError ? (
                    <div className="alert alert-error" style={{ margin: 0 }}>
                      {qrError}
                    </div>
                  ) : qrDataUrl ? (
                    <img src={qrDataUrl} alt={`QR code for ${activeAccount.issuer}`} />
                  ) : (
                    <span style={{ color: '#475569', fontSize: 12 }}>Generating QR…</span>
                  )}
                </div>

                <div className="transfer-nav-row">
                  <button
                    type="button"
                    className="btn"
                    disabled={singleIndex === 0}
                    onClick={() => {
                      setSingleIndex((i) => Math.max(0, i - 1));
                      clearCopyState();
                      void onTouchActivityRef.current?.();
                    }}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className={`btn${currentAccountScanned ? ' btn-scanned' : ''}`}
                    onClick={handleToggleAccountScanned}
                  >
                    {currentAccountScanned ? <CheckIcon size={13} /> : null}
                    {currentAccountScanned ? 'Scanned' : 'Mark Scanned'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={singleIndex >= accounts.length - 1}
                    onClick={handleNextAccount}
                  >
                    Next
                  </button>
                </div>

                <button
                  type="button"
                  className="btn"
                  style={{ width: '100%' }}
                  disabled={!activeUri}
                  onClick={() => void handleCopyUri()}
                >
                  {copiedUri ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                  {copiedUri ? 'Copied otpauth:// URI' : 'Copy otpauth:// URI'}
                </button>
              </>
            )
          )}

          <p className="transfer-footer-note">
            Offline QR transfer — secrets stay on this device. Keep your screen private while scanning.
          </p>
        </div>
      )}
    </ModalDialog>
  );
}
