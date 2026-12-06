import { formatOtpDisplay, type GeneratedCodeInfo } from '../../core/otp';
import type { Account } from '../../core/types';
import { getIssuerColor, getIssuerInitials } from '../../shared/avatar';
import {
  BoltIcon,
  CheckIcon,
  EditIcon,
  PinIcon,
  QrIcon,
  RefreshIcon,
  TrashIcon,
} from '../../shared/Icons';

interface AccountRowProps {
  account: Account;
  codeInfo?: GeneratedCodeInfo;
  matched?: boolean;
  copied: boolean;
  showNextCode: boolean;
  canAutofill: boolean;
  draggable?: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onCopy: (account: Account, code: string) => void;
  onAutofill: (account: Account, code: string) => void;
  onTogglePin: (account: Account) => void;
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
  matched = false,
  copied,
  showNextCode,
  canAutofill,
  draggable = false,
  isDragging = false,
  isDragOver = false,
  onCopy,
  onAutofill,
  onTogglePin,
  onIncrementHotp,
  onShowQr,
  onEdit,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: AccountRowProps) {
  const code = codeInfo?.code ?? '------';
  const formatted = formatOtpDisplay(code, account.type);
  const remaining = codeInfo?.remainingSeconds ?? 30;
  const progress = codeInfo?.progress ?? 1;

  const isUrgent = account.type !== 'hotp' && remaining <= 5;
  const isWarning = account.type !== 'hotp' && remaining > 5 && remaining <= 10;

  const radius = 10;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);
  const ringColor = isUrgent
    ? 'var(--danger)'
    : isWarning
      ? 'var(--warning)'
      : 'var(--accent-solid)';

  return (
    <div
      className={`account-row${matched ? ' matched' : ''}${isDragging ? ' dragging' : ''}${isDragOver ? ' drag-over' : ''}`}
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
      <div className="row-top">
        <div
          className="avatar"
          style={{ backgroundColor: getIssuerColor(account.issuer) }}
          aria-hidden="true"
        >
          {getIssuerInitials(account.issuer)}
        </div>

        <div className="account-meta">
          <div className="issuer-line">
            <span className="issuer-name" title={account.issuer}>
              {account.issuer}
            </span>
            {account.type !== 'totp' && (
              <span className="type-tag">{account.type}</span>
            )}
            {account.folder && <span className="type-tag">{account.folder}</span>}
          </div>
          <div className="account-label" title={account.label}>
            {account.label}
          </div>
        </div>

        <div className="row-tools">
          <button
            type="button"
            className="btn-icon"
            title={account.pinned ? 'Unpin account' : 'Pin account'}
            aria-label={account.pinned ? 'Unpin account' : 'Pin account'}
            onClick={() => onTogglePin(account)}
            style={account.pinned ? { color: 'var(--accent)' } : undefined}
          >
            <PinIcon size={13} />
          </button>
          <button
            type="button"
            className="btn-icon"
            title="Show QR code"
            aria-label="Show QR code"
            onClick={() => onShowQr(account)}
          >
            <QrIcon size={13} />
          </button>
          <button
            type="button"
            className="btn-icon"
            title="Edit account"
            aria-label="Edit account"
            onClick={() => onEdit(account)}
          >
            <EditIcon size={13} />
          </button>
          <button
            type="button"
            className="btn-icon"
            title="Delete account"
            aria-label="Delete account"
            onClick={() => onDelete(account)}
          >
            <TrashIcon size={13} />
          </button>
        </div>
      </div>

      <div className="row-bottom">
        <button
          type="button"
          className="code-btn"
          title="Click to copy code"
          onClick={() => onCopy(account, code)}
        >
          <span
            className={`otp-digits${isUrgent ? ' urgent' : isWarning ? ' warning' : ''}`}
          >
            {formatted}
          </span>
          {copied ? (
            <span className="copied-pill">
              <CheckIcon size={12} /> Copied
            </span>
          ) : showNextCode && isUrgent && codeInfo?.nextCode ? (
            <span className="next-code-hint">
              Next {formatOtpDisplay(codeInfo.nextCode, account.type)}
            </span>
          ) : null}
        </button>

        <div className="code-actions">
          {canAutofill && (
            <button
              type="button"
              className={`autofill-btn${matched ? ' primary' : ''}`}
              title="Fill code into current webpage"
              onClick={() => onAutofill(account, code)}
            >
              <BoltIcon size={11} />
              Fill
            </button>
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
    </div>
  );
}
