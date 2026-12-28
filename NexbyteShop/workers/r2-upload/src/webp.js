export const MAX_DIMENSION = 4096;

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u24 = (b, o) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const text = (b, a, z) => String.fromCharCode(...b.subarray(a, z));

/** Devuelve { width, height } si el buffer es un WebP reconocible, o null. */
export function parseWebp(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 25) return null;
  if (text(bytes, 0, 4) !== 'RIFF' || text(bytes, 8, 12) !== 'WEBP') return null;
  const chunk = text(bytes, 12, 16);
  const chunkSize = u32(bytes, 16);
  if (chunkSize < 5 || 20 + chunkSize > bytes.length) return null;

  if (chunk === 'VP8 ') {
    if (bytes.length < 30) return null;
    if (bytes[23] !== 0x9d || bytes[24] !== 0x01 || bytes[25] !== 0x2a) return null;
    return { width: u16(bytes, 26) & 0x3fff, height: u16(bytes, 28) & 0x3fff };
  }
  if (chunk === 'VP8L') {
    if (bytes[20] !== 0x2f) return null;
    const bits = u32(bytes, 21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') {
    if (bytes.length < 30) return null;
    return { width: u24(bytes, 24) + 1, height: u24(bytes, 27) + 1 };
  }
  return null;
}

/** WebP válido y dentro del tope de dimensiones. */
export function isValidWebp(bytes) {
  const size = parseWebp(bytes);
  if (!size) return false;
  return size.width > 0 && size.height > 0 && size.width <= MAX_DIMENSION && size.height <= MAX_DIMENSION;
}
