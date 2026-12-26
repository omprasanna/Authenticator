const MAX_SCRYPT_MEMORY_BYTES = 256 * 1024 * 1024;
const MAX_SCRYPT_N = 1 << 20;
const MAX_SCRYPT_R = 64;
const MAX_SCRYPT_P = 64;
const MAX_SCRYPT_WORK = 1 << 23;
const MAX_SCRYPT_DKLEN = 1024;

function getSubtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API is unavailable');
  }
  return globalThis.crypto.subtle;
}

/**
 * Decodes an even-length hexadecimal string into bytes.
 */
export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error('Invalid hexadecimal string');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Encodes bytes as a lowercase hexadecimal string.
 */
export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function rotl(value: number, shift: number): number {
  return ((value << shift) | (value >>> (32 - shift))) >>> 0;
}

function salsa208Xor(out: Uint32Array, outOffset: number, scratch: Uint32Array): void {
  for (let i = 0; i < 16; i++) {
    scratch[i] = out[outOffset + i];
  }

  let x0 = scratch[0];
  let x1 = scratch[1];
  let x2 = scratch[2];
  let x3 = scratch[3];
  let x4 = scratch[4];
  let x5 = scratch[5];
  let x6 = scratch[6];
  let x7 = scratch[7];
  let x8 = scratch[8];
  let x9 = scratch[9];
  let x10 = scratch[10];
  let x11 = scratch[11];
  let x12 = scratch[12];
  let x13 = scratch[13];
  let x14 = scratch[14];
  let x15 = scratch[15];

  for (let i = 0; i < 8; i += 2) {
    // Column round
    x4 ^= rotl((x0 + x12) >>> 0, 7);
    x8 ^= rotl((x4 + x0) >>> 0, 9);
    x12 ^= rotl((x8 + x4) >>> 0, 13);
    x0 ^= rotl((x12 + x8) >>> 0, 18);

    x9 ^= rotl((x5 + x1) >>> 0, 7);
    x13 ^= rotl((x9 + x5) >>> 0, 9);
    x1 ^= rotl((x13 + x9) >>> 0, 13);
    x5 ^= rotl((x1 + x13) >>> 0, 18);

    x14 ^= rotl((x10 + x6) >>> 0, 7);
    x2 ^= rotl((x14 + x10) >>> 0, 9);
    x6 ^= rotl((x2 + x14) >>> 0, 13);
    x10 ^= rotl((x6 + x2) >>> 0, 18);

    x3 ^= rotl((x15 + x11) >>> 0, 7);
    x7 ^= rotl((x3 + x15) >>> 0, 9);
    x11 ^= rotl((x7 + x3) >>> 0, 13);
    x15 ^= rotl((x11 + x7) >>> 0, 18);

    // Row round
    x1 ^= rotl((x0 + x3) >>> 0, 7);
    x2 ^= rotl((x1 + x0) >>> 0, 9);
    x3 ^= rotl((x2 + x1) >>> 0, 13);
    x0 ^= rotl((x3 + x2) >>> 0, 18);

    x6 ^= rotl((x5 + x4) >>> 0, 7);
    x7 ^= rotl((x6 + x5) >>> 0, 9);
    x4 ^= rotl((x7 + x6) >>> 0, 13);
    x5 ^= rotl((x4 + x7) >>> 0, 18);

    x11 ^= rotl((x10 + x9) >>> 0, 7);
    x8 ^= rotl((x11 + x10) >>> 0, 9);
    x9 ^= rotl((x8 + x11) >>> 0, 13);
    x10 ^= rotl((x9 + x8) >>> 0, 18);

    x12 ^= rotl((x15 + x14) >>> 0, 7);
    x13 ^= rotl((x12 + x15) >>> 0, 9);
    x14 ^= rotl((x13 + x12) >>> 0, 13);
    x15 ^= rotl((x14 + x13) >>> 0, 18);
  }

  out[outOffset + 0] = (scratch[0] + x0) >>> 0;
  out[outOffset + 1] = (scratch[1] + x1) >>> 0;
  out[outOffset + 2] = (scratch[2] + x2) >>> 0;
  out[outOffset + 3] = (scratch[3] + x3) >>> 0;
  out[outOffset + 4] = (scratch[4] + x4) >>> 0;
  out[outOffset + 5] = (scratch[5] + x5) >>> 0;
  out[outOffset + 6] = (scratch[6] + x6) >>> 0;
  out[outOffset + 7] = (scratch[7] + x7) >>> 0;
  out[outOffset + 8] = (scratch[8] + x8) >>> 0;
  out[outOffset + 9] = (scratch[9] + x9) >>> 0;
  out[outOffset + 10] = (scratch[10] + x10) >>> 0;
  out[outOffset + 11] = (scratch[11] + x11) >>> 0;
  out[outOffset + 12] = (scratch[12] + x12) >>> 0;
  out[outOffset + 13] = (scratch[13] + x13) >>> 0;
  out[outOffset + 14] = (scratch[14] + x14) >>> 0;
  out[outOffset + 15] = (scratch[15] + x15) >>> 0;
}

