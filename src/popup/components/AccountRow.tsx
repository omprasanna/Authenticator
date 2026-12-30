import { useEffect, useState } from 'react';
import { formatMaskedOtpDisplay, formatOtpDisplay, type GeneratedCodeInfo } from '../../core/otp';
import { getRecoveryCodeStats } from '../../core/recovery-codes';
import type { Account, LanguagePreference } from '../../core/types';
import { AccountAvatar } from '../../shared/AccountAvatar';
import { t } from '../../shared/i18n';
import {
  BoltIcon,
  CheckIcon,
  EditIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  MoreVerticalIcon,
  PinIcon,
  QrIcon,
  RefreshIcon,
  StarIcon,
  TrashIcon,
} from '../../shared/Icons';

interface AccountRowProps {
  account: Account;
  codeInfo?: GeneratedCodeInfo;
  faviconUrl?: string | null;
  matched?: boolean;
  isDefaultDomain?: boolean;
  selected?: boolean;
  shortcutNumber?: number;
  copied: boolean;
  showNextCode: boolean;
  privacyMode?: boolean;
  revealed?: boolean;
  compact?: boolean;
  language?: LanguagePreference;
  canAutofill: boolean;
  autofillBlocked?: boolean;
  autofillBlockedTitle?: string;
  draggable?: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onCopy: (account: Account, code: string) => void;
  onAutofill: (account: Account, code: string) => void;
  onAutofillNext?: (account: Account) => void;
  onSetDefaultDomain?: (account: Account) => void;
  onToggleReveal?: (accountId: string) => void;
  onTogglePin: (account: Account) => void;
  onOpenRecovery: (account: Account) => void;
  onIncrementHotp: (account: Account) => void;
  onShowQr: (account: Account) => void;
  onEdit: (account: Account) => void;
  onDelete: (account: Account) => void;
  onDragStart?: (id: string) => void;
  onDragOver?: (id: string) => void;
  onDrop?: (id: string) => void;
  onDragEnd?: () => void;
}

