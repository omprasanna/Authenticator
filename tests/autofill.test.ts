import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collectInputsDeep,
  fillOtpInDocument,
  getDeepActiveElement,
  pickBestAutofillFrame,
  probeOtpInDocument,
  rankAutofillFrames,
} from '../src/core/autofill-engine';

interface FakeElementOptions {
  tagName?: string;
  type?: string;
  autocomplete?: string;
  name?: string;
  id?: string;
  placeholder?: string;
  className?: string;
  inputMode?: string;
  maxLength?: number;
  disabled?: boolean;
  readOnly?: boolean;
  attrs?: Record<string, string>;
  rect?: { width: number; height: number };
  style?: { display?: string; visibility?: string; opacity?: string };
  children?: FakeElement[];
  shadowRoot?: FakeRoot | null;
  parentElement?: FakeElement | null;
  textContent?: string;
  labels?: Array<{ textContent: string }>;
}

interface FakeRoot {
  host?: FakeElement;
  activeElement?: FakeElement | null;
  querySelectorAll: (selector: string) => FakeElement[];
  getElementById?: (id: string) => FakeElement | null;
}

class FakeElement {
  tagName: string;
  type: string;
  autocomplete: string;
  name: string;
  id: string;
  placeholder: string;
  className: string;
  inputMode: string;
  maxLength: number;
  disabled: boolean;
  readOnly: boolean;
  value = '';
  attrs: Record<string, string>;
  rect: { width: number; height: number };
  style: { display: string; visibility: string; opacity: string };
  children: FakeElement[];
  shadowRoot: FakeRoot | null;
  parentElement: FakeElement | null;
  parentNode: FakeElement | null;
  textContent: string;
  labels: Array<{ textContent: string }>;
  rootNode: FakeRoot | Document | null = null;
  dispatched: Event[] = [];
  focus = vi.fn();

  constructor(opts: FakeElementOptions = {}) {
    this.tagName = (opts.tagName ?? 'DIV').toUpperCase();
    this.type = opts.type ?? 'text';
    this.autocomplete = opts.autocomplete ?? '';
    this.name = opts.name ?? '';
    this.id = opts.id ?? '';
    this.placeholder = opts.placeholder ?? '';
    this.className = opts.className ?? '';
    this.inputMode = opts.inputMode ?? '';
    this.maxLength = opts.maxLength ?? -1;
    this.disabled = opts.disabled ?? false;
    this.readOnly = opts.readOnly ?? false;
    this.attrs = opts.attrs ?? {};
    this.rect = opts.rect ?? { width: 120, height: 32 };
    this.style = {
      display: opts.style?.display ?? 'block',
      visibility: opts.style?.visibility ?? 'visible',
      opacity: opts.style?.opacity ?? '1',
    };
    this.children = opts.children ?? [];
    this.shadowRoot = opts.shadowRoot ?? null;
    this.parentElement = opts.parentElement ?? null;
    this.parentNode = this.parentElement;
    this.textContent = opts.textContent ?? '';
    this.labels = opts.labels ?? [];

    for (const child of this.children) {
      child.parentElement = this;
      child.parentNode = this;
    }
  }

  getAttribute(key: string): string | null {
    if (key in this.attrs) return this.attrs[key];
    if (key === 'maxlength' && this.maxLength >= 0) return String(this.maxLength);
    return null;
  }

  getBoundingClientRect() {
    return this.rect;
  }

  getRootNode() {
    return this.rootNode;
  }

  dispatchEvent(evt: Event): boolean {
    this.dispatched.push(evt);
    return true;
  }
}

function flattenElements(elements: FakeElement[]): FakeElement[] {
  const out: FakeElement[] = [];
  for (const el of elements) {
    out.push(el);
    if (el.children.length > 0) {
      out.push(...flattenElements(el.children));
    }
  }
  return out;
}

