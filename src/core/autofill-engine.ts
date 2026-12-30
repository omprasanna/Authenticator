import type { Account, Settings } from './types';

export interface OtpProbeResult {
  found: boolean;
  score: number;
  mode?: 'single' | 'split';
  hasFocus?: boolean;
  hostname?: string;
}

export interface OtpFillResult {
  filled: boolean;
  mode?: 'single' | 'split';
  submitted?: boolean;
}

export interface FrameProbeCandidate {
  frameId: number;
  probe: OtpProbeResult;
}

type InputResolution =
  | { mode: 'split'; inputs: HTMLInputElement[]; score: number; hasFocus: boolean }
  | { mode: 'single'; input: HTMLInputElement; score: number; hasFocus: boolean };

interface QueryableRoot {
  querySelectorAll(selector: string): ArrayLike<Element>;
  getElementById?: (id: string) => Element | null;
  host?: Element;
  activeElement?: Element | null;
}

/**
 * Resolves the deepest active element by traversing open Shadow DOM roots.
 */
export function getDeepActiveElement(doc: Document): Element | null {
  let active: Element | null = doc.activeElement ?? null;
  const visited = new Set<Element>();

  while (active && !visited.has(active)) {
    visited.add(active);
    const shadowActive = (active as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot
      ?.activeElement;
    if (!shadowActive) break;
    active = shadowActive;
  }

  return active;
}

/**
 * Recursively collects all `<input>` elements across the light DOM and nested open Shadow DOM roots.
 */
export function collectInputsDeep(root: Document | ShadowRoot | Element): HTMLInputElement[] {
  const inputs: HTMLInputElement[] = [];
  const queue: QueryableRoot[] = [root as unknown as QueryableRoot];
  const visited = new Set<unknown>();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current)) continue;
    visited.add(current);

    let elements: ArrayLike<Element>;
    try {
      elements = current.querySelectorAll('*');
    } catch {
      continue;
    }

    for (let i = 0; i < elements.length; i++) {
      const el = elements[i];
      if (!el) continue;
      if (typeof el.tagName === 'string' && el.tagName.toUpperCase() === 'INPUT') {
        inputs.push(el as HTMLInputElement);
      }
      const shadowRoot = (el as Element & { shadowRoot?: ShadowRoot | null }).shadowRoot;
      if (shadowRoot && !visited.has(shadowRoot)) {
        queue.push(shadowRoot as unknown as QueryableRoot);
      }
    }
  }

  return inputs;
}

function isVisibleInput(el: Element | null | undefined, doc: Document): el is HTMLInputElement {
  if (!el || typeof el.tagName !== 'string' || el.tagName.toUpperCase() !== 'INPUT') {
    return false;
  }
  const input = el as HTMLInputElement;
  if (input.disabled || input.readOnly) return false;

  const type = (input.type || 'text').toLowerCase();
  if (!['text', 'tel', 'number', 'password', 'search', ''].includes(type)) return false;

  const view = doc.defaultView ?? globalThis.window;
  if (view && typeof view.getComputedStyle === 'function') {
    const style = view.getComputedStyle(input);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
  }

  if (typeof input.getBoundingClientRect === 'function') {
    const rect = input.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
  }

  return true;
}

function dispatchInputEvents(input: HTMLInputElement, value: string): void {
  if (typeof input.dispatchEvent !== 'function') return;
  const lastKey = value.slice(-1) || '0';

  if (typeof Event === 'function') {
    input.dispatchEvent(new Event('input', { bubbles: true, cancelable: true, composed: true }));
    input.dispatchEvent(new Event('change', { bubbles: true, cancelable: true, composed: true }));
  }

  if (typeof KeyboardEvent === 'function') {
    input.dispatchEvent(
      new KeyboardEvent('keyup', { bubbles: true, composed: true, key: lastKey }),
    );
  } else if (typeof Event === 'function') {
    input.dispatchEvent(new Event('keyup', { bubbles: true, composed: true }));
  }
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const inputProto =
    typeof HTMLInputElement === 'function' ? HTMLInputElement.prototype : undefined;
  const descriptor = inputProto ? Object.getOwnPropertyDescriptor(inputProto, 'value') : undefined;
  if (descriptor?.set) {
    descriptor.set.call(input, value);
  } else {
    input.value = value;
  }
  dispatchInputEvents(input, value);
}

