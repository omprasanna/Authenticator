import { describe, expect, it } from 'vitest';
import {
  resolveInstantAutofillAccount,
  resolvePopupShortcut,
  stepSelectionIndex,
  type PopupShortcutInput,
} from '../src/core/keyboard-nav';
import type { Account } from '../src/core/types';

function makeAccount(id: string, domains: string[], issuer = id): Account {
  return {
    id,
    type: 'totp',
    issuer,
    label: `${id}@example.com`,
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains,
    folder: '',
    pinned: false,
    order: 0,
    createdAt: 1,
  };
}

function baseShortcut(overrides: Partial<PopupShortcutInput> = {}): PopupShortcutInput {
  return {
    key: '',
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    locked: false,
    hasOpenModal: false,
    isSearchInput: false,
    isTextInput: false,
    isInteractiveControl: false,
    visibleCount: 5,
    selectedIndex: 1,
    ...overrides,
  };
}

describe('stepSelectionIndex', () => {
  it('wraps forward and backward and handles empty or unset state', () => {
    expect(stepSelectionIndex(0, 1, 0)).toBe(-1);
    expect(stepSelectionIndex(-1, 1, 3)).toBe(0);
    expect(stepSelectionIndex(-1, -1, 3)).toBe(2);
    expect(stepSelectionIndex(2, 1, 3)).toBe(0);
    expect(stepSelectionIndex(0, -1, 3)).toBe(2);
    expect(stepSelectionIndex(1, 1, 3)).toBe(2);
  });
});

describe('resolvePopupShortcut', () => {
  it('handles / focus search only outside inputs and when unlocked without modals', () => {
    expect(resolvePopupShortcut(baseShortcut({ key: '/' }))).toEqual({
      type: 'FOCUS_SEARCH',
    });
    expect(resolvePopupShortcut(baseShortcut({ key: '/', isTextInput: true }))).toEqual({
      type: 'NONE',
    });
    expect(resolvePopupShortcut(baseShortcut({ key: '/', hasOpenModal: true }))).toEqual({
      type: 'NONE',
    });
    expect(resolvePopupShortcut(baseShortcut({ key: '/', locked: true }))).toEqual({
      type: 'NONE',
    });
  });

  it('handles ArrowUp/ArrowDown both outside and inside search input', () => {
    expect(resolvePopupShortcut(baseShortcut({ key: 'ArrowDown' }))).toEqual({
      type: 'MOVE_SELECTION',
      delta: 1,
    });
    expect(
      resolvePopupShortcut(
        baseShortcut({ key: 'ArrowUp', isSearchInput: true, isTextInput: true }),
      ),
    ).toEqual({
      type: 'MOVE_SELECTION',
      delta: -1,
    });
    expect(resolvePopupShortcut(baseShortcut({ key: 'ArrowDown', isTextInput: true }))).toEqual({
      type: 'NONE',
    });
  });

  it('handles Enter copy, Shift+Enter autofill, and ignores non-search buttons', () => {
    expect(resolvePopupShortcut(baseShortcut({ key: 'Enter', selectedIndex: 2 }))).toEqual({
      type: 'ACTIVATE_SELECTED',
      index: 2,
      action: 'copy',
    });
    expect(
      resolvePopupShortcut(
        baseShortcut({
          key: 'Enter',
          shiftKey: true,
          isSearchInput: true,
          isTextInput: true,
          selectedIndex: 0,
        }),
      ),
    ).toEqual({
      type: 'ACTIVATE_SELECTED',
      index: 0,
      action: 'autofill',
    });
    expect(
      resolvePopupShortcut(baseShortcut({ key: 'Enter', isInteractiveControl: true })),
    ).toEqual({
      type: 'NONE',
    });
  });

  it('handles 1-9 quick-copy outside inputs and ignores out-of-range or modified digits', () => {
    expect(resolvePopupShortcut(baseShortcut({ key: '1' }))).toEqual({
      type: 'QUICK_COPY',
      index: 0,
    });
    expect(resolvePopupShortcut(baseShortcut({ key: '5', visibleCount: 5 }))).toEqual({
      type: 'QUICK_COPY',
      index: 4,
    });
    expect(resolvePopupShortcut(baseShortcut({ key: '6', visibleCount: 5 }))).toEqual({
      type: 'NONE',
    });
    expect(
      resolvePopupShortcut(
        baseShortcut({ key: '1', isSearchInput: true, isTextInput: true }),
      ),
    ).toEqual({
      type: 'NONE',
    });
    expect(resolvePopupShortcut(baseShortcut({ key: '1', ctrlKey: true }))).toEqual({
      type: 'NONE',
    });
  });

  it('handles Escape in search input', () => {
    expect(
      resolvePopupShortcut(
        baseShortcut({ key: 'Escape', isSearchInput: true, isTextInput: true }),
      ),
    ).toEqual({
      type: 'CLEAR_SEARCH',
    });
    expect(resolvePopupShortcut(baseShortcut({ key: 'Escape' }))).toEqual({
      type: 'NONE',
    });
  });
});

