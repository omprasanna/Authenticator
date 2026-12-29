import {
  extractHostname,
  getMatchingAccounts,
  isDefaultAccountForDomain,
  isStrictDomainLocked,
  matchesStrictDomain,
} from './domain-match';
import type { Account } from './types';

export interface PopupShortcutInput {
  key: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  locked: boolean;
  hasOpenModal: boolean;
  isSearchInput: boolean;
  isTextInput: boolean;
  isInteractiveControl: boolean;
  visibleCount: number;
  selectedIndex: number;
}

export type PopupShortcutAction =
  | { type: 'NONE' }
  | { type: 'FOCUS_SEARCH' }
  | { type: 'CLEAR_SEARCH' }
  | { type: 'MOVE_SELECTION'; delta: 1 | -1 }
  | { type: 'ACTIVATE_SELECTED'; index: number; action: 'copy' | 'autofill' }
  | { type: 'QUICK_COPY'; index: number };

/**
 * Steps the active account row index with wrap-around.
 */
export function stepSelectionIndex(
  currentIndex: number,
  delta: 1 | -1,
  length: number,
): number {
  if (length <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= length) {
    return delta > 0 ? 0 : length - 1;
  }
  return (currentIndex + delta + length) % length;
}

/**
 * Maps a popup keydown event into a high-level navigation/action command.
 */
export function resolvePopupShortcut(input: PopupShortcutInput): PopupShortcutAction {
  if (input.locked || input.hasOpenModal) {
    return { type: 'NONE' };
  }

  const hasPrimaryModifier = input.ctrlKey || input.metaKey || input.altKey;
  const isOtherTextInput = input.isTextInput && !input.isSearchInput;

  if (input.key === '/' && !hasPrimaryModifier && !input.isTextInput) {
    return { type: 'FOCUS_SEARCH' };
  }

  if (input.key === 'Escape' && input.isSearchInput && !hasPrimaryModifier) {
    return { type: 'CLEAR_SEARCH' };
  }

  if (
    (input.key === 'ArrowDown' || input.key === 'ArrowUp') &&
    !hasPrimaryModifier &&
    !isOtherTextInput &&
    input.visibleCount > 0
  ) {
    return {
      type: 'MOVE_SELECTION',
      delta: input.key === 'ArrowDown' ? 1 : -1,
    };
  }

  if (
    input.key === 'Enter' &&
    !hasPrimaryModifier &&
    !isOtherTextInput &&
    (!input.isInteractiveControl || input.isSearchInput) &&
    input.visibleCount > 0
  ) {
    const index =
      input.selectedIndex >= 0 && input.selectedIndex < input.visibleCount
        ? input.selectedIndex
        : 0;
    return {
      type: 'ACTIVATE_SELECTED',
      index,
      action: input.shiftKey ? 'autofill' : 'copy',
    };
  }

  if (
    /^[1-9]$/.test(input.key) &&
    !hasPrimaryModifier &&
    !input.shiftKey &&
    !input.isTextInput
  ) {
    const index = Number(input.key) - 1;
    if (index < input.visibleCount) {
      return { type: 'QUICK_COPY', index };
    }
  }

  return { type: 'NONE' };
}

export type InstantAutofillDecision =
  | { status: 'locked' }
  | { status: 'unsupported_page' }
  | { status: 'no_match'; hostname: string }
  | { status: 'blocked_domain_lock'; hostname: string }
  | { status: 'multiple_matches'; hostname: string; accounts: Account[] }
  | { status: 'ready'; hostname: string; account: Account };

/**
 * Decides whether a global instant-autofill shortcut (`Alt+Shift+A`) or context menu
 * action can immediately fill/copy a single unambiguous matching account on the active tab.
 * Falls back to `fallbackUrl` (e.g., an embedded SSO iframe's URL) when the top page has no match.
 */
export function resolveInstantAutofillAccount(options: {
  locked: boolean;
  accounts: Account[];
  url?: string | null;
  fallbackUrl?: string | null;
  strictDomainLock?: boolean;
}): InstantAutofillDecision {
  if (options.locked) {
    return { status: 'locked' };
  }

  const primaryHost = extractHostname(options.url);
  const secondaryHost = extractHostname(options.fallbackUrl);
  if (!primaryHost && !secondaryHost) {
    return { status: 'unsupported_page' };
  }

  const globalStrict = Boolean(options.strictDomainLock);
  const evaluateHost = (host: string) => {
    const rawMatches = getMatchingAccounts(options.accounts, host);
    const allowed = rawMatches.filter(
      (acc) => !isStrictDomainLocked(acc, globalStrict) || matchesStrictDomain(acc, host),
    );
    const blockedByStrict = rawMatches.length > 0 && allowed.length === 0;
    return { allowed, blockedByStrict };
  };

  let primaryBlocked = false;
  if (primaryHost) {
    const primary = evaluateHost(primaryHost);
    primaryBlocked = primary.blockedByStrict;
    if (primary.allowed.length === 1) {
      return { status: 'ready', hostname: primaryHost, account: primary.allowed[0] };
    }
    if (primary.allowed.length > 1) {
      const explicitDefault = primary.allowed.find((acc) =>
        isDefaultAccountForDomain(acc, primaryHost),
      );
      if (explicitDefault) {
        return { status: 'ready', hostname: primaryHost, account: explicitDefault };
      }
      return { status: 'multiple_matches', hostname: primaryHost, accounts: primary.allowed };
    }
  }

  let secondaryBlocked = false;
  if (secondaryHost && secondaryHost !== primaryHost) {
    const secondary = evaluateHost(secondaryHost);
    secondaryBlocked = secondary.blockedByStrict;
    if (secondary.allowed.length === 1) {
      return { status: 'ready', hostname: secondaryHost, account: secondary.allowed[0] };
    }
    if (secondary.allowed.length > 1) {
      const explicitDefault = secondary.allowed.find((acc) =>
        isDefaultAccountForDomain(acc, secondaryHost),
      );
      if (explicitDefault) {
        return { status: 'ready', hostname: secondaryHost, account: explicitDefault };
      }
      return { status: 'multiple_matches', hostname: secondaryHost, accounts: secondary.allowed };
    }
  }

  if (primaryBlocked && primaryHost) {
    return { status: 'blocked_domain_lock', hostname: primaryHost };
  }
  if (secondaryBlocked && secondaryHost) {
    return { status: 'blocked_domain_lock', hostname: secondaryHost };
  }

  return { status: 'no_match', hostname: primaryHost ?? secondaryHost! };
}
