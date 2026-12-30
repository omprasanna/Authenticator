import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import QRCode from 'qrcode';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'store-assets');
const FF_DIR = path.join(OUT_DIR, 'firefox');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(FF_DIR, { recursive: true });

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
  const htmlWithCharset = html.includes('<meta charset')
    ? html
    : html.replace('<head>', '<head><meta charset="utf-8">');
  fs.writeFileSync(htmlPath, htmlWithCharset, 'utf8');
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

// Studio-grade vector SVG emblem matching generate-icons.mjs
let brandSvgCounter = 0;
function brandLogoSvg(size = 300) {
  const uid = `bl${++brandSvgCounter}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128">
    <defs>
      <linearGradient id="${uid}-bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#4f46e5"/>
        <stop offset="55%" stop-color="#6d28d9"/>
        <stop offset="100%" stop-color="#432eb2"/>
      </linearGradient>
      <radialGradient id="${uid}-spot" cx="25%" cy="18%" r="58%">
        <stop offset="0%" stop-color="#a5b4fc" stop-opacity="0.42"/>
        <stop offset="100%" stop-color="#a5b4fc" stop-opacity="0"/>
      </radialGradient>
      <radialGradient id="${uid}-emGlow" cx="72%" cy="72%" r="42%">
        <stop offset="0%" stop-color="#34d399" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="#34d399" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${uid}-sheen" x1="0%" y1="0%" x2="0%" y2="55%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${uid}-rim" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#e0e7ff" stop-opacity="0.65"/>
        <stop offset="50%" stop-color="#c7d2fe" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="#1e1b4b" stop-opacity="0.38"/>
      </linearGradient>
      <linearGradient id="${uid}-white" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="100%" stop-color="#e0e7ff"/>
      </linearGradient>
      <linearGradient id="${uid}-emerald" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#6ee7b7"/>
        <stop offset="100%" stop-color="#10b981"/>
      </linearGradient>
      <filter id="${uid}-shadow" x="-15%" y="-15%" width="130%" height="135%">
        <feDropShadow dx="0" dy="3.2" stdDeviation="2.6" flood-color="#0f0a2e" flood-opacity="0.36"/>
      </filter>
    </defs>
    <rect x="5" y="5" width="118" height="118" rx="29.5" fill="url(#${uid}-bg)"/>
    <rect x="5" y="5" width="118" height="118" rx="29.5" fill="url(#${uid}-spot)"/>
    <rect x="5" y="5" width="118" height="118" rx="29.5" fill="url(#${uid}-emGlow)"/>
    <rect x="5" y="5" width="118" height="118" rx="29.5" fill="url(#${uid}-sheen)"/>
    <rect x="6" y="6" width="116" height="116" rx="28.5" fill="none" stroke="url(#${uid}-rim)" stroke-width="2"/>
    <g filter="url(#${uid}-shadow)">
      <path fill="url(#${uid}-white)" fill-rule="evenodd" d="M31,27 h24 a4,4 0 0 1 4,4 v24 a4,4 0 0 1 -4,4 h-24 a4,4 0 0 1 -4,-4 v-24 a4,4 0 0 1 4,-4 z M36,34 a2,2 0 0 0 -2,2 v14 a2,2 0 0 0 2,2 h14 a2,2 0 0 0 2,-2 v-14 a2,2 0 0 0 -2,-2 z"/>
      <rect x="38.4" y="38.4" width="9.2" height="9.2" rx="1.8" fill="url(#${uid}-white)"/>
      <path fill="url(#${uid}-white)" fill-rule="evenodd" d="M73,27 h24 a4,4 0 0 1 4,4 v24 a4,4 0 0 1 -4,4 h-24 a4,4 0 0 1 -4,-4 v-24 a4,4 0 0 1 4,-4 z M78,34 a2,2 0 0 0 -2,2 v14 a2,2 0 0 0 2,2 h14 a2,2 0 0 0 2,-2 v-14 a2,2 0 0 0 -2,-2 z"/>
      <rect x="80.4" y="38.4" width="9.2" height="9.2" rx="1.8" fill="url(#${uid}-white)"/>
      <path fill="url(#${uid}-white)" fill-rule="evenodd" d="M31,69 h24 a4,4 0 0 1 4,4 v24 a4,4 0 0 1 -4,4 h-24 a4,4 0 0 1 -4,-4 v-24 a4,4 0 0 1 4,-4 z M36,76 a2,2 0 0 0 -2,2 v14 a2,2 0 0 0 2,2 h14 a2,2 0 0 0 2,-2 v-14 a2,2 0 0 0 -2,-2 z"/>
      <rect x="38.4" y="80.4" width="9.2" height="9.2" rx="1.8" fill="url(#${uid}-white)"/>
      <rect x="88.8" y="70.9" width="9.8" height="9.8" rx="2.4" fill="url(#${uid}-white)"/>
      <rect x="70.9" y="88.8" width="9.8" height="9.8" rx="2.4" fill="url(#${uid}-white)"/>
      <rect x="69.9" y="69.9" width="13.3" height="13.3" rx="2.8" fill="url(#${uid}-emerald)"/>
      <rect x="85.0" y="85.0" width="15.9" height="15.9" rx="3.4" fill="url(#${uid}-emerald)"/>
    </g>
  </svg>`;
}

// Local inline SVG brand icon pack matching src/core/brand-icons.ts
const BRAND_BADGES = {
  github: {
    color: '#24292f',
    paths: [
      'M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z',
    ],
  },
  cloudflare: {
    color: '#ea580c',
    paths: [
      'M17.5 18H7a4 4 0 0 1-.8-7.92A5.5 5.5 0 0 1 16.8 9a3.5 3.5 0 0 1 3.7 3.5A3.5 3.5 0 0 1 17.5 18Z',
    ],
  },
  aws: {
    color: '#c2410c',
    strokeOnly: true,
    paths: [
      'M4 15.5c4.2 3.1 10.6 3.5 15.2.9',
      'M16.5 15.6l3.2.5-.9 3.1',
      'M6 12.5 8.5 6l2.5 6.5M6.8 10.5h3.4M13 6l1.5 6.5L16 8l1.5 4.5L19 6',
    ],
  },
  steam: {
    color: '#1b2838',
    paths: [
      'M12 2a10 10 0 0 0-9.95 9.03l5.37 2.22a2.84 2.84 0 0 1 1.6-.49l2.4-3.48v-.05a3.79 3.79 0 1 1 3.79 3.79h-.09l-3.42 2.45a2.85 2.85 0 0 1-5.65.58L2.24 14.5A10 10 0 1 0 12 2Zm-2.95 14.5a2.14 2.14 0 1 0 2.09-2.19l1.02.42a1.61 1.61 0 1 1-1.22 2.98l-1.06-.44a2.13 2.13 0 0 0-.83-.77Zm6.16-9.81a2.53 2.53 0 1 0 0 5.06 2.53 2.53 0 0 0 0-5.06Zm0 .95a1.58 1.58 0 1 1 0 3.16 1.58 1.58 0 0 1 0-3.16Z',
    ],
  },
  google: {
    color: '#2563eb',
    paths: [
      'M21.35 11.1H12v3.2h5.38c-.23 1.48-1.72 4.34-5.38 4.34-3.24 0-5.88-2.68-5.88-5.99s2.64-5.99 5.88-5.99c1.84 0 3.07.79 3.78 1.47l2.58-2.49C16.71 4.1 14.57 3.15 12 3.15 7.11 3.15 3.15 7.11 3.15 12S7.11 20.85 12 20.85c5.11 0 8.5-3.59 8.5-8.65 0-.58-.06-1.02-.15-1.1Z',
    ],
  },
  discord: {
    color: '#5865f2',
    paths: [
      'M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.25a18.3 18.3 0 0 0-5.48 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04A19.7 19.7 0 0 0 3.68 4.37a.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 6 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1-.01-.13c.13-.09.25-.19.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01c.12.1.25.2.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.9a.08.08 0 0 0-.04.11c.36.7.77 1.36 1.22 1.99a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6.01-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42Z',
    ],
  },
  stripe: {
    color: '#635bff',
    paths: [
      'M13.98 10.67c0-1.1-.9-1.52-2.4-1.52-1.97 0-4.46.6-4.46.6L6.68 6.9s2.24-.75 5.18-.75c3.52 0 5.73 1.72 5.73 4.86 0 4.5-6.28 3.79-6.28 5.79 0 .9.77 1.23 2.02 1.23 1.79 0 3.92-.7 3.92-.7l.48 2.86s-1.93.86-4.74.86c-3.58 0-5.8-1.7-5.8-4.88 0-4.72 6.79-3.93 6.79-5.5Z',
    ],
  },
  proton: {
    color: '#6d4aff',
    paths: [
      'M4 7.5 12 13l8-5.5V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7.5Zm0-1A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5L12 11.8 4 6.5Z',
    ],
  },
};

