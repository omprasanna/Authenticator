# Store Listing Kit — Authenticator (Chrome Web Store, Edge Add-ons & Firefox AMO)

> Last Updated: 2026-12-26 (v1.1.0)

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
Right-click QR scanning — right-click any QR code image on a website and choose "Scan QR code with Authenticator".
Smart website matching and one-click autofill — accounts matching the website you are visiting appear at the top with a Fill button that enters your code automatically.
Optional master passphrase lock — protect your stored 2FA secrets with strong local encryption and an automatic idle lock timer.
Full protocol compatibility — supports standard time-based codes (TOTP, 6 or 8 digits, SHA-1/256/512), counter-based codes (HOTP), and Steam Guard codes.
Backup and migration — export and restore password-protected backup files, import or export Google Authenticator migration QR codes, and import backups from Aegis or 2FAS.
Clean organization — instant search, folders, pinned accounts, drag-and-drop reordering, next-code preview, account QR code display, and automatic dark/light themes.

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
- Upload `release/authenticator-v1.1.0-chromium.zip` at Partner Center (no registration fee).

### Mozilla Firefox Add-ons (AMO — Free!)
- Update `browser_specific_settings.gecko.id` in `manifests/firefox.json` if you want a custom add-on ID, then rebuild and upload `release/authenticator-v1.1.0-firefox.zip`.
- Upload `release/authenticator-v1.1.0-source.zip` when submitting minified builds to AMO, noting build steps: `npm ci && npm run build:firefox`.

### GitHub Releases (Free!)
- Attach `release/authenticator-v1.1.0-chromium.zip`, `release/authenticator-v1.1.0-firefox.zip`, and `release/authenticator-v1.1.0-source.zip` to each GitHub Release.

---

## Version History

| Version | Date | Changes | Status |
|---------|------|---------|--------|
| 1.1.0 | 2026-12-26 | Privacy Mode, recovery codes & notes, 30-day Trash bin, clipboard auto-clear, backup reminders, multi-frame Shadow DOM autofill & keyboard nav, context menu Fill/Copy, opt-in zero-knowledge browser sync, RFC 7914 scrypt & multi-app/encrypted backup importers, printable Emergency Sheet, selective export, local brand icons/custom colors/cached favicons, Compact View, Vault Manager bulk actions, Vault Health & TOTP clock offset, and 6-locale i18n (`en`, `es`, `fr`, `de`, `hi`, `ja`). | Published |
| 1.0.0 | 2026-12-05 | Initial release: TOTP/HOTP/Steam Guard, live screen QR capture, QR image upload/paste, right-click QR scan, smart domain matching, one-click autofill, AES-256-GCM vault encryption & auto-lock, encrypted backups & Google Authenticator migration. | Ready |
