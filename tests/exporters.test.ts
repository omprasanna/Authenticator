import { describe, expect, it } from 'vitest';
import {
  export2FasJson,
  exportAegisJson,
  exportBitwardenJson,
  exportKeepassxcCsv,
  exportPlaintextUris,
} from '../src/core/exporters';
import { parseImportText } from '../src/core/importers';
import type { Account } from '../src/core/types';

function createSampleAccounts(): Account[] {
  return [
    {
      id: 'acc-1',
      type: 'totp',
      issuer: 'GitHub',
      label: 'octocat@github.com',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1',
      digits: 6,
      period: 30,
      counter: 0,
      domains: ['github.com'],
      folder: 'Development',
      pinned: true,
      order: 1,
      createdAt: 1700000000000,
      notes: 'Work GitHub account',
    },
    {
      id: 'acc-2',
      type: 'totp',
      issuer: 'Google',
      label: 'user@gmail.com',
      secret: 'HXDMVJECJJWSRB3HWIZR4IFUGFTMXBOZ',
      algorithm: 'SHA-256',
      digits: 8,
      period: 60,
      counter: 0,
      domains: ['google.com', 'accounts.google.com'],
      folder: 'Personal',
      pinned: false,
      order: 2,
      createdAt: 1700000001000,
      notes: 'Personal Google 2FA, with "quotes" and, commas',
    },
    {
      id: 'acc-3',
      type: 'hotp',
      issuer: 'CorpVPN',
      label: 'contractor',
      secret: 'MZXW6YTBOI======',
      algorithm: 'SHA-512',
      digits: 6,
      period: 30,
      counter: 42,
      domains: ['vpn.corp.com'],
      folder: '',
      pinned: false,
      order: 3,
      createdAt: 1700000002000,
    },
  ];
}

