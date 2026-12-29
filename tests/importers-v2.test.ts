import { describe, expect, it } from 'vitest';
import { resolveBrandForAccount } from '../src/core/brand-icons';
import { formatOtpParamsSummary } from '../src/core/emergency-sheet';
import { parseImportText } from '../src/core/importers';
import { generateAccountCode } from '../src/core/otp';
import { buildOtpAuthUri, parseOtpAuthUri } from '../src/core/otpauth';
import type { Account } from '../src/core/types';

describe('Apple Passwords / iCloud Keychain CSV Import', () => {
  it('imports 2FA accounts from standard Apple Passwords CSV with Title,URL,Username,Password,Notes,OTPAuth', async () => {
    const csv = [
      'Title,URL,Username,Password,Notes,OTPAuth',
      'GitHub,https://github.com/login,alice@example.com,supersecret123,Hardware key backup,otpauth://totp/GitHub:alice%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub',
      'Bank,https://bank.example.com,alice_bank,password_only,No 2FA here,',
      'Cloudflare,https://dash.cloudflare.com,ops@example.com,cfpassword,Production admin,otpauth://totp/Cloudflare:ops%40example.com?secret=MZXW6YTBOI&issuer=Cloudflare&digits=8',
    ].join('\n');

    const res = await parseImportText(csv);
    expect(res.errors).toHaveLength(0);
    expect(res.accounts).toHaveLength(2);

    expect(res.accounts[0]).toMatchObject({
      issuer: 'GitHub',
      label: 'alice@example.com',
      secret: 'JBSWY3DPEHPK3PXP',
      domains: ['github.com'],
      notes: 'Hardware key backup',
      digits: 6,
    });

    expect(res.accounts[1]).toMatchObject({
      issuer: 'Cloudflare',
      label: 'ops@example.com',
      secret: 'MZXW6YTBOI',
      domains: ['dash.cloudflare.com'],
      notes: 'Production admin',
      digits: 8,
    });
  });

  it('imports CSV with "Verification Code" column', async () => {
    const csv = [
      'Title,URL,Username,Password,Notes,Verification Code',
      'Apple ID,https://appleid.apple.com,icloud_user,pw123,iCloud recovery,JBSWY3DPEHPK3PXP',
    ].join('\n');

    const res = await parseImportText(csv);
    expect(res.errors).toHaveLength(0);
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0]).toMatchObject({
      issuer: 'Apple ID',
      label: 'icloud_user',
      secret: 'JBSWY3DPEHPK3PXP',
      domains: ['appleid.apple.com'],
      notes: 'iCloud recovery',
    });
  });
});

describe('Microsoft Authenticator Import', () => {
  it('imports Microsoft Authenticator CSV with Account name, Security key, Type, Interval', async () => {
    const csv = [
      'Account name,Security key,Type,Interval',
      'Microsoft:user@outlook.com,JBSWY3DPEHPK3PXP,TOTP,30',
      'Amazon:buyer@domain.com,MZXW6YTBOI,TOTP,60',
    ].join('\n');

    const res = await parseImportText(csv);
    expect(res.errors).toHaveLength(0);
    expect(res.accounts).toHaveLength(2);

    expect(res.accounts[0]).toMatchObject({
      issuer: 'Microsoft',
      label: 'user@outlook.com',
      secret: 'JBSWY3DPEHPK3PXP',
      type: 'totp',
      period: 30,
    });

    expect(res.accounts[1]).toMatchObject({
      issuer: 'Amazon',
      label: 'buyer@domain.com',
      secret: 'MZXW6YTBOI',
      type: 'totp',
      period: 60,
    });
  });

  it('imports Microsoft Authenticator JSON export format', async () => {
    const json = {
      Accounts: [
        {
          Issuer: 'Office 365',
          Account: 'admin@company.com',
          SecretKey: 'JBSWY3DPEHPK3PXP',
          Type: 'TOTP',
          Interval: 30,
          Digits: 6,
          Algorithm: 'SHA1',
        },
      ],
    };

    const res = await parseImportText(JSON.stringify(json));
    expect(res.errors).toHaveLength(0);
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0]).toMatchObject({
      issuer: 'Office 365',
      label: 'admin@company.com',
      secret: 'JBSWY3DPEHPK3PXP',
      digits: 6,
      period: 30,
      algorithm: 'SHA-1',
    });
  });

  it('imports Microsoft Authenticator JSON array export format', async () => {
    const jsonArray = [
      {
        'Account name': 'Azure:dev@cloud.com',
        'Security key': 'JBSWY3DPEHPK3PXP',
        Type: 'TOTP',
      },
    ];

    const res = await parseImportText(JSON.stringify(jsonArray));
    expect(res.errors).toHaveLength(0);
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0]).toMatchObject({
      issuer: 'Azure',
      label: 'dev@cloud.com',
      secret: 'JBSWY3DPEHPK3PXP',
    });
  });
});

