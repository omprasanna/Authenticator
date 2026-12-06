(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const win = window as any;
  if (win.__AUTHENTICATOR_AUTOFILL_LOADED__) return;
  win.__AUTHENTICATOR_AUTOFILL_LOADED__ = true;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const extApi = (globalThis as any).browser ?? (globalThis as any).chrome;

  function isVisibleInput(el: Element): el is HTMLInputElement {
    if (!(el instanceof HTMLInputElement)) return false;
    if (el.disabled || el.readOnly) return false;
    const type = (el.type || 'text').toLowerCase();
    if (!['text', 'tel', 'number', 'password', 'search', ''].includes(type)) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function setNativeInputValue(input: HTMLInputElement, value: string): void {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (descriptor?.set) {
      descriptor.set.call(input, value);
    } else {
      input.value = value;
    }
    input.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
    input.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
    input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: value.slice(-1) || '0' }));
  }

  function findSplitOtpGroup(codeLength: number): HTMLInputElement[] | null {
    const allInputs = Array.from(document.querySelectorAll('input')).filter(isVisibleInput);
    const singleCharInputs = allInputs.filter(
      (inp) => inp.maxLength === 1 || inp.getAttribute('maxlength') === '1',
    );
    if (singleCharInputs.length < codeLength) return null;

    // Group adjacent single-char inputs by nearest common container (parent or grandparent)
    const groups = new Map<Element, HTMLInputElement[]>();
    for (const inp of singleCharInputs) {
      const container = inp.parentElement?.parentElement ?? inp.parentElement ?? document.body;
      const list = groups.get(container) ?? [];
      list.push(inp);
      groups.set(container, list);
    }

    for (const list of groups.values()) {
      if (list.length === codeLength) return list;
    }
    if (singleCharInputs.length === codeLength) {
      return singleCharInputs;
    }
    return null;
  }

  function scoreOtpInput(input: HTMLInputElement): number {
    let score = 0;
    const ac = (input.autocomplete || '').toLowerCase();
    if (ac === 'one-time-code') score += 100;

    const meta = [
      input.name,
      input.id,
      input.placeholder,
      input.getAttribute('aria-label') ?? '',
      input.className,
    ]
      .join(' ')
      .toLowerCase();

    if (/\b(otp|totp|2fa|mfa|two.?factor|auth.?code|verification.?code|security.?code|passcode|token)\b/.test(meta)) {
      score += 60;
    } else if (/(code|verify|pin|auth)/.test(meta)) {
      score += 25;
    }

    if (input.inputMode === 'numeric' || input.type === 'tel' || input.type === 'number') {
      score += 15;
    }
    if (input.maxLength >= 5 && input.maxLength <= 8) {
      score += 20;
    }
    if (document.activeElement === input) {
      score += 45;
    }
    return score;
  }

  function fillSplitGroup(splitGroup: HTMLInputElement[], code: string): { filled: true; mode: 'split' } {
    for (let i = 0; i < splitGroup.length; i++) {
      splitGroup[i].focus();
      setNativeInputValue(splitGroup[i], code[i] ?? '');
    }
    splitGroup[splitGroup.length - 1]?.focus();
    return { filled: true, mode: 'split' };
  }

  function fillCode(code: string): { filled: boolean; mode?: 'single' | 'split' } {
    const splitGroup = findSplitOtpGroup(code.length);
    const splitHasFocusOrSignal =
      splitGroup !== null &&
      splitGroup.some(
        (inp) => document.activeElement === inp || scoreOtpInput(inp) >= 40,
      );

    // 1. If a split OTP box is explicitly focused or semantically labeled as OTP, fill it first
    if (splitGroup && splitHasFocusOrSignal) {
      return fillSplitGroup(splitGroup, code);
    }

    // 2. Score single visible inputs (excluding split 1-char boxes)
    const splitSet = new Set(splitGroup ?? []);
    const candidates = Array.from(document.querySelectorAll('input'))
      .filter(isVisibleInput)
      .filter((inp) => !splitSet.has(inp));

    const ranked = candidates
      .map((input) => ({ input, score: scoreOtpInput(input) }))
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    if (best && best.score >= 60) {
      best.input.focus();
      setNativeInputValue(best.input, code);
      return { filled: true, mode: 'single' };
    }

    // 3. Otherwise prefer a matching split-box group if present
    if (splitGroup) {
      return fillSplitGroup(splitGroup, code);
    }

    // 4. Lower-confidence single OTP candidate or explicitly focused input
    if (best && best.score >= 20) {
      best.input.focus();
      setNativeInputValue(best.input, code);
      return { filled: true, mode: 'single' };
    }

    if (document.activeElement && isVisibleInput(document.activeElement)) {
      document.activeElement.focus();
      setNativeInputValue(document.activeElement, code);
      return { filled: true, mode: 'single' };
    }
    return { filled: false };
  }

  extApi.runtime.onMessage.addListener(
    (
      message: { type?: string; code?: string },
      _sender: unknown,
      sendResponse: (res: unknown) => void,
    ) => {
      if (message?.type === 'AUTH_AUTOFILL_CODE' && typeof message.code === 'string') {
        sendResponse(fillCode(message.code));
        return true;
      }
      return false;
    },
  );
})();
