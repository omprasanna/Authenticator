import { describe, expect, it } from 'vitest';
import {
  createBackupFile,
  decryptVaultWithKey,
  decryptVaultWithPassphrase,
  encryptVaultWithPassphrase,
  exportSessionKey,
  importSessionKey,
  readBackupFile,
} from '../src/core/crypto';
import { parseImportText } from '../src/core/importers';
import type { Account, VaultPayload } from '../src/core/types';

const SAMPLE_ACCOUNTS: Account[] = [
  {
    id: 'acc-1',
    type: 'totp',
    issuer: 'GitHub',
    label: 'user@example.com',
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: ['github.com'],
    folder: 'Work',
    pinned: true,
    order: 0,
    createdAt: 1700000000000,
  },
];

describe('Vault & Backup AES-256-GCM Cryptography', () => {
  it('encrypts and decrypts a vault with PBKDF2 + AES-GCM and session JWK', async () => {
    const payload: VaultPayload = { version: 1, accounts: SAMPLE_ACCOUNTS };
    // Use faster iteration count in unit test while exercising identical code path
    const { envelope, key } = await encryptVaultWithPassphrase(payload, 'correct-horse-battery', 10_000);

    expect(envelope.encrypted).toBe(true);
    expect(envelope.ciphertext).not.toContain('JBSWY3DPEHPK3PXP');

    const { payload: decrypted } = await decryptVaultWithPassphrase(envelope, 'correct-horse-battery');
    expect(decrypted).toEqual(payload);

    // Session JWK export/import round-trip
    const jwk = await exportSessionKey(key);
    const reimported = await importSessionKey(jwk);
    expect(await decryptVaultWithKey(envelope, reimported)).toEqual(payload);
  });

  it('rejects wrong passphrases and tampered ciphertexts', async () => {
    const payload: VaultPayload = { version: 1, accounts: SAMPLE_ACCOUNTS };
    const { envelope } = await encryptVaultWithPassphrase(payload, 'my-secret-pass', 10_000);

    await expect(decryptVaultWithPassphrase(envelope, 'wrong-pass')).rejects.toThrow();

    const tampered = {
      ...envelope,
      ciphertext: envelope.ciphertext.slice(0, -4) + 'AAAA',
    };
    await expect(decryptVaultWithPassphrase(tampered, 'my-secret-pass')).rejects.toThrow();
  });

  it('creates and restores encrypted backup files', async () => {
    const backup = await createBackupFile(SAMPLE_ACCOUNTS, 'backup-pass-123');
    expect(backup.encrypted).toBe(true);
    expect(backup.accounts).toBeUndefined();

    await expect(readBackupFile(backup)).rejects.toThrow('PASSWORD_REQUIRED');
    await expect(readBackupFile(backup, 'wrong')).rejects.toThrow();
    const restored = await readBackupFile(backup, 'backup-pass-123');
    expect(restored).toEqual(SAMPLE_ACCOUNTS);
  });

  it('sanitizes malformed entries on backup import and explains encrypted Aegis backups', async () => {
    const dirtyBackup = JSON.stringify({
      format: 'authenticator-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      encrypted: false,
      accounts: [
        { issuer: 'ValidSite', secret: 'jbsw y3dp ehpk 3pxp' },
        { issuer: 'Corrupted', secret: 'NOT_VALID_0189!' },
      ],
    });
    const { accounts, errors } = await parseImportText(dirtyBackup);
    expect(accounts).toHaveLength(1);
    expect(accounts[0]).toMatchObject({
      issuer: 'ValidSite',
      label: 'ValidSite',
      secret: 'JBSWY3DPEHPK3PXP',
      type: 'totp',
      digits: 6,
      period: 30,
      domains: [],
    });
    expect(errors).toHaveLength(1);

    const encryptedAegis = JSON.stringify({
      version: 1,
      header: { slots: [], params: {} },
      db: 'base64-encrypted-blob',
    });
    const aegisRes = await parseImportText(encryptedAegis);
    expect(aegisRes.accounts).toHaveLength(0);
    expect(aegisRes.errors[0]).toContain('Encrypted Aegis');
  });
});