function getAssociatedLabelText(input: HTMLInputElement, doc: Document): string {
  const parts: string[] = [];

  const labels = (input as HTMLInputElement & { labels?: ArrayLike<HTMLElement> }).labels;
  if (labels && labels.length > 0) {
    for (let i = 0; i < labels.length; i++) {
      const text = labels[i]?.textContent?.trim();
      if (text) parts.push(text);
    }
  }

  const labelledBy = input.getAttribute?.('aria-labelledby');
  if (labelledBy) {
    const rootNode =
      typeof input.getRootNode === 'function'
        ? (input.getRootNode() as unknown as QueryableRoot)
        : (doc as unknown as QueryableRoot);
    for (const id of labelledBy.split(/\s+/).filter(Boolean)) {
      const target =
        rootNode?.getElementById?.(id) ?? doc.getElementById?.(id) ?? null;
      const text = target?.textContent?.trim();
      if (text) parts.push(text);
    }
  }

  return parts.join(' ');
}

export function scoreOtpInput(
  input: HTMLInputElement,
  deepActive: Element | null,
  doc: Document,
): number {
  let score = 0;
  const ac = (input.autocomplete || '').toLowerCase();
  if (ac === 'one-time-code') score += 100;

  const meta = [
    input.name ?? '',
    input.id ?? '',
    input.placeholder ?? '',
    input.getAttribute?.('aria-label') ?? '',
    typeof input.className === 'string' ? input.className : '',
    input.getAttribute?.('data-testid') ?? '',
    input.getAttribute?.('data-test') ?? '',
    getAssociatedLabelText(input, doc),
  ]
    .join(' ')
    .toLowerCase();

  if (
    /\b(otp|totp|2fa|mfa|two.?factor|auth.?code|verification.?code|security.?code|passcode|token|one.?time)\b/.test(
      meta,
    )
  ) {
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
  if (deepActive === input) {
    score += 45;
  }
  return score;
}

function getShadowRootOf(input: HTMLInputElement): QueryableRoot | null {
  if (typeof input.getRootNode !== 'function') return null;
  const root = input.getRootNode() as unknown as QueryableRoot;
  return root && root.host ? root : null;
}

export function findSplitOtpGroup(
  doc: Document,
  codeLength: number,
  allVisibleInputs?: HTMLInputElement[],
): HTMLInputElement[] | null {
  const visible = allVisibleInputs ?? collectInputsDeep(doc).filter((el) => isVisibleInput(el, doc));
  const singleCharInputs = visible.filter(
    (inp) => inp.maxLength === 1 || inp.getAttribute?.('maxlength') === '1',
  );
  if (singleCharInputs.length < codeLength) return null;

  // 1. Group adjacent single-char inputs by direct parent first, then grandparent
  const directParentGroups = new Map<unknown, HTMLInputElement[]>();
  for (const inp of singleCharInputs) {
    const container = inp.parentElement ?? inp.parentNode ?? doc.body;
    const list = directParentGroups.get(container) ?? [];
    list.push(inp);
    directParentGroups.set(container, list);
  }
  for (const list of directParentGroups.values()) {
    if (list.length === codeLength) return list;
  }

  const grandParentGroups = new Map<unknown, HTMLInputElement[]>();
  for (const inp of singleCharInputs) {
    const container = inp.parentElement?.parentElement ?? inp.parentElement ?? inp.parentNode ?? doc.body;
    const list = grandParentGroups.get(container) ?? [];
    list.push(inp);
    grandParentGroups.set(container, list);
  }
  for (const list of grandParentGroups.values()) {
    if (list.length === codeLength) return list;
  }

  // 2. Group Shadow-DOM-per-digit web components by their host's parent container
  const hostGroups = new Map<unknown, HTMLInputElement[]>();
  for (const inp of singleCharInputs) {
    const shadowRoot = getShadowRootOf(inp);
    if (!shadowRoot?.host) continue;
    const hostContainer = shadowRoot.host.parentElement ?? shadowRoot.host.parentNode;
    if (!hostContainer) continue;
    const list = hostGroups.get(hostContainer) ?? [];
    list.push(inp);
    hostGroups.set(hostContainer, list);
  }
  for (const list of hostGroups.values()) {
    if (list.length === codeLength) return list;
  }

  if (singleCharInputs.length === codeLength) {
    return singleCharInputs;
  }

  return null;
}

function resolveOtpTarget(doc: Document, codeLength: number): InputResolution | null {
  const deepActive = getDeepActiveElement(doc);
  const visibleInputs = collectInputsDeep(doc).filter((el) => isVisibleInput(el, doc));
  const splitGroup = findSplitOtpGroup(doc, codeLength, visibleInputs);

  const splitHasFocus =
    splitGroup !== null && splitGroup.some((inp) => deepActive === inp);
  const splitMaxScore =
    splitGroup !== null
      ? splitGroup.reduce((max, inp) => Math.max(max, scoreOtpInput(inp, deepActive, doc)), 0)
      : 0;
  const splitHasSignal = splitGroup !== null && (splitHasFocus || splitMaxScore >= 40);

  // 1. Focused or semantically labeled split OTP box group
  if (splitGroup && splitHasSignal) {
    return {
      mode: 'split',
      inputs: splitGroup,
      score: Math.max(110, splitMaxScore + 40),
      hasFocus: splitHasFocus,
    };
  }

  // 2. Single visible inputs (excluding split 1-char boxes)
  const splitSet = new Set(splitGroup ?? []);
  const ranked = visibleInputs
    .filter((inp) => !splitSet.has(inp))
    .map((input) => ({
      input,
      score: scoreOtpInput(input, deepActive, doc),
      hasFocus: deepActive === input,
    }))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0];
  if (best && best.score >= 60) {
    return {
      mode: 'single',
      input: best.input,
      score: best.score,
      hasFocus: best.hasFocus,
    };
  }

  // 3. Unlabeled split-box group matching exact codeLength
  if (splitGroup) {
    return {
      mode: 'split',
      inputs: splitGroup,
      score: 75,
      hasFocus: splitHasFocus,
    };
  }

  // 4. Lower-confidence single OTP candidate
  if (best && best.score >= 20) {
    return {
      mode: 'single',
      input: best.input,
      score: best.score,
      hasFocus: best.hasFocus,
    };
  }

  // 5. Explicitly focused visible input (including inside Shadow DOM)
  if (deepActive && isVisibleInput(deepActive, doc)) {
    return {
      mode: 'single',
      input: deepActive,
      score: 45,
      hasFocus: true,
    };
  }

  return null;
}