export function AccountRow({
  account,
  codeInfo,
  faviconUrl,
  matched = false,
  isDefaultDomain = false,
  selected = false,
  shortcutNumber,
  copied,
  showNextCode,
  privacyMode = false,
  revealed = false,
  compact = false,
  language = 'auto',
  canAutofill,
  autofillBlocked = false,
  autofillBlockedTitle,
  draggable = false,
  isDragging = false,
  isDragOver = false,
  onCopy,
  onAutofill,
  onAutofillNext,
  onSetDefaultDomain,
  onToggleReveal,
  onTogglePin,
  onOpenRecovery,
  onIncrementHotp,
  onShowQr,
  onEdit,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: AccountRowProps) {
  const [actionsOpen, setActionsOpen] = useState(false);

  useEffect(() => {
    if (!compact) setActionsOpen(false);
  }, [compact]);

  const code = codeInfo?.code ?? '------';
  const formatted = formatOtpDisplay(code, account.type);
  const isMasked = Boolean(privacyMode && !revealed && code !== 'ERROR');
  const displayCode = isMasked ? formatMaskedOtpDisplay(code, account.type) : formatted;
  const displayNextCode =
    !isMasked && codeInfo?.nextCode
      ? formatOtpDisplay(codeInfo.nextCode, account.type)
      : null;
  const remaining = codeInfo?.remainingSeconds ?? 30;
  const progress = codeInfo?.progress ?? 1;

  const isUrgent = account.type !== 'hotp' && remaining <= 5;
  const isWarning = account.type !== 'hotp' && remaining > 5 && remaining <= 10;
  const isExpiringSoon = account.type !== 'hotp' && remaining < 3 && Boolean(codeInfo?.nextCode);

  const radius = 10;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);
  const ringColor = isUrgent
    ? 'var(--danger)'
    : isWarning
      ? 'var(--warning)'
      : 'var(--accent-solid)';

  const recoveryStats = getRecoveryCodeStats(account.recoveryCodes);
  const hasNotes = Boolean(account.notes?.trim());
  const recoveryTitle =
    recoveryStats.total > 0
      ? `Recovery codes (${recoveryStats.unused}/${recoveryStats.total} unused)${hasNotes ? ' & notes' : ''}`
      : hasNotes
        ? 'Recovery codes & notes (has notes)'
        : 'Add recovery codes & notes';
  const recoveryColorStyle =
    recoveryStats.total > 0 && recoveryStats.unused === 0
      ? { color: 'var(--warning)' }
      : recoveryStats.total > 0 || hasNotes
        ? { color: 'var(--accent)' }
        : undefined;

  const toolButtons = (
    <>
      {matched && onSetDefaultDomain && (
        <button
          type="button"
          className={`btn-icon${isDefaultDomain ? ' active' : ''}`}
          title={
            isDefaultDomain
              ? 'Default account for this domain'
              : 'Set as primary/default account for this domain (Alt+Shift+A)'
          }
          aria-label={
            isDefaultDomain
              ? 'Default account for this domain'
              : 'Set as default account for this domain'
          }
          onClick={() => {
            setActionsOpen(false);
            onSetDefaultDomain(account);
          }}
          style={isDefaultDomain ? { color: 'var(--accent)' } : undefined}
        >
          <StarIcon size={13} filled={isDefaultDomain} />
        </button>
      )}
      <button
        type="button"
        className="btn-icon"
        title={t(account.pinned ? 'unpinAccount' : 'pinAccount', undefined, language)}
        aria-label={t(account.pinned ? 'unpinAccount' : 'pinAccount', undefined, language)}
        onClick={() => onTogglePin(account)}
        style={account.pinned ? { color: 'var(--accent)' } : undefined}
      >
        <PinIcon size={13} />
      </button>
      <button
        type="button"
        className="btn-icon"
        title={recoveryTitle}
        aria-label={recoveryTitle}
        onClick={() => {
          setActionsOpen(false);
          onOpenRecovery(account);
        }}
        style={recoveryColorStyle}
      >
        <KeyIcon size={13} />
      </button>
      <button
        type="button"
        className="btn-icon"
        title={t('showQr', undefined, language)}
        aria-label={t('showQr', undefined, language)}
        onClick={() => {
          setActionsOpen(false);
          onShowQr(account);
        }}
      >
        <QrIcon size={13} />
      </button>
      <button
        type="button"
        className="btn-icon"
        title={t('editAccount', undefined, language)}
        aria-label={t('editAccount', undefined, language)}
        onClick={() => {
          setActionsOpen(false);
          onEdit(account);
        }}
      >
        <EditIcon size={13} />
      </button>
      <button
        type="button"
        className="btn-icon"
        title={t('deleteAccount', undefined, language)}
        aria-label={t('deleteAccount', undefined, language)}
        onClick={() => {
          setActionsOpen(false);
          onDelete(account);
        }}
      >
        <TrashIcon size={13} />
      </button>
    </>
  );

  const compactRadius = 8;
  const compactCircumference = 2 * Math.PI * compactRadius;
  const compactStrokeDashoffset = compactCircumference * (1 - progress);

  return (
    <div
      className={`account-row${compact ? ' compact' : ''}${matched ? ' matched' : ''}${selected ? ' selected' : ''}${isDragging ? ' dragging' : ''}${isDragOver ? ' drag-over' : ''}`}
      data-selected={selected ? 'true' : undefined}
      draggable={draggable}
      onDragStart={() => onDragStart?.(account.id)}
      onDragOver={(e) => {
        if (!draggable) return;
        e.preventDefault();
        onDragOver?.(account.id);
      }}
      onDrop={(e) => {
        if (!draggable) return;
        e.preventDefault();
        onDrop?.(account.id);
      }}
      onDragEnd={() => onDragEnd?.()}
    >
      {compact ? (
        <>
          <div className="compact-main">
            {shortcutNumber !== undefined && (
              <kbd
                className="shortcut-kbd compact-kbd"
                aria-hidden="true"
                title={`Press ${shortcutNumber} to copy`}
              >
                {shortcutNumber}
              </kbd>
            )}
            <AccountAvatar account={account} faviconUrl={faviconUrl} size={22} />

            <div className="account-meta">
              <div className="issuer-line">
                <span className="issuer-name" title={account.issuer}>
                  {account.issuer}
                </span>
                {account.pinned && <PinIcon size={10} className="compact-pin-mark" />}
                {isDefaultDomain && (
                  <span
                    className="type-tag default-tag"
                    title="Default account for this domain"
                    style={{ fontSize: 9, padding: '1px 4px', backgroundColor: 'var(--accent)', color: '#fff' }}
                  >
                    DEFAULT
                  </span>
                )}
              </div>
              <div className="account-label" title={account.label}>
                {account.label}
              </div>
            </div>

            <div className="compact-right">
              <button
                type="button"
                className="code-btn compact-code-btn"
                title={
                  isMasked
                    ? 'Click to copy hidden code'
                    : showNextCode && isUrgent && displayNextCode
                      ? `Click to copy (Next: ${displayNextCode})`
                      : 'Click to copy code'
                }
                aria-label={
                  isMasked
                    ? `Copy hidden ${account.issuer} code`
                    : `Copy ${account.issuer} code`
                }
                onClick={() => onCopy(account, code)}
              >
                {copied ? (
                  <span className="copied-pill compact-copied">
                    <CheckIcon size={11} /> {t('copiedLabel', undefined, language)}
                  </span>
                ) : (
                  <span
                    className={`otp-digits compact-digits${isMasked ? ' masked' : ''}${isUrgent ? ' urgent' : isWarning ? ' warning' : ''}`}
                  >
                    {displayCode}
                  </span>
                )}
              </button>

              {privacyMode && code !== 'ERROR' && (
                <button
                  type="button"
                  className={`btn-icon compact-icon-btn${revealed ? ' active' : ''}`}
                  title={revealed ? 'Hide code' : 'Reveal code'}
                  aria-label={
                    revealed
                      ? `Hide ${account.issuer} code`
                      : `Reveal ${account.issuer} code`
                  }
                  aria-pressed={revealed}
                  onClick={() => onToggleReveal?.(account.id)}
                >
                  {revealed ? <EyeOffIcon size={12} /> : <EyeIcon size={12} />}
                </button>
              )}

              {canAutofill && (
                <>
                  {isExpiringSoon && (
                    <button
                      type="button"
                      className={`autofill-btn compact-fill-btn${autofillBlocked ? ' blocked' : ' primary'}`}
                      disabled={autofillBlocked}
                      title={
                        autofillBlocked
                          ? autofillBlockedTitle || 'Blocked by Strict Domain-Lock'
                          : 'Current code expiring (< 3s). Fill next code'
                      }
                      aria-label={`Fill next ${account.issuer} code`}
                      onClick={() =>
                        onAutofillNext
                          ? onAutofillNext(account)
                          : onAutofill(account, codeInfo!.nextCode!)
                      }
                    >
                      <BoltIcon size={11} /> Next
                    </button>
                  )}
                  <button
                    type="button"
                    className={`autofill-btn compact-fill-btn${matched && !autofillBlocked && !isExpiringSoon ? ' primary' : ''}${autofillBlocked ? ' blocked' : ''}`}
                    disabled={autofillBlocked}
                    title={
                      autofillBlocked
                        ? autofillBlockedTitle || 'Blocked by Strict Domain-Lock'
                        : 'Fill code into current webpage (Shift+Enter or Alt+Shift+A)'
                    }
                    aria-label={`Fill ${account.issuer} code`}
                    onClick={() => onAutofill(account, code)}
                  >
                    <BoltIcon size={11} />
                  </button>
                </>
              )}

              {account.type === 'hotp' ? (
                <button
                  type="button"
                  className="btn-icon compact-icon-btn"
                  title="Generate next HOTP code"
                  aria-label="Generate next HOTP code"
                  onClick={() => onIncrementHotp(account)}
                >
                  <RefreshIcon size={12} />
                </button>
              ) : (
                <div className="ring-wrap compact-ring" title={`${remaining}s remaining`}>
                  <svg className="ring-svg" width="20" height="20" viewBox="0 0 20 20">
                    <circle
                      cx="10"
                      cy="10"
                      r={compactRadius}
                      fill="none"
                      stroke="var(--border-subtle)"
                      strokeWidth="2"
                    />
                    <circle
                      cx="10"
                      cy="10"
                      r={compactRadius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="2"
                      strokeDasharray={compactCircumference}
                      strokeDashoffset={compactStrokeDashoffset}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="ring-text">{remaining}</span>
                </div>
              )}

              <button
                type="button"
                className={`btn-icon compact-icon-btn${actionsOpen ? ' active' : ''}`}
                title={t(actionsOpen ? 'hideActions' : 'accountActions', undefined, language)}
                aria-label={t(actionsOpen ? 'hideActions' : 'accountActions', undefined, language)}
                aria-expanded={actionsOpen}
                onClick={() => setActionsOpen((prev) => !prev)}
              >
                <MoreVerticalIcon size={13} />
              </button>
            </div>
          </div>

          {actionsOpen && (
            <div className="compact-drawer">
              <div className="compact-drawer-meta">
                {account.type !== 'totp' && (
                  <span className="type-tag">{account.type}</span>
                )}
                {account.strictDomainLock && (
                  <span
                    className="type-tag"
                    title="Strict Domain-Lock enabled for this account"
                  >
                    LOCK
                  </span>
                )}
                {account.folder && (
                  <span className="type-tag folder-tag" title={account.folder}>
                    {account.folder}
                  </span>
                )}
                {recoveryStats.total > 0 && (
                  <span
                    className={`type-tag${recoveryStats.unused === 0 ? ' warn-tag' : ''}`}
                    title={`${recoveryStats.unused} of ${recoveryStats.total} recovery codes unused`}
                  >
                    {recoveryStats.unused}/{recoveryStats.total}
                  </span>
                )}
                {showNextCode && isUrgent && displayNextCode && (
                  <span className="next-code-hint">{t('nextCodeLabel', displayNextCode, language)}</span>
                )}
              </div>
              <div className="row-tools compact-drawer-tools">{toolButtons}</div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="row-top">
            <AccountAvatar account={account} faviconUrl={faviconUrl} />

            <div className="account-meta">
              <div className="issuer-line">
                <span className="issuer-name" title={account.issuer}>
                  {account.issuer}
                </span>
                {account.type !== 'totp' && (
                  <span className="type-tag">{account.type}</span>
                )}
                {account.strictDomainLock && (
                  <span
                    className="type-tag"
                    title="Strict Domain-Lock enabled for this account"
                  >
                    LOCK
                  </span>
                )}
                {isDefaultDomain && (
                  <span
                    className="type-tag default-tag"
                    title="Default account for this domain (Alt+Shift+A)"
                    style={{ backgroundColor: 'var(--accent)', color: '#fff' }}
                  >
                    DEFAULT
                  </span>
                )}
                {account.folder && (
                  <span className="type-tag folder-tag" title={account.folder}>
                    {account.folder}
                  </span>
                )}
                {recoveryStats.total > 0 && (
                  <span
                    className={`type-tag${recoveryStats.unused === 0 ? ' warn-tag' : ''}`}
                    title={`${recoveryStats.unused} of ${recoveryStats.total} recovery codes unused`}
                  >
                    {recoveryStats.unused}/{recoveryStats.total}
                  </span>
                )}
              </div>
              <div className="account-label" title={account.label}>
                {account.label}
              </div>
            </div>

            <div className="row-tools">{toolButtons}</div>
          </div>

          <div className="row-bottom">
            {shortcutNumber !== undefined && (
              <kbd className="shortcut-kbd" aria-hidden="true" title={`Press ${shortcutNumber} to copy`}>
                {shortcutNumber}
              </kbd>
            )}
            <button
              type="button"
              className="code-btn"
              title={isMasked ? 'Click to copy hidden code' : 'Click to copy code'}
              aria-label={
                isMasked
                  ? `Copy hidden ${account.issuer} code`
                  : `Copy ${account.issuer} code`
              }
              onClick={() => onCopy(account, code)}
            >
              <span
                className={`otp-digits${isMasked ? ' masked' : ''}${isUrgent ? ' urgent' : isWarning ? ' warning' : ''}`}
              >
                {displayCode}
              </span>
              {copied ? (
                <span className="copied-pill">
                  <CheckIcon size={12} /> {t('copiedLabel', undefined, language)}
                </span>
              ) : showNextCode && isUrgent && displayNextCode ? (
                <span className="next-code-hint">
                  {t('nextCodeLabel', displayNextCode, language)}
                </span>
              ) : null}
            </button>

            <div className="code-actions">
              {privacyMode && code !== 'ERROR' && (
                <button
                  type="button"
                  className={`btn-icon reveal-btn${revealed ? ' active' : ''}`}
                  title={revealed ? 'Hide code' : 'Reveal code'}
                  aria-label={
                    revealed
                      ? `Hide ${account.issuer} code`
                      : `Reveal ${account.issuer} code`
                  }
                  aria-pressed={revealed}
                  onClick={() => onToggleReveal?.(account.id)}
                >
                  {revealed ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
                </button>
              )}

              {canAutofill && (
                <>
                  {isExpiringSoon && (
                    <button
                      type="button"
                      className={`autofill-btn next-fill-btn${autofillBlocked ? ' blocked' : ' primary'}`}
                      disabled={autofillBlocked}
                      title={
                        autofillBlocked
                          ? autofillBlockedTitle || 'Blocked by Strict Domain-Lock'
                          : 'Current code expiring (< 3s). Fill next code'
                      }
                      aria-label={`Fill next ${account.issuer} code`}
                      onClick={() =>
                        onAutofillNext
                          ? onAutofillNext(account)
                          : onAutofill(account, codeInfo!.nextCode!)
                      }
                    >
                      <BoltIcon size={11} />
                      Fill Next
                    </button>
                  )}
                  <button
                    type="button"
                    className={`autofill-btn${matched && !autofillBlocked && !isExpiringSoon ? ' primary' : ''}${autofillBlocked ? ' blocked' : ''}`}
                    disabled={autofillBlocked}
                    title={
                      autofillBlocked
                        ? autofillBlockedTitle || 'Blocked by Strict Domain-Lock'
                        : 'Fill code into current webpage (Shift+Enter or Alt+Shift+A)'
                    }
                    onClick={() => onAutofill(account, code)}
                  >
                    <BoltIcon size={11} />
                    {t('fillBtn', undefined, language)}
                  </button>
                </>
              )}

              {account.type === 'hotp' ? (
                <button
                  type="button"
                  className="btn-icon"
                  title="Generate next HOTP code"
                  aria-label="Generate next HOTP code"
                  onClick={() => onIncrementHotp(account)}
                >
                  <RefreshIcon size={14} />
                </button>
              ) : (
                <div className="ring-wrap" title={`${remaining}s remaining`}>
                  <svg className="ring-svg" width="26" height="26" viewBox="0 0 26 26">
                    <circle
                      cx="13"
                      cy="13"
                      r={radius}
                      fill="none"
                      stroke="var(--border-subtle)"
                      strokeWidth="2.5"
                    />
                    <circle
                      cx="13"
                      cy="13"
                      r={radius}
                      fill="none"
                      stroke={ringColor}
                      strokeWidth="2.5"
                      strokeDasharray={circumference}
                      strokeDashoffset={strokeDashoffset}
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="ring-text">{remaining}</span>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
