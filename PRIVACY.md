# Privacy Policy — Authenticator

**Last Updated:** 2026-12-30

## Overview

Authenticator is a free, open-source two-factor authentication (2FA) browser extension designed with a strict local-first, zero-data-collection architecture.

## Data Collection & Storage

- **No Personal Data Collected:** Authenticator does **not** collect, transmit, sell, or share any personal information, browsing history, website content, analytics, telemetry, or 2FA secrets.
- **100% Local Processing:** All QR code scanning, image decoding, 2FA token generation, and vault encryption happen entirely offline on your device inside your browser.
- **Local Storage Only:** Your 2FA accounts, recovery codes, notes, and preferences are stored solely in your browser's local extension storage. If you enable vault encryption, your secrets are encrypted with AES-256-GCM before being saved locally.
- **Optional Zero-Knowledge Browser Sync:** Sync is **off by default**. If you explicitly enable it while vault encryption is active, only the AES-256-GCM encrypted vault payload is stored in your browser's own built-in `storage.sync` account space—never on any third-party server, and never unencrypted.
- **Optional Passkey / Biometric Unlock:** When enabled, the wrapped vault key and WebAuthn credential metadata are stored strictly in local extension storage on this device and are never synced or transmitted off-device.
- **Local Anti-Phishing & Usage Timestamps:** Active-tab hostname checks (punycode, lookalike detection, and non-HTTPS warnings) and per-account `lastUsedAt` usage timestamps run and stay strictly on your device with zero background tab tracking and zero external lookups.
- **Locally Cached Site Icons:** Fallback site favicons are rasterized and cached locally in extension storage only when you open the popup on a matching website. Authenticator makes zero remote favicon requests when opening the popup or settings page.
- **Temporary Screenshots:** When you initiate a live QR code screen capture or right-click QR scan, a screenshot of the current visible tab is processed strictly in memory to extract the QR code and is immediately discarded afterward. Screenshots are never saved to disk or transmitted anywhere.
- **No Third-Party Services:** Authenticator makes zero external network requests to any Authenticator or analytics server and includes no third-party tracking scripts or SDKs.

## Backups & Exports

When you explicitly export a backup file (including Aegis, 2FAS, Bitwarden, or KeePassXC formats) or display a migration QR code, that file or QR code is created locally on your device under your direct control. Optional **Local Sync Folder Auto-Backup** writes AES-256-GCM encrypted `.authbackup.json` snapshots directly to a local directory you select via the browser's File System Access API (zero OAuth flows or cloud APIs). **One-Time Encrypted Account Share** encrypts an individual account locally using a passphrase you choose before generating a QR code or text snippet.

## Contact & Source Code

Authenticator is open source under the MIT License. You can inspect the complete source code or report privacy/security questions on the project's GitHub repository.
