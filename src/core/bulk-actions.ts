import { extractHostname } from './domain-match';
import type { Account } from './types';

export const UNCAT_FOLDER_FILTER = '__UNCAT__';

/**
 * Parses a comma, whitespace, or newline separated list of domains/URLs into
 * unique lowercase hostnames preserving input order.
 */
export function parseDomainsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  for (const token of raw.split(/[,\n\s]+/)) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const normalized = extractHostname(trimmed);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }

  return out;
}

/**
 * Moves selected accounts to the target folder (trimmed; empty string clears folder).
 * Returns the original array reference when no account changes so callers avoid dirty writes.
 */
export function bulkMoveToFolder(
  accounts: Account[],
  selectedIds: ReadonlySet<string>,
  folder: string,
): { accounts: Account[]; changedCount: number } {
  if (selectedIds.size === 0) {
    return { accounts, changedCount: 0 };
  }

  const nextFolder = folder.trim();
  let changedCount = 0;

  const updated = accounts.map((acc) => {
    if (!selectedIds.has(acc.id) || acc.folder === nextFolder) {
      return acc;
    }
    changedCount++;
    return { ...acc, folder: nextFolder };
  });

  if (changedCount === 0) {
    return { accounts, changedCount: 0 };
  }

  return { accounts: updated, changedCount };
}

/**
 * Adds one or more domains to every selected account without duplicating existing entries.
 * Returns the original array reference when no account changes.
 */
export function bulkAddDomains(
  accounts: Account[],
  selectedIds: ReadonlySet<string>,
  domainsInput: string,
): { accounts: Account[]; changedCount: number; parsedDomains: string[] } {
  const parsedDomains = parseDomainsInput(domainsInput);
  if (parsedDomains.length === 0 || selectedIds.size === 0) {
    return { accounts, changedCount: 0, parsedDomains };
  }

  let changedCount = 0;

  const updated = accounts.map((acc) => {
    if (!selectedIds.has(acc.id)) {
      return acc;
    }
    const existingLower = new Set(acc.domains.map((d) => d.trim().toLowerCase()));
    const additions: string[] = [];
    for (const domain of parsedDomains) {
      if (!existingLower.has(domain)) {
        existingLower.add(domain);
        additions.push(domain);
      }
    }
    if (additions.length === 0) {
      return acc;
    }
    changedCount++;
    return { ...acc, domains: [...acc.domains, ...additions] };
  });

  if (changedCount === 0) {
    return { accounts, changedCount: 0, parsedDomains };
  }

  return { accounts: updated, changedCount, parsedDomains };
}

/**
 * Filters accounts for the Vault Manager table by search query and folder selector.
 */
export function filterAccountsForManager(
  accounts: Account[],
  query: string,
  folderFilter: string,
): Account[] {
  const q = query.trim().toLowerCase();

  return accounts.filter((acc) => {
    if (folderFilter === UNCAT_FOLDER_FILTER) {
      if (acc.folder.trim() !== '') return false;
    } else if (folderFilter !== 'ALL') {
      if (acc.folder.trim() !== folderFilter) return false;
    }

    if (!q) return true;
    return (
      acc.issuer.toLowerCase().includes(q) ||
      acc.label.toLowerCase().includes(q) ||
      acc.folder.toLowerCase().includes(q) ||
      acc.domains.some((d) => d.toLowerCase().includes(q))
    );
  });
}
