# Store Listing Kit — Authenticator (Chrome Web Store, Edge Add-ons & Firefox AMO)

> Last Updated: 2027-01-02 (v1.2.3)

## Store Listing

**Extension Name** [REQUIRED]
Authenticator

**Short Description** [REQUIRED]
Generate 2FA codes in your browser with live screen QR capture, image QR upload, encrypted vault lock, and one-click autofill.

**Detailed Description** [REQUIRED]
Authenticator generates two-factor authentication (2FA) codes directly in your browser so you can sign in quickly and securely without reaching for your phone.

Key features:
Live screen QR capture — click Scan (or press Alt+Shift+Q) and drag over any QR code on a webpage, or scan the full screen in one click.
QR image upload and clipboard paste — add accounts by uploading a QR image, dragging a file into the popup, or pressing Ctrl+V to paste a copied QR image.
Right-click QR scanning & autofill — right-click any QR code image to scan it, or right-click any text field to fill or copy a matching 2FA code without opening the popup.
Smart website matching, anti-phishing & one-click autofill — accounts matching the website you are visiting appear at the top with a Fill button that handles standard, split-box, iframe, and embedded login fields, plus full keyboard navigation (↑/↓, Enter, Shift+Enter, 1–9), Alt+Shift+A instant autofill, Default Account per Domain designation, Most Recently Used sorting, Smart Expiry Rollover (auto-use next code when < 3s remain), and opt-in Auto-Submit after autofill. Active-tab Phishing & Lookalike Domain Guard warns on punycode/homograph domains (xn--…), typosquats, and unencrypted HTTP logins, and opt-in Strict Domain-Lock Mode (per-account or global) blocks autofill on unmatched domains.
Optional master passphrase lock & biometric unlock — protect your stored 2FA secrets with strong local encryption, an automatic idle lock timer, and optional faster unlock with Windows Hello, Touch ID, or a FIDO2 security key.
Optional Side Panel / Sidebar mode — keep the compact popup as your default and click the sidebar button anytime to dock Authenticator side-by-side with the webpage.
Privacy & safety tools — Privacy Mode to mask codes during screen shares, a built-in recovery/backup codes and notes vault (with .txt import), a 30-day Trash bin with Undo, configurable clipboard auto-clear, and gentle backup reminders.
Full protocol compatibility — supports standard time-based codes (TOTP, 6 or 8 digits, SHA-1/256/512), counter-based codes (HOTP), Steam Guard, Battle.net, and Yandex OTP codes.
Backup, portability, sync & migration — export and restore password-protected backups (including selective/folder export), universal exporters for Aegis JSON, 2FAS, Bitwarden, and KeePassXC, multi-batch Mobile Transfer QR export (single otpauth:// and batched otpauth-migration:// wizard), One-Time Encrypted Account Share (passphrase-encrypted QR or text snippet), opt-in Local Sync Folder Auto-Backup (File System Access API), printable Emergency Backup Sheet, opt-in encrypted browser sync across your own signed-in browsers, and importers for Google Authenticator, Aegis (plain or encrypted), 2FAS (plain or encrypted), Proton Authenticator, Ente Auth, Bitwarden, 1Password, KeePassXC, Apple Passwords / iCloud Keychain CSV, and Microsoft Authenticator.
Organization & power-user UX — instant search (/), folders, pinned accounts, drag-and-drop reordering, built-in local brand icons with custom badge colors and locally cached site icons, Compact / Dense View for large vaults, bulk actions in Vault Manager, Expanded Vault Health check (recovery coverage, stale 6–12+ month account detection, and manual TOTP clock offset), automatic dark/light themes, and 13 languages (English, Spanish, French, German, Hindi, Japanese, Portuguese [Brazil], Chinese [Simplified], Korean, Turkish, Polish, Indonesian, and RTL Arabic).

How to use:
1. Click the Authenticator icon in your browser toolbar.
2. Click Scan to drag over a 2FA QR code on the active webpage, or click + to upload/paste a QR image or enter a key manually.
3. Click any generated code to copy it, or click Fill to insert it directly into the website's 2FA input.

Privacy first:
Authenticator works 100% offline on your device. It has no servers, no analytics, no accounts, and never requests broad access to all websites you visit. Your secrets stay strictly on your device.

Support and source code:
Free and open-source under the MIT License. Report issues or audit the source code on GitHub.

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Stores 2FA authenticator secrets locally and generates one-time verification codes from QR codes or manual keys for website sign-ins.

**Primary Language** [REQUIRED]
English

---

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `public/icons/icon-128.png` |
| Edge Extension Logo | 300×300 PNG | ✅ Ready | `store-assets/logo-300x300.png` |
| Toolbar Icon 16px | 16×16 PNG | ✅ Ready | `public/icons/icon-16.png` |
| Toolbar Icon 32px | 32×32 PNG | ✅ Ready | `public/icons/icon-32.png` |
| Toolbar Icon 48px | 48×48 PNG | ✅ Ready | `public/icons/icon-48.png` |
| Screenshot 1 [REQUIRED] | 1280×800 PNG (Firefox: 2400×1800) | ✅ Ready | `store-assets/screenshot-1-popup-autofill-1280x800.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 PNG (Firefox: 2400×1800) | ✅ Ready | `store-assets/screenshot-2-qr-capture-1280x800.png` |
| Screenshot 3 [RECOMMENDED] | 1280×800 PNG (Firefox: 2400×1800) | ✅ Ready | `store-assets/screenshot-3-vault-manager-1280x800.png` |
| Screenshot 4 [RECOMMENDED] | 1280×800 PNG (Firefox: 2400×1800) | ✅ Ready | `store-assets/screenshot-4-privacy-compact-recovery-1280x800.png` |
| Screenshot 5 [RECOMMENDED] | 1280×800 PNG (Firefox: 2400×1800) | ✅ Ready | `store-assets/screenshot-5-health-bulk-i18n-1280x800.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 PNG | ✅ Ready | `store-assets/promo-small-440x280.png` |
| Large Promo Tile [OPTIONAL] | 1400×560 PNG | ✅ Ready | `store-assets/promo-large-1400x560.png` |

---

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `activeTab` | permissions | Grants temporary access to only the current tab when the user clicks the extension icon, uses the right-click QR scan menu, or triggers the scan keyboard shortcut. Used to match accounts to the active website, capture the visible area for QR code scanning, and autofill a 2FA code on user click without requiring broad access to all websites. |
| `scripting` | permissions | Injects the on-demand QR selection overlay, right-click image extractor, OTP autofill helper, and confirmation toast exclusively into the active tab when explicitly triggered by the user. |
| `storage` | permissions | Stores the user's local 2FA vault, preferences, and temporary unlocked session key locally on the device. |
| `contextMenus` | permissions | Adds "Scan QR code with Authenticator" on webpage images and "Fill 2FA code" / "Copy 2FA code" on editable inputs. |
| `alarms` | permissions | Powers the user-configurable inactivity auto-lock timer when master passphrase encryption is enabled and optional clipboard auto-clear timer. |
| `clipboardWrite` | permissions | Allows copying 2FA verification codes, recovery codes, and account setup URIs to the clipboard when the user clicks to copy, and clearing them automatically when clipboard auto-clear is enabled. |
| `offscreen` | permissions (Chromium only) | Creates a short-lived offscreen document solely to write copied 2FA codes from the context menu and clear copied 2FA/recovery codes from the clipboard after the configured timeout without requiring the `clipboardRead` permission. |
| `sidePanel` | permissions (Chromium only) | Allows users to optionally dock Authenticator into the browser's built-in side panel by clicking the side panel button in the popup. The popup remains the default toolbar experience. |

---

## Privacy & Data Use

### Data Collection

**Does the extension collect user data?** No

| Data Type | Collected? | Transmitted Off-Device? | Purpose | Shared with Third Parties? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | — | No |
| Health info | No | No | — | No |
| Financial info | No | No | — | No |
| Authentication info | No (stored locally only) | No | Local 2FA code generation | No |
| Personal communications | No | No | — | No |
| Location | No | No | — | No |
| Web history | No | No | — | No |
| User activity | No | No | — | No |
| Website content | No | No | — | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

---

## Privacy Policy

**Privacy Policy URL** [REQUIRED]
Publish `PRIVACY.md` via GitHub (e.g., `https://github.com/<your-username>/Authenticator/blob/main/PRIVACY.md` or GitHub Pages) and paste the live URL into the Chrome Web Store, Edge Add-ons, and Firefox AMO dashboards.

---

## Multi-Store Submission Notes

### Microsoft Edge Add-ons (Free!)
- Upload `release/authenticator-v1.2.3-chromium.zip` at Partner Center (no registration fee).

### Mozilla Firefox Add-ons (AMO — Free!)
- Update `browser_specific_settings.gecko.id` in `manifests/firefox.json` if you want a custom add-on ID, then rebuild and upload `release/authenticator-v1.2.3-firefox.zip`.
- Upload `release/authenticator-v1.2.3-source.zip` when submitting minified builds to AMO, noting build steps: `npm ci && npm run build:firefox`.

### GitHub Releases (Free!)
- Attach `release/authenticator-v1.2.3-chromium.zip`, `release/authenticator-v1.2.3-firefox.zip`, and `release/authenticator-v1.2.3-source.zip` to each GitHub Release.

---

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.2.3 | 2027-01-02 | Replaced GitHub Sponsors Donate link with Buy Me a Coffee (https://buymeacoffee.com/omprasanna) across popup footer, Settings sidebar, and all 13 locale tooltips. | Ready |
| 1.2.2 | 2026-12-30 | Added GitHub Sponsors Donate link with theme-aware WCAG AA contrast and full 13-locale i18n across popup footer and Settings sidebar. | Published |
| 1.2.1 | 2026-12-30 | Enhanced extension icons (16/32/48/128px) with pixel-exact analytical SDF anti-aliasing, richer multi-stop shading, glass bevel, and grounded depth, plus updated 300×300 Edge Store logo across all 13 listings. | Published |
| 1.2.0 | 2026-12-30 | Added Phishing & Lookalike Domain Guard, Strict Domain-Lock Mode (global & per-account), Expanded Vault Health (recovery coverage & stale 6–12+ month accounts via local `lastUsedAt`), multi-batch Mobile Transfer QR export wizard (`otpauth://` & `otpauth-migration://`), Universal Exporters (Aegis, 2FAS, Bitwarden, KeePassXC), One-Time Encrypted Account Share (QR/text), Local Sync Folder Auto-Backup (File System Access API), Smart Expiry Rollover (`< 3s`), opt-in Auto-Submit after autofill, Default Account per Domain & MRU sorting, Apple Passwords/iCloud Keychain CSV & Microsoft Authenticator importers, Battle.net & Yandex OTP support, and 7 new locales (`pt-BR`, `zh-CN`, `ko`, `tr`, `pl`, `id`, RTL `ar`) for 13 total languages. | Published |
| 1.1.1 | 2026-12-29 | Added optional Passkey / Biometric Unlock (WebAuthn PRF) alongside master passphrase (with full-tab unlock fallback) and optional Browser Side Panel / Sidebar Mode (Chrome/Edge `sidePanel` and Firefox `sidebar_action`, keeping the popup as default with a header toggle button). | Ready |
| 1.1.0 | 2026-12-26 | Privacy Mode, recovery codes & notes, 30-day Trash bin, clipboard auto-clear, backup reminders, multi-frame Shadow DOM autofill & keyboard nav, context menu Fill/Copy, opt-in zero-knowledge browser sync, RFC 7914 scrypt & multi-app/encrypted backup importers, printable Emergency Sheet, selective export, local brand icons/custom colors/cached favicons, Compact View, Vault Manager bulk actions, Vault Health & TOTP clock offset, and 6-locale i18n (`en`, `es`, `fr`, `de`, `hi`, `ja`). | Published |
| 1.0.0 | 2026-12-05 | Initial release: TOTP/HOTP/Steam Guard, live screen QR capture, QR image upload/paste, right-click QR scan, smart domain matching, one-click autofill, AES-256-GCM vault encryption & auto-lock, encrypted backups & Google Authenticator migration. | Ready |
