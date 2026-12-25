import { extractHostname, getMatchingAccounts } from './domain-match';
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
  | { status: 'multiple_matches'; hostname: string; accounts: Account[] }
  | { status: 'ready'; hostname: string; account: Account };

/**
 * Decides whether a global instant-autofill shortcut (`Alt+Shift+A`) can
 * immediately fill a single unambiguous matching account on the active tab.
 */
export function resolveInstantAutofillAccount(options: {
  locked: boolean;
  accounts: Account[];
  url?: string | null;
}): InstantAutofillDecision {
  if (options.locked) {
    return { status: 'locked' };
  }

  const hostname = extractHostname(options.url);
  if (!hostname) {
    return { status: 'unsupported_page' };
  }

  const matches = getMatchingAccounts(options.accounts, hostname);
  if (matches.length === 0) {
    return { status: 'no_match', hostname };
  }
  if (matches.length > 1) {
    return { status: 'multiple_matches', hostname, accounts: matches };
  }
  return { status: 'ready', hostname, account: matches[0] };
}
