import { useEffect, useState, type FormEvent } from 'react';
import {
  CUSTOM_COLOR_PALETTE,
  isValidHexColor,
  resolveAccountBadgeColor,
} from '../../core/brand-icons';
import { extractHostname } from '../../core/domain-match';
import {
  resolveFaviconForAccount,
  type FaviconCacheMap,
} from '../../core/favicon-cache';
import type { Account } from '../../core/types';
import { AccountAvatar } from '../../shared/AccountAvatar';
import { getIssuerColor } from '../../shared/avatar';
import { ModalDialog } from '../../shared/ModalDialog';

interface EditAccountModalProps {
  account: Account | null;
  faviconCache?: FaviconCacheMap;
  existingFolders: string[];
  onClose: () => void;
  onSave: (updated: Account) => Promise<void>;
}

export function EditAccountModal({
  account,
  faviconCache,
  existingFolders,
  onClose,
  onSave,
}: EditAccountModalProps) {
  const [issuer, setIssuer] = useState('');
  const [label, setLabel] = useState('');
  const [folder, setFolder] = useState('');
  const [domainsText, setDomainsText] = useState('');
  const [strictDomainLock, setStrictDomainLock] = useState(false);
  const [autoSubmit, setAutoSubmit] = useState<'inherit' | 'always' | 'never'>('inherit');
  const [defaultDomainsText, setDefaultDomainsText] = useState('');
  const [notes, setNotes] = useState('');
  const [color, setColor] = useState('');

  useEffect(() => {
    if (account) {
      setIssuer(account.issuer);
      setLabel(account.label);
      setFolder(account.folder);
      setDomainsText(account.domains.join(', '));
      setStrictDomainLock(Boolean(account.strictDomainLock));
      setAutoSubmit(
        account.autoSubmit === true
          ? 'always'
          : account.autoSubmit === false
            ? 'never'
            : 'inherit',
      );
      setDefaultDomainsText((account.defaultForDomains ?? []).join(', '));
      setNotes(account.notes ?? '');
      setColor(isValidHexColor(account.color) ? account.color.trim().toLowerCase() : '');
    }
  }, [account]);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!account) return;
    const domains = domainsText
      .split(/[,\n]/)
      .map((d) => extractHostname(d) ?? d.trim().toLowerCase())
      .filter(Boolean);

    const defaultForDomains = defaultDomainsText
      .split(/[,\n]/)
      .map((d) => extractHostname(d) ?? d.trim().toLowerCase())
      .filter(Boolean);

    const normalizedColor = isValidHexColor(color) ? color.trim().toLowerCase() : undefined;

    await onSave({
      ...account,
      issuer: issuer.trim() || account.issuer,
      label: label.trim() || account.label,
      folder: folder.trim(),
      domains: Array.from(new Set(domains)),
      strictDomainLock: strictDomainLock ? true : undefined,
      autoSubmit: autoSubmit === 'always' ? true : autoSubmit === 'never' ? false : undefined,
      defaultForDomains:
        defaultForDomains.length > 0 ? Array.from(new Set(defaultForDomains)) : undefined,
      notes: notes.trim() || undefined,
      color: normalizedColor,
    });
    onClose();
  }

  const previewDomains = domainsText
    .split(/[,\n]/)
    .map((d) => extractHostname(d) ?? d.trim().toLowerCase())
    .filter(Boolean);

  const previewAccount = account
    ? {
        issuer: issuer.trim() || account.issuer,
        domains: previewDomains,
        type: account.type,
        color: isValidHexColor(color) ? color.trim().toLowerCase() : undefined,
      }
    : null;
  const resolvedPreviewColor = previewAccount
    ? resolveAccountBadgeColor(previewAccount, getIssuerColor)
    : '#4f46e5';
  const previewFaviconUrl = previewAccount
    ? resolveFaviconForAccount(previewAccount, faviconCache)
    : null;

  return (
    <ModalDialog
      open={Boolean(account)}
      title="Edit Account"
      onClose={onClose}
      width={326}
    >
      {account && (
        <form onSubmit={(e) => void handleSubmit(e)}>
          <div className="field">
            <label htmlFor="edit-issuer">Service / Issuer</label>
            <input
              id="edit-issuer"
              className="input"
              value={issuer}
              onChange={(e) => setIssuer(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="edit-label">Account / Email</label>
            <input
              id="edit-label"
              className="input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="edit-folder">Folder</label>
            <input
              id="edit-folder"
              className="input"
              list="edit-folders-list"
              placeholder="e.g. Work, Finance"
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            />
            <datalist id="edit-folders-list">
              {existingFolders.map((f) => (
                <option key={f} value={f} />
              ))}
            </datalist>
          </div>
          <div className="field">
            <label htmlFor="edit-domains">Associated Domains (comma-separated)</label>
            <input
              id="edit-domains"
              className="input"
              placeholder="github.com, gist.github.com"
              value={domainsText}
              onChange={(e) => setDomainsText(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="edit-default-domains">Default for Domains (Alt+Shift+A)</label>
            <input
              id="edit-default-domains"
              className="input"
              placeholder="e.g. github.com (primary account when multiple match)"
              value={defaultDomainsText}
              onChange={(e) => setDefaultDomainsText(e.target.value)}
            />
          </div>
          <label className="edit-check-row" htmlFor="edit-strict-domain-lock">
            <input
              id="edit-strict-domain-lock"
              type="checkbox"
              checked={strictDomainLock}
              onChange={(e) => setStrictDomainLock(e.target.checked)}
            />
            <span>
              <strong>Strict Domain Lock</strong>
              <small>Block Fill and Alt+Shift+A on unmatched domains</small>
            </span>
          </label>
          <div className="field">
            <label htmlFor="edit-auto-submit">Auto-Submit After Autofill</label>
            <select
              id="edit-auto-submit"
              className="select"
              value={autoSubmit}
              onChange={(e) =>
                setAutoSubmit(e.target.value as 'inherit' | 'always' | 'never')
              }
            >
              <option value="inherit">Use global setting</option>
              <option value="always">Always auto-submit</option>
              <option value="never">Never auto-submit</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="edit-color-custom">Badge Color</label>
            <div className="color-picker-row">
              {previewAccount && (
                <AccountAvatar
                  account={previewAccount}
                  faviconUrl={previewFaviconUrl}
                  size={30}
                />
              )}
              <button
                type="button"
                className={`color-auto-btn${color === '' ? ' active' : ''}`}
                aria-pressed={color === ''}
                onClick={() => setColor('')}
              >
                Auto
              </button>
              <div className="color-swatches" role="group" aria-label="Preset badge colors">
                {CUSTOM_COLOR_PALETTE.map((hex) => {
                  const active = color.toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      className={`color-swatch${active ? ' active' : ''}`}
                      style={{ backgroundColor: hex }}
                      title={hex}
                      aria-label={`Set badge color ${hex}`}
                      aria-pressed={active}
                      onClick={() => setColor(hex)}
                    />
                  );
                })}
              </div>
              <input
                id="edit-color-custom"
                type="color"
                className="color-native-input"
                title="Pick custom color"
                aria-label="Custom badge color"
                value={resolvedPreviewColor}
                onChange={(e) => setColor(e.target.value.toLowerCase())}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="edit-notes">Notes (optional)</label>
            <textarea
              id="edit-notes"
              className="textarea"
              style={{ minHeight: 54, fontFamily: 'var(--font-sans)' }}
              placeholder="Optional recovery hints or account notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button type="button" className="btn" style={{ flex: 1 }} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
              Save Changes
            </button>
          </div>
        </form>
      )}
    </ModalDialog>
  );
}
