import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { decodeQrFromRgba, parseScannedQrPayload } from '../src/core/qr-decode';

function renderQrMatrixToRgba(
  text: string,
  options: { scale?: number; margin?: number; invert?: boolean } = {},
) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const scale = options.scale ?? 4;
  const margin = options.margin ?? 4;
  const size = (modules.size + margin * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4);

  const fg = options.invert ? 245 : 15;
  const bg = options.invert ? 15 : 255;

  for (let y = 0; y < size; y++) {
    const my = Math.floor(y / scale) - margin;
    for (let x = 0; x < size; x++) {
      const mx = Math.floor(x / scale) - margin;
      const isDark =
        mx >= 0 && my >= 0 && mx < modules.size && my < modules.size
          ? modules.get(mx, my) === 1
          : false;
      const val = isDark ? fg : bg;
      const idx = (y * size + x) * 4;
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
      data[idx + 3] = 255;
    }
  }
  return { data, width: size, height: size };
}

describe('Multi-pass QR Decoding', () => {
  const uri = 'otpauth://totp/GitHub:octocat?secret=JBSWY3DPEHPK3PXP&issuer=GitHub';

  it('decodes standard QR codes', () => {
    const img = renderQrMatrixToRgba(uri, { scale: 4, margin: 4 });
    const decoded = decodeQrFromRgba(img);
    expect(decoded).toBe(uri);
    const parsed = parseScannedQrPayload(decoded!);
    expect(parsed[0].issuer).toBe('GitHub');
    expect(parsed[0].secret).toBe('JBSWY3DPEHPK3PXP');
  });

  it('decodes dark-mode inverted QR codes', () => {
    const img = renderQrMatrixToRgba(uri, { scale: 4, margin: 4, invert: true });
    expect(decodeQrFromRgba(img)).toBe(uri);
  });

  it('decodes marginless (zero quiet-zone) and tiny QR codes via multi-pass padding & upscaling', () => {
    const img = renderQrMatrixToRgba(uri, { scale: 2, margin: 0 });
    expect(decodeQrFromRgba(img)).toBe(uri);
  });
});