function blockMix(
  src: Uint32Array,
  srcOffset: number,
  dst: Uint32Array,
  dstOffset: number,
  r: number,
  xBuf: Uint32Array,
  scratch: Uint32Array,
): void {
  const words = 32 * r;
  // X = B[2r - 1]
  const lastBlockOffset = srcOffset + words - 16;
  for (let i = 0; i < 16; i++) {
    xBuf[i] = src[lastBlockOffset + i];
  }

  for (let i = 0; i < 2 * r; i++) {
    const bOffset = srcOffset + i * 16;
    for (let j = 0; j < 16; j++) {
      xBuf[j] ^= src[bOffset + j];
    }
    salsa208Xor(xBuf, 0, scratch);

    // Even indices go to first half, odd indices go to second half
    const outIdx = (i & 1) === 0 ? i >>> 1 : r + (i >>> 1);
    const outOffset = dstOffset + outIdx * 16;
    for (let j = 0; j < 16; j++) {
      dst[outOffset + j] = xBuf[j];
    }
  }
}

async function pbkdf2Sha256(
  password: Uint8Array,
  salt: Uint8Array,
  dkLen: number,
): Promise<Uint8Array> {
  const subtle = getSubtle();
  const key = await subtle.importKey(
    'raw',
    password as BufferSource,
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: 1,
      salt: salt as BufferSource,
    },
    key,
    dkLen * 8,
  );
  return new Uint8Array(bits);
}

/**
 * Pure zero-dependency RFC 7914 scrypt key derivation using native Web Crypto PBKDF2-SHA256.
 */
export async function scryptDeriveBytes(
  password: Uint8Array,
  salt: Uint8Array,
  N: number,
  r: number,
  p: number,
  dkLen: number,
): Promise<Uint8Array> {
  if (!Number.isInteger(N) || N <= 1 || N > MAX_SCRYPT_N || (N & (N - 1)) !== 0) {
    throw new Error('Invalid scrypt N parameter (must be a power of 2 greater than 1)');
  }
  if (!Number.isInteger(r) || r < 1 || r > MAX_SCRYPT_R) {
    throw new Error('Invalid scrypt r parameter');
  }
  if (!Number.isInteger(p) || p < 1 || p > MAX_SCRYPT_P) {
    throw new Error('Invalid scrypt p parameter');
  }
  if (!Number.isInteger(dkLen) || dkLen < 1 || dkLen > MAX_SCRYPT_DKLEN) {
    throw new Error('Invalid scrypt dkLen parameter');
  }

  const blockBytes = 128 * r;
  if (
    N * blockBytes > MAX_SCRYPT_MEMORY_BYTES ||
    p * blockBytes > MAX_SCRYPT_MEMORY_BYTES ||
    p * N * r > MAX_SCRYPT_WORK
  ) {
    throw new Error('scrypt parameters exceed safe memory limit');
  }

  const blockWords = 32 * r;
  const B = await pbkdf2Sha256(password, salt, p * blockBytes);
  const bView = new DataView(B.buffer, B.byteOffset, B.byteLength);

  const X = new Uint32Array(blockWords);
  const Y = new Uint32Array(blockWords);
  const V = new Uint32Array(N * blockWords);
  const xBuf = new Uint32Array(16);
  const scratch = new Uint32Array(16);
  const mask = N - 1;

  for (let i = 0; i < p; i++) {
    const byteOffset = i * blockBytes;
    for (let j = 0; j < blockWords; j++) {
      X[j] = bView.getUint32(byteOffset + j * 4, true);
    }

    for (let k = 0; k < N; k++) {
      V.set(X, k * blockWords);
      blockMix(X, 0, Y, 0, r, xBuf, scratch);
      X.set(Y);
    }

    for (let k = 0; k < N; k++) {
      const idx = X[blockWords - 16] & mask;
      const vOffset = idx * blockWords;
      for (let j = 0; j < blockWords; j++) {
        X[j] ^= V[vOffset + j];
      }
      blockMix(X, 0, Y, 0, r, xBuf, scratch);
      X.set(Y);
    }

    for (let j = 0; j < blockWords; j++) {
      bView.setUint32(byteOffset + j * 4, X[j], true);
    }
  }

  return pbkdf2Sha256(password, B, dkLen);
}