function brandBadge(id, size = 28, overrideColor = null) {
  const b = BRAND_BADGES[id];
  const bg = overrideColor || b.color;
  const iconSize = Math.round(size * 0.6);
  const paths = b.paths
    .map(
      (d) =>
        `<path d="${d}"${b.strokeOnly ? '' : ' fill-rule="evenodd" clip-rule="evenodd"'}/>`,
    )
    .join('');
  return `<div style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.25)}px;background:${bg};color:#fff;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;">
    <svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="${b.strokeOnly ? 'none' : 'currentColor'}" stroke="${b.strokeOnly ? 'currentColor' : 'none'}" stroke-width="${b.strokeOnly ? '2' : '0'}" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>
  </div>`;
}

function ringSvg(size, radius, dashOffset, color, text, fontSize = 9.5) {
  const c = (2 * Math.PI * radius).toFixed(1);
  const half = size / 2;
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="flex-shrink:0;">
    <circle cx="${half}" cy="${half}" r="${radius}" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="${size <= 22 ? 2 : 2.5}"/>
    <circle cx="${half}" cy="${half}" r="${radius}" fill="none" stroke="${color}" stroke-width="${size <= 22 ? 2 : 2.5}" stroke-dasharray="${c}" stroke-dashoffset="${dashOffset}" stroke-linecap="round" transform="rotate(-90 ${half} ${half})"/>
    <text x="${half}" y="${half + fontSize * 0.36}" text-anchor="middle" fill="${color === '#f87171' ? '#f87171' : '#cbd5e1'}" font-size="${fontSize}" font-weight="700">${text}</text>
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

// 1. Extension Logo (300x300)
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
    background:
      radial-gradient(circle at 26% 18%, rgba(99, 102, 241, 0.28), transparent 55%),
      radial-gradient(circle at 80% 82%, rgba(16, 185, 129, 0.14), transparent 52%),
      radial-gradient(circle at 30% 20%, #1e1b4b, #090d1e 82%);
  }
  .logo-wrap {
    display: flex;
    filter: drop-shadow(0 14px 24px rgba(0, 0, 0, 0.45));
  }
</style></head><body>
  <div class="canvas"><div class="logo-wrap">${brandLogoSvg(272)}</div></div>
</body></html>`;
renderHtmlToPng(logoHtml, 300, 300, path.join(OUT_DIR, 'logo-300x300.png'));
if (process.argv.includes('--logo-only')) {
  process.exit(0);
}

// 2. Small Promotional Tile (440x280)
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
  .sub { font-size: 12px; color: #cbd5e1; margin-top: 2px; }
  .otp-card {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 13px 16px;
    border-radius: 14px;
    background: rgba(17, 24, 44, 0.88);
    border: 1px solid rgba(129, 140, 248, 0.45);
    box-shadow: 0 14px 30px rgba(0, 0, 0, 0.4);
  }
  .otp-left { display: flex; align-items: center; gap: 12px; }
  .issuer { font-size: 12px; color: #94a3b8; font-weight: 600; }
  .code { font-size: 26px; font-weight: 800; letter-spacing: 0.1em; color: #818cf8; margin-top: 2px; }
  .pills {
    display: flex;
    gap: 7px;
    position: relative;
    z-index: 1;
  }
  .pill {
    padding: 4px 10px;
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
        <div class="sub">Private 2FA · Local Brand Icons · 6 Languages</div>
      </div>
    </div>
    <div class="otp-card">
      <div class="otp-left">
        ${brandBadge('github', 38)}
        <div>
          <div class="issuer">GitHub · dev@example.com</div>
          <div class="code mono">482 910</div>
        </div>
      </div>
      <svg width="42" height="42" viewBox="0 0 42 42">
        <circle cx="21" cy="21" r="16" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="4"/>
        <circle cx="21" cy="21" r="16" fill="none" stroke="#34d399" stroke-width="4" stroke-dasharray="100.5" stroke-dashoffset="28" stroke-linecap="round" transform="rotate(-90 21 21)"/>
        <text x="21" y="25" text-anchor="middle" fill="#f8fafc" font-size="12" font-weight="700">22</text>
      </svg>
    </div>
    <div class="pills">
      <span class="pill indigo">Live QR Scan</span>
      <span class="pill">AES-256 &amp; Sync</span>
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
    padding: 48px 72px;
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
    max-width: 740px;
    position: relative;
    z-index: 2;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 18px;
    margin-bottom: 22px;
  }
  .brand-badge {
    font-size: 13.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    color: #34d399;
    margin-bottom: 4px;
  }
  .brand-name { font-size: 32px; font-weight: 800; letter-spacing: -0.02em; }
  h1 {
    font-size: 52px;
    font-weight: 850;
    line-height: 1.08;
    letter-spacing: -0.03em;
    margin-bottom: 16px;
  }
  h1 span { color: #818cf8; }
  .desc {
    font-size: 19px;
    line-height: 1.45;
    color: #cbd5e1;
    margin-bottom: 26px;
    max-width: 650px;
  }
  .chips { display: flex; flex-wrap: wrap; gap: 10px; }
  .chip {
    padding: 9px 16px;
    border-radius: 999px;
    background: rgba(30, 41, 59, 0.85);
    border: 1px solid rgba(129, 140, 248, 0.4);
    font-size: 14px;
    font-weight: 650;
    color: #e2e8f0;
    white-space: nowrap;
  }
  .chip.green { border-color: rgba(52, 211, 153, 0.45); color: #6ee7b7; }
  .popup-preview {
    position: relative;
    z-index: 2;
    width: 400px;
    border-radius: 18px;
    background: #0b1020;
    border: 1px solid rgba(148, 163, 184, 0.3);
    box-shadow: 0 32px 72px rgba(0, 0, 0, 0.65);
    overflow: hidden;
  }
  .p-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 13px 16px; background: #11182c; border-bottom: 1px solid rgba(148,163,184,0.16);
  }
  .p-brand { display: flex; align-items: center; gap: 9px; font-weight: 750; font-size: 15px; }
  .p-head-right { display: flex; align-items: center; gap: 6px; }
  .p-scan {
    background: #6366f1; color: #fff; padding: 5px 11px; border-radius: 7px; font-size: 12px; font-weight: 700;
  }
  .p-mini-btn {
    width: 26px; height: 26px; border-radius: 6px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.22); color: #94a3b8;
    display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700;
  }
  .p-body { padding: 13px 14px; display: flex; flex-direction: column; gap: 9px; }
  .p-sec { display: flex; justify-content: space-between; font-size: 10.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
  .p-sec .site { color: #34d399; text-transform: none; letter-spacing: 0; }
  .p-card {
    padding: 11px 13px; border-radius: 12px; background: #11182c; border: 1px solid rgba(148,163,184,0.16);
  }
  .p-card.match { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,0.2); }
  .p-row-top { display: flex; align-items: center; gap: 10px; margin-bottom: 7px; }
  .p-meta { flex: 1; min-width: 0; }
  .p-issuer { font-size: 13.5px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
  .p-tag { font-size: 9.5px; padding: 1px 5px; border-radius: 4px; background: #19223c; color: #a5b4fc; border: 1px solid rgba(99,102,241,0.35); font-weight: 700; }
  .p-label { font-size: 11.5px; color: #94a3b8; }
  .p-row-bot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .p-code-wrap { display: flex; align-items: center; gap: 10px; }
  .kbd {
    width: 18px; height: 18px; border-radius: 4px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.25); color: #94a3b8;
    font-size: 10px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center;
  }
  .p-code { font-size: 22px; font-weight: 800; letter-spacing: 0.08em; color: #818cf8; }
  .p-fill {
    padding: 4px 10px; border-radius: 6px; background: rgba(99,102,241,0.18);
    border: 1px solid #6366f1; color: #a5b4fc; font-size: 11.5px; font-weight: 700;
  }
  .p-foot {
    padding: 8px 14px; background: #11182c; border-top: 1px solid rgba(148,163,184,0.14);
    display: flex; justify-content: space-between; font-size: 11px; color: #64748b;
  }
  .p-foot span:last-child { color: #34d399; font-weight: 700; }
</style></head><body>
  <div class="orb1"></div>
  <div class="orb2"></div>
  <div class="left">
    <div class="brand-row">
      ${brandLogoSvg(74)}
      <div>
        <div class="brand-badge">v1.1 · Free · Open Source · Offline</div>
        <div class="brand-name">Authenticator</div>
      </div>
    </div>
    <h1>Instant <span>2FA Codes</span> &amp; Privacy-First Vault</h1>
    <p class="desc">Scan QR codes straight from any webpage, autofill logins across iframes &amp; shadow DOM, protect secrets with Privacy Mode, recovery codes, and zero-knowledge browser sync.</p>
    <div class="chips">
      <span class="chip">Live Screen QR Scan</span>
      <span class="chip green">Zero-Knowledge Sync</span>
      <span class="chip">Privacy Mode &amp; Recovery</span>
      <span class="chip">Vault Health · 6 Languages</span>
      <span class="chip green">100% Local &amp; Open Source</span>
    </div>
  </div>
  <div class="popup-preview">
    <div class="p-head">
      <div class="p-brand">${brandLogoSvg(26)} Authenticator</div>
      <div class="p-head-right">
        <div class="p-scan">Scan</div>
        <div class="p-mini-btn" title="Privacy Mode">👁</div>
        <div class="p-mini-btn" title="Compact View">≡</div>
      </div>
    </div>
    <div class="p-body">
      <div class="p-sec"><span>Current Site</span><span class="site">● github.com</span></div>
      <div class="p-card match">
        <div class="p-row-top">
          ${brandBadge('github', 30)}
          <div class="p-meta">
            <div class="p-issuer">GitHub <span class="p-tag">8/10</span></div>
            <div class="p-label">dev@example.com</div>
          </div>
        </div>
        <div class="p-row-bot">
          <div class="p-code-wrap"><span class="kbd mono">1</span><div class="p-code mono">482 910</div></div>
          <div class="p-fill">⚡ Fill</div>
        </div>
      </div>
      <div class="p-sec"><span>Other Accounts</span><span>3</span></div>
      <div class="p-card">
        <div class="p-row-top">
          ${brandBadge('cloudflare', 30)}
          <div class="p-meta"><div class="p-issuer">Cloudflare</div><div class="p-label">ops@acme.io</div></div>
        </div>
        <div class="p-row-bot">
          <div class="p-code-wrap"><span class="kbd mono">2</span><div class="p-code mono">739 204</div></div>
          ${ringSvg(26, 10, 18, '#6366f1', '21', 9.5)}
        </div>
      </div>
      <div class="p-card">
        <div class="p-row-top">
          ${brandBadge('steam', 30)}
          <div class="p-meta"><div class="p-issuer">Steam Guard</div><div class="p-label">player_one</div></div>
        </div>
        <div class="p-row-bot">
          <div class="p-code-wrap"><span class="kbd mono">3</span><div class="p-code mono">K7M9P</div></div>
          ${ringSvg(26, 10, 44, '#fbbf24', '9', 9.5)}
        </div>
      </div>
    </div>
    <div class="p-foot"><span>🔒 AES-256 · Synced</span><span>EN · ES · FR · DE · HI · JA</span></div>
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
    padding: 30px 44px 34px;
  }
  .hero-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;
  }
  .hero-title { font-size: 30px; font-weight: 800; letter-spacing: -0.02em; }
  .hero-title span { color: #818cf8; }
  .hero-sub { font-size: 14.5px; color: #cbd5e1; margin-top: 3px; }
  .hero-tag {
    display: flex; align-items: center; gap: 9px;
    padding: 8px 15px; border-radius: 999px;
    background: rgba(17, 24, 44, 0.9); border: 1px solid rgba(129, 140, 248, 0.35);
    font-size: 13.5px; font-weight: 700; color: #e2e8f0;
    white-space: nowrap;
  }
  .browser-win {
    flex: 1;
    min-height: 0;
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
    height: 42px;
    background: #1e293b;
    border-bottom: 1px solid rgba(148, 163, 184, 0.16);
    display: flex;
    align-items: center;
    padding: 0 16px;
    gap: 14px;
    flex-shrink: 0;
  }
  .dots { display: flex; gap: 7px; }
  .dot { width: 11px; height: 11px; border-radius: 50%; }
  .url-bar {
    flex: 1;
    height: 27px;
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
    width: 28px; height: 28px; border-radius: 8px;
    background: rgba(99, 102, 241, 0.2);
    border: 1px solid #818cf8;
    display: flex; align-items: center; justify-content: center;
  }
  .viewport {
    flex: 1;
    min-height: 0;
    position: relative;
    overflow: hidden;
  }
  .opt-page {
    width: 100%; height: 100%;
    background: #0b1020;
    padding: 22px 28px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .opt-top {
    display: flex; align-items: center; justify-content: space-between;
    padding-bottom: 12px; border-bottom: 1px solid rgba(148,163,184,0.16);
    flex-shrink: 0;
  }
  .opt-brand { display: flex; align-items: center; gap: 11px; }
  .opt-brand h3 { font-size: 17.5px; font-weight: 800; }
  .opt-brand p { font-size: 11.5px; color: #94a3b8; }
  .enc-badge {
    padding: 5px 12px; border-radius: 999px;
    background: rgba(16, 185, 129, 0.14); border: 1px solid #34d399;
    color: #34d399; font-size: 11.5px; font-weight: 700; white-space: nowrap;
  }
  .opt-grid {
    display: grid;
    grid-template-columns: 186px minmax(0, 1fr) minmax(0, 1fr);
    gap: 14px;
    flex: 1;
    min-height: 0;
  }
  .opt-nav { display: flex; flex-direction: column; gap: 5px; }
  .nav-item {
    padding: 9px 12px; border-radius: 8px; font-size: 12.5px; font-weight: 650;
    color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .nav-item.active { background: rgba(99,102,241,0.18); border: 1px solid #6366f1; color: #a5b4fc; }
  .opt-col { display: flex; flex-direction: column; gap: 12px; min-height: 0; }
  .opt-card {
    padding: 16px 18px; border-radius: 14px; background: #11182c;
    border: 1px solid rgba(148,163,184,0.16);
    display: flex; flex-direction: column; gap: 10px;
  }
  .opt-card h4 { font-size: 14.5px; font-weight: 750; }
  .opt-card p { font-size: 11.5px; color: #94a3b8; line-height: 1.4; }
  .pill-ok {
    padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
    background: rgba(16,185,129,0.15); border: 1px solid #34d399; color: #6ee7b7; white-space: nowrap;
  }
  .pill-warn {
    padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
    background: rgba(245,158,11,0.15); border: 1px solid #f59e0b; color: #fbbf24; white-space: nowrap;
  }
  .pill-info {
    padding: 2px 8px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
    background: rgba(99,102,241,0.18); border: 1px solid rgba(129,140,248,0.45); color: #c7d2fe; white-space: nowrap;
  }
`;

// 4. Screenshot 1: Autofill, Context Menu, Brand Icons & Shortcuts
const screenshot1Html = `<!doctype html><html><head><style>
  ${SCREENSHOT_FRAME_CSS}
  .page-login {
    width: 100%; height: 100%;
    background: #0d1117;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    padding-left: 88px;
    position: relative;
  }
  .login-card {
    width: 390px;
    padding: 28px;
    border-radius: 14px;
    background: #161b22;
    border: 1px solid #30363d;
    position: relative;
  }
  .login-card h3 { font-size: 20px; font-weight: 700; margin-bottom: 8px; }
  .login-card p { font-size: 13px; color: #8b949e; margin-bottom: 18px; }
  .otp-input-box {
    width: 100%;
    padding: 13px 16px;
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
    margin-top: 13px; padding: 8px 12px; border-radius: 8px;
    background: rgba(52, 211, 153, 0.12); border: 1px solid rgba(52, 211, 153, 0.35);
    color: #6ee7b7; font-size: 12px; font-weight: 600; text-align: center;
  }
  .ctx-menu {
    position: absolute;
    left: 280px;
    top: 108px;
    width: 244px;
    border-radius: 10px;
    background: #1e293b;
    border: 1px solid rgba(148,163,184,0.32);
    box-shadow: 0 20px 44px rgba(0,0,0,0.65);
    padding: 6px;
    z-index: 4;
  }
  .ctx-item {
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    padding: 7px 10px; border-radius: 6px; font-size: 12px; color: #e2e8f0;
  }
  .ctx-item.muted { color: #64748b; }
  .ctx-item.hl { background: #4f46e5; color: #fff; font-weight: 650; }
  .ctx-sep { height: 1px; background: rgba(148,163,184,0.18); margin: 4px 6px; }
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
  .p-actions { display: flex; align-items: center; gap: 5px; }
  .p-scan { background: #6366f1; color: #fff; padding: 5px 10px; border-radius: 6px; font-size: 11.5px; font-weight: 700; }
  .p-icon { width: 26px; height: 26px; border-radius: 6px; background: #19223c; color: #94a3b8; display: flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; }
  .p-search { padding: 8px 12px; background: #11182c; border-bottom: 1px solid rgba(148,163,184,0.14); }
  .p-search-row { display: flex; gap: 6px; }
  .p-search-in { flex: 1; height: 29px; border-radius: 6px; background: #19223c; border: 1px solid rgba(148,163,184,0.18); padding: 0 10px; display: flex; align-items: center; color: #64748b; font-size: 11.5px; }
  .p-dens { width: 29px; height: 29px; border-radius: 6px; background: #19223c; border: 1px solid rgba(148,163,184,0.18); color: #94a3b8; display: flex; align-items: center; justify-content: center; font-size: 13px; }
  .p-pills { display: flex; gap: 6px; margin-top: 7px; }
  .p-pill { padding: 3px 9px; border-radius: 999px; font-size: 10.5px; font-weight: 650; background: #19223c; color: #94a3b8; }
  .p-pill.active { background: rgba(99,102,241,0.2); color: #a5b4fc; border: 1px solid #6366f1; }
  .p-list { flex: 1; padding: 8px 12px; display: flex; flex-direction: column; gap: 6px; }
  .p-sec { display: flex; justify-content: space-between; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; }
  .p-sec .site { color: #34d399; text-transform: none; letter-spacing: 0; }
  .row { padding: 8px 10px; border-radius: 10px; background: #11182c; border: 1px solid rgba(148,163,184,0.16); }
  .row.match { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,0.18); }
  .r-top { display: flex; align-items: center; gap: 9px; margin-bottom: 6px; }
  .r-iss { font-size: 13px; font-weight: 700; display: flex; align-items: center; gap: 5px; }
  .tag { font-size: 9px; padding: 1px 5px; border-radius: 4px; background: #19223c; color: #94a3b8; text-transform: uppercase; font-weight: 700; }
  .tag.rc { color: #a5b4fc; border: 1px solid rgba(99,102,241,0.35); }
  .r-lbl { font-size: 11px; color: #94a3b8; }
  .r-bot { display: flex; align-items: center; justify-content: space-between; }
  .r-left { display: flex; align-items: center; gap: 10px; }
  .kbd {
    width: 17px; height: 17px; border-radius: 4px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.22); color: #94a3b8;
    font-size: 9.5px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center;
  }
  .digits { font-size: 20.5px; font-weight: 800; letter-spacing: 0.08em; color: #818cf8; }
  .digits.urgent { color: #f87171; }
  .next-h { font-size: 10px; color: #64748b; margin-left: 6px; }
  .r-right { display: flex; align-items: center; gap: 7px; }
  .fill-b { padding: 3px 9px; border-radius: 5px; background: rgba(99,102,241,0.18); border: 1px solid #6366f1; color: #a5b4fc; font-size: 11px; font-weight: 700; }
  .p-foot { padding: 7px 12px; background: #11182c; border-top: 1px solid rgba(148,163,184,0.14); display: flex; justify-content: space-between; align-items: center; font-size: 10.5px; color: #64748b; }
  .p-foot-links { display: flex; gap: 9px; color: #818cf8; font-weight: 600; }
</style></head><body>
  <div class="hero-header">
    <div>
      <div class="hero-title">Smart Matching, <span>Autofill</span> &amp; Right-Click Menu</div>
      <div class="hero-sub">Works across iframes &amp; Shadow DOM with keyboard shortcuts (1–9 copy, Shift+Enter / Alt+Shift+A fill) and local brand icons.</div>
    </div>
    <div class="hero-tag">${brandLogoSvg(22)} Authenticator</div>
  </div>
  <div class="browser-win">
    <div class="browser-bar">
      <div class="dots"><div class="dot" style="background:#ef4444"></div><div class="dot" style="background:#f59e0b"></div><div class="dot" style="background:#10b981"></div></div>
      <div class="url-bar">🔒 https://<strong>github.com</strong>/sessions/two-factor/app</div>
      <div class="ext-icon-btn">${brandLogoSvg(18)}</div>
    </div>
    <div class="viewport">
      <div class="page-login">
        <div class="login-card">
          <h3>Two-factor authentication</h3>
          <p>Enter the 6-digit code from your authenticator app to verify your identity.</p>
          <div class="otp-input-box mono">482910</div>
          <div class="verify-btn">Verify</div>
          <div class="filled-chip">✓ Filled automatically via Shadow DOM / iframe autofill</div>
          <div class="ctx-menu">
            <div class="ctx-item muted"><span>Paste</span><span>Ctrl+V</span></div>
            <div class="ctx-sep"></div>
            <div class="ctx-item hl"><span>⚡ Fill 2FA code</span><span style="font-size:10px;opacity:0.9;">Alt+Shift+A</span></div>
            <div class="ctx-item"><span>⧉ Copy 2FA code</span><span style="font-size:10px;color:#94a3b8;">Authenticator</span></div>
          </div>
        </div>
      </div>
      <div class="popup">
        <div class="p-head">
          <div class="p-brand">${brandLogoSvg(24)} Authenticator</div>
          <div class="p-actions">
            <div class="p-scan">Scan</div>
            <div class="p-icon">+</div>
            <div class="p-icon" title="Privacy Mode">👁</div>
            <div class="p-icon">🔒</div>
            <div class="p-icon">⚙</div>
          </div>
        </div>
        <div class="p-search">
          <div class="p-search-row">
            <div class="p-search-in">Search accounts or domains… (/)</div>
            <div class="p-dens">≡</div>
          </div>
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
              ${brandBadge('github', 28)}
              <div>
                <div class="r-iss">GitHub <span class="tag">Work</span><span class="tag rc">8/10</span></div>
                <div class="r-lbl">dev@example.com</div>
              </div>
            </div>
            <div class="r-bot">
              <div class="r-left"><span class="kbd mono">1</span><div class="digits mono">482 910</div></div>
              <div class="r-right">
                <span class="fill-b">⚡ Fill</span>
                ${ringSvg(26, 10, 18, '#6366f1', '21', 9.5)}
              </div>
            </div>
          </div>
          <div class="p-sec" style="margin-top:2px"><span>Other Accounts</span><span>3</span></div>
          <div class="row">
            <div class="r-top">
              ${brandBadge('cloudflare', 28)}
              <div>
                <div class="r-iss">Cloudflare <span class="tag">Work</span></div>
                <div class="r-lbl">ops@acme.io</div>
              </div>
            </div>
            <div class="r-bot">
              <div class="r-left"><span class="kbd mono">2</span><div class="digits mono">739 204</div></div>
              ${ringSvg(26, 10, 18, '#6366f1', '21', 9.5)}
            </div>
          </div>
          <div class="row">
            <div class="r-top">
              ${brandBadge('aws', 28)}
              <div>
                <div class="r-iss">AWS Console <span class="tag">Work</span></div>
                <div class="r-lbl">admin-prod</div>
              </div>
            </div>
            <div class="r-bot">
              <div class="r-left"><span class="kbd mono">3</span><div><span class="digits urgent mono">194 608</span><span class="next-h mono">Next 802 511</span></div></div>
              ${ringSvg(26, 10, 52, '#f87171', '4', 9.5)}
            </div>
          </div>
          <div class="row">
            <div class="r-top">
              ${brandBadge('steam', 28)}
              <div>
                <div class="r-iss">Steam <span class="tag">STEAM</span></div>
                <div class="r-lbl">player_one</div>
              </div>
            </div>
            <div class="r-bot">
              <div class="r-left"><span class="kbd mono">4</span><div class="digits mono">K7M9P</div></div>
              ${ringSvg(26, 10, 18, '#6366f1', '21', 9.5)}
            </div>
          </div>
        </div>
        <div class="p-foot"><span>🔒 AES-256 · Synced</span><div class="p-foot-links"><span>Trash (2)</span><span>Backup &amp; Settings</span></div></div>
      </div>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(screenshot1Html, 1280, 800, path.join(OUT_DIR, 'screenshot-1-popup-autofill-1280x800.png'));

// 5. Screenshot 2: Live In-Browser QR Capture Overlay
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
      <div class="hero-sub">Drag over any QR code (Alt+Shift+Q), upload/paste a QR image, or right-click an image — zero phone required.</div>
    </div>
    <div class="hero-tag">${brandLogoSvg(22)} Authenticator</div>
  </div>
  <div class="browser-win">
    <div class="browser-bar">
      <div class="dots"><div class="dot" style="background:#ef4444"></div><div class="dot" style="background:#f59e0b"></div><div class="dot" style="background:#10b981"></div></div>
      <div class="url-bar">🔒 https://<strong>github.com</strong>/settings/two_factor_authentication/setup</div>
      <div class="ext-icon-btn">${brandLogoSvg(18)}</div>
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

// 6. Screenshot 3: Zero-Knowledge Sync, Selective Backup & Migration
const screenshot3Html = `<!doctype html><html><head><style>
  ${SCREENSHOT_FRAME_CSS}
  .sel-box {
    padding: 8px 11px; border-radius: 7px; background: #19223c;
    border: 1px solid rgba(129,140,248,0.4); color: #e2e8f0; font-size: 12px;
    display: flex; justify-content: space-between; align-items: center;
  }
  .inp {
    padding: 8px 11px; border-radius: 7px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.28); color: #cbd5e1; font-size: 12px;
  }
  .btn-p {
    padding: 8px 12px; border-radius: 7px; background: #6366f1;
    color: #fff; font-size: 12px; font-weight: 700; text-align: center;
  }
  .btn-row { display: grid; grid-template-columns: 1fr 1fr; gap: 7px; }
  .btn-s {
    padding: 7px 10px; border-radius: 7px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.28); color: #e2e8f0; font-size: 11px; font-weight: 650; text-align: center;
  }
  .stat-row {
    display: flex; justify-content: space-between; padding: 7px 10px;
    border-radius: 7px; background: #19223c; font-size: 11.5px;
  }
  .stat-row strong { color: #34d399; }
  .imp-chips { display: flex; flex-wrap: wrap; gap: 5px; }
  .imp-chip {
    padding: 3px 7px; border-radius: 5px; font-size: 10px; font-weight: 650;
    background: #19223c; border: 1px solid rgba(148,163,184,0.22); color: #cbd5e1;
  }
  .qr-mig-row { display: flex; align-items: center; gap: 14px; }
  .qr-mig {
    width: 118px; height: 118px; flex-shrink: 0;
    padding: 6px; background: #ffffff; border-radius: 10px;
  }
  .qr-mig svg { width: 100%; height: 100%; display: block; }
  .bar-track { height: 7px; border-radius: 999px; background: #1e293b; overflow: hidden; }
  .bar-fill { width: 18%; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #34d399, #6366f1); }
</style></head><body>
  <div class="hero-header">
    <div>
      <div class="hero-title"><span>Zero-Knowledge Sync</span>, Selective Backup &amp; Migration</div>
      <div class="hero-sub">Export by folder or selection, print an offline Emergency Sheet, import encrypted Aegis/2FAS backups, or sync ciphertext via browser sync.</div>
    </div>
    <div class="hero-tag">${brandLogoSvg(22)} Authenticator</div>
  </div>
  <div class="browser-win">
    <div class="browser-bar">
      <div class="dots"><div class="dot" style="background:#ef4444"></div><div class="dot" style="background:#f59e0b"></div><div class="dot" style="background:#10b981"></div></div>
      <div class="url-bar">🔒 extension://<strong>authenticator</strong>/options/index.html#backup</div>
      <div class="ext-icon-btn">${brandLogoSvg(18)}</div>
    </div>
    <div class="viewport">
      <div class="opt-page">
        <div class="opt-top">
          <div class="opt-brand">
            ${brandLogoSvg(36)}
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
            <div class="nav-item">∿ Vault Health</div>
            <div class="nav-item">🗑 Trash (2)</div>
          </div>
          <div class="opt-col">
            <div class="opt-card" style="flex:1;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <h4>Selective Export &amp; Backup</h4>
                <span class="pill-ok">Backed up 2d ago</span>
              </div>
              <p>Export your full vault, a single folder, or selected accounts to encrypted backup, URIs, or a print-ready Emergency Sheet.</p>
              <div style="font-size:10.5px;color:#94a3b8;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;">Export Scope</div>
              <div class="sel-box"><span>Folder: Work (5 accounts)</span><span>▾</span></div>
              <div class="inp">••••••••••••••••••••</div>
              <div class="btn-p">Export Encrypted (5)</div>
              <div class="btn-row">
                <div class="btn-s">🖨 Emergency Sheet</div>
                <div class="btn-s">Export otpauth://</div>
              </div>
              <div style="margin-top:4px;font-size:10.5px;color:#94a3b8;font-weight:700;text-transform:uppercase;letter-spacing:0.04em;">Supported Importers (incl. RFC 7914 scrypt)</div>
              <div class="imp-chips">
                <span class="imp-chip">Aegis Encrypted</span>
                <span class="imp-chip">2FAS</span>
                <span class="imp-chip">Ente Auth</span>
                <span class="imp-chip">Bitwarden</span>
                <span class="imp-chip">1Password</span>
                <span class="imp-chip">KeePassXC</span>
                <span class="imp-chip">Proton Auth</span>
              </div>
            </div>
          </div>
          <div class="opt-col">
            <div class="opt-card">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <h4>Zero-Knowledge Browser Sync</h4>
                <span class="pill-ok">Enabled</span>
              </div>
              <p>Only AES-256-GCM encrypted chunks are stored in browser sync. Your master passphrase never leaves this device.</p>
              <div class="stat-row"><span>Storage Used</span><strong>2.4 / 96 KB (2 chunks)</strong></div>
              <div class="bar-track"><div class="bar-fill"></div></div>
              <div class="btn-row">
                <div class="btn-s">↑ Push Now</div>
                <div class="btn-s">↓ Pull Latest</div>
              </div>
            </div>
            <div class="opt-card" style="flex:1;justify-content:center;">
              <h4>Google Authenticator Migration QR</h4>
              <div class="qr-mig-row">
                <div class="qr-mig">${migrationQrSvg}</div>
                <p>Transfer accounts offline between your browser and mobile authenticator app using standard Google Migration QR codes.</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(screenshot3Html, 1280, 800, path.join(OUT_DIR, 'screenshot-3-vault-manager-1280x800.png'));

// 7. NEW Screenshot 4: Privacy Mode, Compact View & Recovery Codes Vault
const screenshot4Html = `<!doctype html><html><head><style>
  ${SCREENSHOT_FRAME_CSS}
  .split-stage {
    width: 100%; height: 100%;
    background: radial-gradient(circle at 10% 10%, #17203a, #0b1020 75%);
    padding: 24px 32px;
    display: grid;
    grid-template-columns: 382px minmax(0, 1fr);
    gap: 24px;
    align-items: stretch;
  }
  .popup-compact {
    border-radius: 14px;
    background: #0b1020;
    border: 1px solid rgba(148,163,184,0.3);
    box-shadow: 0 22px 52px rgba(0,0,0,0.58);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .pc-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 9px 12px; background: #11182c; border-bottom: 1px solid rgba(148,163,184,0.16);
  }
  .pc-brand { display: flex; align-items: center; gap: 7px; font-weight: 750; font-size: 13.5px; }
  .pc-icons { display: flex; gap: 5px; }
  .pc-ic {
    width: 25px; height: 25px; border-radius: 6px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.18); color: #94a3b8;
    display: flex; align-items: center; justify-content: center; font-size: 11.5px;
  }
  .pc-ic.on { background: rgba(99,102,241,0.22); border-color: #6366f1; color: #a5b4fc; }
  .pc-body { flex: 1; padding: 8px 9px; display: flex; flex-direction: column; gap: 5px; }
  .pc-row {
    display: flex; align-items: center; gap: 6px; padding: 6px 8px;
    border-radius: 7px; background: #11182c; border: 1px solid rgba(148,163,184,0.15);
  }
  .pc-row.hi { border-color: #6366f1; background: rgba(99,102,241,0.08); }
  .pc-kbd {
    width: 15px; height: 15px; border-radius: 3px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.2); color: #94a3b8;
    font-size: 9px; font-weight: 700; display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .pc-meta { flex: 1; min-width: 0; }
  .pc-iss { font-size: 12px; font-weight: 700; }
  .pc-lbl { font-size: 10px; color: #94a3b8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pc-code { font-size: 14.5px; font-weight: 800; letter-spacing: 0.06em; color: #818cf8; white-space: nowrap; }
  .pc-code.mask { letter-spacing: 0.09em; color: #a5b4fc; opacity: 0.82; }
  .pc-dots { color: #64748b; font-size: 13px; font-weight: 800; padding: 0 2px; }
  .pc-foot {
    padding: 7px 11px; background: #11182c; border-top: 1px solid rgba(148,163,184,0.14);
    display: flex; justify-content: space-between; font-size: 10px; color: #64748b;
  }
  .pc-foot strong { color: #34d399; }
  .right-col { display: flex; flex-direction: column; gap: 14px; min-height: 0; }
  .rec-card {
    flex: 1;
    border-radius: 14px; background: #11182c; border: 1px solid rgba(148,163,184,0.22);
    padding: 18px 20px; display: flex; flex-direction: column; justify-content: flex-start; gap: 12px;
  }
  .rec-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .rec-title { display: flex; align-items: center; gap: 10px; }
  .rec-title h4 { font-size: 16px; font-weight: 750; }
  .rec-title small { display: block; font-size: 11.5px; color: #94a3b8; }
  .rc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; align-content: start; }
  .rc-item {
    display: flex; align-items: center; gap: 8px; padding: 7px 10px;
    border-radius: 7px; background: #19223c; border: 1px solid rgba(148,163,184,0.18);
    font-size: 12.5px; color: #e2e8f0;
  }
  .rc-item.used { opacity: 0.55; text-decoration: line-through; color: #94a3b8; }
  .chk {
    width: 14px; height: 14px; border-radius: 4px; border: 1.5px solid #64748b;
    display: inline-flex; align-items: center; justify-content: center; font-size: 10px; flex-shrink: 0;
  }
  .chk.on { background: #6366f1; border-color: #6366f1; color: #fff; }
  .notes-box {
    margin-top: auto;
    padding: 12px 14px; border-radius: 8px; background: #0b1020;
    border: 1px solid rgba(148,163,184,0.2); font-size: 11.5px; color: #cbd5e1; line-height: 1.5;
  }
  .extra-strip {
    display: grid; grid-template-columns: 1fr 1fr; gap: 12px;
  }
  .mini-card {
    padding: 12px 14px; border-radius: 12px; background: #11182c;
    border: 1px solid rgba(148,163,184,0.18); display: flex; flex-direction: column; gap: 4px;
  }
  .mini-card strong { font-size: 12.5px; color: #f8fafc; }
  .mini-card small { font-size: 11px; color: #94a3b8; line-height: 1.35; }
</style></head><body>
  <div class="hero-header">
    <div>
      <div class="hero-title"><span>Privacy Mode</span>, Compact View &amp; Recovery Vault</div>
      <div class="hero-sub">Mask codes during screen shares, scan large vaults faster, and keep encrypted recovery codes &amp; notes inside your vault.</div>
    </div>
    <div class="hero-tag">${brandLogoSvg(22)} Authenticator</div>
  </div>
  <div class="browser-win">
    <div class="browser-bar">
      <div class="dots"><div class="dot" style="background:#ef4444"></div><div class="dot" style="background:#f59e0b"></div><div class="dot" style="background:#10b981"></div></div>
      <div class="url-bar">🔒 extension://<strong>authenticator</strong>/popup/index.html</div>
      <div class="ext-icon-btn">${brandLogoSvg(18)}</div>
    </div>
    <div class="viewport">
      <div class="split-stage">
        <div class="popup-compact">
          <div class="pc-head">
            <div class="pc-brand">${brandLogoSvg(20)} Authenticator</div>
            <div class="pc-icons">
              <div class="pc-ic on" title="Privacy Mode Active">🙈</div>
              <div class="pc-ic on" title="Compact View Active">≡</div>
              <div class="pc-ic">🔒</div>
            </div>
          </div>
          <div class="pc-body">
            <div class="pc-row hi">
              <span class="pc-kbd mono">1</span>${brandBadge('github', 22)}
              <div class="pc-meta"><div class="pc-iss">GitHub</div><div class="pc-lbl">dev@example.com</div></div>
              <span class="pc-code mono">482 910</span>${ringSvg(20, 8, 14, '#6366f1', '21', 7.5)}<span class="pc-dots">⋮</span>
            </div>
            <div class="pc-row">
              <span class="pc-kbd mono">2</span>${brandBadge('cloudflare', 22)}
              <div class="pc-meta"><div class="pc-iss">Cloudflare</div><div class="pc-lbl">ops@acme.io</div></div>
              <span class="pc-code mask mono">••• •••</span>${ringSvg(20, 8, 14, '#6366f1', '21', 7.5)}<span class="pc-dots">⋮</span>
            </div>
            <div class="pc-row">
              <span class="pc-kbd mono">3</span>${brandBadge('aws', 22)}
              <div class="pc-meta"><div class="pc-iss">AWS Console</div><div class="pc-lbl">admin-prod</div></div>
              <span class="pc-code mask mono">••• •••</span>${ringSvg(20, 8, 38, '#f87171', '4', 7.5)}<span class="pc-dots">⋮</span>
            </div>
            <div class="pc-row">
              <span class="pc-kbd mono">4</span>${brandBadge('google', 22)}
              <div class="pc-meta"><div class="pc-iss">Google</div><div class="pc-lbl">you@gmail.com</div></div>
              <span class="pc-code mask mono">••• •••</span>${ringSvg(20, 8, 14, '#6366f1', '21', 7.5)}<span class="pc-dots">⋮</span>
            </div>
            <div class="pc-row">
              <span class="pc-kbd mono">5</span>${brandBadge('stripe', 22)}
              <div class="pc-meta"><div class="pc-iss">Stripe</div><div class="pc-lbl">billing@acme.io</div></div>
              <span class="pc-code mask mono">••• •••</span>${ringSvg(20, 8, 14, '#6366f1', '21', 7.5)}<span class="pc-dots">⋮</span>
            </div>
            <div class="pc-row">
              <span class="pc-kbd mono">6</span>${brandBadge('discord', 22, '#e11d48')}
              <div class="pc-meta"><div class="pc-iss">Discord (Custom)</div><div class="pc-lbl">@developer</div></div>
              <span class="pc-code mask mono">••• •••</span>${ringSvg(20, 8, 14, '#6366f1', '21', 7.5)}<span class="pc-dots">⋮</span>
            </div>
            <div class="pc-row">
              <span class="pc-kbd mono">7</span>${brandBadge('proton', 22)}
              <div class="pc-meta"><div class="pc-iss">Proton Mail</div><div class="pc-lbl">private@proton.me</div></div>
              <span class="pc-code mask mono">••• •••</span>${ringSvg(20, 8, 14, '#6366f1', '21', 7.5)}<span class="pc-dots">⋮</span>
            </div>
          </div>
          <div class="pc-foot"><span>Privacy Mode ON · Click to copy</span><strong>Clipboard: 30s</strong></div>
        </div>
        <div class="right-col">
          <div class="rec-card">
            <div class="rec-head">
              <div class="rec-title">
                ${brandBadge('github', 34)}
                <div><h4>Recovery Codes &amp; Notes</h4><small>GitHub · dev@example.com — Stored encrypted inside vault</small></div>
              </div>
              <span class="pill-info">6 / 8 unused</span>
            </div>
            <div class="rc-grid mono">
              <div class="rc-item used"><span class="chk on">✓</span>a4c8f-92e1b</div>
              <div class="rc-item"><span class="chk"></span>7d12e-33ab9</div>
              <div class="rc-item used"><span class="chk on">✓</span>c8901-4f5a2</div>
              <div class="rc-item"><span class="chk"></span>5f2b7-81cd4</div>
              <div class="rc-item"><span class="chk"></span>91e4a-2b6c8</div>
              <div class="rc-item"><span class="chk"></span>3b8d2-77fe0</div>
              <div class="rc-item"><span class="chk"></span>6e04f-1a9d3</div>
              <div class="rc-item"><span class="chk"></span>82b5c-4e71f</div>
            </div>
            <div style="display:flex;gap:8px;align-items:center;">
              <span class="pill-info">Import .txt (GitHub · Google · Generic)</span>
              <span class="pill-ok">Auto-saved encrypted</span>
            </div>
            <div class="notes-box">
              <strong style="color:#94a3b8;font-size:10px;text-transform:uppercase;letter-spacing:0.05em;display:block;margin-bottom:4px;">Encrypted Notes</strong>
              Primary org admin token. Backup hardware key stored in home safe. Rotate recovery codes after next team audit.
            </div>
          </div>
          <div class="extra-strip">
            <div class="mini-card">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <strong>🗑 30-Day Trash &amp; Undo</strong>
                <span class="pill-ok">Safe Delete</span>
              </div>
              <small>Deleted accounts stay recoverable for 30 days with one-click Undo to prevent accidental lockout.</small>
            </div>
            <div class="mini-card">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <strong>⏱ Clipboard Auto-Clear</strong>
                <span class="pill-info">30s / Period</span>
              </div>
              <small>Automatically wipes copied 2FA codes and secrets after a configurable timeout — no clipboardRead permission.</small>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(screenshot4Html, 1280, 800, path.join(OUT_DIR, 'screenshot-4-privacy-compact-recovery-1280x800.png'));

// 8. NEW Screenshot 5: Vault Health, Clock Drift Offset & 6 Languages
const screenshot5Html = `<!doctype html><html><head><style>
  ${SCREENSHOT_FRAME_CSS}
  .h-list { display: flex; flex-direction: column; gap: 7px; }
  .h-item {
    display: flex; align-items: center; justify-content: space-between; gap: 10px;
    padding: 9px 11px; border-radius: 9px; background: #19223c;
    border: 1px solid rgba(16,185,129,0.35);
  }
  .h-item.warn { border-color: #f59e0b; background: rgba(245,158,11,0.09); }
  .h-item strong { display: block; font-size: 12px; }
  .h-item small { display: block; font-size: 10.5px; color: #94a3b8; }
  .h-btn {
    padding: 4px 8px; border-radius: 6px; background: #11182c;
    border: 1px solid rgba(148,163,184,0.32); color: #e2e8f0;
    font-size: 10.5px; font-weight: 700; white-space: nowrap;
  }
  .clk-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .clk-box {
    padding: 10px 12px; border-radius: 9px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.18);
  }
  .clk-lbl { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #94a3b8; }
  .clk-val { font-size: 17px; font-weight: 800; color: #f8fafc; margin-top: 2px; }
  .clk-sub { font-size: 10px; color: #34d399; margin-top: 1px; }
  .presets { display: flex; flex-wrap: wrap; gap: 5px; }
  .pre {
    padding: 4px 8px; border-radius: 6px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.25); color: #cbd5e1;
    font-size: 11px; font-weight: 650;
  }
  .pre.pri { background: rgba(99,102,241,0.2); border-color: #6366f1; color: #a5b4fc; }
  .lang-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
  .lang-pill {
    padding: 6px 8px; border-radius: 7px; background: #19223c;
    border: 1px solid rgba(148,163,184,0.22); text-align: center;
    font-size: 11.5px; font-weight: 700; color: #e2e8f0;
  }
  .lang-pill.active { background: rgba(99,102,241,0.2); border-color: #6366f1; color: #c7d2fe; }
  .bulk-chips { display: flex; flex-wrap: wrap; gap: 5px; }
</style></head><body>
  <div class="hero-header">
    <div>
      <div class="hero-title"><span>Vault Health</span>, Clock Offset &amp; 6 Languages</div>
      <div class="hero-sub">Offline security audit, manual TOTP time-drift adjustment, bulk Vault Manager actions, and built-in localization.</div>
    </div>
    <div class="hero-tag">${brandLogoSvg(22)} Authenticator</div>
  </div>
  <div class="browser-win">
    <div class="browser-bar">
      <div class="dots"><div class="dot" style="background:#ef4444"></div><div class="dot" style="background:#f59e0b"></div><div class="dot" style="background:#10b981"></div></div>
      <div class="url-bar">🔒 extension://<strong>authenticator</strong>/options/index.html#health</div>
      <div class="ext-icon-btn">${brandLogoSvg(18)}</div>
    </div>
    <div class="viewport">
      <div class="opt-page">
        <div class="opt-top">
          <div class="opt-brand">
            ${brandLogoSvg(36)}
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
            <div class="nav-item">⬆ Backup &amp; Migration</div>
            <div class="nav-item">⚙ Appearance &amp; UX</div>
            <div class="nav-item">▦ Accounts (12)</div>
            <div class="nav-item active">∿ Vault Health (1)</div>
            <div class="nav-item">🗑 Trash (2)</div>
          </div>
          <div class="opt-col">
            <div class="opt-card" style="flex:1;">
              <div style="display:flex;justify-content:space-between;align-items:center;">
                <h4>Vault Health Check</h4>
                <span class="pill-warn">1 issue found</span>
              </div>
              <div class="h-list">
                <div class="h-item">
                  <div><strong>Vault Encryption</strong><small>AES-256-GCM master passphrase active.</small></div>
                  <span class="pill-ok">OK</span>
                </div>
                <div class="h-item">
                  <div><strong>Backup Status</strong><small>Last full backup 2 days ago.</small></div>
                  <span class="pill-ok">OK</span>
                </div>
                <div class="h-item">
                  <div><strong>Duplicate Secrets</strong><small>No duplicate Base32 secrets found.</small></div>
                  <span class="pill-ok">OK</span>
                </div>
                <div class="h-item warn">
                  <div><strong>Autofill Domain Mapping</strong><small>2 accounts have no mapped website domain.</small></div>
                  <span class="h-btn">Select Unmapped</span>
                </div>
                <div class="h-item">
                  <div><strong>Recovery Codes</strong><small>6 of 12 accounts store unused recovery codes.</small></div>
                  <span class="pill-ok">OK</span>
                </div>
              </div>
            </div>
          </div>
          <div class="opt-col">
            <div class="opt-card">
              <h4>Clock &amp; Time-Drift Offset (TOTP)</h4>
              <p>Adjust for skewed system clocks without any external network call (-300s to +300s).</p>
              <div class="clk-grid">
                <div class="clk-box">
                  <div class="clk-lbl">Device UTC</div>
                  <div class="clk-val mono">10:34:18</div>
                  <div class="clk-sub" style="color:#94a3b8;">Unadjusted</div>
                </div>
                <div class="clk-box">
                  <div class="clk-lbl">Adjusted TOTP</div>
                  <div class="clk-val mono">10:34:33</div>
                  <div class="clk-sub">Offset: +15s · 27s left</div>
                </div>
              </div>
              <div class="presets mono">
                <span class="pre">-30s</span><span class="pre">-5s</span><span class="pre">-1s</span>
                <span class="pre pri">Reset (0s)</span>
                <span class="pre">+1s</span><span class="pre">+5s</span><span class="pre">+30s</span>
              </div>
            </div>
            <div class="opt-card" style="flex:1;">
              <h4>6 Built-In Languages &amp; Bulk Manager</h4>
              <div class="lang-grid">
                <div class="lang-pill active">English</div>
                <div class="lang-pill">Español</div>
                <div class="lang-pill">Français</div>
                <div class="lang-pill">Deutsch</div>
                <div class="lang-pill">हिन्दी</div>
                <div class="lang-pill">日本語</div>
              </div>
              <div style="font-size:10px;color:#94a3b8;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-top:2px;">Vault Manager Bulk Actions</div>
              <div class="bulk-chips">
                <span class="pill-info">Move Folder</span>
                <span class="pill-info">Add Domains</span>
                <span class="pill-info">Export Selected</span>
                <span class="pill-warn">Trash + Undo</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body></html>`;
renderHtmlToPng(screenshot5Html, 1280, 800, path.join(OUT_DIR, 'screenshot-5-health-bulk-i18n-1280x800.png'));

// 9. Firefox AMO Recommended Screenshots (2400x1800, 4:3 Retina 2x)
renderHtmlToPng(
  screenshot1Html.replace('padding-left: 88px;', 'padding-left: 62px;'),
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
renderHtmlToPng(
  screenshot4Html,
  2400,
  1800,
  path.join(FF_DIR, 'screenshot-4-privacy-compact-recovery-2400x1800.png'),
  2,
);
renderHtmlToPng(
  screenshot5Html,
  2400,
  1800,
  path.join(FF_DIR, 'screenshot-5-health-bulk-i18n-2400x1800.png'),
  2,
);
