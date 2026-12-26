import { describe, expect, it, vi } from 'vitest';
import {
  computeClipboardClearDelaySeconds,
  formatClipboardClearLabel,
} from '../src/core/clipboard';
import { clearDomClipboard, writeDomClipboard } from '../src/shared/clipboard';

describe('clipboard policy helpers', () => {
  it('computes auto-clear delays for disabled, expiry, fixed, and invalid settings', () => {
    expect(computeClipboardClearDelaySeconds(0, 20)).toBeNull();
    expect(computeClipboardClearDelaySeconds(Number.NaN, 20)).toBeNull();
    expect(computeClipboardClearDelaySeconds(-5, 20)).toBeNull();

    // Expiry mode (-1)
    expect(computeClipboardClearDelaySeconds(-1, 22)).toBe(22);
    expect(computeClipboardClearDelaySeconds(-1, 2)).toBe(5);
    expect(computeClipboardClearDelaySeconds(-1, 1.2)).toBe(5);
    expect(computeClipboardClearDelaySeconds(-1, undefined)).toBe(30);
    expect(computeClipboardClearDelaySeconds(-1, 0)).toBe(30);

    // Fixed delay mode
    expect(computeClipboardClearDelaySeconds(15)).toBe(15);
    expect(computeClipboardClearDelaySeconds(30)).toBe(30);
    expect(computeClipboardClearDelaySeconds(60)).toBe(60);
    expect(computeClipboardClearDelaySeconds(2)).toBe(5);
    expect(computeClipboardClearDelaySeconds(999)).toBe(300);
  });

  it('formats human-readable labels', () => {
    expect(formatClipboardClearLabel(0)).toBe('Disabled');
    expect(formatClipboardClearLabel(-1)).toBe('When code expires');
    expect(formatClipboardClearLabel(30)).toBe('After 30s');
  });
});

describe('clearDomClipboard', () => {
  it('clears clipboard via navigator.clipboard.writeText when allowed', async () => {
    const writeText = vi.fn(async () => {});
    const nav = { clipboard: { writeText } } as unknown as Navigator;

    const ok = await clearDomClipboard(undefined, nav);
    expect(ok).toBe(true);
    expect(writeText).toHaveBeenCalledWith('');
  });

  it('falls back to copy event + execCommand when writeText rejects', async () => {
    const writeText = vi.fn(async () => {
      throw new Error('NotAllowedError');
    });
    const nav = { clipboard: { writeText } } as unknown as Navigator;

    const listeners = new Map<string, Array<(event: ClipboardEvent) => void>>();
    const textarea = {
      value: '',
      style: {} as CSSStyleDeclaration,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      remove: vi.fn(),
    };
    const setData = vi.fn();
    const preventDefault = vi.fn();

    const doc = {
      body: {
        appendChild: vi.fn(),
      },
      createElement: vi.fn(() => textarea),
      addEventListener: vi.fn((type: string, cb: (event: ClipboardEvent) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(cb);
        listeners.set(type, list);
      }),
      removeEventListener: vi.fn((type: string, cb: (event: ClipboardEvent) => void) => {
        const list = listeners.get(type) ?? [];
        listeners.set(
          type,
          list.filter((fn) => fn !== cb),
        );
      }),
      execCommand: vi.fn(() => {
        const evt = {
          clipboardData: { setData },
          preventDefault,
        } as unknown as ClipboardEvent;
        for (const cb of listeners.get('copy') ?? []) {
          cb(evt);
        }
        return true;
      }),
    } as unknown as Document;

    const ok = await clearDomClipboard(doc, nav);
    expect(ok).toBe(true);
    expect(setData).toHaveBeenCalledWith('text/plain', '');
    expect(preventDefault).toHaveBeenCalled();
    expect(textarea.remove).toHaveBeenCalled();
    expect(listeners.get('copy')).toEqual([]);
  });

  it('writes non-empty text via writeText and copy-event fallback', async () => {
    const writeText = vi.fn(async () => {});
    const navOk = { clipboard: { writeText } } as unknown as Navigator;
    expect(await writeDomClipboard('482910', undefined, navOk)).toBe(true);
    expect(writeText).toHaveBeenCalledWith('482910');

    const navReject = {
      clipboard: {
        writeText: vi.fn(async () => {
          throw new Error('NotAllowedError');
        }),
      },
    } as unknown as Navigator;

    const listeners = new Map<string, Array<(event: ClipboardEvent) => void>>();
    const textarea = {
      value: '',
      style: {} as CSSStyleDeclaration,
      setAttribute: vi.fn(),
      focus: vi.fn(),
      select: vi.fn(),
      remove: vi.fn(),
    };
    const setData = vi.fn();
    const doc = {
      body: { appendChild: vi.fn() },
      createElement: vi.fn(() => textarea),
      addEventListener: vi.fn((type: string, cb: (event: ClipboardEvent) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(cb);
        listeners.set(type, list);
      }),
      removeEventListener: vi.fn((type: string, cb: (event: ClipboardEvent) => void) => {
        const list = listeners.get(type) ?? [];
        listeners.set(
          type,
          list.filter((fn) => fn !== cb),
        );
      }),
      execCommand: vi.fn(() => {
        const evt = {
          clipboardData: { setData },
          preventDefault: vi.fn(),
        } as unknown as ClipboardEvent;
        for (const cb of listeners.get('copy') ?? []) cb(evt);
        return true;
      }),
    } as unknown as Document;

    expect(await writeDomClipboard('482910', doc, navReject)).toBe(true);
    expect(setData).toHaveBeenCalledWith('text/plain', '482910');
    expect(textarea.remove).toHaveBeenCalled();
  });
});
