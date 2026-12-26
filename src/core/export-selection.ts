import type { Account } from './types';

export type ExportScope =
  | { mode: 'all' }
  | { mode: 'folder'; folder: string }
  | { mode: 'selected'; ids: ReadonlySet<string> };

/**
 * Returns sorted unique non-empty folder names and whether any accounts have no folder.
 */
export function getExportFolders(accounts: Account[]): {
  folders: string[];
  hasUncategorized: boolean;
} {
  const folderSet = new Set<string>();
  let hasUncategorized = false;

  for (const acc of accounts) {
    const trimmed = acc.folder.trim();
    if (trimmed) {
      folderSet.add(trimmed);
    } else {
      hasUncategorized = true;
    }
  }

  return {
    folders: Array.from(folderSet).sort((a, b) => a.localeCompare(b)),
    hasUncategorized,
  };
}

/**
 * Filters accounts according to the chosen export scope.
 */
export function selectAccountsForExport(
  accounts: Account[],
  scope: ExportScope,
): Account[] {
  if (scope.mode === 'all') return accounts;
  if (scope.mode === 'folder') {
    const target = scope.folder.trim();
    return accounts.filter((acc) => acc.folder.trim() === target);
  }
  return accounts.filter((acc) => scope.ids.has(acc.id));
}

/**
 * True only when the exported subset covers every account in the vault.
 */
export function isFullVaultExport(
  totalCount: number,
  selectedAccounts: Account[],
): boolean {
  return totalCount > 0 && selectedAccounts.length === totalCount;
}

/**
 * Builds a descriptive export filename reflecting the export scope.
 */
export function buildExportFilename(
  prefix: string,
  extension: string,
  scope: ExportScope,
  dateStamp: string,
): string {
  if (scope.mode === 'all') {
    return `${prefix}-${dateStamp}.${extension}`;
  }
  if (scope.mode === 'folder') {
    const trimmed = scope.folder.trim();
    const slug = trimmed
      ? trimmed
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'folder'
      : 'uncategorized';
    return `${prefix}-${slug}-${dateStamp}.${extension}`;
  }
  return `${prefix}-selected-${scope.ids.size}-${dateStamp}.${extension}`;
}

/**
 * Formats a short label describing a partial export scope, or null for full vault.
 */
export function formatExportScopeLabel(scope: ExportScope): string | null {
  if (scope.mode === 'all') return null;
  if (scope.mode === 'folder') {
    const name = scope.folder.trim();
    return name ? `Folder: ${name}` : 'Uncategorized';
  }
  return `Selected subset (${scope.ids.size})`;
}