describe('Battle.net OTP Protocol Support', () => {
  it('parses Battle.net otpauth URI with default 8 digits', () => {
    const uri =
      'otpauth://totp/Battle.net:gamer%231234?secret=JBSWY3DPEHPK3PXP&issuer=Battle.net&encoder=battlenet';
    const parsed = parseOtpAuthUri(uri);

    expect(parsed.type).toBe('battlenet');
    expect(parsed.issuer).toBe('Battle.net');
    expect(parsed.label).toBe('gamer#1234');
    expect(parsed.digits).toBe(8);
    expect(parsed.period).toBe(30);

    const serialized = buildOtpAuthUri(parsed);
    expect(serialized).toContain('digits=8');
    expect(serialized).toContain('encoder=battlenet');
  });

  it('detects Blizzard issuer as Battle.net type', () => {
    const uri = 'otpauth://totp/Blizzard:player?secret=JBSWY3DPEHPK3PXP&issuer=Blizzard';
    const parsed = parseOtpAuthUri(uri);
    expect(parsed.type).toBe('battlenet');
    expect(parsed.digits).toBe(8);
  });

  it('generates 8-digit Battle.net codes via generateAccountCode', async () => {
    const account: Account = {
      id: 'bnet-1',
      type: 'battlenet',
      issuer: 'Battle.net',
      label: 'gamer#1234',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1',
      digits: 8,
      period: 30,
      counter: 0,
      domains: ['battle.net'],
      folder: '',
      pinned: false,
      order: 0,
      createdAt: 1000,
    };

    const codeInfo = await generateAccountCode(account, 1700000000000);
    expect(codeInfo.code).toHaveLength(8);
    expect(codeInfo.code).toMatch(/^\d{8}$/);

    const brand = resolveBrandForAccount(account);
    expect(brand?.id).toBe('battlenet');
    expect(brand?.color).toBe('#0e86ca');

    const summary = formatOtpParamsSummary(account);
    expect(summary).toBe('Battle.net · 8 digits · 30s');
  });
});

describe('Yandex OTP Protocol Support', () => {
  it('parses yaotp:// scheme URI and detects Yandex issuer', () => {
    const uri = 'yaotp://totp/user%40yandex.com?secret=JBSWY3DPEHPK3PXP&issuer=Yandex';
    const parsed = parseOtpAuthUri(uri);

    expect(parsed.type).toBe('yandex');
    expect(parsed.issuer).toBe('Yandex');
    expect(parsed.label).toBe('user@yandex.com');
    expect(parsed.digits).toBe(8);
    expect(parsed.period).toBe(30);

    const serialized = buildOtpAuthUri(parsed);
    expect(serialized).toContain('digits=8');
    expect(serialized).toContain('encoder=yandex');
  });

  it('parses yaotp URI line in parseImportText', async () => {
    const lines = 'yaotp://totp/alice@ya.ru?secret=JBSWY3DPEHPK3PXP&issuer=Yandex';
    const res = await parseImportText(lines);
    expect(res.errors).toHaveLength(0);
    expect(res.accounts).toHaveLength(1);
    expect(res.accounts[0].type).toBe('yandex');
    expect(res.accounts[0].digits).toBe(8);
  });

  it('generates 8-digit Yandex codes via generateAccountCode', async () => {
    const account: Account = {
      id: 'yandex-1',
      type: 'yandex',
      issuer: 'Yandex',
      label: 'alice@ya.ru',
      secret: 'JBSWY3DPEHPK3PXP',
      algorithm: 'SHA-1',
      digits: 8,
      period: 30,
      counter: 0,
      domains: ['yandex.ru'],
      folder: '',
      pinned: false,
      order: 0,
      createdAt: 1000,
    };

    const codeInfo = await generateAccountCode(account, 1700000000000);
    expect(codeInfo.code).toHaveLength(8);
    expect(codeInfo.code).toMatch(/^\d{8}$/);

    const brand = resolveBrandForAccount(account);
    expect(brand?.id).toBe('yandex');
    expect(brand?.color).toBe('#fc3f1d');

    const summary = formatOtpParamsSummary(account);
    expect(summary).toBe('Yandex · 8 digits · 30s · SHA-1');
  });
});
