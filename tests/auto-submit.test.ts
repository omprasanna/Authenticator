import { describe, expect, it } from 'vitest';
import {
  fillOtpInDocument,
  shouldAutoSubmit,
  triggerFormSubmission,
} from '../src/core/autofill-engine';
import { DEFAULT_SETTINGS, type Account, type Settings } from '../src/core/types';

function createMockAccount(overrides?: Partial<Account>): Account {
  return {
    id: 'acc-1',
    type: 'totp',
    issuer: 'Example',
    label: 'user@example.com',
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: ['example.com'],
    folder: '',
    pinned: false,
    order: 0,
    createdAt: 1000,
    ...overrides,
  };
}

describe('Auto-Submit After Autofill', () => {
  describe('shouldAutoSubmit', () => {
    const baseSettings: Settings = {
      ...DEFAULT_SETTINGS,
      autoSubmitAfterAutofill: false,
    };

    it('strictly returns false when phishing warning is active', () => {
      const account = createMockAccount({ autoSubmit: true });
      const settings = { ...baseSettings, autoSubmitAfterAutofill: true };

      expect(
        shouldAutoSubmit({
          account,
          settings,
          isPhishingWarning: true,
          isDomainBlocked: false,
        }),
      ).toBe(false);
    });

    it('strictly returns false when domain is blocked by strict domain-lock', () => {
      const account = createMockAccount({ autoSubmit: true });
      const settings = { ...baseSettings, autoSubmitAfterAutofill: true };

      expect(
        shouldAutoSubmit({
          account,
          settings,
          isPhishingWarning: false,
          isDomainBlocked: true,
        }),
      ).toBe(false);
    });

    it('returns false by default when both account and global are disabled', () => {
      const account = createMockAccount();
      expect(shouldAutoSubmit({ account, settings: baseSettings })).toBe(false);
    });

    it('follows global settings when per-account override is undefined', () => {
      const account = createMockAccount({ autoSubmit: undefined });
      const enabledSettings = { ...baseSettings, autoSubmitAfterAutofill: true };

      expect(shouldAutoSubmit({ account, settings: enabledSettings })).toBe(true);
      expect(shouldAutoSubmit({ account, settings: baseSettings })).toBe(false);
    });

    it('per-account autoSubmit: true overrides global disabled', () => {
      const account = createMockAccount({ autoSubmit: true });
      expect(shouldAutoSubmit({ account, settings: baseSettings })).toBe(true);
    });

    it('per-account autoSubmit: false overrides global enabled', () => {
      const account = createMockAccount({ autoSubmit: false });
      const enabledSettings = { ...baseSettings, autoSubmitAfterAutofill: true };
      expect(shouldAutoSubmit({ account, settings: enabledSettings })).toBe(false);
    });
  });

  describe('triggerFormSubmission', () => {
    it('clicks button[type="submit"] inside the enclosing form', () => {
      let buttonClicked = false;
      const form = {
        getAttribute: () => null,
        setAttribute: () => {},
        removeAttribute: () => {},
        querySelector: (selector: string) => {
          if (selector.includes('button[type="submit"]')) {
            return {
              disabled: false,
              click: () => {
                buttonClicked = true;
              },
            };
          }
          return null;
        },
      };

      const mockInput = {
        form,
        getRootNode: () => null,
      } as unknown as HTMLInputElement;

      const result = triggerFormSubmission(mockInput);
      expect(result).toBe(true);
      expect(buttonClicked).toBe(true);
    });

    it('calls form.requestSubmit() when no submit button is found in form', () => {
      let requested = false;
      const form = {
        getAttribute: () => null,
        setAttribute: () => {},
        removeAttribute: () => {},
        querySelector: () => null,
        requestSubmit: () => {
          requested = true;
        },
      };

      const mockInput = {
        form,
        getRootNode: () => null,
      } as unknown as HTMLInputElement;

      const result = triggerFormSubmission(mockInput);
      expect(result).toBe(true);
      expect(requested).toBe(true);
    });

    it('prevents double-submission when form is already submitting', () => {
      const form = {
        getAttribute: (attr: string) => (attr === 'data-auth-submitting' ? 'true' : null),
        setAttribute: () => {},
        removeAttribute: () => {},
        querySelector: () => ({
          disabled: false,
          click: () => {},
        }),
      };

      const mockInput = {
        form,
        getRootNode: () => null,
      } as unknown as HTMLInputElement;

      const result = triggerFormSubmission(mockInput);
      expect(result).toBe(false);
    });

    it('finds submit button in container when input has no form', () => {
      let buttonClicked = false;
      const container = {
        querySelector: (selector: string) => {
          if (selector.includes('button[type="submit"]')) {
            return {
              disabled: false,
              getAttribute: () => null,
              setAttribute: () => {},
              removeAttribute: () => {},
              click: () => {
                buttonClicked = true;
              },
            };
          }
          return null;
        },
      };

      const mockInput = {
        form: null,
        closest: (sel: string) => (sel.includes('form') ? null : container),
        parentElement: container,
        getRootNode: () => null,
      } as unknown as HTMLInputElement;

      const result = triggerFormSubmission(mockInput);
      expect(result).toBe(true);
      expect(buttonClicked).toBe(true);
    });

    it('ignores disabled submit buttons', () => {
      const form = {
        getAttribute: () => null,
        setAttribute: () => {},
        removeAttribute: () => {},
        querySelector: () => null, // :not(:disabled) filter returns null
      };

      const mockInput = {
        form,
        getRootNode: () => null,
      } as unknown as HTMLInputElement;

      const result = triggerFormSubmission(mockInput);
      expect(result).toBe(false);
    });

    it('prefers explicit button[type="submit"] over earlier typeless Back button and ignores lone Cancel button', () => {
      let backClicked = false;
      let submitClicked = false;
      const backBtn = {
        textContent: 'Back',
        click: () => {
          backClicked = true;
        },
      };
      const submitBtn = {
        textContent: 'Verify',
        click: () => {
          submitClicked = true;
        },
      };

      const formWithBoth = {
        getAttribute: () => null,
        setAttribute: () => {},
        removeAttribute: () => {},
        querySelector: (selector: string) => {
          if (selector.includes('button[type="submit"]')) return submitBtn;
          return backBtn;
        },
        querySelectorAll: () => [backBtn],
      };

      expect(
        triggerFormSubmission({
          form: formWithBoth,
          getRootNode: () => null,
        } as unknown as HTMLInputElement),
      ).toBe(true);
      expect(submitClicked).toBe(true);
      expect(backClicked).toBe(false);

      let cancelClicked = false;
      const cancelBtn = {
        textContent: 'Cancel',
        click: () => {
          cancelClicked = true;
        },
      };
      const formOnlyCancel = {
        getAttribute: () => null,
        setAttribute: () => {},
        removeAttribute: () => {},
        querySelector: () => null,
        querySelectorAll: () => [cancelBtn],
      };

      expect(
        triggerFormSubmission({
          form: formOnlyCancel,
          getRootNode: () => null,
        } as unknown as HTMLInputElement),
      ).toBe(false);
      expect(cancelClicked).toBe(false);
    });
  });

  describe('fillOtpInDocument with autoSubmit', () => {
    it('fills input and executes auto-submit when autoSubmit: true', () => {
      let submitted = false;
      const form = {
        getAttribute: () => null,
        setAttribute: () => {},
        removeAttribute: () => {},
        querySelector: () => ({
          disabled: false,
          click: () => {
            submitted = true;
          },
        }),
      };

      let value = '';
      const input = {
        tagName: 'INPUT',
        type: 'text',
        autocomplete: 'one-time-code',
        name: 'otp',
        disabled: false,
        readOnly: false,
        form,
        focus: () => {},
        dispatchEvent: () => true,
        getRootNode: () => null,
        get value() {
          return value;
        },
        set value(v: string) {
          value = v;
        },
      };

      const mockDoc = {
        activeElement: null,
        querySelectorAll: () => [input],
        defaultView: {
          getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
        },
      } as unknown as Document;

      const res = fillOtpInDocument(mockDoc, '123456', { autoSubmit: true });
      expect(res.filled).toBe(true);
      expect(res.submitted).toBe(true);
      expect(submitted).toBe(true);
      expect(value).toBe('123456');
    });

    it('fills input but does not submit when autoSubmit is false or omitted', () => {
      let submitted = false;
      const form = {
        getAttribute: () => null,
        setAttribute: () => {},
        removeAttribute: () => {},
        querySelector: () => ({
          disabled: false,
          click: () => {
            submitted = true;
          },
        }),
      };

      let value = '';
      const input = {
        tagName: 'INPUT',
        type: 'text',
        autocomplete: 'one-time-code',
        name: 'otp',
        disabled: false,
        readOnly: false,
        form,
        focus: () => {},
        dispatchEvent: () => true,
        getRootNode: () => null,
        get value() {
          return value;
        },
        set value(v: string) {
          value = v;
        },
      };

      const mockDoc = {
        activeElement: null,
        querySelectorAll: () => [input],
        defaultView: {
          getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
        },
      } as unknown as Document;

      const res = fillOtpInDocument(mockDoc, '123456');
      expect(res.filled).toBe(true);
      expect(res.submitted).toBeFalsy();
      expect(submitted).toBe(false);
      expect(value).toBe('123456');
    });
  });
});
