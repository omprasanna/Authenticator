import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  appendRecoveryCodes,
  appendRecoveryCodesFromFile,
  getRecoveryCodeStats,
  maskRecoveryCode,
} from '../../core/recovery-codes';
import type { Account } from '../../core/types';
import { scheduleClipboardAutoClear } from '../../shared/clipboard';
import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  TrashIcon,
  UploadIcon,
} from '../../shared/Icons';
import { ModalDialog } from '../../shared/ModalDialog';

interface RecoveryCodesModalProps {
  account: Account | null;
  encrypted: boolean;
  privacyMode: boolean;
  clipboardClearSeconds: number;
  onClose: () => void;
  onUpdateAccount: (
    accountId: string,
    updater: (latest: Account) => Account,
  ) => Promise<void>;
  onTouchActivity?: () => Promise<void>;
}

export function RecoveryCodesModal({
  account,
  encrypted,
  privacyMode,
  clipboardClearSeconds,
  onClose,
  onUpdateAccount,
  onTouchActivity,
}: RecoveryCodesModalProps) {
  const [bulkInput, setBulkInput] = useState('');
  const [notesDraft, setNotesDraft] = useState('');
  const [revealed, setRevealed] = useState(!privacyMode);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [addFeedback, setAddFeedback] = useState<string | null>(null);
  const [listFeedback, setListFeedback] = useState<string | null>(null);
  const [notesFeedback, setNotesFeedback] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNotesDraft(account?.notes ?? '');
    setBulkInput('');
    setAddFeedback(null);
    setListFeedback(null);
    setNotesFeedback(null);
    setCopiedId(null);
    setDragActive(false);
  }, [account?.id]);

  useEffect(() => {
    setRevealed(!privacyMode);
  }, [account?.id, privacyMode]);

  const codes = account?.recoveryCodes ?? [];
  const stats = getRecoveryCodeStats(codes);
  const hasSavedNotes = Boolean(account?.notes?.trim());
  const notesHidden = Boolean(privacyMode && !revealed && hasSavedNotes);
  const showEyeToggle = stats.total > 0 || Boolean(privacyMode && hasSavedNotes);
  const notesChanged = account ? notesDraft.trim() !== (account.notes ?? '').trim() : false;

  async function copyText(id: string, value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      void scheduleClipboardAutoClear(clipboardClearSeconds);
      await onTouchActivity?.();
      setListFeedback(null);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 1500);
    } catch {
      setListFeedback('Clipboard copy failed');
    }
  }

  async function handleToggleUsed(codeId: string): Promise<void> {
    if (!account) return;
    setListFeedback(null);
    await onUpdateAccount(account.id, (latest) => {
      const latestCodes = latest.recoveryCodes ?? [];
      const nextCodes = latestCodes.map((item) => {
        if (item.id !== codeId) return item;
        const nextUsed = !item.used;
        return {
          ...item,
          used: nextUsed,
          usedAt: nextUsed ? Date.now() : undefined,
        };
      });
      return {
        ...latest,
        recoveryCodes: nextCodes.length > 0 ? nextCodes : undefined,
      };
    });
  }

  async function handleDeleteCode(codeId: string): Promise<void> {
    if (!account) return;
    setListFeedback(null);
    await onUpdateAccount(account.id, (latest) => {
      const latestCodes = latest.recoveryCodes ?? [];
      const nextCodes = latestCodes.filter((item) => item.id !== codeId);
      return {
        ...latest,
        recoveryCodes: nextCodes.length > 0 ? nextCodes : undefined,
      };
    });
  }

  async function handleRemoveUsed(): Promise<void> {
    if (!account) return;
    let removedCount = 0;
    await onUpdateAccount(account.id, (latest) => {
      const latestCodes = latest.recoveryCodes ?? [];
      const nextCodes = latestCodes.filter((item) => !item.used);
      removedCount = latestCodes.length - nextCodes.length;
      if (removedCount === 0) return latest;
      return {
        ...latest,
        recoveryCodes: nextCodes.length > 0 ? nextCodes : undefined,
      };
    });
    if (removedCount > 0) {
      setListFeedback(`Removed ${removedCount} used code${removedCount === 1 ? '' : 's'}`);
    }
  }

  async function handleAddCodes(e: FormEvent): Promise<void> {
    e.preventDefault();
    if (!account || !bulkInput.trim()) return;
    let addedCount = 0;
    let skippedDuplicates = 0;
    await onUpdateAccount(account.id, (latest) => {
      const result = appendRecoveryCodes(latest.recoveryCodes ?? [], bulkInput);
      addedCount = result.addedCount;
      skippedDuplicates = result.skippedDuplicates;
      if (addedCount === 0) return latest;
      return {
        ...latest,
        recoveryCodes: result.next,
      };
    });
    if (addedCount === 0) {
      setAddFeedback(
        skippedDuplicates > 0
          ? 'All pasted codes already exist'
          : 'No valid codes found to add',
      );
      return;
    }
    setBulkInput('');
    setListFeedback(null);
    setAddFeedback(
      skippedDuplicates > 0
        ? `Added ${addedCount} code${addedCount === 1 ? '' : 's'} (${skippedDuplicates} duplicate${skippedDuplicates === 1 ? '' : 's'} skipped)`
        : `Added ${addedCount} code${addedCount === 1 ? '' : 's'}`,
    );
  }

  async function handleSaveNotes(): Promise<void> {
    if (!account) return;
    const trimmed = notesDraft.trim();
    await onUpdateAccount(account.id, (latest) => ({
      ...latest,
      notes: trimmed || undefined,
    }));
    setNotesFeedback('Saved notes');
  }

  async function handleImportTxtFile(file: File): Promise<void> {
    if (!account) return;
    const isTxt =
      file.name.toLowerCase().endsWith('.txt') ||
      file.type === 'text/plain' ||
      file.type === '';
    if (!isTxt) {
      setAddFeedback('Please select a .txt recovery codes file');
      return;
    }
    if (file.size > 512 * 1024) {
      setAddFeedback('File is too large for recovery codes (max 512 KB)');
      return;
    }

    let text: string;
    try {
      text = await file.text();
    } catch {
      setAddFeedback(`Could not read ${file.name}`);
      return;
    }

    let addedCount = 0;
    let skippedDuplicates = 0;
    await onUpdateAccount(account.id, (latest) => {
      const result = appendRecoveryCodesFromFile(latest.recoveryCodes ?? [], text);
      addedCount = result.addedCount;
      skippedDuplicates = result.skippedDuplicates;
      if (addedCount === 0) return latest;
      return {
        ...latest,
        recoveryCodes: result.next,
      };
    });

    if (addedCount === 0 && skippedDuplicates > 0) {
      setAddFeedback(`All codes in ${file.name} already exist`);
      return;
    }
    if (addedCount === 0) {
      setAddFeedback(`No recovery codes found in ${file.name}`);
      return;
    }
    setListFeedback(null);
    setAddFeedback(
      `Imported ${addedCount} code${addedCount === 1 ? '' : 's'} from ${file.name}${
        skippedDuplicates > 0
          ? ` (${skippedDuplicates} duplicate${skippedDuplicates === 1 ? '' : 's'} skipped)`
          : ''
      }`,
    );
  }

  function handleDrop(e: DragEvent<HTMLDivElement>): void {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleImportTxtFile(file);
    }
  }

  return (
    <ModalDialog
      open={Boolean(account)}
      title={account ? `Recovery — ${account.issuer}` : 'Recovery Codes'}
      onClose={onClose}
      width={340}
    >
      {account && (
        <div>
          <div className="recovery-header-bar">
            <div className="recovery-meta">
              <div className="account-label" title={account.label}>
                {account.label}
              </div>
              {stats.total > 0 ? (
                <span
                  className={`recovery-badge${stats.unused === 0 ? ' warning' : ''}`}
                >
                  {stats.unused === 0
                    ? '0 left — regenerate on site'
                    : `${stats.unused} / ${stats.total} unused`}
                </span>
              ) : (
                <span className="recovery-badge muted">No recovery codes saved</span>
              )}
            </div>

            {showEyeToggle && (
              <div className="recovery-header-actions">
                <button
                  type="button"
                  className={`btn-icon${revealed ? ' active' : ''}`}
                  title={revealed ? 'Hide recovery details' : 'Show recovery details'}
                  aria-label={revealed ? 'Hide recovery details' : 'Show recovery details'}
                  aria-pressed={revealed}
                  onClick={() => setRevealed((prev) => !prev)}
                >
                  {revealed ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
                </button>
                {stats.total > 0 && (
                  <button
                    type="button"
                    className="btn recovery-mini-btn"
                    disabled={stats.unused === 0}
                    title="Copy all unused recovery codes"
                    onClick={() => {
                      const unused = codes
                        .filter((c) => !c.used)
                        .map((c) => c.code)
                        .join('\n');
                      if (unused) void copyText('ALL', unused);
                    }}
                  >
                    {copiedId === 'ALL' ? (
                      <>
                        <CheckIcon size={12} /> Copied
                      </>
                    ) : (
                      <>
                        <CopyIcon size={12} /> Copy Unused
                      </>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          {codes.length > 0 && (
            <>
              <ul className="recovery-list" aria-label="Saved recovery codes">
                {codes.map((item) => (
                  <li
                    key={item.id}
                    className={`recovery-item${item.used ? ' used' : ''}`}
                  >
                    <input
                      type="checkbox"
                      checked={item.used}
                      aria-label={
                        revealed
                          ? `Mark ${item.code} as ${item.used ? 'unused' : 'used'}`
                          : `Mark recovery code as ${item.used ? 'unused' : 'used'}`
                      }
                      onChange={() => void handleToggleUsed(item.id)}
                    />
                    <button
                      type="button"
                      className="recovery-code-btn"
                      title={
                        revealed
                          ? 'Click to copy recovery code'
                          : 'Click to copy hidden recovery code'
                      }
                      aria-label={
                        revealed
                          ? `Copy recovery code ${item.code}`
                          : 'Copy hidden recovery code'
                      }
                      onClick={() => void copyText(item.id, item.code)}
                    >
                      <span className="recovery-code-text">
                        {revealed ? item.code : maskRecoveryCode(item.code)}
                      </span>
                      {copiedId === item.id && (
                        <span className="copied-pill">
                          <CheckIcon size={11} /> Copied
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="btn-icon recovery-del-btn"
                      title="Delete recovery code"
                      aria-label="Delete recovery code"
                      onClick={() => void handleDeleteCode(item.id)}
                    >
                      <TrashIcon size={12} />
                    </button>
                  </li>
                ))}
              </ul>

              {(stats.used > 0 || listFeedback) && (
                <div className="recovery-prune-row">
                  {listFeedback && (
                    <span className="recovery-hint" role="status">
                      {listFeedback}
                    </span>
                  )}
                  {stats.used > 0 && (
                    <button
                      type="button"
                      className="footer-link"
                      onClick={() => void handleRemoveUsed()}
                    >
                      Remove Used ({stats.used})
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {codes.length === 0 && listFeedback && (
            <div className="recovery-hint" role="status" style={{ marginBottom: 6 }}>
              {listFeedback}
            </div>
          )}

          <form
            className="recovery-section-divider"
            onSubmit={(e) => void handleAddCodes(e)}
          >
            <div
              className="field"
              style={{ marginBottom: 6 }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDragActive(false);
                }
              }}
              onDrop={handleDrop}
            >
              <label htmlFor="recovery-bulk-input">Add Recovery Codes</label>
              <textarea
                id="recovery-bulk-input"
                className={`textarea${dragActive ? ' recovery-drop-active' : ''}`}
                style={{ minHeight: 58 }}
                placeholder="Paste recovery codes or drop a .txt file here"
                value={bulkInput}
                onChange={(e) => {
                  setBulkInput(e.target.value);
                  if (addFeedback) setAddFeedback(null);
                }}
              />
            </div>
            <div className="recovery-actions-row">
              <button
                type="submit"
                className="btn btn-primary"
                style={{ padding: '5px 10px', fontSize: 12 }}
                disabled={!bulkInput.trim()}
              >
                Add Codes
              </button>
              <button
                type="button"
                className="btn recovery-mini-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon size={12} /> Import .txt
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,text/plain"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportTxtFile(file);
                  e.target.value = '';
                }}
              />
              {addFeedback && (
                <span className="recovery-hint" role="status">
                  {addFeedback}
                </span>
              )}
            </div>
          </form>

          <div className="recovery-section-divider">
            <div className="field" style={{ marginBottom: 6 }}>
              <label htmlFor="recovery-notes-input">Account Notes</label>
              {notesHidden ? (
                <div className="recovery-notes-hidden">
                  <span className="recovery-hint">Notes hidden in Privacy Mode</span>
                  <button
                    type="button"
                    className="btn recovery-mini-btn"
                    onClick={() => setRevealed(true)}
                  >
                    Reveal
                  </button>
                </div>
              ) : (
                <textarea
                  id="recovery-notes-input"
                  className="textarea"
                  style={{ minHeight: 54, fontFamily: 'var(--font-sans)' }}
                  placeholder="Optional recovery hints or backup info"
                  value={notesDraft}
                  onChange={(e) => {
                    setNotesDraft(e.target.value);
                    if (notesFeedback) setNotesFeedback(null);
                  }}
                />
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span className="recovery-hint" role={notesFeedback ? 'status' : undefined}>
                {notesFeedback
                  ? notesFeedback
                  : encrypted
                    ? '🔒 Encrypted in your vault'
                    : 'Stored locally — enable encryption in Settings to encrypt'}
              </span>
              {!notesHidden && (
                <button
                  type="button"
                  className="btn"
                  style={{ padding: '5px 10px', fontSize: 12, flexShrink: 0 }}
                  disabled={!notesChanged}
                  onClick={() => void handleSaveNotes()}
                >
                  Save Notes
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
