/**
 * Cross-browser WebExtension API adapter supporting Chrome, Edge, and Firefox MV3.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const ext: typeof chrome = new Proxy({} as typeof chrome, {
  get(_target, prop) {
    const current = (globalThis as any).browser ?? (globalThis as any).chrome;
    return current?.[prop];
  },
});

export async function storageLocalGet<T extends Record<string, unknown>>(
  keys: string | string[],
): Promise<T> {
  return (await ext.storage.local.get(keys)) as T;
}

export async function storageLocalSet(items: Record<string, unknown>): Promise<void> {
  await ext.storage.local.set(items);
}

export async function storageLocalRemove(keys: string | string[]): Promise<void> {
  await ext.storage.local.remove(keys);
}

export async function storageSessionGet<T extends Record<string, unknown>>(
  keys: string | string[],
): Promise<T> {
  if (!ext.storage.session) {
    return {} as T;
  }
  return (await ext.storage.session.get(keys)) as T;
}

export async function storageSessionSet(items: Record<string, unknown>): Promise<void> {
  if (!ext.storage.session) return;
  await ext.storage.session.set(items);
}

export async function storageSessionRemove(keys: string | string[]): Promise<void> {
  if (!ext.storage.session) return;
  await ext.storage.session.remove(keys);
}

export function isStorageSyncAvailable(): boolean {
  return Boolean(ext.storage?.sync);
}

export async function storageSyncGet<T extends Record<string, unknown>>(
  keys: string | string[],
): Promise<T> {
  if (!ext.storage?.sync) {
    return {} as T;
  }
  return (await ext.storage.sync.get(keys)) as T;
}

export async function storageSyncSet(items: Record<string, unknown>): Promise<void> {
  if (!ext.storage?.sync) {
    throw new Error('Browser sync storage is unavailable in this browser.');
  }
  await ext.storage.sync.set(items);
}

export async function storageSyncRemove(keys: string | string[]): Promise<void> {
  if (!ext.storage?.sync) return;
  await ext.storage.sync.remove(keys);
}

export async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await ext.tabs.query({ active: true, currentWindow: true });
  return tabs[0] ?? null;
}

export async function sendRuntimeMessage<T = unknown>(message: unknown): Promise<T> {
  return (await ext.runtime.sendMessage(message)) as T;
}
