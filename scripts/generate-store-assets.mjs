import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import QRCode from 'qrcode';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'store-assets');
fs.mkdirSync(OUT_DIR, { recursive: true });

function findBrowser() {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('Could not locate Chrome or Edge executable for headless rendering');
}

const BROWSER = findBrowser();

function renderHtmlToPng(html, width, height, outPath, scaleFactor = 1) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-store-asset-'));
  const htmlPath = path.join(tmpDir, 'index.html');
  const profileDir = path.join(tmpDir, 'profile');
  fs.writeFileSync(htmlPath, html, 'utf8');
  const logicalW = Math.round(width / scaleFactor);
  const logicalH = Math.round(height / scaleFactor);
  try {
    execFileSync(
      BROWSER,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--hide-scrollbars',
        `--force-device-scale-factor=${scaleFactor}`,
        `--user-data-dir=${profileDir}`,
        `--window-size=${logicalW},${logicalH}`,
        `--screenshot=${outPath}`,
        pathToFileURL(htmlPath).href,
      ],
      { stdio: 'pipe', timeout: 30_000 },
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const buf = fs.readFileSync(outPath);
  const actualW = buf.readUInt32BE(16);
  const actualH = buf.readUInt32BE(20);
  if (actualW !== width || actualH !== height) {
    throw new Error(
      `Dimension mismatch for ${path.basename(outPath)}: expected ${width}x${height}, got ${actualW}x${actualH}`,
    );
  }
  console.log(`Generated ${path.relative(ROOT, outPath)} (${actualW}x${actualH}, ${buf.length} bytes)`);
}

