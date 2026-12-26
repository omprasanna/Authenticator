import { describe, expect, it } from 'vitest';
import {
  buildExportFilename,
  formatExportScopeLabel,
  getExportFolders,
  isFullVaultExport,
  selectAccountsForExport,
} from '../src/core/export-selection';
import type { Account } from '../src/core/types';

function makeAccount(id: string, folder: string): Account {
  return {
    id,
    type: 'totp',
    issuer: `Svc-${id}`,
    label: `${id}@example.com`,
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: [],
    folder,
    pinned: false,
    order: 0,
    createdAt: 1,
  };
}

describe('export-selection helpers', () => {
  const accounts = [
    makeAccount('1', 'Work'),
    makeAccount('2', 'Finance'),
    makeAccount('3', '  Work  '),
    makeAccount('4', ''),
  ];

  it('extracts sorted unique folder names and tracks uncategorized items', () => {
    expect(getExportFolders(accounts)).toEqual({
      folders: ['Finance', 'Work'],
      hasUncategorized: true,
    });
    expect(getExportFolders([makeAccount('1', 'Work')])).toEqual({
      folders: ['Work'],
      hasUncategorized: false,
    });
  });

  it('filters accounts for all, folder, uncategorized, and selected modes', () => {
    expect(selectAccountsForExport(accounts, { mode: 'all' })).toHaveLength(4);
    expect(
      selectAccountsForExport(accounts, { mode: 'folder', folder: 'Work' }).map((a) => a.id),
    ).toEqual(['1', '3']);
    expect(
      selectAccountsForExport(accounts, { mode: 'folder', folder: '' }).map((a) => a.id),
    ).toEqual(['4']);
    expect(
      selectAccountsForExport(accounts, {
        mode: 'selected',
        ids: new Set(['2', '4', 'deleted-id']),
      }).map((a) => a.id),
    ).toEqual(['2', '4']);
  });

  it('reports full-vault status accurately', () => {
    expect(isFullVaultExport(4, accounts)).toBe(true);
    expect(isFullVaultExport(4, accounts.slice(0, 2))).toBe(false);
    expect(isFullVaultExport(0, [])).toBe(false);
  });

  it('builds descriptive export filenames and scope labels', () => {
    expect(
      buildExportFilename('authenticator-backup', 'authbackup.json', { mode: 'all' }, '2026-12-26'),
    ).toBe('authenticator-backup-2026-12-26.authbackup.json');
    expect(
      buildExportFilename(
        'authenticator-backup',
        'authbackup.json',
        { mode: 'folder', folder: 'My Work / Cloud!' },
        '2026-12-26',
      ),
    ).toBe('authenticator-backup-my-work-cloud-2026-12-26.authbackup.json');
    expect(
      buildExportFilename(
        'authenticator-uris',
        'txt',
        { mode: 'folder', folder: '' },
        '2026-12-26',
      ),
    ).toBe('authenticator-uris-uncategorized-2026-12-26.txt');
    expect(
      buildExportFilename(
        'authenticator-backup',
        'authbackup.json',
        { mode: 'folder', folder: '仕事' },
        '2026-12-26',
      ),
    ).toBe('authenticator-backup-folder-2026-12-26.authbackup.json');
    expect(
      buildExportFilename(
        'authenticator-backup',
        'authbackup.json',
        { mode: 'selected', ids: new Set(['1', '2']) },
        '2026-12-26',
      ),
    ).toBe('authenticator-backup-selected-2-2026-12-26.authbackup.json');

    expect(formatExportScopeLabel({ mode: 'all' })).toBeNull();
    expect(formatExportScopeLabel({ mode: 'folder', folder: 'Work' })).toBe('Folder: Work');
    expect(formatExportScopeLabel({ mode: 'folder', folder: '' })).toBe('Uncategorized');
    expect(
      formatExportScopeLabel({ mode: 'selected', ids: new Set(['1', '2']) }),
    ).toBe('Selected subset (2)');
  });
});