function makeShadowRoot(host: FakeElement, children: FakeElement[], active: FakeElement | null = null): FakeRoot {
  const all = flattenElements(children);
  const root: FakeRoot = {
    host,
    activeElement: active,
    querySelectorAll: () => all,
    getElementById: (id) => all.find((el) => el.id === id) ?? null,
  };
  for (const el of all) {
    el.rootNode = root;
  }
  host.shadowRoot = root;
  return root;
}

function makeDoc(children: FakeElement[], active: FakeElement | null = null): Document {
  const body = new FakeElement({ tagName: 'BODY', children });
  const all = flattenElements(children);
  const doc = {
    body,
    activeElement: active,
    defaultView: {
      getComputedStyle: (el: FakeElement) => el.style,
    },
    querySelectorAll: () => all,
    getElementById: (id: string) => all.find((el) => el.id === id) ?? null,
  } as unknown as Document;
  for (const el of all) {
    el.rootNode = doc;
  }
  return doc;
}

describe('Shadow DOM traversal & deep focus', () => {
  it('collects inputs across nested open shadow roots and tracks deep active element', () => {
    const innerInput = new FakeElement({ tagName: 'INPUT', autocomplete: 'one-time-code' });
    const innerHost = new FakeElement({ tagName: 'OTP-INNER' });
    makeShadowRoot(innerHost, [innerInput], innerInput);

    const outerHost = new FakeElement({ tagName: 'OTP-OUTER' });
    makeShadowRoot(outerHost, [innerHost], innerHost);

    const doc = makeDoc([outerHost], outerHost);

    expect(collectInputsDeep(doc)).toEqual([innerInput as unknown as HTMLInputElement]);
    expect(getDeepActiveElement(doc)).toBe(innerInput);
  });

  it('fills a single OTP input inside nested Shadow DOM with composed events', () => {
    const input = new FakeElement({ tagName: 'INPUT', autocomplete: 'one-time-code' });
    const host = new FakeElement({ tagName: 'AUTH-WIDGET' });
    makeShadowRoot(host, [input]);
    const doc = makeDoc([host]);

    const probe = probeOtpInDocument(doc, 6);
    expect(probe).toMatchObject({ found: true, mode: 'single' });
    expect(probe.score).toBeGreaterThanOrEqual(100);

    const fill = fillOtpInDocument(doc, '482910');
    expect(fill).toEqual({ filled: true, mode: 'single' });
    expect(input.value).toBe('482910');
    expect(input.focus).toHaveBeenCalled();

    const eventTypes = input.dispatched.map((e) => e.type);
    expect(eventTypes).toEqual(['input', 'change', 'keyup']);
    for (const evt of input.dispatched) {
      expect(evt.composed).toBe(true);
      expect(evt.bubbles).toBe(true);
    }
  });

  it('detects and fills split OTP boxes inside a single Shadow DOM root', () => {
    const digits = Array.from({ length: 6 }, () => new FakeElement({ tagName: 'INPUT', maxLength: 1 }));
    const row = new FakeElement({ tagName: 'DIV', children: digits });
    const host = new FakeElement({ tagName: 'OTP-BOXES' });
    makeShadowRoot(host, [row]);
    const doc = makeDoc([host]);

    const fill = fillOtpInDocument(doc, '123456');
    expect(fill).toEqual({ filled: true, mode: 'split' });
    expect(digits.map((d) => d.value)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('detects and fills split OTP boxes across 6 sibling Shadow-DOM digit components', () => {
    const digits: FakeElement[] = [];
    const digitHosts = Array.from({ length: 6 }, () => {
      const inp = new FakeElement({ tagName: 'INPUT', maxLength: 1 });
      digits.push(inp);
      const h = new FakeElement({ tagName: 'OTP-DIGIT' });
      makeShadowRoot(h, [inp]);
      return h;
    });
    const wrapper = new FakeElement({ tagName: 'DIV', children: digitHosts });
    const doc = makeDoc([wrapper]);

    const probe = probeOtpInDocument(doc, 6);
    expect(probe).toMatchObject({ found: true, mode: 'split' });

    const fill = fillOtpInDocument(doc, '654321');
    expect(fill).toEqual({ filled: true, mode: 'split' });
    expect(digits.map((d) => d.value)).toEqual(['6', '5', '4', '3', '2', '1']);
  });

  it('uses labels and data-testid signals and ignores hidden/disabled/readonly inputs', () => {
    const hidden = new FakeElement({
      tagName: 'INPUT',
      autocomplete: 'one-time-code',
      style: { display: 'none' },
    });
    const disabled = new FakeElement({
      tagName: 'INPUT',
      autocomplete: 'one-time-code',
      disabled: true,
    });
    const labeled = new FakeElement({
      tagName: 'INPUT',
      attrs: { 'data-testid': 'mfa-field' },
      labels: [{ textContent: 'Verification code' }],
    });
    const doc = makeDoc([hidden, disabled, labeled]);

    const fill = fillOtpInDocument(doc, '998877');
    expect(fill).toEqual({ filled: true, mode: 'single' });
    expect(hidden.value).toBe('');
    expect(disabled.value).toBe('');
    expect(labeled.value).toBe('998877');
  });

  it('falls back to a deep-focused generic input inside Shadow DOM', () => {
    const focused = new FakeElement({ tagName: 'INPUT', name: 'field1' });
    const host = new FakeElement({ tagName: 'CUSTOM-FIELD' });
    makeShadowRoot(host, [focused], focused);
    const doc = makeDoc([host], host);

    const probe = probeOtpInDocument(doc, 6);
    expect(probe).toMatchObject({ found: true, mode: 'single', hasFocus: true });

    const fill = fillOtpInDocument(doc, '112233');
    expect(fill).toEqual({ filled: true, mode: 'single' });
    expect(focused.value).toBe('112233');
  });

  it('groups split OTP boxes by direct parent before grandparent when an unrelated 1-char input shares the form', () => {
    const digits = Array.from(
      { length: 6 },
      () => new FakeElement({ tagName: 'INPUT', maxLength: 1 }),
    );
    const otpRow = new FakeElement({ tagName: 'DIV', className: 'otp-row', children: digits });
    const unrelated = new FakeElement({ tagName: 'INPUT', maxLength: 1, name: 'middleInitial' });
    const form = new FakeElement({ tagName: 'FORM', children: [otpRow, unrelated] });
    const doc = makeDoc([form]);

    const probe = probeOtpInDocument(doc, 6);
    expect(probe).toMatchObject({ found: true, mode: 'split' });

    const fill = fillOtpInDocument(doc, '314159');
    expect(fill).toEqual({ filled: true, mode: 'split' });
    expect(digits.map((d) => d.value)).toEqual(['3', '1', '4', '1', '5', '9']);
    expect(unrelated.value).toBe('');
  });
});

describe('multi-frame autofill ranking', () => {
  it('picks an iframe with a high-confidence OTP box over a top frame with a weak/missing target', () => {
    const winner = pickBestAutofillFrame([
      { frameId: 0, probe: { found: false, score: 0 } },
      { frameId: 7, probe: { found: true, score: 25, mode: 'single' } },
      { frameId: 42, probe: { found: true, score: 175, mode: 'single', hasFocus: true } },
    ]);

    expect(winner?.frameId).toBe(42);
  });

  it('prefers focused frames on score ties, then split mode, then top frame', () => {
    const ranked = rankAutofillFrames([
      { frameId: 5, probe: { found: true, score: 100, mode: 'single', hasFocus: false } },
      { frameId: 0, probe: { found: true, score: 100, mode: 'single', hasFocus: false } },
      { frameId: 9, probe: { found: true, score: 100, mode: 'split', hasFocus: false } },
      { frameId: 12, probe: { found: true, score: 100, mode: 'single', hasFocus: true } },
    ]);

    expect(ranked.map((r) => r.frameId)).toEqual([12, 9, 0, 5]);
    expect(pickBestAutofillFrame([{ frameId: 0, probe: { found: false, score: 0 } }])).toBeNull();
  });
});

describe('autofillCodeInTab preferredFrameId', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('targets preferredFrameId first and returns without probing all frames when it fills', async () => {
    const executeScript = vi.fn(async () => [{ frameId: 7 }]);
    const sendMessage = vi.fn(async () => ({ filled: true, mode: 'single' }));
    vi.stubGlobal('chrome', {
      scripting: { executeScript },
      tabs: { sendMessage },
    });

    const { autofillCodeInTab } = await import('../src/shared/autofill-client');
    const res = await autofillCodeInTab(1, '482910', { preferredFrameId: 7 });

    expect(res).toEqual({ filled: true, mode: 'single', frameId: 7 });
    expect(executeScript).toHaveBeenCalledTimes(1);
    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 1, frameIds: [7] },
      files: ['content/autofill.js'],
    });
    expect(sendMessage).toHaveBeenCalledWith(
      1,
      { type: 'AUTH_AUTOFILL_CODE', code: '482910' },
      { frameId: 7 },
    );
  });

  it('falls back to allFrames probe-and-fill when preferredFrameId does not fill', async () => {
    const executeScript = vi.fn(async (details: { target: { allFrames?: boolean; frameIds?: number[] } }) =>
      details.target.allFrames ? [{ frameId: 0 }, { frameId: 9 }] : [{ frameId: 7 }],
    );
    const sendMessage = vi.fn(
      async (
        _tabId: number,
        message: { type: string },
        opts: { frameId: number },
      ) => {
        if (message.type === 'AUTH_AUTOFILL_CODE' && opts.frameId === 7) {
          return { filled: false };
        }
        if (message.type === 'AUTH_PROBE_OTP' && opts.frameId === 9) {
          return { found: true, score: 160, mode: 'single', hasFocus: true };
        }
        if (message.type === 'AUTH_PROBE_OTP') {
          return { found: false, score: 0 };
        }
        if (message.type === 'AUTH_AUTOFILL_CODE' && opts.frameId === 9) {
          return { filled: true, mode: 'single' };
        }
        return { filled: false };
      },
    );
    vi.stubGlobal('chrome', {
      scripting: { executeScript },
      tabs: { sendMessage },
    });

    const { autofillCodeInTab } = await import('../src/shared/autofill-client');
    const res = await autofillCodeInTab(1, '482910', { preferredFrameId: 7 });

    expect(res).toEqual({ filled: true, mode: 'single', frameId: 9 });
    expect(executeScript).toHaveBeenCalledTimes(2);
    expect(executeScript).toHaveBeenLastCalledWith({
      target: { tabId: 1, allFrames: true },
      files: ['content/autofill.js'],
    });
  });

  it('falls back to top-frame injection when allFrames rejects', async () => {
    const executeScript = vi.fn(
      async (details: { target: { allFrames?: boolean; frameIds?: number[] } }) => {
        if (details.target.allFrames) {
          throw new Error('Cannot access subframe');
        }
        return [{ frameId: 0 }];
      },
    );
    const sendMessage = vi.fn(async (_tabId: number, message: { type: string }) => {
      if (message.type === 'AUTH_PROBE_OTP') {
        return { found: true, score: 120, mode: 'single', hasFocus: false };
      }
      return { filled: true, mode: 'single' };
    });
    vi.stubGlobal('chrome', {
      scripting: { executeScript },
      tabs: { sendMessage },
    });

    const { autofillCodeInTab } = await import('../src/shared/autofill-client');
    const res = await autofillCodeInTab(1, '482910');

    expect(res).toEqual({ filled: true, mode: 'single', frameId: 0 });
    expect(executeScript).toHaveBeenNthCalledWith(1, {
      target: { tabId: 1, allFrames: true },
      files: ['content/autofill.js'],
    });
    expect(executeScript).toHaveBeenNthCalledWith(2, {
      target: { tabId: 1 },
      files: ['content/autofill.js'],
    });
  });
});
