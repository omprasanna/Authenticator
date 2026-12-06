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
  const samples = size <= 32 ? 4 : 2;
  const invSamples = 1 / (samples * samples);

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

          // Outer rounded squircle container
          const dBg = sdfRoundedRect(u, v, 0.5, 0.5, 0.45, 0.45, 0.22);
          const bgAlpha = 1 - smoothstep(-0.012, 0.012, dBg);
          if (bgAlpha <= 0) continue;

          // Rich indigo -> violet diagonal gradient
          const grad = clamp(u * 0.55 + v * 0.65, 0, 1);
          let r = 67 + (109 - 67) * grad;   // #4338CA -> #6D28D9
          let g = 56 + (40 - 56) * grad;
          let b = 202 + (217 - 202) * grad;

          // Subtle top sheen
          const sheen = (1 - smoothstep(0.05, 0.45, v)) * 22;
          r = clamp(r + sheen, 0, 255);
          g = clamp(g + sheen, 0, 255);
          b = clamp(b + sheen * 0.8, 0, 255);

          // Crisp inner border glow
          if (dBg > -0.045 && dBg < 0) {
            const rim = smoothstep(-0.045, -0.01, dBg) * 0.25;
            r = r * (1 - rim) + 224 * rim;
            g = g * (1 - rim) + 231 * rim;
            b = b * (1 - rim) + 255 * rim;
          }

          // Geometric QR / 2FA emblem in crisp white + emerald accent module
          // Top-left finder square (hollow)
          const tlOuter = sdfRoundedRect(u, v, 0.34, 0.34, 0.125, 0.125, 0.03);
          const tlInner = sdfRoundedRect(u, v, 0.34, 0.34, 0.072, 0.072, 0.015);
          const tlDot = sdfRoundedRect(u, v, 0.34, 0.34, 0.036, 0.036, 0.01);

          // Top-right finder square (hollow)
          const trOuter = sdfRoundedRect(u, v, 0.66, 0.34, 0.125, 0.125, 0.03);
          const trInner = sdfRoundedRect(u, v, 0.66, 0.34, 0.072, 0.072, 0.015);
          const trDot = sdfRoundedRect(u, v, 0.66, 0.34, 0.036, 0.036, 0.01);

          // Bottom-left finder square (hollow)
          const blOuter = sdfRoundedRect(u, v, 0.34, 0.66, 0.125, 0.125, 0.03);
          const blInner = sdfRoundedRect(u, v, 0.34, 0.66, 0.072, 0.072, 0.015);
          const blDot = sdfRoundedRect(u, v, 0.34, 0.66, 0.036, 0.036, 0.01);

          // Bottom-right key/check emerald accent modules
          const br1 = sdfRoundedRect(u, v, 0.60, 0.60, 0.048, 0.048, 0.016);
          const br2 = sdfRoundedRect(u, v, 0.72, 0.72, 0.058, 0.058, 0.02);
          const br3 = sdfRoundedRect(u, v, 0.72, 0.59, 0.035, 0.035, 0.012);
          const br4 = sdfRoundedRect(u, v, 0.59, 0.72, 0.035, 0.035, 0.012);

          const isWhite =
            (tlOuter <= 0 && tlInner >= 0) ||
            tlDot <= 0 ||
            (trOuter <= 0 && trInner >= 0) ||
            trDot <= 0 ||
            (blOuter <= 0 && blInner >= 0) ||
            blDot <= 0 ||
            br3 <= 0 ||
            br4 <= 0;

          const isEmerald = br1 <= 0 || br2 <= 0;

          if (isEmerald) {
            r = 52;  // #34D399
            g = 211;
            b = 153;
          } else if (isWhite) {
            r = 255;
            g = 255;
            b = 255;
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
