# Privacy Policy — Authenticator

**Last Updated:** 2026-12-05

## Overview

Authenticator is a free, open-source two-factor authentication (2FA) browser extension designed with a strict local-first, zero-data-collection architecture.

## Data Collection & Storage

- **No Personal Data Collected:** Authenticator does **not** collect, transmit, sell, or share any personal information, browsing history, website content, analytics, telemetry, or 2FA secrets.
- **100% Local Processing:** All QR code scanning, image decoding, 2FA token generation, and vault encryption happen entirely offline on your device inside your browser.
- **Local Storage Only:** Your 2FA accounts and preferences are stored solely in your browser's local extension storage. If you enable vault encryption, your secrets are encrypted with AES-256-GCM before being saved locally.
- **Temporary Screenshots:** When you initiate a live QR code screen capture or right-click QR scan, a screenshot of the current visible tab is processed strictly in memory to extract the QR code and is immediately discarded afterward. Screenshots are never saved to disk or transmitted anywhere.
- **No Third-Party Services:** Authenticator makes zero external network requests and includes no third-party tracking scripts or SDKs.

## Backups & Exports

When you explicitly export a backup file or display a migration QR code, that file or QR code is created locally on your device under your direct control.

## Contact & Source Code

Authenticator is open source under the MIT License. You can inspect the complete source code or report privacy/security questions on the project's GitHub repository.
