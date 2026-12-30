import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [16, 32, 48, 128];
const OUT_DIR = path.resolve(process.cwd(), 'public/icons');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter None
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sdfRoundedRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = size <= 32 ? 6 : 4;
  const invSamples = 1 / (samples * samples);
  const aa = 0.75 / size;
  const smallBoost = size <= 24 ? 0.008 : 0;

  function emblemDistances(u, v) {
    const outerHalf = 0.125 + smallBoost;
    const innerHalf = Math.max(0.055, 0.072 - smallBoost * 0.45);
    const dotHalf = 0.036 + smallBoost * 0.35;

    const tlOuter = sdfRoundedRect(u, v, 0.335, 0.335, outerHalf, outerHalf, 0.032);
    const tlInner = sdfRoundedRect(u, v, 0.335, 0.335, innerHalf, innerHalf, 0.016);
    const tlDot = sdfRoundedRect(u, v, 0.335, 0.335, dotHalf, dotHalf, 0.012);
    const tlRing = Math.max(tlOuter, -tlInner);

    const trOuter = sdfRoundedRect(u, v, 0.665, 0.335, outerHalf, outerHalf, 0.032);
    const trInner = sdfRoundedRect(u, v, 0.665, 0.335, innerHalf, innerHalf, 0.016);
    const trDot = sdfRoundedRect(u, v, 0.665, 0.335, dotHalf, dotHalf, 0.012);
    const trRing = Math.max(trOuter, -trInner);

    const blOuter = sdfRoundedRect(u, v, 0.335, 0.665, outerHalf, outerHalf, 0.032);
    const blInner = sdfRoundedRect(u, v, 0.335, 0.665, innerHalf, innerHalf, 0.016);
    const blDot = sdfRoundedRect(u, v, 0.335, 0.665, dotHalf, dotHalf, 0.012);
    const blRing = Math.max(blOuter, -blInner);

    const brW1 = sdfRoundedRect(u, v, 0.732, 0.592, 0.038 + smallBoost * 0.3, 0.038 + smallBoost * 0.3, 0.014);
    const brW2 = sdfRoundedRect(u, v, 0.592, 0.732, 0.038 + smallBoost * 0.3, 0.038 + smallBoost * 0.3, 0.014);

    const dWhite = Math.min(tlRing, tlDot, trRing, trDot, blRing, blDot, brW1, brW2);

    const brE1 = sdfRoundedRect(u, v, 0.598, 0.598, 0.052 + smallBoost * 0.25, 0.052 + smallBoost * 0.25, 0.018);
    const brE2 = sdfRoundedRect(u, v, 0.726, 0.726, 0.062 + smallBoost * 0.25, 0.062 + smallBoost * 0.25, 0.022);
    const dEmerald = Math.min(brE1, brE2);

    return { dWhite, dEmerald, dAll: Math.min(dWhite, dEmerald) };
  }

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) / samples) / size; // 0..1
          const v = (y + (sy + 0.5) / samples) / size; // 0..1

          // Crisp outer rounded squircle container with pixel-exact analytical AA
          const dBg = sdfRoundedRect(u, v, 0.5, 0.5, 0.46, 0.46, 0.23);
          const bgAlpha = 1 - smoothstep(-aa, aa, dBg);
          if (bgAlpha <= 0) continue;

          // Rich multi-stop diagonal gradient: #4F46E5 -> #6D28D9 -> #3B0764/#4338CA
          const tDiag = clamp(u * 0.52 + v * 0.58, 0, 1);
          let r;
          let g;
          let b;
          if (tDiag < 0.55) {
            const k = tDiag / 0.55;
            r = 79 + (109 - 79) * k;   // #4F46E5 -> #6D28D9
            g = 70 + (40 - 70) * k;
            b = 229 + (217 - 229) * k;
          } else {
            const k = (tDiag - 0.55) / 0.45;
            r = 109 + (67 - 109) * k;  // #6D28D9 -> #4338CA
            g = 40 + (46 - 40) * k;
            b = 217 + (178 - 217) * k;
          }

          // Top-left luminous radial spotlight (#818CF8 / #A5B4FC)
          const spotDist = Math.hypot((u - 0.25) / 0.56, (v - 0.18) / 0.50);
          const spot = Math.pow(clamp(1 - spotDist, 0, 1), 2.1) * 0.34;
          r = r * (1 - spot) + 165 * spot;
          g = g * (1 - spot) + 180 * spot;
          b = b * (1 - spot) + 252 * spot;

          // Subtle bottom-right ambient emerald bounce behind accent cluster (#34D399)
          const emGlowDist = Math.hypot((u - 0.70) / 0.42, (v - 0.70) / 0.42);
          const emGlow = Math.pow(clamp(1 - emGlowDist, 0, 1), 2.2) * 0.18;
          r = r * (1 - emGlow) + 52 * emGlow;
          g = g * (1 - emGlow) + 211 * emGlow;
          b = b * (1 - emGlow) + 153 * emGlow;

          // Soft directional top sheen
          const sheen = Math.pow(clamp(1 - v / 0.48, 0, 1), 1.8) * 14;
          r = clamp(r + sheen, 0, 255);
          g = clamp(g + sheen, 0, 255);
          b = clamp(b + sheen * 0.85, 0, 255);

          // Crisp directional inner glass rim highlight (top-left light, bottom-right depth bevel)
          const rimWidth = Math.max(0.016, 1.5 / size);
          const rimMask =
            smoothstep(-rimWidth - aa, -rimWidth + aa, dBg) *
            (1 - smoothstep(-aa, aa, dBg));
          if (rimMask > 0) {
            const dir = clamp(1 - (u * 0.55 + v * 0.55), 0, 1);
            const hiAlpha = rimMask * (0.14 + 0.38 * dir);
            r = r * (1 - hiAlpha) + 224 * hiAlpha;
            g = g * (1 - hiAlpha) + 231 * hiAlpha;
            b = b * (1 - hiAlpha) + 255 * hiAlpha;

            const loAlpha = rimMask * (1 - dir) * 0.24;
            r = r * (1 - loAlpha) + 30 * loAlpha;
            g = g * (1 - loAlpha) + 27 * loAlpha;
            b = b * (1 - loAlpha) + 75 * loAlpha;
          }

          // Soft grounded drop shadow behind QR emblem
          const shadowDist = emblemDistances(u, v - 0.026).dAll;
          const shadowAlpha = (1 - smoothstep(-0.012, 0.036, shadowDist)) * 0.28;
          if (shadowAlpha > 0) {
            r = r * (1 - shadowAlpha) + 15 * shadowAlpha;
            g = g * (1 - shadowAlpha) + 10 * shadowAlpha;
            b = b * (1 - shadowAlpha) + 46 * shadowAlpha;
          }

          // Crisp analytically anti-aliased QR + Security emblem
          const { dWhite, dEmerald } = emblemDistances(u, v);

          const whiteAlpha = 1 - smoothstep(-aa, aa, dWhite);
          if (whiteAlpha > 0) {
            // Subtle pearl-white vertical gradient (#FFFFFF -> #E0E7FF)
            const wg = clamp((v - 0.2) / 0.65, 0, 1);
            const wr = 255 + (224 - 255) * wg;
            const wgn = 255 + (231 - 255) * wg;
            const wb = 255;
            r = r * (1 - whiteAlpha) + wr * whiteAlpha;
            g = g * (1 - whiteAlpha) + wgn * whiteAlpha;
            b = b * (1 - whiteAlpha) + wb * whiteAlpha;
          }

          const emeraldAlpha = 1 - smoothstep(-aa, aa, dEmerald);
          if (emeraldAlpha > 0) {
            // Luminous mint-to-emerald gradient (#6EE7B7 -> #10B981) with top gloss
            const eg = clamp((v - 0.54) / 0.26, 0, 1);
            let er = 110 + (16 - 110) * eg;
            let egn = 231 + (185 - 231) * eg;
            let eb = 183 + (129 - 183) * eg;
            const gloss = clamp(1 - (v - 0.54) / 0.12, 0, 1) * 0.16;
            er = er * (1 - gloss) + 236 * gloss;
            egn = egn * (1 - gloss) + 253 * gloss;
            eb = eb * (1 - gloss) + 245 * gloss;
            r = r * (1 - emeraldAlpha) + er * emeraldAlpha;
            g = g * (1 - emeraldAlpha) + egn * emeraldAlpha;
            b = b * (1 - emeraldAlpha) + eb * emeraldAlpha;
          }

          rAcc += r * bgAlpha;
          gAcc += g * bgAlpha;
          bAcc += b * bgAlpha;
          aAcc += bgAlpha;
        }
      }

      const idx = (y * size + x) * 4;
      const alpha = aAcc * invSamples;
      if (alpha > 0) {
        rgba[idx] = Math.round(clamp(rAcc / aAcc, 0, 255));
        rgba[idx + 1] = Math.round(clamp(gAcc / aAcc, 0, 255));
        rgba[idx + 2] = Math.round(clamp(bAcc / aAcc, 0, 255));
        rgba[idx + 3] = Math.round(clamp(alpha * 255, 0, 255));
      }
    }
  }

  return encodePNG(size, size, rgba);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  const outPath = path.join(OUT_DIR, `icon-${size}.png`);
  fs.writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${size}x${size}, ${png.length} bytes)`);
}
