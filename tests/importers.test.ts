import { describe, expect, it } from 'vitest';
import { bytesToBase64, createBackupFile } from '../src/core/crypto';
import { mergeImportedAccounts, parseImportText } from '../src/core/importers';
import { bytesToHex, scryptDeriveBytes } from '../src/core/scrypt';
import type { Account } from '../src/core/types';

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'existing-id',
    type: 'totp',
    issuer: 'GitHub',
    label: 'dev@example.com',
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: [],
    folder: '',
    pinned: false,
    order: 0,
    createdAt: 1,
    ...overrides,
  };
}

describe('mergeImportedAccounts', () => {
  it('preserves an incoming id when it does not collide', () => {
    const { added } = mergeImportedAccounts([], [makeAccount({ id: 'free-id' })]);

    expect(added).toHaveLength(1);
    expect(added[0].id).toBe('free-id');
  });

  it('skips exact duplicates and reports the skipped account', () => {
    const existing = [makeAccount({ id: 'same-id' })];
    const incoming = [makeAccount({ id: 'same-id' })];

    const { added, skippedDuplicates, skipped, merged } = mergeImportedAccounts(
      existing,
      incoming,
    );

    expect(added).toHaveLength(0);
    expect(skippedDuplicates).toBe(1);
    expect(skipped).toHaveLength(1);
    expect(skipped[0].id).toBe('same-id');
    expect(merged).toHaveLength(1);
  });

  it('assigns a new id when a renamed account is imported with its old id', () => {
    // The backup was taken before the label was changed, so the fingerprint
    // differs but the stored id still matches the existing account.
    const existing = [makeAccount({ id: 'shared-id', label: 'renamed@example.com' })];
    const incoming = [makeAccount({ id: 'shared-id', label: 'old@example.com' })];

    const { added, skippedDuplicates, merged } = mergeImportedAccounts(existing, incoming);

    expect(skippedDuplicates).toBe(0);
    expect(added).toHaveLength(1);
    expect(added[0].id).not.toBe('shared-id');
    expect(merged).toHaveLength(2);
    expect(new Set(merged.map((a) => a.id)).size).toBe(2);
  });

  it('de-duplicates ids across multiple incoming accounts', () => {
    const incoming = [
      makeAccount({ id: 'duplicate-id', label: 'one' }),
      makeAccount({ id: 'duplicate-id', label: 'two' }),
    ];

    const { added } = mergeImportedAccounts([], incoming);

    expect(added).toHaveLength(2);
    expect(new Set(added.map((a) => a.id)).size).toBe(2);
  });

  it('drops entries whose secret decodes to zero bytes', () => {
    const { added } = mergeImportedAccounts([], [makeAccount({ secret: 'A' })]);

    expect(added).toHaveLength(0);
  });
});

describe('parseImportText', () => {
  it('preserves recoveryCodes and notes through backup round-trip and imports Aegis note', async () => {
    const accountWithRecovery = makeAccount({
      id: 'rec-1',
      recoveryCodes: [
        { id: 'rc-1', code: 'ABCD-1234', used: false },
        { id: 'rc-2', code: 'EFGH-5678', used: true, usedAt: 1700000000000 },
      ],
      notes: 'Primary hardware key fallback',
    });

    const backup = await createBackupFile([accountWithRecovery], 'passphrase-123');
    const restored = await parseImportText(JSON.stringify(backup), 'passphrase-123');

    expect(restored.errors).toHaveLength(0);
    expect(restored.accounts).toHaveLength(1);
    expect(restored.accounts[0].recoveryCodes).toEqual(accountWithRecovery.recoveryCodes);
    expect(restored.accounts[0].notes).toBe('Primary hardware key fallback');

    const aegisJson = JSON.stringify({
      version: 1,
      db: {
        entries: [
          {
            type: 'totp',
            issuer: 'Example',
            name: 'alice@example.com',
            note: 'Stored in Aegis',
            info: { secret: 'JBSWY3DPEHPK3PXP', algo: 'SHA1', digits: 6, period: 30 },
          },
        ],
      },
    });
    const aegisResult = await parseImportText(aegisJson);
    expect(aegisResult.accounts).toHaveLength(1);
    expect(aegisResult.accounts[0].notes).toBe('Stored in Aegis');
  });
});

