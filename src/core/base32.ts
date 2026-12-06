const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const LOOKUP = new Map<string, number>();
for (let i = 0; i < ALPHABET.length; i++) {
  LOOKUP.set(ALPHABET[i], i);
}

/**
 * Normalizes a Base32 string by removing whitespace, hyphens, and padding, and uppercasing.
 */
export function normalizeBase32(input: string): string {
  return input.replace(/[\s\-=]+/g, '').toUpperCase();
}

/**
 * Validates that a string is a valid non-empty RFC 4648 Base32 secret.
 */
export function isValidBase32(input: string): boolean {
  const clean = normalizeBase32(input);
  // A single character is only 5 bits and decodes to zero bytes, which WebCrypto
  // rejects as an empty HMAC key. Require enough characters to produce a byte.
  if (clean.length < 2) return false;
  for (let i = 0; i < clean.length; i++) {
    if (!LOOKUP.has(clean[i])) return false;
  }
  return true;
}

/**
 * Decodes an RFC 4648 Base32 string into raw bytes.
 */
export function decodeBase32(input: string): Uint8Array {
  const clean = normalizeBase32(input);
  if (clean.length === 0) {
    throw new Error('Base32 secret is empty');
  }

  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = LOOKUP.get(clean[i]);
    if (idx === undefined) {
      throw new Error(`Invalid Base32 character "${clean[i]}" at position ${i}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      output.push((value >>> bits) & 0xff);
    }
  }

  return new Uint8Array(output);
}

/**
 * Encodes raw bytes into unpadded uppercase RFC 4648 Base32.
 */
export function encodeBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';

  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(value >>> bits) & 0x1f];
    }
  }

  if (bits > 0) {
    out += ALPHABET[(value << (5 - bits)) & 0x1f];
  }

  return out;
}
