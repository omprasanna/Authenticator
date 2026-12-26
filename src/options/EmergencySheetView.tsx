import QRCode from 'qrcode';
import { useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_EMERGENCY_SHEET_OPTIONS,
  buildEmergencySheetEntries,
  type EmergencySheetOptions,
} from '../core/emergency-sheet';
import { buildOtpAuthUri } from '../core/otpauth';
import type { Account } from '../core/types';
import { PrinterIcon } from '../shared/Icons';

interface EmergencySheetViewProps {
  accounts: Account[];
  scopeLabel?: string | null;
  onClose: () => void;
  onPrintTriggered: () => Promise<void>;
}

export function EmergencySheetView({
  accounts,
  scopeLabel,
  onClose,
  onPrintTriggered,
}: EmergencySheetViewProps) {
  const [options, setOptions] = useState<EmergencySheetOptions>(
    DEFAULT_EMERGENCY_SHEET_OPTIONS,
  );
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [generatingQrs, setGeneratingQrs] = useState(false);

  const entries = useMemo(
    () => buildEmergencySheetEntries(accounts, options),
    [accounts, options],
  );

  const qrTargets = useMemo(
    () => accounts.map((acc) => ({ id: acc.id, otpUri: buildOtpAuthUri(acc) })),
    [accounts],
  );

  const generatedDate = useMemo(
    () =>
      new Date().toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      }),
    [],
  );

  useEffect(() => {
    if (!options.includeQrCodes || qrTargets.length === 0) {
      setQrMap({});
      setGeneratingQrs(false);
      return;
    }

    let cancelled = false;
    setGeneratingQrs(true);

    void (async () => {
      const pairs = await Promise.all(
        qrTargets.map(async (target) => {
          try {
            const dataUrl = await QRCode.toDataURL(target.otpUri, {
              width: 180,
              margin: 1,
              errorCorrectionLevel: 'M',
              color: { dark: '#000000', light: '#ffffff' },
            });
            return [target.id, dataUrl] as const;
          } catch {
            return [target.id, ''] as const;
          }
        }),
      );
      if (!cancelled) {
        setQrMap(Object.fromEntries(pairs.filter(([, url]) => Boolean(url))));
        setGeneratingQrs(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [qrTargets, options.includeQrCodes]);

  async function handlePrint(): Promise<void> {
    try {
      await onPrintTriggered();
    } catch {
      // Never block printing an emergency backup if recording metadata fails.
    }
    window.print();
  }

  return (
    <div className="sheet-shell">
      <div className="sheet-toolbar no-print">
        <div className="sheet-toolbar-options">
          <label className="sheet-check">
            <input
              type="checkbox"
              checked={options.includeQrCodes}
              onChange={(e) =>
                setOptions((prev) => ({ ...prev, includeQrCodes: e.target.checked }))
              }
            />
            QR Codes
          </label>
          <label className="sheet-check">
            <input
              type="checkbox"
              checked={options.includeRecoveryCodes}
              onChange={(e) =>
                setOptions((prev) => ({ ...prev, includeRecoveryCodes: e.target.checked }))
              }
            />
            Recovery Codes
          </label>
          <label
            className="sheet-check"
            style={!options.includeRecoveryCodes ? { opacity: 0.5 } : undefined}
          >
            <input
              type="checkbox"
              disabled={!options.includeRecoveryCodes}
              checked={options.includeUsedRecoveryCodes}
              onChange={(e) =>
                setOptions((prev) => ({
                  ...prev,
                  includeUsedRecoveryCodes: e.target.checked,
                }))
              }
            />
            Include Used
          </label>
          <label className="sheet-check">
            <input
              type="checkbox"
              checked={options.includeNotes}
              onChange={(e) =>
                setOptions((prev) => ({ ...prev, includeNotes: e.target.checked }))
              }
            />
            Notes
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>
            Back to Settings
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={generatingQrs}
            onClick={() => void handlePrint()}
          >
            <PrinterIcon size={14} />
            {generatingQrs ? 'Preparing QRs…' : 'Print / Save as PDF'}
          </button>
        </div>
      </div>

      <article className="emergency-sheet" aria-label="Printable emergency backup sheet">
        <header className="sheet-header">
          <div>
            <h1>Authenticator — Emergency Paper Backup</h1>
            <p className="sheet-meta">
              Generated {generatedDate} · {entries.length}{' '}
              {entries.length === 1 ? 'account' : 'accounts'}
              {scopeLabel ? ` · ${scopeLabel}` : ''}
            </p>
          </div>
          <div className="sheet-warning">
            <strong>CONFIDENTIAL:</strong> Store this sheet in a locked safe or secure offline
            location. Anyone with access to these QR codes or secret keys can generate your 2FA
            codes.
          </div>
        </header>

        <div className="sheet-grid">
          {entries.map((entry) => (
            <section key={entry.id} className="sheet-card">
              <div className="sheet-card-header">
                <div className="sheet-card-title-row">
                  <strong>{entry.issuer}</strong>
                  {entry.folder && <span className="sheet-folder">{entry.folder}</span>}
                </div>
                <div className="sheet-card-label">{entry.label}</div>
                <div className="sheet-card-params">{entry.paramsSummary}</div>
              </div>

              <div className="sheet-card-body">
                {options.includeQrCodes && qrMap[entry.id] && (
                  <img
                    className="sheet-qr"
                    src={qrMap[entry.id]}
                    alt={`QR code for ${entry.issuer}`}
                  />
                )}
                <div className="sheet-secret-box">
                  <span className="sheet-secret-title">Secret Key (Base32)</span>
                  <code className="sheet-secret-value">{entry.formattedSecret}</code>
                </div>
              </div>

              {entry.recoveryCodes.length > 0 && (
                <div className="sheet-subsection">
                  <div className="sheet-subsection-title">Recovery Codes</div>
                  <div className="sheet-recovery-grid">
                    {entry.recoveryCodes.map((rc) => (
                      <div
                        key={rc.id}
                        className={`sheet-recovery-item${rc.used ? ' used' : ''}`}
                      >
                        <span className="sheet-checkbox" aria-hidden="true">
                          {rc.used ? '✓' : ' '}
                        </span>
                        <code>{rc.code}</code>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {entry.notes && (
                <div className="sheet-subsection">
                  <div className="sheet-subsection-title">Notes</div>
                  <p className="sheet-notes">{entry.notes}</p>
                </div>
              )}
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}
