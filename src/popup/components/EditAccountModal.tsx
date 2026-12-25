import { useEffect, useState, type FormEvent } from 'react';
import { extractHostname } from '../../core/domain-match';
import type { Account } from '../../core/types';
import { ModalDialog } from '../../shared/ModalDialog';

interface EditAccountModalProps {
  account: Account | null;
  existingFolders: string[];
  onClose: () => void;
  onSave: (updated: Account) => Promise<void>;
}

export function EditAccountModal({
  account,
  existingFolders,
  onClose,
  onSave,
}: EditAccountModalProps) {
  const [issuer, setIssuer] = useState('');
  const [label, setLabel] = useState('');
  const [folder, setFolder] = useState('');
  const [domainsText, setDomainsText] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (account) {
      setIssuer(account.issuer);
      setLabel(account.label);
      setFolder(account.folder);
      setDomainsText(account.domains.join(', '));
      setNotes(account.notes ?? '');
    }
  }, [account]);

  async function handleSubmit(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!account) return;
    const domains = domainsText
      .split(/[,\n]/)
      .map((d) => extractHostname(d) ?? d.trim().toLowerCase())
      .filter(Boolean);

    await onSave({
      ...account,
      issuer: issuer.trim() || account.issuer,
      label: label.trim() || account.label,
      folder: folder.trim(),
      domains: Array.from(new Set(domains)),
      notes: notes.trim() || undefined,
    });
    onClose();
  }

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
