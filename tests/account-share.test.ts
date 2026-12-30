import { describe, expect, it } from 'vitest';
import {
  createEncryptedAccountShare,
  decryptAccountShare,
  isEncryptedAccountShare,
} from '../src/core/account-share';
import { parseImportText } from '../src/core/importers';
import type { Account } from '../src/core/types';

describe('account-share', () => {
  const sampleAccount: Account = {
    id: 'test-id-123',
    type: 'totp',
    issuer: 'GitHub',
    label: 'alice@example.com',
    secret: 'JBSWY3DPEHPK3PXP',
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
    counter: 0,
    domains: ['github.com'],
    folder: 'Work',
    notes: 'Primary dev account',
    recoveryCodes: [
      { id: 'rc-1', code: 'abcde-12345', used: false },
      { id: 'rc-2', code: 'fghij-67890', used: false },
    ],
    pinned: true,
    order: 1,
    createdAt: 1700000000000,
  };

  const passphrase = 'correct-horse-battery-staple';

  describe('isEncryptedAccountShare', () => {
    it('detects valid encrypted share formats', () => {
      expect(isEncryptedAccountShare('authshare://v1?s=abc&i=def&c=ghi')).toBe(true);
      expect(isEncryptedAccountShare('AUTHARE1:salt:iv:1000:cipher')).toBe(true);
      expect(
        isEncryptedAccountShare(
          '-----BEGIN AUTHENTICATOR ENCRYPTED SHARE-----\nauthshare://v1?s=a\n-----END AUTHENTICATOR ENCRYPTED SHARE-----',
        ),
      ).toBe(true);
      expect(
        isEncryptedAccountShare('{"format":"authenticator-share","version":1,"salt":"a"}'),
      ).toBe(true);
    });

    it('rejects regular URIs and arbitrary text', () => {
      expect(isEncryptedAccountShare('otpauth://totp/GitHub:user?secret=JBSWY3DPEHPK3PXP')).toBe(false);
      expect(isEncryptedAccountShare('otpauth-migration://offline?data=...')).toBe(false);
      expect(isEncryptedAccountShare('https://example.com')).toBe(false);
      expect(isEncryptedAccountShare('')).toBe(false);
      expect(isEncryptedAccountShare('random plaintext string')).toBe(false);
    });
  });

  describe('createEncryptedAccountShare & decryptAccountShare', () => {
    it('requires a passphrase with at least 4 characters for encryption', async () => {
      await expect(
        createEncryptedAccountShare(sampleAccount, '123'),
      ).rejects.toThrow('Passphrase must be at least 4 characters');
    });

    it('encrypts and round-trips via authshare:// URI token', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      expect(share.token).toMatch(/^authshare:\/\/v1\?/);
      expect(share.envelope.format).toBe('authenticator-share');
      expect(share.envelope.version).toBe(1);

      const decrypted = await decryptAccountShare(share.token, passphrase);
      expect(decrypted.issuer).toBe('GitHub');
      expect(decrypted.label).toBe('alice@example.com');
      expect(decrypted.secret).toBe('JBSWY3DPEHPK3PXP');
      expect(decrypted.type).toBe('totp');
      expect(decrypted.algorithm).toBe('SHA-1');
      expect(decrypted.digits).toBe(6);
      expect(decrypted.period).toBe(30);
      expect(decrypted.domains).toEqual(['github.com']);
      expect(decrypted.folder).toBe('Work');
      expect(decrypted.notes).toBe('Primary dev account');
      expect(decrypted.recoveryCodes?.map((r) => r.code)).toEqual(['abcde-12345', 'fghij-67890']);
    });

    it('decrypts from chat snippet format', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      expect(share.snippet).toContain('BEGIN AUTHENTICATOR ENCRYPTED SHARE');
      expect(share.snippet).toContain('END AUTHENTICATOR ENCRYPTED SHARE');

      const decrypted = await decryptAccountShare(share.snippet, passphrase);
      expect(decrypted.secret).toBe(sampleAccount.secret);
      expect(decrypted.label).toBe(sampleAccount.label);
    });

    it('decrypts from JSON envelope format', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      const jsonStr = JSON.stringify(share.envelope);

      const decrypted = await decryptAccountShare(jsonStr, passphrase);
      expect(decrypted.secret).toBe(sampleAccount.secret);
    });

    it('rejects decryption when passphrase is missing', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      await expect(decryptAccountShare(share.token, '')).rejects.toThrow('PASSWORD_REQUIRED');
      await expect(decryptAccountShare(share.token, undefined)).rejects.toThrow('PASSWORD_REQUIRED');
    });

    it('rejects decryption when passphrase is incorrect', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      await expect(
        decryptAccountShare(share.token, 'wrong-password-123'),
      ).rejects.toThrow('Incorrect passphrase or corrupted share payload');
    });

    it('rejects tampered ciphertext', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      const envelope = { ...share.envelope };
      // Tamper with the ciphertext base64
      const chars = envelope.ciphertext.split('');
      chars[0] = chars[0] === 'A' ? 'B' : 'A';
      envelope.ciphertext = chars.join('');

      await expect(
        decryptAccountShare(JSON.stringify(envelope), passphrase),
      ).rejects.toThrow('Incorrect passphrase or corrupted share payload');
    });

    it('rejects tampered IV or salt', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      const envelope = { ...share.envelope };
      const ivChars = envelope.iv.split('');
      ivChars[0] = ivChars[0] === 'A' ? 'B' : 'A';
      envelope.iv = ivChars.join('');

      await expect(
        decryptAccountShare(JSON.stringify(envelope), passphrase),
      ).rejects.toThrow('Incorrect passphrase or corrupted share payload');
    });

    it('rejects out-of-range or non-integer PBKDF2 iterations', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      for (const badIter of [1, -5, 1.5, 999_999_999]) {
        const envelope = { ...share.envelope, iterations: badIter };
        await expect(
          decryptAccountShare(JSON.stringify(envelope), passphrase),
        ).rejects.toThrow(/Invalid PBKDF2 iterations/);
      }
      const badUri = share.token.replace('iter=10000', 'iter=999999999');
      await expect(decryptAccountShare(badUri, passphrase)).rejects.toThrow(
        /Invalid PBKDF2 iterations/,
      );
      await expect(
        createEncryptedAccountShare(sampleAccount, passphrase, 1),
      ).rejects.toThrow(/Invalid PBKDF2 iterations/);
    });
  });

  describe('integration with parseImportText', () => {
    it('successfully imports encrypted share token via parseImportText', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      const res = await parseImportText(share.token, passphrase);
      expect(res.errors).toEqual([]);
      expect(res.accounts).toHaveLength(1);
      expect(res.accounts[0].secret).toBe(sampleAccount.secret);
      expect(res.accounts[0].issuer).toBe(sampleAccount.issuer);
    });

    it('successfully imports encrypted share snippet via parseImportText', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      const res = await parseImportText(share.snippet, passphrase);
      expect(res.errors).toEqual([]);
      expect(res.accounts).toHaveLength(1);
      expect(res.accounts[0].secret).toBe(sampleAccount.secret);
    });

    it('throws PASSWORD_REQUIRED when importing without password', async () => {
      const share = await createEncryptedAccountShare(sampleAccount, passphrase, 10_000);
      await expect(parseImportText(share.token)).rejects.toThrow('PASSWORD_REQUIRED');
    });
  });
});