/**
 * Probes a document (and open Shadow DOM roots) for the best OTP input candidate
 * without mutating DOM state.
 */
export function probeOtpInDocument(doc: Document, codeLength: number): OtpProbeResult {
  const target = resolveOtpTarget(doc, codeLength);
  if (!target) {
    return { found: false, score: 0 };
  }
  return {
    found: true,
    score: target.score,
    mode: target.mode,
    hasFocus: target.hasFocus,
  };
}

/**
 * Triggers form submission for the given OTP input element safely:
 * - Prevents double submission using an attribute marker.
 * - Handles enclosing <form> with button[type="submit"], input[type="submit"], button:not([type]), or form.requestSubmit()/form.submit().
 * - Handles containers without <form> by locating the submit button.
 * - Respects disabled buttons.
 */
const NON_SUBMIT_BTN_RE =
  /\b(cancel|back|previous|resend|close|dismiss|help|skip|clear|reset|show|hide)\b/i;

export function triggerFormSubmission(targetElement: Element): boolean {
  if (!targetElement) return false;

  const input = targetElement as HTMLInputElement;
  const rootNode = input.getRootNode ? input.getRootNode() : null;
  const shadowHost = (rootNode as ShadowRoot | null)?.host;

  const form =
    input.form ??
    input.closest?.('form') ??
    (shadowHost ? shadowHost.closest?.('form') : null);

  if (form) {
    if (form.getAttribute('data-auth-submitting') === 'true') {
      return false;
    }
    form.setAttribute('data-auth-submitting', 'true');
    setTimeout(() => {
      try {
        form.removeAttribute('data-auth-submitting');
      } catch {}
    }, 4000);

    let submitBtn = form.querySelector(
      'button[type="submit"]:not(:disabled), input[type="submit"]:not(:disabled)',
    ) as HTMLButtonElement | HTMLInputElement | null;

    if (!submitBtn) {
      if (typeof form.querySelectorAll === 'function') {
        const candidates = Array.from(
          form.querySelectorAll('button:not([type]):not(:disabled)'),
        ) as HTMLButtonElement[];
        submitBtn =
          candidates.find((btn) => !NON_SUBMIT_BTN_RE.test((btn.textContent ?? '').trim())) ??
          null;
      } else {
        const fallback = form.querySelector(
          'button:not([type]):not(:disabled)',
        ) as HTMLButtonElement | null;
        if (fallback && !NON_SUBMIT_BTN_RE.test((fallback.textContent ?? '').trim())) {
          submitBtn = fallback;
        }
      }
    }

    if (submitBtn) {
      submitBtn.click();
      return true;
    }

    if (typeof form.requestSubmit === 'function') {
      form.requestSubmit();
      return true;
    } else if (typeof form.submit === 'function') {
      form.submit();
      return true;
    }
    return false;
  }

  const container =
    input.closest?.('fieldset, [role="form"], [role="dialog"], main, body') ??
    input.parentElement ??
    shadowHost?.parentElement;

  if (container) {
    const submitBtn = container.querySelector(
      'button[type="submit"]:not(:disabled), input[type="submit"]:not(:disabled)',
    ) as HTMLButtonElement | HTMLInputElement | null;

    if (submitBtn) {
      if (submitBtn.getAttribute('data-auth-submitting') === 'true') {
        return false;
      }
      submitBtn.setAttribute('data-auth-submitting', 'true');
      setTimeout(() => {
        try {
          submitBtn.removeAttribute('data-auth-submitting');
        } catch {}
      }, 4000);

      submitBtn.click();
      return true;
    }
  }

  return false;
}