describe('Universal Exporters (Zero Vendor Lock-In)', () => {
  it('exports Aegis JSON format and round-trips through Aegis importer', async () => {
    const accounts = createSampleAccounts();
    const jsonStr = exportAegisJson(accounts);

    expect(typeof jsonStr).toBe('string');
    const doc = JSON.parse(jsonStr) as {
      version: number;
      header: unknown;
      db: { version: number; entries: any[]; groups: any[] };
    };

    expect(doc.version).toBe(1);
    expect(doc.header).toEqual({ slots: null, params: null });
    expect(doc.db.version).toBe(1);
    expect(doc.db.entries).toHaveLength(3);
    expect(doc.db.groups).toHaveLength(2); // 'Development' and 'Personal'

    const devGroup = doc.db.groups.find((g) => g.name === 'Development');
    expect(devGroup).toBeDefined();

    const ghEntry = doc.db.entries.find((e) => e.issuer === 'GitHub');
    expect(ghEntry.name).toBe('octocat@github.com');
    expect(ghEntry.info.secret).toBe('JBSWY3DPEHPK3PXP');
    expect(ghEntry.info.algo).toBe('SHA1');
    expect(ghEntry.group).toBe(devGroup.uuid);
    expect(ghEntry.note).toBe('Work GitHub account');
    expect(ghEntry.favorite).toBe(true);

    const vpnEntry = doc.db.entries.find((e) => e.issuer === 'CorpVPN');
    expect(vpnEntry.type).toBe('hotp');
    expect(vpnEntry.info.counter).toBe(42);
    expect(vpnEntry.group).toBeNull();

    // Round-trip verification
    const imported = await parseImportText(jsonStr);
    expect(imported.errors).toHaveLength(0);
    expect(imported.accounts).toHaveLength(3);

    const importedGh = imported.accounts.find((a) => a.issuer === 'GitHub');
    expect(importedGh).toBeDefined();
    expect(importedGh?.secret).toBe('JBSWY3DPEHPK3PXP');
    expect(importedGh?.folder).toBe('Development');
    expect(importedGh?.notes).toBe('Work GitHub account');
    expect(importedGh?.pinned).toBe(true);

    const importedVpn = imported.accounts.find((a) => a.issuer === 'CorpVPN');
    expect(importedVpn?.type).toBe('hotp');
    expect(importedVpn?.counter).toBe(42);
  });

  it('exports 2FAS JSON format and round-trips through 2FAS importer', async () => {
    const accounts = createSampleAccounts();
    const jsonStr = export2FasJson(accounts);

    const doc = JSON.parse(jsonStr) as {
      schemaVersion: number;
      services: any[];
      groups: any[];
    };

    expect(doc.schemaVersion).toBe(4);
    expect(doc.services).toHaveLength(3);
    expect(doc.groups).toHaveLength(2);

    const persGroup = doc.groups.find((g) => g.name === 'Personal');
    expect(persGroup).toBeDefined();

    const googleService = doc.services.find((s) => s.otp.issuer === 'Google');
    expect(googleService.name).toBe('Google');
    expect(googleService.secret).toBe('HXDMVJECJJWSRB3HWIZR4IFUGFTMXBOZ');
    expect(googleService.otp.tokenType).toBe('TOTP');
    expect(googleService.otp.algorithm).toBe('SHA256');
    expect(googleService.otp.digits).toBe(8);
    expect(googleService.otp.period).toBe(60);
    expect(googleService.groupId).toBe(persGroup.id);

    // Round-trip verification
    const imported = await parseImportText(jsonStr);
    expect(imported.errors).toHaveLength(0);
    expect(imported.accounts).toHaveLength(3);

    const importedGoogle = imported.accounts.find((a) => a.issuer === 'Google');
    expect(importedGoogle).toBeDefined();
    expect(importedGoogle?.digits).toBe(8);
    expect(importedGoogle?.period).toBe(60);
    expect(importedGoogle?.algorithm).toBe('SHA-256');
    expect(importedGoogle?.folder).toBe('Personal');
  });

  it('exports Bitwarden JSON format and round-trips through Bitwarden importer', async () => {
    const accounts = createSampleAccounts();
    const jsonStr = exportBitwardenJson(accounts);

    const doc = JSON.parse(jsonStr) as {
      encrypted: boolean;
      folders: any[];
      items: any[];
    };

    expect(doc.encrypted).toBe(false);
    expect(doc.items).toHaveLength(3);
    expect(doc.folders).toHaveLength(2);

    const ghItem = doc.items.find((i) => i.name === 'GitHub');
    expect(ghItem.type).toBe(1);
    expect(ghItem.login.username).toBe('octocat@github.com');
    expect(ghItem.login.totp).toContain('otpauth://totp/');
    expect(ghItem.login.totp).toContain('secret=JBSWY3DPEHPK3PXP');
    expect(ghItem.login.uris[0].uri).toBe('https://github.com');
    expect(ghItem.favorite).toBe(true);

    // Round-trip verification
    const imported = await parseImportText(jsonStr);
    expect(imported.errors).toHaveLength(0);
    expect(imported.accounts).toHaveLength(3);

    const importedGh = imported.accounts.find((a) => a.issuer === 'GitHub');
    expect(importedGh?.secret).toBe('JBSWY3DPEHPK3PXP');
    expect(importedGh?.label).toBe('octocat@github.com');
    expect(importedGh?.folder).toBe('Development');
    expect(importedGh?.domains).toContain('github.com');
    expect(importedGh?.notes).toBe('Work GitHub account');
  });

  it('exports KeePassXC CSV format and round-trips through CSV importer', async () => {
    const accounts = createSampleAccounts();
    const csvStr = exportKeepassxcCsv(accounts);

    expect(csvStr.startsWith('"Group","Title","Username","Password","URL","Notes","TOTP"')).toBe(
      true,
    );
    expect(csvStr).toContain('"Development"');
    expect(csvStr).toContain('"GitHub"');
    expect(csvStr).toContain('"octocat@github.com"');
    expect(csvStr).toContain('otpauth://totp/');

    // Round-trip verification
    const imported = await parseImportText(csvStr);
    expect(imported.errors).toHaveLength(0);
    expect(imported.accounts).toHaveLength(3);

    const importedGoogle = imported.accounts.find((a) => a.issuer === 'Google');
    expect(importedGoogle?.label).toBe('user@gmail.com');
    expect(importedGoogle?.folder).toBe('Personal');
    expect(importedGoogle?.notes).toContain('Personal Google 2FA');
    expect(importedGoogle?.digits).toBe(8);
  });

  it('handles empty account lists gracefully across all formats', () => {
    expect(JSON.parse(exportAegisJson([])).db.entries).toHaveLength(0);
    expect(JSON.parse(export2FasJson([])).services).toHaveLength(0);
    expect(JSON.parse(exportBitwardenJson([])).items).toHaveLength(0);
    expect(exportKeepassxcCsv([]).trim().split('\r\n')).toHaveLength(1);
    expect(exportPlaintextUris([])).toBe('\n');
  });
});