// Crisp SVG emblem matching our generated PNG icon pixel-for-pixel
function brandLogoSvg(size = 300) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">
    <defs>
      <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#4f46e5"/>
        <stop offset="100%" stop-color="#6d28d9"/>
      </linearGradient>
      <linearGradient id="sheen" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.2"/>
        <stop offset="50%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect x="6" y="6" width="116" height="116" rx="28" fill="url(#bgGrad)"/>
    <rect x="6" y="6" width="116" height="116" rx="28" fill="url(#sheen)"/>
    <rect x="7" y="7" width="114" height="114" rx="27" fill="none" stroke="rgba(224,231,255,0.32)" stroke-width="2"/>
    <!-- Top-left finder -->
    <rect x="27" y="27" width="32" height="32" rx="6" fill="none" stroke="#ffffff" stroke-width="7"/>
    <rect x="38" y="38" width="10" height="10" rx="2.5" fill="#ffffff"/>
    <!-- Top-right finder -->
    <rect x="69" y="27" width="32" height="32" rx="6" fill="none" stroke="#ffffff" stroke-width="7"/>
    <rect x="80" y="38" width="10" height="10" rx="2.5" fill="#ffffff"/>
    <!-- Bottom-left finder -->
    <rect x="27" y="69" width="32" height="32" rx="6" fill="none" stroke="#ffffff" stroke-width="7"/>
    <rect x="38" y="80" width="10" height="10" rx="2.5" fill="#ffffff"/>
    <!-- Bottom-right emerald & white accent modules -->
    <rect x="70" y="70" width="14" height="14" rx="3.5" fill="#34d399"/>
    <rect x="88" y="70" width="11" height="11" rx="3" fill="#ffffff"/>
    <rect x="70" y="88" width="11" height="11" rx="3" fill="#ffffff"/>
    <rect x="85" y="85" width="17" height="17" rx="4" fill="#34d399"/>
  </svg>`;
}

const sampleQrSvg = await QRCode.toString(
  'otpauth://totp/GitHub:dev%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=GitHub',
  { type: 'svg', margin: 2, color: { dark: '#0f172a', light: '#ffffff' } },
);

const migrationQrSvg = await QRCode.toString(
  'otpauth-migration://offline?data=Ci8KCkhlbGxvIV50ZXN0EhFHaXRIdWI6ZGV2QGFjbWUuY29tGgZHaXRodWIgASgBMAIQAxgB',
  { type: 'svg', margin: 2, color: { dark: '#0f172a', light: '#ffffff' } },
);

const BASE_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .mono {
    font-family: "Cascadia Mono", "Consolas", ui-monospace, monospace;
    font-variant-numeric: tabular-nums;
  }
`;

// 1. Extension Logo (300x300) — fixed top-left 300x300 frame so min-window-width never shifts it
const logoHtml = `<!doctype html><html><head><style>
  ${BASE_CSS}
  body { background: transparent; }
  .canvas {
    position: fixed;
    top: 0;
    left: 0;
    width: 300px;
    height: 300px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: radial-gradient(circle at 30% 20%, #1e1b4b, #090d1e 80%);
  }
</style></head><body>
  <div class="canvas">${brandLogoSvg(268)}</div>
</body></html>`;
renderHtmlToPng(logoHtml, 300, 300, path.join(OUT_DIR, 'logo-300x300.png'));

// 2. Small Promotional Tile (440x280) — fixed top-left 440x280 frame
const promoSmallHtml = `<!doctype html><html><head><style>
  ${BASE_CSS}
  .tile {
    position: fixed;
    top: 0;
    left: 0;
    width: 440px;
    height: 280px;
    overflow: hidden;
    background: radial-gradient(circle at 15% 15%, #312e81 0%, #11182c 55%, #090d1a 100%);
    color: #f8fafc;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 22px 24px;
  }
  .glow {
    position: absolute;
    width: 240px;
    height: 240px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(99,102,241,0.35), transparent 70%);
    top: -70px;
    right: -60px;
  }
  .top {
    display: flex;
    align-items: center;
    gap: 14px;
    position: relative;
    z-index: 1;
  }
  .title { font-size: 25px; font-weight: 800; letter-spacing: -0.02em; }
  .sub { font-size: 13px; color: #cbd5e1; margin-top: 2px; }
  .otp-card {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 13px 16px;
    border-radius: 14px;
    background: rgba(17, 24, 44, 0.88);
    border: 1px solid rgba(129, 140, 248, 0.45);
    box-shadow: 0 14px 30px rgba(0, 0, 0, 0.4);
  }
  .issuer { font-size: 12px; color: #94a3b8; font-weight: 600; }
  .code { font-size: 27px; font-weight: 800; letter-spacing: 0.1em; color: #818cf8; margin-top: 2px; }
  .pills {
    display: flex;
    gap: 7px;
    position: relative;
    z-index: 1;
  }
  .pill {
    padding: 4px 9px;
    border-radius: 999px;
    background: rgba(52, 211, 153, 0.14);
    border: 1px solid rgba(52, 211, 153, 0.4);
    color: #6ee7b7;
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
  }
  .pill.indigo {
    background: rgba(99, 102, 241, 0.18);
    border-color: rgba(129, 140, 248, 0.45);
    color: #c7d2fe;
  }
</style></head><body>
  <div class="tile">
    <div class="glow"></div>
    <div class="top">
      ${brandLogoSvg(56)}
      <div>
        <div class="title">Authenticator</div>
        <div class="sub">Private 2FA Codes &amp; Live QR Scan</div>
      </div>
    </div>
    <div class="otp-card">
      <div>
        <div class="issuer">GitHub · dev@example.com</div>
        <div class="code mono">482 910</div>
      </div>
      <svg width="42" height="42" viewBox="0 0 42 42">
        <circle cx="21" cy="21" r="16" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="4"/>
        <circle cx="21" cy="21" r="16" fill="none" stroke="#34d399" stroke-width="4" stroke-dasharray="100.5" stroke-dashoffset="28" stroke-linecap="round" transform="rotate(-90 21 21)"/>
        <text x="21" y="25" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">22</text>
      </svg>
    </div>
    <div class="pills">
      <span class="pill indigo">Live Screen QR Scan</span>
      <span class="pill">AES-256 Vault</span>
      <span class="pill indigo">1-Click Fill</span>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(promoSmallHtml, 440, 280, path.join(OUT_DIR, 'promo-small-440x280.png'));

// 3. Large Promotional Tile (1400x560)
const promoLargeHtml = `<!doctype html><html><head><style>
  ${BASE_CSS}
  body {
    background: radial-gradient(circle at 20% 25%, #312e81 0%, #11182c 50%, #070b16 100%);
    color: #f8fafc;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 56px 76px;
    position: relative;
  }
  .orb1 {
    position: absolute; width: 520px; height: 520px; border-radius: 50%;
    background: radial-gradient(circle, rgba(99,102,241,0.3), transparent 70%);
    top: -160px; right: 200px;
  }
  .orb2 {
    position: absolute; width: 420px; height: 420px; border-radius: 50%;
    background: radial-gradient(circle, rgba(52,211,153,0.18), transparent 70%);
    bottom: -150px; right: -80px;
  }
  .left {
    max-width: 720px;
    position: relative;
    z-index: 2;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 18px;
    margin-bottom: 24px;
  }
  .brand-badge {
    font-size: 14px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: #34d399;
    margin-bottom: 4px;
  }
  .brand-name { font-size: 32px; font-weight: 800; letter-spacing: -0.02em; }
  h1 {
    font-size: 54px;
    font-weight: 850;
    line-height: 1.08;
    letter-spacing: -0.03em;
    margin-bottom: 18px;
  }
  h1 span { color: #818cf8; }
  .desc {
    font-size: 20px;
    line-height: 1.45;
    color: #cbd5e1;
    margin-bottom: 30px;
    max-width: 640px;
  }
  .chips { display: flex; flex-wrap: wrap; gap: 12px; }
  .chip {
    padding: 10px 18px;
    border-radius: 999px;
    background: rgba(30, 41, 59, 0.85);
    border: 1px solid rgba(129, 140, 248, 0.4);
    font-size: 15px;
    font-weight: 650;
    color: #e2e8f0;
  }
  .chip.green { border-color: rgba(52, 211, 153, 0.45); color: #6ee7b7; }
  .popup-preview {
    position: relative;
    z-index: 2;
    width: 390px;
    border-radius: 18px;
    background: #0b1020;
    border: 1px solid rgba(148, 163, 184, 0.3);
    box-shadow: 0 32px 72px rgba(0, 0, 0, 0.65);
    overflow: hidden;
  }
  .p-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 14px 16px; background: #11182c; border-bottom: 1px solid rgba(148,163,184,0.16);
  }
  .p-brand { display: flex; align-items: center; gap: 9px; font-weight: 750; font-size: 15px; }
  .p-scan {
    background: #6366f1; color: #fff; padding: 6px 12px; border-radius: 7px; font-size: 12.5px; font-weight: 700;
  }
  .p-body { padding: 14px; display: flex; flex-direction: column; gap: 10px; }
  .p-sec { display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
  .p-sec .site { color: #34d399; text-transform: none; letter-spacing: 0; }
  .p-card {
    padding: 12px 14px; border-radius: 12px; background: #11182c; border: 1px solid rgba(148,163,184,0.16);
  }
  .p-card.match { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,0.2); }
  .p-row-top { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
  .av { width: 30px; height: 30px; border-radius: 8px; display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 12px; color: #fff; }
  .p-issuer { font-size: 14px; font-weight: 700; }
  .p-label { font-size: 12px; color: #94a3b8; }
  .p-row-bot { display: flex; align-items: center; justify-content: space-between; padding-left: 40px; }
  .p-code { font-size: 24px; font-weight: 800; letter-spacing: 0.08em; color: #818cf8; }
  .p-fill {
    padding: 4px 10px; border-radius: 6px; background: rgba(99,102,241,0.18);
    border: 1px solid #6366f1; color: #a5b4fc; font-size: 12px; font-weight: 700;
  }
</style></head><body>
  <div class="orb1"></div>
  <div class="orb2"></div>
  <div class="left">
    <div class="brand-row">
      ${brandLogoSvg(76)}
      <div>
        <div class="brand-badge">Free · Open Source · Offline</div>
        <div class="brand-name">Authenticator</div>
      </div>
    </div>
    <h1>Instant <span>2FA Codes</span> &amp; Live QR Capture</h1>
    <p class="desc">Scan QR codes straight from any webpage, upload or paste QR images, autofill 2FA logins in one click, and encrypt your vault locally with AES-256.</p>
    <div class="chips">
      <span class="chip">Live Screen QR Scan</span>
      <span class="chip">TOTP · HOTP · Steam</span>
      <span class="chip green">Zero Cloud Tracking</span>
      <span class="chip">Google Migration QR</span>
    </div>
  </div>
  <div class="popup-preview">
    <div class="p-head">
      <div class="p-brand">${brandLogoSvg(26)} Authenticator</div>
      <div class="p-scan">Scan QR</div>
    </div>
    <div class="p-body">
      <div class="p-sec"><span>Current Site</span><span class="site">● github.com</span></div>
      <div class="p-card match">
        <div class="p-row-top">
          <div class="av" style="background:#4f46e5">GH</div>
          <div><div class="p-issuer">GitHub</div><div class="p-label">dev@example.com</div></div>
        </div>
        <div class="p-row-bot">
          <div class="p-code mono">482 910</div>
          <div class="p-fill">⚡ Fill</div>
        </div>
      </div>
      <div class="p-sec"><span>Other Accounts</span><span>3</span></div>
      <div class="p-card">
        <div class="p-row-top">
          <div class="av" style="background:#d97706">CF</div>
          <div><div class="p-issuer">Cloudflare</div><div class="p-label">ops@acme.io</div></div>
        </div>
        <div class="p-row-bot">
          <div class="p-code mono">739 204</div>
          <div style="font-size:12px;color:#34d399;font-weight:700">21s</div>
        </div>
      </div>
      <div class="p-card">
        <div class="p-row-top">
          <div class="av" style="background:#0891b2">ST</div>
          <div><div class="p-issuer">Steam Guard</div><div class="p-label">player_one</div></div>
        </div>
        <div class="p-row-bot">
          <div class="p-code mono">K7M9P</div>
          <div style="font-size:12px;color:#fbbf24;font-weight:700">8s</div>
        </div>
      </div>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(promoLargeHtml, 1400, 560, path.join(OUT_DIR, 'promo-large-1400x560.png'));

// Shared Screenshot Frame CSS
const SCREENSHOT_FRAME_CSS = `
  ${BASE_CSS}
  body {
    background: radial-gradient(circle at 20% 0%, #272464 0%, #0d1326 55%, #070a14 100%);
    color: #f8fafc;
    display: flex;
    flex-direction: column;
    padding: 34px 48px 36px;
  }
  .hero-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 22px;
  }
  .hero-title { font-size: 32px; font-weight: 800; letter-spacing: -0.02em; }
  .hero-title span { color: #818cf8; }
  .hero-sub { font-size: 15px; color: #cbd5e1; margin-top: 4px; }
  .hero-tag {
    display: flex; align-items: center; gap: 10px;
    padding: 8px 16px; border-radius: 999px;
    background: rgba(17, 24, 44, 0.9); border: 1px solid rgba(129, 140, 248, 0.35);
    font-size: 14px; font-weight: 700; color: #e2e8f0;
  }
  .browser-win {
    flex: 1;
    display: flex;
    flex-direction: column;
    border-radius: 16px;
    overflow: hidden;
    border: 1px solid rgba(148, 163, 184, 0.25);
    background: #0f172a;
    box-shadow: 0 28px 70px rgba(0, 0, 0, 0.6);
    position: relative;
  }
  .browser-bar {
    height: 44px;
    background: #1e293b;
    border-bottom: 1px solid rgba(148, 163, 184, 0.16);
    display: flex;
    align-items: center;
    padding: 0 16px;
    gap: 14px;
  }
  .dots { display: flex; gap: 7px; }
  .dot { width: 11px; height: 11px; border-radius: 50%; }
  .url-bar {
    flex: 1;
    height: 28px;
    border-radius: 999px;
    background: #0f172a;
    border: 1px solid rgba(148, 163, 184, 0.2);
    display: flex;
    align-items: center;
    padding: 0 14px;
    font-size: 12.5px;
    color: #94a3b8;
  }
  .url-bar strong { color: #e2e8f0; font-weight: 600; }
  .ext-icon-btn {
    width: 30px; height: 30px; border-radius: 8px;
    background: rgba(99, 102, 241, 0.2);
    border: 1px solid #818cf8;
    display: flex; align-items: center; justify-content: center;
  }
  .viewport {
    flex: 1;
    position: relative;
    overflow: hidden;
  }
`;

// 4. Screenshot 1 (1280x800): Popup with Smart Site Matching & One-Click Autofill
const screenshot1Html = `<!doctype html><html><head><style>
  ${SCREENSHOT_FRAME_CSS}
  .page-login {
    width: 100%; height: 100%;
    background: #0d1117;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    padding-left: 140px;
  }
  .login-card {
    width: 380px;
    padding: 30px;
    border-radius: 14px;
    background: #161b22;
    border: 1px solid #30363d;
  }
  .login-card h3 { font-size: 20px; font-weight: 700; margin-bottom: 8px; }
  .login-card p { font-size: 13.5px; color: #8b949e; margin-bottom: 20px; }
  .otp-input-box {
    width: 100%;
    padding: 14px 16px;
    border-radius: 10px;
    background: #0d1117;
    border: 2px solid #34d399;
    box-shadow: 0 0 0 4px rgba(52, 211, 153, 0.16);
    font-size: 24px;
    font-weight: 700;
    letter-spacing: 0.25em;
    color: #f8fafc;
    text-align: center;
    margin-bottom: 16px;
  }
  .verify-btn {
    width: 100%; padding: 11px; border-radius: 8px;
    background: #238636; color: #fff; font-weight: 700; font-size: 14px; text-align: center;
  }
  .filled-chip {
    margin-top: 14px; padding: 8px 12px; border-radius: 8px;
    background: rgba(52, 211, 153, 0.12); border: 1px solid rgba(52, 211, 153, 0.35);
    color: #6ee7b7; font-size: 12.5px; font-weight: 600; text-align: center;
  }
  .popup {
    position: absolute;
    top: 10px;
    right: 20px;
    width: 374px;
    height: 582px;
    border-radius: 14px;
    background: #0b1020;
    border: 1px solid rgba(148, 163, 184, 0.32);
    box-shadow: 0 28px 64px rgba(0, 0, 0, 0.72);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .p-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 10px 12px; background: #11182c; border-bottom: 1px solid rgba(148,163,184,0.16);
  }
  .p-brand { display: flex; align-items: center; gap: 8px; font-weight: 750; font-size: 14px; }
  .p-actions { display: flex; align-items: center; gap: 6px; }
  .p-scan { background: #6366f1; color: #fff; padding: 5px 10px; border-radius: 6px; font-size: 12px; font-weight: 700; }
  .p-icon { width: 28px; height: 28px; border-radius: 6px; background: #19223c; color: #94a3b8; display: flex; align-items: center; justify-content: center; font-size: 14px; font-weight: 700; }
  .p-search { padding: 8px 12px; background: #11182c; border-bottom: 1px solid rgba(148,163,184,0.14); }
  .p-search-in { height: 30px; border-radius: 6px; background: #19223c; border: 1px solid rgba(148,163,184,0.18); padding: 0 10px; display: flex; align-items: center; color: #64748b; font-size: 12px; }
  .p-pills { display: flex; gap: 6px; margin-top: 7px; }
  .p-pill { padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 650; background: #19223c; color: #94a3b8; }
  .p-pill.active { background: rgba(99,102,241,0.2); color: #a5b4fc; border: 1px solid #6366f1; }
  .p-list { flex: 1; padding: 8px 12px; display: flex; flex-direction: column; gap: 6px; }
  .p-sec { display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
  .p-sec .site { color: #34d399; text-transform: none; letter-spacing: 0; }
  .row { padding: 8px 10px; border-radius: 10px; background: #11182c; border: 1px solid rgba(148,163,184,0.16); }
  .row.match { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,0.18); }
  .r-top { display: flex; align-items: center; gap: 9px; margin-bottom: 6px; }
  .av { width: 28px; height: 28px; border-radius: 7px; display: flex; align-items: center; justify-content: center; font-weight: 750; font-size: 11px; color: #fff; }
  .r-iss { font-size: 13px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
  .tag { font-size: 9.5px; padding: 1px 5px; border-radius: 4px; background: #19223c; color: #94a3b8; text-transform: uppercase; }
  .r-lbl { font-size: 11.5px; color: #94a3b8; }
  .r-bot { display: flex; align-items: center; justify-content: space-between; padding-left: 37px; }
  .digits { font-size: 21px; font-weight: 800; letter-spacing: 0.08em; color: #818cf8; }
  .digits.urgent { color: #f87171; }
  .next-h { font-size: 10.5px; color: #64748b; margin-left: 8px; }
  .r-right { display: flex; align-items: center; gap: 8px; }
  .fill-b { padding: 3px 9px; border-radius: 5px; background: rgba(99,102,241,0.18); border: 1px solid #6366f1; color: #a5b4fc; font-size: 11px; font-weight: 700; }
  .p-foot { padding: 7px 12px; background: #11182c; border-top: 1px solid rgba(148,163,184,0.14); display: flex; justify-content: space-between; font-size: 11px; color: #64748b; }
  .p-foot span:last-child { color: #818cf8; font-weight: 600; }
</style></head><body>
  <div class="hero-header">
    <div>
      <div class="hero-title">Smart Site Matching &amp; <span>One-Click Autofill</span></div>
      <div class="hero-sub">Automatically surfaces matching 2FA codes for the active website and fills single or split OTP inputs.</div>
    </div>
    <div class="hero-tag">${brandLogoSvg(24)} Authenticator</div>
  </div>
  <div class="browser-win">
    <div class="browser-bar">
      <div class="dots"><div class="dot" style="background:#ef4444"></div><div class="dot" style="background:#f59e0b"></div><div class="dot" style="background:#10b981"></div></div>
      <div class="url-bar">🔒 https://<strong>github.com</strong>/sessions/two-factor/app</div>
      <div class="ext-icon-btn">${brandLogoSvg(20)}</div>
    </div>
    <div class="viewport">
      <div class="page-login">
        <div class="login-card">
          <h3>Two-factor authentication</h3>
          <p>Enter the 6-digit code from your authenticator app to verify your identity.</p>
          <div class="otp-input-box mono">482910</div>
          <div class="verify-btn">Verify</div>
          <div class="filled-chip">✓ Filled automatically by Authenticator</div>
        </div>
      </div>
      <div class="popup">
        <div class="p-head">
          <div class="p-brand">${brandLogoSvg(24)} Authenticator</div>
          <div class="p-actions">
            <div class="p-scan">Scan</div>
            <div class="p-icon">+</div>
            <div class="p-icon">🔒</div>
            <div class="p-icon">⚙</div>
          </div>
        </div>
        <div class="p-search">
          <div class="p-search-in">Search accounts or domains… (/)</div>
          <div class="p-pills">
            <span class="p-pill active">All (4)</span>
            <span class="p-pill">Pinned</span>
            <span class="p-pill">Work</span>
            <span class="p-pill">Personal</span>
          </div>
        </div>
        <div class="p-list">
          <div class="p-sec"><span>Current Site</span><span class="site">● github.com</span></div>
          <div class="row match">
            <div class="r-top">
              <div class="av" style="background:#4f46e5">GH</div>
              <div>
                <div class="r-iss">GitHub <span class="tag">Work</span></div>
                <div class="r-lbl">dev@example.com</div>
              </div>
            </div>
            <div class="r-bot">
              <div class="digits mono">482 910</div>
              <div class="r-right">
                <span class="fill-b">⚡ Fill</span>
                <svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="10" fill="none" stroke="rgba(148,163,184,0.2)" stroke-width="2.5"/><circle cx="13" cy="13" r="10" fill="none" stroke="#6366f1" stroke-width="2.5" stroke-dasharray="62.8" stroke-dashoffset="18" transform="rotate(-90 13 13)"/><text x="13" y="16.5" text-anchor="middle" fill="#cbd5e1" font-size="9.5" font-weight="700">21</text></svg>
              </div>
            </div>
          </div>
          <div class="p-sec" style="margin-top:2px"><span>Other Accounts</span><span>3</span></div>
          <div class="row">
            <div class="r-top">
              <div class="av" style="background:#d97706">CF</div>
              <div>
                <div class="r-iss">Cloudflare <span class="tag">Work</span></div>
                <div class="r-lbl">ops@acme.io</div>
              </div>
            </div>
            <div class="r-bot">
              <div class="digits mono">739 204</div>
              <div class="r-right">
                <svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="10" fill="none" stroke="rgba(148,163,184,0.2)" stroke-width="2.5"/><circle cx="13" cy="13" r="10" fill="none" stroke="#6366f1" stroke-width="2.5" stroke-dasharray="62.8" stroke-dashoffset="18" transform="rotate(-90 13 13)"/><text x="13" y="16.5" text-anchor="middle" fill="#cbd5e1" font-size="9.5" font-weight="700">21</text></svg>
              </div>
            </div>
          </div>
          <div class="row">
            <div class="r-top">
              <div class="av" style="background:#059669">AW</div>
              <div>
                <div class="r-iss">AWS Console <span class="tag">Work</span></div>
                <div class="r-lbl">admin-prod</div>
              </div>
            </div>
            <div class="r-bot">
              <div><span class="digits urgent mono">194 608</span><span class="next-h mono">Next 802 511</span></div>
              <div class="r-right">
                <svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="10" fill="none" stroke="rgba(148,163,184,0.2)" stroke-width="2.5"/><circle cx="13" cy="13" r="10" fill="none" stroke="#f87171" stroke-width="2.5" stroke-dasharray="62.8" stroke-dashoffset="52" transform="rotate(-90 13 13)"/><text x="13" y="16.5" text-anchor="middle" fill="#f87171" font-size="9.5" font-weight="700">4</text></svg>
              </div>
            </div>
          </div>
          <div class="row">
            <div class="r-top">
              <div class="av" style="background:#0891b2">ST</div>
              <div>
                <div class="r-iss">Steam <span class="tag">STEAM</span></div>
                <div class="r-lbl">player_one</div>
              </div>
            </div>
            <div class="r-bot">
              <div class="digits mono">K7M9P</div>
              <div class="r-right">
                <svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r="10" fill="none" stroke="rgba(148,163,184,0.2)" stroke-width="2.5"/><circle cx="13" cy="13" r="10" fill="none" stroke="#6366f1" stroke-width="2.5" stroke-dasharray="62.8" stroke-dashoffset="18" transform="rotate(-90 13 13)"/><text x="13" y="16.5" text-anchor="middle" fill="#cbd5e1" font-size="9.5" font-weight="700">21</text></svg>
              </div>
            </div>
          </div>
        </div>
        <div class="p-foot"><span>🔒 AES-256 Encrypted</span><span>Backup &amp; Settings</span></div>
      </div>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(screenshot1Html, 1280, 800, path.join(OUT_DIR, 'screenshot-1-popup-autofill-1280x800.png'));

// 5. Screenshot 2 (1280x800): Live In-Browser QR Capture Overlay
const screenshot2Html = `<!doctype html><html><head><style>
  ${SCREENSHOT_FRAME_CSS}
  .setup-page {
    width: 100%; height: 100%;
    background: #f8fafc;
    color: #0f172a;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .setup-card {
    width: 660px;
    padding: 36px 40px;
    border-radius: 16px;
    background: #ffffff;
    border: 1px solid #e2e8f0;
    display: flex;
    align-items: center;
    gap: 36px;
  }
  .qr-box {
    position: relative;
    width: 224px;
    height: 224px;
    padding: 10px;
    border-radius: 12px;
    background: #ffffff;
    border: 1px solid #cbd5e1;
    flex-shrink: 0;
  }
  .qr-box svg { width: 100%; height: 100%; display: block; }
  .setup-info h3 { font-size: 22px; font-weight: 750; margin-bottom: 10px; }
  .setup-info p { font-size: 14px; color: #475569; line-height: 1.5; margin-bottom: 14px; }
  .setup-key { padding: 8px 12px; border-radius: 8px; background: #f1f5f9; font-size: 13px; color: #334155; }
  .capture-toolbar {
    position: absolute;
    top: 20px;
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 9px 16px;
    border-radius: 999px;
    background: rgba(15, 23, 42, 0.95);
    color: #f8fafc;
    border: 1px solid rgba(148, 163, 184, 0.32);
    box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5);
    font-size: 13.5px;
    font-weight: 600;
    z-index: 5;
    white-space: nowrap;
  }
  .gdot { width: 9px; height: 9px; border-radius: 50%; background: #34d399; box-shadow: 0 0 0 3px rgba(52,211,153,0.25); }
  .tbtn { padding: 5px 12px; border-radius: 999px; font-size: 12px; font-weight: 700; border: 1px solid rgba(148,163,184,0.35); background: #1e293b; color: #f8fafc; }
  .tbtn.pri { background: #4f46e5; border-color: #6366f1; }
  .cutout {
    position: absolute;
    inset: -10px;
    border: 2.5px solid #818cf8;
    border-radius: 10px;
    background: rgba(99, 102, 241, 0.06);
    box-shadow: 0 0 0 9999px rgba(9, 11, 20, 0.56);
    z-index: 3;
  }
  .size-pill {
    position: absolute;
    bottom: -28px;
    right: 0;
    padding: 3px 9px;
    border-radius: 5px;
    background: rgba(15, 23, 42, 0.95);
    color: #e2e8f0;
    font-size: 12px;
    font-weight: 600;
  }
  .page-toast {
    position: absolute;
    bottom: 22px;
    right: 22px;
    z-index: 6;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 13px 18px;
    border-radius: 12px;
    background: rgba(15, 23, 42, 0.96);
    border: 1px solid rgba(148, 163, 184, 0.3);
    border-left: 4px solid #34d399;
    color: #f8fafc;
    font-size: 13.5px;
    font-weight: 600;
    box-shadow: 0 16px 38px rgba(0,0,0,0.45);
  }
</style></head><body>
  <div class="hero-header">
    <div>
      <div class="hero-title">Live In-Browser <span>QR Screen Capture</span></div>
      <div class="hero-sub">Drag over any QR code (or press Alt+Shift+Q / right-click an image) — zero phone required.</div>
    </div>
    <div class="hero-tag">${brandLogoSvg(24)} Authenticator</div>
  </div>
  <div class="browser-win">
    <div class="browser-bar">
      <div class="dots"><div class="dot" style="background:#ef4444"></div><div class="dot" style="background:#f59e0b"></div><div class="dot" style="background:#10b981"></div></div>
      <div class="url-bar">🔒 https://<strong>github.com</strong>/settings/two_factor_authentication/setup</div>
      <div class="ext-icon-btn">${brandLogoSvg(20)}</div>
    </div>
    <div class="viewport">
      <div class="setup-page">
        <div class="setup-card">
          <div class="qr-box">
            ${sampleQrSvg}
            <div class="cutout"><div class="size-pill mono">244 × 244</div></div>
          </div>
          <div class="setup-info">
            <h3>Enable authenticator app</h3>
            <p>Scan this QR code with your authenticator to link your account and start generating 6-digit verification codes.</p>
            <div class="setup-key mono">Setup key: JBSW Y3DP EHPK 3PXP</div>
          </div>
        </div>
      </div>
      <div class="capture-toolbar">
        <span class="gdot"></span>
        <span>Drag over QR code to scan</span>
        <span class="tbtn pri">Scan Full Screen</span>
        <span class="tbtn">Cancel (Esc)</span>
      </div>
      <div class="page-toast">
        <span class="gdot"></span>
        <span>Added GitHub (dev@example.com) to Authenticator</span>
      </div>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(screenshot2Html, 1280, 800, path.join(OUT_DIR, 'screenshot-2-qr-capture-1280x800.png'));

// 6. Screenshot 3 (1280x800): Vault Encryption, Backups & Google Migration
const screenshot3Html = `<!doctype html><html><head><style>
  ${SCREENSHOT_FRAME_CSS}
  .opt-page {
    width: 100%; height: 100%;
    background: #0b1020;
    padding: 26px 40px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .opt-top {
    display: flex; align-items: center; justify-content: space-between;
    padding-bottom: 14px; border-bottom: 1px solid rgba(148,163,184,0.16);
  }
  .opt-brand { display: flex; align-items: center; gap: 12px; }
  .opt-brand h3 { font-size: 19px; font-weight: 800; }
  .opt-brand p { font-size: 12px; color: #94a3b8; }
  .enc-badge {
    padding: 5px 12px; border-radius: 999px;
    background: rgba(16, 185, 129, 0.14); border: 1px solid #34d399;
    color: #34d399; font-size: 12px; font-weight: 700;
  }
  .opt-grid {
    display: grid;
    grid-template-columns: 200px 1fr 1fr;
    gap: 18px;
    flex: 1;
  }
  .opt-nav { display: flex; flex-direction: column; gap: 6px; }
  .nav-item {
    padding: 10px 14px; border-radius: 8px; font-size: 13px; font-weight: 650; color: #94a3b8;
  }
  .nav-item.active { background: rgba(99,102,241,0.18); border: 1px solid #6366f1; color: #a5b4fc; }
  .opt-card {
    padding: 20px; border-radius: 14px; background: #11182c;
    border: 1px solid rgba(148,163,184,0.16);
    display: flex; flex-direction: column; gap: 12px;
  }
  .opt-card h4 { font-size: 16px; font-weight: 750; }
  .opt-card p { font-size: 12.5px; color: #94a3b8; line-height: 1.45; }
  .inp {
    padding: 9px 12px; border-radius: 7px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.28); color: #cbd5e1; font-size: 13px;
  }
  .btn-p {
    padding: 9px 14px; border-radius: 7px; background: #6366f1;
    color: #fff; font-size: 13px; font-weight: 700; text-align: center;
  }
  .btn-s {
    padding: 8px 14px; border-radius: 7px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.28); color: #e2e8f0; font-size: 12.5px; font-weight: 650; text-align: center;
  }
  .qr-mig {
    margin: 4px auto 0;
    width: 196px; height: 196px;
    padding: 10px; background: #ffffff; border-radius: 12px;
  }
  .qr-mig svg { width: 100%; height: 100%; display: block; }
  .stat-row {
    display: flex; justify-content: space-between; padding: 9px 12px;
    border-radius: 8px; background: #19223c; font-size: 12.5px;
  }
  .stat-row strong { color: #34d399; }
</style></head><body>
  <div class="hero-header">
    <div>
      <div class="hero-title"><span>AES-256 Encryption</span>, Backups &amp; Google Migration</div>
      <div class="hero-sub">100% local vault with PBKDF2-SHA256 passphrase lock, encrypted JSON backups, and QR import/export.</div>
    </div>
    <div class="hero-tag">${brandLogoSvg(24)} Authenticator</div>
  </div>
  <div class="browser-win">
    <div class="browser-bar">
      <div class="dots"><div class="dot" style="background:#ef4444"></div><div class="dot" style="background:#f59e0b"></div><div class="dot" style="background:#10b981"></div></div>
      <div class="url-bar">🔒 extension://<strong>authenticator</strong>/options/index.html</div>
      <div class="ext-icon-btn">${brandLogoSvg(20)}</div>
    </div>
    <div class="viewport">
      <div class="opt-page">
        <div class="opt-top">
          <div class="opt-brand">
            ${brandLogoSvg(38)}
            <div>
              <h3>Authenticator — Vault &amp; Settings</h3>
              <p>100% local, open-source 2FA manager · Zero cloud tracking</p>
            </div>
          </div>
          <div class="enc-badge">🔒 AES-256-GCM Encrypted</div>
        </div>
        <div class="opt-grid">
          <div class="opt-nav">
            <div class="nav-item">🔒 Security &amp; Lock</div>
            <div class="nav-item active">⬆ Backup &amp; Migration</div>
            <div class="nav-item">⚙ Appearance &amp; UX</div>
            <div class="nav-item">▦ Accounts (12)</div>
          </div>
          <div class="opt-card">
            <h4>Encrypted Backup &amp; Restore</h4>
            <p>Export a password-protected AES-256-GCM backup file, or import from Authenticator backups, Aegis JSON, 2FAS JSON, or otpauth:// lists.</p>
            <div class="stat-row"><span>Cipher</span><strong>AES-256-GCM</strong></div>
            <div class="stat-row"><span>Key Derivation</span><strong>PBKDF2 · 600,000 iter</strong></div>
            <div class="stat-row"><span>Auto-Lock Timer</span><strong>15 min inactivity</strong></div>
            <div class="inp">••••••••••••••••••••</div>
            <div class="btn-p">Export Encrypted Backup (.authbackup.json)</div>
            <div class="btn-s">Import Backup / QR Image / Aegis / 2FAS</div>
          </div>
          <div class="opt-card">
            <h4>Google Authenticator Migration QR</h4>
            <p>Transfer accounts seamlessly between your browser and mobile authenticator app—completely offline.</p>
            <div class="qr-mig">${migrationQrSvg}</div>
            <p style="text-align:center;font-size:12px">Scan in Google Authenticator → Transfer accounts → Import accounts</p>
          </div>
        </div>
      </div>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(screenshot3Html, 1280, 800, path.join(OUT_DIR, 'screenshot-3-vault-manager-1280x800.png'));

// 7. Firefox AMO Recommended Screenshots (2400x1800, 4:3 Retina 2x)
const FF_DIR = path.join(OUT_DIR, 'firefox');
fs.mkdirSync(FF_DIR, { recursive: true });
renderHtmlToPng(
  screenshot1Html.replace('padding-left: 140px;', 'padding-left: 110px;'),
  2400,
  1800,
  path.join(FF_DIR, 'screenshot-1-popup-autofill-2400x1800.png'),
  2,
);
renderHtmlToPng(
  screenshot2Html,
  2400,
  1800,
  path.join(FF_DIR, 'screenshot-2-qr-capture-2400x1800.png'),
  2,
);
renderHtmlToPng(
  screenshot3Html,
  2400,
  1800,
  path.join(FF_DIR, 'screenshot-3-vault-manager-2400x1800.png'),
  2,
);