/**
 * Determines if auto-submit should run right after autofill:
 * - Never auto-submits when phishing warning or domain block is active.
 * - Respects per-account setting if explicitly set.
 * - Falls back to global setting.
 */
export function shouldAutoSubmit(options: {
  account?: Account;
  settings?: Settings;
  isPhishingWarning?: boolean;
  isDomainBlocked?: boolean;
}): boolean {
  if (options.isPhishingWarning || options.isDomainBlocked) {
    return false;
  }

  if (typeof options.account?.autoSubmit === 'boolean') {
    return options.account.autoSubmit;
  }

  return Boolean(options.settings?.autoSubmitAfterAutofill);
}

/**
 * Fills an OTP code into the best matching single or split input within a document
 * (including nested open Shadow DOM roots), and optionally auto-submits the form.
 */
export function fillOtpInDocument(
  doc: Document,
  code: string,
  options?: { autoSubmit?: boolean },
): OtpFillResult {
  const target = resolveOtpTarget(doc, code.length);
  if (!target) {
    return { filled: false };
  }

  let lastInput: HTMLInputElement;
  if (target.mode === 'split') {
    for (let i = 0; i < target.inputs.length; i++) {
      target.inputs[i].focus?.();
      setNativeInputValue(target.inputs[i], code[i] ?? '');
    }
    lastInput = target.inputs[target.inputs.length - 1];
    lastInput?.focus?.();
  } else {
    target.input.focus?.();
    setNativeInputValue(target.input, code);
    lastInput = target.input;
  }

  let submitted = false;
  if (options?.autoSubmit && lastInput) {
    submitted = triggerFormSubmission(lastInput);
  }

  return {
    filled: true,
    mode: target.mode,
    ...(options?.autoSubmit ? { submitted } : {}),
  };
}

/**
 * Ranks positive frame probe candidates from best to worst.
 */
export function rankAutofillFrames(candidates: FrameProbeCandidate[]): FrameProbeCandidate[] {
  return candidates
    .filter((c) => c.probe.found)
    .sort((a, b) => {
      if (b.probe.score !== a.probe.score) return b.probe.score - a.probe.score;
      const aFocus = Boolean(a.probe.hasFocus);
      const bFocus = Boolean(b.probe.hasFocus);
      if (aFocus !== bFocus) return aFocus ? -1 : 1;
      const aSplit = a.probe.mode === 'split';
      const bSplit = b.probe.mode === 'split';
      if (aSplit !== bSplit) return aSplit ? -1 : 1;
      if ((a.frameId === 0) !== (b.frameId === 0)) return a.frameId === 0 ? -1 : 1;
      return a.frameId - b.frameId;
    });
}

/**
 * Selects the single best frame candidate to receive the OTP code.
 */
export function pickBestAutofillFrame(
  candidates: FrameProbeCandidate[],
): FrameProbeCandidate | null {
  return rankAutofillFrames(candidates)[0] ?? null;
}
