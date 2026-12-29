import { ext } from './browser';

export type UiSurface = 'popup' | 'sidepanel';

interface SidePanelApiLike {
  open?: (options: { windowId?: number; tabId?: number }) => Promise<void>;
}

interface SidebarActionApiLike {
  open?: () => Promise<void>;
}

interface WindowsApiLike {
  getCurrent?: () => Promise<{ id?: number }>;
}

function getExtSideApis(): {
  sidePanel?: SidePanelApiLike;
  sidebarAction?: SidebarActionApiLike;
  windows?: WindowsApiLike;
} {
  return ext as unknown as {
    sidePanel?: SidePanelApiLike;
    sidebarAction?: SidebarActionApiLike;
    windows?: WindowsApiLike;
  };
}

/**
 * Returns true when the current browser exposes a programmatic Side Panel / Sidebar API.
 */
export function isSidePanelSupported(): boolean {
  const { sidePanel, sidebarAction } = getExtSideApis();
  return typeof sidePanel?.open === 'function' || typeof sidebarAction?.open === 'function';
}

/**
 * Opens the browser Side Panel (Chromium) or Sidebar (Firefox) from a popup user gesture.
 * Avoids any `await` before the native open call whenever possible to preserve user activation.
 */
export async function openSidePanelFromPopup(options?: {
  windowId?: number | null;
  tabId?: number | null;
}): Promise<boolean> {
  const { sidePanel, sidebarAction, windows } = getExtSideApis();

  if (typeof sidebarAction?.open === 'function') {
    await sidebarAction.open();
    return true;
  }

  if (typeof sidePanel?.open === 'function') {
    if (typeof options?.windowId === 'number') {
      await sidePanel.open({ windowId: options.windowId });
      return true;
    }
    if (typeof options?.tabId === 'number') {
      await sidePanel.open({ tabId: options.tabId });
      return true;
    }
    const win = await windows?.getCurrent?.();
    if (typeof win?.id === 'number') {
      await sidePanel.open({ windowId: win.id });
      return true;
    }
  }

  return false;
}