describe('resolveInstantAutofillAccount', () => {
  const ghPersonal = makeAccount('gh1', ['github.com'], 'GitHub Personal');
  const ghWork = makeAccount('gh2', ['github.com'], 'GitHub Work');
  const cloudflare = makeAccount('cf', ['dash.cloudflare.com'], 'Cloudflare');

  it('returns locked, unsupported_page, no_match, ready, and multiple_matches accurately', () => {
    expect(
      resolveInstantAutofillAccount({
        locked: true,
        accounts: [cloudflare],
        url: 'https://dash.cloudflare.com',
      }),
    ).toEqual({ status: 'locked' });

    expect(
      resolveInstantAutofillAccount({
        locked: false,
        accounts: [cloudflare],
        url: 'chrome://extensions',
      }),
    ).toEqual({ status: 'unsupported_page' });

    expect(
      resolveInstantAutofillAccount({
        locked: false,
        accounts: [cloudflare],
        url: 'https://example.com/login',
      }),
    ).toEqual({ status: 'no_match', hostname: 'example.com' });

    expect(
      resolveInstantAutofillAccount({
        locked: false,
        accounts: [ghPersonal, cloudflare],
        url: 'https://dash.cloudflare.com/login',
      }),
    ).toEqual({
      status: 'ready',
      hostname: 'dash.cloudflare.com',
      account: cloudflare,
    });

    expect(
      resolveInstantAutofillAccount({
        locked: false,
        accounts: [ghPersonal, ghWork],
        url: 'https://github.com/sessions/two-factor',
      }),
    ).toEqual({
      status: 'multiple_matches',
      hostname: 'github.com',
      accounts: [ghPersonal, ghWork],
    });
  });

  it('falls back to iframe fallbackUrl when top page has no match and prefers top page match', () => {
    expect(
      resolveInstantAutofillAccount({
        locked: false,
        accounts: [cloudflare],
        url: 'https://portal.example.com/login',
        fallbackUrl: 'https://dash.cloudflare.com/challenge',
      }),
    ).toEqual({
      status: 'ready',
      hostname: 'dash.cloudflare.com',
      account: cloudflare,
    });

    expect(
      resolveInstantAutofillAccount({
        locked: false,
        accounts: [ghPersonal, cloudflare],
        url: 'https://github.com/login',
        fallbackUrl: 'https://dash.cloudflare.com/challenge',
      }),
    ).toEqual({
      status: 'ready',
      hostname: 'github.com',
      account: ghPersonal,
    });

    expect(
      resolveInstantAutofillAccount({
        locked: false,
        accounts: [ghPersonal, ghWork],
        url: 'https://portal.example.com/login',
        fallbackUrl: 'https://github.com/sessions/two-factor',
      }),
    ).toEqual({
      status: 'multiple_matches',
      hostname: 'github.com',
      accounts: [ghPersonal, ghWork],
    });
  });
});
