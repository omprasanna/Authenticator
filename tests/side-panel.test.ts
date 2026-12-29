import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ROOT = process.cwd();

describe('side-panel manifests', () => {
  it('keeps popup as default while declaring optional Chromium sidePanel and Firefox sidebar_action', () => {
    const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifests/base.json'), 'utf8'));
    const chromium = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifests/chromium.json'), 'utf8'));
    const firefox = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifests/firefox.json'), 'utf8'));

    expect(base.action?.default_popup).toBe('popup/index.html');
    expect(chromium.permissions).toContain('sidePanel');
    expect(chromium.side_panel?.default_path).toBe('sidepanel/index.html');

    expect(firefox.sidebar_action?.default_panel).toBe('sidepanel/index.html');
    expect(firefox.sidebar_action?.open_at_install).toBe(false);
  });
});

describe('side-panel helper', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('detects support and opens Chromium sidePanel with windowId, tabId, or windows.getCurrent fallback', async () => {
    const openSpy = vi.fn(async () => {});
    const getCurrentSpy = vi.fn(async () => ({ id: 99 }));
    vi.stubGlobal('chrome', {
      sidePanel: { open: openSpy },
      windows: { getCurrent: getCurrentSpy },
    });

    const { isSidePanelSupported, openSidePanelFromPopup } = await import(
      '../src/shared/side-panel'
    );
    expect(isSidePanelSupported()).toBe(true);

    expect(await openSidePanelFromPopup({ windowId: 7 })).toBe(true);
    expect(openSpy).toHaveBeenLastCalledWith({ windowId: 7 });
    expect(getCurrentSpy).not.toHaveBeenCalled();

    expect(await openSidePanelFromPopup({ tabId: 42 })).toBe(true);
    expect(openSpy).toHaveBeenLastCalledWith({ tabId: 42 });

    expect(await openSidePanelFromPopup()).toBe(true);
    expect(getCurrentSpy).toHaveBeenCalledTimes(1);
    expect(openSpy).toHaveBeenLastCalledWith({ windowId: 99 });
  });

  it('opens Firefox sidebarAction directly and returns false when unsupported', async () => {
    const ffOpen = vi.fn(async () => {});
    vi.stubGlobal('chrome', {
      sidebarAction: { open: ffOpen },
    });

    let mod = await import('../src/shared/side-panel');
    expect(mod.isSidePanelSupported()).toBe(true);
    expect(await mod.openSidePanelFromPopup({ windowId: 12 })).toBe(true);
    expect(ffOpen).toHaveBeenCalledTimes(1);

    vi.resetModules();
    vi.stubGlobal('chrome', {});
    mod = await import('../src/shared/side-panel');
    expect(mod.isSidePanelSupported()).toBe(false);
    expect(await mod.openSidePanelFromPopup()).toBe(false);
  });
});