describe('extended multi-app and encrypted importers', () => {
  it('decrypts encrypted Aegis JSON vault backups using scrypt + AES-256-GCM', async () => {
    const password = 'aegis-test-password';
    const salt = new Uint8Array(32).fill(0x11);
    const slotNonce = new Uint8Array(12).fill(0x22);
    const dbNonce = new Uint8Array(12).fill(0x33);
    const masterKeyBytes = new Uint8Array(32).fill(0x44);

    const n = 1024;
    const r = 8;
    const p = 1;
    const derived = await scryptDeriveBytes(new TextEncoder().encode(password), salt, n, r, p, 32);
    const slotKey = await crypto.subtle.importKey('raw', derived as BufferSource, 'AES-GCM', false, [
      'encrypt',
    ]);
    const wrappedFull = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: slotNonce as BufferSource },
        slotKey,
        masterKeyBytes as BufferSource,
      ),
    );
    const wrappedKey = wrappedFull.slice(0, wrappedFull.length - 16);
    const wrappedTag = wrappedFull.slice(wrappedFull.length - 16);

    const masterKey = await crypto.subtle.importKey(
      'raw',
      masterKeyBytes as BufferSource,
      'AES-GCM',
      false,
      ['encrypt'],
    );
    const dbPlain = JSON.stringify({
      entries: [
        {
          type: 'totp',
          issuer: 'AegisEnc',
          name: 'alice@example.com',
          note: 'Encrypted note',
          info: { secret: 'JBSWY3DPEHPK3PXP', algo: 'SHA256', digits: 6, period: 30 },
        },
      ],
    });
    const dbFull = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: dbNonce as BufferSource },
        masterKey,
        new TextEncoder().encode(dbPlain),
      ),
    );
    const dbCipher = dbFull.slice(0, dbFull.length - 16);
    const dbTag = dbFull.slice(dbFull.length - 16);

    const payload = JSON.stringify({
      version: 1,
      header: {
        slots: [
          {
            type: 1,
            uuid: 'slot-1',
            key: bytesToHex(wrappedKey),
            key_params: { nonce: bytesToHex(slotNonce), tag: bytesToHex(wrappedTag) },
            n,
            r,
            p,
            salt: bytesToHex(salt),
          },
        ],
        params: { nonce: bytesToHex(dbNonce), tag: bytesToHex(dbTag) },
      },
      db: bytesToBase64(dbCipher),
    });

    await expect(parseImportText(payload)).rejects.toThrow('PASSWORD_REQUIRED');
    await expect(parseImportText(payload, 'wrong-password')).rejects.toThrow('Incorrect Aegis');

    const res = await parseImportText(payload, password);
    expect(res.errors).toEqual([]);
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0]).toMatchObject({
      issuer: 'AegisEnc',
      label: 'alice@example.com',
      algorithm: 'SHA-256',
      notes: 'Encrypted note',
    });
  });

  it('decrypts encrypted 2FAS backups and maps groupId to folder', async () => {
    const password = '2fas-test-password';
    const salt = new Uint8Array(16).fill(0xaa);
    const iv = new Uint8Array(12).fill(0xbb);
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(password),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt as BufferSource, iterations: 10_000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt'],
    );
    const servicesJson = JSON.stringify([
      {
        name: 'Cloudflare',
        secret: 'JBSWY3DPEHPK3PXP',
        groupId: 'grp-work',
        otp: { issuer: 'Cloudflare', account: 'ops@example.com', tokenType: 'TOTP', digits: 6, period: 30 },
      },
    ]);
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: iv as BufferSource },
        key,
        new TextEncoder().encode(servicesJson),
      ),
    );
    const backup2Fas = JSON.stringify({
      groups: [{ id: 'grp-work', name: 'Work' }],
      servicesEncrypted: `${bytesToBase64(cipher)}:${bytesToBase64(salt)}:${bytesToBase64(iv)}`,
    });

    await expect(parseImportText(backup2Fas)).rejects.toThrow('PASSWORD_REQUIRED');
    await expect(parseImportText(backup2Fas, 'wrong')).rejects.toThrow('Incorrect 2FAS');

    const res = await parseImportText(backup2Fas, password);
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0]).toMatchObject({
      issuer: 'Cloudflare',
      label: 'ops@example.com',
      folder: 'Work',
    });
  });

  it('imports Proton Authenticator JSON, Ente Auth plaintext metadata, and explains encrypted Ente JSON', async () => {
    const protonJson = JSON.stringify({
      entries: [
        {
          id: 'p1',
          content: {
            uri: 'otpauth://totp/Proton%3Auser%40proton.me?secret=JBSWY3DPEHPK3PXP&issuer=Proton&digits=6&algorithm=SHA1&period=30',
            entry_type: 'Totp',
            name: 'user@proton.me',
          },
          note: 'Proton note',
        },
      ],
    });
    const protonRes = await parseImportText(protonJson);
    expect(protonRes.accounts).toHaveLength(1);
    expect(protonRes.accounts[0]).toMatchObject({
      issuer: 'Proton',
      label: 'user@proton.me',
      notes: 'Proton note',
    });

    const enteTxt = `otpauth://totp/GitHub:dev@example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub&codeDisplay=${encodeURIComponent(
      JSON.stringify({ pinned: true, tags: ['Work'], note: 'Ente note' }),
    )}`;
    const enteRes = await parseImportText(enteTxt);
    expect(enteRes.accounts).toHaveLength(1);
    expect(enteRes.accounts[0]).toMatchObject({
      issuer: 'GitHub',
      pinned: true,
      folder: 'Work',
      notes: 'Ente note',
    });

    const enteEncRes = await parseImportText(
      JSON.stringify({ kdfParams: { memLimit: 65536 }, encryptedData: 'abc' }),
    );
    expect(enteEncRes.accounts).toHaveLength(0);
    expect(enteEncRes.errors[0]).toContain('Ente Auth');
  });

  it('imports Bitwarden JSON (otpauth, steam, bare base32, folders, domains) and explains encrypted Bitwarden', async () => {
    const bwJson = JSON.stringify({
      folders: [{ id: 'f1', name: 'Infra' }],
      items: [
        {
          name: 'AWS',
          folderId: 'f1',
          notes: 'Prod root',
          login: {
            username: 'root@example.com',
            totp: 'JBSWY3DPEHPK3PXP',
            uris: [{ uri: 'https://signin.aws.amazon.com/oauth' }],
          },
        },
        {
          name: 'Steam',
          login: { username: 'gamer', totp: 'steam://JBSWY3DPEHPK3PXP' },
        },
        {
          name: 'NoOtp',
          login: { username: 'skip@example.com', password: 'pw' },
        },
      ],
    });
    const res = await parseImportText(bwJson);
    expect(res.accounts).toHaveLength(2);
    expect(res.accounts[0]).toMatchObject({
      issuer: 'AWS',
      label: 'root@example.com',
      folder: 'Infra',
      notes: 'Prod root',
      domains: ['signin.aws.amazon.com'],
    });
    expect(res.accounts[1]).toMatchObject({
      issuer: 'Steam',
      type: 'steam',
      digits: 5,
    });

    const encBw = await parseImportText(
      JSON.stringify({ encrypted: true, encKeyValidation_DO_NOT_EDIT: 'blob', items: [] }),
    );
    expect(encBw.accounts).toHaveLength(0);
    expect(encBw.errors[0]).toContain('Encrypted Bitwarden');
  });

  it('imports 1Password JSON (.1pux export.data)', async () => {
    const opJson = JSON.stringify({
      accounts: [
        {
          vaults: [
            {
              attrs: { name: 'Engineering' },
              items: [
                {
                  overview: {
                    title: 'Linear',
                    urls: [{ url: 'https://linear.app/login' }],
                  },
                  details: {
                    notesPlain: 'Team SSO',
                    loginFields: [{ designation: 'username', value: 'eng@example.com' }],
                    sections: [
                      {
                        fields: [
                          {
                            value: {
                              totp: 'otpauth://totp/Linear:eng@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Linear',
                            },
                          },
                        ],
                      },
                    ],
                  },
                },
              ],
            },
          ],
        },
      ],
    });
    const res = await parseImportText(opJson);
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0]).toMatchObject({
      issuer: 'Linear',
      label: 'eng@example.com',
      folder: 'Engineering',
      notes: 'Team SSO',
      domains: ['linear.app'],
    });
  });

  it('imports Bitwarden, 1Password, and KeePassXC CSV files with quoted commas/newlines', async () => {
    const bwCsv = [
      'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp',
      'Dev,0,login,"GitLab, Inc.","Line 1\nLine 2",,0,https://gitlab.com,dev@example.com,pw,JBSWY3DPEHPK3PXP',
      'Dev,0,login,No2FA,,,0,https://example.com,u,pw,',
    ].join('\n');
    const bwRes = await parseImportText(bwCsv);
    expect(bwRes.accounts).toHaveLength(1);
    expect(bwRes.accounts[0]).toMatchObject({
      issuer: 'GitLab, Inc.',
      label: 'dev@example.com',
      folder: 'Dev',
      notes: 'Line 1\nLine 2',
      domains: ['gitlab.com'],
    });

    const kpCsv = [
      'Group,Title,Username,Password,URL,Notes,TOTP',
      'Root/Work,Grafana,admin,pw,https://grafana.example.com,Dashboards,"otpauth://totp/Grafana:admin?secret=JBSWY3DPEHPK3PXP&issuer=Grafana"',
    ].join('\n');
    const kpRes = await parseImportText(kpCsv);
    expect(kpRes.accounts).toHaveLength(1);
    expect(kpRes.accounts[0]).toMatchObject({
      issuer: 'Grafana',
      folder: 'Work',
      domains: ['grafana.example.com'],
    });

    const opCsv = [
      'Title,Website,Username,Password,One-Time Password,Notes',
      'Vercel,https://vercel.com,me@example.com,pw,JBSWY3DPEHPK3PXP,Hosting',
    ].join('\n');
    const opRes = await parseImportText(opCsv);
    expect(opRes.accounts).toHaveLength(1);
    expect(opRes.accounts[0]).toMatchObject({
      issuer: 'Vercel',
      label: 'me@example.com',
      domains: ['vercel.com'],
    });
  });

  it('imports KeePassXC XML while stripping History duplicates and decoding entities', async () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<KeePassFile>
  <Root>
    <Group>
      <Entry>
        <String><Key>Title</Key><Value>AT&amp;T</Value></String>
        <String><Key>UserName</Key><Value>owner@example.com</Value></String>
        <String><Key>URL</Key><Value>https://att.com/login</Value></String>
        <String><Key>otp</Key><Value>otpauth://totp/AT%26T:owner@example.com?secret=JBSWY3DPEHPK3PXP&amp;issuer=AT%26T</Value></String>
        <History>
          <Entry>
            <String><Key>Title</Key><Value>Old AT&amp;T</Value></String>
            <String><Key>otp</Key><Value>otpauth://totp/Old:owner@example.com?secret=MZXW6YTBOI&amp;issuer=Old</Value></String>
          </Entry>
        </History>
      </Entry>
    </Group>
  </Root>
</KeePassFile>`;

    const res = await parseImportText(xml);
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0]).toMatchObject({
      issuer: 'AT&T',
      label: 'owner@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      domains: ['att.com'],
    });
  });

  it('preserves KeePass TimeOtp-* parameters, decodes supplementary Unicode entities, and handles empty 1Password JSON', async () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<KeePassFile>
  <Root>
    <Group>
      <Entry>
        <String><Key>Title</Key><Value>Vault &#x1F512;</Value></String>
        <String><Key>UserName</Key><Value>sec@example.com</Value></String>
        <String><Key>TimeOtp-Secret-Base32</Key><Value>JBSWY3DPEHPK3PXP</Value></String>
        <String><Key>TimeOtp-Period</Key><Value>60</Value></String>
        <String><Key>TimeOtp-Length</Key><Value>8</Value></String>
        <String><Key>TimeOtp-Algorithm</Key><Value>HMAC-SHA-256</Value></String>
      </Entry>
    </Group>
  </Root>
</KeePassFile>`;

    const xmlRes = await parseImportText(xml);
    expect(xmlRes.accounts).toHaveLength(1);
    expect(xmlRes.accounts[0]).toMatchObject({
      issuer: 'Vault 🔒',
      label: 'sec@example.com',
      period: 60,
      digits: 8,
      algorithm: 'SHA-256',
    });

    const emptyOp = await parseImportText(
      JSON.stringify({ accounts: [{ vaults: [{ attrs: { name: 'Personal' }, items: [] }] }] }),
    );
    expect(emptyOp.accounts).toHaveLength(0);
    expect(emptyOp.errors[0]).toContain('1Password JSON');
  });
});
