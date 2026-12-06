import jsQR from 'jsqr';
import { parseGoogleMigrationUri } from './google-migration';
import { parseOtpAuthUri, type ParsedOtpAccount } from './otpauth';

export interface RgbaImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Adds a solid white quiet zone around RGBA image data (helps jsQR decode marginless web QRs).
 */
function addWhiteBorder(img: RgbaImage, borderPx: number): RgbaImage {
  const newW = img.width + borderPx * 2;
  const newH = img.height + borderPx * 2;
  const out = new Uint8ClampedArray(newW * newH * 4);
  out.fill(255);

  for (let y = 0; y < img.height; y++) {
    const srcOffset = y * img.width * 4;
    const dstOffset = ((y + borderPx) * newW + borderPx) * 4;
    out.set(img.data.subarray(srcOffset, srcOffset + img.width * 4), dstOffset);
  }
  return { data: out, width: newW, height: newH };
}

/**
 * Nearest-neighbor integer upscale for crisp small QR codes.
 */
function upscaleNearest(img: RgbaImage, factor: number): RgbaImage {
  const newW = img.width * factor;
  const newH = img.height * factor;
  const out = new Uint8ClampedArray(newW * newH * 4);

  for (let y = 0; y < newH; y++) {
    const sy = Math.floor(y / factor);
    for (let x = 0; x < newW; x++) {
      const sx = Math.floor(x / factor);
      const sIdx = (sy * img.width + sx) * 4;
      const dIdx = (y * newW + x) * 4;
      out[dIdx] = img.data[sIdx];
      out[dIdx + 1] = img.data[sIdx + 1];
      out[dIdx + 2] = img.data[sIdx + 2];
      out[dIdx + 3] = 255;
    }
  }
  return { data: out, width: newW, height: newH };
}

/**
 * Downscales large screenshots with simple area sampling.
 */
function downscaleToMax(img: RgbaImage, maxDim: number): RgbaImage {
  const scale = maxDim / Math.max(img.width, img.height);
  if (scale >= 1) return img;
  const newW = Math.max(1, Math.round(img.width * scale));
  const newH = Math.max(1, Math.round(img.height * scale));
  const out = new Uint8ClampedArray(newW * newH * 4);

  for (let y = 0; y < newH; y++) {
    const sy = Math.min(img.height - 1, Math.floor(y / scale));
    for (let x = 0; x < newW; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x / scale));
      const sIdx = (sy * img.width + sx) * 4;
      const dIdx = (y * newW + x) * 4;
      out[dIdx] = img.data[sIdx];
      out[dIdx + 1] = img.data[sIdx + 1];
      out[dIdx + 2] = img.data[sIdx + 2];
      out[dIdx + 3] = 255;
    }
  }
  return { data: out, width: newW, height: newH };
}

/**
 * Flattens alpha onto white background and stretches luminance contrast.
 */
