import {
  getContrastForeground,
  isValidHexColor,
  resolveAccountBadgeColor,
  resolveBrandForAccount,
} from '../core/brand-icons';
import { isSafeFaviconDataUrl } from '../core/favicon-cache';
import type { Account } from '../core/types';
import { getIssuerColor, getIssuerInitials } from './avatar';

interface AccountAvatarProps {
  account: Pick<Account, 'issuer' | 'domains' | 'type' | 'color'>;
  faviconUrl?: string | null;
  size?: number;
  className?: string;
}

export function AccountAvatar({
  account,
  faviconUrl,
  size = 28,
  className = '',
}: AccountAvatarProps) {
  const brand = resolveBrandForAccount(account);
  const safeFavicon = !brand && isSafeFaviconDataUrl(faviconUrl) ? faviconUrl : null;
  const backgroundColor = resolveAccountBadgeColor(account, getIssuerColor);
  const color = getContrastForeground(backgroundColor);
  const iconSize = Math.round(size * 0.6);

  if (safeFavicon) {
    const hasCustomColor = isValidHexColor(account.color);
    const imgSize = Math.max(14, size - (hasCustomColor ? 10 : 8));
    const frameSize = imgSize + 4;

    return (
      <div
        className={className ? `avatar ${className} has-favicon` : 'avatar has-favicon'}
        style={{
          backgroundColor: hasCustomColor ? account.color!.trim().toLowerCase() : '#f8fafc',
          width: size,
          height: size,
        }}
        aria-hidden="true"
      >
        {hasCustomColor ? (
          <span
            className="avatar-favicon-frame"
            style={{ width: frameSize, height: frameSize }}
          >
            <img
              className="avatar-favicon"
              src={safeFavicon}
              alt=""
              width={imgSize}
              height={imgSize}
            />
          </span>
        ) : (
          <img
            className="avatar-favicon"
            src={safeFavicon}
            alt=""
            width={imgSize}
            height={imgSize}
          />
        )}
      </div>
    );
  }

  return (
    <div
      className={className ? `avatar ${className}` : 'avatar'}
      style={{
        backgroundColor,
        color,
        width: size,
        height: size,
        fontSize: Math.max(9, Math.round(size * 0.39)),
      }}
      aria-hidden="true"
    >
      {brand ? (
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 24 24"
          fill={brand.strokeOnly ? 'none' : 'currentColor'}
          stroke={brand.strokeOnly ? 'currentColor' : 'none'}
          strokeWidth={brand.strokeOnly ? 2 : undefined}
          strokeLinecap={brand.strokeOnly ? 'round' : undefined}
          strokeLinejoin={brand.strokeOnly ? 'round' : undefined}
        >
          {brand.paths.map((d, idx) => (
            <path
              key={idx}
              d={d}
              fillRule={brand.strokeOnly ? undefined : 'evenodd'}
              clipRule={brand.strokeOnly ? undefined : 'evenodd'}
            />
          ))}
        </svg>
      ) : (
        getIssuerInitials(account.issuer)
      )}
    </div>
  );
}
