# Authenticator

Free, open-source, local-first 2FA Authenticator browser extension for **Microsoft Edge, Firefox, and Google Chrome** (Manifest V3).

[![Microsoft Edge Add-ons](https://img.shields.io/badge/Microsoft%20Edge-Install%20Extension-0078D7?style=for-the-badge&logo=microsoftedge&logoColor=white)](https://microsoftedge.microsoft.com/addons/detail/authenticator/pcnjlggmbampgokodigpajmmimpilalo)
[![Firefox Add-ons](https://img.shields.io/badge/Firefox-Install%20Add--on-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/en-US/firefox/addon/local-2fa-authenticator/)
[![License: MIT](https://img.shields.io/badge/License-MIT-4f46e5?style=for-the-badge)](./LICENSE)

## Install

### Official Store Listings (Recommended)
- **Microsoft Edge:** [Install from Microsoft Edge Add-ons](https://microsoftedge.microsoft.com/addons/detail/authenticator/pcnjlggmbampgokodigpajmmimpilalo)
- **Mozilla Firefox:** [Install from Firefox Add-ons (AMO)](https://addons.mozilla.org/en-US/firefox/addon/local-2fa-authenticator/)

### Google Chrome / Brave / Vivaldi / Arc

#### Option 1: Prebuilt ZIP from GitHub Releases (Fastest — No Node.js Required)
1. Download the latest `authenticator-v*-chromium.zip` from [GitHub Releases](https://github.com/omprasanna/Authenticator/releases/latest) and extract it to a permanent folder.
2. Open `chrome://extensions` (or `brave://extensions`).
3. Toggle **Developer mode** on (top-right).
4. Click **Load unpacked** and select the extracted folder.

#### Option 2: Clone & Build from Source
1. Clone the repository and build the Chromium package (requires **Node.js 20+**):
   ```bash
   git clone https://github.com/omprasanna/Authenticator.git
   cd Authenticator
   npm ci
   npm run build:chromium
   ```
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `dist/chromium` folder.

---

## Features

- **Live In-Browser QR Screenshot Capture** — Click **Scan** (or press `Alt+Shift+Q`) to drag a selection box over any QR code on the current webpage, or use **Scan Full Screen** for one-click detection.
- **Image Upload, Drag-and-Drop & Clipboard Paste** — Add accounts by uploading a QR image, dragging a file into the popup, pasting an image directly with `Ctrl+V`, or pasting an `otpauth://` URI.
- **Right-Click Context Menu Scan** — Right-click any QR image on a website and select **Scan QR code with Authenticator**.
- **Full OTP Protocol Support** — Standard TOTP (SHA-1, SHA-256, SHA-512; 6–8 digits; custom periods), counter-based HOTP, 5-character Steam Guard, **Battle.net**, and **Yandex OTP** tokens.
- **Anti-Phishing & Domain-Bound Security** — Active-tab **Phishing & Lookalike Domain Guard** warns on punycode/homograph domains (`xn--…`), typosquatted lookalikes, and unencrypted HTTP logins (localhost/LAN excluded). Opt-in **Strict Domain-Lock Mode** (per-account or global) blocks `Alt+Shift+A` and one-click Fill on unmatched domains.
- **Smart Domain Matching & Frictionless Autofill** — Automatically surfaces accounts matching the current website at the top of the popup and fills standard, split-box, Shadow DOM, and iframe 2FA inputs with one click. Includes **Smart Expiry Rollover** (auto-use next code when `< 3s` remain), opt-in **Auto-Submit** after autofill, **Default Account per Domain** designation for `Alt+Shift+A`, and **Most Recently Used** sorting.
- **Optional AES-256-GCM Vault Encryption & Passkey Unlock** — Protect all stored secrets with a master passphrase (PBKDF2-SHA256, 600,000 iterations), configurable auto-lock timer, and optional faster unlock via Windows Hello, Touch ID, or a FIDO2 security key (WebAuthn PRF).
- **Optional Side Panel / Sidebar Mode** — Keeps the compact popup as the default toolbar action, with a one-click button in the popup header to dock Authenticator into the Chrome/Edge Side Panel or Firefox Sidebar.
- **Privacy & Safety Tools** — Privacy Mode to mask codes during screen shares, built-in Recovery Codes & Notes vault (with `.txt` import), 30-day Trash bin with Undo, configurable clipboard auto-clear, and backup reminder nudges.
- **Zero-Tracking Privacy** — Strictly local storage with zero external servers, zero analytics, and zero broad `<all_urls>` site permissions. Opt-in zero-knowledge browser sync only ever stores AES-256-GCM ciphertext in your browser's own `storage.sync`.
- **Backup, Portability & Local Sync** — Export/import AES-256-GCM encrypted `.authbackup.json` backups (full or selective/folder export), **Universal Exporters** (Aegis JSON, 2FAS, Bitwarden, KeePassXC), **Mobile Transfer QR Export** (single `otpauth://` and multi-batch `otpauth-migration://` wizard), **One-Time Encrypted Account Share** (passphrase-encrypted QR/text snippet), **Local Sync Folder Auto-Backup** (File System Access API), printable Emergency Backup Sheet, plaintext `otpauth://` lists, and importers for Aegis (plain & encrypted), 2FAS (plain & encrypted), Google Authenticator, Proton Authenticator, Ente Auth, Bitwarden, 1Password, KeePassXC, **Apple Passwords / iCloud Keychain CSV**, and **Microsoft Authenticator**.
- **Productivity UX & Localization** — Instant search (`/`), keyboard navigation (`↑`/`↓`, `Enter`, `Shift+Enter`, `1`–`9`), global `Alt+Shift+A` instant autofill, right-click Fill/Copy menu, local brand icons with custom colors and locally cached site icons, Compact / Dense View, Vault Manager bulk actions, **Expanded Vault Health** (recovery code coverage, stale 6–12+ month account detection, and manual TOTP clock offset), automatic System / Dark / Light theming, and **13 languages** (`en`, `es`, `fr`, `de`, `hi`, `ja`, `pt-BR`, `zh-CN`, `ko`, `tr`, `pl`, `id`, and RTL `ar`).

---

## Development & Reproducible Builds

### Build Environment Requirements
- **Operating System:** Windows 10/11, macOS, or Linux (x64 / arm64). No OS-specific native compilers or binary toolchains are required.
- **Node.js & npm:** **Node.js 20+** (built and verified with **Node.js v24.14.0** and **npm 11.18.0**). Install Node.js (which includes `npm`) from [https://nodejs.org/](https://nodejs.org/) or via `nvm` (`nvm install 24 && nvm use 24`).

### Step-by-Step Build Commands (for Reviewers & Contributors)

```bash
# 1. Install exact locked dependencies
npm ci

# 2. (Optional) Regenerate PNG icons in public/icons/
npm run generate:icons

# 3. Verify types and run all unit tests
npm run typecheck
npm test

# 4. Build the Firefox Manifest V3 extension into dist/firefox/
npm run build:firefox

# Or build both Chrome/Edge (dist/chromium/) and Firefox (dist/firefox/)
npm run build

# 5. Create store-ready .zip archives in release/
npm run package
```

Build outputs:
- `dist/chromium/` — Manifest V3 build for **Google Chrome**, **Microsoft Edge**, **Brave**, **Vivaldi**, and other Chromium browsers.
- `dist/firefox/` — Manifest V3 build for **Mozilla Firefox 115+** (exact unpacked contents of `release/authenticator-v1.2.2-firefox.zip`).
- `release/authenticator-v1.2.2-chromium.zip` & `release/authenticator-v1.2.2-firefox.zip` — Clean packages ready for GitHub Releases, Edge Add-ons, Chrome Web Store, and Firefox AMO.
- `release/authenticator-v1.2.2-source.zip` — Clean source code archive for Mozilla AMO review (`npm run package:source`).

---

## Load Temporary Add-on in Firefox (Development)

1. Run `npm ci && npm run build:firefox`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.

---

## Security Architecture

- **Cryptography:** Uses the browser's native Web Crypto API (`crypto.subtle`) exclusively—zero third-party cryptography libraries.
- **At-Rest Encryption:** Optional PBKDF2-SHA256 (600,000 iterations, 16-byte random salt) deriving a 256-bit AES-GCM key with a fresh 12-byte random IV on every write.
- **Minimal Permissions:** Requests only `activeTab`, `scripting`, `storage`, `contextMenus`, `alarms`, and `clipboardWrite` (plus Chromium-only `offscreen` and `sidePanel`). Never requests persistent `<all_urls>` host access.
- **Privacy Policy:** See [PRIVACY.md](./PRIVACY.md).
- **Store Listing Kit:** See [CHROMEWEBSTORE.md](./CHROMEWEBSTORE.md) for Chrome Web Store, Edge Add-ons, and Firefox AMO submission metadata.

## License

MIT — see [LICENSE](./LICENSE).