function normalizeContrast(img: RgbaImage): RgbaImage {
  const out = new Uint8ClampedArray(img.data.length);
  let minL = 255;
  let maxL = 0;
  const lum = new Uint8Array(img.width * img.height);

  for (let i = 0, p = 0; i < img.data.length; i += 4, p++) {
    const a = img.data[i + 3] / 255;
    const r = img.data[i] * a + 255 * (1 - a);
    const g = img.data[i + 1] * a + 255 * (1 - a);
    const b = img.data[i + 2] * a + 255 * (1 - a);
    const l = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    lum[p] = l;
    if (l < minL) minL = l;
    if (l > maxL) maxL = l;
  }

  const range = Math.max(1, maxL - minL);
  for (let p = 0, i = 0; p < lum.length; p++, i += 4) {
    const v = Math.round(((lum[p] - minL) / range) * 255);
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  return { data: out, width: img.width, height: img.height };
}

/**
 * Multi-pass QR decoder over raw RGBA pixels.
 * Handles dark-mode inverted QRs, marginless QRs, tiny QRs, transparent PNGs, and ultra-high-DPI captures.
 */
export function decodeQrFromRgba(img: RgbaImage): string | null {
  if (img.width < 10 || img.height < 10) return null;

  // Pass 1: Direct decode (handles both normal and dark-mode inverted QRs)
  const direct = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  if (direct?.data) return direct.data;

  // Pass 2: Flatten transparency + contrast stretch + white quiet zone
  const normalized = normalizeContrast(img);
  const bordered = addWhiteBorder(normalized, Math.max(20, Math.round(Math.min(img.width, img.height) * 0.08)));
  const pass2 = jsQR(bordered.data, bordered.width, bordered.height, { inversionAttempts: 'attemptBoth' });
  if (pass2?.data) return pass2.data;

  // Pass 3: Upscale small QRs (<= 320px)
  if (Math.max(img.width, img.height) <= 320) {
    const upscaled = upscaleNearest(bordered, 2);
    const pass3 = jsQR(upscaled.data, upscaled.width, upscaled.height, { inversionAttempts: 'attemptBoth' });
    if (pass3?.data) return pass3.data;
  }

  // Pass 4: Downscale very large full-screen / Retina captures
  if (Math.max(img.width, img.height) > 1200) {
    const scaled = downscaleToMax(normalized, 1100);
    const pass4 = jsQR(scaled.data, scaled.width, scaled.height, { inversionAttempts: 'attemptBoth' });
    if (pass4?.data) return pass4.data;
  }

  return null;
}

export interface CropRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  /** When provided, x/y/width/height are CSS viewport coordinates scaled precisely to bitmap dimensions. */
  viewportWidth?: number;
  viewportHeight?: number;
  /** Fallback pixel multiplier when viewport dimensions are omitted. */
  dpr?: number;
}

/**
 * Decodes an ImageBitmap / Blob (works in Service Workers via OffscreenCanvas and in extension pages).
 */
export async function decodeQrFromBlob(
  blob: Blob,
  crop?: CropRegion,
): Promise<string | null> {
  const bitmap = await createImageBitmap(blob);
  try {
    let sx = 0;
    let sy = 0;
    let sw = bitmap.width;
    let sh = bitmap.height;

    if (crop) {
      const scaleX =
        crop.viewportWidth && crop.viewportWidth > 0
          ? bitmap.width / crop.viewportWidth
          : (crop.dpr ?? 1);
      const scaleY =
        crop.viewportHeight && crop.viewportHeight > 0
          ? bitmap.height / crop.viewportHeight
          : (crop.dpr ?? 1);

      sx = Math.max(0, Math.round(crop.x * scaleX));
      sy = Math.max(0, Math.round(crop.y * scaleY));
      sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(crop.width * scaleX)));
      sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(crop.height * scaleY)));
    }

    if (sw < 10 || sh < 10) return null;

    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(sw, sh);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Failed to obtain 2D OffscreenCanvas context');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sw, sh);
      ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
      const imageData = ctx.getImageData(0, 0, sw, sh);
      return decodeQrFromRgba({ data: imageData.data, width: sw, height: sh });
    }

    const canvas = document.createElement('canvas');
    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Failed to obtain 2D canvas context');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);
    const imageData = ctx.getImageData(0, 0, sw, sh);
    return decodeQrFromRgba({ data: imageData.data, width: sw, height: sh });
  } finally {
    bitmap.close();
  }
}

export async function decodeQrFromDataUrl(
  dataUrl: string,
  crop?: CropRegion,
): Promise<string | null> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return decodeQrFromBlob(blob, crop);
}

/**
 * Parses a decoded QR payload (supports both single otpauth:// and multi-account otpauth-migration://).
 */
export function parseScannedQrPayload(payload: string): ParsedOtpAccount[] {
  const trimmed = payload.trim();
  if (trimmed.toLowerCase().startsWith('otpauth-migration://')) {
    return parseGoogleMigrationUri(trimmed);
  }
  if (trimmed.toLowerCase().startsWith('otpauth://')) {
    return [parseOtpAuthUri(trimmed)];
  }
  throw new Error('QR code is not a valid 2FA authenticator code (expected otpauth://)');
}
