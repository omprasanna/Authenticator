import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const ROOT = process.cwd();
const TARGET_ARG = process.argv[2] || 'all';
const TARGETS = TARGET_ARG === 'all' ? ['chromium', 'firefox'] : [TARGET_ARG];

const CONTENT_SCRIPTS = [
  { name: 'qr-capture', entry: 'src/content/qr-capture.ts' },
  { name: 'autofill', entry: 'src/content/autofill.ts' },
  { name: 'image-extract', entry: 'src/content/image-extract.ts' },
  { name: 'toast', entry: 'src/content/toast.ts' },
];

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function collectMsgTokens(value, tokens = new Set()) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)) {
      tokens.add(match[1]);
    }
  } else if (Array.isArray(value)) {
    for (const item of value) collectMsgTokens(item, tokens);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) collectMsgTokens(item, tokens);
  }
  return tokens;
}

function validateAndCopyLocales(mergedManifest, outDir) {
  const localesSrc = path.join(ROOT, 'public/_locales');
  const enPath = path.join(localesSrc, 'en/messages.json');
  if (!fs.existsSync(enPath)) {
    throw new Error('public/_locales/en/messages.json missing.');
  }

  const manifestTokens = collectMsgTokens(mergedManifest);
  const enMessages = JSON.parse(fs.readFileSync(enPath, 'utf8'));
  for (const token of manifestTokens) {
    if (!enMessages[token]?.message) {
      throw new Error(`Manifest references missing _locales/en message key: ${token}`);
    }
  }

  for (const entry of fs.readdirSync(localesSrc, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const msgPath = path.join(localesSrc, entry.name, 'messages.json');
    if (!fs.existsSync(msgPath)) continue;
    const catalog = JSON.parse(fs.readFileSync(msgPath, 'utf8'));
    for (const token of manifestTokens) {
      if (!catalog[token]?.message) {
        throw new Error(
          `Locale "${entry.name}" is missing manifest message key: ${token}`,
        );
      }
    }
    const desc = catalog.extDescription?.message;
    if (typeof desc === 'string' && desc.length > 132) {
      throw new Error(
        `Locale "${entry.name}" extDescription exceeds 132-char store limit (${desc.length} chars)`,
      );
    }
  }

  copyDir(localesSrc, path.join(outDir, '_locales'));
}

function writeManifest(target, outDir) {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifests/base.json'), 'utf8'));
  const override = JSON.parse(fs.readFileSync(path.join(ROOT, `manifests/${target}.json`), 'utf8'));
  const merged = {
    ...base,
    ...override,
    permissions: Array.from(
      new Set([...(base.permissions ?? []), ...(override.permissions ?? [])]),
    ),
  };
  if (typeof merged.description === 'string' && merged.description.length > 132) {
    throw new Error(
      `Manifest description exceeds 132-char store limit (${merged.description.length} chars)`,
    );
  }
  validateAndCopyLocales(merged, outDir);
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(merged, null, 2) + '\n');
}

async function buildTarget(target) {
  if (!['chromium', 'firefox'].includes(target)) {
    throw new Error(`Unknown build target: ${target}. Use chromium, firefox, or all.`);
  }

  const outDir = path.join(ROOT, 'dist', target);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  console.log(`\n=== Building Authenticator for ${target} ===`);

  // 1. Build React extension pages (popup & options)
  await build({
    configFile: false,
    root: path.join(ROOT, 'src'),
    base: './',
    plugins: [react()],
    define: {
      __EXT_TARGET__: JSON.stringify(target),
    },
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      target: 'es2022',
      rollupOptions: {
        input: {
          popup: path.join(ROOT, 'src/popup/index.html'),
          options: path.join(ROOT, 'src/options/index.html'),
          sidepanel: path.join(ROOT, 'src/sidepanel/index.html'),
          ...(target === 'chromium'
            ? { offscreen: path.join(ROOT, 'src/offscreen/clipboard.html') }
            : {}),
        },
        output: {
          entryFileNames: 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash].[ext]',
        },
      },
    },
  });

  // 2. Build self-contained background worker (ESM for Chromium SW, IIFE for Firefox event page)
  await build({
    configFile: false,
    root: ROOT,
    define: {
      __EXT_TARGET__: JSON.stringify(target),
    },
    build: {
      outDir: path.join(outDir, 'background'),
      emptyOutDir: false,
      sourcemap: false,
      minify: 'esbuild',
      target: 'es2022',
      lib: {
        entry: path.join(ROOT, 'src/background/index.ts'),
        name: target === 'firefox' ? 'AuthenticatorBackground' : undefined,
        formats: [target === 'firefox' ? 'iife' : 'es'],
        fileName: () => 'index.js',
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  });

  // 3. Build self-contained IIFE content scripts (compatible with scripting.executeScript across Chromium & Firefox)
  for (const cs of CONTENT_SCRIPTS) {
    await build({
      configFile: false,
      root: ROOT,
      define: {
        __EXT_TARGET__: JSON.stringify(target),
      },
      build: {
        outDir: path.join(outDir, 'content'),
        emptyOutDir: false,
        sourcemap: false,
        minify: 'esbuild',
        target: 'es2022',
        lib: {
          entry: path.join(ROOT, cs.entry),
          name: `AuthContent_${cs.name.replace(/-/g, '_')}`,
          formats: ['iife'],
          fileName: () => `${cs.name}.js`,
        },
        rollupOptions: {
          output: {
            inlineDynamicImports: true,
          },
        },
      },
    });
  }

  // 4. Copy icons & write merged manifest
  const iconsSrc = path.join(ROOT, 'public/icons');
  if (!fs.existsSync(iconsSrc)) {
    throw new Error('public/icons missing. Run npm run generate:icons first.');
  }
  copyDir(iconsSrc, path.join(outDir, 'icons'));
  writeManifest(target, outDir);

  console.log(`Built ${target} -> ${outDir}`);
}

for (const target of TARGETS) {
  await buildTarget(target);
}
